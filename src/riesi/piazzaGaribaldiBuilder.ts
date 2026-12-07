import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LocalPoint, TerrainModel } from './geo';
import { BuildingFootprint, RiesiOsmData } from './osm';

export interface PolygonCollider2D {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  points: LocalPoint[];
}

export interface CircleCollider2D {
  x: number;
  z: number;
  r: number;
  kind?: 'lamp' | 'planter' | 'parasol' | 'table' | 'chair' | 'bench' | 'bollard' | 'totem' | 'car';
}

export interface ElderSeatAnchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hasNewspaper: boolean;
}

export type PiazzaPalazzoSlot =
  | 'chiesa-madre'
  | 'campanile'
  | 'annex-ochre'
  | 'sw-curved-palazzo'
  | 'nw-blush-palazzo'
  | 'north-west-loggia'
  | 'north-east-veranda'
  | 'east-ne-corner'
  | 'east-caracas'
  | 'east-caracas-food'
  | 'east-beige-grey'
  | 'east-light-grey';

export interface GeometricBandSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  width: number;
}

export interface PiazzaRebuildResult {
  group: THREE.Group;
  polyColliders: PolygonCollider2D[];
  circleColliders: CircleCollider2D[];
  elderSeatAnchors: ElderSeatAnchor[];
  nightLights: THREE.PointLight[];
  lampGlassMats: THREE.MeshStandardMaterial[];
  windowGlassMats: THREE.MeshStandardMaterial[];
  hiddenBuildingIds: Set<number>;
}

export const PIAZZA_BENCH_LOCAL_COORDS: ReadonlyArray<[number, number, number]> = [
  [-19, -7.2, Math.PI * 0.5],
  [-13.8, -7.2, Math.PI * 0.5],
  [-5.2, -7.2, Math.PI * 0.5],
  [2.2, -7.2, Math.PI * 0.5],
  [-18, 6.2, -Math.PI * 0.5],
  [16, 6.2, -Math.PI * 0.5],
];

const DEFAULT_PIAZZA_POLY: LocalPoint[] = [
  { x: -2.2, z: -29.8 },
  { x: -13.1, z: 20.4 },
  { x: -13.8, z: 23.4 },
  { x: -10.0, z: 24.0 },
  { x: 12.4, z: 27.7 },
  { x: 15.4, z: 28.2 },
  { x: 16.9, z: 19.8 },
  { x: 20.2, z: 1.7 },
  { x: 24.9, z: -24.6 },
  { x: 22.0, z: -25.2 },
];

// ============================================================================
// Pure Geometry & Sliding 2D Collision Helpers (Unit-Testable)
// ============================================================================

export function isPointInPolygonXZ(x: number, z: number, pts: LocalPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const zi = pts[i].z;
    const xj = pts[j].x;
    const zj = pts[j].z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function closestPointOnPolygonXZ(
  x: number,
  z: number,
  pts: LocalPoint[]
): { x: number; z: number; distSq: number } {
  let bestX = x;
  let bestZ = z;
  let bestDistSq = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    let px = a.x;
    let pz = a.z;
    if (lenSq > 1e-6) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      px = a.x + t * dx;
      pz = a.z + t * dz;
    }
    const dSq = (x - px) ** 2 + (z - pz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = px;
      bestZ = pz;
    }
  }
  return { x: bestX, z: bestZ, distSq: bestDistSq };
}

export function makePolygonCollider(id: string, pts: LocalPoint[]): PolygonCollider2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { id, minX, maxX, minZ, maxZ, points: pts };
}

export function resolveCircleVsPolygon(
  cx: number,
  cz: number,
  radius: number,
  poly: PolygonCollider2D
): { x: number; z: number; hit: boolean } {
  if (
    cx < poly.minX - radius ||
    cx > poly.maxX + radius ||
    cz < poly.minZ - radius ||
    cz > poly.maxZ + radius
  ) {
    return { x: cx, z: cz, hit: false };
  }
  const inside = isPointInPolygonXZ(cx, cz, poly.points);
  const closest = closestPointOnPolygonXZ(cx, cz, poly.points);
  if (inside) {
    const vx = closest.x - cx;
    const vz = closest.z - cz;
    const len = Math.hypot(vx, vz);
    if (len > 1e-5) {
      return {
        x: closest.x + (vx / len) * radius,
        z: closest.z + (vz / len) * radius,
        hit: true,
      };
    }
    return { x: closest.x + radius, z: closest.z, hit: true };
  }
  if (closest.distSq < radius * radius) {
    const dist = Math.sqrt(closest.distSq);
    if (dist > 1e-5) {
      const vx = cx - closest.x;
      const vz = cz - closest.z;
      return {
        x: closest.x + (vx / dist) * radius,
        z: closest.z + (vz / dist) * radius,
        hit: true,
      };
    }
    return { x: cx + radius, z: cz, hit: true };
  }
  return { x: cx, z: cz, hit: false };
}

export function resolvePlayerCollision(
  x: number,
  z: number,
  playerRadius: number,
  polyColliders: PolygonCollider2D[],
  circleColliders: CircleCollider2D[]
): { x: number; z: number; collided: boolean } {
  let outX = x;
  let outZ = z;
  let collided = false;

  for (let pass = 0; pass < 3; pass++) {
    let anyHitThisPass = false;

    for (let i = 0; i < polyColliders.length; i++) {
      const res = resolveCircleVsPolygon(outX, outZ, playerRadius, polyColliders[i]);
      if (res.hit) {
        outX = res.x;
        outZ = res.z;
        collided = true;
        anyHitThisPass = true;
      }
    }

    for (let i = 0; i < circleColliders.length; i++) {
      const c = circleColliders[i];
      const dx = outX - c.x;
      const dz = outZ - c.z;
      const minR = c.r + playerRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minR * minR) {
        const d = Math.sqrt(dSq);
        if (d > 1e-5) {
          outX = c.x + (dx / d) * minR;
          outZ = c.z + (dz / d) * minR;
        } else {
          outX = c.x + minR;
        }
        collided = true;
        anyHitThisPass = true;
      }
    }

    if (!anyHitThisPass) break;
  }

  return { x: outX, z: outZ, collided };
}

export function computePiazzaAxisFromPolygon(poly: LocalPoint[] | null): number {
  if (poly && poly.length >= 3) {
    let bestLen = 0;
    let bestAng = -0.21;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len > bestLen) {
        bestLen = len;
        bestAng = Math.atan2(b.x - a.x, b.z - a.z);
      }
    }
    if (Math.abs(Math.cos(bestAng)) < 0.35) bestAng += Math.PI * 0.5;
    if (Math.cos(bestAng) < 0) bestAng += Math.PI;
    return bestAng;
  }
  return -0.21;
}

export function piazzaLocalToWorld(
  along: number,
  across: number,
  center: LocalPoint,
  axisAngle: number
): LocalPoint {
  const s = Math.sin(axisAngle);
  const c = Math.cos(axisAngle);
  return {
    x: center.x + along * s + across * c,
    z: center.z + along * c - across * s,
  };
}

export function worldToPiazzaLocal(
  wx: number,
  wz: number,
  center: LocalPoint,
  axisAngle: number
): { along: number; across: number } {
  const s = Math.sin(axisAngle);
  const c = Math.cos(axisAngle);
  const dx = wx - center.x;
  const dz = wz - center.z;
  return {
    along: dx * s + dz * c,
    across: dx * c - dz * s,
  };
}

/**
 * Generates real 3D travertine geometric inlay band segments matching Photos 2, 3, 4 & 5
 * constrained strictly inside the real Piazza Garibaldi pedestrian polygon.
 */
export function buildPiazzaGeometricBandSpecs(
  poly: LocalPoint[] | null,
  center: LocalPoint,
  axisAngle: number
): {
  bands: GeometricBandSpec[];
  medallionCenter: LocalPoint;
  medallionRadius: number;
  perimeterLoop: LocalPoint[];
} {
  const activePoly = poly && poly.length >= 3 ? poly : DEFAULT_PIAZZA_POLY;

  // Compute safe interior frame inside activePoly by insetting vertices 0.48m toward centroid
  const insetPoly: LocalPoint[] = activePoly.map((p) => {
    const vx = center.x - p.x;
    const vz = center.z - p.z;
    const len = Math.hypot(vx, vz) || 1;
    return { x: p.x + (vx / len) * 0.55, z: p.z + (vz / len) * 0.55 };
  });

  // Helper to clip a local-space line against insetPoly (or sample interior span along axis)
  const clipLocalSpan = (
    along0: number,
    across0: number,
    along1: number,
    across1: number
  ): GeometricBandSpec | null => {
    const steps = 28;
    let firstValid: LocalPoint | null = null;
    let lastValid: LocalPoint | null = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const wp = piazzaLocalToWorld(
        along0 + (along1 - along0) * t,
        across0 + (across1 - across0) * t,
        center,
        axisAngle
      );
      if (isPointInPolygonXZ(wp.x, wp.z, insetPoly)) {
        if (!firstValid) firstValid = wp;
        lastValid = wp;
      }
    }
    if (!firstValid || !lastValid) return null;
    if (Math.hypot(lastValid.x - firstValid.x, lastValid.z - firstValid.z) < 2.2) return null;
    return {
      x0: firstValid.x,
      z0: firstValid.z,
      x1: lastValid.x,
      z1: lastValid.z,
      width: 0.72,
    };
  };

  const bands: GeometricBandSpec[] = [];
  // Determine local across & along bounds of insetPoly
  let minAlong = Infinity;
  let maxAlong = -Infinity;
  let minAcross = Infinity;
  let maxAcross = -Infinity;
  for (const p of insetPoly) {
    const loc = worldToPiazzaLocal(p.x, p.z, center, axisAngle);
    if (loc.along < minAlong) minAlong = loc.along;
    if (loc.along > maxAlong) maxAlong = loc.along;
    if (loc.across < minAcross) minAcross = loc.across;
    if (loc.across > maxAcross) maxAcross = loc.across;
  }

  const midAcross = (minAcross + maxAcross) * 0.5;
  const spanAcross = maxAcross - minAcross;
  const spanAlong = maxAlong - minAlong;

  const addSpec = (
    a0: number,
    c0: number,
    a1: number,
    c1: number,
    width = 0.72
  ) => {
    const clipped = clipLocalSpan(a0, c0, a1, c1);
    if (clipped) {
      clipped.width = width;
      bands.push(clipped);
    }
  };

  // Perimeter light travertine border bands inside curb
  for (let i = 0; i < insetPoly.length; i++) {
    const a = insetPoly[i];
    const b = insetPoly[(i + 1) % insetPoly.length];
    if (Math.hypot(b.x - a.x, b.z - a.z) > 1.2) {
      bands.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, width: 0.85 });
    }
  }

  // Central longitudinal spine + left & right parallel stone ribs (Photo 2)
  addSpec(minAlong, midAcross, maxAlong, midAcross, 0.82);
  addSpec(minAlong, midAcross - spanAcross * 0.28, maxAlong, midAcross - spanAcross * 0.28, 0.64);
  addSpec(minAlong, midAcross + spanAcross * 0.28, maxAlong, midAcross + spanAcross * 0.28, 0.64);

  // Transverse stone bands dividing Piazza into 4 classical bays (Photos 2, 3, 4, 5)
  const bayAlongs = [
    minAlong + spanAlong * 0.22,
    minAlong + spanAlong * 0.44,
    minAlong + spanAlong * 0.66,
    minAlong + spanAlong * 0.85,
  ];
  for (const al of bayAlongs) {
    addSpec(al, minAcross, al, maxAcross, 0.74);
  }

  // Diagonal crisscrossing geometric diamonds & hexagonal spokes (Photos 2, 3, 5)
  const bayEdges = [minAlong + 1.5, ...bayAlongs, maxAlong - 1.5];
  for (let i = 0; i < bayEdges.length - 1; i++) {
    const a0 = bayEdges[i];
    const a1 = bayEdges[i + 1];
    const aMid = (a0 + a1) * 0.5;
    addSpec(a0, midAcross - spanAcross * 0.36, a1, midAcross + spanAcross * 0.36, 0.66);
    addSpec(a0, midAcross + spanAcross * 0.36, a1, midAcross - spanAcross * 0.36, 0.66);
    // Diamond lozenge edges linking midpoints
    addSpec(aMid, minAcross + 1.0, a0, midAcross, 0.58);
    addSpec(aMid, minAcross + 1.0, a1, midAcross, 0.58);
    addSpec(aMid, maxAcross - 1.0, a0, midAcross, 0.58);
    addSpec(aMid, maxAcross - 1.0, a1, midAcross, 0.58);
  }

  // East circular/octagonal stone medallion (rosone) in front of Caracas FOOD (Photo 5)
  const medAlong = minAlong + spanAlong * 0.62;
  const medAcross = midAcross + spanAcross * 0.16;
  const medallionCenter = piazzaLocalToWorld(medAlong, medAcross, center, axisAngle);
  const medallionRadius = 3.15;

  return {
    bands,
    medallionCenter,
    medallionRadius,
    perimeterLoop: activePoly,
  };
}

