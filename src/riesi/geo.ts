export const RIESI_CENTER = {
  lat: 37.2814,
  lon: 14.0825,
  name: 'Piazza Garibaldi',
};

const METERS_PER_DEG_LAT = 110946;
const METERS_PER_DEG_LON = 111320 * Math.cos((RIESI_CENTER.lat * Math.PI) / 180);

export interface LocalPoint {
  x: number;
  z: number;
}

export function latLonToLocal(lat: number, lon: number): LocalPoint {
  return {
    x: (lon - RIESI_CENTER.lon) * METERS_PER_DEG_LON,
    z: -(lat - RIESI_CENTER.lat) * METERS_PER_DEG_LAT,
  };
}

export function localToLatLon(x: number, z: number): { lat: number; lon: number } {
  return {
    lat: RIESI_CENTER.lat - z / METERS_PER_DEG_LAT,
    lon: RIESI_CENTER.lon + x / METERS_PER_DEG_LON,
  };
}

export class TerrainModel {
  readonly halfExtent: number;
  readonly gridSize: number;
  readonly baseElevationMeters: number;
  readonly source: 'open-meteo' | 'open-elevation' | 'procedural-fallback';
  private heights: Float32Array;

  constructor(
    halfExtent: number,
    gridSize: number,
    heights: Float32Array,
    baseElevationMeters: number,
    source: 'open-meteo' | 'open-elevation' | 'procedural-fallback'
  ) {
    this.halfExtent = halfExtent;
    this.gridSize = gridSize;
    this.heights = heights;
    this.baseElevationMeters = baseElevationMeters;
    this.source = source;
  }

  /**
   * Returns local Y height in meters relative to Piazza Garibaldi (y = 0 at center).
   */
  getHeight(x: number, z: number): number {
    const step = (this.halfExtent * 2) / (this.gridSize - 1);
    const fx = (x + this.halfExtent) / step;
    const fz = (z + this.halfExtent) / step;

    const ix = Math.max(0, Math.min(this.gridSize - 2, Math.floor(fx)));
    const iz = Math.max(0, Math.min(this.gridSize - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix));
    const tz = Math.max(0, Math.min(1, fz - iz));

    const h00 = this.heights[iz * this.gridSize + ix];
    const h10 = this.heights[iz * this.gridSize + (ix + 1)];
    const h01 = this.heights[(iz + 1) * this.gridSize + ix];
    const h11 = this.heights[(iz + 1) * this.gridSize + (ix + 1)];

    const h0 = h00 * (1 - tx) + h10 * tx;
    const h1 = h01 * (1 - tx) + h11 * tx;
    return h0 * (1 - tz) + h1 * tz;
  }

  getSlopeAngle(x: number, z: number): { dx: number; dz: number; magnitude: number } {
    const eps = 3;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);
    const dx = (hR - hL) / (eps * 2);
    const dz = (hU - hD) / (eps * 2);
    return { dx, dz, magnitude: Math.hypot(dx, dz) };
  }

  getAltitudeMeters(x: number, z: number): number {
    return this.baseElevationMeters + this.getHeight(x, z);
  }
}

function fallbackSicilianElevation(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const ridge = Math.exp(-(r * r) / (1550 * 1550)) * 28;
  const nwHill = Math.exp(-((x + 560) ** 2 + (z + 490) ** 2) / (720 * 720)) * 26;
  const eastValley = -Math.exp(-((x - 1200) ** 2 + (z - 180) ** 2) / (950 * 950)) * 48;
  const trabiaRidge = Math.exp(-((x - 1950) ** 2 + (z + 900) ** 2) / (800 * 800)) * 55;
  const southSlope = -(Math.max(0, z) / 1800) * 20;
  const undulation = Math.sin(x * 0.0028) * Math.cos(z * 0.0024) * 5;
  return 314 + ridge + nwHill + eastValley + trabiaRidge + southSlope + undulation;
}

