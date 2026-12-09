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
 * Generates real 3D travertine geometric inlay band segments matching the aerial drone photo
 * (Plaza_Geometrica_con_Stemma_Centrale) & Street View photos, clipped inside the real OSM polygon.
 */
export function buildPiazzaGeometricBandSpecs(
  poly: LocalPoint[] | null,
  center: LocalPoint,
  axisAngle: number
): {
  bands: GeometricBandSpec[];
  stemmaCenter: LocalPoint;
  stemmaHalfAlong: number;
  stemmaHalfAcross: number;
  medallionCenter: LocalPoint;
  medallionRadius: number;
  perimeterLoop: LocalPoint[];
} {
  const activePoly = poly && poly.length >= 3 ? poly : DEFAULT_PIAZZA_POLY;

  const insetPoly: LocalPoint[] = activePoly.map((p) => {
    const vx = center.x - p.x;
    const vz = center.z - p.z;
    const len = Math.hypot(vx, vz) || 1;
    return { x: p.x + (vx / len) * 0.58, z: p.z + (vz / len) * 0.58 };
  });

  const clipLocalSpan = (
    along0: number,
    across0: number,
    along1: number,
    across1: number
  ): GeometricBandSpec | null => {
    const steps = 32;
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
    if (Math.hypot(lastValid.x - firstValid.x, lastValid.z - firstValid.z) < 1.8) return null;
    return {
      x0: firstValid.x,
      z0: firstValid.z,
      x1: lastValid.x,
      z1: lastValid.z,
      width: 0.72,
    };
  };

  const bands: GeometricBandSpec[] = [];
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

  const midAlong = (minAlong + maxAlong) * 0.5;
  const midAcross = (minAcross + maxAcross) * 0.5;
  const spanAcross = maxAcross - minAcross;
  const spanAlong = maxAlong - minAlong;

  const addSpec = (a0: number, c0: number, a1: number, c1: number, width = 0.72) => {
    const clipped = clipLocalSpan(a0, c0, a1, c1);
    if (clipped) {
      clipped.width = width;
      bands.push(clipped);
    }
  };

  // 1. Perimeter light travertine border bands inside curb
  for (let i = 0; i < insetPoly.length; i++) {
    const a = insetPoly[i];
    const b = insetPoly[(i + 1) % insetPoly.length];
    if (Math.hypot(b.x - a.x, b.z - a.z) > 1.2) {
      bands.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, width: 0.85 });
    }
  }

  // 2. Central Diamond (Rombo Centrale con Stemma di Riesi, Photo A)
  const diaA = Math.min(7.2, spanAlong * 0.145);
  const diaC = Math.min(6.8, spanAcross * 0.26);
  addSpec(midAlong - diaA, midAcross, midAlong, midAcross + diaC, 0.76);
  addSpec(midAlong, midAcross + diaC, midAlong + diaA, midAcross, 0.76);
  addSpec(midAlong + diaA, midAcross, midAlong, midAcross - diaC, 0.76);
  addSpec(midAlong, midAcross - diaC, midAlong - diaA, midAcross, 0.76);

  // 3. Large Surrounding Octagon (Ottagono Centrale, Photo A)
  const octA = Math.min(13.0, spanAlong * 0.255);
  const octC = Math.min(11.4, spanAcross * 0.42);
  const octCutA = octA * 0.48;
  const octCutC = octC * 0.48;

  // Octagon cardinal & diagonal edges
  addSpec(midAlong - octA, midAcross - octCutC, midAlong - octA, midAcross + octCutC, 0.76); // North
  addSpec(midAlong - octA, midAcross + octCutC, midAlong - octCutA, midAcross + octC, 0.76); // NE
  addSpec(midAlong - octCutA, midAcross + octC, midAlong + octCutA, midAcross + octC, 0.76); // East
  addSpec(midAlong + octCutA, midAcross + octC, midAlong + octA, midAcross + octCutC, 0.76); // SE
  addSpec(midAlong + octA, midAcross + octCutC, midAlong + octA, midAcross - octCutC, 0.76); // South
  addSpec(midAlong + octA, midAcross - octCutC, midAlong + octCutA, midAcross - octC, 0.76); // SW
  addSpec(midAlong + octCutA, midAcross - octC, midAlong - octCutA, midAcross - octC, 0.76); // West
  addSpec(midAlong - octCutA, midAcross - octC, midAlong - octA, midAcross - octCutC, 0.76); // NW

  // 4. Four Cardinal Spokes connecting Diamond tips -> Octagon -> Perimeter (Photo A)
  addSpec(midAlong, midAcross - diaC, midAlong, minAcross, 0.78); // West spoke
  addSpec(midAlong, midAcross + diaC, midAlong, maxAcross, 0.78); // East spoke
  addSpec(midAlong - diaA, midAcross, minAlong, midAcross, 0.8); // North spine
  addSpec(midAlong + diaA, midAcross, maxAlong, midAcross, 0.8); // South spine

  // Transverse spokes from Octagon corners to West & East curbs (Photo A)
  addSpec(midAlong - octA, midAcross - octCutC, midAlong - octA, minAcross, 0.68);
  addSpec(midAlong - octA, midAcross + octCutC, midAlong - octA, maxAcross, 0.68);
  addSpec(midAlong + octA, midAcross - octCutC, midAlong + octA, minAcross, 0.68);
  addSpec(midAlong + octA, midAcross + octCutC, midAlong + octA, maxAcross, 0.68);

  // 5. Flanking North & South Hexagonal Lozenge Bays (Photo A left/right & Photo 5)
  const wingMidA = octA + (spanAlong * 0.5 - octA) * 0.56;
  const wingEndA = Math.min(spanAlong * 0.46, octA + 10.5);
  const wingWideC = Math.min(spanAcross * 0.36, 9.8);
  const subDiaC = 3.4;

  for (const sgn of [-1, 1]) {
    const aBase = midAlong + sgn * octA;
    const aMid = midAlong + sgn * wingMidA;
    const aTip = midAlong + sgn * wingEndA;

    // Outer hexagonal arms toward curb bays
    addSpec(aBase, midAcross - octCutC, aMid, midAcross - wingWideC, 0.66);
    addSpec(aBase, midAcross + octCutC, aMid, midAcross + wingWideC, 0.66);
    addSpec(aMid, midAcross - wingWideC, aTip, midAcross - subDiaC, 0.66);
    addSpec(aMid, midAcross + wingWideC, aTip, midAcross + subDiaC, 0.66);

    // Side spokes reaching curb at bay midpoints
    addSpec(aMid, midAcross - wingWideC, aMid, minAcross, 0.64);
    addSpec(aMid, midAcross + wingWideC, aMid, maxAcross, 0.64);

    // End small diamond on central spine (Photo A far left)
    addSpec(aMid, midAcross, aTip, midAcross - subDiaC, 0.62);
    addSpec(aMid, midAcross, aTip, midAcross + subDiaC, 0.62);
    addSpec(aTip, midAcross - subDiaC, aTip + sgn * 3.0, midAcross, 0.62);
    addSpec(aTip, midAcross + subDiaC, aTip + sgn * 3.0, midAcross, 0.62);
  }

  const stemmaCenter = piazzaLocalToWorld(midAlong, midAcross, center, axisAngle);

  // East circular/octagonal stone medallion (rosone) in front of Caracas FOOD (1203557_583db513.jpg & fa1f9fd5.png)
  const medAlong = midAlong + octA + 2.8;
  const medAcross = midAcross + spanAcross * 0.16;
  const medallionCenter = piazzaLocalToWorld(medAlong, medAcross, center, axisAngle);
  const medallionRadius = 2.85;

  return {
    bands,
    stemmaCenter,
    stemmaHalfAlong: diaA,
    stemmaHalfAcross: diaC,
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

  // Fine pale-grey mortar joints between 0.5m square basalt/stone slabs (4x4 slabs per 2.0m)
  ctx.fillStyle = '#9aa0a6';
  ctx.fillRect(0, 0, sz, sz);
  hctx.fillStyle = '#484848';
  hctx.fillRect(0, 0, sz, sz);

  const slab = 64;
  for (let y = 0; y < sz; y += slab) {
    for (let x = 0; x < sz; x += slab) {
      const hash = ((x * 13 + y * 29) / 64) % 17;
      const tone = 118 + Math.round(hash - 8);
      ctx.fillStyle = `rgb(${tone}, ${tone + 3}, ${tone + 7})`;
      ctx.fillRect(x + 2, y + 2, slab - 4, slab - 4);
      hctx.fillStyle = `rgb(${182 + ((x + y) % 18)}, ${182 + ((x + y) % 18)}, ${182 + ((x + y) % 18)})`;
      hctx.fillRect(x + 3, y + 3, slab - 6, slab - 6);
    }
  }
  for (let i = 0; i < 1800; i++) {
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

  ctx.fillStyle = '#c8bfb0';
  ctx.fillRect(0, 0, sz, sz);
  hctx.fillStyle = '#555555';
  hctx.fillRect(0, 0, sz, sz);

  const rowH = 32;
  const colW = 64;
  for (let y = 0; y < sz; y += rowH) {
    const shift = (Math.floor(y / rowH) % 2) * 32;
    for (let x = -colW; x < sz + colW; x += colW) {
      const v = 228 + (((x * 7 + y * 11) % 15) - 7);
      ctx.fillStyle = `rgb(${v}, ${v - 6}, ${v - 16})`;
      ctx.fillRect(x + shift + 1.5, y + 1.5, colW - 3, rowH - 3);
      hctx.fillStyle = '#dedede';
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

/**
 * Stemma del Comune di Riesi (aerial photo Plaza_Geometrica_con_Stemma_Centrale):
 * Curved 5-towered mural crown above pointed stone shield with 3 towers.
 */
function createRiesiStemmaTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const sz = 512;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, sz, sz);

  const cx = sz * 0.5;
  // Mural crown (corona turrita) in upper half (points +Y / East)
  ctx.save();
  ctx.translate(cx, 138);
  ctx.fillStyle = '#e7dfd0';
  ctx.strokeStyle = '#6f6657';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 120, 140, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.arc(0, 120, 102, -Math.PI * 0.28, -Math.PI * 0.72, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 5 crenellated crown towers
  for (let i = -2; i <= 2; i++) {
    const ang = i * 0.19 - Math.PI * 0.5;
    const tx = Math.cos(ang) * 145;
    const ty = 120 + Math.sin(ang) * 145;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(ang + Math.PI * 0.5);
    ctx.fillStyle = '#eae2d3';
    ctx.fillRect(-16, -24, 32, 30);
    ctx.strokeRect(-16, -24, 32, 30);
    for (const mx of [-14, -3, 8]) {
      ctx.fillRect(mx, -32, 7, 10);
    }
    ctx.restore();
  }
  ctx.restore();

  // Shield outline (travertine border & stone infill)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - 110, 195);
  ctx.lineTo(cx + 110, 195);
  ctx.lineTo(cx + 104, 320);
  ctx.quadraticCurveTo(cx + 96, 415, cx, 462);
  ctx.quadraticCurveTo(cx - 96, 415, cx - 104, 320);
  ctx.closePath();
  ctx.fillStyle = '#dfd6c5';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#6e6456';
  ctx.stroke();

  // Inner recessed shield field
  ctx.beginPath();
  ctx.moveTo(cx - 92, 212);
  ctx.lineTo(cx + 92, 212);
  ctx.lineTo(cx + 86, 316);
  ctx.quadraticCurveTo(cx + 78, 396, cx, 438);
  ctx.quadraticCurveTo(cx - 78, 396, cx - 86, 316);
  ctx.closePath();
  ctx.fillStyle = '#ece5d7';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#8b7f6e';
  ctx.stroke();

  // Three stylized Riesi castle towers inside shield
  const drawTower = (tx: number, ty: number, sc = 1) => {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(sc, sc);
    ctx.fillStyle = '#b99f77';
    ctx.strokeStyle = '#5c4d3c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-22, 34);
    ctx.lineTo(-16, -24);
    ctx.lineTo(16, -24);
    ctx.lineTo(22, 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Battlements
    for (const bx of [-16, -4, 8]) {
      ctx.fillRect(bx, -34, 8, 10);
      ctx.strokeRect(bx, -34, 8, 10);
    }
    // Arched door
    ctx.fillStyle = '#5c4d3c';
    ctx.fillRect(-6, 12, 12, 22);
    ctx.restore();
  };
  drawTower(cx - 42, 266, 0.92);
  drawTower(cx + 42, 266, 0.92);
  drawTower(cx, 355, 1.0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Ornate octagonal stone medallion (rosone) in front of Caracas FOOD (Photo 1203557_583db513.jpg)
 */
function createEastRosoneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const sz = 512;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  const cx = sz * 0.5;
  const cy = sz * 0.5;

  ctx.fillStyle = '#e7dfd0';
  ctx.fillRect(0, 0, sz, sz);

  // Outer octagon ring & radial stone spokes
  const drawPoly = (r: number, fill: string, stroke: string, lw: number) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  };

  drawPoly(242, '#e4dccb', '#7d7568', 8);
  drawPoly(192, '#c8c5be', '#7d7568', 6);
  drawPoly(150, '#eae3d5', '#877f71', 5);

  ctx.strokeStyle = '#8b8375';
  ctx.lineWidth = 5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
    ctx.lineTo(cx + Math.cos(a) * 238, cy + Math.sin(a) * 238);
    ctx.stroke();
  }

  // Central compass / 4-point basalt star
  ctx.fillStyle = '#7b8087';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rad = i % 2 === 0 ? 115 : 42;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#5c6066';
  ctx.lineWidth = 4;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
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

  const {
    bands,
    stemmaCenter,
    stemmaHalfAlong,
    stemmaHalfAcross,
    medallionCenter,
    medallionRadius,
    perimeterLoop,
  } = buildPiazzaGeometricBandSpecs(activePoly, pg, axisAngle);

  const basaltTex = createBasaltSlabTextures(maxAnisotropy);
  const travTex = createTravertineTextures(maxAnisotropy);
  const stemmaTex = createRiesiStemmaTexture(maxAnisotropy);
  const rosoneTex = createEastRosoneTexture(maxAnisotropy);

  // 1a. Subdivided 2.5m grid grey basalt slab base tessellated onto real TINITALY slope + 0.39m
  const shapePts = activePoly.map((p) => new THREE.Vector2(p.x, -p.z));
  let minPx = Infinity;
  let maxPx = -Infinity;
  let minPz = Infinity;
  let maxPz = -Infinity;
  for (const p of activePoly) {
    if (p.x < minPx) minPx = p.x;
    if (p.x > maxPx) maxPx = p.x;
    if (p.z < minPz) minPz = p.z;
    if (p.z > maxPz) maxPz = p.z;
  }
  const gridStep = 2.5;
  const subVerts: number[] = [];
  const subUvs: number[] = [];
  const pushFloorVert = (wx: number, wz: number) => {
    subVerts.push(wx, terrain.getHeight(wx, wz) + 0.39, wz);
    const loc = worldToPiazzaLocal(wx, wz, pg, axisAngle);
    subUvs.push(loc.across * 0.5, loc.along * 0.5);
  };
  for (let gx = minPx; gx < maxPx; gx += gridStep) {
    const gx2 = Math.min(maxPx, gx + gridStep);
    for (let gz = minPz; gz < maxPz; gz += gridStep) {
      const gz2 = Math.min(maxPz, gz + gridStep);
      const cx = (gx + gx2) * 0.5;
      const cz = (gz + gz2) * 0.5;
      if (!isPointInPolygonXZ(cx, cz, activePoly)) continue;
      // Two CCW (+Y normal) triangles covering cell
      pushFloorVert(gx, gz);
      pushFloorVert(gx, gz2);
      pushFloorVert(gx2, gz);
      pushFloorVert(gx2, gz);
      pushFloorVert(gx, gz2);
      pushFloorVert(gx2, gz2);
    }
  }
  // Fallback boundary ShapeGeometry underneath perimeter edges so non-axis-aligned edges are watertight
  const edgeFillGeo = new THREE.ShapeGeometry(new THREE.Shape(shapePts), 4);
  edgeFillGeo.rotateX(-Math.PI / 2);
  const ePos = edgeFillGeo.attributes.position;
  const eUv = edgeFillGeo.attributes.uv;
  for (let i = 0; i < ePos.count; i++) {
    const wx = ePos.getX(i);
    const wz = ePos.getZ(i);
    ePos.setY(i, terrain.getHeight(wx, wz) + 0.382);
    const loc = worldToPiazzaLocal(wx, wz, pg, axisAngle);
    eUv.setXY(i, loc.across * 0.5, loc.along * 0.5);
  }
  edgeFillGeo.computeVertexNormals();

  const interiorGeo = new THREE.BufferGeometry();
  interiorGeo.setAttribute('position', new THREE.Float32BufferAttribute(subVerts, 3));
  interiorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(subUvs, 2));
  interiorGeo.computeVertexNormals();

  const baseGeo = safeMerge([edgeFillGeo, interiorGeo]) || edgeFillGeo;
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

  // 1b. Two-Tone Central Diamond Halves + Stemma del Comune di Riesi (aerial photo)
  const scLoc = worldToPiazzaLocal(stemmaCenter.x, stemmaCenter.z, pg, axisAngle);
  const pNorth = piazzaLocalToWorld(scLoc.along - stemmaHalfAlong, scLoc.across, pg, axisAngle);
  const pSouth = piazzaLocalToWorld(scLoc.along + stemmaHalfAlong, scLoc.across, pg, axisAngle);
  const pWest = piazzaLocalToWorld(scLoc.along, scLoc.across - stemmaHalfAcross, pg, axisAngle);
  const pEast = piazzaLocalToWorld(scLoc.along, scLoc.across + stemmaHalfAcross, pg, axisAngle);

  const makeTriMesh = (a: LocalPoint, b: LocalPoint, cPt: LocalPoint, tint: string) => {
    const triShape = new THREE.Shape([
      new THREE.Vector2(a.x, -a.z),
      new THREE.Vector2(b.x, -b.z),
      new THREE.Vector2(cPt.x, -cPt.z),
    ]);
    const g = new THREE.ShapeGeometry(triShape);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      pos.setY(i, terrain.getHeight(wx, wz) + 0.404);
      const loc = worldToPiazzaLocal(wx, wz, pg, axisAngle);
      uv.setXY(i, loc.across * 0.5, loc.along * 0.5);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({
        map: basaltTex.map,
        normalMap: basaltTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        color: tint,
        roughness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    m.receiveShadow = !isSoftwareGl;
    group.add(m);
  };
  // South half darker charcoal stone, North half lighter silver-grey stone (matching aerial drone photo)
  makeTriMesh(pWest, pEast, pSouth, '#9aa1aa');
  makeTriMesh(pWest, pNorth, pEast, '#e2e5ea');

  // Carved Pale Travertine Stemma del Comune di Riesi centered inside diamond (crown facing East)
  const stemmaPlane = new THREE.PlaneGeometry(5.1, 5.1, 4, 4);
  stemmaPlane.rotateX(-Math.PI / 2);
  stemmaPlane.rotateY(axisAngle - Math.PI * 0.5);
  stemmaPlane.translate(stemmaCenter.x, 0, stemmaCenter.z);
  const sPos = stemmaPlane.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const wx = sPos.getX(i);
    const wz = sPos.getZ(i);
    sPos.setY(i, terrain.getHeight(wx, wz) + 0.41);
  }
  stemmaPlane.computeVertexNormals();
  const stemmaMesh = new THREE.Mesh(
    stemmaPlane,
    new THREE.MeshStandardMaterial({
      map: stemmaTex,
      transparent: true,
      alphaTest: 0.08,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  stemmaMesh.receiveShadow = !isSoftwareGl;
  group.add(stemmaMesh);

  // 1c. Raised 3D pale-travertine geometric bands (fasce geometriche) subdivided cleanly onto real slope + East Rosone medallion
  const bandGeos: THREE.BufferGeometry[] = [];
  for (const band of bands) {
    const dx = band.x1 - band.x0;
    const dz = band.z1 - band.z0;
    const totalLen = Math.hypot(dx, dz);
    if (totalLen < 0.8) continue;
    const segCount = Math.max(1, Math.ceil(totalLen / 4.0));
    const yaw = Math.atan2(dx, dz);
    for (let s = 0; s < segCount; s++) {
      const t0 = s / segCount;
      const t1 = (s + 1) / segCount;
      const sx0 = band.x0 + dx * t0;
      const sz0 = band.z0 + dz * t0;
      const sx1 = band.x0 + dx * t1;
      const sz1 = band.z0 + dz * t1;
      const segLen = totalLen / segCount;
      const mx = (sx0 + sx1) * 0.5;
      const mz = (sz0 + sz1) * 0.5;
      const y0 = terrain.getHeight(sx0, sz0) + 0.408;
      const y1 = terrain.getHeight(sx1, sz1) + 0.408;
      const my = (y0 + y1) * 0.5;
      const pitch = -Math.atan2(y1 - y0, segLen);

      const g = new THREE.BoxGeometry(band.width, 0.036, segLen + band.width * 0.28);
      g.rotateX(pitch);
      g.rotateY(yaw);
      g.translate(mx, my, mz);
      bandGeos.push(g);
    }
  }

  // East circular/octagonal travertine border ring around the ornate Rosone inlay aligned to terrain slope
  const medY = terrain.getHeight(medallionCenter.x, medallionCenter.z) + 0.412;
  const medSlope = terrain.getSlopeAngle(medallionCenter.x, medallionCenter.z);
  const outerRing = new THREE.RingGeometry(medallionRadius - 0.5, medallionRadius, 8);
  outerRing.rotateX(-Math.PI / 2);
  outerRing.rotateY(axisAngle + Math.PI / 8);
  outerRing.rotateX(-Math.atan(medSlope.dz));
  outerRing.rotateZ(Math.atan(medSlope.dx));
  outerRing.translate(medallionCenter.x, medY + 0.014, medallionCenter.z);
  bandGeos.push(outerRing);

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

  const rosoneDisc = new THREE.CircleGeometry(medallionRadius - 0.48, 8);
  rosoneDisc.rotateX(-Math.PI / 2);
  rosoneDisc.rotateY(axisAngle + Math.PI / 8);
  rosoneDisc.rotateX(-Math.atan(medSlope.dz));
  rosoneDisc.rotateZ(Math.atan(medSlope.dx));
  rosoneDisc.translate(medallionCenter.x, medY + 0.015, medallionCenter.z);
  const rosoneMesh = new THREE.Mesh(
    rosoneDisc,
    new THREE.MeshStandardMaterial({
      map: rosoneTex,
      roughness: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  rosoneMesh.receiveShadow = !isSoftwareGl;
  group.add(rosoneMesh);

  // 1d. Raised perimeter travertine curb border & solid side embankment around the Piazza plateau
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
  nightLights?: THREE.PointLight[],
  circleColliders?: CircleCollider2D[]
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
  const fermataTex = createExactSignTexture(
    'fermata',
    { bg: '#f1f5f9', fg: '#1e293b', border: '#475569', sub: 'bus' },
    maxAnisotropy
  );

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
  const marbleStepMat = new THREE.MeshStandardMaterial({ color: '#ece9e1', roughness: 0.54 });
  const woodPortalMat = new THREE.MeshStandardMaterial({ color: '#472a18', roughness: 0.68 });
  const woodPanelMat = new THREE.MeshStandardMaterial({ color: '#5c3821', roughness: 0.65 });
  const vestibuleDarkMat = new THREE.MeshStandardMaterial({ color: '#0d0907', roughness: 0.96 });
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
  const steelPostMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.35, metalness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#222b36',
    roughness: 0.14,
    metalness: 0.45,
  });
  const prismGlassMat = new THREE.MeshStandardMaterial({
    color: '#6b8e93',
    roughness: 0.18,
    metalness: 0.32,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: '#785a3a', roughness: 0.38, metalness: 0.78 });
  const cycadLeafMat = new THREE.MeshStandardMaterial({ color: '#4a7a2c', roughness: 0.7 });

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

  // Rusticated base plinth + deep stone foundation anchoring Chiesa Madre across west-to-east slope
  const basePlinth = new THREE.Mesh(new THREE.BoxGeometry(14.1, 1.35, 2.1), trimStoneMat);
  basePlinth.position.set(0, 0.68, 5.85);
  cGroup.add(basePlinth);
  const churchFoundation = new THREE.Mesh(new THREE.BoxGeometry(13.8, 3.8, 21.4), trimStoneMat);
  churchFoundation.position.set(0, -1.85, -4.3);
  cGroup.add(churchFoundation);

  // 4 Classical Vertical Stone Pilasters with molded bases & capitals
  for (const px of [-6.0, -2.55, 2.55, 6.0]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.84, 14.8, 0.36), trimStoneMat);
    pil.position.set(px, 8.0, 6.72);
    const pilBase = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.95, 0.54), trimStoneMat);
    pilBase.position.set(px, 0.7, 6.76);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.42, 0.52), trimStoneMat);
    cap.position.set(px, 15.25, 6.76);
    cGroup.add(pil, pilBase, cap);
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

  // Grand Central Arched Portal with Twin Flanking Pilasters, Deep Splayed Jambs & Coffered Double Doors (Photo 494a62ba.png)
  for (const px of [-2.05, 2.05]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.58, 5.8, 0.58), trimStoneMat);
    jamb.position.set(px, 3.25, 6.82);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.3, 0.7), trimStoneMat);
    cap.position.set(px, 6.18, 6.84);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.15, 0.78), trimStoneMat);
    base.position.set(px, 0.88, 6.88);
    cGroup.add(jamb, cap, base);
  }
  const portalEntablature = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.52, 0.8), trimStoneMat);
  portalEntablature.position.set(0, 6.56, 6.88);
  const portalArchTrim = new THREE.Mesh(
    new THREE.TorusGeometry(1.5, 0.24, 8, 20, Math.PI),
    trimStoneMat
  );
  portalArchTrim.position.set(0, 4.32, 6.86);
  cGroup.add(portalEntablature, portalArchTrim);

  // Recessed vestibule backing so ajar door panel reveals authentic interior depth
  const vestibule = new THREE.Mesh(new THREE.BoxGeometry(2.75, 4.2, 0.35), vestibuleDarkMat);
  vestibule.position.set(0, 2.45, 6.46);
  cGroup.add(vestibule);

  // Radial arched wooden lunette (fanlight) above horizontal transom
  const doorArch = new THREE.Mesh(
    new THREE.CylinderGeometry(1.36, 1.36, 0.16, 18, 1, false, 0, Math.PI),
    woodPortalMat
  );
  doorArch.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  doorArch.position.set(0, 4.32, 6.7);
  const transomBar = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.14, 0.22), woodPortalMat);
  transomBar.position.set(0, 4.32, 6.72);
  cGroup.add(doorArch, transomBar);
  for (const ang of [-0.95, -0.48, 0, 0.48, 0.95]) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.22), woodPanelMat);
    spoke.position.set(Math.sin(ang) * 0.64, 4.32 + Math.cos(ang) * 0.64, 6.73);
    spoke.rotation.z = -ang;
    cGroup.add(spoke);
  }

  // Left & Right Coffered Double Doors (3x4 raised square panels, right wicket door slightly ajar per 494a62ba.png)
  const buildCofferedLeaf = (leafX: number, cols: number, rows: number, wicketAjar: boolean) => {
    const leafW = 1.32;
    const leafH = 3.72;
    const leaf = new THREE.Group();
    leaf.position.set(leafX, 2.45, 6.7);
    const stiles = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.14), woodPortalMat);
    leaf.add(stiles);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Leave bottom-inner wicket section open when ajar
        if (wicketAjar && r < 2 && c === 0) continue;
        const px = -leafW * 0.33 + c * (leafW * 0.33);
        const py = -leafH * 0.37 + r * (leafH * 0.245);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.62, 0.19), woodPanelMat);
        panel.position.set(px, py, 0.02);
        leaf.add(panel);
      }
    }
    if (wicketAjar) {
      const wicket = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.85, 0.12), woodPanelMat);
      wicket.position.set(0.06, -0.92, -0.26);
      wicket.rotation.y = 0.95;
      leaf.add(wicket);
    }
    cGroup.add(leaf);
  };
  buildCofferedLeaf(-0.68, 3, 4, false);
  buildCofferedLeaf(0.68, 3, 4, true);

  // Carved Stone Coat-of-Arms (Stemma) + Archival Plaque above portal (Photo 4)
  const stemmaShield = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.44, 0.28, 8), trimStoneMat);
  stemmaShield.rotation.x = Math.PI / 2;
  stemmaShield.position.set(0, 8.35, 6.84);
  const stemmaCrown = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.32), trimStoneMat);
  stemmaCrown.position.set(0, 9.02, 6.86);
  cGroup.add(stemmaShield, stemmaCrown);

  // Upper Central Stone-Framed Rectangular Window with reflective glass
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.95, 0.44), trimStoneMat);
  winFrame.position.set(0, 11.7, 6.76);
  const winCornice = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.28, 0.62), trimStoneMat);
  winCornice.position.set(0, 13.28, 6.84);
  const winGlass = new THREE.Mesh(new THREE.BoxGeometry(1.62, 2.25, 0.48), glassMat);
  winGlass.position.set(0, 11.7, 6.8);
  cGroup.add(winFrame, winCornice, winGlass);

  // 3 White Marble Threshold Steps + Extended Travertine Sidewalk Apron with Glass Prism Tiles (494a62ba.png)
  const apron = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.24, 2.85), darkStepMat);
  apron.position.set(-1.2, 0.12, 8.15);
  apron.receiveShadow = !isSoftwareGl;
  cGroup.add(apron);

  for (let s = 0; s < 3; s++) {
    const sw = 4.4 - s * 0.42;
    const sd = 1.28 - s * 0.32;
    const step = new THREE.Mesh(new THREE.BoxGeometry(sw, 0.16, sd), marbleStepMat);
    step.position.set(0, 0.28 + s * 0.16, 7.22 - s * 0.16);
    step.receiveShadow = !isSoftwareGl;
    cGroup.add(step);
  }

  // Embedded square glass-prism skylight tiles (vetrocemento) flush in stone apron (494a62ba.png)
  for (const gx of [-4.6, -2.55, 2.55, 4.6]) {
    const prism = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.42), prismGlassMat);
    prism.position.set(gx, 0.24, 8.35);
    cGroup.add(prism);
  }

  // Round Banded Concrete Planters with Spiky Green Cycads + "fermata bus" Sign (494a62ba.png)
  const sinR = Math.sin(rotY);
  const cosR = Math.cos(rotY);
  const toWorldChurch = (lx: number, lz: number) => ({
    x: anchorPos.x + lx * cosR + lz * sinR,
    z: anchorPos.z - lx * sinR + lz * cosR,
  });

  for (const px of [-2.95, 2.95]) {
    const potGroup = new THREE.Group();
    potGroup.position.set(px, 0.24, 8.65);
    const potBody = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.4, 0.56, 14), trimStoneMat);
    potBody.position.y = 0.28;
    const bandA = new THREE.Mesh(new THREE.CylinderGeometry(0.455, 0.455, 0.06, 14), woodPortalMat);
    bandA.position.y = 0.38;
    const bandB = new THREE.Mesh(new THREE.CylinderGeometry(0.425, 0.425, 0.05, 14), woodPortalMat);
    bandB.position.y = 0.16;
    potGroup.add(potBody, bandA, bandB);

    for (let f = 0; f < 10; f++) {
      const ang = (f / 10) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.72, 4), cycadLeafMat);
      frond.position.set(Math.cos(ang) * 0.22, 0.78, Math.sin(ang) * 0.22);
      frond.rotation.z = -Math.cos(ang) * 0.85;
      frond.rotation.x = Math.sin(ang) * 0.85;
      potGroup.add(frond);
    }
    cGroup.add(potGroup);
    if (circleColliders) {
      const wp = toWorldChurch(px, 8.65);
      circleColliders.push({ x: wp.x, z: wp.z, r: 0.56, kind: 'planter' });
    }
  }

  // "fermata bus" sign post on left edge of facade apron (494a62ba.png)
  const busPost = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 2.3, 8), steelPostMat);
  busPost.position.set(-4.35, 1.38, 8.45);
  const busSign = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.68, 0.04),
    new THREE.MeshStandardMaterial({ map: fermataTex, roughness: 0.45 })
  );
  busSign.position.set(-4.35, 2.25, 8.48);
  cGroup.add(busPost, busSign);
  if (circleColliders) {
    const wp = toWorldChurch(-4.35, 8.45);
    circleColliders.push({ x: wp.x, z: wp.z, r: 0.25, kind: 'bollard' });
  }

  // ============================================================================
  // Left Campanile (Flush South-West corner of facade, Photos 1, 4, f34a9d7a)
  // Battered stone buttress plinth + cream-stone shaft + slit windows + religious banner
  // + circular white clock + Upper 3-opening arched terracotta brick belfry with 3 bells
  // ============================================================================
  const tx = -8.25;
  const tz = 4.65;

  // Battered sloped stone buttress plinth (scarpa) at base of campanile (f34a9d7a.jpg)
  const scarpa = new THREE.Mesh(new THREE.CylinderGeometry(3.05, 3.65, 4.1, 4), trimStoneMat);
  scarpa.rotation.y = Math.PI / 4;
  scarpa.position.set(tx, 2.05, tz);
  scarpa.castShadow = !isSoftwareGl;
  scarpa.receiveShadow = !isSoftwareGl;
  cGroup.add(scarpa);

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

  // Upper 3-opening Terracotta Brick Belfry (y = 17.7..21.3) with interior dark shadow & brick arches
  const belfryY0 = 17.72;
  const belfryH = 3.55;
  const belfryCore = new THREE.Mesh(new THREE.BoxGeometry(2.6, belfryH - 0.5, 2.6), vestibuleDarkMat);
  belfryCore.position.set(tx, belfryY0 + belfryH * 0.5, tz);
  cGroup.add(belfryCore);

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
    const midFront = new THREE.Mesh(new THREE.BoxGeometry(0.36, belfryH, 0.5), brickBelfryMat);
    midFront.position.set(tx + ix, belfryY0 + belfryH * 0.5, tz + 1.76);
    const midBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, belfryH, 0.5), brickBelfryMat);
    midBack.position.set(tx + ix, belfryY0 + belfryH * 0.5, tz - 1.76);
    cGroup.add(midFront, midBack);
  }
  for (const bx of [-1.18, 0, 1.18]) {
    const archF = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.13, 6, 10, Math.PI),
      brickBelfryMat
    );
    archF.position.set(tx + bx, belfryY0 + 2.55, tz + 1.84);
    cGroup.add(archF);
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
    bell.position.set(tx + bx, belfryY0 + 2.18, tz + 0.95);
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
    recessedLoggia?: boolean;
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

  if (opts.recessedLoggia) {
    // Deep recessed dark gallery niche (north-west-loggia, Photo bd78a055.jpg)
    addBox(geometriesToMerge.woodDoors, w + 0.5, h + 0.12, 0.18, 0, 0, 0.01);
  }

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
    // Partially lowered reddish-terracotta rolling shutter (avvolgibile, Photo 1203557_583db513.jpg)
    addBox(geometriesToMerge.redShutters, w - 0.06, h * 0.72, 0.08, 0, h * 0.14, 0.06);
  } else if (opts.shutter === 'cream') {
    addBox(geometriesToMerge.stoneTrims, w - 0.06, h - 0.06, 0.08, 0, 0, 0.05);
  }

  // Wrought-iron balcony + slab + stone corbel brackets + Sicilian oval/ring ironwork
  if (opts.hasBalcony) {
    const bw = opts.balconyWidth ?? 2.05;
    const bd = 0.82;
    const baseY = -h * 0.5 - 0.08;
    addBox(geometriesToMerge.stoneTrims, bw, 0.15, bd, 0, baseY, bd * 0.5);
    const corbelCount = bw > 3.4 ? 3 : 2;
    for (let c = 0; c < corbelCount; c++) {
      const cx =
        corbelCount === 2
          ? c === 0
            ? -bw * 0.36
            : bw * 0.36
          : -bw * 0.38 + (c / 2) * (bw * 0.76);
      addBox(geometriesToMerge.stoneTrims, 0.16, 0.24, bd * 0.8, cx, baseY - 0.18, bd * 0.38);
    }
    // Iron top & bottom rails + side returns
    addBox(geometriesToMerge.ironRails, bw, 0.055, 0.055, 0, baseY + 0.92, bd - 0.04);
    addBox(geometriesToMerge.ironRails, bw, 0.035, 0.035, 0, baseY + 0.16, bd - 0.04);
    addBox(geometriesToMerge.ironRails, 0.05, 0.055, bd, -bw * 0.5 + 0.03, baseY + 0.92, bd * 0.5);
    addBox(geometriesToMerge.ironRails, 0.05, 0.055, bd, bw * 0.5 - 0.03, baseY + 0.92, bd * 0.5);
    const picketStep = 0.26;
    let idx = 0;
    for (let px = -bw * 0.46; px <= bw * 0.46 + 0.01; px += picketStep) {
      addBox(geometriesToMerge.ironRails, 0.032, 0.84, 0.032, px, baseY + 0.48, bd - 0.04);
      if (idx % 2 === 1 && px + picketStep * 0.5 <= bw * 0.46) {
        const ring = new THREE.TorusGeometry(0.11, 0.022, 5, 10);
        ring.translate(px + picketStep * 0.5, baseY + 0.52, bd - 0.04);
        ring.rotateY(angle);
        ring.translate(wx, wy, wz);
        geometriesToMerge.ironRails.push(ring);
      }
      idx++;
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
    brickMasonry: [] as THREE.BufferGeometry[],
    whiteShopBands: [] as THREE.BufferGeometry[],
  };

  const caracasSignTex = createExactSignTexture(
    'CARACAS',
    { bg: '#15171a', fg: '#f8fafc', border: '#3f3f46' },
    maxAnisotropy
  );
  const caracasValanceTex = createExactSignTexture(
    'CARACAS',
    { bg: '#141518', fg: '#f8fafc' },
    maxAnisotropy
  );
  const caracasFoodTex = createExactSignTexture(
    'Caracas',
    { bg: '#121316', fg: '#f8fafc', italic: true, sub: 'FOOD' },
    maxAnisotropy
  );
  const naifSignTex = createExactSignTexture(
    'Naif',
    { bg: '#141619', fg: '#f8fafc', italic: true, border: '#3f3f46' },
    maxAnisotropy
  );
  const monteSignTex = createExactSignTexture(
    'MONTE',
    { bg: '#1b2b4b', fg: '#f8fafc', border: '#60a5fa' },
    maxAnisotropy
  );
  const viaRomaTex = createExactSignTexture(
    'VIA ROMA',
    { bg: '#e8e0cf', fg: '#1e293b', border: '#948671' },
    maxAnisotropy
  );

  const plasterTex = createSicilianPlasterTextures(maxAnisotropy);
  const flatRoofTerraces: THREE.BufferGeometry[] = [];

  // Palette per Piazza palazzo slot matching reference photos (tuned against ACES exposure)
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
    'east-caracas-food': { color: '#b5a992', height: 12.8, levels: 3, slopedRoof: false },
    'east-beige-grey': { color: '#a89f8d', height: 11.8, levels: 3, slopedRoof: false },
    'east-light-grey': { color: '#b2afa8', height: 11.6, levels: 3, slopedRoof: false },
  };

  for (const b of osm.buildings) {
    const slot = classifyPiazzaPalazzoSlot(b, pg, cm);
    if (!slot) continue;
    hiddenIds.add(b.id);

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
    const baseY = minT - 3.5;
    const topY = maxT + spec.height;
    const shape = new THREE.Shape(shapePts);

    if (slot === 'east-caracas-food') {
      // Authentic two-tone Caracas FOOD palazzo (Photo 1203557_583db513.jpg):
      // weathered stone/grey lower 2 stories + fresh warm golden-yellow 3rd story!
      const splitY = maxT + 8.35;
      const lowerGeo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(3, splitY - baseY),
        bevelEnabled: false,
        curveSegments: 1,
      });
      lowerGeo.rotateX(-Math.PI / 2);
      lowerGeo.translate(0, baseY, 0);
      const lowerMesh = new THREE.Mesh(
        lowerGeo,
        new THREE.MeshStandardMaterial({
          map: plasterTex.map,
          normalMap: plasterTex.normalMap,
          normalScale: new THREE.Vector2(0.75, 0.75),
          color: '#b4aa97',
          roughness: 0.92,
          metalness: 0.02,
        })
      );
      lowerMesh.castShadow = !isSoftwareGl;
      lowerMesh.receiveShadow = !isSoftwareGl;
      group.add(lowerMesh);

      const upperGeo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(2.2, topY - splitY),
        bevelEnabled: false,
        curveSegments: 1,
      });
      upperGeo.rotateX(-Math.PI / 2);
      upperGeo.translate(0, splitY, 0);
      const upperMesh = new THREE.Mesh(
        upperGeo,
        new THREE.MeshStandardMaterial({
          map: plasterTex.map,
          normalMap: plasterTex.normalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          color: '#d8b25c',
          roughness: 0.86,
          metalness: 0.02,
        })
      );
      upperMesh.castShadow = !isSoftwareGl;
      upperMesh.receiveShadow = !isSoftwareGl;
      group.add(upperMesh);
    } else {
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
    }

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

    const addContinuousBalconyBar = (tCenter: number, flHeight: number, span: number) => {
      const bp = placeOnEdge(tCenter, flHeight + 0.42, 0.08);
      const bd = 0.84;
      const addBox = (
        target: THREE.BufferGeometry[],
        bw: number,
        bh: number,
        bdep: number,
        lx: number,
        ly: number,
        lz: number
      ) => {
        const g = new THREE.BoxGeometry(bw, bh, bdep);
        g.translate(lx, ly, lz);
        g.rotateY(faceAngle);
        g.translate(bp.x, bp.y, bp.z);
        target.push(g);
      };
      addBox(mergeBuckets.stoneTrims, span, 0.15, bd, 0, 0, bd * 0.5);
      for (let c = -1; c <= 1; c++) {
        addBox(mergeBuckets.stoneTrims, 0.16, 0.24, bd * 0.8, c * span * 0.38, -0.18, bd * 0.38);
      }
      addBox(mergeBuckets.ironRails, span, 0.055, 0.055, 0, 0.92, bd - 0.04);
      addBox(mergeBuckets.ironRails, span, 0.035, 0.035, 0, 0.16, bd - 0.04);
      addBox(mergeBuckets.ironRails, 0.05, 0.055, bd, -span * 0.5 + 0.03, 0.92, bd * 0.5);
      addBox(mergeBuckets.ironRails, 0.05, 0.055, bd, span * 0.5 - 0.03, 0.92, bd * 0.5);
      for (let px = -span * 0.47; px <= span * 0.47 + 0.01; px += 0.28) {
        addBox(mergeBuckets.ironRails, 0.032, 0.84, 0.032, px, 0.48, bd - 0.04);
      }
    };

    if (slot === 'nw-blush-palazzo') {
      // Photos 494a62ba.png & f34a9d7a.jpg: 3-story blush palazzo w/ rooftop balustrade on south bay,
      // MONTE ATM dark fascia & white awning, tall wrought-iron cancello, right shopfront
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
      // Rooftop balustrade accent above south bay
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

      // MONTE ATM shop recess + white awning + glowing sign (south bay, f34a9d7a.jpg)
      const shopPos = placeOnEdge(0.22, 1.5, 0.08);
      const shopRecess = new THREE.BoxGeometry(3.2, 2.9, 0.2);
      shopRecess.rotateY(faceAngle);
      shopRecess.translate(shopPos.x, shopPos.y, shopPos.z);
      mergeBuckets.darkSteel.push(shopRecess);

      const atmAwningPos = placeOnEdge(0.22, 2.55, 0.58);
      const atmAwning = new THREE.BoxGeometry(3.1, 0.12, 1.05);
      atmAwning.rotateX(0.22);
      atmAwning.rotateY(faceAngle);
      atmAwning.translate(atmAwningPos.x, atmAwningPos.y, atmAwningPos.z);
      mergeBuckets.whiteShopBands.push(atmAwning);

      const montePos = placeOnEdge(0.22, 3.05, 0.18);
      const monteMesh = new THREE.Mesh(
        new THREE.BoxGeometry(2.85, 0.56, 0.1),
        new THREE.MeshStandardMaterial({
          map: monteSignTex,
          emissiveMap: monteSignTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.16,
          roughness: 0.36,
        })
      );
      monteMesh.position.set(montePos.x, montePos.y, montePos.z);
      monteMesh.rotation.y = faceAngle;
      group.add(monteMesh);

      // Tall wrought-iron gate (cancello)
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
    } else if (slot === 'north-west-loggia') {
      // Photo bd78a055.jpg: 3-story ochre palazzo with recessed brown-railed loggias
      const bays = [0.16, 0.36, 0.56, 0.78, 0.92];
      for (const t of bays) {
        for (let fl = 1; fl <= 2; fl++) {
          const wp = placeOnEdge(t, fl * 3.35 + 1.5);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: t > 0.72 ? 'green' : 'none',
            hasBalcony: true,
            balconyWidth: 2.35,
            isDoorTall: true,
            recessedLoggia: t <= 0.72,
          });
        }
        const gp = placeOnEdge(t, 1.35, 0.05);
        const gDoor = new THREE.BoxGeometry(1.9, 2.7, 0.14);
        gDoor.rotateY(faceAngle);
        gDoor.translate(gp.x, gp.y, gp.z);
        mergeBuckets.glassPanes.push(gDoor);
      }
    } else if (slot === 'north-east-veranda') {
      // Photo bd78a055.jpg: 3-story pale yellow corner palazzo with 4-bay glazed rooftop veranda + twin palms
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
    } else if (slot === 'east-ne-corner') {
      // Photos fa1f9fd5.png & aa82efc9.png: Salmon-pink upper stories, continuous 1st floor balcony,
      // exposed red-brick ground floor, "Naif" black signboard, and "La Suite" white cantilevered pergola veranda!
      const bays = [0.22, 0.5, 0.78];
      for (const t of bays) {
        const w2 = placeOnEdge(t, 2 * 3.5 + 1.5);
        buildWindowBayWithShutter(mergeBuckets, w2.x, w2.y, w2.z, faceAngle, {
          shutter: 'green',
          hasBalcony: true,
          balconyWidth: 2.0,
          isDoorTall: true,
        });
        const w1 = placeOnEdge(t, 1 * 3.5 + 1.5);
        buildWindowBayWithShutter(mergeBuckets, w1.x, w1.y, w1.z, faceAngle, {
          shutter: 'green',
          hasBalcony: false,
          isDoorTall: true,
        });
      }
      addContinuousBalconyBar(0.5, 1 * 3.5 + 0.35, Math.min(mainEdge.len * 0.86, 8.2));

      // Exposed terracotta-brick masonry on ground floor (fa1f9fd5.png)
      const brickBasePos = placeOnEdge(0.5, 1.65, 0.04);
      const brickWall = new THREE.BoxGeometry(mainEdge.len * 0.94, 3.3, 0.14);
      brickWall.rotateY(faceAngle);
      brickWall.translate(brickBasePos.x, brickBasePos.y, brickBasePos.z);
      mergeBuckets.brickMasonry.push(brickWall);

      // Black glowing "Naif" sign on upper ground fascia
      const naifPos = placeOnEdge(0.28, 3.08, 0.16);
      const naifSign = new THREE.Mesh(
        new THREE.BoxGeometry(2.15, 0.54, 0.1),
        new THREE.MeshStandardMaterial({
          map: naifSignTex,
          emissiveMap: naifSignTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.22,
          roughness: 0.32,
        })
      );
      naifSign.position.set(naifPos.x, naifPos.y, naifPos.z);
      naifSign.rotation.y = faceAngle;
      group.add(naifSign);

      // "La Suite" White Cantilevered Slatted Pergola Veranda (fa1f9fd5.png & aerial 697704ed.png top-right)
      const pDepth = 4.6;
      const pWidth = Math.min(mainEdge.len * 0.86, 8.6);
      const pHeight = 2.95;
      const pCenter = placeOnEdge(0.54, 0.08, pDepth * 0.5 + 0.15);
      const pergGroup = new THREE.Group();
      pergGroup.position.set(pCenter.x, pCenter.y, pCenter.z);
      pergGroup.rotation.y = faceAngle;

      const whiteAlumMat = new THREE.MeshStandardMaterial({ color: '#edece6', roughness: 0.42 });
      const darkSlatMat = new THREE.MeshStandardMaterial({ color: '#33363b', roughness: 0.6 });
      const pergGlassMat = new THREE.MeshStandardMaterial({
        color: '#a8c2cc',
        transparent: true,
        opacity: 0.34,
        roughness: 0.12,
        metalness: 0.2,
      });
      const darkFurnitureMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.55 });
      const fernMat = new THREE.MeshStandardMaterial({ color: '#4d7f32', roughness: 0.78 });

      // 6 white corner & perimeter posts + perimeter roof fascia
      for (const px of [-pWidth * 0.48, 0, pWidth * 0.48]) {
        for (const pz of [-pDepth * 0.46, pDepth * 0.46]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, pHeight, 0.14), whiteAlumMat);
          post.position.set(px, pHeight * 0.5, pz);
          post.castShadow = !isSoftwareGl;
          pergGroup.add(post);
        }
      }
      const fasciaF = new THREE.Mesh(new THREE.BoxGeometry(pWidth, 0.24, 0.16), whiteAlumMat);
      fasciaF.position.set(0, pHeight, pDepth * 0.46);
      const fasciaB = fasciaF.clone();
      fasciaB.position.set(0, pHeight, -pDepth * 0.46);
      const fasciaL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, pDepth), whiteAlumMat);
      fasciaL.position.set(-pWidth * 0.48, pHeight, 0);
      const fasciaR = fasciaL.clone();
      fasciaR.position.set(pWidth * 0.48, pHeight, 0);
      pergGroup.add(fasciaF, fasciaB, fasciaL, fasciaR);

      // Flat dark louvre slats inside white frame (matching aerial drone photo top-right)
      const pergolaRoof = new THREE.Mesh(
        new THREE.BoxGeometry(pWidth - 0.2, 0.08, pDepth - 0.2),
        darkSlatMat
      );
      pergolaRoof.position.set(0, pHeight + 0.02, 0);
      pergolaRoof.castShadow = !isSoftwareGl;
      pergGroup.add(pergolaRoof);

      // Glass windscreens on sides
      const screenL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.55, pDepth * 0.86), pergGlassMat);
      screenL.position.set(-pWidth * 0.47, 1.05, 0);
      const screenR = screenL.clone();
      screenR.position.set(pWidth * 0.47, 1.05, 0);
      pergGroup.add(screenL, screenR);

      // Hanging fern baskets along front beam + interior dark bar tables & stools
      for (const fx of [-pWidth * 0.3, 0, pWidth * 0.3]) {
        const basket = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), fernMat);
        basket.position.set(fx, pHeight - 0.55, pDepth * 0.44);
        pergGroup.add(basket);
      }
      for (const tx of [-pWidth * 0.28, 0, pWidth * 0.28]) {
        for (const tz of [-pDepth * 0.18, pDepth * 0.2]) {
          const tbl = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.75, 0.88), darkFurnitureMat);
          tbl.position.set(tx, 0.38, tz);
          pergGroup.add(tbl);
        }
      }
      group.add(pergGroup);

      // Register real 2D PolygonCollider for La Suite pergola so player never walks through glass/tables
      const cA = Math.cos(faceAngle);
      const sA = Math.sin(faceAngle);
      const pergLocalPts: Array<[number, number]> = [
        [-pWidth * 0.49, -pDepth * 0.48],
        [pWidth * 0.49, -pDepth * 0.48],
        [pWidth * 0.49, pDepth * 0.48],
        [-pWidth * 0.49, pDepth * 0.48],
      ];
      polyColliders.push(
        makePolygonCollider(
          'la-suite-pergola',
          pergLocalPts.map(([lx, lz]) => ({
            x: pCenter.x + lx * cA + lz * sA,
            z: pCenter.z - lx * sA + lz * cA,
          }))
        )
      );
    } else if (slot === 'east-caracas') {
      // Photo 1203557_583db513.jpg: Golden-yellow 3-story palazzo, 4 green-shuttered balcony bays,
      // left arched stone portal + black CARACAS bar storefront, white valance awning & twin topiary cypresses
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

      // Far-left carved pale stone arched portal + wood double doors
      const portalPos = placeOnEdge(0.14, 1.58, 0.1);
      const pStone = new THREE.BoxGeometry(2.35, 3.3, 0.26);
      pStone.rotateY(faceAngle);
      pStone.translate(portalPos.x, portalPos.y, portalPos.z);
      mergeBuckets.stoneTrims.push(pStone);
      const pWood = new THREE.BoxGeometry(1.45, 2.75, 0.3);
      pWood.rotateY(faceAngle);
      pWood.translate(portalPos.x, portalPos.y - 0.12, portalPos.z);
      mergeBuckets.woodDoors.push(pWood);

      // Right 3/4: Black CARACAS bar storefront wall, glowing sign & sloped black awning with valance
      const barPos = placeOnEdge(0.64, 1.65, 0.11);
      const barSpan = mainEdge.len * 0.64;
      const blackFront = new THREE.BoxGeometry(barSpan, 3.3, 0.22);
      blackFront.rotateY(faceAngle);
      blackFront.translate(barPos.x, barPos.y, barPos.z);
      mergeBuckets.darkSteel.push(blackFront);

      const barGlass = new THREE.BoxGeometry(1.75, 2.45, 0.28);
      barGlass.rotateY(faceAngle);
      barGlass.translate(barPos.x, barPos.y - 0.35, barPos.z);
      mergeBuckets.glassPanes.push(barGlass);

      // Cantilevered black awning + CARACAS valance text (Photo 1203557_583db513.jpg)
      const awningSpan = barSpan * 0.74;
      const awningPos = placeOnEdge(0.64, 2.68, 0.86);
      const awning = new THREE.BoxGeometry(awningSpan, 0.12, 1.55);
      awning.rotateX(0.24);
      awning.rotateY(faceAngle);
      awning.translate(awningPos.x, awningPos.y, awningPos.z);
      mergeBuckets.darkSteel.push(awning);

      const valPos = placeOnEdge(0.64, 2.46, 1.58);
      const valanceMesh = new THREE.Mesh(
        new THREE.BoxGeometry(awningSpan, 0.26, 0.06),
        new THREE.MeshStandardMaterial({ map: caracasValanceTex, roughness: 0.55 })
      );
      valanceMesh.position.set(valPos.x, valPos.y, valPos.z);
      valanceMesh.rotation.y = faceAngle;
      group.add(valanceMesh);

      // Black & White "CARACAS" Signboard above awning
      const signPos = placeOnEdge(0.64, 3.36, 0.3);
      const signMesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.15, 0.68, 0.12),
        new THREE.MeshStandardMaterial({
          map: caracasSignTex,
          emissiveMap: caracasSignTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.22,
          roughness: 0.34,
        })
      );
      signMesh.position.set(signPos.x, signPos.y, signPos.z);
      signMesh.rotation.y = faceAngle;
      group.add(signMesh);

      // Twin slim green topiary cones in black planters flanking CARACAS entrance (1203557_583db513.jpg)
      const topiaryPotMat = new THREE.MeshStandardMaterial({ color: '#18191c', roughness: 0.6 });
      const topiaryLeafMat = new THREE.MeshStandardMaterial({ color: '#3b6826', roughness: 0.78 });
      for (const topT of [0.49, 0.78]) {
        const tp = placeOnEdge(topT, 0.28, 0.45);
        const pot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.42), topiaryPotMat);
        pot.position.set(tp.x, tp.y, tp.z);
        pot.rotation.y = faceAngle;
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.35, 8), topiaryLeafMat);
        cone.position.set(tp.x, tp.y + 0.92, tp.z);
        group.add(pot, cone);
      }
    } else if (slot === 'east-caracas-food') {
      // Photo 1203557_583db513.jpg: Narrow 3.5-story two-tone palazzo w/ open steel rooftop pergola,
      // continuous balconies, green shutters on fl2, reddish rolling shutters on fl1,
      // black arched Caracas FOOD doorway + open brown-shuttered glass door on right
      for (const t of [0.28, 0.72]) {
        const w2 = placeOnEdge(t, 2 * 3.7 + 1.55);
        buildWindowBayWithShutter(mergeBuckets, w2.x, w2.y, w2.z, faceAngle, {
          shutter: 'green',
          hasBalcony: false,
          isDoorTall: true,
        });
        const w1 = placeOnEdge(t, 1 * 3.7 + 1.55);
        buildWindowBayWithShutter(mergeBuckets, w1.x, w1.y, w1.z, faceAngle, {
          shutter: 'red',
          hasBalcony: false,
          isDoorTall: true,
        });
      }
      addContinuousBalconyBar(0.5, 2 * 3.7 + 0.4, Math.min(mainEdge.len * 0.9, 5.8));
      addContinuousBalconyBar(0.5, 1 * 3.7 + 0.4, Math.min(mainEdge.len * 0.9, 5.8));

      // Open slender steel rooftop pergola frame above cornice (1203557_583db513.jpg & 9d292d3c.png)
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

      // Black arched "Caracas FOOD" doorway (left bay)
      const cfPos = placeOnEdge(0.3, 1.65, 0.14);
      const cfArch = new THREE.Mesh(
        new THREE.BoxGeometry(2.25, 3.25, 0.18),
        new THREE.MeshStandardMaterial({
          map: caracasFoodTex,
          emissiveMap: caracasFoodTex,
          emissive: new THREE.Color('#ffffff'),
          emissiveIntensity: 0.22,
          roughness: 0.38,
        })
      );
      cfArch.position.set(cfPos.x, cfPos.y, cfPos.z);
      cfArch.rotation.y = faceAngle;
      group.add(cfArch);

      // Right bay: white-framed glass shop door with open dark-brown arched wood shutters (1203557_583db513.jpg)
      const rightDoorPos = placeOnEdge(0.75, 1.48, 0.09);
      const rFrame = new THREE.BoxGeometry(2.15, 2.95, 0.16);
      rFrame.rotateY(faceAngle);
      rFrame.translate(rightDoorPos.x, rightDoorPos.y, rightDoorPos.z);
      mergeBuckets.whiteShopBands.push(rFrame);
      const rGlass = new THREE.BoxGeometry(1.5, 2.45, 0.2);
      rGlass.rotateY(faceAngle);
      rGlass.translate(rightDoorPos.x, rightDoorPos.y - 0.1, rightDoorPos.z);
      mergeBuckets.glassPanes.push(rGlass);
      for (const sx of [-1.2, 1.2]) {
        const sh = new THREE.BoxGeometry(0.48, 2.75, 0.12);
        sh.translate(sx, 0, 0.08);
        sh.rotateY(faceAngle);
        sh.translate(rightDoorPos.x, rightDoorPos.y, rightDoorPos.z);
        mergeBuckets.woodDoors.push(sh);
      }
    } else if (slot === 'east-beige-grey') {
      // Photo 1203557_583db513.jpg right: weathered beige-grey 3-story w/ rough stone lower fascia,
      // red rolling shutter fl1, cream shutter fl2, closed corrugated metal saracinesca + brown wood door
      const w2 = placeOnEdge(0.45, 2 * 3.55 + 1.5);
      buildWindowBayWithShutter(mergeBuckets, w2.x, w2.y, w2.z, faceAngle, {
        shutter: 'cream',
        hasBalcony: true,
        balconyWidth: 1.9,
      });
      const w1 = placeOnEdge(0.45, 1 * 3.55 + 1.5);
      buildWindowBayWithShutter(mergeBuckets, w1.x, w1.y, w1.z, faceAngle, {
        shutter: 'red',
        hasBalcony: true,
        balconyWidth: 2.0,
        isDoorTall: true,
      });
      const baseStonePos = placeOnEdge(0.5, 1.55, 0.04);
      const baseStone = new THREE.BoxGeometry(mainEdge.len * 0.94, 3.1, 0.12);
      baseStone.rotateY(faceAngle);
      baseStone.translate(baseStonePos.x, baseStonePos.y, baseStonePos.z);
      mergeBuckets.stoneTrims.push(baseStone);

      const sarPos = placeOnEdge(0.32, 1.32, 0.1);
      const sar = new THREE.BoxGeometry(1.65, 2.55, 0.16);
      sar.rotateY(faceAngle);
      sar.translate(sarPos.x, sarPos.y, sarPos.z);
      mergeBuckets.saracinesche.push(sar);

      const sideDoorPos = placeOnEdge(0.75, 1.35, 0.1);
      const sideDoor = new THREE.BoxGeometry(1.15, 2.6, 0.16);
      sideDoor.rotateY(faceAngle);
      sideDoor.translate(sideDoorPos.x, sideDoorPos.y, sideDoorPos.z);
      mergeBuckets.woodDoors.push(sideDoor);
    } else if (slot === 'east-light-grey') {
      // Photo 1203557_583db513.jpg far right: smooth light-grey palazzo w/ continuous iron balconies & white shop band
      for (const fl of [1, 2]) {
        for (const t of [0.28, 0.72]) {
          const wp = placeOnEdge(t, fl * 3.55 + 1.5);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: fl === 1 ? 'none' : 'cream',
            hasBalcony: false,
            isDoorTall: true,
          });
        }
        addContinuousBalconyBar(0.5, fl * 3.55 + 0.35, Math.min(mainEdge.len * 0.88, 6.2));
      }
      const wBandPos = placeOnEdge(0.5, 1.5, 0.05);
      const wBand = new THREE.BoxGeometry(mainEdge.len * 0.9, 2.9, 0.12);
      wBand.rotateY(faceAngle);
      wBand.translate(wBandPos.x, wBandPos.y, wBandPos.z);
      mergeBuckets.whiteShopBands.push(wBand);
      const dp = placeOnEdge(0.3, 1.35, 0.11);
      const door = new THREE.BoxGeometry(1.3, 2.6, 0.16);
      door.rotateY(faceAngle);
      door.translate(dp.x, dp.y, dp.z);
      mergeBuckets.woodDoors.push(door);
    } else {
      // sw-curved-palazzo (1 Via Roma corner) & annex-ochre
      const bayCount = mainEdge.len > 12 ? 3 : mainEdge.len > 7 ? 2 : 1;
      for (let fl = 1; fl < spec.levels; fl++) {
        for (let k = 0; k < bayCount; k++) {
          const t = bayCount === 1 ? 0.5 : 0.2 + (k / (bayCount - 1)) * 0.6;
          const wp = placeOnEdge(t, fl * 3.3 + 1.45);
          buildWindowBayWithShutter(mergeBuckets, wp.x, wp.y, wp.z, faceAngle, {
            shutter: slot === 'sw-curved-palazzo' ? 'green' : 'none',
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

      if (slot === 'sw-curved-palazzo') {
        const plaquePos = placeOnEdge(0.14, 3.2, 0.14);
        const plaque = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 0.36, 0.06),
          new THREE.MeshStandardMaterial({ map: viaRomaTex, roughness: 0.65 })
        );
        plaque.position.set(plaquePos.x, plaquePos.y, plaquePos.z);
        plaque.rotation.y = faceAngle;
        group.add(plaque);
      }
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
  emitMerged(mergeBuckets.brickMasonry, new THREE.MeshStandardMaterial({ color: '#9c5241', roughness: 0.88 }));
  emitMerged(mergeBuckets.whiteShopBands, new THREE.MeshStandardMaterial({ color: '#e6e3dc', roughness: 0.7 }));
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

  // 4a. Ornamental 3-Lantern Black Streetlamps (Photos 697704ed.png, bd78a055.jpg, 1203557_583db513.jpg)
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

  addHexLantern(0, 5.2, 0, 1.05);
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
    [-12.0, 6.8, Math.PI * 0.5], // NE inside octagon near La Suite (aerial photo)
    [3.5, 7.4, Math.PI * 0.5], // East CARACAS promenade (1203557_583db513.jpg)
    [14.5, 7.4, Math.PI * 0.5], // East Caracas FOOD promenade (1203557_583db513.jpg)
    [-15.5, -10.2, 0], // NW octagon corner lamp (aerial photo)
    [11.0, -10.6, 0], // SW octagon corner lamp (aerial photo)
    [-22.0, -1.5, 0.2], // North bay promenade lamp (bd78a055.jpg)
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

  // 4b. West Sidewalk Multi-Sphere White Globe Lamps (Photos f34a9d7a.jpg & images_c92a7b94.jpg)
  const globeIronParts: THREE.BufferGeometry[] = [lampBase.clone(), lampShaft.clone()];
  const globeGlassParts: THREE.BufferGeometry[] = [];
  for (let a = 0; a < 4; a++) {
    const ang = (a / 4) * Math.PI * 2 + Math.PI * 0.25;
    const arm = new THREE.BoxGeometry(0.56, 0.055, 0.055);
    arm.translate(0.28, 0, 0);
    arm.rotateY(ang);
    arm.translate(0, 4.72, 0);
    globeIronParts.push(arm);
    const globe = new THREE.SphereGeometry(0.19, 10, 8);
    globe.translate(Math.cos(ang) * 0.56, 4.86, -Math.sin(ang) * 0.56);
    globeGlassParts.push(globe);
  }
  const topGlobe = new THREE.SphereGeometry(0.2, 10, 8);
  topGlobe.translate(0, 5.15, 0);
  globeGlassParts.push(topGlobe);

  const whiteGlobeMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: new THREE.Color('#ffcf86'),
    emissiveIntensity: 0.16,
    roughness: 0.2,
  });
  lampGlassMats.push(whiteGlobeMat);

  const globeLampSpots: Array<[number, number]> = [
    [-22.0, -23.2],
    [-11.5, -23.2],
    [13.5, -22.5],
  ];
  const globePoles = new THREE.InstancedMesh(safeMerge(globeIronParts)!, blackIronMat, globeLampSpots.length);
  const globeGlasses = new THREE.InstancedMesh(safeMerge(globeGlassParts)!, whiteGlobeMat, globeLampSpots.length);
  for (let i = 0; i < globeLampSpots.length; i++) {
    const p = pLoc(globeLampSpots[i][0], globeLampSpots[i][1]);
    const y = terrain.getHeight(p.x, p.z) + 0.34;
    dummy.position.set(p.x, y, p.z);
    dummy.rotation.set(0, axisAngle, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    globePoles.setMatrixAt(i, dummy.matrix);
    globeGlasses.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.42, kind: 'lamp' });
    if (i < 2) {
      const pl = new THREE.PointLight('#ffbe6b', 0, 22, 1.55);
      pl.position.set(p.x, y + 5.1, p.z);
      group.add(pl);
      nightLights.push(pl);
    }
  }
  globePoles.instanceMatrix.needsUpdate = true;
  globeGlasses.instanceMatrix.needsUpdate = true;
  globePoles.computeBoundingSphere();
  globeGlasses.computeBoundingSphere();
  group.add(globePoles, globeGlasses);

  // 4c. Large Square Grey Concrete Planters + Small Citrus Trees (Photos afbc0339.png & 697704ed.png)
  //     plus Terracotta Flowerpots (Photo bd78a055.jpg) & Small Square Curb Planters (Photo 697704ed.png)
  const terracottaMat = new THREE.MeshStandardMaterial({ color: '#b45a3d', roughness: 0.8 });
  const concretePlanterMat = new THREE.MeshStandardMaterial({ color: '#787b80', roughness: 0.86 });
  const curbPlanterMat = new THREE.MeshStandardMaterial({ color: '#cfc7b8', roughness: 0.78 });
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
    [-1.5, 4.2], // Foreground right terracotta pot in Photo bd78a055.jpg
    [-8.5, 3.8], // Mid-back terracotta pot in Photo bd78a055.jpg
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

  // Square grey concrete citrus planters (afbc0339.png & aerial photo)
  const sqBox = new THREE.BoxGeometry(0.98, 0.86, 0.98);
  sqBox.translate(0, 0.43, 0);
  const sqRim = new THREE.BoxGeometry(1.06, 0.08, 1.06);
  sqRim.translate(0, 0.84, 0);
  const sqPlanterGeo = safeMerge([sqBox, sqRim])!;
  const sqTrunkGeo = new THREE.CylinderGeometry(0.055, 0.075, 1.15, 6);
  sqTrunkGeo.translate(0, 1.32, 0);
  const sqLeafA = new THREE.DodecahedronGeometry(0.76, 1);
  sqLeafA.translate(0, 2.18, 0);
  const sqLeafB = new THREE.DodecahedronGeometry(0.52, 1);
  sqLeafB.translate(-0.28, 2.38, 0.22);
  const sqLeafGeo = safeMerge([sqLeafA, sqLeafB])!;

  const concretePlanterSpots: Array<[number, number]> = [
    [-13.5, -8.8], // West promenade north planter
    [-4.2, -8.8], // West promenade center planter (afbc0339.png foreground!)
    [4.8, -8.8], // West promenade south planter
    [-2.5, 8.6], // East spoke edge planter (aerial drone photo)
  ];
  const sqBoxInst = new THREE.InstancedMesh(sqPlanterGeo, concretePlanterMat, concretePlanterSpots.length);
  const sqTrunkInst = new THREE.InstancedMesh(sqTrunkGeo, barkMat, concretePlanterSpots.length);
  const sqLeafInst = new THREE.InstancedMesh(sqLeafGeo, leafMat, concretePlanterSpots.length);
  sqBoxInst.castShadow = !isSoftwareGl;
  sqLeafInst.castShadow = !isSoftwareGl;
  for (let i = 0; i < concretePlanterSpots.length; i++) {
    const p = pLoc(concretePlanterSpots[i][0], concretePlanterSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    sqBoxInst.setMatrixAt(i, dummy.matrix);
    sqTrunkInst.setMatrixAt(i, dummy.matrix);
    sqLeafInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.74, kind: 'planter' });
  }
  sqBoxInst.instanceMatrix.needsUpdate = true;
  sqTrunkInst.instanceMatrix.needsUpdate = true;
  sqLeafInst.instanceMatrix.needsUpdate = true;
  sqBoxInst.computeBoundingSphere();
  sqTrunkInst.computeBoundingSphere();
  sqLeafInst.computeBoundingSphere();
  group.add(sqBoxInst, sqTrunkInst, sqLeafInst);

  // Small square curb planters with compact shrubs along East & West curbs (aerial drone photo)
  const smBoxGeo = new THREE.BoxGeometry(0.56, 0.4, 0.56);
  smBoxGeo.translate(0, 0.2, 0);
  const smBushGeo = new THREE.DodecahedronGeometry(0.36, 0);
  smBushGeo.translate(0, 0.52, 0);
  const curbPlanterCoords: Array<[number, number]> = [];
  for (let al = -19; al <= 17; al += 5.2) {
    curbPlanterCoords.push([al, -14.8]); // West curb row
  }
  for (let al = -8; al <= 16; al += 5.6) {
    curbPlanterCoords.push([al, 10.6]); // East curb row
  }
  const smBoxInst = new THREE.InstancedMesh(smBoxGeo, curbPlanterMat, curbPlanterCoords.length);
  const smBushInst = new THREE.InstancedMesh(smBushGeo, leafMat, curbPlanterCoords.length);
  for (let i = 0; i < curbPlanterCoords.length; i++) {
    const p = pLoc(curbPlanterCoords[i][0], curbPlanterCoords[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.4, p.z);
    dummy.rotation.set(0, axisAngle, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    smBoxInst.setMatrixAt(i, dummy.matrix);
    smBushInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.4, kind: 'planter' });
  }
  smBoxInst.instanceMatrix.needsUpdate = true;
  smBushInst.instanceMatrix.needsUpdate = true;
  smBoxInst.computeBoundingSphere();
  smBushInst.computeBoundingSphere();
  group.add(smBoxInst, smBushInst);

  // Twin tall Mediterranean palm trees flanking North Piazza gap (Photo bd78a055.jpg left)
  const palmSpots: Array<[number, number]> = [
    [-25.5, -10.5],
    [-26.2, -7.2],
  ];
  const palmTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 6.2, 7);
  palmTrunkGeo.translate(0, 3.1, 0);
  const palmFronds: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 8; f++) {
    const ang = (f / 8) * Math.PI * 2;
    const frond = new THREE.ConeGeometry(0.45, 2.5, 4);
    frond.rotateX(1.05);
    frond.rotateY(ang);
    frond.translate(Math.sin(ang) * 1.1, 6.1, Math.cos(ang) * 1.1);
    palmFronds.push(frond);
  }
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, barkMat, palmSpots.length);
  const palmCrownInst = new THREE.InstancedMesh(safeMerge(palmFronds)!, leafMat, palmSpots.length);
  palmCrownInst.castShadow = !isSoftwareGl;
  for (let i = 0; i < palmSpots.length; i++) {
    const p = pLoc(palmSpots[i][0], palmSpots[i][1]);
    dummy.position.set(p.x, terrain.getHeight(p.x, p.z) + 0.36, p.z);
    dummy.rotation.set(0, i * 0.8, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    palmTrunkInst.setMatrixAt(i, dummy.matrix);
    palmCrownInst.setMatrixAt(i, dummy.matrix);
    circleColliders.push({ x: p.x, z: p.z, r: 0.45, kind: 'planter' });
  }
  palmTrunkInst.instanceMatrix.needsUpdate = true;
  palmCrownInst.instanceMatrix.needsUpdate = true;
  palmTrunkInst.computeBoundingSphere();
  palmCrownInst.computeBoundingSphere();
  group.add(palmTrunkInst, palmCrownInst);

  // 4d. Closed White Parasols (Ombrelloni bianchi chiusi) on round stone bases (Photos bd78a055, fa1f9fd5, 1203557)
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
    [-3.0, -1.3], // Center closed parasol beside 3-lantern lamp (Photo bd78a055)
    [-2.5, -7.8], // Left closed parasol (Photo bd78a055)
    [-16.8, 5.4], // NE corner closed parasol beside Putto statue (Photo fa1f9fd5.png)
    [-7.5, 8.8], // Caracas patio parasol 1 (Photo 1203557_583db513.jpg)
    [-3.5, 8.8], // Caracas patio parasol 2 (Photo 1203557_583db513.jpg)
    [0.5, 8.8], // Caracas patio parasol 3 (Photo 1203557_583db513.jpg)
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

  // 4e. White Outdoor Café Tables & Chairs outside CARACAS (Photo 1203557_583db513.jpg)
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
    [-8.6, 8.2],
    [-5.8, 8.2],
    [-2.8, 8.2],
    [0.2, 8.2],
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

  // 4f. Seated Elders' Chair Cluster facing Chiesa Madre (Photo f34a9d7a.jpg foreground!)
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

  // 4g. Travertine Benches with Circular Stone End-Supports + Slat Bench + Limestone Totem + Putto Statue Pedestal
  const benchSlab = new THREE.BoxGeometry(2.1, 0.14, 0.58);
  benchSlab.translate(0, 0.46, 0);
  const drumL = new THREE.CylinderGeometry(0.24, 0.24, 0.54, 14);
  drumL.rotateX(Math.PI / 2);
  drumL.translate(-0.74, 0.24, 0);
  const drumR = new THREE.CylinderGeometry(0.24, 0.24, 0.54, 14);
  drumR.rotateX(Math.PI / 2);
  drumR.translate(0.74, 0.24, 0);
  const benchGeo = safeMerge([benchSlab, drumL, drumR])!;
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

  // Dark stone/wood slat bench beside foreground West planter (Photo afbc0339.png)
  const slatBenchPos = pLoc(-4.2, -10.5);
  const slatBench = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.1, 0.52),
    new THREE.MeshStandardMaterial({ color: '#3b332d', roughness: 0.78 })
  );
  slatBench.position.set(slatBenchPos.x, terrain.getHeight(slatBenchPos.x, slatBenchPos.z) + 0.82, slatBenchPos.z);
  slatBench.rotation.y = axisAngle + Math.PI * 0.5;
  group.add(slatBench);
  circleColliders.push({ x: slatBenchPos.x, z: slatBenchPos.z, r: 0.9, kind: 'bench' });

  // Carved Limestone Totem Fountain w/ plinth, cap & 3 recessed niches (Photos afbc0339.png & 9d292d3c.png)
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

  // Square Limestone Pedestal with Small Putto / Cherub Sculpture near La Suite (Photo fa1f9fd5.png)
  const puttoPos = pLoc(-15.5, 5.4);
  const puttoGround = terrain.getHeight(puttoPos.x, puttoPos.z) + 0.4;
  const puttoGroup = new THREE.Group();
  puttoGroup.position.set(puttoPos.x, puttoGround, puttoPos.z);
  puttoGroup.rotation.y = axisAngle - Math.PI * 0.35;
  const pedBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.92, 0.76), totemMat);
  pedBase.position.y = 0.46;
  const pedCap = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.1, 0.84), totemMat);
  pedCap.position.y = 0.96;
  const statueMat = new THREE.MeshStandardMaterial({ color: '#cab89e', roughness: 0.7 });
  const puttoTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.44, 8), statueMat);
  puttoTorso.position.set(0, 1.22, 0);
  const puttoHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), statueMat);
  puttoHead.position.set(0, 1.5, 0.04);
  puttoGroup.add(pedBase, pedCap, puttoTorso, puttoHead);
  group.add(puttoGroup);
  circleColliders.push({ x: puttoPos.x, z: puttoPos.z, r: 0.58, kind: 'totem' });

  // Perimeter Anthracite Bollards along West curb edge (Photo afbc0339.png)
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

  // NW Sidewalk Globular Pruned Trees in Low Concrete Planters (Photos f34a9d7a.jpg & images_c92a7b94.jpg)
  const nwTreeSpots: Array<[number, number]> = [
    [-19, -22.8],
    [-9.5, -22.8],
    [10.5, -22.0],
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
  buildChiesaMadreMonument(
    group,
    chiesaPose.anchorPos,
    chiesaPose.rotY,
    terrain,
    isSoftwareGl,
    maxAnisotropy,
    nightLights,
    circleColliders
  );
  // Protect Chiesa Madre facade + marble portal steps against clipping
  const cSin = Math.sin(chiesaPose.rotY);
  const cCos = Math.cos(chiesaPose.rotY);
  const churchStepPts: Array<[number, number]> = [
    [-7.1, 4.6],
    [7.1, 4.6],
    [7.1, 7.6],
    [-7.1, 7.6],
  ];
  polyColliders.push(
    makePolygonCollider(
      'chiesa-facade-steps',
      churchStepPts.map(([lx, lz]) => ({
        x: chiesaPose.anchorPos.x + lx * cCos + lz * cSin,
        z: chiesaPose.anchorPos.z - lx * cSin + lz * cCos,
      }))
    )
  );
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