export function classifyPiazzaPalazzoSlot(
  b: BuildingFootprint,
  piazzaCenter: LocalPoint,
  chiesaCenter: LocalPoint
): PiazzaPalazzoSlot | null {
  switch (b.id) {
    case 1309343021:
      return 'chiesa-madre';
    case 1309343001:
      return 'campanile';
    case 1310267561:
    case 1309343035:
      return 'annex-ochre';
    case 1309343020:
      return 'sw-curved-palazzo';
    case 1309338459:
      return 'nw-blush-palazzo';
    case 1309337372:
      return 'north-west-loggia';
    case 1309337394:
      return 'north-east-veranda';
    case 1309338478:
      return 'east-ne-corner';
    case 1309338517:
      return 'east-caracas';
    case 1309338465:
      return 'east-caracas-food';
    case 1309338452:
      return 'east-beige-grey';
    case 1309338464:
      return 'east-light-grey';
    default:
      break;
  }

  if (b.style === 'chiesa-madre') return 'chiesa-madre';

  const dx = b.center.x - piazzaCenter.x;
  const dz = b.center.z - piazzaCenter.z;
  if (Math.hypot(dx, dz) > 75) return null;

  // Spatial fallbacks for any matching perimeter way
  if (Math.hypot(b.center.x - chiesaCenter.x, b.center.z - chiesaCenter.z) < 8) {
    return 'chiesa-madre';
  }
  if (dz < -32 && dx > -15 && dx < 28) {
    return dx > 12 ? 'north-east-veranda' : 'north-west-loggia';
  }
  return null;
}

// ============================================================================
// Procedural Textures & Geometry Helpers
// ============================================================================

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  const normalized: THREE.BufferGeometry[] = [];
  for (const g of geos) {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (!nonIdx.attributes.uv) {
      const count = nonIdx.attributes.position.count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!nonIdx.attributes.normal) {
      nonIdx.computeVertexNormals();
    }
    for (const key of Object.keys(nonIdx.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        nonIdx.deleteAttribute(key);
      }
    }
    normalized.push(nonIdx);
  }
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  return merged;
}

