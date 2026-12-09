import {
  latLonToLocal,
  latLonToUtm32N,
  localToLatLon,
  localToUtm32N,
  LocalPoint,
  RIESI_CENTER,
  RIESI_REFERENCE_POINT,
  utm32NToLatLon,
  utm32NToLocal,
} from './utm32n';

export {
  latLonToLocal,
  latLonToUtm32N,
  localToLatLon,
  localToUtm32N,
  RIESI_CENTER,
  RIESI_REFERENCE_POINT,
  utm32NToLatLon,
  utm32NToLocal,
};
export type { LocalPoint };

export type TerrainSource =
  | 'tinitaly-1.1'
  | 'open-meteo'
  | 'open-elevation'
  | 'procedural-fallback';

export interface TinitalyGridSpec {
  crs: 'EPSG:32632';
  width: number;
  height: number;
  cellSizeMeters: number;
  originE: number;
  originN: number;
  nodata: number;
  elevationsMeters: Float32Array;
  dataset?: string;
  doi?: string;
  license?: string;
}

export interface TinitalyMetadataJson {
  dataset: string;
  doi: string;
  license: string;
  crs: string;
  width: number;
  height: number;
  cellSizeMeters: number;
  originE: number;
  originN: number;
  nodata: number;
  minElevationMeters: number;
  maxElevationMeters: number;
  referencePoint?: {
    name: string;
    lat: number;
    lon: number;
    utmE: number;
    utmN: number;
    elevationMeters: number;
  };
}

export class TerrainModel {
  readonly halfExtent: number;
  readonly gridSize: number;
  readonly baseElevationMeters: number;
  readonly source: TerrainSource;
  readonly resolutionMeters: number;
  readonly tinitalySpec: TinitalyGridSpec | null;
  private heights: Float32Array;

  constructor(
    halfExtent: number,
    gridSize: number,
    heights: Float32Array,
    baseElevationMeters: number,
    source: TerrainSource,
    tinitalySpec: TinitalyGridSpec | null = null
  ) {
    this.halfExtent = halfExtent;
    this.gridSize = gridSize;
    this.heights = heights;
    this.baseElevationMeters = baseElevationMeters;
    this.source = source;
    this.tinitalySpec = tinitalySpec;
    this.resolutionMeters = tinitalySpec
      ? tinitalySpec.cellSizeMeters
      : (halfExtent * 2) / Math.max(1, gridSize - 1);
  }

  /**
   * Constructs a high-accuracy 10m TerrainModel directly from a cropped TINITALY 1.1
   * Float32 raster in EPSG:32632 (UTM WGS84 Zone 32N).
   * Common vertical datum y = 0 corresponds to RIESI_REFERENCE_POINT (37.2814° N, 14.0825° E).
   */
  static fromTinitalyGrid(spec: TinitalyGridSpec): TerrainModel {
    if (spec.crs !== 'EPSG:32632') {
      throw new Error(`TINITALY requires EPSG:32632, got ${spec.crs}`);
    }
    if (spec.elevationsMeters.length !== spec.width * spec.height) {
      throw new Error(
        `TINITALY raster size mismatch: expected ${spec.width * spec.height}, got ${spec.elevationsMeters.length}`
      );
    }

    // Validate & clean any stray NoData (-9999) or anomalous values
    const cleaned = new Float32Array(spec.elevationsMeters);
    const isValid = (v: number) =>
      Number.isFinite(v) && Math.abs(v - spec.nodata) >= 1 && v >= 10 && v <= 1600;

    for (let z = 0; z < spec.height; z++) {
      for (let x = 0; x < spec.width; x++) {
        const idx = z * spec.width + x;
        if (!isValid(cleaned[idx])) {
          let sum = 0;
          let cnt = 0;
          for (let dz = -2; dz <= 2; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              const nz = z + dz;
              if (nx >= 0 && nx < spec.width && nz >= 0 && nz < spec.height) {
                const nv = spec.elevationsMeters[nz * spec.width + nx];
                if (isValid(nv)) {
                  sum += nv;
                  cnt++;
                }
              }
            }
          }
          cleaned[idx] = cnt > 0 ? sum / cnt : 330;
        }
      }
    }