export async function fetchRiesiTerrain(
  onStatus?: (msg: string) => void
): Promise<TerrainModel> {
  const halfExtent = 2400; // 4.8km x 4.8km real DEM coverage
  const gridSize = 25; // 625 elevation points
  const step = (halfExtent * 2) / (gridSize - 1);

  const lats: number[] = [];
  const lons: number[] = [];
  const coords: LocalPoint[] = [];

  for (let iz = 0; iz < gridSize; iz++) {
    for (let ix = 0; ix < gridSize; ix++) {
      const x = -halfExtent + ix * step;
      const z = -halfExtent + iz * step;
      const ll = localToLatLon(x, z);
      lats.push(Number(ll.lat.toFixed(5)));
      lons.push(Number(ll.lon.toFixed(5)));
      coords.push({ x, z });
    }
  }

  // Primary open DEM: Open-Meteo Copernicus/SRTM
  try {
    onStatus?.('Scaricamento orografia reale di Riesi (Copernicus DEM ~330m s.l.m.)...');
    const chunkSize = 100;
    const chunks: Promise<number[]>[] = [];

    for (let i = 0; i < lats.length; i += chunkSize) {
      const latSlice = lats.slice(i, i + chunkSize).join(',');
      const lonSlice = lons.slice(i, i + chunkSize).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${latSlice}&longitude=${lonSlice}`;

      chunks.push(
        (async () => {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 8000);
          try {
            const res = await fetch(url, { signal: controller.signal });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = (await res.json()) as { elevation?: number[] };
            if (!Array.isArray(data.elevation) || data.elevation.length === 0) {
              throw new Error('Dati elevazione mancanti');
            }
            return data.elevation;
          } finally {
            window.clearTimeout(timer);
          }
        })()
      );
    }

    const results = await Promise.all(chunks);
    const raw = results.flat();
    if (raw.length !== lats.length || raw.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      throw new Error('Griglia altimetrica incompleta');
    }

    const centerIdx = Math.floor(gridSize / 2) * gridSize + Math.floor(gridSize / 2);
    const baseElev = raw[centerIdx];
    const heights = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      heights[i] = raw[i] - baseElev;
    }

    return new TerrainModel(halfExtent, gridSize, heights, baseElev, 'open-meteo');
  } catch {
    // Secondary open DEM: Open-Elevation (sampled 13x13 to stay fast & polite)
    try {
      onStatus?.('Connessione al servizio altimetrico alternativo (Open-Elevation)...');
      const subGrid = 13;
      const subStep = (halfExtent * 2) / (subGrid - 1);
      const locs: Array<{ latitude: number; longitude: number }> = [];
      for (let iz = 0; iz < subGrid; iz++) {
        for (let ix = 0; ix < subGrid; ix++) {
          const ll = localToLatLon(-halfExtent + ix * subStep, -halfExtent + iz * subStep);
          locs.push({ latitude: Number(ll.lat.toFixed(5)), longitude: Number(ll.lon.toFixed(5)) });
        }
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      const res = await fetch('https://api.open-elevation.com/api/v1/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locations: locs }),
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { results?: Array<{ elevation: number }> };
      if (!json.results || json.results.length !== locs.length) throw new Error('Incompleto');
      const centerIdx = Math.floor(subGrid / 2) * subGrid + Math.floor(subGrid / 2);
      const baseElev = json.results[centerIdx].elevation;
      const heights = new Float32Array(json.results.length);
      for (let i = 0; i < json.results.length; i++) {
        heights[i] = json.results[i].elevation - baseElev;
      }
      return new TerrainModel(halfExtent, subGrid, heights, baseElev, 'open-elevation');
    } catch {
      onStatus?.('Uso profilo orografico locale delle colline di Riesi...');
      const heights = new Float32Array(coords.length);
      const centerElev = fallbackSicilianElevation(0, 0);
      for (let i = 0; i < coords.length; i++) {
        heights[i] = fallbackSicilianElevation(coords[i].x, coords[i].z) - centerElev;
      }
      return new TerrainModel(halfExtent, gridSize, heights, centerElev, 'procedural-fallback');
    }
  }
}
