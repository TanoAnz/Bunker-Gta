/**
 * Exact WGS84 (EPSG:4326) <-> UTM Zone 32N (EPSG:32632) & Local Metric Plane conversions.
 *
 * IMPORTANT:
 * - TINITALY 1.1 (INGV) uses UTM WGS84 Zone 32N (EPSG:32632, central meridian 9° E, NEVER 33N!).
 * - Initial project geographic anchor: lat 37.2814° N, lon 14.0825° E (Riesi historical center).
 * - Piazza Garibaldi map anchor: lat 37.2844° N, lon 14.0828° E (used as local XZ (0,0) for OSM stability).
 * - Because localToLatLon(x, z) is the exact inverse of latLonToLocal(lat, lon) on the WGS84 ellipsoid,
 *   converting any 3D point (x, z) -> (lat, lon) -> EPSG:32632 (E, N) aligns buildings, roads, plazas,
 *   POIs, and the 10m TINITALY raster with sub-millimeter geographic consistency (no meridian convergence error).
 */

export interface GeoCoord {
  lat: number;
  lon: number;
}

export interface Utm32NCoord {
  easting: number;
  northing: number;
  epsg: 32632;
}

export interface LocalPoint {
  x: number;
  z: number;
}

/** Initial project geographic & vertical reference point (WGS84). */
export const RIESI_REFERENCE_POINT = {
  lat: 37.2814,
  lon: 14.0825,
  name: 'Riesi Centro Riferimento',
} as const;

/** Piazza Garibaldi / Chiesa Madre anchor used as local (0, 0) horizontal origin for OSM & builders. */
export const RIESI_CENTER = {
  lat: 37.2844,
  lon: 14.0828,
  name: 'Piazza Garibaldi',
} as const;

// WGS84 ellipsoid constants
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
const UTM_K0 = 0.9996;
const UTM32N_LON0_RAD = (9.0 * Math.PI) / 180; // Zone 32N = 9° E (EPSG:32632)

// Exact WGS84 local tangent radii of curvature at RIESI_CENTER (1m world = 1m real)
const REF_PHI = (RIESI_CENTER.lat * Math.PI) / 180;
const SIN_REF = Math.sin(REF_PHI);
const COS_REF = Math.cos(REF_PHI);
const DENOM_REF = Math.sqrt(1 - WGS84_E2 * SIN_REF * SIN_REF);
const MERIDIONAL_RADIUS = (WGS84_A * (1 - WGS84_E2)) / (DENOM_REF * DENOM_REF * DENOM_REF);
const PRIME_VERTICAL_RADIUS = WGS84_A / DENOM_REF;

export const METERS_PER_DEG_LAT = (MERIDIONAL_RADIUS * Math.PI) / 180;
export const METERS_PER_DEG_LON = (PRIME_VERTICAL_RADIUS * COS_REF * Math.PI) / 180;

export function latLonToLocal(lat: number, lon: number): LocalPoint {
  return {
    x: (lon - RIESI_CENTER.lon) * METERS_PER_DEG_LON,
    z: -(lat - RIESI_CENTER.lat) * METERS_PER_DEG_LAT,
  };
}

export function localToLatLon(x: number, z: number): GeoCoord {
  return {
    lat: RIESI_CENTER.lat - z / METERS_PER_DEG_LAT,
    lon: RIESI_CENTER.lon + x / METERS_PER_DEG_LON,
  };
}

function meridionalArc(phi: number): number {
  const e2 = WGS84_E2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  return (
    WGS84_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi))
  );
}

/**
 * Converts WGS84 (EPSG:4326) latitude/longitude to UTM Zone 32N (EPSG:32632) meters.
 */
export function latLonToUtm32N(latDeg: number, lonDeg: number): Utm32NCoord {
  const phi = (latDeg * Math.PI) / 180;
  const lam = (lonDeg * Math.PI) / 180;

  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  const tanP = Math.tan(phi);

  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinP * sinP);
  const T = tanP * tanP;
  const C = WGS84_EP2 * cosP * cosP;
  const A = cosP * (lam - UTM32N_LON0_RAD);
  const M = meridionalArc(phi);

  const easting =
    500000.0 +
    UTM_K0 *
      N *
      (A +
        ((1 - T + C) * A * A * A) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * WGS84_EP2) * Math.pow(A, 5)) / 120);

  const northing =
    UTM_K0 *
    (M +
      N *
        tanP *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * WGS84_EP2) * Math.pow(A, 6)) / 720));

  return { easting, northing, epsg: 32632 };
}

/**
 * Converts UTM Zone 32N (EPSG:32632) meters back to WGS84 (EPSG:4326) degrees.
 */
export function utm32NToLatLon(easting: number, northing: number): GeoCoord {
  const e1 = (1 - Math.sqrt(1 - WGS84_E2)) / (1 + Math.sqrt(1 - WGS84_E2));
  const M = northing / UTM_K0;
  const mu =
    M /
    (WGS84_A *
      (1 - WGS84_E2 / 4 - (3 * WGS84_E2 * WGS84_E2) / 64 - (5 * Math.pow(WGS84_E2, 3)) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);

  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);

  const N1 = WGS84_A / Math.sqrt(1 - WGS84_E2 * sin1 * sin1);
  const T1 = tan1 * tan1;
  const C1 = WGS84_EP2 * cos1 * cos1;
  const R1 = (WGS84_A * (1 - WGS84_E2)) / Math.pow(1 - WGS84_E2 * sin1 * sin1, 1.5);
  const D = (easting - 500000.0) / (N1 * UTM_K0);

  const latRad =
    phi1 -
    ((N1 * tan1) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * WGS84_EP2) * Math.pow(D, 4)) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * WGS84_EP2 - 3 * C1 * C1) *
          Math.pow(D, 6)) /
          720);

  const lonRad =
    UTM32N_LON0_RAD +
    (D -
      ((1 + 2 * T1 + C1) * Math.pow(D, 3)) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * WGS84_EP2 + 24 * T1 * T1) * Math.pow(D, 5)) /
        120) /
      cos1;

  return {
    lat: (latRad * 180) / Math.PI,
    lon: (lonRad * 180) / Math.PI,
  };
}

/** Direct 3D local (x, z) -> EPSG:32632 (easting, northing) via WGS84. */
export function localToUtm32N(x: number, z: number): Utm32NCoord {
  const ll = localToLatLon(x, z);
  return latLonToUtm32N(ll.lat, ll.lon);
}

/** Direct EPSG:32632 (easting, northing) -> 3D local (x, z) via WGS84. */
export function utm32NToLocal(easting: number, northing: number): LocalPoint {
  const ll = utm32NToLatLon(easting, northing);
  return latLonToLocal(ll.lat, ll.lon);
}