    const cleanSpec: TinitalyGridSpec = { ...spec, elevationsMeters: cleaned };
    const refUtm = latLonToUtm32N(RIESI_REFERENCE_POINT.lat, RIESI_REFERENCE_POINT.lon);
    const baseElev = sampleTinitalyUtm32NBilinear(cleanSpec, refUtm.easting, refUtm.northing);
    const halfExtent = Math.min(spec.width, spec.height) * spec.cellSizeMeters * 0.5;

    return new TerrainModel(
      halfExtent,
      spec.width,
      cleaned,
      baseElev,
      'tinitaly-1.1',
      cleanSpec
    );
  }

  /**
   * Returns exact elevation in meters above sea level (m s.l.m.).
   */
  getAltitudeMeters(x: number, z: number): number {
    if (this.tinitalySpec) {
      const utm = localToUtm32N(x, z);
      return sampleTinitalyUtm32NBilinear(this.tinitalySpec, utm.easting, utm.northing);
    }
    return this.baseElevationMeters + this.sampleLegacyLocalHeight(x, z);
  }

  /**
   * Samples exact elevation in meters s.l.m. directly from WGS84 (lat, lon) via EPSG:32632.
   */
  getAltitudeMetersAtLatLon(lat: number, lon: number): number {
    if (this.tinitalySpec) {
      const utm = latLonToUtm32N(lat, lon);
      return sampleTinitalyUtm32NBilinear(this.tinitalySpec, utm.easting, utm.northing);
    }
    const loc = latLonToLocal(lat, lon);
    return this.getAltitudeMeters(loc.x, loc.z);
  }

  /**
   * Returns local Y height in meters relative to common vertical datum (y = 0 at 37.2814° N, 14.0825° E).
   * Strict 1:1 metric scale (1 m real = 1 unit in 3D).
   */
  getHeight(x: number, z: number): number {
    if (this.tinitalySpec) {
      return this.getAltitudeMeters(x, z) - this.baseElevationMeters;
    }
    return this.sampleLegacyLocalHeight(x, z);
  }

  private sampleLegacyLocalHeight(x: number, z: number): number {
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
    const eps = this.tinitalySpec ? 2.5 : 3.0;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);
    const dx = (hR - hL) / (eps * 2);
    const dz = (hU - hD) / (eps * 2);
    return { dx, dz, magnitude: Math.hypot(dx, dz) };
  }
}

/**
 * Bilinear interpolation on TINITALY 1.1 PixelIsArea GeoTIFF raster in EPSG:32632.
 */
