import * as THREE from 'three';
import { LocalPoint, TerrainModel } from './geo';
import { RiesiOsmData } from './osm';

interface NavEdge {
  to: number;
  length: number;
  width: number;
  hasCurb: boolean;
  isPedestrianZone: boolean;
  isCorsoOrPiazza: boolean;
  weight: number;
}

interface NavNode {
  id: number;
  x: number;
  z: number;
  edges: NavEdge[];
  isPlaza: boolean;
}

interface ObstacleCircle {
  x: number;
  z: number;
  r: number;
}

interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  points: LocalPoint[];
}

interface NpcProfile {
  heightScale: number;
  widthScale: number;
  depthScale: number;
  baseSpeed: number;
  strideFreq: number;
  skinColor: THREE.Color;
  topColor: THREE.Color;
  bottomColor: THREE.Color;
  shoeColor: THREE.Color;
  hairColor: THREE.Color;
  headgearKind: 0 | 1 | 2; // 0: short hair, 1: long hair, 2: coppola/hat
  useSkirt: boolean;
  hasBag: boolean;
  bagColor: THREE.Color;
  hunch: number; // subtle forward posture for older villagers
  seed: number;
}

interface NpcAgent {
  id: number;
  profile: NpcProfile;

  // Graph navigation
  fromNode: number;
  toNode: number;
  prevNode: number;
  edgeIndex: number;
  progress: number; // 0..1 along current edge
  edgeLength: number;
  lateralSide: -1 | 1;
  lateralFrac: number; // slight per-pedestrian lane variation

  // World transform & smoothing
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;

  // Behavior & gait
  state: 'walking' | 'pausing';
  stateTimer: number;
  walkBlend: number; // 0 = idle, 1 = full walk
  gaitPhase: number;
  currentSpeed: number;
  avoidOffsetX: number;
  avoidOffsetZ: number;

  // Distance LOD & throttled update accumulator
  farAccumDt: number;
}

// Pre-allocated scratch math objects (zero GC in render loop)
const _mat4 = new THREE.Matrix4();
const _matRoot = new THREE.Matrix4();
const _matTorso = new THREE.Matrix4();
const _matHead = new THREE.Matrix4();
const _matHip = new THREE.Matrix4();
const _matKnee = new THREE.Matrix4();
const _matShoulder = new THREE.Matrix4();
const _matElbow = new THREE.Matrix4();
const _matLocal = new THREE.Matrix4();
const _vecPos = new THREE.Vector3();
const _vecScale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();

const SKIN_PALETTE = ['#f0c8a8', '#e2b492', '#d5a27c', '#f3d2bc', '#c68c65', '#e9be9e'];
const TOP_PALETTE = [
  '#f4efe6', // linen cream
  '#2d4a63', // mediterranean navy
  '#5c6f4e', // olive
  '#9e4b35', // terracotta
  '#42464d', // charcoal
  '#7ba0c4', // sky cotton shirt
  '#c9964c', // warm ochre
  '#7a313a', // wine/burgundy
  '#dcd5c7', // sand polo
  '#355e58', // teal green
  '#6c584c', // warm brown
];
const BOTTOM_PALETTE = [
  '#243044', // dark denim
  '#33363b', // charcoal slacks
  '#8c7b65', // khaki chinos
  '#bcae96', // beige linen
  '#1f242d', // black trousers
  '#4b586e', // mid denim
  '#57483d', // brown corduroy
];
const SHOE_PALETTE = ['#1f1d1b', '#3f2e22', '#524942', '#d6d3cd', '#27272a'];
const HAIR_PALETTE = ['#1f1916', '#3b2b22', '#594030', '#7c7874', '#d4d0c8', '#6b4c35'];
const HAT_PALETTE = ['#3a3530', '#6d5c49', '#2b323b', '#8e7c63', '#524940'];
const BAG_PALETTE = ['#5c3d28', '#27272a', '#7c2d12', '#1e3a5f', '#6b5b47'];

function seededRandom(seed: number): () => number {
  let s = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = normalizeAngle(target - current);
  return normalizeAngle(current + diff * (1 - Math.exp(-lambda * dt)));
}

