export interface LocalPoint {
  x: number;
  z: number;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export const RIESI_CENTER: LatLon = {
  lat: 37.2814,
  lon: 14.0825,
};

const METERS_PER_DEG_LAT = 110946;
const METERS_PER_DEG_LON = 111320 * Math.cos((RIESI_CENTER.lat * Math.PI) / 180);

export function latLonToLocal(lat: number, lon: number): LocalPoint {
  return {
    x: (lon - RIESI_CENTER.lon) * METERS_PER_DEG_LON,
    z: -(lat - RIESI_CENTER.lat) * METERS_PER_DEG_LAT,
  };
}

export function localToLatLon(x: number, z: number): LatLon {
  return {
    lat: RIESI_CENTER.lat - z / METERS_PER_DEG_LAT,
    lon: RIESI_CENTER.lon + x / METERS_PER_DEG_LON,
  };
}

export interface TerrainModel {
  baseElevationMeters: number;
  source: 'open-meteo-dem' | 'open-elevation' | 'local-profile';
  getHeight(x: number, z: number): number;
  getAltitudeMeters(x: number, z: number): number;
  getSlopeAngle(x: number, z: number): { dx: number; dz: number };
}

function localFallbackElevation(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const ridge = Math.exp(-(r * r) / (1550 * 1550)) * 28;
  const nwHill = Math.exp(-((x + 560) ** 2 + (z + 490) ** 2) / (720 * 720)) * 26;
  const eastValley = -Math.exp(-((x - 1200) ** 2 + (z - 180) ** 2) / (950 * 950)) * 48;
  const trabia = Math.exp(-((x - 1950) ** 2 + (z + 900) ** 2) / (800 * 800)) * 55;
  return (
    314 +
    ridge +
    nwHill +
    eastValley +
    trabia -
    (Math.max(0, z) / 1800) * 20 +
    Math.sin(x * 0.0028) * Math.cos(z * 0.0024) * 5
  );
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchRiesiTerrain(
  onStatus?: (msg: string) => void
): Promise<TerrainModel> {
  const halfSpan = 2400;
  const grid = 25;
  const step = (halfSpan * 2) / (grid - 1);

  const lats: string[] = [];
  const lons: string[] = [];
  const coords: LocalPoint[] = [];

  for (let iz = 0; iz < grid; iz++) {
    for (let ix = 0; ix < grid; ix++) {
      const x = -halfSpan + ix * step;
      const z = -halfSpan + iz * step;
      const ll = localToLatLon(x, z);
      lats.push(ll.lat.toFixed(5));
      lons.push(ll.lon.toFixed(5));
      coords.push({ x, z });
    }
  }

  let heights = new Float32Array(coords.length);
  let baseElevation = 334;
  let activeGrid = grid;
  let source: TerrainModel['source'] = 'open-meteo-dem';

  try {
    onStatus?.('Scaricamento rilievo gratuito di Riesi (Copernicus DEM / Open-Meteo)...');
    const reqs: Array<Promise<{ elevation?: number[] }>> = [];
    for (let i = 0; i < lats.length; i += 100) {
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats
        .slice(i, i + 100)
        .join(',')}&longitude=${lons.slice(i, i + 100).join(',')}`;
      reqs.push(
        fetchWithTimeout(url, {}, 8000).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<{ elevation?: number[] }>;
        })
      );
    }
    const raw = (await Promise.all(reqs)).flatMap((r) => r.elevation || []);
    if (
      raw.length !== coords.length ||
      raw.some((v) => typeof v !== 'number' || !Number.isFinite(v))
    ) {
      throw new Error('Dati altimetrici incompleti');
    }
    baseElevation = raw[12 * grid + 12];
    for (let i = 0; i < raw.length; i++) {
      heights[i] = raw[i] - baseElevation;
    }
  } catch {
    try {
      onStatus?.('Fallback su Open-Elevation gratuito per il profilo collinare...');
      source = 'open-elevation';
      const sg = 13;
      const ss = (halfSpan * 2) / (sg - 1);
      const locations: Array<{ latitude: number; longitude: number }> = [];
      for (let iz = 0; iz < sg; iz++) {
        for (let ix = 0; ix < sg; ix++) {
          const ll = localToLatLon(-halfSpan + ix * ss, -halfSpan + iz * ss);
          locations.push({
            latitude: Number(ll.lat.toFixed(5)),
            longitude: Number(ll.lon.toFixed(5)),
          });
        }
      }
      const res = await fetchWithTimeout(
        'https://api.open-elevation.com/api/v1/lookup',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locations }),
        },
        8000
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { results?: Array<{ elevation: number }> };
      if (!json.results || json.results.length !== locations.length) {
        throw new Error('Incompleto');
      }
      activeGrid = sg;
      baseElevation = json.results[6 * sg + 6].elevation;
      heights = new Float32Array(json.results.length);
      for (let i = 0; i < json.results.length; i++) {
        heights[i] = json.results[i].elevation - baseElevation;
      }
    } catch {
      source = 'local-profile';
      baseElevation = localFallbackElevation(0, 0);
      for (let i = 0; i < coords.length; i++) {
        heights[i] = localFallbackElevation(coords[i].x, coords[i].z) - baseElevation;
      }
    }
  }

  const gStep = (halfSpan * 2) / (activeGrid - 1);
  const getHeight = (x: number, z: number): number => {
    const fx = (x + halfSpan) / gStep;
    const fz = (z + halfSpan) / gStep;
    const ix = Math.max(0, Math.min(activeGrid - 2, Math.floor(fx)));
    const iz = Math.max(0, Math.min(activeGrid - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix));
    const tz = Math.max(0, Math.min(1, fz - iz));
    const h00 = heights[iz * activeGrid + ix];
    const h10 = heights[iz * activeGrid + ix + 1];
    const h01 = heights[(iz + 1) * activeGrid + ix];
    const h11 = heights[(iz + 1) * activeGrid + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  };

  return {
    baseElevationMeters: baseElevation,
    source,
    getHeight,
    getAltitudeMeters: (x, z) => baseElevation + getHeight(x, z),
    getSlopeAngle: (x, z) => {
      const eps = 3.0;
      const dx = (getHeight(x + eps, z) - getHeight(x - eps, z)) / (eps * 2);
      const dz = (getHeight(x, z + eps) - getHeight(x, z - eps)) / (eps * 2);
      return { dx, dz };
    },
  };
}