function createNormalMapFromCanvas(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const dst = img.data;
  const sample = (x: number, y: number) =>
    src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const i = (y * w + x) * 4;
      dst[i] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createBasaltSlabTextures(maxAnisotropy: number) {
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = sz;
  hc.height = sz;
  const hctx = hc.getContext('2d')!;

  ctx.fillStyle = '#686d73';
  ctx.fillRect(0, 0, sz, sz);
  hctx.fillStyle = '#383838';
  hctx.fillRect(0, 0, sz, sz);

  const slab = 32;
  for (let y = 0; y < sz; y += slab) {
    for (let x = 0; x < sz; x += slab) {
      const tone = 114 + (((x * 13 + y * 29) % 23) - 11);
      ctx.fillStyle = `rgb(${tone}, ${tone + 2}, ${tone + 5})`;
      ctx.fillRect(x + 1.5, y + 1.5, slab - 3, slab - 3);
      hctx.fillStyle = `rgb(${180 + ((x + y) % 20)}, ${180 + ((x + y) % 20)}, ${180 + ((x + y) % 20)})`;
      hctx.fillRect(x + 2, y + 2, slab - 4, slab - 4);
    }
  }
  for (let i = 0; i < 1200; i++) {
    const px = (i * 53) % sz;
    const py = (i * 97) % sz;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(20,24,28,0.06)';
    ctx.fillRect(px, py, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;
  const normalMap = createNormalMapFromCanvas(hc, 2.2, 1, 1, maxAnisotropy);
  return { map, normalMap };
}

function createTravertineTextures(maxAnisotropy: number) {
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = sz;
  hc.height = sz;
  const hctx = hc.getContext('2d')!;

  ctx.fillStyle = '#ddd6c7';
  ctx.fillRect(0, 0, sz, sz);
  hctx.fillStyle = '#606060';
  hctx.fillRect(0, 0, sz, sz);

  const rowH = 32;
  const colW = 64;
  for (let y = 0; y < sz; y += rowH) {
    const shift = (Math.floor(y / rowH) % 2) * 32;
    for (let x = -colW; x < sz + colW; x += colW) {
      const v = 224 + (((x * 7 + y * 11) % 15) - 7);
      ctx.fillStyle = `rgb(${v}, ${v - 6}, ${v - 16})`;
      ctx.fillRect(x + shift + 1.5, y + 1.5, colW - 3, rowH - 3);
      hctx.fillStyle = '#d6d6d6';
      hctx.fillRect(x + shift + 2, y + 2, colW - 4, rowH - 4);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.35, 0.35);
  map.anisotropy = maxAnisotropy;
  const normalMap = createNormalMapFromCanvas(hc, 1.5, 0.35, 0.35, maxAnisotropy);
  return { map, normalMap };
}

function createChiesaAshlarTextures(maxAnisotropy: number) {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = w;
  hc.height = h;
  const hctx = hc.getContext('2d')!;

  ctx.fillStyle = '#a38969';
  ctx.fillRect(0, 0, w, h);
  hctx.fillStyle = '#404040';
  hctx.fillRect(0, 0, w, h);

  // Authentic irregular Sicilian warm sandstone blocks (Photos 1 & 4)
  const rowH = 32;
  for (let y = 0; y < h; y += rowH) {
    let x = -((Math.floor(y / rowH) % 3) * 18);
    let idx = 0;
    while (x < w + 60) {
      const bw = 44 + ((idx * 17 + y) % 28);
      const toneRoll = (x * 13 + y * 31 + idx * 7) % 37;
      const r = 186 + (toneRoll % 28);
      const g = 160 + (toneRoll % 24);
      const b = 126 + (toneRoll % 22);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x + 2, y + 2, bw - 3, rowH - 3);

      const hVal = 175 + (toneRoll % 40);
      hctx.fillStyle = `rgb(${hVal}, ${hVal}, ${hVal})`;
      hctx.fillRect(x + 3, y + 3, bw - 5, rowH - 5);
      x += bw;
      idx++;
    }
  }
  for (let i = 0; i < 4000; i++) {
    const px = (i * 89) % w;
    const py = (i * 149) % h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,245,225,0.06)' : 'rgba(72,54,36,0.07)';
    ctx.fillRect(px, py, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1.6, 2.0);
  map.anisotropy = maxAnisotropy;
  const normalMap = createNormalMapFromCanvas(hc, 2.6, 1.6, 2.0, maxAnisotropy);
  return { map, normalMap };
}

function createClockFaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8f7f2';
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.strokeStyle = '#1e293b';
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    ctx.lineWidth = i % 3 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(128 + Math.sin(ang) * 90, 128 - Math.cos(ang) * 90);
    ctx.lineTo(128 + Math.sin(ang) * 108, 128 - Math.cos(ang) * 108);
    ctx.stroke();
  }
  // Clock hands (~10:10)
  ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 - 50, 128 - 32);
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(128 + 64, 128 - 44);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createReligiousBannerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 128, 192);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 120, 184);
  // Central blue/gold Marian silhouette motif
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.arc(64, 88, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.arc(64, 72, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(28, 140, 72, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createExactSignTexture(
  text: string,
  opts: { bg: string; fg: string; border?: string; italic?: boolean; sub?: string },
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = opts.sub ? 160 : 112;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = opts.bg;
  ctx.fillRect(0, 0, c.width, c.height);
  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, c.width - 10, c.height - 10);
  }
  ctx.fillStyle = opts.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = opts.italic
    ? 'italic bold 66px Georgia, serif'
    : 'bold 64px system-ui, sans-serif';
  ctx.fillText(text, c.width * 0.5, opts.sub ? 62 : c.height * 0.5, c.width - 40);
  if (opts.sub) {
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText(opts.sub, c.width * 0.5, 118, c.width - 60);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSicilianPlasterTextures(maxAnisotropy: number) {
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = sz;
  hc.height = sz;
  const hctx = hc.getContext('2d')!;

  ctx.fillStyle = '#e8e4dc';
  ctx.fillRect(0, 0, sz, sz);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, sz, sz);

  // Subtle horizontal plaster trowel bands and limestone weathering
  for (let y = 0; y < sz; y += 32) {
    ctx.fillStyle = 'rgba(110, 96, 78, 0.045)';
    ctx.fillRect(0, y, sz, 2);
    hctx.fillStyle = '#6c6c6c';
    hctx.fillRect(0, y, sz, 2);
  }
  for (let i = 0; i < 3200; i++) {
    const px = (i * 67 + Math.floor(i / 29) * 17) % sz;
    const py = (i * 113 + Math.floor(i / 23) * 19) % sz;
    const s = 1 + (i % 3);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,252,245,0.065)' : 'rgba(92,78,60,0.065)';
    ctx.fillRect(px, py, s, s);
    hctx.fillStyle = i % 2 === 0 ? 'rgba(205,205,205,0.16)' : 'rgba(105,105,105,0.16)';
    hctx.fillRect(px, py, s, s);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.18, 0.18);
  map.anisotropy = maxAnisotropy;
  const normalMap = createNormalMapFromCanvas(hc, 1.35, 0.18, 0.18, maxAnisotropy);
  return { map, normalMap };
}

function createNewspaperTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#edeae2';
  ctx.fillRect(0, 0, 128, 96);
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(10, 10, 108, 12);
  ctx.fillStyle = '#6b7280';
  for (let y = 30; y < 86; y += 8) {
    ctx.fillRect(10, y, 48, 4);
    ctx.fillRect(68, y, 50, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// ============================================================================
// 1. Real 3D Piazza Garibaldi Paving Geometry (No single repeated tile texture)
// ============================================================================

function buildPiazzaGaribaldiPavingGeometry(
  group: THREE.Group,
  osm: RiesiOsmData,
  terrain: TerrainModel,
  axisAngle: number,
  isSoftwareGl: boolean,
  maxAnisotropy: number
) {
  const pg = osm.piazzaGaribaldiCenter;
  const activePoly =
    osm.piazzaGaribaldiPolygon && osm.piazzaGaribaldiPolygon.length >= 3
      ? osm.piazzaGaribaldiPolygon
      : DEFAULT_PIAZZA_POLY;

  const { bands, medallionCenter, medallionRadius, perimeterLoop } = buildPiazzaGeometricBandSpecs(
    activePoly,
    pg,
    axisAngle
  );

  const basaltTex = createBasaltSlabTextures(maxAnisotropy);
  const travTex = createTravertineTextures(maxAnisotropy);

  // 1a. Subdivided grey stone basalt base polygon tessellated onto terrain + 0.39m
  const shapePts = activePoly.map((p) => new THREE.Vector2(p.x, -p.z));
  const baseGeo = new THREE.ShapeGeometry(new THREE.Shape(shapePts), 4);
  baseGeo.rotateX(-Math.PI / 2);
  const bPos = baseGeo.attributes.position;
  const bUv = baseGeo.attributes.uv;
  for (let i = 0; i < bPos.count; i++) {
    const wx = bPos.getX(i);
    const wz = bPos.getZ(i);
    bPos.setY(i, terrain.getHeight(wx, wz) + 0.39);
    const loc = worldToPiazzaLocal(wx, wz, pg, axisAngle);
    bUv.setXY(i, loc.across * 0.28, loc.along * 0.28);
  }
  baseGeo.computeVertexNormals();
  const baseMesh = new THREE.Mesh(
    baseGeo,
    new THREE.MeshStandardMaterial({
      map: basaltTex.map,
      normalMap: basaltTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: '#cfd2d6',
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    })
  );
  baseMesh.receiveShadow = !isSoftwareGl;
  group.add(baseMesh);

  // 1b. Raised 3D pale-travertine geometric bands (fasce geometriche) + East Rosone medallion
  const bandGeos: THREE.BufferGeometry[] = [];
  for (const band of bands) {
    const dx = band.x1 - band.x0;
    const dz = band.z1 - band.z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) continue;
    const mx = (band.x0 + band.x1) * 0.5;
    const mz = (band.z0 + band.z1) * 0.5;
    const y0 = terrain.getHeight(band.x0, band.z0) + 0.408;
    const y1 = terrain.getHeight(band.x1, band.z1) + 0.408;
    const my = (y0 + y1) * 0.5;
    const pitch = -Math.atan2(y1 - y0, len);
    const yaw = Math.atan2(dx, dz);

    const g = new THREE.BoxGeometry(band.width, 0.036, len + band.width * 0.32);
    g.rotateX(pitch);
    g.rotateY(yaw);
    g.translate(mx, my, mz);
    bandGeos.push(g);
  }

  // East circular/octagonal travertine ring + central grey infill medallion (Photo 5)
  const medY = terrain.getHeight(medallionCenter.x, medallionCenter.z) + 0.412;
  const outerRing = new THREE.RingGeometry(medallionRadius - 0.58, medallionRadius, 8);
  outerRing.rotateX(-Math.PI / 2);
  outerRing.rotateY(axisAngle + Math.PI / 8);
  outerRing.translate(medallionCenter.x, medY + 0.014, medallionCenter.z);
  bandGeos.push(outerRing);

  const innerDisc = new THREE.CircleGeometry(medallionRadius * 0.38, 8);
  innerDisc.rotateX(-Math.PI / 2);
  innerDisc.rotateY(axisAngle);
  innerDisc.translate(medallionCenter.x, medY + 0.014, medallionCenter.z);
  bandGeos.push(innerDisc);

  const mergedBands = safeMerge(bandGeos);
  if (mergedBands) {
    const bandMesh = new THREE.Mesh(
      mergedBands,
      new THREE.MeshStandardMaterial({
        map: travTex.map,
        normalMap: travTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        color: '#ebe4d6',
        roughness: 0.64,
        metalness: 0.03,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    bandMesh.receiveShadow = !isSoftwareGl;
    group.add(bandMesh);
  }

  // 1c. Raised perimeter travertine curb border & solid side embankment around the Piazza plateau
  const curbGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < perimeterLoop.length; i++) {
    const a = perimeterLoop[i];
    const b = perimeterLoop[(i + 1) % perimeterLoop.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) continue;
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const yA = terrain.getHeight(a.x, a.z);
    const yB = terrain.getHeight(b.x, b.z);
    const my = (yA + yB) * 0.5 + 0.24;
    const pitch = -Math.atan2(yB - yA, len);
    const cg = new THREE.BoxGeometry(0.46, 0.36, len + 0.35);
    cg.rotateX(pitch);
    cg.rotateY(Math.atan2(dx, dz));
    cg.translate(mx, my, mz);
    curbGeos.push(cg);
  }
  const mergedCurbs = safeMerge(curbGeos);
  if (mergedCurbs) {
    const curbMesh = new THREE.Mesh(
      mergedCurbs,
      new THREE.MeshStandardMaterial({
        map: travTex.map,
        color: '#ded6c6',
        roughness: 0.72,
      })
    );
    curbMesh.receiveShadow = !isSoftwareGl;
    group.add(curbMesh);
  }
}

// ============================================================================
// 2. Faithful Chiesa Madre & Left Campanile (Photos 1 & 4)
// ============================================================================

export function buildChiesaMadreMonument(
  group: THREE.Group,
  anchorPos: LocalPoint,
  rotY: number,
  terrain: TerrainModel,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  nightLights?: THREE.PointLight[]
) {
  const groundY = terrain.getHeight(anchorPos.x, anchorPos.z);
  const cGroup = new THREE.Group();
  cGroup.position.set(anchorPos.x, groundY, anchorPos.z);
  cGroup.rotation.y = rotY;

  if (nightLights) {
    const facadeLight = new THREE.PointLight('#ffbd70', 0, 24, 1.55);
    facadeLight.position.set(0, 4.6, 11.2);
    cGroup.add(facadeLight);
    nightLights.push(facadeLight);
  }

  const ashlar = createChiesaAshlarTextures(maxAnisotropy);
  const clockTex = createClockFaceTexture(maxAnisotropy);
  const bannerTex = createReligiousBannerTexture(maxAnisotropy);

  const ashlarMat = new THREE.MeshStandardMaterial({
    map: ashlar.map,
    normalMap: ashlar.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    color: '#e5d4b7',
    roughness: 0.9,
    metalness: 0.02,
  });
  const trimStoneMat = new THREE.MeshStandardMaterial({ color: '#d7c3a3', roughness: 0.76 });
  const darkStepMat = new THREE.MeshStandardMaterial({ color: '#cfc4b2', roughness: 0.72 });
  const woodPortalMat = new THREE.MeshStandardMaterial({ color: '#452a19', roughness: 0.72 });
  const campanileShaftMat = new THREE.MeshStandardMaterial({
    map: ashlar.map,
    normalMap: ashlar.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    color: '#efe1c9',
    roughness: 0.86,
  });
  const brickBelfryMat = new THREE.MeshStandardMaterial({ color: '#b45c43', roughness: 0.78 });
  const roofTileMat = new THREE.MeshStandardMaterial({ color: '#9c4b33', roughness: 0.8 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.4, metalness: 0.82 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#222b36',
    roughness: 0.14,
    metalness: 0.45,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: '#785a3a', roughness: 0.38, metalness: 0.78 });

  // Main Church Nave + Side Walls
  const nave = new THREE.Mesh(new THREE.BoxGeometry(13.2, 15.0, 20.5), ashlarMat);
  nave.position.set(0, 7.5, -4.5);
  nave.castShadow = !isSoftwareGl;
  nave.receiveShadow = !isSoftwareGl;
  cGroup.add(nave);

  // Main Stone Facade Screen (front face z = +6.75)
  const facade = new THREE.Mesh(new THREE.BoxGeometry(13.8, 16.0, 1.9), ashlarMat);
  facade.position.set(0, 8.0, 5.8);
  facade.castShadow = !isSoftwareGl;
  facade.receiveShadow = !isSoftwareGl;
  cGroup.add(facade);

  // Rusticated base plinth
  const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(14.1, 1.35, 2.1), trimStoneMat);
  basePlinth.position.set(0, 0.68, 5.85);
  cGroup.add(basePlinth);

  // 4 Classical Vertical Stone Pilasters with molded bases & capitals
  for (const px of [-6.0, -2.55, 2.55, 6.0]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.84, 14.8, 0.36), trimStoneMat);
    pil.position.set(px, 8.0, 6.72);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.42, 0.52), trimStoneMat);
    cap.position.set(px, 15.25, 6.76);
    cGroup.add(pil, cap);
  }

  // Horizontal Molded Entablature & Cornice (y = 15.7..16.35)
  const architrave = new THREE.Mesh(new THREE.BoxGeometry(14.3, 0.38, 2.2), trimStoneMat);
  architrave.position.set(0, 15.72, 5.88);
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(14.9, 0.54, 2.48), trimStoneMat);
  cornice.position.set(0, 16.22, 5.95);
  cGroup.add(architrave, cornice);

  // Stepped Triangular Pediment (Timpano Triangolare Superiore, Photos 1 & 4!)
  const pedShape = new THREE.Shape([
    new THREE.Vector2(-7.0, 0),
    new THREE.Vector2(7.0, 0),
    new THREE.Vector2(0, 3.35),
  ]);
  const pedimentBody = new THREE.Mesh(
    new THREE.ExtrudeGeometry(pedShape, { depth: 1.5, bevelEnabled: false }),
    ashlarMat
  );
  pedimentBody.position.set(0, 16.45, 5.18);
  pedimentBody.castShadow = !isSoftwareGl;
  cGroup.add(pedimentBody);

  // Raking cornice molding slabs framing the triangular pediment slopes
  const rakingLen = Math.hypot(7.35, 3.5);
  const rakingAngle = Math.atan2(3.5, 7.35);
  const rakingL = new THREE.Mesh(new THREE.BoxGeometry(rakingLen, 0.38, 1.85), trimStoneMat);
  rakingL.position.set(-3.65, 18.22, 5.98);
  rakingL.rotation.z = rakingAngle;
  const rakingR = new THREE.Mesh(new THREE.BoxGeometry(rakingLen, 0.38, 1.85), trimStoneMat);
  rakingR.position.set(3.65, 18.22, 5.98);
  rakingR.rotation.z = -rakingAngle;
  cGroup.add(rakingL, rakingR);

  // Crown stone bell-cote acroterion (fastigio) + wrought-iron cross on pediment apex
  const acroBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.25, 0.82), trimStoneMat);
  acroBase.position.set(0, 20.3, 5.95);
  const acroCap = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.55, 4), trimStoneMat);
  acroCap.rotation.y = Math.PI / 4;
  acroCap.position.set(0, 21.15, 5.95);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 0.12), ironMat);
  crossV.position.set(0, 22.05, 5.95);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.11, 0.11), ironMat);
  crossH.position.set(0, 22.35, 5.95);
  cGroup.add(acroBase, acroCap, crossV, crossH);

  // Grand Central Arched Portal with Twin Flanking Pilasters & Classical Lintel
  for (const px of [-2.05, 2.05]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.58, 5.8, 0.52), trimStoneMat);
    jamb.position.set(px, 3.25, 6.76);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.05, 0.72), trimStoneMat);
    base.position.set(px, 0.85, 6.82);
    cGroup.add(jamb, base);
  }
  const portalEntablature = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.55, 0.72), trimStoneMat);
  portalEntablature.position.set(0, 6.52, 6.82);
  const portalArchTrim = new THREE.Mesh(
    new THREE.TorusGeometry(1.48, 0.22, 8, 18, Math.PI),
    trimStoneMat
  );
  portalArchTrim.position.set(0, 4.3, 6.78);
  const doorRect = new THREE.Mesh(new THREE.BoxGeometry(2.65, 4.0, 0.4), woodPortalMat);
  doorRect.position.set(0, 2.35, 6.66);
  const doorArch = new THREE.Mesh(
    new THREE.CylinderGeometry(1.32, 1.32, 0.4, 16, 1, false, 0, Math.PI),
    woodPortalMat
  );
  doorArch.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  doorArch.position.set(0, 4.3, 6.66);
  cGroup.add(portalEntablature, portalArchTrim, doorRect, doorArch);

  // Carved Stone Coat-of-Arms (Stemma) above portal (Photo 4)
  const stemma = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.42, 0.28, 8), trimStoneMat);
  stemma.rotation.x = Math.PI / 2;
  stemma.position.set(0, 8.35, 6.84);
  cGroup.add(stemma);

  // Upper Central Stone-Framed Rectangular Window with reflective glass
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.95, 0.44), trimStoneMat);
  winFrame.position.set(0, 11.7, 6.76);
  const winCornice = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.28, 0.62), trimStoneMat);
  winCornice.position.set(0, 13.28, 6.84);
  const winGlass = new THREE.Mesh(new THREE.BoxGeometry(1.62, 2.25, 0.48), glassMat);
  winGlass.position.set(0, 11.7, 6.8);
  cGroup.add(winFrame, winCornice, winGlass);

  // Wide Shallow Stone Steps & Apron (Photos 1 & 4)
  const apron = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.22, 2.1), darkStepMat);
  apron.position.set(0, 0.12, 7.65);
  apron.receiveShadow = !isSoftwareGl;
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.2, 1.0), darkStepMat);
  step1.position.set(0, 0.26, 7.25);
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.2, 0.68), darkStepMat);
  step2.position.set(0, 0.42, 7.05);
  cGroup.add(apron, step1, step2);

  // ============================================================================
  // Left Campanile (Flush South-West corner of facade, Photos 1 & 4)
  // Lower cream-stone shaft + slit windows + religious banner + circular white clock
  // + Upper 3-opening terracotta brick belfry with 3 bells + hipped roof + iron frame
  // ============================================================================
  const tx = -8.25;
  const tz = 4.65;

  const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(4.1, 17.6, 4.1), campanileShaftMat);
  towerShaft.position.set(tx, 8.8, tz);
  towerShaft.castShadow = !isSoftwareGl;
  towerShaft.receiveShadow = !isSoftwareGl;
  cGroup.add(towerShaft);

  // Narrow vertical slit windows on lower campanile front face (Photo 4)
  for (const sy of [9.6, 12.6]) {
    const slit = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.92, 0.16), glassMat);
    slit.position.set(tx, sy, tz + 2.02);
    cGroup.add(slit);
  }

  // Religious framed banner on lower campanile face (visible in Photo 4)
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 2.05, 0.12),
    new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.72 })
  );
  banner.position.set(tx, 5.2, tz + 2.05);
  cGroup.add(banner);

  // Circular white clock face on upper campanile shaft (y = 15.65)
  const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.14, 20), ironMat);
  clockRim.rotation.x = Math.PI / 2;
  clockRim.position.set(tx, 15.65, tz + 2.05);
  const clockDial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 0.8, 0.16, 20),
    new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.4 })
  );
  clockDial.rotation.x = Math.PI / 2;
  clockDial.position.set(tx, 15.65, tz + 2.06);
  cGroup.add(clockRim, clockDial);

  // Horizontal stone belt molding separating clock shaft from red-brick belfry
  const beltMold = new THREE.Mesh(new THREE.BoxGeometry(4.42, 0.34, 4.42), trimStoneMat);
  beltMold.position.set(tx, 17.55, tz);
  cGroup.add(beltMold);

  // Upper 3-opening Terracotta Brick Belfry (y = 17.7..21.3)
  const belfryY0 = 17.72;
  const belfryH = 3.55;
  // 4 Corner piers + 2 inner front piers + top lintel band
  for (const [px, pz] of [
    [-1.72, -1.72],
    [1.72, -1.72],
    [-1.72, 1.72],
    [1.72, 1.72],
  ]) {
    const cornerPier = new THREE.Mesh(new THREE.BoxGeometry(0.68, belfryH, 0.68), brickBelfryMat);
    cornerPier.position.set(tx + px, belfryY0 + belfryH * 0.5, tz + pz);
    cGroup.add(cornerPier);
  }
  for (const ix of [-0.62, 0.62]) {
    const midFront = new THREE.Mesh(new THREE.BoxGeometry(0.38, belfryH, 0.52), brickBelfryMat);
    midFront.position.set(tx + ix, belfryY0 + belfryH * 0.5, tz + 1.76);
    const midBack = new THREE.Mesh(new THREE.BoxGeometry(0.38, belfryH, 0.52), brickBelfryMat);
    midBack.position.set(tx + ix, belfryY0 + belfryH * 0.5, tz - 1.76);
    cGroup.add(midFront, midBack);
  }
  const belfryTopLintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.68, 4.2), brickBelfryMat);
  belfryTopLintel.position.set(tx, belfryY0 + belfryH - 0.15, tz);
  const belfryParapet = new THREE.Mesh(new THREE.BoxGeometry(4.15, 0.68, 4.15), brickBelfryMat);
  belfryParapet.position.set(tx, belfryY0 + 0.34, tz);
  const belfryEaves = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.28, 4.5), trimStoneMat);
  belfryEaves.position.set(tx, belfryY0 + belfryH + 0.22, tz);
  cGroup.add(belfryTopLintel, belfryParapet, belfryEaves);

  // 3 Bronze Bells visible inside the 3 belfry openings (Photo 4)
  for (const bx of [-1.14, 0, 1.14]) {
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.62, 10), bronzeMat);
    bell.position.set(tx + bx, belfryY0 + 2.25, tz + 0.35);
    cGroup.add(bell);
  }

  // Hipped Terracotta Roof on top of belfry + Wrought-Iron Bell Frame (Castelletto)
  const hippedRoof = new THREE.Mesh(new THREE.ConeGeometry(3.05, 1.35, 4), roofTileMat);
  hippedRoof.rotation.y = Math.PI / 4;
  hippedRoof.position.set(tx, belfryY0 + belfryH + 0.98, tz);
  cGroup.add(hippedRoof);

  for (const [fx, fz] of [
    [-0.55, 0],
    [0.55, 0],
  ]) {
    const frameBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.08), ironMat);
    frameBar.position.set(tx + fx, belfryY0 + belfryH + 2.1, tz + fz);
    cGroup.add(frameBar);
  }
  const frameCrossBar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.08), ironMat);
  frameCrossBar.position.set(tx, belfryY0 + belfryH + 2.55, tz);
  const topBell = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 0.38, 8), bronzeMat);
  topBell.position.set(tx, belfryY0 + belfryH + 2.28, tz);
  const topCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.08), ironMat);
  topCrossV.position.set(tx, belfryY0 + belfryH + 3.25, tz);
  const topCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.08), ironMat);
  topCrossH.position.set(tx, belfryY0 + belfryH + 3.45, tz);
  cGroup.add(frameCrossBar, topBell, topCrossV, topCrossH);

  group.add(cGroup);
}