function pointInPolygon(x: number, z: number, pts: LocalPoint[]): boolean {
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

function closestPointOnPolygonBoundary(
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

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(12, 10, 9, 0.55)');
  grad.addColorStop(0.55, 'rgba(12, 10, 9, 0.22)');
  grad.addColorStop(1, 'rgba(12, 10, 9, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position.array as Float32Array;
    const norm = g.attributes.normal.array as Float32Array;
    positions.set(pos, offset);
    normals.set(norm, offset);
    offset += pos.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return merged;
}

export class PedestrianSystem {
  private scene: THREE.Scene;
  private terrain: TerrainModel;
  private osm: RiesiOsmData;
  private isSoftwareGl: boolean;

  private nodes: NavNode[] = [];
  private agents: NpcAgent[] = [];
  private buildingGrid = new Map<string, BuildingCollider[]>();
  private obstacleGrid = new Map<string, ObstacleCircle[]>();
  private readonly cellSize = 18;

  // Spatial grid for NPC-to-NPC separation (reused without reallocating buckets)
  private npcGrid = new Map<number, NpcAgent[]>();

  // Instanced articulated meshes (15 total draw calls for all near NPCs + 1 LOD mesh)
  private readonly maxNpcs = 138;
  private torsoInst!: THREE.InstancedMesh;
  private pelvisInst!: THREE.InstancedMesh;
  private skirtInst!: THREE.InstancedMesh;
  private headInst!: THREE.InstancedMesh;
  private hairShortInst!: THREE.InstancedMesh;
  private hairLongInst!: THREE.InstancedMesh;
  private hatInst!: THREE.InstancedMesh;
  private upperArmLInst!: THREE.InstancedMesh;
  private upperArmRInst!: THREE.InstancedMesh;
  private forearmLInst!: THREE.InstancedMesh;
  private forearmRInst!: THREE.InstancedMesh;
  private thighLInst!: THREE.InstancedMesh;
  private thighRInst!: THREE.InstancedMesh;
  private calfLInst!: THREE.InstancedMesh;
  private calfRInst!: THREE.InstancedMesh;
  private shoeLInst!: THREE.InstancedMesh;
  private shoeRInst!: THREE.InstancedMesh;
  private bagInst!: THREE.InstancedMesh;
  private shadowInst!: THREE.InstancedMesh;
  private lodFarInst!: THREE.InstancedMesh;

  private allInstancedMeshes: THREE.InstancedMesh[] = [];
  private createdTextures: THREE.Texture[] = [];
  private farBatchOffset = 0;

  constructor(
    scene: THREE.Scene,
    terrain: TerrainModel,
    osm: RiesiOsmData,
    isSoftwareGl: boolean
  ) {
    this.scene = scene;
    this.terrain = terrain;
    this.osm = osm;
    this.isSoftwareGl = isSoftwareGl;

    this.buildCollisionGrids();
    this.buildNavigationGraph();
    this.buildInstancedMeshes();
    this.spawnAgents();
  }

  private gridKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private buildCollisionGrids() {
    // 1. Building colliders
    for (const b of this.osm.buildings) {
      if (b.points.length < 3) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of b.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      const col: BuildingCollider = {
        minX: minX - 1.0,
        maxX: maxX + 1.0,
        minZ: minZ - 1.0,
        maxZ: maxZ + 1.0,
        points: b.points,
      };
      const cMinX = Math.floor(col.minX / this.cellSize);
      const cMaxX = Math.floor(col.maxX / this.cellSize);
      const cMinZ = Math.floor(col.minZ / this.cellSize);
      const cMaxZ = Math.floor(col.maxZ / this.cellSize);
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
          const k = this.gridKey(cx, cz);
          let arr = this.buildingGrid.get(k);
          if (!arr) {
            arr = [];
            this.buildingGrid.set(k, arr);
          }
          arr.push(col);
        }
      }
    }

    // 2. Static obstacle circles (monument, flowerbeds, benches, dehors, fountain, parked cars)
    const addObs = (x: number, z: number, r: number) => {
      const obs: ObstacleCircle = { x, z, r };
      const cMinX = Math.floor((x - r) / this.cellSize);
      const cMaxX = Math.floor((x + r) / this.cellSize);
      const cMinZ = Math.floor((z - r) / this.cellSize);
      const cMaxZ = Math.floor((z + r) / this.cellSize);
      for (let cx = cMinX; cx <= cMaxX; cx++) {
        for (let cz = cMinZ; cz <= cMaxZ; cz++) {
          const k = this.gridKey(cx, cz);
          let arr = this.obstacleGrid.get(k);
          if (!arr) {
            arr = [];
            this.obstacleGrid.set(k, arr);
          }
          arr.push(obs);
        }
      }
    };

    const pg = this.osm.piazzaGaribaldiCenter;
    addObs(pg.x - 10, pg.z + 6, 4.2); // Monumento ai Caduti
    addObs(pg.x - 16, pg.z - 10, 4.0); // Aiuola NW + palm
    addObs(pg.x + 15, pg.z + 10, 4.0); // Aiuola SE + palm
    addObs(pg.x - 15, pg.z + 14, 4.0); // Aiuola SW + palm
    addObs(pg.x + 17, pg.z - 12, 1.4); // Palm NE

    // Bar dehors tables
    for (const [dx, dz] of [
      [-19, -16],
      [-15, -16],
      [12, 18],
      [16, 18],
      [25, -55],
      [28, -60],
    ]) {
      addObs(pg.x + dx, pg.z + dz, 1.6);
    }

    // Villa Comunale fountain & trees
    const vc = this.osm.villaComunaleCenter;
    addObs(vc.x, vc.z, 4.7);
    for (const [tx, tz] of [
      [-16, -12],
      [-8, -13],
      [-18, -5],
      [16, -12],
      [9, -13],
      [18, -5],
      [-16, 12],
      [-9, 13],
      [-18, 5],
      [16, 12],
      [8, 13],
      [18, 5],
    ]) {
      addObs(vc.x + tx, vc.z + tz, 1.2);
    }

    // Parked car obstacles (matching buildCarsAndStreetSigns placement)
    let carCount = 0;
    for (let rIdx = 0; rIdx < this.osm.roads.length && carCount < 130; rIdx++) {
      const r = this.osm.roads[rIdx];
      if (r.roadClass === 'service' || r.roadClass === 'pedestrian' || r.roadClass === 'steps') continue;
      for (let i = 0; i < r.points.length - 1 && carCount < 130; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 16) continue;
        if ((rIdx + i) % 2 === 0 && r.width >= 5.2) {
          const curbSide = (rIdx + i) % 4 === 0 ? -1 : 1;
          const latOffset = curbSide * (r.width * 0.33);
          const nx = -dz / len;
          const nz = dx / len;
          addObs(a.x + dx * 0.45 + nx * latOffset, a.z + dz * 0.45 + nz * latOffset, 2.0);
          carCount++;
        }
      }
    }
  }

  private resolveBuildingPush(x: number, z: number, margin: number): { x: number; z: number; hit: boolean } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let outX = x;
    let outZ = z;
    let hit = false;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cols = this.buildingGrid.get(this.gridKey(cx + dx, cz + dz));
        if (!cols) continue;
        for (const col of cols) {
          if (outX < col.minX - margin || outX > col.maxX + margin || outZ < col.minZ - margin || outZ > col.maxZ + margin) {
            continue;
          }
          const inside = pointInPolygon(outX, outZ, col.points);
          const closest = closestPointOnPolygonBoundary(outX, outZ, col.points);
          const dist = Math.sqrt(closest.distSq);

          if (inside) {
            const vx = closest.x - outX;
            const vz = closest.z - outZ;
            const vLen = Math.hypot(vx, vz) || 1;
            outX = closest.x + (vx / vLen) * (margin + 0.35);
            outZ = closest.z + (vz / vLen) * (margin + 0.35);
            hit = true;
          } else if (dist < margin) {
            const vx = outX - closest.x;
            const vz = outZ - closest.z;
            const vLen = Math.hypot(vx, vz) || 1;
            outX = closest.x + (vx / vLen) * margin;
            outZ = closest.z + (vz / vLen) * margin;
            hit = true;
          }
        }
      }
    }

    // Push out of static obstacles (monument, fountain, parked cars, trees)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const obsList = this.obstacleGrid.get(this.gridKey(cx + dx, cz + dz));
        if (!obsList) continue;
        for (const o of obsList) {
          const ox = outX - o.x;
          const oz = outZ - o.z;
          const dSq = ox * ox + oz * oz;
          const minR = o.r + 0.42;
          if (dSq < minR * minR) {
            const d = Math.sqrt(dSq) || 0.01;
            outX = o.x + (ox / d) * minR;
            outZ = o.z + (oz / d) * minR;
            hit = true;
          }
        }
      }
    }

    return { x: outX, z: outZ, hit };
  }

  private buildNavigationGraph() {
    const snapMap = new Map<string, number>();
    const snapCell = 1.6;

    const getOrCreateNode = (x: number, z: number, isPlaza = false): number => {
      const gx = Math.round(x / snapCell);
      const gz = Math.round(z / snapCell);

      // Search 3x3 neighbor snap cells for existing node within 2.0m
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const existingId = snapMap.get(`${gx + dx},${gz + dz}`);
          if (existingId !== undefined) {
            const node = this.nodes[existingId];
            if ((node.x - x) ** 2 + (node.z - z) ** 2 < 4.0) {
              if (isPlaza) node.isPlaza = true;
              return existingId;
            }
          }
        }
      }

      const pushed = this.resolveBuildingPush(x, z, 0.75);
      const id = this.nodes.length;
      this.nodes.push({ id, x: pushed.x, z: pushed.z, edges: [], isPlaza });
      snapMap.set(`${gx},${gz}`, id);
      return id;
    };

    const linkNodes = (
      aId: number,
      bId: number,
      width: number,
      hasCurb: boolean,
      isPedestrianZone: boolean,
      isCorsoOrPiazza: boolean,
      weight: number
    ) => {
      if (aId === bId) return;
      const a = this.nodes[aId];
      const b = this.nodes[bId];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 1.2) return;

      if (!a.edges.some((e) => e.to === bId)) {
        a.edges.push({ to: bId, length, width, hasCurb, isPedestrianZone, isCorsoOrPiazza, weight });
      }
      if (!b.edges.some((e) => e.to === aId)) {
        b.edges.push({ to: aId, length, width, hasCurb, isPedestrianZone, isCorsoOrPiazza, weight });
      }
    };

    // 1. Add real OSM roads within town bounds (~950m from Piazza Garibaldi)
    for (const r of this.osm.roads) {
      if (r.points.length < 2) continue;
      const hasCurb = r.isMainAxis || r.roadClass === 'secondary';
      const isPedestrianZone =
        r.roadClass === 'corso' || r.roadClass === 'pedestrian' || r.roadClass === 'steps';
      const isCorsoOrPiazza = r.roadClass === 'corso';
      const distCenter = Math.hypot(r.points[0].x, r.points[0].z);
      if (distCenter > 1050) continue;

      const weight = isCorsoOrPiazza
        ? 3.0
        : r.isMainAxis
        ? 2.2
        : r.roadClass === 'pedestrian' || r.roadClass === 'secondary'
        ? 1.7
        : r.roadClass === 'tertiary' || r.roadClass === 'residential'
        ? 1.1
        : 0.65;

      // Subdivide very long straight road segments (> 45m) for natural pauses & curve sampling
      let prevId = getOrCreateNode(r.points[0].x, r.points[0].z, isCorsoOrPiazza);
      for (let i = 1; i < r.points.length; i++) {
        const p0 = r.points[i - 1];
        const p1 = r.points[i];
        const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        if (segLen < 1.0) continue;

        const subSteps = segLen > 48 ? Math.ceil(segLen / 35) : 1;
        for (let s = 1; s <= subSteps; s++) {
          const t = s / subSteps;
          const nx = p0.x + (p1.x - p0.x) * t;
          const nz = p0.z + (p1.z - p0.z) * t;
          if (Math.hypot(nx, nz) > 1050) continue;
          const nextId = getOrCreateNode(nx, nz, isCorsoOrPiazza);
          linkNodes(prevId, nextId, r.width, hasCurb, isPedestrianZone, isCorsoOrPiazza, weight);
          prevId = nextId;
        }
      }
    }

    // 2. Stitch Piazza Garibaldi pedestrian promenade loop (avoiding monument & flowerbeds)
    const pg = this.osm.piazzaGaribaldiCenter;
    const pgLoopPts: Array<[number, number]> = [
      [pg.x - 22, pg.z - 16],
      [pg.x, pg.z - 18],
      [pg.x + 22, pg.z - 16],
      [pg.x + 22, pg.z + 2],
      [pg.x + 20, pg.z + 17],
      [pg.x, pg.z + 18],
      [pg.x - 21, pg.z + 17],
      [pg.x - 22, pg.z + 2],
    ];
    const pgIds = pgLoopPts.map(([px, pz]) => getOrCreateNode(px, pz, true));
    for (let i = 0; i < pgIds.length; i++) {
      linkNodes(pgIds[i], pgIds[(i + 1) % pgIds.length], 7.0, false, true, true, 3.2);
    }

    // Connect Piazza Garibaldi loop to nearest street nodes
    for (const pId of pgIds) {
      const pn = this.nodes[pId];
      let bestOther = -1;
      let bestD = 32 * 32;
      for (const n of this.nodes) {
        if (pgIds.includes(n.id)) continue;
        const dSq = (n.x - pn.x) ** 2 + (n.z - pn.z) ** 2;
        if (dSq < bestD) {
          bestD = dSq;
          bestOther = n.id;
        }
      }
      if (bestOther !== -1) {
        linkNodes(pId, bestOther, 6.0, false, true, true, 2.5);
      }
    }

    // 3. Stitch Villa Comunale paths (loop around central fountain + cross paths)
    const vc = this.osm.villaComunaleCenter;
    const vcLoopPts: Array<[number, number]> = [
      [vc.x - 20, vc.z],
      [vc.x - 7, vc.z - 6],
      [vc.x, vc.z - 16],
      [vc.x + 7, vc.z - 6],
      [vc.x + 20, vc.z],
      [vc.x + 7, vc.z + 6],
      [vc.x, vc.z + 16],
      [vc.x - 7, vc.z + 6],
    ];
    const vcIds = vcLoopPts.map(([vx, vz]) => getOrCreateNode(vx, vz, true));
    for (let i = 0; i < vcIds.length; i++) {
      linkNodes(vcIds[i], vcIds[(i + 1) % vcIds.length], 4.2, false, true, true, 2.4);
    }
    // Cross walks avoiding center fountain (radius 4.7m)
    linkNodes(vcIds[1], vcIds[3], 4.0, false, true, true, 2.0);
    linkNodes(vcIds[5], vcIds[7], 4.0, false, true, true, 2.0);
    linkNodes(vcIds[1], vcIds[7], 4.0, false, true, true, 2.0);
    linkNodes(vcIds[3], vcIds[5], 4.0, false, true, true, 2.0);

    // Connect Villa Comunale to nearest street nodes
    for (const idx of [0, 2, 4, 6]) {
      const vn = this.nodes[vcIds[idx]];
      let bestOther = -1;
      let bestD = 38 * 38;
      for (const n of this.nodes) {
        if (vcIds.includes(n.id)) continue;
        const dSq = (n.x - vn.x) ** 2 + (n.z - vn.z) ** 2;
        if (dSq < bestD) {
          bestD = dSq;
          bestOther = n.id;
        }
      }
      if (bestOther !== -1) {
        linkNodes(vcIds[idx], bestOther, 4.5, false, true, false, 2.0);
      }
    }

    // 4. Bridge small dead-end gaps (< 5.5m) to nearby nodes so routes stay interconnected
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.edges.length > 1) continue;
      let bestId = -1;
      let bestD = 6.5 * 6.5;
      for (let j = 0; j < this.nodes.length; j++) {
        if (i === j || n.edges.some((e) => e.to === j)) continue;
        const o = this.nodes[j];
        const dSq = (o.x - n.x) ** 2 + (o.z - n.z) ** 2;
        if (dSq > 1.8 && dSq < bestD) {
          bestD = dSq;
          bestId = j;
        }
      }
      if (bestId !== -1) {
        linkNodes(i, bestId, 5.0, false, false, false, 1.0);
      }
    }
  }

  private buildInstancedMeshes() {
    // Low-poly composite humanoid parts with anatomical bottom/joint pivots
    const torsoGeo = (() => {
      const chest = new THREE.CylinderGeometry(0.165, 0.132, 0.46, 8);
      chest.scale(1.12, 1, 0.68);
      chest.translate(0, 0.23, 0);
      const collar = new THREE.CylinderGeometry(0.08, 0.12, 0.06, 8);
      collar.translate(0, 0.47, 0);
      return mergeSimpleGeometries([chest, collar]);
    })();

    const pelvisGeo = (() => {
      const waist = new THREE.CylinderGeometry(0.135, 0.14, 0.16, 8);
      waist.scale(1.06, 1, 0.72);
      waist.translate(0, 0.04, 0);
      return waist;
    })();

    const skirtGeo = (() => {
      const sk = new THREE.CylinderGeometry(0.135, 0.22, 0.36, 9);
      sk.scale(1.06, 1, 0.85);
      sk.translate(0, -0.06, 0);
      return sk;
    })();

    const headGeo = (() => {
      const neck = new THREE.CylinderGeometry(0.045, 0.052, 0.09, 7);
      neck.translate(0, 0.04, 0);
      const skull = new THREE.SphereGeometry(0.105, 9, 8);
      skull.scale(0.92, 1.12, 0.98);
      skull.translate(0, 0.175, 0);
      const nose = new THREE.BoxGeometry(0.026, 0.04, 0.036);
      nose.translate(0, 0.165, 0.095);
      return mergeSimpleGeometries([neck, skull, nose]);
    })();

    const hairShortGeo = (() => {
      const cap = new THREE.SphereGeometry(0.111, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
      cap.scale(0.94, 1.08, 1.02);
      cap.translate(0, 0.185, -0.012);
      const back = new THREE.BoxGeometry(0.175, 0.11, 0.08);
      back.translate(0, 0.16, -0.072);
      return mergeSimpleGeometries([cap, back]);
    })();

    const hairLongGeo = (() => {
      const cap = new THREE.SphereGeometry(0.113, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.6);
      cap.scale(0.96, 1.1, 1.04);
      cap.translate(0, 0.185, -0.014);
      const drape = new THREE.CylinderGeometry(0.095, 0.125, 0.23, 8);
      drape.scale(0.95, 1, 0.65);
      drape.translate(0, 0.09, -0.068);
      return mergeSimpleGeometries([cap, drape]);
    })();

    const hatGeo = (() => {
      // Classic Sicilian coppola / cap
      const crown = new THREE.CylinderGeometry(0.108, 0.116, 0.07, 9);
      crown.scale(0.95, 1, 1.12);
      crown.translate(0, 0.255, -0.005);
      const brim = new THREE.CylinderGeometry(0.12, 0.12, 0.018, 9, 1, false, -Math.PI * 0.45, Math.PI * 0.9);
      brim.scale(0.95, 1, 1.15);
      brim.translate(0, 0.228, 0.055);
      return mergeSimpleGeometries([crown, brim]);
    })();

    // Upper arm pivoted at shoulder (0, 0, 0) extending down -0.26
    const upperArmGeo = (() => {
      const sh = new THREE.SphereGeometry(0.055, 7, 6);
      const sleeve = new THREE.CylinderGeometry(0.052, 0.044, 0.26, 7);
      sleeve.translate(0, -0.13, 0);
      return mergeSimpleGeometries([sh, sleeve]);
    })();

    // Forearm + hand pivoted at elbow (0, 0, 0) extending down -0.27
    const forearmGeo = (() => {
      const arm = new THREE.CylinderGeometry(0.04, 0.032, 0.22, 7);
      arm.translate(0, -0.11, 0);
      const hand = new THREE.BoxGeometry(0.046, 0.065, 0.06);
      hand.translate(0, -0.245, 0.006);
      return mergeSimpleGeometries([arm, hand]);
    })();

    // Thigh pivoted at hip (0, 0, 0) extending down -0.42
    const thighGeo = (() => {
      const th = new THREE.CylinderGeometry(0.072, 0.056, 0.42, 7);
      th.translate(0, -0.21, 0);
      return th;
    })();

    // Calf pivoted at knee (0, 0, 0) extending down -0.39
    const calfGeo = (() => {
      const cf = new THREE.CylinderGeometry(0.054, 0.04, 0.39, 7);
      cf.translate(0, -0.195, 0);
      return cf;
    })();

    // Shoe in knee space at bottom (-0.422)
    const shoeGeo = (() => {
      const sole = new THREE.BoxGeometry(0.092, 0.072, 0.21);
      sole.translate(0, -0.424, 0.042);
      return sole;
    })();

    // Optional handbag / satchel carried at hip
    const bagGeo = (() => {
      const body = new THREE.BoxGeometry(0.09, 0.22, 0.24);
      body.translate(0, -0.06, 0);
      return body;
    })();

    // Distant LOD single-mesh silhouette (1 draw call for mid-range NPCs)
    const lodFarGeo = (() => {
      const legs = new THREE.CylinderGeometry(0.11, 0.09, 0.86, 6);
      legs.scale(1.1, 1, 0.72);
      legs.translate(0, 0.43, 0);
      const body = new THREE.CylinderGeometry(0.17, 0.13, 0.56, 6);
      body.scale(1.12, 1, 0.68);
      body.translate(0, 1.14, 0);
      const head = new THREE.SphereGeometry(0.105, 6, 5);
      head.translate(0, 1.56, 0);
      return mergeSimpleGeometries([legs, body, head]);
    })();

    const makeMat = (roughness: number, metalness = 0.02) =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness,
        metalness,
      });

    const createInst = (geo: THREE.BufferGeometry, mat: THREE.Material, castShadow: boolean) => {
      const inst = new THREE.InstancedMesh(geo, mat, this.maxNpcs);
      inst.frustumCulled = false;
      inst.castShadow = castShadow && !this.isSoftwareGl;
      inst.receiveShadow = !this.isSoftwareGl;
      inst.count = 0;
      // Initialize instanceColor buffer upfront
      for (let i = 0; i < this.maxNpcs; i++) {
        inst.setColorAt(i, _matColorTmp);
      }
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.allInstancedMeshes.push(inst);
      this.scene.add(inst);
      return inst;
    };

    const _matColorTmp = new THREE.Color('#ffffff');

    this.torsoInst = createInst(torsoGeo, makeMat(0.82), true);
    this.pelvisInst = createInst(pelvisGeo, makeMat(0.86), true);
    this.skirtInst = createInst(skirtGeo, makeMat(0.84), true);
    this.headInst = createInst(headGeo, makeMat(0.72), true);
    this.hairShortInst = createInst(hairShortGeo, makeMat(0.88), true);
    this.hairLongInst = createInst(hairLongGeo, makeMat(0.86), true);
    this.hatInst = createInst(hatGeo, makeMat(0.82), true);
    this.upperArmLInst = createInst(upperArmGeo, makeMat(0.82), true);
    this.upperArmRInst = createInst(upperArmGeo, makeMat(0.82), true);
    this.forearmLInst = createInst(forearmGeo, makeMat(0.72), false);
    this.forearmRInst = createInst(forearmGeo, makeMat(0.72), false);
    this.thighLInst = createInst(thighGeo, makeMat(0.86), true);
    this.thighRInst = createInst(thighGeo, makeMat(0.86), true);
    this.calfLInst = createInst(calfGeo, makeMat(0.86), true);
    this.calfRInst = createInst(calfGeo, makeMat(0.86), true);
    this.shoeLInst = createInst(shoeGeo, makeMat(0.55, 0.08), false);
    this.shoeRInst = createInst(shoeGeo, makeMat(0.55, 0.08), false);
    this.bagInst = createInst(bagGeo, makeMat(0.5, 0.1), false);
    this.lodFarInst = createInst(lodFarGeo, makeMat(0.85), false);

    // Contact shadow plane under each near NPC
    const shadowTex = createContactShadowTexture();
    this.createdTextures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(0.72, 0.72);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    this.shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, this.maxNpcs);
    this.shadowInst.frustumCulled = false;
    this.shadowInst.count = 0;
    this.allInstancedMeshes.push(this.shadowInst);
    this.scene.add(this.shadowInst);
  }

  private spawnAgents() {
    if (this.nodes.length < 2) return;
    const rng = seededRandom(202604);

    // Build weighted pool of starting nodes: higher density in town center, Corso, Villa, Chiesa Madre, Crocifisso
    const weightedNodes: number[] = [];
    for (const n of this.nodes) {
      if (n.edges.length === 0) continue;
      const dist = Math.hypot(n.x, n.z);
      const copies = n.isPlaza ? 6 : dist < 240 ? 4 : dist < 520 ? 2 : 1;
      for (let c = 0; c < copies; c++) weightedNodes.push(n.id);
    }
    if (weightedNodes.length === 0) return;

    const spawnedPositions: Array<{ x: number; z: number }> = [];

    for (let i = 0; i < this.maxNpcs; i++) {
      // Pick well-distributed starting node avoiding clumping
      let fromNode = weightedNodes[Math.floor(rng() * weightedNodes.length)];
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidate = weightedNodes[Math.floor(rng() * weightedNodes.length)];
        const cn = this.nodes[candidate];
        const tooClose = spawnedPositions.some(
          (sp) => (sp.x - cn.x) ** 2 + (sp.z - cn.z) ** 2 < 24
        );
        if (!tooClose) {
          fromNode = candidate;
          break;
        }
      }

      const fn = this.nodes[fromNode];
      const edgeIdx = Math.floor(rng() * fn.edges.length);
      const edge = fn.edges[edgeIdx];
      const tn = this.nodes[edge.to];
      const progress = rng();
      const lateralSide: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const lateralFrac = 0.72 + rng() * 0.45;

      const pt = this.computeWalkPoint(fn, tn, edge, progress, lateralSide, lateralFrac);
      spawnedPositions.push({ x: pt.x, z: pt.z });

      const isElderly = rng() < 0.2;
      const isFeminine = rng() < 0.48;
      const buildRoll = rng();
      const widthScale = buildRoll < 0.25 ? 0.88 : buildRoll < 0.75 ? 1.0 : 1.15;
      const depthScale = buildRoll < 0.25 ? 0.88 : buildRoll < 0.75 ? 1.0 : 1.14;
      const heightScale = isFeminine
        ? 0.92 + rng() * 0.12
        : 0.96 + rng() * 0.14;

      const baseSpeed = isElderly ? 0.92 + rng() * 0.25 : 1.18 + rng() * 0.52;
      const headgearRoll = rng();
      const headgearKind: 0 | 1 | 2 =
        isElderly && !isFeminine && headgearRoll < 0.55
          ? 2
          : headgearRoll < 0.16
          ? 2
          : isFeminine && rng() < 0.65
          ? 1
          : 0;

      const hairColorHex = isElderly
        ? HAIR_PALETTE[3 + Math.floor(rng() * 2)]
        : HAIR_PALETTE[Math.floor(rng() * 4)];

      const profile: NpcProfile = {
        heightScale,
        widthScale,
        depthScale,
        baseSpeed,
        strideFreq: 4.55 / heightScale,
        skinColor: new THREE.Color(SKIN_PALETTE[Math.floor(rng() * SKIN_PALETTE.length)]),
        topColor: new THREE.Color(TOP_PALETTE[Math.floor(rng() * TOP_PALETTE.length)]),
        bottomColor: new THREE.Color(BOTTOM_PALETTE[Math.floor(rng() * BOTTOM_PALETTE.length)]),
        shoeColor: new THREE.Color(SHOE_PALETTE[Math.floor(rng() * SHOE_PALETTE.length)]),
        hairColor: new THREE.Color(
          headgearKind === 2
            ? HAT_PALETTE[Math.floor(rng() * HAT_PALETTE.length)]
            : hairColorHex
        ),
        headgearKind,
        useSkirt: isFeminine && rng() < 0.38,
        hasBag: rng() < 0.28,
        bagColor: new THREE.Color(BAG_PALETTE[Math.floor(rng() * BAG_PALETTE.length)]),
        hunch: isElderly ? 0.14 : 0.03 + rng() * 0.04,
        seed: rng() * 100,
      };

      const startPaused = rng() < 0.16;
      const yaw = Math.atan2(tn.x - fn.x, tn.z - fn.z);
      const groundY = this.getWalkGroundY(pt.x, pt.z, edge, progress);

      this.agents.push({
        id: i,
        profile,
        fromNode,
        toNode: edge.to,
        prevNode: fromNode,
        edgeIndex: edgeIdx,
        progress,
        edgeLength: edge.length,
        lateralSide,
        lateralFrac,
        x: pt.x,
        y: groundY,
        z: pt.z,
        yaw,
        targetX: pt.x,
        targetZ: pt.z,
        state: startPaused ? 'pausing' : 'walking',
        stateTimer: startPaused ? 1.5 + rng() * 5.0 : 6 + rng() * 18,
        walkBlend: startPaused ? 0 : 1,
        gaitPhase: rng() * Math.PI * 2,
        currentSpeed: baseSpeed,
        avoidOffsetX: 0,
        avoidOffsetZ: 0,
        farAccumDt: 0,
      });
    }
  }

  private computeWalkPoint(
    fn: NavNode,
    tn: NavNode,
    edge: NavEdge,
    progress: number,
    side: -1 | 1,
    lateralFrac: number
  ): { x: number; z: number } {
    const dx = tn.x - fn.x;
    const dz = tn.z - fn.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    // Taper sidewalk offset near intersections so corners round cleanly onto crosswalks
    const endDist = Math.min(progress * len, (1 - progress) * len);
    const cornerTaper = Math.min(1, endDist / 3.2);

    let offset = 0;
    if (edge.hasCurb) {
      offset = side * (edge.width * 0.5 + 0.62) * (0.45 + 0.55 * cornerTaper);
    } else if (edge.isPedestrianZone) {
      offset = side * Math.min(2.0, edge.width * 0.28) * (lateralFrac - 0.5) * cornerTaper;
    } else {
      offset = side * Math.min(3.2, edge.width * 0.36) * lateralFrac * (0.4 + 0.6 * cornerTaper);
    }

    return {
      x: fn.x + dx * progress + nx * offset,
      z: fn.z + dz * progress + nz * offset,
    };
  }

  private getWalkGroundY(x: number, z: number, edge: NavEdge, progress: number): number {
    const base = this.terrain.getHeight(x, z);
    if (edge.hasCurb) {
      const endDist = Math.min(progress * edge.length, (1 - progress) * edge.length);
      const curbBlend = Math.min(1, endDist / 2.8);
      return base + 0.31 + curbBlend * 0.13;
    }
    if (edge.isCorsoOrPiazza || edge.isPedestrianZone) {
      return base + 0.33;
    }
    return base + 0.27;
  }

  private advanceAgentOnGraph(agent: NpcAgent, dt: number, checkObstacles: boolean) {
    if (agent.state === 'pausing') {
      agent.stateTimer -= dt;
      agent.walkBlend = THREE.MathUtils.damp(agent.walkBlend, 0, 7.5, dt);
      if (agent.stateTimer <= 0) {
        agent.state = 'walking';
        agent.stateTimer = 7 + ((agent.id * 17 + Math.floor(agent.gaitPhase * 10)) % 19);
        // Subtle chance to vary speed slightly when resuming
        agent.currentSpeed = agent.profile.baseSpeed * (0.94 + ((agent.id * 13) % 13) * 0.01);
      }
      return;
    }

    agent.stateTimer -= dt;
    if (agent.stateTimer <= 0) {
      // Pause briefly (more likely near plazas / Corso / intersections)
      const node = this.nodes[agent.toNode];
      const pauseChance = node?.isPlaza ? 0.65 : 0.4;
      const roll = Math.abs(Math.sin(agent.gaitPhase * 3.17 + agent.id));
      if (roll < pauseChance) {
        agent.state = 'pausing';
        agent.stateTimer = 2.2 + roll * 7.5;
        return;
      }
      agent.stateTimer = 8 + roll * 14;
    }

    agent.walkBlend = THREE.MathUtils.damp(agent.walkBlend, 1, 8.0, dt);

    const fn = this.nodes[agent.fromNode];
    const tn = this.nodes[agent.toNode];
    const edge = fn.edges[agent.edgeIndex];
    if (!edge) return;

    const stepDist = agent.currentSpeed * agent.walkBlend * dt;
    agent.progress += stepDist / Math.max(1.0, agent.edgeLength);
    agent.gaitPhase += stepDist * agent.profile.strideFreq;

    // Reached intersection -> pick next outgoing road (avoid U-turns when other options exist)
    if (agent.progress >= 1.0) {
      const overshoot = (agent.progress - 1.0) * agent.edgeLength;
      const currentNode = this.nodes[agent.toNode];
      const edges = currentNode.edges;
      if (edges.length > 0) {
        let chosenIdx = -1;
        let lastValidIdx = 0;
        if (edges.length > 1) {
          // Weighted random selection excluding immediate backtrack
          let totalW = 0;
          const prevDx = currentNode.x - fn.x;
          const prevDz = currentNode.z - fn.z;
          const prevLen = Math.hypot(prevDx, prevDz) || 1;

          for (let e = 0; e < edges.length; e++) {
            if (edges[e].to === agent.fromNode) continue;
            lastValidIdx = e;
            const nextN = this.nodes[edges[e].to];
            const ndx = nextN.x - currentNode.x;
            const ndz = nextN.z - currentNode.z;
            const nLen = Math.hypot(ndx, ndz) || 1;
            const dot = (prevDx * ndx + prevDz * ndz) / (prevLen * nLen);
            // Slight natural bias toward continuing straight or gentle turns at intersections
            const dirBonus = dot > 0.35 ? 1.45 : dot > -0.35 ? 1.0 : 0.55;
            totalW += edges[e].weight * dirBonus;
          }

          let pick = ((Math.sin(agent.gaitPhase * 12.7 + agent.id * 5.3) + 1) * 0.5) * totalW;
          for (let e = 0; e < edges.length; e++) {
            if (edges[e].to === agent.fromNode) continue;
            const nextN = this.nodes[edges[e].to];
            const ndx = nextN.x - currentNode.x;
            const ndz = nextN.z - currentNode.z;
            const nLen = Math.hypot(ndx, ndz) || 1;
            const dot = (prevDx * ndx + prevDz * ndz) / (prevLen * nLen);
            const dirBonus = dot > 0.35 ? 1.45 : dot > -0.35 ? 1.0 : 0.55;
            pick -= edges[e].weight * dirBonus;
            if (pick <= 0) {
              chosenIdx = e;
              break;
            }
          }
          if (chosenIdx === -1) chosenIdx = lastValidIdx;
        } else {
          chosenIdx = 0;
        }

        const nextEdge = edges[chosenIdx];
        agent.prevNode = agent.fromNode;
        agent.fromNode = currentNode.id;
        agent.toNode = nextEdge.to;
        agent.edgeIndex = chosenIdx;
        agent.edgeLength = nextEdge.length;
        agent.progress = Math.min(0.45, overshoot / Math.max(1.0, nextEdge.length));
      } else {
        // Dead-end turnaround
        const tmp = agent.fromNode;
        agent.fromNode = agent.toNode;
        agent.toNode = tmp;
        agent.progress = 0;
      }
    }

    const nFrom = this.nodes[agent.fromNode];
    const nTo = this.nodes[agent.toNode];
    const curEdge = nFrom.edges[agent.edgeIndex];
    if (!curEdge) return;

    const pt = this.computeWalkPoint(
      nFrom,
      nTo,
      curEdge,
      agent.progress,
      agent.lateralSide,
      agent.lateralFrac
    );
    agent.targetX = pt.x;
    agent.targetZ = pt.z;

    if (checkObstacles) {
      // Combine road path following with dynamic NPC-to-NPC & building avoidance
      const desiredX = agent.targetX + agent.avoidOffsetX;
      const desiredZ = agent.targetZ + agent.avoidOffsetZ;
      const pushed = this.resolveBuildingPush(desiredX, desiredZ, 0.72);

      const moveDx = pushed.x - agent.x;
      const moveDz = pushed.z - agent.z;
      const moveDist = Math.hypot(moveDx, moveDz);
      if (moveDist > 0.002) {
        const desiredYaw = Math.atan2(moveDx, moveDz);
        agent.yaw = dampAngle(agent.yaw, desiredYaw, 9.0, dt);
      }

      // Smoothly converge position to avoid abrupt pops around obstacles
      agent.x = THREE.MathUtils.damp(agent.x, pushed.x, 10, dt);
      agent.z = THREE.MathUtils.damp(agent.z, pushed.z, 10, dt);

      // Decay temporary pedestrian-avoidance offset
      agent.avoidOffsetX = THREE.MathUtils.damp(agent.avoidOffsetX, 0, 4.5, dt);
      agent.avoidOffsetZ = THREE.MathUtils.damp(agent.avoidOffsetZ, 0, 4.5, dt);
    } else {
      const moveDx = agent.targetX - agent.x;
      const moveDz = agent.targetZ - agent.z;
      if (moveDx * moveDx + moveDz * moveDz > 0.001) {
        agent.yaw = Math.atan2(moveDx, moveDz);
      }
      agent.x = agent.targetX;
      agent.z = agent.targetZ;
    }

    const targetY = this.getWalkGroundY(agent.x, agent.z, curEdge, agent.progress);
    agent.y = checkObstacles ? THREE.MathUtils.damp(agent.y, targetY, 14, dt) : targetY;
  }

  private applyPeerSeparation(nearAgents: NpcAgent[], dt: number) {
    if (nearAgents.length < 2) return;

    // Clear buckets
    for (const bucket of this.npcGrid.values()) bucket.length = 0;

    const sepCell = 3;
    for (const a of nearAgents) {
      const gx = Math.floor(a.x / sepCell);
      const gz = Math.floor(a.z / sepCell);
      const key = ((gx + 512) << 11) | (gz + 512);
      let b = this.npcGrid.get(key);
      if (!b) {
        b = [];
        this.npcGrid.set(key, b);
      }
      b.push(a);
    }

    const minDist = 0.92;
    const minDistSq = minDist * minDist;

    for (const a of nearAgents) {
      if (a.state === 'pausing') continue;
      const gx = Math.floor(a.x / sepCell);
      const gz = Math.floor(a.z / sepCell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const key = ((gx + ox + 512) << 11) | (gz + oz + 512);
          const bucket = this.npcGrid.get(key);
          if (!bucket) continue;
          for (const b of bucket) {
            if (b.id === a.id) continue;
            const dx = a.x - b.x;
            const dz = a.z - b.z;
            const dSq = dx * dx + dz * dz;
            if (dSq > 0.0001 && dSq < minDistSq) {
              const d = Math.sqrt(dSq);
              const strength = ((minDist - d) / minDist) * 2.2 * dt;
              a.avoidOffsetX = THREE.MathUtils.clamp(a.avoidOffsetX + (dx / d) * strength, -1.6, 1.6);
              a.avoidOffsetZ = THREE.MathUtils.clamp(a.avoidOffsetZ + (dz / d) * strength, -1.6, 1.6);
            }
          }
        }
      }
    }
  }

  public update(delta: number, elapsed: number, cameraPos: THREE.Vector3) {
    if (this.agents.length === 0) return;
    const dt = Math.min(delta, 0.1);

    // Determine LOD thresholds based on camera height (when flying high, expand LOD range slightly)
    const camGround = this.terrain.getHeight(cameraPos.x, cameraPos.z);
    const camAlt = Math.max(0, cameraPos.y - camGround);
    const nearDist = camAlt > 90 ? 115 : 140;
    const farDist = camAlt > 140 ? 440 : 340;
    const nearDistSq = nearDist * nearDist;
    const farDistSq = farDist * farDist;

    const nearAgents: NpcAgent[] = [];
    const midAgents: NpcAgent[] = [];

    // Split far-background simulation across 6 staggered batches so distant NPCs keep living seamlessly
    const farSlice = this.farBatchOffset;
    this.farBatchOffset = (this.farBatchOffset + 1) % 6;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const dx = a.x - cameraPos.x;
      const dz = a.z - cameraPos.z;
      const dSq = dx * dx + dz * dz;

      if (dSq <= nearDistSq) {
        a.farAccumDt = 0;
        nearAgents.push(a);
      } else if (dSq <= farDistSq) {
        a.farAccumDt = 0;
        midAgents.push(a);
      } else {
        a.farAccumDt += dt;
        if (i % 6 === farSlice) {
          this.advanceAgentOnGraph(a, Math.min(a.farAccumDt, 0.5), false);
          a.farAccumDt = 0;
        }
      }
    }

    // Update & separate near NPCs at full rate
    this.applyPeerSeparation(nearAgents, dt);
    for (let i = 0; i < nearAgents.length; i++) {
      this.advanceAgentOnGraph(nearAgents[i], dt, true);
    }

    // Update mid-range LOD NPCs every frame (lightweight, no peer separation)
    for (let i = 0; i < midAgents.length; i++) {
      this.advanceAgentOnGraph(midAgents[i], dt, false);
    }

    // Write articulated instance transforms ONLY for visible near NPCs
    let pelvisCount = 0;
    let skirtCount = 0;
    let shortHairCount = 0;
    let longHairCount = 0;
    let hatCount = 0;
    let bagCount = 0;

    for (let i = 0; i < nearAgents.length; i++) {
      const a = nearAgents[i];
      const p = a.profile;
      const wb = a.walkBlend;
      const ph = a.gaitPhase;

      // Natural inverted-pendulum gait kinematics (pelvis rises at mid-stance, dips at stride peak)
      const absSin = Math.abs(Math.sin(ph));
      const bobY = 0.015 - absSin * 0.058 * wb;
      const hipRoll = Math.sin(ph) * 0.035 * wb;
      const torsoTwist = -Math.sin(ph) * 0.08 * wb;
      const torsoLean = p.hunch + 0.05 * wb;

      // Legs (hip & knee articulation)
      const thighSwingL = Math.sin(ph) * 0.52 * wb;
      const thighSwingR = -Math.sin(ph) * 0.52 * wb;
      // Right-hand rule: +X rotation swings -Y limb backward (-Z)
      const kneeBendL = (Math.max(0, -Math.cos(ph)) * 0.68 + Math.max(0, Math.sin(ph)) * 0.14) * wb;
      const kneeBendR = (Math.max(0, Math.cos(ph)) * 0.68 + Math.max(0, -Math.sin(ph)) * 0.14) * wb;

      // Arms (counter-swing with elbow bend)
      const armSwingL = -Math.sin(ph) * 0.44 * wb;
      const armSwingR = Math.sin(ph) * 0.44 * wb;
      // Right-hand rule: -X rotation swings -Y forearm forward (+Z)
      const elbowBendL = -(0.14 + Math.max(0, Math.sin(ph)) * 0.28 * wb);
      const elbowBendR = -(0.14 + Math.max(0, -Math.sin(ph)) * 0.28 * wb);

      // Subtle idle breathing & occasional head glance
      const idleBreath = Math.sin(elapsed * 1.75 + p.seed) * 0.012 * (1 - wb);
      const headTurn = Math.sin(elapsed * 0.55 + p.seed * 1.7) * (0.14 - 0.09 * wb);
      const headNod = Math.sin(ph * 2) * 0.025 * wb;

      // Root world transform (grounded bottom-center pivot + body proportions)
      _euler.set(0, a.yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(a.x, a.y + bobY, a.z);
      _vecScale.set(p.widthScale, p.heightScale, p.depthScale);
      _matRoot.compose(_vecPos, _quat, _vecScale);

      // Contact shadow directly on ground
      _vecPos.set(a.x, a.y + 0.02, a.z);
      _quat.identity();
      _vecScale.set(p.widthScale, 1, p.depthScale);
      _mat4.compose(_vecPos, _quat, _vecScale);
      this.shadowInst.setMatrixAt(i, _mat4);

      // Pelvis / Skirt at hip height (y = 0.86)
      _euler.set(0, 0, hipRoll, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, 0.86, 0);
      _vecScale.set(1, 1, 1);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _mat4.multiplyMatrices(_matRoot, _matLocal);
      if (p.useSkirt) {
        this.skirtInst.setMatrixAt(skirtCount, _mat4);
        this.skirtInst.setColorAt(skirtCount, p.bottomColor);
        skirtCount++;
      } else {
        this.pelvisInst.setMatrixAt(pelvisCount, _mat4);
        this.pelvisInst.setColorAt(pelvisCount, p.bottomColor);
        pelvisCount++;
      }

      // Torso (waist y = 0.94)
      _euler.set(torsoLean, torsoTwist, -hipRoll * 0.6, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, 0.94 + idleBreath, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matTorso.multiplyMatrices(_matRoot, _matLocal);
      this.torsoInst.setMatrixAt(i, _matTorso);
      this.torsoInst.setColorAt(i, p.topColor);

      // Head & Hair/Hat (neck base at y = 0.48 in torso space)
      _euler.set(headNod - torsoLean * 0.4, headTurn, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, 0.48, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matHead.multiplyMatrices(_matTorso, _matLocal);
      this.headInst.setMatrixAt(i, _matHead);
      this.headInst.setColorAt(i, p.skinColor);

      if (p.headgearKind === 0) {
        this.hairShortInst.setMatrixAt(shortHairCount, _matHead);
        this.hairShortInst.setColorAt(shortHairCount, p.hairColor);
        shortHairCount++;
      } else if (p.headgearKind === 1) {
        this.hairLongInst.setMatrixAt(longHairCount, _matHead);
        this.hairLongInst.setColorAt(longHairCount, p.hairColor);
        longHairCount++;
      } else {
        this.hatInst.setMatrixAt(hatCount, _matHead);
        this.hatInst.setColorAt(hatCount, p.hairColor);
        hatCount++;
      }

      // Left Leg (Hip +0.095 X, 0.86 Y)
      _euler.set(thighSwingL, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0.095, 0.86, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matHip.multiplyMatrices(_matRoot, _matLocal);
      this.thighLInst.setMatrixAt(i, _matHip);
      this.thighLInst.setColorAt(i, p.bottomColor);

      _euler.set(kneeBendL, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, -0.415, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matKnee.multiplyMatrices(_matHip, _matLocal);
      this.calfLInst.setMatrixAt(i, _matKnee);
      this.calfLInst.setColorAt(i, p.useSkirt ? p.skinColor : p.bottomColor);
      this.shoeLInst.setMatrixAt(i, _matKnee);
      this.shoeLInst.setColorAt(i, p.shoeColor);

      // Right Leg (Hip -0.095 X, 0.86 Y)
      _euler.set(thighSwingR, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(-0.095, 0.86, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matHip.multiplyMatrices(_matRoot, _matLocal);
      this.thighRInst.setMatrixAt(i, _matHip);
      this.thighRInst.setColorAt(i, p.bottomColor);

      _euler.set(kneeBendR, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, -0.415, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matKnee.multiplyMatrices(_matHip, _matLocal);
      this.calfRInst.setMatrixAt(i, _matKnee);
      this.calfRInst.setColorAt(i, p.useSkirt ? p.skinColor : p.bottomColor);
      this.shoeRInst.setMatrixAt(i, _matKnee);
      this.shoeRInst.setColorAt(i, p.shoeColor);

      // Left Arm (Shoulder +0.21 X, 0.43 Y in torso space)
      _euler.set(armSwingL, 0, 0.07, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0.21, 0.43, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matShoulder.multiplyMatrices(_matTorso, _matLocal);
      this.upperArmLInst.setMatrixAt(i, _matShoulder);
      this.upperArmLInst.setColorAt(i, p.topColor);

      _euler.set(elbowBendL, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, -0.25, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matElbow.multiplyMatrices(_matShoulder, _matLocal);
      this.forearmLInst.setMatrixAt(i, _matElbow);
      this.forearmLInst.setColorAt(i, p.skinColor);

      // Right Arm (Shoulder -0.21 X, 0.43 Y in torso space)
      _euler.set(armSwingR, 0, -0.07, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(-0.21, 0.43, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matShoulder.multiplyMatrices(_matTorso, _matLocal);
      this.upperArmRInst.setMatrixAt(i, _matShoulder);
      this.upperArmRInst.setColorAt(i, p.topColor);

      _euler.set(elbowBendR, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, -0.25, 0);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matElbow.multiplyMatrices(_matShoulder, _matLocal);
      this.forearmRInst.setMatrixAt(i, _matElbow);
      this.forearmRInst.setColorAt(i, p.skinColor);

      if (p.hasBag) {
        _euler.set(0, 0, 0);
        _quat.setFromEuler(_euler);
        _vecPos.set(0, -0.26, 0.02);
        _matLocal.compose(_vecPos, _quat, _vecScale);
        _mat4.multiplyMatrices(_matElbow, _matLocal);
        this.bagInst.setMatrixAt(bagCount, _mat4);
        this.bagInst.setColorAt(bagCount, p.bagColor);
        bagCount++;
      }
    }

    const nearCount = nearAgents.length;
    this.torsoInst.count = nearCount;
    this.headInst.count = nearCount;
    this.upperArmLInst.count = nearCount;
    this.upperArmRInst.count = nearCount;
    this.forearmLInst.count = nearCount;
    this.forearmRInst.count = nearCount;
    this.thighLInst.count = nearCount;
    this.thighRInst.count = nearCount;
    this.calfLInst.count = nearCount;
    this.calfRInst.count = nearCount;
    this.shoeLInst.count = nearCount;
    this.shoeRInst.count = nearCount;
    this.shadowInst.count = nearCount;
    this.pelvisInst.count = pelvisCount;
    this.skirtInst.count = skirtCount;
    this.hairShortInst.count = shortHairCount;
    this.hairLongInst.count = longHairCount;
    this.hatInst.count = hatCount;
    this.bagInst.count = bagCount;

    // Mid-range LOD silhouettes
    for (let i = 0; i < midAgents.length; i++) {
      const a = midAgents[i];
      const p = a.profile;
      const bob = Math.abs(Math.sin(a.gaitPhase)) * 0.04 * a.walkBlend;
      _euler.set(0, a.yaw, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(a.x, a.y + bob, a.z);
      _vecScale.set(p.widthScale, p.heightScale, p.depthScale);
      _mat4.compose(_vecPos, _quat, _vecScale);
      this.lodFarInst.setMatrixAt(i, _mat4);
      this.lodFarInst.setColorAt(i, p.topColor);
    }
    this.lodFarInst.count = midAgents.length;

    // Flag GPU buffers only when counts > 0
    for (const inst of this.allInstancedMeshes) {
      if (inst.count > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose() {
    for (const inst of this.allInstancedMeshes) {
      this.scene.remove(inst);
      inst.geometry.dispose();
      if (Array.isArray(inst.material)) inst.material.forEach((m) => m.dispose());
      else inst.material.dispose();
    }
    for (const tex of this.createdTextures) {
      tex.dispose();
    }
    this.allInstancedMeshes = [];
    this.createdTextures = [];
    this.agents = [];
    this.nodes = [];
  }
}