export function sampleTinitalyUtm32NBilinear(
  spec: TinitalyGridSpec,
  easting: number,
  northing: number
): number {
  const { width, height, cellSizeMeters, originE, originN, nodata, elevationsMeters } = spec;

  // Pixel (ix, iz) center sits at (originE + (ix + 0.5) * cellSize, originN - (iz + 0.5) * cellSize)
  const fx = (easting - originE) / cellSizeMeters - 0.5;
  const fz = (originN - northing) / cellSizeMeters - 0.5;

  const ix = Math.max(0, Math.min(width - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(height - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix));
  const tz = Math.max(0, Math.min(1, fz - iz));

  const v00 = elevationsMeters[iz * width + ix];
  const v10 = elevationsMeters[iz * width + (ix + 1)];
  const v01 = elevationsMeters[(iz + 1) * width + ix];
  const v11 = elevationsMeters[(iz + 1) * width + (ix + 1)];

  const valid00 = Number.isFinite(v00) && Math.abs(v00 - nodata) >= 1;
  const valid10 = Number.isFinite(v10) && Math.abs(v10 - nodata) >= 1;
  const valid01 = Number.isFinite(v01) && Math.abs(v01 - nodata) >= 1;
  const valid11 = Number.isFinite(v11) && Math.abs(v11 - nodata) >= 1;

  if (valid00 && valid10 && valid01 && valid11) {
    const h0 = v00 * (1 - tx) + v10 * tx;
    const h1 = v01 * (1 - tx) + v11 * tx;
    return h0 * (1 - tz) + h1 * tz;
  }

  let sum = 0;
  let wSum = 0;
  const samples: Array<[boolean, number, number]> = [
    [valid00, v00, (1 - tx) * (1 - tz)],
    [valid10, v10, tx * (1 - tz)],
    [valid01, v01, (1 - tx) * tz],
    [valid11, v11, tx * tz],
  ];
  for (const [ok, val, w] of samples) {
    if (ok) {
      sum += val * (w + 1e-4);
      wSum += w + 1e-4;
    }
  }
  return wSum > 0 ? sum / wSum : 330;
}

/** Legacy fallback retained purely for before/after diagnostics & emergency offline fallback. */
export function legacyFallbackSicilianElevation(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const ridge = Math.exp(-(r * r) / (1550 * 1550)) * 28;
  const nwHill = Math.exp(-((x + 560) ** 2 + (z + 490) ** 2) / (720 * 720)) * 26;
  const eastValley = -Math.exp(-((x - 1200) ** 2 + (z - 180) ** 2) / (950 * 950)) * 48;
  const trabiaRidge = Math.exp(-((x - 1950) ** 2 + (z + 900) ** 2) / (800 * 800)) * 55;
  const southSlope = -(Math.max(0, z) / 1800) * 20;
  const undulation = Math.sin(x * 0.0028) * Math.cos(z * 0.0024) * 5;
  return 314 + ridge + nwHill + eastValley + trabiaRidge + southSlope + undulation;
}

export function buildLegacyProceduralTerrain(): TerrainModel {
  const halfExtent = 2400;
  const gridSize = 25;
  const step = (halfExtent * 2) / (gridSize - 1);
  const heights = new Float32Array(gridSize * gridSize);
  const refPt = latLonToLocal(RIESI_REFERENCE_POINT.lat, RIESI_REFERENCE_POINT.lon);
  const centerElev = legacyFallbackSicilianElevation(0, 0);
  for (let iz = 0; iz < gridSize; iz++) {
    for (let ix = 0; ix < gridSize; ix++) {
      const x = -halfExtent + ix * step;
      const z = -halfExtent + iz * step;
      heights[iz * gridSize + ix] = legacyFallbackSicilianElevation(x, z) - centerElev;
    }
  }
  void refPt;
  return new TerrainModel(halfExtent, gridSize, heights, centerElev, 'procedural-fallback');
}

export async function fetchRiesiTerrain(
  onStatus?: (msg: string) => void
): Promise<TerrainModel> {
  // Primary authoritative DEM: pre-extracted TINITALY 1.1 – INGV (10m, EPSG:32632)
  try {
    onStatus?.('Caricamento modello digitale del terreno TINITALY 1.1 – INGV (10m, EPSG:32632)...');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    try {
      const [metaRes, binRes] = await Promise.all([
        fetch('/data/riesi-tinitaly-1.1-10m.json', { signal: controller.signal }),
        fetch('/data/riesi-tinitaly-1.1-10m.bin', { signal: controller.signal }),
      ]);
      if (!metaRes.ok || !binRes.ok) {
        throw new Error(`HTTP ${metaRes.status}/${binRes.status}`);
      }
      const meta = (await metaRes.json()) as TinitalyMetadataJson;
      const buf = await binRes.arrayBuffer();
      const expectedBytes = meta.width * meta.height * 4;
      if (meta.crs !== 'EPSG:32632' || buf.byteLength !== expectedBytes) {
        throw new Error(`TINITALY raster invalido (${meta.crs}, ${buf.byteLength} bytes)`);
      }
      const elevationsMeters = new Float32Array(buf);
      return TerrainModel.fromTinitalyGrid({
        crs: 'EPSG:32632',
        width: meta.width,
        height: meta.height,
        cellSizeMeters: meta.cellSizeMeters,
        originE: meta.originE,
        originN: meta.originN,
        nodata: meta.nodata,
        elevationsMeters,
        dataset: meta.dataset,
        doi: meta.doi,
        license: meta.license,
      });
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Secondary open DEM: Open-Meteo Copernicus DEM
    const halfExtent = 2400;
    const gridSize = 25;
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

    try {
      onStatus?.('TINITALY non raggiungibile: scaricamento Copernicus DEM...');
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
      onStatus?.('Uso profilo orografico locale di emergenza...');
      return buildLegacyProceduralTerrain();
    }
  }
}