// ============================================================================
// 3. Bespoke Surrounding Palazzi (Photos 1, 2, 3, 4, 5)
// ============================================================================

function findPiazzaFacingEdges(
  b: BuildingFootprint,
  piazzaCenter: LocalPoint
): Array<{
  p0: LocalPoint;
  p1: LocalPoint;
  midX: number;
  midZ: number;
  len: number;
  nx: number;
  nz: number;
  angle: number;
}> {
  const results: Array<{
    p0: LocalPoint;
    p1: LocalPoint;
    midX: number;
    midZ: number;
    len: number;
    nx: number;
    nz: number;
    angle: number;
  }> = [];
  for (let i = 0; i < b.points.length; i++) {
    const p0 = b.points[i];
    const p1 = b.points[(i + 1) % b.points.length];
    const ex = p1.x - p0.x;
    const ez = p1.z - p0.z;
    const len = Math.hypot(ex, ez);
    if (len < 4.5) continue;
    const midX = (p0.x + p1.x) * 0.5;
    const midZ = (p0.z + p1.z) * 0.5;
    let nx = -ez / len;
    let nz = ex / len;
    if (nx * (midX - b.center.x) + nz * (midZ - b.center.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const toPgX = piazzaCenter.x - midX;
    const toPgZ = piazzaCenter.z - midZ;
    const dPg = Math.hypot(toPgX, toPgZ) || 1;
    const dot = (nx * toPgX + nz * toPgZ) / dPg;
    if (dot > 0.38) {
      results.push({ p0, p1, midX, midZ, len, nx, nz, angle: Math.atan2(nx, nz) });
    }
  }
  results.sort((a, b2) => b2.len - a.len);
  return results;
}

function buildWindowBayWithShutter(
  geometriesToMerge: {
    stoneTrims: THREE.BufferGeometry[];
    greenShutters: THREE.BufferGeometry[];
    redShutters: THREE.BufferGeometry[];
    glassPanes: THREE.BufferGeometry[];
    ironRails: THREE.BufferGeometry[];
    woodDoors: THREE.BufferGeometry[];
  },
  wx: number,
  wy: number,
  wz: number,
  angle: number,
  opts: {
    shutter: 'green' | 'red' | 'cream' | 'none';
    hasBalcony: boolean;
    balconyWidth?: number;
    isDoorTall?: boolean;
  }
) {
  const h = opts.isDoorTall ? 2.15 : 1.55;
  const w = 1.08;

  const addBox = (
    target: THREE.BufferGeometry[],
    bw: number,
    bh: number,
    bd: number,
    lx: number,
    ly: number,
    lz: number
  ) => {
    const g = new THREE.BoxGeometry(bw, bh, bd);
    g.translate(lx, ly, lz);
    g.rotateY(angle);
    g.translate(wx, wy, wz);
    target.push(g);
  };

  // Stone surround + sill/lintel
  addBox(geometriesToMerge.stoneTrims, w + 0.24, 0.11, 0.22, 0, h * 0.5 + 0.05, 0.05);
  addBox(geometriesToMerge.stoneTrims, w + 0.28, 0.11, 0.24, 0, -h * 0.5 - 0.05, 0.06);
  addBox(geometriesToMerge.stoneTrims, 0.11, h, 0.14, -w * 0.5 - 0.05, 0, 0.02);
  addBox(geometriesToMerge.stoneTrims, 0.11, h, 0.14, w * 0.5 + 0.05, 0, 0.02);

  // Dark reflective glass pane recessed slightly behind surround
  addBox(geometriesToMerge.glassPanes, w - 0.04, h - 0.06, 0.06, 0, 0, 0.03);

  // Shutters (green louvered or red rolling shutter)
  if (opts.shutter === 'green') {
    const shL = new THREE.BoxGeometry(0.44, h - 0.04, 0.06);
    shL.translate(-0.22, 0, 0);
    shL.rotateY(-0.48);
    shL.translate(-w * 0.5 - 0.05, 0, 0.1);
    shL.rotateY(angle);
    shL.translate(wx, wy, wz);

    const shR = new THREE.BoxGeometry(0.44, h - 0.04, 0.06);
    shR.translate(0.22, 0, 0);
    shR.rotateY(0.48);
    shR.translate(w * 0.5 + 0.05, 0, 0.1);
    shR.rotateY(angle);
    shR.translate(wx, wy, wz);
    geometriesToMerge.greenShutters.push(shL, shR);
  } else if (opts.shutter === 'red') {
    // Partially lowered reddish-terracotta rolling shutter (avvolgibile, Photo 5!)
    addBox(geometriesToMerge.redShutters, w - 0.06, h * 0.72, 0.08, 0, h * 0.14, 0.06);
  } else if (opts.shutter === 'cream') {
    addBox(geometriesToMerge.stoneTrims, w - 0.06, h - 0.06, 0.08, 0, 0, 0.05);
  }

  // Wrought-iron balcony + slab + scroll corbel brackets
  if (opts.hasBalcony) {
    const bw = opts.balconyWidth ?? 2.05;
    const bd = 0.82;
    const baseY = -h * 0.5 - 0.08;
    addBox(geometriesToMerge.stoneTrims, bw, 0.15, bd, 0, baseY, bd * 0.5);
    // Stone corbels under balcony slab
    addBox(geometriesToMerge.stoneTrims, 0.16, 0.24, bd * 0.8, -bw * 0.36, baseY - 0.18, bd * 0.38);
    addBox(geometriesToMerge.stoneTrims, 0.16, 0.24, bd * 0.8, bw * 0.36, baseY - 0.18, bd * 0.38);
    // Iron top rails & pickets
    addBox(geometriesToMerge.ironRails, bw, 0.06, 0.06, 0, baseY + 0.92, bd - 0.04);
    addBox(geometriesToMerge.ironRails, 0.05, 0.06, bd, -bw * 0.5 + 0.03, baseY + 0.92, bd * 0.5);
    addBox(geometriesToMerge.ironRails, 0.05, 0.06, bd, bw * 0.5 - 0.03, baseY + 0.92, bd * 0.5);
    const picketStep = 0.26;
    for (let px = -bw * 0.45; px <= bw * 0.45 + 0.01; px += picketStep) {
      addBox(geometriesToMerge.ironRails, 0.035, 0.84, 0.035, px, baseY + 0.48, bd - 0.04);
    }
  }
}

function buildPiazzaSurroundingPalazzi(
  group: THREE.Group,
  osm: RiesiOsmData,
  terrain: TerrainModel,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  polyColliders: PolygonCollider2D[],
  windowGlassMats: THREE.MeshStandardMaterial[]
): Set<number> {
  const hiddenIds = new Set<number>();
  const pg = osm.piazzaGaribaldiCenter;
  const cm = osm.chiesaMadreCenter;

  const mergeBuckets = {
    stoneTrims: [] as THREE.BufferGeometry[],
    greenShutters: [] as THREE.BufferGeometry[],
    redShutters: [] as THREE.BufferGeometry[],
    glassPanes: [] as THREE.BufferGeometry[],
    ironRails: [] as THREE.BufferGeometry[],
    woodDoors: [] as THREE.BufferGeometry[],
    darkSteel: [] as THREE.BufferGeometry[],
    saracinesche: [] as THREE.BufferGeometry[],
    terracottaRoofs: [] as THREE.BufferGeometry[],
  };

  const caracasSignTex = createExactSignTexture(
    'CARACAS',
    { bg: '#15171a', fg: '#f8fafc', border: '#3f3f46' },
    maxAnisotropy
  );
  const caracasFoodTex = createExactSignTexture(
    'Caracas',
    { bg: '#121316', fg: '#f8fafc', italic: true, sub: 'FOOD' },
    maxAnisotropy
  );

  const plasterTex = createSicilianPlasterTextures(maxAnisotropy);
  const flatRoofTerraces: THREE.BufferGeometry[] = [];

  // Palette per Piazza palazzo slot matching Photos 1-5 (tuned against ACES exposure so none blow out to pure white)
  const slotAppearance: Record<
    Exclude<PiazzaPalazzoSlot, 'chiesa-madre' | 'campanile'>,
    { color: string; height: number; levels: number; slopedRoof: boolean }
  > = {
    'annex-ochre': { color: '#caa058', height: 6.9, levels: 2, slopedRoof: false },
    'sw-curved-palazzo': { color: '#d7c3a6', height: 14.0, levels: 4, slopedRoof: true },
    'nw-blush-palazzo': { color: '#cfaba0', height: 12.6, levels: 3, slopedRoof: false },
    'north-west-loggia': { color: '#cf9e65', height: 11.4, levels: 3, slopedRoof: true },
    'north-east-veranda': { color: '#d4bd7c', height: 11.4, levels: 3, slopedRoof: true },
    'east-ne-corner': { color: '#cf9f93', height: 12.2, levels: 3, slopedRoof: false },
    'east-caracas': { color: '#d6a141', height: 12.4, levels: 3, slopedRoof: false },
    'east-caracas-food': { color: '#b5a27d', height: 12.8, levels: 3, slopedRoof: false },
    'east-beige-grey': { color: '#a89f8d', height: 11.8, levels: 3, slopedRoof: false },
    'east-light-grey': { color: '#b2afa8', height: 11.6, levels: 3, slopedRoof: false },
  };

  for (const b of osm.buildings) {
    const slot = classifyPiazzaPalazzoSlot(b, pg, cm);
    if (!slot) continue;
    hiddenIds.add(b.id);

    // Add real polygon collider for every building surrounding Piazza Garibaldi
    if (b.points.length >= 3) {
      polyColliders.push(makePolygonCollider(`bldg-${b.id}`, b.points));
    }
    if (slot === 'chiesa-madre' || slot === 'campanile') continue;

    const spec = slotAppearance[slot];
    const shapePts: THREE.Vector2[] = [];
    for (const p of b.points) {
      const last = shapePts[shapePts.length - 1];
      if (!last || Math.hypot(p.x - last.x, -p.z - last.y) > 0.22) {
        shapePts.push(new THREE.Vector2(p.x, -p.z));
      }
    }
    if (shapePts.length < 3) continue;

    let minT = Infinity;
    let maxT = -Infinity;
    for (const p of b.points) {
      const h = terrain.getHeight(p.x, p.z);
      if (h < minT) minT = h;
      if (h > maxT) maxT = h;
    }
    const baseY = minT - 1.5;
    const topY = maxT + spec.height;
    const shape = new THREE.Shape(shapePts);

    // Building shell mass with weathered Sicilian plaster texture
    const wallGeo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(3, topY - baseY),
      bevelEnabled: false,
      curveSegments: 1,
    });
    wallGeo.rotateX(-Math.PI / 2);
    wallGeo.translate(0, baseY, 0);
    const wallMesh = new THREE.Mesh(
      wallGeo,
      new THREE.MeshStandardMaterial({
        map: plasterTex.map,
        normalMap: plasterTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        color: spec.color,
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    wallMesh.castShadow = !isSoftwareGl;
    wallMesh.receiveShadow = !isSoftwareGl;
    group.add(wallMesh);

    // Top projecting stone cornice + parapet/roof
    const corniceGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.24,
      bevelSegments: 1,
      curveSegments: 1,
    });
    corniceGeo.rotateX(-Math.PI / 2);
    corniceGeo.translate(0, topY - 0.2, 0);
    mergeBuckets.stoneTrims.push(corniceGeo);

    if (spec.slopedRoof) {
      const roofGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 1.15,
        bevelSize: -0.55,
        bevelSegments: 1,
        curveSegments: 1,
      });
      roofGeo.rotateX(-Math.PI / 2);
      roofGeo.translate(0, topY + 0.16, 0);
      mergeBuckets.terracottaRoofs.push(roofGeo);
    } else {
      const flatCap = new THREE.ExtrudeGeometry(shape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: -0.45,
        bevelSegments: 1,
        curveSegments: 1,
      });
      flatCap.rotateX(-Math.PI / 2);
      flatCap.translate(0, topY + 0.18, 0);
      flatRoofTerraces.push(flatCap);
    }

    // Bespoke Piazza-facing architectural facade details
    const facingEdges = findPiazzaFacingEdges(b, pg);
    if (facingEdges.length === 0) continue;
    const mainEdge = facingEdges[0];
    const ex = mainEdge.p1.x - mainEdge.p0.x;
    const ez = mainEdge.p1.z - mainEdge.p0.z;
    const faceAngle = mainEdge.angle;
    const groundY = maxT + 0.32;

    const placeOnEdge = (t: number, yOff: number, normalPush = 0.08) => ({
      x: mainEdge.p0.x + ex * t + mainEdge.nx * normalPush,
      y: groundY + yOff,
      z: mainEdge.p0.z + ez * t + mainEdge.nz * normalPush,
    });

    if (slot === 'nw-blush-palazzo') {
      // Photo 1 & 4: Right 3/4 is 3-story blush w/ green shutters & iron balconies;
      // South 1/4 near Chiesa Madre steps down with rooftop balustrade & MONTE ATM bay
      const bays = [0.16, 0.38, 0.62, 0.84];
      for (let bi = 0; bi < bays.length; bi++) {
        const t = bays[bi];
        for (let fl = 1; fl <= 2; fl++) {
          const wp = placeOnEdge(t, fl * 3.6 + 1.55);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: 'green',
            hasBalcony: bi >= 1,
            balconyWidth: 2.1,
            isDoorTall: bi >= 1,
          });
        }
      }
      // Rooftop balustrade accent above south bay (Photo 1 & 4)
      const balPos = placeOnEdge(0.14, spec.height + 0.55, -0.05);
      for (let k = -4; k <= 4; k++) {
        const bp = new THREE.BoxGeometry(0.11, 0.72, 0.11);
        bp.translate(k * 0.42, 0, 0);
        bp.rotateY(faceAngle);
        bp.translate(balPos.x, balPos.y, balPos.z);
        mergeBuckets.stoneTrims.push(bp);
      }
      const balRail = new THREE.BoxGeometry(4.0, 0.14, 0.24);
      balRail.rotateY(faceAngle);
      balRail.translate(balPos.x, balPos.y + 0.42, balPos.z);
      mergeBuckets.stoneTrims.push(balRail);

      // Ground floor: tall wrought-iron gate (cancello) + dark shop recess + ATM fascia
      const gatePos = placeOnEdge(0.68, 1.85, 0.06);
      const gateFrame = new THREE.BoxGeometry(2.8, 3.6, 0.18);
      gateFrame.rotateY(faceAngle);
      gateFrame.translate(gatePos.x, gatePos.y, gatePos.z);
      mergeBuckets.darkSteel.push(gateFrame);
      for (let gx = -1.1; gx <= 1.11; gx += 0.28) {
        const bar = new THREE.BoxGeometry(0.05, 3.4, 0.06);
        bar.translate(gx, 0, 0.08);
        bar.rotateY(faceAngle);
        bar.translate(gatePos.x, gatePos.y, gatePos.z);
        mergeBuckets.ironRails.push(bar);
      }
      const shopPos = placeOnEdge(0.22, 1.5, 0.06);
      const shopRecess = new THREE.BoxGeometry(3.2, 2.9, 0.18);
      shopRecess.rotateY(faceAngle);
      shopRecess.translate(shopPos.x, shopPos.y, shopPos.z);
      mergeBuckets.darkSteel.push(shopRecess);
    } else if (slot === 'north-west-loggia') {
      // Photo 2 North Left: 3-story ochre palazzo with recessed brown-railed loggias
      const bays = [0.16, 0.36, 0.56, 0.78, 0.92];
      for (const t of bays) {
        for (let fl = 1; fl <= 2; fl++) {
          const wp = placeOnEdge(t, fl * 3.35 + 1.5);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: t > 0.72 ? 'green' : 'none',
            hasBalcony: true,
            balconyWidth: 2.35,
            isDoorTall: true,
          });
        }
        const gp = placeOnEdge(t, 1.35, 0.05);
        const gDoor = new THREE.BoxGeometry(1.9, 2.7, 0.14);
        gDoor.rotateY(faceAngle);
        gDoor.translate(gp.x, gp.y, gp.z);
        mergeBuckets.glassPanes.push(gDoor);
      }
    } else if (slot === 'north-east-veranda') {
      // Photo 2 North Right: 3-story pale yellow corner palazzo with 4-bay glazed rooftop veranda
      for (const t of [0.28, 0.72]) {
        for (let fl = 1; fl <= 2; fl++) {
          const wp = placeOnEdge(t, fl * 3.35 + 1.5);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: 'green',
            hasBalcony: true,
            balconyWidth: 2.2,
            isDoorTall: true,
          });
        }
      }
      // 4-Bay Glazed Rooftop Veranda (Veranda Vetrata, Photo 2)
      const verCenter = placeOnEdge(0.5, spec.height + 1.08, -0.25);
      const verW = Math.min(mainEdge.len * 0.88, 6.2);
      const verFrame = new THREE.BoxGeometry(verW, 2.0, 2.4);
      verFrame.rotateY(faceAngle);
      verFrame.translate(verCenter.x, verCenter.y, verCenter.z);
      mergeBuckets.woodDoors.push(verFrame);
      const verGlass = new THREE.BoxGeometry(verW - 0.36, 1.48, 2.48);
      verGlass.rotateY(faceAngle);
      verGlass.translate(verCenter.x, verCenter.y + 0.06, verCenter.z);
      mergeBuckets.glassPanes.push(verGlass);
      for (const mx of [-0.37, -0.12, 0.12, 0.37]) {
        const mullion = new THREE.BoxGeometry(0.11, 1.56, 2.54);
        mullion.translate(mx * verW, 0.05, 0);
        mullion.rotateY(faceAngle);
        mullion.translate(verCenter.x, verCenter.y, verCenter.z);
        mergeBuckets.woodDoors.push(mullion);
      }
      const verRoof = new THREE.BoxGeometry(verW + 0.45, 0.22, 2.8);
      verRoof.rotateY(faceAngle);
      verRoof.translate(verCenter.x, verCenter.y + 1.06, verCenter.z);
      mergeBuckets.terracottaRoofs.push(verRoof);
    } else if (slot === 'east-caracas') {
      // Photo 5: Golden-yellow 3-story palazzo with 4 green-shuttered balcony bays,
      // left arched stone doorway + black CARACAS shop fascia & black cantilevered awning
      const bays = [0.14, 0.38, 0.62, 0.86];
      for (const t of bays) {
        for (let fl = 1; fl <= 2; fl++) {
          const wp = placeOnEdge(t, fl * 3.7 + 1.55);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: 'green',
            hasBalcony: true,
            balconyWidth: 2.35,
            isDoorTall: true,
          });
        }
      }

      // Far-left carved pale stone arched portal + wood double doors (Photo 5 left)
      const portalPos = placeOnEdge(0.14, 1.58, 0.1);
      const pStone = new THREE.BoxGeometry(2.35, 3.3, 0.26);
      pStone.rotateY(faceAngle);
      pStone.translate(portalPos.x, portalPos.y, portalPos.z);
      mergeBuckets.stoneTrims.push(pStone);
      const pWood = new THREE.BoxGeometry(1.45, 2.75, 0.3);
      pWood.rotateY(faceAngle);
      pWood.translate(portalPos.x, portalPos.y - 0.12, portalPos.z);
      mergeBuckets.woodDoors.push(pWood);

      // Right 3/4: Black CARACAS bar storefront wall, sign & sloped black awning
      const barPos = placeOnEdge(0.64, 1.65, 0.11);
      const barSpan = mainEdge.len * 0.62;
      const blackFront = new THREE.BoxGeometry(barSpan, 3.3, 0.22);
      blackFront.rotateY(faceAngle);
      blackFront.translate(barPos.x, barPos.y, barPos.z);
      mergeBuckets.darkSteel.push(blackFront);

      const barGlass = new THREE.BoxGeometry(1.75, 2.45, 0.28);
      barGlass.rotateY(faceAngle);
      barGlass.translate(barPos.x, barPos.y - 0.35, barPos.z);
      mergeBuckets.glassPanes.push(barGlass);

      // Cantilevered black awning (tenda nera, Photo 5)
      const awningPos = placeOnEdge(0.64, 2.68, 0.86);
      const awning = new THREE.BoxGeometry(barSpan * 0.72, 0.12, 1.55);
      awning.rotateX(0.24);
      awning.rotateY(faceAngle);
      awning.translate(awningPos.x, awningPos.y, awningPos.z);
      mergeBuckets.darkSteel.push(awning);

      // Black & White "CARACAS" Signboard proud of fascia above awning (Photo 5)
      const signPos = placeOnEdge(0.64, 3.36, 0.3);
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.15, 0.68, 0.12),
        new THREE.MeshStandardMaterial({
          map: caracasSignTex,
          emissiveMap: caracasSignTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.18,
          roughness: 0.34,
        })
      );
      signMesh.position.set(signPos.x, signPos.y, signPos.z);
      signMesh.rotation.y = faceAngle;
      group.add(signMesh);
    } else if (slot === 'east-caracas-food') {
      // Photo 5 center-right: Narrow 3.5-story ochre building w/ open steel rooftop pergola,
      // green shutters on fl2, reddish rolling shutters on fl1, black arched Caracas FOOD doorway
      for (const t of [0.28, 0.72]) {
        const w2 = placeOnEdge(t, 2 * 3.7 + 1.55);
        buildWindowBayWithShutter(mergeBuckets, w2.x, w2.y, w2.z, faceAngle, {
          shutter: 'green',
          hasBalcony: true,
          balconyWidth: 2.2,
          isDoorTall: true,
        });
        const w1 = placeOnEdge(t, 1 * 3.7 + 1.55);
        buildWindowBayWithShutter(mergeBuckets, w1.x, w1.y, w1.z, faceAngle, {
          shutter: 'red',
          hasBalcony: true,
          balconyWidth: 2.2,
          isDoorTall: true,
        });
      }

      // Open slender steel rooftop pergola frame above cornice (Photos 3 & 5)
      const pergC = placeOnEdge(0.5, spec.height + 1.15, -0.45);
      const pSpan = Math.min(mainEdge.len * 0.85, 5.2);
      for (const px of [-pSpan * 0.45, 0, pSpan * 0.45]) {
        for (const pz of [-0.55, 0.55]) {
          const post = new THREE.BoxGeometry(0.055, 2.0, 0.055);
          post.translate(px, 0, pz);
          post.rotateY(faceAngle);
          post.translate(pergC.x, pergC.y, pergC.z);
          mergeBuckets.saracinesche.push(post);
        }
      }
      for (const rz of [-0.55, 0.55]) {
        const rail = new THREE.BoxGeometry(pSpan, 0.06, 0.06);
        rail.translate(0, 1.0, rz);
        rail.rotateY(faceAngle);
        rail.translate(pergC.x, pergC.y, pergC.z);
        mergeBuckets.saracinesche.push(rail);
      }
      for (let rx = -pSpan * 0.45; rx <= pSpan * 0.45 + 0.01; rx += pSpan * 0.225) {
        const rafter = new THREE.BoxGeometry(0.045, 0.055, 1.35);
        rafter.translate(rx, 1.0, 0);
        rafter.rotateY(faceAngle);
        rafter.translate(pergC.x, pergC.y, pergC.z);
        mergeBuckets.saracinesche.push(rafter);
      }

      // Black arched "Caracas FOOD" doorway (left bay) + dark wood double doors (right bay)
      const cfPos = placeOnEdge(0.32, 1.65, 0.14);
      const cfArch = new THREE.Mesh(
        new THREE.BoxGeometry(2.25, 3.25, 0.18),
        new THREE.MeshStandardMaterial({
          map: caracasFoodTex,
          emissiveMap: caracasFoodTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.18,
          roughness: 0.38,
        })
      );
      cfArch.position.set(cfPos.x, cfPos.y, cfPos.z);
      cfArch.rotation.y = faceAngle;
      group.add(cfArch);

      const rightDoorPos = placeOnEdge(0.75, 1.45, 0.08);
      const rDoor = new THREE.BoxGeometry(1.85, 2.8, 0.16);
      rDoor.rotateY(faceAngle);
      rDoor.translate(rightDoorPos.x, rightDoorPos.y, rightDoorPos.z);
      mergeBuckets.woodDoors.push(rDoor);
    } else if (slot === 'east-beige-grey') {
      // Photo 5 right: weathered beige-grey 3-story w/ red rolling shutter & closed metal saracinesca
      const w2 = placeOnEdge(0.5, 2 * 3.55 + 1.5);
      buildWindowBayWithShutter(mergeBuckets, w2.x, w2.y, w2.z, faceAngle, {
        shutter: 'cream',
        hasBalcony: true,
        balconyWidth: 1.9,
      });
      const w1 = placeOnEdge(0.5, 1 * 3.55 + 1.5);
      buildWindowBayWithShutter(mergeBuckets, w1.x, w1.y, w1.z, faceAngle, {
        shutter: 'red',
        hasBalcony: true,
        balconyWidth: 2.0,
        isDoorTall: true,
      });
      const sarPos = placeOnEdge(0.5, 1.32, 0.08);
      const sar = new THREE.BoxGeometry(2.15, 2.55, 0.16);
      sar.rotateY(faceAngle);
      sar.translate(sarPos.x, sarPos.y, sarPos.z);
      mergeBuckets.saracinesche.push(sar);
    } else {
      // Clean Sicilian balconies & dark shutters for sw-curved-palazzo, east-ne-corner, east-light-grey, annex-ochre
      const bayCount = mainEdge.len > 12 ? 3 : mainEdge.len > 7 ? 2 : 1;
      for (let fl = 1; fl < spec.levels; fl++) {
        for (let k = 0; k < bayCount; k++) {
          const t = bayCount === 1 ? 0.5 : 0.2 + (k / (bayCount - 1)) * 0.6;
          const wp = placeOnEdge(t, fl * 3.3 + 1.45);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: slot === 'east-ne-corner' ? 'green' : 'none',
            hasBalcony: slot !== 'annex-ochre',
            balconyWidth: 2.0,
            isDoorTall: slot !== 'annex-ochre',
          });
        }
      }
      const dp = placeOnEdge(0.5, 1.32, 0.08);
      const door = new THREE.BoxGeometry(1.5, 2.5, 0.16);
      door.rotateY(faceAngle);
      door.translate(dp.x, dp.y, dp.z);
      mergeBuckets.woodDoors.push(door);
    }
  }

  // Merge each material bucket into a single crisp draw call
  const emitMerged = (
    geos: THREE.BufferGeometry[],
    mat: THREE.MeshStandardMaterial,
    castShadow = false
  ) => {
    const merged = safeMerge(geos);
    if (!merged) return;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = castShadow && !isSoftwareGl;
    m.receiveShadow = !isSoftwareGl;
    group.add(m);
  };

  emitMerged(mergeBuckets.stoneTrims, new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.78 }));
  emitMerged(mergeBuckets.greenShutters, new THREE.MeshStandardMaterial({ color: '#243c2c', roughness: 0.74 }));
  emitMerged(mergeBuckets.redShutters, new THREE.MeshStandardMaterial({ color: '#a1483f', roughness: 0.68 }));
  emitMerged(mergeBuckets.ironRails, new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.42, metalness: 0.8 }));
  emitMerged(mergeBuckets.woodDoors, new THREE.MeshStandardMaterial({ color: '#472c1c', roughness: 0.75 }));
  emitMerged(mergeBuckets.darkSteel, new THREE.MeshStandardMaterial({ color: '#16181c', roughness: 0.45, metalness: 0.35 }));
  emitMerged(mergeBuckets.saracinesche, new THREE.MeshStandardMaterial({ color: '#787e85', roughness: 0.56, metalness: 0.45 }));
  emitMerged(mergeBuckets.terracottaRoofs, new THREE.MeshStandardMaterial({ color: '#a85337', roughness: 0.78 }), true);
  emitMerged(flatRoofTerraces, new THREE.MeshStandardMaterial({ color: '#7b756c', roughness: 0.88 }));

  const glassMat = new THREE.MeshStandardMaterial({
    color: '#111923',
    roughness: 0.14,
    metalness: 0.48,
    emissive: new THREE.Color('#ffaa44'),
    emissiveIntensity: 0.03,
  });
  windowGlassMats.push(glassMat);
  emitMerged(mergeBuckets.glassPanes, glassMat);

  return hiddenIds;
}

// ============================================================================
// 4. Street Furniture: 3-Lantern & 4-Lantern Lamps, Pots, Parasols, Chairs & Tables
// ============================================================================

function buildPiazzaStreetFurniture(
  group: THREE.Group,
  osm: RiesiOsmData,
  terrain: TerrainModel,
  axisAngle: number,
  isSoftwareGl: boolean,
  maxAnisotropy: number,
  circleColliders: CircleCollider2D[],
  elderSeatAnchors: ElderSeatAnchor[],
  nightLights: THREE.PointLight[],
  lampGlassMats: THREE.MeshStandardMaterial[]
) {
  const pg = osm.piazzaGaribaldiCenter;
  const pLoc = (along: number, across: number) =>
    piazzaLocalToWorld(along, across, pg, axisAngle);

  const blackIronMat = new THREE.MeshStandardMaterial({
    color: '#191b1f',
    roughness: 0.38,
    metalness: 0.82,
  });
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: '#fff6dc',
    emissive: new THREE.Color('#ffb244'),
    emissiveIntensity: 0.15,
    roughness: 0.24,
  });
  lampGlassMats.push(lanternGlassMat);

  // 4a. Ornamental 3-Lantern Black Streetlamps (Photos 2, 4, 5)
  // 1 top central hexagonal lantern + 2 S-curved symmetrical side arms!
  const lampBase = new THREE.CylinderGeometry(0.18, 0.3, 1.05, 8);
  lampBase.translate(0, 0.525, 0);
  const lampCollar = new THREE.CylinderGeometry(0.22, 0.14, 0.22, 8);
  lampCollar.translate(0, 1.12, 0);
  const lampShaft = new THREE.CylinderGeometry(0.065, 0.11, 3.65, 8);
  lampShaft.translate(0, 2.95, 0);

  const lampIronParts: THREE.BufferGeometry[] = [lampBase, lampCollar, lampShaft];
  const lampGlassParts: THREE.BufferGeometry[] = [];

  const addHexLantern = (lx: number, ly: number, lz: number, scale = 1.0) => {
    const capBottom = new THREE.CylinderGeometry(0.14 * scale, 0.08 * scale, 0.12 * scale, 6);
    capBottom.translate(lx, ly - 0.18 * scale, lz);
    const roof = new THREE.ConeGeometry(0.24 * scale, 0.22 * scale, 6);
    roof.translate(lx, ly + 0.24 * scale, lz);
    const finial = new THREE.ConeGeometry(0.04 * scale, 0.16 * scale, 6);
    finial.translate(lx, ly + 0.4 * scale, lz);
    lampIronParts.push(capBottom, roof, finial);

    const glass = new THREE.CylinderGeometry(0.18 * scale, 0.12 * scale, 0.32 * scale, 6);
    glass.translate(lx, ly, lz);
    lampGlassParts.push(glass);
  };

  // Top center lantern
  addHexLantern(0, 5.2, 0, 1.05);
  // 2 symmetrical S-curved side arms + side lanterns
  for (const dir of [-1, 1]) {
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 4.35, 0),
      new THREE.Vector3(dir * 0.38, 4.48, 0),
      new THREE.Vector3(dir * 0.72, 4.72, 0),
    ]);
    const armTube = new THREE.TubeGeometry(armCurve, 10, 0.036, 6, false);
    lampIronParts.push(armTube);
    addHexLantern(dir * 0.72, 4.95, 0, 0.94);
  }

  const threeLampLocal: Array<[number, number, number]> = [
    [-4.5, -0.5, 0], // Center-North hero lamp (Photo 2)
    [-16.5, -0.2, 0.2], // North promenade axis
    [-5.5, 7.2, Math.PI * 0.5], // East CARACAS promenade (Photo 5)
    [7.5, 7.2, Math.PI * 0.5], // East Caracas FOOD promenade (Photo 5)
    [6.5, -7.2, 0], // West Sagrato promenade
  ];

  const threePoleInst = new THREE.InstancedMesh(
    safeMerge(lampIronParts)!,
    blackIronMat,
    threeLampLocal.length
  );
  const threeGlassInst = new THREE.InstancedMesh(
    safeMerge(lampGlassParts)!,
    lanternGlassMat,
    threeLampLocal.length
  );
  threePoleInst.castShadow = !isSoftwareGl;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < threeLampLocal.length; i++) {
    const [al, ac, rot] = threeLampLocal[i];
    const p = pLoc(al, ac);
    const y = terrain.getHeight(p.x, p.z) + 0.4;
    dummy.position.set(p.x, y, p.z);
    dummy.rotation.set(0, axisAngle + rot, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    threePoleInst.setMatrixAt(i, dummy.matrix);
    threeGlassInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.42, kind: 'lamp' });

    // Attach 4 warm PointLights for dusk/night illumination across the Piazza
    if (i < 4) {
      const pl = new THREE.PointLight('#ffbe6b', 0, 24, 1.55);
      pl.position.set(p.x, y + 4.9, p.z);
      group.add(pl);
      nightLights.push(pl);
    }
  }
  threePoleInst.instanceMatrix.needsUpdate = true;
  threeGlassInst.instanceMatrix.needsUpdate = true;
  threePoleInst.computeBoundingSphere();
  threeGlassInst.computeBoundingSphere();
  group.add(threePoleInst, threeGlassInst);

  // 4b. NW & SW 4-Lantern Streetlamps + NW Sidewalk Small Pruned Trees (Photos 1 & 4)
  const fourIronParts: THREE.BufferGeometry[] = [
    lampBase.clone(),
    lampShaft.clone(),
  ];
  const fourGlassParts: THREE.BufferGeometry[] = [];
  for (let a = 0; a < 4; a++) {
    const ang = (a / 4) * Math.PI * 2 + Math.PI * 0.25;
    const arm = new THREE.BoxGeometry(0.7, 0.06, 0.06);
    arm.translate(0.35, 0, 0);
    arm.rotateY(ang);
    arm.translate(0, 4.75, 0);
    fourIronParts.push(arm);
    const hood = new THREE.ConeGeometry(0.22, 0.16, 6);
    hood.translate(Math.cos(ang) * 0.68, 5.2, -Math.sin(ang) * 0.68);
    fourIronParts.push(hood);
    const bulb = new THREE.CylinderGeometry(0.16, 0.11, 0.34, 6);
    bulb.translate(Math.cos(ang) * 0.68, 4.98, -Math.sin(ang) * 0.68);
    fourGlassParts.push(bulb);
  }
  const fourLampSpots: Array<[number, number]> = [
    [-15.5, -14.2],
    [-4.0, -14.2],
    [14.0, -14.2],
  ];
  const fourPoles = new THREE.InstancedMesh(safeMerge(fourIronParts)!, blackIronMat, fourLampSpots.length);
  const fourGlasses = new THREE.InstancedMesh(safeMerge(fourGlassParts)!, lanternGlassMat, fourLampSpots.length);
  for (let i = 0; i < fourLampSpots.length; i++) {
    const p = pLoc(fourLampSpots[i][0], fourLampSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    fourPoles.setMatrixAt(i, dummy.matrix);
    fourGlasses.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.42, kind: 'lamp' });
    if (i < 2) {
      const pl = new THREE.PointLight('#ffbe6b', 0, 22, 1.55);
      pl.position.set(p.x, terrain.getHeight(p.x, p.z) + 5.2, p.z);
      group.add(pl);
      nightLights.push(pl);
    }
  }
  fourPoles.instanceMatrix.needsUpdate = true;
  fourGlasses.instanceMatrix.needsUpdate = true;
  fourPoles.computeBoundingSphere();
  fourGlasses.computeBoundingSphere();
  group.add(fourPoles, fourGlasses);

  // 4c. Terracotta Flowerpots with Small Ornamental Citrus Trees (Photo 2 right-center)
  const terracottaMat = new THREE.MeshStandardMaterial({ color: '#b45a3d', roughness: 0.8 });
  const barkMat = new THREE.MeshStandardMaterial({ color: '#5c402c', roughness: 0.92 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#4d7c34', roughness: 0.76 });

  const potGeo = new THREE.CylinderGeometry(0.42, 0.3, 0.56, 12);
  potGeo.translate(0, 0.28, 0);
  const potRim = new THREE.CylinderGeometry(0.46, 0.44, 0.08, 12);
  potRim.translate(0, 0.55, 0);
  const mergedPotGeo = safeMerge([potGeo, potRim])!;

  const citrusTrunk = new THREE.CylinderGeometry(0.045, 0.065, 1.05, 6);
  citrusTrunk.translate(0, 1.05, 0);
  const citrusLeafA = new THREE.DodecahedronGeometry(0.62, 1);
  citrusLeafA.translate(0, 1.85, 0);
  const citrusLeafB = new THREE.DodecahedronGeometry(0.42, 1);
  citrusLeafB.translate(0.24, 2.05, -0.18);
  const citrusLeavesGeo = safeMerge([citrusLeafA, citrusLeafB])!;

  const terracottaSpots: Array<[number, number]> = [
    [-1.5, 4.2], // Foreground right terracotta pot in Photo 2
    [-8.5, 3.8], // Mid-back terracotta pot in Photo 2
    [2.0, 9.6], // Caracas entrance pot
    [9.2, 9.6], // Caracas FOOD entrance pot
  ];
  const potInst = new THREE.InstancedMesh(mergedPotGeo, terracottaMat, terracottaSpots.length);
  const potTrunkInst = new THREE.InstancedMesh(citrusTrunk, barkMat, terracottaSpots.length);
  const potLeafInst = new THREE.InstancedMesh(citrusLeavesGeo, leafMat, terracottaSpots.length);
  potInst.castShadow = !isSoftwareGl;
  potLeafInst.castShadow = !isSoftwareGl;

  for (let i = 0; i < terracottaSpots.length; i++) {
    const p = pLoc(terracottaSpots[i][0], terracottaSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle + i * 1.1, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    potInst.setMatrixAt(i, dummy.matrix);
    potTrunkInst.setMatrixAt(i, dummy.matrix);
    potLeafInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.62, kind: 'planter' });
  }
  potInst.instanceMatrix.needsUpdate = true;
  potTrunkInst.instanceMatrix.needsUpdate = true;
  potLeafInst.instanceMatrix.needsUpdate = true;
  potInst.computeBoundingSphere();
  potTrunkInst.computeBoundingSphere();
  potLeafInst.computeBoundingSphere();
  group.add(potInst, potTrunkInst, potLeafInst);

  // 4d. Closed White Parasols (Ombrelloni bianchi chiusi) on round stone bases (Photos 2 & 5)
  const stoneBaseGeo = new THREE.CylinderGeometry(0.52, 0.56, 0.14, 14);
  stoneBaseGeo.translate(0, 0.07, 0);
  const umbPoleGeo = new THREE.CylinderGeometry(0.035, 0.045, 2.86, 8);
  umbPoleGeo.translate(0, 1.44, 0);
  const umbUpperGeo = new THREE.CylinderGeometry(0.055, 0.25, 1.58, 12);
  umbUpperGeo.translate(0, 2.02, 0);
  const umbSkirtGeo = new THREE.CylinderGeometry(0.25, 0.18, 0.34, 12);
  umbSkirtGeo.translate(0, 1.06, 0);
  const umbFinialGeo = new THREE.CylinderGeometry(0.02, 0.055, 0.14, 8);
  umbFinialGeo.translate(0, 2.88, 0);

  const parasolSpots: Array<[number, number]> = [
    [-3.0, -1.3], // Center closed parasol beside 3-lantern lamp (Photo 2)
    [-2.5, -7.8], // Left closed parasol (Photo 2)
    [-8.0, 8.8], // Caracas patio parasol 1 (Photo 5)
    [-4.0, 8.8], // Caracas patio parasol 2 (Photo 5)
    [0.0, 8.8], // Caracas patio parasol 3 (Photo 5)
  ];

  const pBaseMat = new THREE.MeshStandardMaterial({ color: '#ddd6c7', roughness: 0.72 });
  const pPoleMat = new THREE.MeshStandardMaterial({ color: '#e4e4e7', roughness: 0.4, metalness: 0.45 });
  const pClothMat = new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.8 });

  const paraBases = new THREE.InstancedMesh(stoneBaseGeo, pBaseMat, parasolSpots.length);
  const paraPoles = new THREE.InstancedMesh(umbPoleGeo, pPoleMat, parasolSpots.length);
  const paraCloths = new THREE.InstancedMesh(
    safeMerge([umbUpperGeo, umbSkirtGeo, umbFinialGeo])!,
    pClothMat,
    parasolSpots.length
  );
  paraCloths.castShadow = !isSoftwareGl;

  for (let i = 0; i < parasolSpots.length; i++) {
    const p = pLoc(parasolSpots[i][0], parasolSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle + i * 0.5, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    paraBases.setMatrixAt(i, dummy.matrix);
    paraPoles.setMatrixAt(i, dummy.matrix);
    paraCloths.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.65, kind: 'parasol' });
  }
  paraBases.instanceMatrix.needsUpdate = true;
  paraPoles.instanceMatrix.needsUpdate = true;
  paraCloths.instanceMatrix.needsUpdate = true;
  paraBases.computeBoundingSphere();
  paraPoles.computeBoundingSphere();
  paraCloths.computeBoundingSphere();
  group.add(paraBases, paraPoles, paraCloths);

  // 4e. White Outdoor Café Tables & Chairs outside CARACAS (Photo 5)
  const whitePlasticMat = new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.52 });
  const woodChairMat = new THREE.MeshStandardMaterial({ color: '#5c3c24', roughness: 0.72 });

  const tblTop = new THREE.BoxGeometry(0.84, 0.05, 0.84);
  tblTop.translate(0, 0.74, 0);
  const tblLeg = new THREE.CylinderGeometry(0.05, 0.24, 0.74, 8);
  tblLeg.translate(0, 0.37, 0);
  const tableGeo = safeMerge([tblTop, tblLeg])!;

  const seatGeo = new THREE.BoxGeometry(0.46, 0.05, 0.44);
  seatGeo.translate(0, 0.45, 0);
  const backGeo = new THREE.BoxGeometry(0.46, 0.42, 0.05);
  backGeo.translate(0, 0.68, -0.2);
  const armL = new THREE.BoxGeometry(0.05, 0.22, 0.4);
  armL.translate(-0.21, 0.56, -0.02);
  const armR = new THREE.BoxGeometry(0.05, 0.22, 0.4);
  armR.translate(0.21, 0.56, -0.02);
  const legPositions = [
    [-0.19, 0.22, -0.18],
    [0.19, 0.22, -0.18],
    [-0.19, 0.22, 0.18],
    [0.19, 0.22, 0.18],
  ];
  const chairParts: THREE.BufferGeometry[] = [seatGeo, backGeo, armL, armR];
  for (const [lx, ly, lz] of legPositions) {
    const leg = new THREE.CylinderGeometry(0.025, 0.02, 0.44, 6);
    leg.translate(lx, ly, lz);
    chairParts.push(leg);
  }
  const chairGeo = safeMerge(chairParts)!;

  const caracasTableSpots: Array<[number, number]> = [
    [-9.2, 8.2],
    [-6.6, 8.2],
    [-3.6, 8.2],
    [-0.8, 8.2],
  ];
  const tblInst = new THREE.InstancedMesh(tableGeo, whitePlasticMat, caracasTableSpots.length);
  const caracasChairSpots: Array<{ x: number; z: number; yaw: number }> = [];
  for (let i = 0; i < caracasTableSpots.length; i++) {
    const p = pLoc(caracasTableSpots[i][0], caracasTableSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    tblInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.72, kind: 'table' });

    for (const [ox, oz, cyaw] of [
      [-0.65, 0, Math.PI * 0.5],
      [0.65, 0, -Math.PI * 0.5],
      [0, -0.65, 0],
    ]) {
      const cp = pLoc(caracasTableSpots[i][0] + ox, caracasTableSpots[i][1] + oz);
      caracasChairSpots.push({ x: cp.x, z: cp.z, yaw: axisAngle + cyaw });
    }
  }
  tblInst.instanceMatrix.needsUpdate = true;
  tblInst.computeBoundingSphere();
  group.add(tblInst);

  const cChairInst = new THREE.InstancedMesh(chairGeo, whitePlasticMat, caracasChairSpots.length);
  for (let i = 0; i < caracasChairSpots.length; i++) {
    const cs = caracasChairSpots[i];
    dummy.position.set(cs.x, terrain.getHeight(cs.x, cs.z) + 0.4, cs.z);
    dummy.rotation.set(0, cs.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    cChairInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: cs.x, z: cs.z, r: 0.36, kind: 'chair' });
  }
  cChairInst.instanceMatrix.needsUpdate = true;
  cChairInst.computeBoundingSphere();
  group.add(cChairInst);

  // 4f. Seated Elders' Chair Cluster facing Chiesa Madre (Photo 4 foreground!)
  const elderClusterSpecs: Array<{
    along: number;
    across: number;
    yawOffset: number;
    wood: boolean;
    hasNewspaper: boolean;
  }> = [
    { along: 10.6, across: -1.8, yawOffset: -0.95, wood: false, hasNewspaper: false },
    { along: 11.4, across: 0.1, yawOffset: -1.35, wood: false, hasNewspaper: true },
    { along: 10.2, across: 1.5, yawOffset: -1.85, wood: true, hasNewspaper: false },
    { along: 8.9, across: 0.8, yawOffset: -2.25, wood: true, hasNewspaper: false },
  ];

  const newsTex = createNewspaperTexture(maxAnisotropy);
  const newsMat = new THREE.MeshStandardMaterial({ map: newsTex, roughness: 0.82, side: THREE.DoubleSide });

  for (const ec of elderClusterSpecs) {
    const p = pLoc(ec.along, ec.across);
    const py = terrain.getHeight(p.x, p.z) + 0.4;
    const chairYaw = axisAngle + ec.yawOffset;
    const chairMesh = new THREE.Mesh(chairGeo, ec.wood ? woodChairMat : whitePlasticMat);
    chairMesh.position.set(p.x, py, p.z);
    chairMesh.rotation.y = chairYaw;
    chairMesh.castShadow = !isSoftwareGl;
    group.add(chairMesh);

    circleColliders.push({ x: p.x, z: p.z, r: 0.42, kind: 'chair' });
    elderSeatAnchors.push({
      x: p.x + Math.sin(chairYaw) * 0.06,
      y: py,
      z: p.z + Math.cos(chairYaw) * 0.06,
      yaw: chairYaw,
      hasNewspaper: ec.hasNewspaper,
    });

    if (ec.hasNewspaper) {
      // Open folded newspaper held in front of the seated reader (Photo 4!)
      const sheetL = new THREE.BoxGeometry(0.24, 0.3, 0.015);
      sheetL.rotateY(0.32);
      sheetL.translate(-0.1, 0, 0);
      const sheetR = new THREE.BoxGeometry(0.24, 0.3, 0.015);
      sheetR.rotateY(-0.32);
      sheetR.translate(0.1, 0, 0);
      const paper = new THREE.Mesh(safeMerge([sheetL, sheetR])!, newsMat);
      paper.position.set(
        p.x + Math.sin(chairYaw) * 0.46,
        py + 1.05,
        p.z + Math.cos(chairYaw) * 0.46
      );
      paper.rotation.set(-0.35, chairYaw, 0);
      group.add(paper);
    }
  }

  // 4g. Pale Travertine Slab Benches + Limestone Totem Fountain + Perimeter Bollards
  const benchSlab = new THREE.BoxGeometry(2.1, 0.16, 0.62);
  benchSlab.translate(0, 0.45, 0);
  const footL = new THREE.BoxGeometry(0.26, 0.38, 0.56);
  footL.translate(-0.72, 0.19, 0);
  const footR = new THREE.BoxGeometry(0.26, 0.38, 0.56);
  footR.translate(0.72, 0.19, 0);
  const benchGeo = safeMerge([benchSlab, footL, footR])!;
  const benchMat = new THREE.MeshStandardMaterial({ color: '#dfd6c5', roughness: 0.7 });

  const benchLocalCoords = PIAZZA_BENCH_LOCAL_COORDS;
  const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, benchLocalCoords.length);
  for (let i = 0; i < benchLocalCoords.length; i++) {
    const [al, ac, rot] = benchLocalCoords[i];
    const p = pLoc(al, ac);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle + rot, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    benchInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 1.05, kind: 'bench' });
  }
  benchInst.instanceMatrix.needsUpdate = true;
  benchInst.computeBoundingSphere();
  group.add(benchInst);

  // Carved Limestone Totem Fountain w/ plinth, cap & 3 recessed niches (Photos 1 & 4)
  const totemPos = pLoc(-9.8, -7.5);
  const totemGround = terrain.getHeight(totemPos.x, totemPos.z) + 0.4;
  const totemMat = new THREE.MeshStandardMaterial({ color: '#d7cbb6', roughness: 0.78 });
  const totemNicheMat = new THREE.MeshStandardMaterial({ color: '#4c463d', roughness: 0.85 });
  const totemGroup = new THREE.Group();
  totemGroup.position.set(totemPos.x, totemGround, totemPos.z);
  totemGroup.rotation.y = axisAngle + Math.PI * 0.5;
  const totemPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.28, 0.84), totemMat);
  totemPlinth.position.y = 0.14;
  const totemShaft = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.88, 0.54), totemMat);
  totemShaft.position.y = 1.2;
  const totemCap = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.64), totemMat);
  totemCap.position.y = 2.2;
  totemGroup.add(totemPlinth, totemShaft, totemCap);
  for (const ny of [0.76, 1.24, 1.72]) {
    const niche = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.6), totemNicheMat);
    niche.position.y = ny;
    totemGroup.add(niche);
  }
  group.add(totemGroup);
  circleColliders.push({ x: totemPos.x, z: totemPos.z, r: 0.65, kind: 'totem' });

  // Perimeter Anthracite Bollards along West curb edge (Photo 1)
  const bollardCoords: Array<[number, number]> = [];
  for (let al = -21; al <= 19; al += 4.8) {
    bollardCoords.push([al, -15.6]);
  }
  const bollardGeo = new THREE.CylinderGeometry(0.13, 0.14, 0.82, 10);
  bollardGeo.translate(0, 0.41, 0);
  const bollardInst = new THREE.InstancedMesh(bollardGeo, blackIronMat, bollardCoords.length);
  for (let i = 0; i < bollardCoords.length; i++) {
    const p = pLoc(bollardCoords[i][0], bollardCoords[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bollardInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.25, kind: 'bollard' });
  }
  bollardInst.instanceMatrix.needsUpdate = true;
  bollardInst.computeBoundingSphere();
  group.add(bollardInst);

  // NW Sidewalk Globular Pruned Trees in Low Concrete Planters (Photos 1 & 4 right side)
  const nwTreeSpots: Array<[number, number]> = [
    [-19, -15.5],
    [-9.5, -15.5],
    [-1.0, -15.5],
  ];
  const nwPlanter = new THREE.CylinderGeometry(0.62, 0.58, 0.48, 12);
  nwPlanter.translate(0, 0.24, 0);
  const nwTrunk = new THREE.CylinderGeometry(0.11, 0.14, 2.3, 7);
  nwTrunk.translate(0, 1.35, 0);
  const nwCrown = new THREE.DodecahedronGeometry(1.55, 1);
  nwCrown.scale(1.1, 0.82, 1.1);
  nwCrown.translate(0, 3.05, 0);

  const nwPlanterInst = new THREE.InstancedMesh(
    nwPlanter,
    new THREE.MeshStandardMaterial({ color: '#b5b2ac', roughness: 0.84 }),
    nwTreeSpots.length
  );
  const nwTrunkInst = new THREE.InstancedMesh(nwTrunk, barkMat, nwTreeSpots.length);
  const nwCrownInst = new THREE.InstancedMesh(
    nwCrown,
    new THREE.MeshStandardMaterial({ color: '#395b2a', roughness: 0.78 }),
    nwTreeSpots.length
  );
  nwCrownInst.castShadow = !isSoftwareGl;
  for (let i = 0; i < nwTreeSpots.length; i++) {
    const p = pLoc(nwTreeSpots[i][0], nwTreeSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.34, p.z);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    nwPlanterInst.setMatrixAt(i, dummy.matrix);
    nwTrunkInst.setMatrixAt(i, dummy.matrix);
    nwCrownInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.75, kind: 'planter' });
  }
  nwPlanterInst.instanceMatrix.needsUpdate = true;
  nwTrunkInst.instanceMatrix.needsUpdate = true;
  nwCrownInst.instanceMatrix.needsUpdate = true;
  nwPlanterInst.computeBoundingSphere();
  nwTrunkInst.computeBoundingSphere();
  nwCrownInst.computeBoundingSphere();
  group.add(nwPlanterInst, nwTrunkInst, nwCrownInst);
}

// ============================================================================
// Public Entry Point
// ============================================================================

export function buildPiazzaGaribaldiReconstruction(
  scene: THREE.Scene,
  osm: RiesiOsmData,
  terrain: TerrainModel,
  chiesaPose: { anchorPos: LocalPoint; rotY: number },
  isSoftwareGl: boolean,
  maxAnisotropy: number
): PiazzaRebuildResult {
  const group = new THREE.Group();
  const polyColliders: PolygonCollider2D[] = [];
  const circleColliders: CircleCollider2D[] = [];
  const elderSeatAnchors: ElderSeatAnchor[] = [];
  const nightLights: THREE.PointLight[] = [];
  const lampGlassMats: THREE.MeshStandardMaterial[] = [];
  const windowGlassMats: THREE.MeshStandardMaterial[] = [];

  const axisAngle = computePiazzaAxisFromPolygon(osm.piazzaGaribaldiPolygon);

  buildPiazzaGaribaldiPavingGeometry(group, osm, terrain, axisAngle, isSoftwareGl, maxAnisotropy);
  buildChiesaMadreMonument(group, chiesaPose.anchorPos, chiesaPose.rotY, terrain, isSoftwareGl, maxAnisotropy, nightLights);
  const hiddenBuildingIds = buildPiazzaSurroundingPalazzi(
    group,
    osm,
    terrain,
    isSoftwareGl,
    maxAnisotropy,
    polyColliders,
    windowGlassMats
  );
  buildPiazzaStreetFurniture(
    group,
    osm,
    terrain,
    axisAngle,
    isSoftwareGl,
    maxAnisotropy,
    circleColliders,
    elderSeatAnchors,
    nightLights,
    lampGlassMats
  );

  scene.add(group);
  return {
    group,
    polyColliders,
    circleColliders,
    elderSeatAnchors,
    nightLights,
    lampGlassMats,
    windowGlassMats,
    hiddenBuildingIds,
  };
}
