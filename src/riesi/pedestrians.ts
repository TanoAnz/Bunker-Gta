import * as THREE from 'three';
import { LocalPoint, TerrainModel } from './geo';
import { RiesiOsmData } from './osm';
import {
  NpcAgeGroup,
  NpcAppearance,
  NpcGender,
  NpcInstancedRig,
  NpcOutfitStyle,
  NpcPose,
  NpcRigCounts,
} from './npcRig';
import {
  AmbientSpeechEvent,
  ConversationTopic,
  LanguageMode,
  NearbyNpcInfo,
  NpcAiProfile,
  NpcEmotion,
  NpcPortraitAppearance,
  NpcSnapshotSummary,
  TownAiOverview,
  WorldPlaces,
} from './npcTypes';
import {
  chooseTownRoutineDecision,
  createInitialNpcProfile,
  getActivityLabel,
  hydrateProfileFromPersistence,
  isAvoidingNpc,
  PlayerMemoryPatch,
  recordMemory,
  recordPlayerMemoryUpdate,
  seedInitialSocialGraph,
  triggerNpcEmotion,
  updateNpcEmotion,
  updateNpcNeeds,
  updateNpcRelationship,
  updatePlayerRelationship,
} from './npcBrain';
import {
  generateAmbientLine,
  generatePlayerProximityGreeting,
  generateTrafficOrBumpLine,
  pickContextualTopic,
} from './npcDialogue';
import {
  clearWorldAiState,
  getTimeOfDayPhase,
  loadWorldAiState,
  saveWorldAiState,
} from './npcPersistence';
import {
  computePiazzaAxisFromPolygon,
  ElderSeatAnchor,
  PIAZZA_BENCH_LOCAL_COORDS,
  piazzaLocalToWorld,
  PolygonCollider2D,
} from './piazzaGaribaldiBuilder';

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

interface CarRoadSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

type TownBehaviorState = 'walking' | 'pausing' | 'chatting' | 'sitting' | 'at_home' | 'talking_to_player';
type ElderBehaviorState =
  | 'in_group'
  | 'waving_peer'
  | 'walking_to_pair'
  | 'pair_chatting'
  | 'walking_back'
  | 'short_stroll'
  | 'talking_to_player';

interface NpcAgent {
  id: number;
  role: 'town' | 'piazza_elder';
  appearance: NpcAppearance;
  pose: NpcPose;
  seed: number;
  ai: NpcAiProfile;

  // Town road-graph navigation
  fromNode: number;
  toNode: number;
  edgeIndex: number;
  progress: number;
  edgeLength: number;
  lateralSide: -1 | 1;
  lateralFrac: number;
  baseSpeed: number;
  strideFreq: number;
  currentSpeed: number;
  waypoints: number[];
  directGoalX: number | null;
  directGoalZ: number | null;
  directGoalYaw: number | null;
  claimedBenchIdx: number;

  // Town autonomous behavior
  townState: TownBehaviorState;
  stateTimer: number;
  aiDecisionTimer: number;
  chatPartnerId: number;
  chatCooldown: number;
  targetX: number;
  targetZ: number;
  avoidOffsetX: number;
  avoidOffsetZ: number;
  greetWaveTimer: number;
  lastPlayerGreetAt: number;

  // Piazza Chiesa Madre elder group assignment & behavior
  elderGroupId: -1 | 0 | 1 | 2;
  elderSlotIdx: number;
  isSeatedChair?: boolean;
  hasNewspaper?: boolean;
  homeX: number;
  homeY?: number;
  homeZ: number;
  homeYaw: number;
  elderState: ElderBehaviorState;
  elderTimer: number;
  partnerId: number;
  meetX: number;
  meetZ: number;
  microOffsetX: number;
  microOffsetZ: number;
  microShiftTimer: number;
  nodTimer: number;
  nodStrength: number;
  gestureSeed: number;

  // Facial animation & blink
  blinkTimer: number;
  blinkProgress: number;

  // Throttled background AI accumulator
  accumDt: number;
}

interface ElderGroupState {
  id: 0 | 1 | 2;
  centerX: number;
  centerZ: number;
  memberIds: number[];
  activeSpeakerSlot: number; // 0..4 or -1 during natural group pause
  dissentSlot: number; // -1 or slot currently shaking head / dissenting gently
  currentTopic: ConversationTopic;
  turnTimer: number;
  laughTimer: number;
}

export interface PedestrianAiCallbacks {
  onAmbientSpeech?: (ev: AmbientSpeechEvent) => void;
  onPlayerGreeting?: (ev: AmbientSpeechEvent) => void;
  onSimTimeLoaded?: (simHour: number, simDay: number) => void;
  onPlayerChatAutoEnded?: () => void;
}

export interface PedestrianStats {
  total: number;
  men: number;
  women: number;
  eldersInPiazza: number;
  elderGroups: [number, number, number];
  groupCenters: Array<{ x: number; z: number }>;
  piazzaChiesaMadreCenter: { x: number; z: number };
  rigCounts: NpcRigCounts;
}

const TOTAL_NPCS = 200;
const TARGET_MEN = 100;
const PIAZZA_ELDER_COUNT = 15; // 3 groups of 5, included inside TOTAL_NPCS

// Pre-allocated scratch helpers (zero GC in loop)
const _projScreenMat = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _cullSphere = new THREE.Sphere();

const SKIN_TONES = ['#f3d4bd', '#ecc2a3', '#dfb08c', '#d19c76', '#c28860', '#f0cbb0'];
const LIP_TONES = ['#b96f66', '#a85f58', '#c67d73', '#96544e', '#b36b62'];
const IRIS_TONES = ['#3b2618', '#52341e', '#6d4c2a', '#4c6138', '#3e5d75', '#2a1d15'];
const HAIR_YOUNG_ADULT = ['#1b1614', '#2f221b', '#4d3627', '#6c4d36', '#8b6848', '#251d1a'];
const HAIR_ELDER = ['#d8d4cc', '#b8b3aa', '#8f8b84', '#e5e2dc', '#76726c'];
const HAT_COLORS = ['#3b3630', '#635343', '#2c333c', '#7c6b54', '#4d4740'];

const TOP_CASUAL = ['#f2ede4', '#314f69', '#5a6e4c', '#9e4c36', '#464a52', '#7da0c4', '#c9954b', '#7a333b', '#dcd4c5'];
const TOP_SPORTY = ['#2563eb', '#dc2626', '#16a34a', '#ea580c', '#334155', '#e5e7eb', '#0d9488', '#4f46e5'];
const TOP_ELEGANT = ['#1f242d', '#3a3430', '#f5f2eb', '#2b3e52', '#5b2333', '#495057', '#6b5b4b'];
const TOP_ELDER = ['#e6dfd3', '#4a5568', '#5c5045', '#3d4f5f', '#6b5d4d', '#7c6f64', '#4a5a48', '#8a7a68'];

const BOTTOM_CASUAL = ['#243044', '#33363b', '#8c7b65', '#bbae96', '#4b586e', '#57483d'];
const BOTTOM_SPORTY = ['#1e293b', '#334155', '#475569', '#27272a', '#1f3a5f'];
const BOTTOM_ELEGANT = ['#18181b', '#27272a', '#3f3b38', '#1e293b', '#4b443e'];
const BOTTOM_ELDER = ['#33363b', '#4a433d', '#29303b', '#5c5248', '#3f3f46', '#6b6157'];

const SHOE_COLORS = ['#1c1917', '#3b2b20', '#4f463f', '#d6d3cd', '#27272a'];
const BAG_COLORS = ['#5c3d28', '#27272a', '#7c2d12', '#1e3a5f', '#6b5b47'];
const CANE_COLORS = ['#5c3a21', '#3f2716', '#784e2c', '#292524'];

function seededRandom(seed: number): () => number {
  let s = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function toPortraitAppearance(a: NpcAppearance): NpcPortraitAppearance {
  return {
    gender: a.gender,
    ageGroup: a.ageGroup,
    hairStyle: a.hairStyle,
    facialHair: a.facialHair,
    skinHex: `#${a.skinColor.getHexString()}`,
    lipHex: `#${a.lipColor.getHexString()}`,
    irisHex: `#${a.irisColor.getHexString()}`,
    hairHex: `#${a.hairColor.getHexString()}`,
    topHex: `#${a.topColor.getHexString()}`,
    headShape: a.headShape,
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

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) ** 2 + (pz - cz) ** 2;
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

export class PedestrianSystem {
  private terrain: TerrainModel;
  private osm: RiesiOsmData;
  private rig: NpcInstancedRig;

  private nodes: NavNode[] = [];
  private agents: NpcAgent[] = [];
  private elderGroups: ElderGroupState[] = [];
  private interGroupTimer = 8.0;

  private buildingGrid = new Map<string, BuildingCollider[]>();
  private obstacleGrid = new Map<string, ObstacleCircle[]>();
  private carRoads: CarRoadSegment[] = [];
  private readonly cellSize = 18;

  private npcGrid = new Map<number, NpcAgent[]>();
  private farBatchOffset = 0;
  private midBatchOffset = 0;
  private lastRigCounts: NpcRigCounts = { lod0: 0, lod1: 0, lod2: 0, culled: 0 };

  private worldPlaces: WorldPlaces = { benches: [], shops: [], places: [], residentialDoors: [] };
  private aiCallbacks: PedestrianAiCallbacks;
  private simHour = 10.5;
  private simDay = 1;
  private lastPhase = getTimeOfDayPhase(10.5);
  private needsTimer = 0;
  private autosaveTimer = 0;
  private pathBudgetRemaining = 4;
  private activePlayerChatNpcId = -1;
  private playerSpeakingTimer = 0;
  private lastGlobalAmbientMs = 0;
  private languageMode: LanguageMode = 'bilingual_scn';
  private lastBumpReactAt = new Map<number, number>();
  private lastTrafficReactMs = 0;

  // Reusable per-frame buffers (zero heap allocations in hot loop)
  private cachedAllProfiles: NpcAiProfile[] = [];
  private cachedAllPositions: Array<{ x: number; z: number }> = [];
  private activePosPool: Array<{ id: number; x: number; z: number }> = [];
  private activePosOut: Array<{ id: number; x: number; z: number }> = [];
  private lod0List: NpcAgent[] = [];
  private lod1List: NpcAgent[] = [];
  private lod2List: NpcAgent[] = [];
  private nearTownForSocial: NpcAgent[] = [];
  private extraObstacles: Array<{ x: number; z: number; r: number }> = [];
  private extraPolyObstacles: PolygonCollider2D[] = [];
  private elderSeatAnchors: ElderSeatAnchor[] = [];

  constructor(
    scene: THREE.Scene,
    terrain: TerrainModel,
    osm: RiesiOsmData,
    isSoftwareGl: boolean,
    aiCallbacks: PedestrianAiCallbacks = {},
    piazzaOptions?: {
      extraObstacles?: Array<{ x: number; z: number; r: number }>;
      extraPolyObstacles?: PolygonCollider2D[];
      elderSeatAnchors?: ElderSeatAnchor[];
    }
  ) {
    this.terrain = terrain;
    this.osm = osm;
    this.aiCallbacks = aiCallbacks;
    this.extraObstacles = piazzaOptions?.extraObstacles ?? [];
    this.extraPolyObstacles = piazzaOptions?.extraPolyObstacles ?? [];
    this.elderSeatAnchors = piazzaOptions?.elderSeatAnchors ?? [];
    this.rig = new NpcInstancedRig(scene, TOTAL_NPCS, isSoftwareGl);

    this.buildCollisionGrids();
    this.buildWorldPlaces();
    this.buildNavigationGraph();
    this.spawnAllNpcs();
  }

  private gridKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  private buildCollisionGrids() {
    const registerPolygonCollider = (points: LocalPoint[], pad: number) => {
      if (points.length < 3) return;
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      const col: BuildingCollider = {
        minX: minX - pad,
        maxX: maxX + pad,
        minZ: minZ - pad,
        maxZ: maxZ + pad,
        points,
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
    };

    for (const b of this.osm.buildings) {
      registerPolygonCollider(b.points, 1.2);
    }
    for (const poly of this.extraPolyObstacles) {
      registerPolygonCollider(poly.points, 0.55);
    }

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

    // Exact Piazza Garibaldi 3D furniture obstacles (lampioni, fioriere, tavolini, sedie, panchine, totem, dissuasori)
    for (const obs of this.extraObstacles) {
      addObs(obs.x, obs.z, obs.r);
    }

    // Church facades / entrance steps and Municipio palazzo footprint
    addObs(this.osm.chiesaMadreCenter.x, this.osm.chiesaMadreCenter.z, 9.5);
    if (this.osm.chiesaMadreFootprint && this.osm.chiesaMadreFootprint.points.length >= 3) {
      let bestDist = Infinity;
      let frontMid = this.osm.chiesaMadreCenter;
      const pts = this.osm.chiesaMadreFootprint.points;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (Math.hypot(b.x - a.x, b.z - a.z) < 4) continue;
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const d = Math.hypot(pg.x - mx, pg.z - mz);
        if (d < bestDist) {
          bestDist = d;
          frontMid = { x: mx, z: mz };
        }
      }
      addObs(frontMid.x, frontMid.z, 7.5);
    }
    addObs(this.osm.crocifissoCenter.x, this.osm.crocifissoCenter.z, 8.2);
    addObs(this.osm.sanGiovanniBoscoCenter.x, this.osm.sanGiovanniBoscoCenter.z, 8.5);
    addObs(this.osm.municipioCenter.x, this.osm.municipioCenter.z, 11.2);

    const vc = this.osm.villaComunaleCenter;
    addObs(vc.x, vc.z, 4.8);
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
      addObs(vc.x + tx, vc.z + tz, 1.3);
    }

    // Track vehicle carriageways so piazza elder groups never stand in traffic lanes
    for (const r of this.osm.roads) {
      const isCarRoad =
        r.roadClass === 'primary' ||
        r.roadClass === 'secondary' ||
        r.roadClass === 'tertiary' ||
        r.roadClass === 'residential';
      if (!isCarRoad || r.points.length < 2) continue;
      const hw = r.width * 0.5;
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        if (Math.hypot(a.x - pg.x, a.z - pg.z) > 120 && Math.hypot(b.x - pg.x, b.z - pg.z) > 120) {
          continue;
        }
        this.carRoads.push({
          ax: a.x,
          az: a.z,
          bx: b.x,
          bz: b.z,
          halfWidth: hw,
          minX: Math.min(a.x, b.x) - hw - 3,
          maxX: Math.max(a.x, b.x) + hw + 3,
          minZ: Math.min(a.z, b.z) - hw - 3,
          maxZ: Math.max(a.z, b.z) + hw + 3,
        });
      }
    }

    // Parked car obstacles (aligned with wider roads >= 7.0m)
    let carCount = 0;
    for (let rIdx = 0; rIdx < this.osm.roads.length && carCount < 95; rIdx++) {
      const r = this.osm.roads[rIdx];
      if (r.roadClass === 'service' || r.roadClass === 'pedestrian' || r.roadClass === 'steps') continue;
      for (let i = 0; i < r.points.length - 1 && carCount < 95; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 22) continue;
        if ((rIdx + i) % 2 === 0 && r.width >= 7.0) {
          const curbSide = (rIdx + i) % 4 === 0 ? -1 : 1;
          const latOffset = curbSide * (r.width * 0.37);
          const nx = -dz / len;
          const nz = dx / len;
          addObs(a.x + dx * 0.5 + nx * latOffset, a.z + dz * 0.5 + nz * latOffset, 1.95);
          carCount++;
        }
      }
    }
  }

  private isOnCarRoad(x: number, z: number, margin: number): boolean {
    for (const seg of this.carRoads) {
      if (x < seg.minX || x > seg.maxX || z < seg.minZ || z > seg.maxZ) continue;
      const limit = seg.halfWidth + margin;
      if (pointToSegmentDistSq(x, z, seg.ax, seg.az, seg.bx, seg.bz) < limit * limit) {
        return true;
      }
    }
    return false;
  }

  private buildWorldPlaces() {
    const pg = this.osm.piazzaGaribaldiCenter;
    const vc = this.osm.villaComunaleCenter;

    // Real Piazza Garibaldi travertine slab benches (matching piazzaGaribaldiBuilder.ts)
    const axisAngle = computePiazzaAxisFromPolygon(this.osm.piazzaGaribaldiPolygon);
    PIAZZA_BENCH_LOCAL_COORDS.forEach(([al, ac, rot], idx) => {
      const wp = piazzaLocalToWorld(al, ac, pg, axisAngle);
      const yaw = axisAngle + rot;
      this.worldPlaces.benches.push({
        id: `bench-pg-${idx}`,
        name: 'Panchina di Piazza Garibaldi',
        x: wp.x + Math.sin(yaw) * 0.12,
        z: wp.z + Math.cos(yaw) * 0.12,
        yaw,
        occupiedByNpcId: -1,
      });
    });

    // Real Villa Comunale benches
    const vcBenches: Array<[number, number, number]> = [
      [-10, 3.2, 0],
      [10, 3.2, 0],
      [-10, -3.2, Math.PI],
      [10, -3.2, Math.PI],
      [3.2, 10, -Math.PI / 2],
      [-3.2, -10, Math.PI / 2],
    ];
    vcBenches.forEach(([bx, bz, yaw], idx) => {
      this.worldPlaces.benches.push({
        id: `bench-vc-${idx}`,
        name: 'Panchina della Villa Comunale',
        x: vc.x + bx + Math.sin(yaw) * 0.14,
        z: vc.z + bz + Math.cos(yaw) * 0.14,
        yaw,
        occupiedByNpcId: -1,
      });
    });

    // Accessible public plazas, parks, churches & belvedere
    this.worldPlaces.places.push(
      { id: 'piazza-garibaldi', name: 'Piazza Garibaldi', kind: 'piazza', x: pg.x, z: pg.z, radius: 18 },
      { id: 'sagrato', name: 'Sagrato Chiesa Madre', kind: 'church', x: this.osm.sagratoChiesaMadreCenter.x, z: this.osm.sagratoChiesaMadreCenter.z, radius: 10 },
      { id: 'villa-comunale', name: 'Villa Comunale', kind: 'park', x: vc.x, z: vc.z, radius: 16 },
      { id: 'municipio', name: 'Municipio', kind: 'civic', x: this.osm.municipioCenter.x, z: this.osm.municipioCenter.z + 12, radius: 8 },
      { id: 'crocifisso', name: 'Chiesa SS. Crocifisso', kind: 'church', x: this.osm.crocifissoCenter.x, z: this.osm.crocifissoCenter.z + 11, radius: 8 },
      { id: 'san-giovanni', name: 'Chiesa S. Giovanni Bosco', kind: 'church', x: this.osm.sanGiovanniBoscoCenter.x, z: this.osm.sanGiovanniBoscoCenter.z + 11, radius: 8 },
      { id: 'belvedere', name: 'Belvedere', kind: 'landmark', x: this.osm.belvedereCenter.x, z: this.osm.belvedereCenter.z, radius: 9 }
    );

    // Real exterior shopfronts (BAR, TABACCHI, PANIFICIO, FARMACIA) + residential exterior doorsteps
    const signLabels = ['BAR', 'TABACCHI', 'PANIFICIO', 'FARMACIA'] as const;
    const shopPretty: Record<(typeof signLabels)[number], string> = {
      BAR: 'Bar del Corso',
      TABACCHI: 'Tabaccheria',
      PANIFICIO: 'Panificio Artigianale',
      FARMACIA: 'Farmacia Comunale',
    };

    for (const b of this.osm.buildings) {
      if (b.points.length < 3) continue;
      let bestEdgeIdx = 0;
      let bestEdgeLen = 0;
      for (let i = 0; i < b.points.length; i++) {
        const p0 = b.points[i];
        const p1 = b.points[(i + 1) % b.points.length];
        const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        if (len > bestEdgeLen) {
          bestEdgeLen = len;
          bestEdgeIdx = i;
        }
      }
      if (bestEdgeLen < 3.5) continue;

      const p0 = b.points[bestEdgeIdx];
      const p1 = b.points[(bestEdgeIdx + 1) % b.points.length];
      const ex = p1.x - p0.x;
      const ez = p1.z - p0.z;
      const midX = (p0.x + p1.x) * 0.5;
      const midZ = (p0.z + p1.z) * 0.5;
      let nx = -ez / bestEdgeLen;
      let nz = ex / bestEdgeLen;
      if (nx * (midX - b.center.x) + nz * (midZ - b.center.z) < 0) {
        nx = -nx;
        nz = -nz;
      }

      if (b.defaultShop && bestEdgeLen > 4.2 && this.worldPlaces.shops.length < 160) {
        const shopKindMap: Record<string, (typeof signLabels)[number]> = {
          bar: 'BAR',
          panificio: 'PANIFICIO',
          farmacia: 'FARMACIA',
          negozio: 'TABACCHI',
          banca: 'TABACCHI',
        };
        const kind = shopKindMap[b.defaultShop.kind] ?? signLabels[b.id % 4];
        const stand = this.resolveBuildingPush(midX + nx * 1.65, midZ + nz * 1.65, 0.72);
        this.worldPlaces.shops.push({
          id: `shop-${b.id}`,
          name: b.defaultShop.name || b.name || shopPretty[kind],
          kind,
          x: stand.x,
          z: stand.z,
          lookX: midX + nx * 0.45,
          lookZ: midZ + nz * 0.45,
        });
      } else if (
        b.style !== 'chiesa-madre' &&
        b.style !== 'church' &&
        b.style !== 'municipio' &&
        Math.hypot(b.center.x, b.center.z) < 920 &&
        this.worldPlaces.residentialDoors.length < 240
      ) {
        const door = this.resolveBuildingPush(midX + nx * 1.55, midZ + nz * 1.55, 0.72);
        this.worldPlaces.residentialDoors.push({
          buildingId: b.id,
          x: door.x,
          z: door.z,
          label: b.name || `Casa n.${(b.id % 99) + 1}`,
        });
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
          if (
            outX < col.minX - margin ||
            outX > col.maxX + margin ||
            outZ < col.minZ - margin ||
            outZ > col.maxZ + margin
          ) {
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

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const obsList = this.obstacleGrid.get(this.gridKey(cx + dx, cz + dz));
        if (!obsList) continue;
        for (const o of obsList) {
          const ox = outX - o.x;
          const oz = outZ - o.z;
          const dSq = ox * ox + oz * oz;
          const minR = o.r + 0.45;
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

      const pushed = this.resolveBuildingPush(x, z, 0.78);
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

    for (const r of this.osm.roads) {
      if (r.points.length < 2) continue;
      const hasCurb = r.isMainAxis || r.roadClass === 'secondary';
      const isPedestrianZone =
        r.roadClass === 'corso' || r.roadClass === 'pedestrian' || r.roadClass === 'steps';
      const isCorsoOrPiazza = r.roadClass === 'corso';
      if (Math.hypot(r.points[0].x, r.points[0].z) > 1080) continue;

      const weight = isCorsoOrPiazza
        ? 2.8
        : r.isMainAxis
        ? 2.2
        : r.roadClass === 'pedestrian' || r.roadClass === 'secondary'
        ? 1.7
        : r.roadClass === 'tertiary' || r.roadClass === 'residential'
        ? 1.15
        : 0.65;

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
          if (Math.hypot(nx, nz) > 1080) continue;
          const nextId = getOrCreateNode(nx, nz, isCorsoOrPiazza);
          linkNodes(prevId, nextId, r.width, hasCurb, isPedestrianZone, isCorsoOrPiazza, weight);
          prevId = nextId;
        }
      }
    }

    // Piazza Garibaldi / Sagrato Chiesa Madre pedestrian loop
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
      linkNodes(pgIds[i], pgIds[(i + 1) % pgIds.length], 7.0, false, true, true, 3.0);
    }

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
        linkNodes(pId, bestOther, 6.0, false, true, true, 2.4);
      }
    }

    // Villa Comunale pedestrian loop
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
      linkNodes(vcIds[i], vcIds[(i + 1) % vcIds.length], 4.2, false, true, true, 2.2);
    }
    linkNodes(vcIds[1], vcIds[3], 4.0, false, true, true, 1.9);
    linkNodes(vcIds[5], vcIds[7], 4.0, false, true, true, 1.9);
    linkNodes(vcIds[1], vcIds[7], 4.0, false, true, true, 1.9);
    linkNodes(vcIds[3], vcIds[5], 4.0, false, true, true, 1.9);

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
        linkNodes(vcIds[idx], bestOther, 4.5, false, true, false, 1.9);
      }
    }

    // Bridge dead-end gaps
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

  private createAppearance(
    rng: () => number,
    gender: NpcGender,
    ageGroup: NpcAgeGroup,
    isPiazzaElder: boolean
  ): NpcAppearance {
    const outfitStyle: NpcOutfitStyle = isPiazzaElder
      ? rng() < 0.45
        ? 'elegant'
        : 'casual'
      : ageGroup === 'young'
      ? rng() < 0.45
        ? 'sporty'
        : rng() < 0.85
        ? 'casual'
        : 'elegant'
      : ageGroup === 'adult'
      ? rng() < 0.34
        ? 'elegant'
        : rng() < 0.78
        ? 'casual'
        : 'sporty'
      : rng() < 0.42
      ? 'elegant'
      : 'casual';

    const buildRoll = rng();
    const widthScale = buildRoll < 0.28 ? 0.88 : buildRoll < 0.74 ? 1.0 : 1.15;
    const depthScale = buildRoll < 0.28 ? 0.88 : buildRoll < 0.74 ? 1.0 : 1.14;
    const heightScale =
      gender === 'female' ? 0.92 + rng() * 0.11 : 0.96 + rng() * 0.13;

    const faceScaleX = 0.92 + rng() * 0.16;
    const faceScaleY = 0.93 + rng() * 0.14;
    const faceScaleZ = 0.92 + rng() * 0.15;
    const headShape: 0 | 1 =
      gender === 'male' ? (rng() < 0.58 ? 1 : 0) : rng() < 0.74 ? 0 : 1;
    const noseShape: 0 | 1 | 2 =
      ageGroup === 'elder' && rng() < 0.48
        ? 1
        : rng() < 0.45
        ? 0
        : rng() < 0.78
        ? 1
        : 2;

    let hairStyle: 0 | 1 | 2 | 3 | 4 | 5 | 6 = 0;
    if (isPiazzaElder) {
      if (gender === 'male') {
        const r = rng();
        hairStyle = r < 0.38 ? 6 : r < 0.72 ? 2 : 0; // coppola, receding, or short neat
      } else {
        hairStyle = rng() < 0.6 ? 5 : 4; // bun or short bob
      }
    } else if (gender === 'male') {
      if (ageGroup === 'elder') {
        const r = rng();
        hairStyle = r < 0.34 ? 6 : r < 0.7 ? 2 : 0;
      } else {
        const r = rng();
        hairStyle = r < 0.55 ? 0 : r < 0.88 ? 1 : 6;
      }
    } else {
      if (ageGroup === 'elder') {
        hairStyle = rng() < 0.55 ? 5 : 4;
      } else {
        const r = rng();
        hairStyle = r < 0.45 ? 3 : r < 0.75 ? 4 : r < 0.92 ? 5 : 1;
      }
    }

    let facialHair: 0 | 1 | 2 | 3 = 0;
    if (gender === 'male') {
      const r = rng();
      if (ageGroup === 'elder') {
        facialHair = r < 0.42 ? 0 : r < 0.72 ? 2 : r < 0.9 ? 1 : 3; // frequent Sicilian mustache/beard
      } else if (ageGroup === 'adult') {
        facialHair = r < 0.52 ? 0 : r < 0.72 ? 1 : r < 0.88 ? 3 : 2;
      } else {
        facialHair = r < 0.78 ? 0 : r < 0.9 ? 3 : 1;
      }
    }

    const hairPal = ageGroup === 'elder' ? HAIR_ELDER : HAIR_YOUNG_ADULT;
    const hairColorHex =
      hairStyle === 6
        ? HAT_COLORS[Math.floor(rng() * HAT_COLORS.length)]
        : hairPal[Math.floor(rng() * hairPal.length)];

    const topPal = isPiazzaElder
      ? TOP_ELDER
      : outfitStyle === 'sporty'
      ? TOP_SPORTY
      : outfitStyle === 'elegant'
      ? TOP_ELEGANT
      : TOP_CASUAL;
    const botPal = isPiazzaElder
      ? BOTTOM_ELDER
      : outfitStyle === 'sporty'
      ? BOTTOM_SPORTY
      : outfitStyle === 'elegant'
      ? BOTTOM_ELEGANT
      : BOTTOM_CASUAL;

    const longSleeves =
      ageGroup === 'elder' || outfitStyle === 'elegant' || rng() < 0.45;
    const useSkirt =
      gender === 'female' &&
      outfitStyle !== 'sporty' &&
      rng() < (ageGroup === 'elder' ? 0.52 : 0.34);

    const hasCane =
      isPiazzaElder ? rng() < 0.4 : ageGroup === 'elder' && rng() < 0.25;
    const hasBag =
      !hasCane && (gender === 'female' ? rng() < 0.44 : rng() < 0.14);

    return {
      gender,
      ageGroup,
      outfitStyle,
      heightScale,
      widthScale,
      depthScale,
      faceScaleX,
      faceScaleY,
      faceScaleZ,
      headShape,
      noseShape,
      hairStyle,
      facialHair,
      longSleeves,
      useSkirt,
      hasBag,
      hasCane,
      hunch: ageGroup === 'elder' ? 0.11 + rng() * 0.06 : 0.02 + rng() * 0.03,
      skinColor: new THREE.Color(SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)]),
      lipColor: new THREE.Color(LIP_TONES[Math.floor(rng() * LIP_TONES.length)]),
      irisColor: new THREE.Color(IRIS_TONES[Math.floor(rng() * IRIS_TONES.length)]),
      hairColor: new THREE.Color(hairColorHex),
      topColor: new THREE.Color(topPal[Math.floor(rng() * topPal.length)]),
      bottomColor: new THREE.Color(botPal[Math.floor(rng() * botPal.length)]),
      shoeColor: new THREE.Color(SHOE_COLORS[Math.floor(rng() * SHOE_COLORS.length)]),
      bagColor: new THREE.Color(BAG_COLORS[Math.floor(rng() * BAG_COLORS.length)]),
      caneColor: new THREE.Color(CANE_COLORS[Math.floor(rng() * CANE_COLORS.length)]),
    };
  }

  private findSafeGroupAnchor(
    idealX: number,
    idealZ: number,
    existing: Array<{ x: number; z: number }>,
    piazzaPoly: LocalPoint[] | null
  ): { x: number; z: number } {
    const pg = this.osm.piazzaGaribaldiCenter;
    for (let ring = 0; ring <= 14; ring += 2) {
      const steps = ring === 0 ? 1 : 12;
      for (let s = 0; s < steps; s++) {
        const ang = (s / steps) * Math.PI * 2;
        const cx = idealX + Math.cos(ang) * ring;
        const cz = idealZ + Math.sin(ang) * ring;

        if (piazzaPoly && piazzaPoly.length >= 3 && ring <= 8) {
          if (!pointInPolygon(cx, cz, piazzaPoly) && Math.hypot(cx - this.osm.sagratoChiesaMadreCenter.x, cz - this.osm.sagratoChiesaMadreCenter.z) > 14) {
            continue;
          }
        }
        if (Math.hypot(cx - pg.x, cz - pg.z) > 34) continue;
        if (this.resolveBuildingPush(cx, cz, 2.3).hit) continue;
        if (this.isOnCarRoad(cx, cz, 1.9)) continue;
        if (existing.some((e) => Math.hypot(e.x - cx, e.z - cz) < 11.5)) continue;
        return { x: cx, z: cz };
      }
    }
    const pushed = this.resolveBuildingPush(idealX, idealZ, 2.2);
    return { x: pushed.x, z: pushed.z };
  }

  private spawnAllNpcs() {
    const rng = seededRandom(20261205);

    // 1. Place 3 distinct groups of 5 elderly NPCs in Piazza Garibaldi
    // Group 0 seats 4 male elders on the iconic chairs facing Chiesa Madre (Photo 4) + 1 standing companion
    const sg = this.osm.sagratoChiesaMadreCenter;
    const pg = this.osm.piazzaGaribaldiCenter;
    const poly = this.osm.piazzaGaribaldiPolygon;
    const axisAng = computePiazzaAxisFromPolygon(poly);
    const pLoc = (along: number, across: number): [number, number] => {
      const wp = piazzaLocalToWorld(along, across, pg, axisAng);
      return [wp.x, wp.z];
    };

    const g0Center =
      this.elderSeatAnchors.length > 0
        ? {
            x:
              this.elderSeatAnchors.reduce((acc, s) => acc + s.x, 0) /
              this.elderSeatAnchors.length,
            z:
              this.elderSeatAnchors.reduce((acc, s) => acc + s.z, 0) /
              this.elderSeatAnchors.length,
          }
        : this.findSafeGroupAnchor(sg.x + 1.0, sg.z - 2.0, [], poly);

    const chosenAnchors: Array<{ x: number; z: number }> = [g0Center];
    for (const [ix, iz] of [pLoc(11.0, 1.5), pLoc(-6.0, 1.5)]) {
      const safe = this.findSafeGroupAnchor(ix, iz, chosenAnchors, poly);
      chosenAnchors.push(safe);
    }

    // Exactly 15 piazza elders: 12 men + 3 women ("prevalentemente uomini anziani")
    const elderGenders: NpcGender[] = [
      'male', 'male', 'male', 'male', 'female', // Group 0
      'male', 'male', 'male', 'male', 'female', // Group 1
      'male', 'male', 'male', 'male', 'female', // Group 2
    ];

    for (let g = 0; g < 3; g++) {
      const anchor = chosenAnchors[g];
      const memberIds: number[] = [];
      const circleR = 1.78 + rng() * 0.25;

      for (let slot = 0; slot < 5; slot++) {
        const id = this.agents.length;
        memberIds.push(id);

        const seatAnchor = g === 0 && slot < this.elderSeatAnchors.length ? this.elderSeatAnchors[slot] : null;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let homeYaw = 0;

        if (seatAnchor) {
          sx = seatAnchor.x;
          sy = seatAnchor.y;
          sz = seatAnchor.z;
          homeYaw = seatAnchor.yaw;
        } else {
          const baseAng = (slot / 5) * Math.PI * 2 + (rng() - 0.5) * 0.24 + g * 0.4;
          const r = circleR + (rng() - 0.5) * 0.22;
          sx = anchor.x + Math.cos(baseAng) * r;
          sz = anchor.z + Math.sin(baseAng) * r;
          const pushed = this.resolveBuildingPush(sx, sz, 0.85);
          sx = pushed.x;
          sz = pushed.z;
          sy = this.terrain.getHeight(sx, sz) + 0.4;
          homeYaw = Math.atan2(anchor.x - sx, anchor.z - sz);
        }

        const gender = elderGenders[g * 5 + slot];
        const appearance = this.createAppearance(rng, gender, 'elder', true);
        const ai = createInitialNpcProfile(
          id,
          gender,
          'elder',
          'piazza_elder',
          g as 0 | 1 | 2,
          slot,
          this.worldPlaces,
          { x: sx, z: sz }
        );
        ai.portrait = toPortraitAppearance(appearance);

        this.agents.push({
          id,
          role: 'piazza_elder',
          appearance,
          pose: {
            x: sx,
            y: sy,
            z: sz,
            yaw: homeYaw,
            walkBlend: 0,
            gaitPhase: rng() * Math.PI * 2,
            headYaw: 0,
            headPitch: seatAnchor?.hasNewspaper ? 0.22 : 0,
            torsoLeanOffset: 0,
            torsoTwistOffset: 0,
            armGestureL: seatAnchor?.hasNewspaper ? -0.68 : 0,
            armGestureR: seatAnchor?.hasNewspaper ? -0.68 : 0,
            armOutL: 0,
            armOutR: 0,
            elbowBendExtraL: seatAnchor?.hasNewspaper ? 0.85 : 0,
            elbowBendExtraR: seatAnchor?.hasNewspaper ? 0.85 : 0,
            mouthOpen: 0,
            smileAmount: 0.1,
            browRaise: 0,
            browFurrow: 0,
            crossedArms: 0,
            pointingR: 0,
            eyeWiden: 0,
            blink: 0,
            caneTilt: 0.04,
            isPausing: true,
            sitAmount: seatAnchor ? 1 : 0,
          },
          seed: rng() * 200,
          ai,
          fromNode: 0,
          toNode: 0,
          edgeIndex: 0,
          progress: 0,
          edgeLength: 10,
          lateralSide: 1,
          lateralFrac: 0.8,
          baseSpeed: (0.9 + rng() * 0.2) * ai.habits.preferredPace,
          strideFreq: 4.5 / appearance.heightScale,
          currentSpeed: 1.0,
          waypoints: [],
          directGoalX: null,
          directGoalZ: null,
          directGoalYaw: null,
          claimedBenchIdx: -1,
          townState: 'pausing',
          stateTimer: 10,
          aiDecisionTimer: 2 + rng() * 4,
          chatPartnerId: -1,
          chatCooldown: 0,
          targetX: sx,
          targetZ: sz,
          avoidOffsetX: 0,
          avoidOffsetZ: 0,
          greetWaveTimer: 0,
          lastPlayerGreetAt: -99,
          elderGroupId: g as 0 | 1 | 2,
          elderSlotIdx: slot,
          isSeatedChair: Boolean(seatAnchor),
          hasNewspaper: Boolean(seatAnchor?.hasNewspaper),
          homeX: sx,
          homeY: sy,
          homeZ: sz,
          homeYaw,
          elderState: 'in_group',
          elderTimer: 0,
          partnerId: -1,
          meetX: sx,
          meetZ: sz,
          microOffsetX: 0,
          microOffsetZ: 0,
          microShiftTimer: 6 + rng() * 12,
          nodTimer: 1.5 + rng() * 4.5,
          nodStrength: 0,
          gestureSeed: rng() * 50,
          blinkTimer: 1.0 + rng() * 4.0,
          blinkProgress: 0,
          accumDt: 0,
        });
      }

      this.elderGroups.push({
        id: g as 0 | 1 | 2,
        centerX: anchor.x,
        centerZ: anchor.z,
        memberIds,
        activeSpeakerSlot: g % 5,
        dissentSlot: -1,
        currentTopic: g === 0 ? 'calcio' : g === 1 ? 'paese' : 'esperienze',
        turnTimer: 2.5 + rng() * 4.5,
        laughTimer: 0,
      });
    }

    // 2. Remaining 185 Town NPCs -> exact total 100 men + 100 women = 200 NPCs
    const menAlready = elderGenders.filter((g) => g === 'male').length; // 12
    const remainingMen = TARGET_MEN - menAlready; // 88
    const remainingTotal = TOTAL_NPCS - PIAZZA_ELDER_COUNT; // 185
    const townGenders: NpcGender[] = [];
    for (let i = 0; i < remainingTotal; i++) {
      townGenders.push(i < remainingMen ? 'male' : 'female');
    }
    // Deterministic Fisher-Yates shuffle so genders mix naturally across neighborhoods
    for (let i = townGenders.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = townGenders[i];
      townGenders[i] = townGenders[j];
      townGenders[j] = tmp;
    }

    const weightedNodes: number[] = [];
    for (const n of this.nodes) {
      if (n.edges.length === 0) continue;
      const dist = Math.hypot(n.x - pg.x, n.z - pg.z);
      const copies = n.isPlaza ? 5 : dist < 240 ? 4 : dist < 520 ? 2 : 1;
      for (let c = 0; c < copies; c++) weightedNodes.push(n.id);
    }

    const spawnedPositions: Array<{ x: number; z: number }> = this.agents.map((a) => ({
      x: a.pose.x,
      z: a.pose.z,
    }));

    for (let k = 0; k < remainingTotal; k++) {
      const id = this.agents.length;
      const gender = townGenders[k];
      const ageRoll = rng();
      const ageGroup: NpcAgeGroup =
        ageRoll < 0.34 ? 'young' : ageRoll < 0.8 ? 'adult' : 'elder';

      const appearance = this.createAppearance(rng, gender, ageGroup, false);

      let fromNode = weightedNodes.length
        ? weightedNodes[Math.floor(rng() * weightedNodes.length)]
        : 0;
      for (let attempt = 0; attempt < 8 && weightedNodes.length > 0; attempt++) {
        const cand = weightedNodes[Math.floor(rng() * weightedNodes.length)];
        const cn = this.nodes[cand];
        if (!spawnedPositions.some((sp) => (sp.x - cn.x) ** 2 + (sp.z - cn.z) ** 2 < 20)) {
          fromNode = cand;
          break;
        }
      }

      const fn = this.nodes[fromNode] || { id: 0, x: pg.x, z: pg.z, edges: [], isPlaza: true };
      const edgeIdx = fn.edges.length ? Math.floor(rng() * fn.edges.length) : 0;
      const edge = fn.edges[edgeIdx];
      const tn = edge ? this.nodes[edge.to] : fn;
      const progress = rng();
      const lateralSide: -1 | 1 = rng() < 0.5 ? -1 : 1;
      const lateralFrac = 0.72 + rng() * 0.45;

      const pt = edge
        ? this.computeWalkPoint(fn, tn, edge, progress, lateralSide, lateralFrac)
        : { x: fn.x + (rng() - 0.5) * 8, z: fn.z + (rng() - 0.5) * 8 };
      const safePt = this.resolveBuildingPush(pt.x, pt.z, 0.75);
      spawnedPositions.push({ x: safePt.x, z: safePt.z });

      const baseSpeed =
        ageGroup === 'elder'
          ? 0.92 + rng() * 0.24
          : ageGroup === 'young'
          ? 1.32 + rng() * 0.44
          : 1.15 + rng() * 0.45;

      const startPaused = rng() < 0.14;
      const yaw = edge ? Math.atan2(tn.x - fn.x, tn.z - fn.z) : rng() * Math.PI * 2;
      const groundY = edge
        ? this.getWalkGroundY(safePt.x, safePt.z, edge, progress)
        : this.terrain.getHeight(safePt.x, safePt.z) + 0.3;

      const ai = createInitialNpcProfile(
        id,
        gender,
        ageGroup,
        'town',
        -1,
        -1,
        this.worldPlaces,
        { x: safePt.x, z: safePt.z }
      );
      ai.portrait = toPortraitAppearance(appearance);

      this.agents.push({
        id,
        role: 'town',
        appearance,
        pose: {
          x: safePt.x,
          y: groundY,
          z: safePt.z,
          yaw,
          walkBlend: startPaused ? 0 : 1,
          gaitPhase: rng() * Math.PI * 2,
          headYaw: 0,
          headPitch: 0,
          torsoLeanOffset: 0,
          torsoTwistOffset: 0,
          armGestureL: 0,
          armGestureR: 0,
          armOutL: 0,
          armOutR: 0,
          elbowBendExtraL: 0,
          elbowBendExtraR: 0,
          mouthOpen: 0,
          smileAmount: 0.05,
          browRaise: 0,
          browFurrow: 0,
          crossedArms: 0,
          pointingR: 0,
          eyeWiden: 0,
          blink: 0,
          caneTilt: 0.05,
          isPausing: startPaused,
          sitAmount: 0,
        },
        seed: rng() * 200,
        ai,
        fromNode: fn.id,
        toNode: tn.id,
        edgeIndex: edgeIdx,
        progress,
        edgeLength: edge ? edge.length : 10,
        lateralSide,
        lateralFrac,
        baseSpeed: baseSpeed * ai.habits.preferredPace,
        strideFreq: 4.55 / appearance.heightScale,
        currentSpeed: baseSpeed * ai.habits.preferredPace,
        waypoints: [],
        directGoalX: null,
        directGoalZ: null,
        directGoalYaw: null,
        claimedBenchIdx: -1,
        townState: startPaused ? 'pausing' : 'walking',
        stateTimer: startPaused ? 1.5 + rng() * 5.0 : 6 + rng() * 14,
        aiDecisionTimer: 1.5 + rng() * 6.0,
        chatPartnerId: -1,
        chatCooldown: rng() * 10,
        targetX: safePt.x,
        targetZ: safePt.z,
        avoidOffsetX: 0,
        avoidOffsetZ: 0,
        greetWaveTimer: 0,
        lastPlayerGreetAt: -99,
        elderGroupId: -1,
        elderSlotIdx: -1,
        homeX: ai.identity.homeDoorX,
        homeZ: ai.identity.homeDoorZ,
        homeYaw: yaw,
        elderState: 'in_group',
        elderTimer: 0,
        partnerId: -1,
        meetX: safePt.x,
        meetZ: safePt.z,
        microOffsetX: 0,
        microOffsetZ: 0,
        microShiftTimer: 10,
        nodTimer: 2,
        nodStrength: 0,
        gestureSeed: rng() * 50,
        blinkTimer: 1.0 + rng() * 4.0,
        blinkProgress: 0,
        accumDt: 0,
      });
    }

    // Seed initial social relationships & hydrate any saved game state
    this.cachedAllProfiles = this.agents.map((a) => a.ai);
    this.cachedAllPositions = this.agents.map((a) => ({ x: a.pose.x, z: a.pose.z }));
    this.activePosPool = this.agents.map((a) => ({ id: a.id, x: a.pose.x, z: a.pose.z }));
    seedInitialSocialGraph(this.cachedAllProfiles);
    const persisted = loadWorldAiState();
    if (persisted && persisted.npcs.length === this.agents.length) {
      for (const rec of persisted.npcs) {
        const agent = this.agents[rec.id];
        if (agent) {
          hydrateProfileFromPersistence(agent.ai, rec);
          agent.baseSpeed =
            (agent.appearance.ageGroup === 'elder' ? 1.0 : agent.appearance.ageGroup === 'young' ? 1.48 : 1.3) *
            agent.ai.habits.preferredPace;
        }
      }
      this.simHour = persisted.simHour;
      this.simDay = persisted.simDay;
      this.lastPhase = getTimeOfDayPhase(this.simHour);
      this.aiCallbacks.onSimTimeLoaded?.(this.simHour, this.simDay);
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

  private updateBlink(a: NpcAgent, dt: number) {
    if (a.blinkProgress > 0) {
      a.blinkProgress += dt * 7.5;
      if (a.blinkProgress >= 1) {
        a.blinkProgress = 0;
        a.pose.blink = 0;
        a.blinkTimer = 2.6 + Math.abs(Math.sin(a.seed + a.pose.gaitPhase)) * 3.8;
      } else {
        a.pose.blink = Math.sin(a.blinkProgress * Math.PI);
      }
    } else {
      a.blinkTimer -= dt;
      if (a.blinkTimer <= 0) {
        a.blinkProgress = 0.01;
      }
    }
  }

  private getSimTotalHours(): number {
    return (this.simDay - 1) * 24 + this.simHour;
  }

  private findNearestNodeId(x: number, z: number): number {
    let bestId = 0;
    let bestDSq = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.edges.length === 0) continue;
      const dSq = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        bestId = n.id;
      }
    }
    return bestId;
  }

  private findNodePath(startId: number, goalId: number): number[] {
    if (startId === goalId || this.nodes.length === 0) return [];
    const goal = this.nodes[goalId];
    if (!goal) return [];

    const open: number[] = [startId];
    const cameFrom = new Int32Array(this.nodes.length).fill(-1);
    const gScore = new Float32Array(this.nodes.length).fill(Infinity);
    const fScore = new Float32Array(this.nodes.length).fill(Infinity);
    const inOpen = new Uint8Array(this.nodes.length);

    gScore[startId] = 0;
    fScore[startId] = Math.hypot(goal.x - this.nodes[startId].x, goal.z - this.nodes[startId].z);
    inOpen[startId] = 1;

    let expansions = 0;
    while (open.length > 0 && expansions < 420) {
      expansions++;
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < fScore[open[bestIdx]]) bestIdx = i;
      }
      const current = open[bestIdx];
      open.splice(bestIdx, 1);
      inOpen[current] = 0;

      if (current === goalId) {
        const path: number[] = [];
        let cur = current;
        while (cur !== -1 && cur !== startId) {
          path.push(cur);
          cur = cameFrom[cur];
        }
        path.reverse();
        return path.slice(0, 28);
      }

      const curNode = this.nodes[current];
      for (const edge of curNode.edges) {
        const tentativeG = gScore[current] + edge.length;
        if (tentativeG < gScore[edge.to]) {
          cameFrom[edge.to] = current;
          gScore[edge.to] = tentativeG;
          const nb = this.nodes[edge.to];
          fScore[edge.to] = tentativeG + Math.hypot(goal.x - nb.x, goal.z - nb.z);
          if (!inOpen[edge.to]) {
            open.push(edge.to);
            inOpen[edge.to] = 1;
          }
        }
      }
    }
    return [];
  }

  private emitAmbientSpeech(ev: AmbientSpeechEvent) {
    const now = performance.now();
    if (now - this.lastGlobalAmbientMs < 2200) return;
    this.lastGlobalAmbientMs = now;
    this.aiCallbacks.onAmbientSpeech?.(ev);
  }

  private updateElderConversations(
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    playerNearPiazza: boolean
  ) {
    const allProfiles = this.cachedAllProfiles;
    const simHours = this.getSimTotalHours();

    // 1. Trigger occasional inter-group interactions (wave across groups, pair chat, short stroll)
    this.interGroupTimer -= dt;
    if (this.interGroupTimer <= 0) {
      this.interGroupTimer = 9.5 + Math.abs(Math.sin(elapsed * 0.7)) * 8.5;

      const available = this.agents.filter(
        (a) => a.role === 'piazza_elder' && a.elderState === 'in_group' && !a.isSeatedChair
      );
      if (available.length >= 4) {
        const pickIdx = Math.floor(Math.abs(Math.sin(elapsed * 3.7)) * available.length) % available.length;
        const initiator = available[pickIdx];
        const otherCandidates = available.filter(
          (o) =>
            o.elderGroupId !== initiator.elderGroupId &&
            !isAvoidingNpc(initiator.ai, o.id, simHours)
        );

        if (otherCandidates.length > 0) {
          const roll = Math.abs(Math.cos(elapsed * 2.3));
          const target = otherCandidates[Math.floor(roll * otherCandidates.length) % otherCandidates.length];

          if (roll < 0.4) {
            initiator.elderState = 'waving_peer';
            initiator.elderTimer = 3.4;
            initiator.partnerId = target.id;
            target.elderState = 'waving_peer';
            target.elderTimer = 3.4;
            target.partnerId = initiator.id;

            if (playerNearPiazza) {
              const line = generateAmbientLine(
                initiator.ai,
                target.ai,
                'persone',
                this.simHour,
                'greet',
                allProfiles,
                elapsed + initiator.id,
                this.languageMode
              );
              this.emitAmbientSpeech({
                speakerId: initiator.id,
                speakerName: initiator.ai.identity.nickname || initiator.ai.identity.fullName,
                listenerId: target.id,
                listenerName: target.ai.identity.nickname || target.ai.identity.fullName,
                topic: 'persone',
                line: line.text,
                mood: line.mood,
                emotion: initiator.ai.emotion,
                language: line.language,
                placeName: 'Piazza Garibaldi',
                x: initiator.pose.x,
                z: initiator.pose.z,
                timestampMs: Date.now(),
              });
            }
          } else if (roll < 0.72) {
            const mx = (initiator.homeX + target.homeX) * 0.5;
            const mz = (initiator.homeZ + target.homeZ) * 0.5;
            const safeM = this.resolveBuildingPush(mx, mz, 1.4);
            if (!this.isOnCarRoad(safeM.x, safeM.z, 1.2)) {
              const dx = target.homeX - initiator.homeX;
              const dz = target.homeZ - initiator.homeZ;
              const d = Math.hypot(dx, dz) || 1;
              initiator.elderState = 'walking_to_pair';
              initiator.partnerId = target.id;
              initiator.meetX = safeM.x - (dx / d) * 0.65;
              initiator.meetZ = safeM.z - (dz / d) * 0.65;
              initiator.elderTimer = 14.0;

              target.elderState = 'walking_to_pair';
              target.partnerId = initiator.id;
              target.meetX = safeM.x + (dx / d) * 0.65;
              target.meetZ = safeM.z + (dz / d) * 0.65;
              target.elderTimer = 14.0;
            }
          } else {
            // One elder leaves temporarily for a short stroll around Piazza Garibaldi and returns
            const ang = Math.atan2(
              this.osm.piazzaGaribaldiCenter.z - initiator.homeZ,
              this.osm.piazzaGaribaldiCenter.x - initiator.homeX
            );
            const sx = initiator.homeX + Math.cos(ang + (initiator.id % 2 === 0 ? 0.55 : -0.55)) * 9.5;
            const sz = initiator.homeZ + Math.sin(ang + (initiator.id % 2 === 0 ? 0.55 : -0.55)) * 9.5;
            const safeS = this.resolveBuildingPush(sx, sz, 1.1);
            if (!this.isOnCarRoad(safeS.x, safeS.z, 1.0)) {
              initiator.elderState = 'short_stroll';
              initiator.meetX = safeS.x;
              initiator.meetZ = safeS.z;
              initiator.elderTimer = 9.0;
              initiator.ai.activity = 'strolling';
              initiator.ai.activityLabel = 'Fa due passi in piazza';
            }
          }
        }
      }
    }

    // 2. Advance each of the 3 group turn-taking directors with personality & contextual topics
    for (const grp of this.elderGroups) {
      if (grp.laughTimer > 0) {
        grp.laughTimer = Math.max(0, grp.laughTimer - dt);
      }

      grp.turnTimer -= dt;
      if (grp.turnTimer <= 0) {
        const r = Math.abs(Math.sin(elapsed * 1.9 + grp.id * 7.1));
        if (grp.activeSpeakerSlot !== -1 && r < 0.18) {
          grp.activeSpeakerSlot = -1;
          grp.dissentSlot = -1;
          grp.turnTimer = 1.1 + r * 1.5;
        } else {
          const inGroupSlots: number[] = [];
          for (let s = 0; s < grp.memberIds.length; s++) {
            const m = this.agents[grp.memberIds[s]];
            if (m && m.elderState === 'in_group' && s !== grp.activeSpeakerSlot) {
              inGroupSlots.push(s);
            }
          }

          if (inGroupSlots.length > 0) {
            // If someone was dissenting, give them the next turn to reply!
            const nextSlot =
              grp.dissentSlot !== -1 && inGroupSlots.includes(grp.dissentSlot)
                ? grp.dissentSlot
                : inGroupSlots[Math.floor(r * inGroupSlots.length) % inGroupSlots.length];

            grp.activeSpeakerSlot = nextSlot;
            grp.dissentSlot = -1;

            const speaker = this.agents[grp.memberIds[nextSlot]];
            const listenerSlot = inGroupSlots.find((s) => s !== nextSlot) ?? nextSlot;
            const listener = this.agents[grp.memberIds[listenerSlot]];

            // Periodically pick a fresh contextual topic for the circle
            if (r > 0.65) {
              grp.currentTopic = pickContextualTopic(speaker.ai, listener?.ai || null, this.simHour, elapsed + grp.id);
            }

            // Determine turn mood, emotion & reaction based on speaker/listener personalities
            let turnKind:
              | 'open'
              | 'reply'
              | 'agree'
              | 'disagree'
              | 'joke'
              | 'laugh'
              | 'apology'
              | 'mediate' = 'open';
            const wasTense = speaker.ai.emotion === 'rabbia' || speaker.ai.emotion === 'frustrazione';
            if (wasTense && speaker.ai.personality.kindness >= 0.45 && r > 0.35) {
              turnKind = 'apology';
              triggerNpcEmotion(speaker.ai, 'calma', 0.25, 10);
              if (listener && listener.ai.emotion === 'rabbia') {
                triggerNpcEmotion(listener.ai, 'calma', 0.25, 10);
              }
            } else if (
              listener &&
              (listener.ai.emotion === 'rabbia' || listener.ai.emotion === 'frustrazione') &&
              speaker.ai.personality.kindness >= 0.65
            ) {
              turnKind = 'mediate';
              triggerNpcEmotion(listener.ai, 'calma', 0.22, 10);
            } else if (speaker.ai.personality.sociability > 0.82 && r > 0.72) {
              turnKind = 'joke';
              grp.laughTimer = 2.0 + (r - 0.72) * 5.0;
              triggerNpcEmotion(speaker.ai, 'felicita', 0.7, 9);
            } else if (
              speaker.ai.personality.kindness < 0.46 ||
              (grp.currentTopic === 'calcio' &&
                listener &&
                speaker.ai.habits.footballTeam !== listener.ai.habits.footballTeam &&
                r > 0.42)
            ) {
              turnKind = 'disagree';
              triggerNpcEmotion(
                speaker.ai,
                r > 0.68 && speaker.ai.personality.kindness < 0.42 ? 'rabbia' : 'frustrazione',
                0.72,
                10
              );
              const dissenter = inGroupSlots.find(
                (s) => s !== nextSlot && this.agents[grp.memberIds[s]].ai.personality.kindness < 0.75
              );
              if (dissenter !== undefined) {
                grp.dissentSlot = dissenter;
                triggerNpcEmotion(this.agents[grp.memberIds[dissenter]].ai, 'frustrazione', 0.65, 9);
              }
            } else if (r > 0.35) {
              turnKind = 'agree';
              if (speaker.ai.personality.kindness > 0.6) {
                triggerNpcEmotion(speaker.ai, 'felicita', 0.48, 8);
              }
            }

            speaker.ai.mood =
              turnKind === 'joke'
                ? 'laughing'
                : turnKind === 'disagree'
                ? speaker.ai.emotion === 'rabbia'
                  ? 'grumpy'
                  : 'disagreeing'
                : speaker.ai.personality.kindness >= 0.5
                ? 'warm'
                : 'neutral';

            grp.turnTimer = 3.2 + (1 - speaker.ai.personality.energy * 0.35) * 2.8;

            // Update relationship familiarity between speaker & listeners in group
            if (listener && listener.id !== speaker.id) {
              updateNpcRelationship(
                speaker.ai,
                listener.ai,
                simHours,
                grp.currentTopic,
                turnKind === 'disagree' ? 'neutral' : 'positive'
              );
            }

            // Emit ambient speech caption if player is nearby
            if (
              playerNearPiazza &&
              Math.hypot(speaker.pose.x - playerX, speaker.pose.z - playerZ) < 22
            ) {
              const line = generateAmbientLine(
                speaker.ai,
                listener?.ai || null,
                grp.currentTopic,
                this.simHour,
                turnKind,
                allProfiles,
                elapsed + speaker.id,
                this.languageMode
              );
              this.emitAmbientSpeech({
                speakerId: speaker.id,
                speakerName: speaker.ai.identity.nickname || speaker.ai.identity.fullName,
                listenerId: listener ? listener.id : null,
                listenerName: listener
                  ? listener.ai.identity.nickname || listener.ai.identity.fullName
                  : undefined,
                topic: grp.currentTopic,
                line: line.text,
                mood: line.mood,
                emotion: speaker.ai.emotion,
                language: line.language,
                placeName: grp.id === 0 ? 'Sagrato Chiesa Madre' : 'Piazza Garibaldi',
                x: speaker.pose.x,
                z: speaker.pose.z,
                timestampMs: Date.now(),
              });
            }
          } else {
            grp.activeSpeakerSlot = 0;
            grp.turnTimer = 3.0;
          }
        }
      }

      const speakerAgent =
        grp.activeSpeakerSlot >= 0 ? this.agents[grp.memberIds[grp.activeSpeakerSlot]] : null;

      for (let s = 0; s < grp.memberIds.length; s++) {
        const a = this.agents[grp.memberIds[s]];
        this.updateBlink(a, dt);

        if (a.elderState === 'talking_to_player') {
          a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 8, dt);
          a.pose.yaw = dampAngle(a.pose.yaw, Math.atan2(playerX - a.pose.x, playerZ - a.pose.z), 7, dt);
          a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, 0, 6, dt);
          const isSpeakingNow = this.playerSpeakingTimer > 0;
          a.pose.mouthOpen = THREE.MathUtils.damp(
            a.pose.mouthOpen,
            isSpeakingNow ? 0.25 + Math.abs(Math.sin(elapsed * 9 + a.seed)) * 0.65 : 0.03,
            15,
            dt
          );
          a.pose.smileAmount = THREE.MathUtils.damp(
            a.pose.smileAmount,
            a.ai.mood === 'grumpy' ? 0 : a.ai.mood === 'laughing' ? 0.9 : 0.45,
            8,
            dt
          );
          const gestAmp = a.ai.habits.gesticulatesOften ? 1.0 : 0.45;
          a.pose.armGestureL = THREE.MathUtils.damp(
            a.pose.armGestureL,
            isSpeakingNow ? (-0.52 - Math.sin(elapsed * 3.4) * 0.24) * gestAmp : -0.1,
            7,
            dt
          );
          a.pose.elbowBendExtraL = THREE.MathUtils.damp(
            a.pose.elbowBendExtraL,
            isSpeakingNow ? 0.72 * gestAmp : 0.2,
            7,
            dt
          );
          this.applyEmotionPoseOverlay(a, dt, elapsed, true, isSpeakingNow);
          continue;
        }

        if (a.elderState === 'in_group') {
          a.ai.activity = 'hanging_out_plaza';
          a.ai.activityLabel = a.isSeatedChair
            ? 'Conversa seduto in Piazza Garibaldi'
            : grp.id === 0
            ? 'Conversa al Sagrato Chiesa Madre'
            : 'Conversa in Piazza Garibaldi';

          if (a.isSeatedChair) {
            a.pose.x = a.homeX;
            a.pose.y = a.homeY ?? this.terrain.getHeight(a.homeX, a.homeZ) + 0.4;
            a.pose.z = a.homeZ;
            a.pose.yaw = a.homeYaw;
            a.pose.walkBlend = 0;
            a.pose.sitAmount = 1;
            a.pose.isPausing = true;
          } else {
            a.microShiftTimer -= dt;
            if (a.microShiftTimer <= 0) {
              a.microShiftTimer = 7.0 + Math.abs(Math.sin(elapsed + a.seed)) * 11.0;
              a.microOffsetX = Math.sin(elapsed * 3.1 + a.seed) * 0.28;
              a.microOffsetZ = Math.cos(elapsed * 2.7 + a.seed) * 0.28;
            }

            const destX = a.homeX + a.microOffsetX;
            const destZ = a.homeZ + a.microOffsetZ;
            const distToSpot = Math.hypot(destX - a.pose.x, destZ - a.pose.z);

            if (distToSpot > 0.08) {
              a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0.55, 6, dt);
              const step = Math.min(distToSpot, 0.7 * dt);
              a.pose.x += ((destX - a.pose.x) / distToSpot) * step;
              a.pose.z += ((destZ - a.pose.z) / distToSpot) * step;
              a.pose.gaitPhase += step * a.strideFreq;
            } else {
              a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 7, dt);
            }

            a.pose.y = THREE.MathUtils.damp(
              a.pose.y,
              this.terrain.getHeight(a.pose.x, a.pose.z) + 0.4,
              12,
              dt
            );
            a.pose.yaw = dampAngle(a.pose.yaw, a.homeYaw, 4.5, dt);
          }

          const isSpeaker = s === grp.activeSpeakerSlot;
          const isLaughing = grp.laughTimer > 0;
          const isDissenting = s === grp.dissentSlot;

          // Personality-driven gesture intensity (animated vs tranquil)
          const gestScale = 0.45 + a.ai.personality.extraversion * 0.65 + (a.ai.habits.gesticulatesOften ? 0.25 : 0);

          if (isSpeaker) {
            const targetHeadYaw = Math.sin(elapsed * 0.85 + a.gestureSeed) * 0.35;
            a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, targetHeadYaw, 5, dt);
            a.pose.headPitch = THREE.MathUtils.damp(
              a.pose.headPitch,
              Math.sin(elapsed * 2.8 + a.seed) * 0.06,
              6,
              dt
            );
            const talkWave = Math.abs(Math.sin(elapsed * 8.5 + a.seed) * Math.cos(elapsed * 3.9));
            a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0.2 + talkWave * 0.78, 18, dt);
            a.pose.smileAmount = THREE.MathUtils.damp(
              a.pose.smileAmount,
              isLaughing ? 0.88 : a.ai.mood === 'disagreeing' ? 0.05 : 0.25,
              8,
              dt
            );
            a.pose.browRaise = THREE.MathUtils.damp(
              a.pose.browRaise,
              (a.ai.mood === 'disagreeing' ? 0.45 : 0.25) + Math.sin(elapsed * 3.1 + a.seed) * 0.28,
              7,
              dt
            );

            const gWave = Math.sin(elapsed * 3.6 + a.gestureSeed);
            const gWave2 = Math.cos(elapsed * 2.9 + a.gestureSeed);
            a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, (-0.52 - gWave * 0.26) * gestScale, 7, dt);
            a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, (0.68 + gWave * 0.22) * gestScale, 7, dt);
            a.pose.armOutL = THREE.MathUtils.damp(a.pose.armOutL, (0.12 + Math.abs(gWave) * 0.14) * gestScale, 7, dt);

            if (!a.appearance.hasCane) {
              a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, (-0.4 + gWave2 * 0.24) * gestScale, 7, dt);
              a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, (0.58 - gWave2 * 0.2) * gestScale, 7, dt);
              a.pose.armOutR = THREE.MathUtils.damp(a.pose.armOutR, (0.09 + Math.abs(gWave2) * 0.11) * gestScale, 7, dt);
            } else {
              a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, -0.18, 6, dt);
              a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, 0.22, 6, dt);
              a.pose.armOutR = THREE.MathUtils.damp(a.pose.armOutR, 0.06, 6, dt);
            }
            a.pose.torsoTwistOffset = THREE.MathUtils.damp(a.pose.torsoTwistOffset, gWave * 0.1 * gestScale, 5, dt);
            a.pose.torsoLeanOffset = THREE.MathUtils.damp(a.pose.torsoLeanOffset, 0.04, 5, dt);
            this.applyEmotionPoseOverlay(a, dt, elapsed, true, true);
          } else {
            // Listening, nodding, laughing, or gently shaking head in dissent
            if (isDissenting) {
              a.pose.headYaw = THREE.MathUtils.damp(
                a.pose.headYaw,
                Math.sin(elapsed * 6.5 + a.seed) * 0.26,
                10,
                dt
              );
              a.pose.browRaise = THREE.MathUtils.damp(a.pose.browRaise, 0.42, 7, dt);
              a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0.02, 8, dt);
              a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -0.38, 6, dt);
              a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.55, 6, dt);
              this.applyEmotionPoseOverlay(a, dt, elapsed, true, true);
            } else {
              if (speakerAgent && speakerAgent.id !== a.id) {
                const worldAng = Math.atan2(
                  speakerAgent.pose.x - a.pose.x,
                  speakerAgent.pose.z - a.pose.z
                );
                const relYaw = THREE.MathUtils.clamp(normalizeAngle(worldAng - a.pose.yaw), -0.85, 0.85);
                a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, relYaw, 5, dt);
              } else {
                a.pose.headYaw = THREE.MathUtils.damp(
                  a.pose.headYaw,
                  Math.sin(elapsed * 0.6 + a.seed) * 0.22,
                  4,
                  dt
                );
              }

              a.nodTimer -= dt;
              if (a.nodTimer <= 0) {
                a.nodTimer = 2.2 + Math.abs(Math.sin(elapsed + a.seed)) * 4.2;
                a.nodStrength = 0.72;
              }
              a.nodStrength = Math.max(0, a.nodStrength - dt * 1.4);
              const nodPitch = a.nodStrength > 0 ? Math.sin(a.nodStrength * Math.PI * 3) * 0.14 : 0;
              const laughBob = isLaughing ? Math.sin(elapsed * 11 + a.seed) * 0.08 : 0;

              a.pose.headPitch = THREE.MathUtils.damp(a.pose.headPitch, nodPitch + laughBob, 10, dt);
              a.pose.mouthOpen = THREE.MathUtils.damp(
                a.pose.mouthOpen,
                isLaughing ? 0.25 + Math.abs(Math.sin(elapsed * 10 + a.seed)) * 0.35 : 0.02,
                12,
                dt
              );
              a.pose.smileAmount = THREE.MathUtils.damp(
                a.pose.smileAmount,
                isLaughing ? 0.92 : a.ai.personality.kindness * 0.3,
                8,
                dt
              );
              a.pose.browRaise = THREE.MathUtils.damp(a.pose.browRaise, isLaughing ? 0.45 : 0.05, 6, dt);

              const posturePhase = Math.sin(elapsed * 0.35 + a.seed);
              const relaxedFold = posturePhase > 0.2 ? 0.45 : 0.08;
              a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -0.08, 4, dt);
              a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, relaxedFold, 4, dt);
              a.pose.armOutL = THREE.MathUtils.damp(a.pose.armOutL, 0.03, 4, dt);
            }

            a.pose.armGestureR = THREE.MathUtils.damp(
              a.pose.armGestureR,
              a.appearance.hasCane ? -0.18 : -0.06,
              4,
              dt
            );
            a.pose.elbowBendExtraR = THREE.MathUtils.damp(
              a.pose.elbowBendExtraR,
              a.appearance.hasCane ? 0.22 : 0.18,
              4,
              dt
            );
            a.pose.armOutR = THREE.MathUtils.damp(a.pose.armOutR, 0.04, 4, dt);
            a.pose.torsoTwistOffset = THREE.MathUtils.damp(
              a.pose.torsoTwistOffset,
              Math.sin(elapsed * 0.4 + a.seed) * 0.05,
              4,
              dt
            );
            a.pose.torsoLeanOffset = THREE.MathUtils.damp(
              a.pose.torsoLeanOffset,
              isLaughing ? 0.06 : 0,
              6,
              dt
            );
          }

          if (a.hasNewspaper && !isSpeaker) {
            a.pose.headPitch = THREE.MathUtils.damp(a.pose.headPitch, 0.24, 6, dt);
            a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -0.68, 6, dt);
            a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, -0.68, 6, dt);
            a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.85, 6, dt);
            a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, 0.85, 6, dt);
          }
        } else if (a.elderState === 'waving_peer') {
          a.elderTimer -= dt;
          const partner = this.agents[a.partnerId];
          if (partner) {
            const ang = Math.atan2(partner.pose.x - a.pose.x, partner.pose.z - a.pose.z);
            a.pose.yaw = dampAngle(a.pose.yaw, ang, 6, dt);
          }
          a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 8, dt);
          a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, 0, 6, dt);
          a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0.85, 8, dt);
          a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0.25, 10, dt);
          a.pose.browRaise = THREE.MathUtils.damp(a.pose.browRaise, 0.4, 8, dt);

          const waveSwing = Math.sin(elapsed * 9.0 + a.seed) * 0.22;
          if (a.appearance.hasCane) {
            a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -1.65, 9, dt);
            a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.95, 9, dt);
            a.pose.armOutL = THREE.MathUtils.damp(a.pose.armOutL, 0.35 + waveSwing, 12, dt);
          } else {
            a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, -1.7, 9, dt);
            a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, 0.95, 9, dt);
            a.pose.armOutR = THREE.MathUtils.damp(a.pose.armOutR, 0.35 + waveSwing, 12, dt);
          }

          if (a.elderTimer <= 0) {
            a.elderState = 'in_group';
            a.partnerId = -1;
          }
        } else if (
          a.elderState === 'walking_to_pair' ||
          a.elderState === 'walking_back' ||
          a.elderState === 'short_stroll'
        ) {
          const destX = a.elderState === 'walking_back' ? a.homeX : a.meetX;
          const destZ = a.elderState === 'walking_back' ? a.homeZ : a.meetZ;
          const dx = destX - a.pose.x;
          const dz = destZ - a.pose.z;
          const dist = Math.hypot(dx, dz);

          a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, 0, 7, dt);
          a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, 0, 7, dt);
          a.pose.armOutL = THREE.MathUtils.damp(a.pose.armOutL, 0, 7, dt);
          a.pose.armOutR = THREE.MathUtils.damp(a.pose.armOutR, 0, 7, dt);
          a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0, 7, dt);
          a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, 0, 7, dt);
          a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0, 8, dt);

          if (dist > 0.35) {
            a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 1, 7, dt);
            const speed = a.baseSpeed;
            const step = Math.min(dist, speed * dt);
            const nx = a.pose.x + (dx / dist) * step;
            const nz = a.pose.z + (dz / dist) * step;
            const pushed = this.resolveBuildingPush(nx, nz, 0.72);
            a.pose.x = pushed.x;
            a.pose.z = pushed.z;
            a.pose.y = THREE.MathUtils.damp(
              a.pose.y,
              this.terrain.getHeight(a.pose.x, a.pose.z) + 0.34,
              12,
              dt
            );
            a.pose.yaw = dampAngle(a.pose.yaw, Math.atan2(dx, dz), 7, dt);
            a.pose.gaitPhase += step * a.strideFreq;
          } else {
            if (a.elderState === 'walking_to_pair') {
              a.elderState = 'pair_chatting';
              a.elderTimer = 6.5 + Math.abs(Math.sin(a.seed)) * 3.5;
            } else if (a.elderState === 'short_stroll') {
              a.elderTimer -= dt;
              a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 7, dt);
              a.pose.headYaw = THREE.MathUtils.damp(
                a.pose.headYaw,
                Math.sin(elapsed * 0.8 + a.seed) * 0.45,
                4,
                dt
              );
              if (a.elderTimer <= 4.5) {
                a.elderState = 'walking_back';
              }
            } else {
              // Arrived back at circle -> greet group briefly!
              a.elderState = 'waving_peer';
              a.elderTimer = 2.0;
              a.partnerId = grp.memberIds[(s + 1) % grp.memberIds.length];
            }
          }
        } else if (a.elderState === 'pair_chatting') {
          a.elderTimer -= dt;
          a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 8, dt);
          const partner = this.agents[a.partnerId];
          if (partner) {
            const ang = Math.atan2(partner.pose.x - a.pose.x, partner.pose.z - a.pose.z);
            a.pose.yaw = dampAngle(a.pose.yaw, ang, 7, dt);
          }

          const myTurn = Math.floor(elapsed / 2.6) % 2 === (a.id < a.partnerId ? 0 : 1);
          if (myTurn) {
            const talkWave = Math.abs(Math.sin(elapsed * 8.2 + a.seed));
            a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0.2 + talkWave * 0.75, 16, dt);
            a.pose.armGestureL = THREE.MathUtils.damp(
              a.pose.armGestureL,
              -0.55 - Math.sin(elapsed * 3.5) * 0.25,
              7,
              dt
            );
            a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.72, 7, dt);
          } else {
            a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0.04, 12, dt);
            a.pose.headPitch = THREE.MathUtils.damp(
              a.pose.headPitch,
              Math.sin(elapsed * 2.5 + a.seed) * 0.08,
              6,
              dt
            );
            a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -0.08, 5, dt);
            a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.15, 5, dt);
          }

          if (a.elderTimer <= 0) {
            a.elderState = 'walking_back';
          }
        }
      }
    }
  }

  private releaseBenchIfAny(a: NpcAgent) {
    if (a.claimedBenchIdx >= 0 && this.worldPlaces.benches[a.claimedBenchIdx]) {
      if (this.worldPlaces.benches[a.claimedBenchIdx].occupiedByNpcId === a.id) {
        this.worldPlaces.benches[a.claimedBenchIdx].occupiedByNpcId = -1;
      }
    }
    a.claimedBenchIdx = -1;
    a.pose.sitAmount = 0;
  }

  private assignNewTownDecision(a: NpcAgent, elapsed: number) {
    this.releaseBenchIfAny(a);
    const allProfiles = this.cachedAllProfiles;
    for (let i = 0; i < this.agents.length; i++) {
      this.cachedAllPositions[i].x = this.agents[i].pose.x;
      this.cachedAllPositions[i].z = this.agents[i].pose.z;
    }
    const rngVal = Math.abs(Math.sin(elapsed * 3.17 + a.id * 11.3));
    const decision = chooseTownRoutineDecision(
      a.ai,
      this.simHour,
      this.worldPlaces,
      allProfiles,
      this.cachedAllPositions,
      rngVal,
      this.getSimTotalHours()
    );

    a.ai.activity = decision.activity;
    a.ai.activityLabel = getActivityLabel(decision.activity);
    a.ai.destinationLabel = decision.destinationLabel;
    a.ai.lastDecisionSimHours = this.getSimTotalHours();

    if (decision.activity === 'at_home') {
      a.townState = 'at_home';
      a.stateTimer = decision.durationSeconds;
      a.pose.x = a.homeX;
      a.pose.z = a.homeZ;
      a.directGoalX = null;
      a.directGoalZ = null;
      a.waypoints = [];
      return;
    }

    a.townState = 'walking';
    a.stateTimer = decision.durationSeconds;
    a.directGoalX = decision.targetX;
    a.directGoalZ = decision.targetZ;
    a.directGoalYaw = decision.targetYaw ?? null;

    if (decision.benchIndex !== undefined && this.worldPlaces.benches[decision.benchIndex]) {
      a.claimedBenchIdx = decision.benchIndex;
      this.worldPlaces.benches[decision.benchIndex].occupiedByNpcId = a.id;
    }

    if (this.pathBudgetRemaining > 0) {
      this.pathBudgetRemaining--;
      const startNode = this.nodes[a.toNode] ? a.toNode : this.findNearestNodeId(a.pose.x, a.pose.z);
      const goalNode = this.findNearestNodeId(decision.targetX, decision.targetZ);
      a.waypoints = this.findNodePath(startNode, goalNode);
    } else {
      a.waypoints = [];
    }
  }

  private applyEmotionPoseOverlay(
    a: NpcAgent,
    dt: number,
    elapsed: number,
    allowArmPosture: boolean,
    isArguingOrSpeaking = false
  ) {
    const em = a.ai.emotion;
    const inten = a.ai.emotionIntensity;
    let targetFurrow = 0;
    let targetCross = 0;
    let targetPoint = 0;
    let targetWiden = 0;

    if (em === 'rabbia') {
      targetFurrow = 0.72 + inten * 0.28;
      if (allowArmPosture) {
        if (isArguingOrSpeaking && !a.appearance.hasCane) {
          targetPoint = Math.sin(elapsed * 3.8 + a.seed) > -0.2 ? 0.88 : 0.2;
        } else {
          targetCross = 0.65;
        }
      }
      if (isArguingOrSpeaking) {
        a.pose.headYaw = THREE.MathUtils.damp(
          a.pose.headYaw,
          Math.sin(elapsed * 7.2 + a.seed) * 0.28,
          10,
          dt
        );
      }
      a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0, 10, dt);
    } else if (em === 'frustrazione') {
      targetFurrow = 0.45 + inten * 0.25;
      if (allowArmPosture && !isArguingOrSpeaking && !a.appearance.hasCane) {
        targetCross = 0.8;
      }
      a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0.02, 8, dt);
    } else if (em === 'paura' || em === 'sorpresa') {
      targetWiden = 0.75 + inten * 0.25;
      a.pose.browRaise = THREE.MathUtils.damp(a.pose.browRaise, 0.75, 10, dt);
      a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0.28, 10, dt);
    } else if (em === 'tristezza') {
      a.pose.headPitch = THREE.MathUtils.damp(a.pose.headPitch, 0.22, 5, dt);
      a.pose.torsoLeanOffset = THREE.MathUtils.damp(a.pose.torsoLeanOffset, 0.08, 5, dt);
      a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0, 8, dt);
    } else if (em === 'felicita') {
      a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0.78, 8, dt);
    }

    a.pose.browFurrow = THREE.MathUtils.damp(a.pose.browFurrow ?? 0, targetFurrow, 9, dt);
    a.pose.crossedArms = THREE.MathUtils.damp(a.pose.crossedArms ?? 0, targetCross, 7, dt);
    a.pose.pointingR = THREE.MathUtils.damp(a.pose.pointingR ?? 0, targetPoint, 9, dt);
    a.pose.eyeWiden = THREE.MathUtils.damp(a.pose.eyeWiden ?? 0, targetWiden, 10, dt);
  }

  private advanceTownAgent(
    a: NpcAgent,
    dt: number,
    elapsed: number,
    detailedSim: boolean,
    playerX: number,
    playerZ: number
  ) {
    if (detailedSim) {
      this.updateBlink(a, dt);
    }

    if (a.chatCooldown > 0) a.chatCooldown = Math.max(0, a.chatCooldown - dt);
    if (a.greetWaveTimer > 0) a.greetWaveTimer = Math.max(0, a.greetWaveTimer - dt);

    // Talking directly with the player
    if (a.townState === 'talking_to_player') {
      a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 8, dt);
      a.pose.yaw = dampAngle(a.pose.yaw, Math.atan2(playerX - a.pose.x, playerZ - a.pose.z), 7, dt);
      if (detailedSim) {
        a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, 0, 6, dt);
        const speaking = this.playerSpeakingTimer > 0;
        a.pose.mouthOpen = THREE.MathUtils.damp(
          a.pose.mouthOpen,
          speaking ? 0.25 + Math.abs(Math.sin(elapsed * 9.5 + a.seed)) * 0.68 : 0.03,
          16,
          dt
        );
        a.pose.smileAmount = THREE.MathUtils.damp(
          a.pose.smileAmount,
          a.ai.mood === 'grumpy' ? 0 : a.ai.mood === 'laughing' ? 0.9 : 0.42,
          8,
          dt
        );
        const gestAmp = a.ai.habits.gesticulatesOften ? 1.0 : 0.45;
        a.pose.armGestureL = THREE.MathUtils.damp(
          a.pose.armGestureL,
          speaking ? (-0.48 - Math.sin(elapsed * 3.8) * 0.22) * gestAmp : -0.08,
          7,
          dt
        );
        a.pose.elbowBendExtraL = THREE.MathUtils.damp(
          a.pose.elbowBendExtraL,
          speaking ? 0.68 * gestAmp : 0.16,
          7,
          dt
        );
        this.applyEmotionPoseOverlay(a, dt, elapsed, true, speaking);
      }
      return;
    }

    // Sitting on a real bench
    if (a.townState === 'sitting') {
      a.stateTimer -= dt;
      a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 9, dt);
      a.pose.sitAmount = THREE.MathUtils.damp(a.pose.sitAmount ?? 0, 1, 8, dt);
      if (detailedSim) {
        a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, Math.sin(elapsed * 0.55 + a.seed) * 0.3, 4, dt);
        a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0, 8, dt);
        a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -0.35, 6, dt);
        a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.55, 6, dt);
        a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, a.appearance.hasCane ? -0.18 : -0.35, 6, dt);
        a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, 0.52, 6, dt);
      }
      if (a.stateTimer <= 0) {
        this.releaseBenchIfAny(a);
        this.assignNewTownDecision(a, elapsed);
      }
      return;
    }

    // Resting at home threshold
    if (a.townState === 'at_home') {
      a.stateTimer -= dt;
      a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 8, dt);
      a.pose.sitAmount = THREE.MathUtils.damp(a.pose.sitAmount ?? 0, 0, 8, dt);
      if (a.stateTimer <= 0) {
        this.assignNewTownDecision(a, elapsed);
      }
      return;
    }

    // Chatting with another town NPC
    if (a.townState === 'chatting') {
      a.stateTimer -= dt;
      a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 8, dt);
      a.pose.sitAmount = THREE.MathUtils.damp(a.pose.sitAmount ?? 0, 0, 8, dt);
      const partner = this.agents[a.chatPartnerId];
      if (partner) {
        const ang = Math.atan2(partner.pose.x - a.pose.x, partner.pose.z - a.pose.z);
        a.pose.yaw = dampAngle(a.pose.yaw, ang, 7, dt);
      }

      if (detailedSim) {
        const speaking = Math.floor(a.stateTimer / 2.2) % 2 === (a.id < a.chatPartnerId ? 0 : 1);
        const gestScale = a.ai.habits.gesticulatesOften ? 1.0 : 0.48;
        if (speaking) {
          a.pose.mouthOpen = THREE.MathUtils.damp(
            a.pose.mouthOpen,
            0.2 + Math.abs(Math.sin(a.stateTimer * 9.0)) * 0.7,
            16,
            dt
          );
          a.pose.smileAmount = THREE.MathUtils.damp(
            a.pose.smileAmount,
            a.ai.mood === 'laughing' ? 0.85 : a.ai.mood === 'disagreeing' ? 0.05 : 0.3,
            8,
            dt
          );
          a.pose.armGestureL = THREE.MathUtils.damp(
            a.pose.armGestureL,
            (-0.45 - Math.sin(a.stateTimer * 3.8) * 0.22) * gestScale,
            7,
            dt
          );
          a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.68 * gestScale, 7, dt);
        } else {
          a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0.04, 12, dt);
          a.pose.headPitch = THREE.MathUtils.damp(
            a.pose.headPitch,
            Math.sin(a.stateTimer * 3.0) * 0.09,
            6,
            dt
          );
          a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -0.06, 5, dt);
          a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.14, 5, dt);
        }
        this.applyEmotionPoseOverlay(a, dt, elapsed, true, speaking);
      }

      if (a.stateTimer <= 0) {
        a.chatPartnerId = -1;
        a.chatCooldown = 18;
        this.assignNewTownDecision(a, elapsed);
      }
      return;
    }

    // Pausing (shopping, hanging out in plaza, admiring landmark)
    if (a.townState === 'pausing') {
      a.stateTimer -= dt;
      a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 0, 7.5, dt);
      a.pose.sitAmount = THREE.MathUtils.damp(a.pose.sitAmount ?? 0, 0, 8, dt);
      if (detailedSim) {
        a.pose.headYaw = THREE.MathUtils.damp(
          a.pose.headYaw,
          Math.sin(a.stateTimer * 0.9 + a.seed) * 0.26,
          4,
          dt
        );
        a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0, 8, dt);
        a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, 0, 6, dt);
        a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.08, 6, dt);
        this.applyEmotionPoseOverlay(a, dt, elapsed, true, false);
      }
      if (a.stateTimer <= 0) {
        this.assignNewTownDecision(a, elapsed);
      }
      return;
    }

    // Walking state
    a.pose.sitAmount = THREE.MathUtils.damp(a.pose.sitAmount ?? 0, 0, 9, dt);
    if (detailedSim) {
      a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, 0, 5, dt);
      a.pose.headPitch = THREE.MathUtils.damp(a.pose.headPitch, 0, 5, dt);
      a.pose.mouthOpen = THREE.MathUtils.damp(a.pose.mouthOpen, 0, 8, dt);
      if (a.greetWaveTimer > 0) {
        const waveSwing = Math.sin(elapsed * 9.0 + a.seed) * 0.2;
        a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, -1.55, 9, dt);
        a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0.9, 9, dt);
        a.pose.armOutL = THREE.MathUtils.damp(a.pose.armOutL, 0.3 + waveSwing, 10, dt);
      } else {
        a.pose.armGestureL = THREE.MathUtils.damp(a.pose.armGestureL, 0, 6, dt);
        a.pose.armGestureR = THREE.MathUtils.damp(a.pose.armGestureR, 0, 6, dt);
        a.pose.armOutL = THREE.MathUtils.damp(a.pose.armOutL, 0, 6, dt);
        a.pose.armOutR = THREE.MathUtils.damp(a.pose.armOutR, 0, 6, dt);
        a.pose.elbowBendExtraL = THREE.MathUtils.damp(a.pose.elbowBendExtraL, 0, 6, dt);
        a.pose.elbowBendExtraR = THREE.MathUtils.damp(a.pose.elbowBendExtraR, 0, 6, dt);
      }
      a.pose.torsoTwistOffset = THREE.MathUtils.damp(a.pose.torsoTwistOffset, 0, 6, dt);
      a.pose.torsoLeanOffset = THREE.MathUtils.damp(a.pose.torsoLeanOffset, 0, 6, dt);
      this.applyEmotionPoseOverlay(a, dt, elapsed, false, false);
    }

    // Periodic routine re-evaluation
    a.aiDecisionTimer -= dt;
    if (a.aiDecisionTimer <= 0 && a.waypoints.length === 0 && a.directGoalX === null) {
      a.aiDecisionTimer = 6 + (a.id % 7);
      this.assignNewTownDecision(a, elapsed);
      return;
    }

    // Check if NPC has reached final direct destination (bench, shop, plaza, home)
    if (a.waypoints.length === 0 && a.directGoalX !== null && a.directGoalZ !== null) {
      const gx = a.directGoalX;
      const gz = a.directGoalZ;
      const dx = gx - a.pose.x;
      const dz = gz - a.pose.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 16) {
        if (dist <= 0.65) {
          // Arrived at exact goal!
          if (a.directGoalYaw !== null) {
            a.pose.yaw = a.directGoalYaw;
          }
          a.directGoalX = null;
          a.directGoalZ = null;
          a.directGoalYaw = null;

          if (a.ai.activity === 'going_to_bench') {
            a.pose.x = gx;
            a.pose.z = gz;
            a.townState = 'sitting';
            a.ai.activity = 'sitting_bench';
            a.ai.activityLabel = getActivityLabel('sitting_bench');
            a.stateTimer = 11 + (a.id % 10);
          } else if (a.ai.activity === 'going_to_shop') {
            a.townState = 'pausing';
            a.ai.activity = 'shopping';
            a.ai.activityLabel = getActivityLabel('shopping');
            a.stateTimer = 6 + (a.id % 6);
            a.ai.needs.hunger = Math.min(100, a.ai.needs.hunger + 18);
            if (a.id % 4 === 0) {
              recordMemory(a.ai, this.getSimTotalHours(), null, undefined, `Sosta a ${a.ai.destinationLabel}`, 'positive');
            }
          } else if (a.ai.activity === 'going_home') {
            a.townState = 'at_home';
            a.ai.activity = 'at_home';
            a.ai.activityLabel = getActivityLabel('at_home');
            a.stateTimer = getTimeOfDayPhase(this.simHour) === 'notte' ? 40 : 12;
          } else {
            a.townState = 'pausing';
            a.ai.activity = a.ai.activity === 'going_to_plaza' ? 'hanging_out_plaza' : a.ai.activity;
            a.ai.activityLabel = getActivityLabel(a.ai.activity);
            a.stateTimer = 6 + (a.id % 8);
          }
          return;
        }

        // Direct final approach
        a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 1, 8, dt);
        const step = Math.min(dist, a.currentSpeed * dt);
        const nx = a.pose.x + (dx / dist) * step;
        const nz = a.pose.z + (dz / dist) * step;
        const pushed = this.resolveBuildingPush(nx, nz, 0.65);
        a.pose.x = pushed.x;
        a.pose.z = pushed.z;
        a.pose.y = THREE.MathUtils.damp(a.pose.y, this.terrain.getHeight(a.pose.x, a.pose.z) + 0.32, 12, dt);
        a.pose.yaw = dampAngle(a.pose.yaw, Math.atan2(dx, dz), 8, dt);
        a.pose.gaitPhase += step * a.strideFreq;
        return;
      }
    }

    a.stateTimer -= dt;
    if (a.stateTimer <= 0 && a.waypoints.length === 0 && a.directGoalX === null) {
      const node = this.nodes[a.toNode];
      const pauseChance = node?.isPlaza ? 0.55 : 0.3;
      const roll = Math.abs(Math.sin(a.pose.gaitPhase * 3.17 + a.id));
      if (roll < pauseChance) {
        a.townState = 'pausing';
        a.stateTimer = 2.5 + roll * 5.0;
        return;
      }
      this.assignNewTownDecision(a, elapsed);
      return;
    }

    a.pose.walkBlend = THREE.MathUtils.damp(a.pose.walkBlend, 1, 8.0, dt);

    const fn = this.nodes[a.fromNode];
    const tn = this.nodes[a.toNode];
    if (!fn || !tn) return;
    const edge = fn.edges[a.edgeIndex];
    if (!edge) return;

    const stepDist = a.currentSpeed * a.pose.walkBlend * dt;
    a.progress += stepDist / Math.max(1.0, a.edgeLength);
    a.pose.gaitPhase += stepDist * a.strideFreq;

    if (a.progress >= 1.0) {
      const overshoot = (a.progress - 1.0) * a.edgeLength;
      const currentNode = this.nodes[a.toNode];
      const edges = currentNode.edges;
      if (edges.length > 0) {
        let chosenIdx = -1;

        // Follow A* planned street waypoint if available!
        while (a.waypoints.length > 0 && a.waypoints[0] === currentNode.id) {
          a.waypoints.shift();
        }
        if (a.waypoints.length > 0) {
          const nextTargetNodeId = a.waypoints[0];
          const wpEdgeIdx = edges.findIndex((e) => e.to === nextTargetNodeId);
          if (wpEdgeIdx !== -1) {
            chosenIdx = wpEdgeIdx;
            a.waypoints.shift();
          } else {
            a.waypoints = [];
          }
        }

        if (chosenIdx === -1) {
          let lastValidIdx = 0;
          if (edges.length > 1) {
            let totalW = 0;
            const prevDx = currentNode.x - fn.x;
            const prevDz = currentNode.z - fn.z;
            const prevLen = Math.hypot(prevDx, prevDz) || 1;

            for (let e = 0; e < edges.length; e++) {
              if (edges[e].to === a.fromNode) continue;
              lastValidIdx = e;
              const nextN = this.nodes[edges[e].to];
              const ndx = nextN.x - currentNode.x;
              const ndz = nextN.z - currentNode.z;
              const nLen = Math.hypot(ndx, ndz) || 1;
              const dot = (prevDx * ndx + prevDz * ndz) / (prevLen * nLen);
              const dirBonus = dot > 0.35 ? 1.45 : dot > -0.35 ? 1.0 : 0.55;
              totalW += edges[e].weight * dirBonus;
            }

            let pick = ((Math.sin(a.pose.gaitPhase * 12.7 + a.id * 5.3) + 1) * 0.5) * totalW;
            for (let e = 0; e < edges.length; e++) {
              if (edges[e].to === a.fromNode) continue;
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
        }

        const nextEdge = edges[chosenIdx];
        a.fromNode = currentNode.id;
        a.toNode = nextEdge.to;
        a.edgeIndex = chosenIdx;
        a.edgeLength = nextEdge.length;
        a.progress = Math.min(0.45, overshoot / Math.max(1.0, nextEdge.length));
      } else {
        const tmp = a.fromNode;
        a.fromNode = a.toNode;
        a.toNode = tmp;
        a.progress = 0;
      }
    }

    const nFrom = this.nodes[a.fromNode];
    const nTo = this.nodes[a.toNode];
    const curEdge = nFrom.edges[a.edgeIndex];
    if (!curEdge) return;

    const pt = this.computeWalkPoint(nFrom, nTo, curEdge, a.progress, a.lateralSide, a.lateralFrac);
    a.targetX = pt.x;
    a.targetZ = pt.z;

    if (detailedSim) {
      const desiredX = a.targetX + a.avoidOffsetX;
      const desiredZ = a.targetZ + a.avoidOffsetZ;
      const pushed = this.resolveBuildingPush(desiredX, desiredZ, 0.72);

      const moveDx = pushed.x - a.pose.x;
      const moveDz = pushed.z - a.pose.z;
      if (Math.hypot(moveDx, moveDz) > 0.002) {
        a.pose.yaw = dampAngle(a.pose.yaw, Math.atan2(moveDx, moveDz), 9.0, dt);
      }

      a.pose.x = THREE.MathUtils.damp(a.pose.x, pushed.x, 10, dt);
      a.pose.z = THREE.MathUtils.damp(a.pose.z, pushed.z, 10, dt);
      a.avoidOffsetX = THREE.MathUtils.damp(a.avoidOffsetX, 0, 4.5, dt);
      a.avoidOffsetZ = THREE.MathUtils.damp(a.avoidOffsetZ, 0, 4.5, dt);
    } else {
      const moveDx = a.targetX - a.pose.x;
      const moveDz = a.targetZ - a.pose.z;
      if (moveDx * moveDx + moveDz * moveDz > 0.001) {
        a.pose.yaw = Math.atan2(moveDx, moveDz);
      }
      a.pose.x = a.targetX;
      a.pose.z = a.targetZ;
    }

    const targetY = this.getWalkGroundY(a.pose.x, a.pose.z, curEdge, a.progress);
    a.pose.y = detailedSim ? THREE.MathUtils.damp(a.pose.y, targetY, 14, dt) : targetY;
  }

  private applyPeerSeparationAndSocial(
    nearTown: NpcAgent[],
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number
  ) {
    if (nearTown.length < 2) return;
    for (const bucket of this.npcGrid.values()) bucket.length = 0;

    const sepCell = 3;
    for (const a of nearTown) {
      const gx = Math.floor(a.pose.x / sepCell);
      const gz = Math.floor(a.pose.z / sepCell);
      const key = ((gx + 512) << 11) | (gz + 512);
      let b = this.npcGrid.get(key);
      if (!b) {
        b = [];
        this.npcGrid.set(key, b);
      }
      b.push(a);
    }

    const minDist = 0.94;
    const minDistSq = minDist * minDist;
    const simHours = this.getSimTotalHours();
    const allProfiles = this.cachedAllProfiles;

    for (const a of nearTown) {
      if (a.townState !== 'walking') continue;
      const gx = Math.floor(a.pose.x / sepCell);
      const gz = Math.floor(a.pose.z / sepCell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = this.npcGrid.get(((gx + ox + 512) << 11) | (gz + oz + 512));
          if (!bucket) continue;
          for (const b of bucket) {
            if (b.id === a.id) continue;
            const dx = a.pose.x - b.pose.x;
            const dz = a.pose.z - b.pose.z;
            const dSq = dx * dx + dz * dz;

            // Check avoidance if negative interaction occurred recently
            if (dSq < 12 && (isAvoidingNpc(a.ai, b.id, simHours) || isAvoidingNpc(b.ai, a.id, simHours))) {
              const d = Math.sqrt(dSq) || 0.1;
              a.avoidOffsetX = THREE.MathUtils.clamp(a.avoidOffsetX + (dx / d) * 1.4 * dt, -1.6, 1.6);
              a.avoidOffsetZ = THREE.MathUtils.clamp(a.avoidOffsetZ + (dz / d) * 1.4 * dt, -1.6, 1.6);
              continue;
            }

            // Familiar greeting or contextual conversation based on personality & relationship
            const rel = a.ai.relationships[b.id];
            const knowsWell = rel && rel.familiarity >= 25;
            const chatThreshold =
              knowsWell
                ? 0.58 - a.ai.personality.sociability * 0.25
                : 0.9 - a.ai.personality.extraversion * 0.2;

            if (
              a.id < b.id &&
              b.townState === 'walking' &&
              a.chatCooldown <= 0 &&
              b.chatCooldown <= 0 &&
              dSq > 0.7 &&
              dSq < 5.8 &&
              Math.abs(Math.sin(elapsed * 7.3 + a.id)) > chatThreshold
            ) {
              const dur = 4.8 + a.ai.personality.sociability * 4.0;
              a.townState = 'chatting';
              b.townState = 'chatting';
              a.ai.activity = 'chatting';
              b.ai.activity = 'chatting';
              a.ai.activityLabel = `Conversa con ${b.ai.identity.firstName}`;
              b.ai.activityLabel = `Conversa con ${a.ai.identity.firstName}`;
              a.stateTimer = dur;
              b.stateTimer = dur;
              a.chatPartnerId = b.id;
              b.chatPartnerId = a.id;
              if (knowsWell) {
                a.greetWaveTimer = 1.6;
                b.greetWaveTimer = 1.6;
              }

              const topic = pickContextualTopic(a.ai, b.ai, this.simHour, elapsed + a.id);
              const isGrumpyClash =
                a.ai.personality.kindness < 0.36 && b.ai.personality.kindness < 0.42;
              const outcome: 'positive' | 'neutral' | 'negative' = isGrumpyClash
                ? 'negative'
                : a.ai.personality.kindness >= 0.45
                ? 'positive'
                : 'neutral';

              if (outcome === 'negative') {
                triggerNpcEmotion(a.ai, 'rabbia', 0.85, 11);
                triggerNpcEmotion(b.ai, 'frustrazione', 0.78, 11);
                a.ai.activityLabel = `Discute animatamente con ${b.ai.identity.firstName}`;
                b.ai.activityLabel = `Discute animatamente con ${a.ai.identity.firstName}`;
              } else if (outcome === 'positive' && a.ai.personality.kindness >= 0.6) {
                triggerNpcEmotion(a.ai, 'felicita', 0.55, 9);
                triggerNpcEmotion(b.ai, 'felicita', 0.5, 9);
              }

              const line = generateAmbientLine(
                a.ai,
                b.ai,
                topic,
                this.simHour,
                knowsWell ? 'greet' : outcome === 'negative' ? 'disagree' : 'open',
                allProfiles,
                elapsed + a.id,
                this.languageMode
              );

              updateNpcRelationship(
                a.ai,
                b.ai,
                simHours,
                topic,
                outcome,
                outcome === 'negative'
                  ? `Discussione accesa con ${b.ai.identity.firstName}`
                  : knowsWell
                  ? `Chiacchierata su ${topic} con ${b.ai.identity.firstName}`
                  : undefined
              );

              if (Math.hypot(a.pose.x - playerX, a.pose.z - playerZ) < 20) {
                this.emitAmbientSpeech({
                  speakerId: a.id,
                  speakerName: a.ai.identity.fullName,
                  listenerId: b.id,
                  listenerName: b.ai.identity.fullName,
                  topic,
                  line: line.text,
                  mood: line.mood,
                  emotion: a.ai.emotion,
                  language: line.language,
                  placeName: a.ai.destinationLabel,
                  x: a.pose.x,
                  z: a.pose.z,
                  timestampMs: Date.now(),
                });
              }
              break;
            }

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

  private updatePlayerAwareness(
    dt: number,
    elapsed: number,
    playerX: number,
    playerZ: number,
    isGroundView: boolean
  ) {
    if (this.playerSpeakingTimer > 0) {
      this.playerSpeakingTimer = Math.max(0, this.playerSpeakingTimer - dt);
    }

    // Auto-interrupt active player conversation if player walks too far away (> 12m)
    if (this.activePlayerChatNpcId >= 0) {
      const chatNpc = this.agents[this.activePlayerChatNpcId];
      if (!chatNpc || Math.hypot(chatNpc.pose.x - playerX, chatNpc.pose.z - playerZ) > 12.5) {
        this.endPlayerConversation();
        this.aiCallbacks.onPlayerChatAutoEnded?.();
      }
    }

    if (!isGroundView) return;

    const simHours = this.getSimTotalHours();
    for (const a of this.agents) {
      if (a.id === this.activePlayerChatNpcId) continue;
      const dx = playerX - a.pose.x;
      const dz = playerZ - a.pose.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 49) continue; // > 7m

      const d = Math.sqrt(dSq);
      // Glance toward passing player
      const worldAng = Math.atan2(dx, dz);
      const relYaw = THREE.MathUtils.clamp(normalizeAngle(worldAng - a.pose.yaw), -0.9, 0.9);
      a.pose.headYaw = THREE.MathUtils.damp(a.pose.headYaw, relYaw, 5, dt);

      if (isAvoidingNpc(a.ai, -1, simHours) && d < 3.5 && a.role === 'town' && a.townState === 'walking') {
        a.avoidOffsetX = THREE.MathUtils.clamp(a.avoidOffsetX - (dx / (d || 1)) * 1.8 * dt, -1.6, 1.6);
        a.avoidOffsetZ = THREE.MathUtils.clamp(a.avoidOffsetZ - (dz / (d || 1)) * 1.8 * dt, -1.6, 1.6);
      }

      // Trigger greeting / proximity reaction once every 24s per NPC
      if (d < 4.6 && elapsed - a.lastPlayerGreetAt > 24 && a.townState !== 'at_home') {
        a.lastPlayerGreetAt = elapsed;
        if (a.ai.personality.kindness >= 0.45 && a.ai.playerRelation.affinity >= -15) {
          a.greetWaveTimer = 1.8;
          a.pose.smileAmount = THREE.MathUtils.damp(a.pose.smileAmount, 0.75, 10, dt);
        }
        const greet = generatePlayerProximityGreeting(
          a.ai,
          this.simHour,
          elapsed + a.id,
          simHours,
          this.languageMode
        );
        this.aiCallbacks.onPlayerGreeting?.({
          speakerId: a.id,
          speakerName: a.ai.identity.nickname || a.ai.identity.fullName,
          listenerId: -1,
          topic: 'quotidiano',
          line: greet.text,
          mood: greet.mood,
          emotion: a.ai.emotion,
          language: greet.language,
          placeName: a.ai.destinationLabel,
          x: a.pose.x,
          z: a.pose.z,
          timestampMs: Date.now(),
        });
      }
    }
  }

  public setLanguageMode(mode: LanguageMode) {
    this.languageMode = mode;
  }

  public getLanguageMode(): LanguageMode {
    return this.languageMode;
  }

  public getActivePedestrianPositions(): Array<{ id: number; x: number; z: number }> {
    this.activePosOut.length = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.townState === 'at_home') continue;
      const slot = this.activePosPool[i];
      slot.x = a.pose.x;
      slot.z = a.pose.z;
      this.activePosOut.push(slot);
    }
    return this.activePosOut;
  }

  public reportPlayerMovement(
    playerX: number,
    playerZ: number,
    playerSpeed: number,
    elapsed: number
  ) {
    if (playerSpeed < 4.5 || this.activePlayerChatNpcId >= 0) return;
    const simHours = this.getSimTotalHours();

    for (const a of this.agents) {
      if (a.townState === 'at_home' || a.townState === 'sitting') continue;
      const dx = a.pose.x - playerX;
      const dz = a.pose.z - playerZ;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1.15 * 1.15) continue;

      const lastAt = this.lastBumpReactAt.get(a.id) ?? -99;
      if (elapsed - lastAt < 14) continue;
      this.lastBumpReactAt.set(a.id, elapsed);

      const line = generateTrafficOrBumpLine(a.ai, 'player_bump', this.languageMode, elapsed + a.id);
      triggerNpcEmotion(a.ai, line.emotion, 0.85, 11);
      updatePlayerRelationship(
        a.ai,
        simHours,
        -6,
        2,
        'persone',
        'Urto per strada con il visitatore'
      );

      const d = Math.sqrt(dSq) || 0.2;
      if (a.role === 'town' && a.townState === 'walking') {
        a.avoidOffsetX = THREE.MathUtils.clamp((dx / d) * 1.4, -1.6, 1.6);
        a.avoidOffsetZ = THREE.MathUtils.clamp((dz / d) * 1.4, -1.6, 1.6);
        a.townState = 'pausing';
        a.stateTimer = 2.6;
        a.pose.yaw = Math.atan2(playerX - a.pose.x, playerZ - a.pose.z);
      }

      this.aiCallbacks.onPlayerGreeting?.({
        speakerId: a.id,
        speakerName: a.ai.identity.nickname || a.ai.identity.fullName,
        listenerId: -1,
        topic: 'persone',
        line: line.text,
        mood: line.mood,
        emotion: a.ai.emotion,
        language: line.language,
        placeName: a.ai.destinationLabel,
        x: a.pose.x,
        z: a.pose.z,
        timestampMs: Date.now(),
      });
      break;
    }
  }

  public notifyTrafficEvent(
    kind: 'driver_horn' | 'driver_angry' | 'pedestrian_near_miss',
    x: number,
    z: number,
    nearPedestrianId: number | undefined,
    playerX: number,
    playerZ: number,
    elapsed: number
  ) {
    const now = Date.now();
    if (now - this.lastTrafficReactMs < 3500) return;

    let reactor: NpcAgent | undefined =
      nearPedestrianId !== undefined ? this.agents[nearPedestrianId] : undefined;
    if (!reactor) {
      let bestD = 7.5;
      for (const a of this.agents) {
        if (a.townState === 'at_home') continue;
        const d = Math.hypot(a.pose.x - x, a.pose.z - z);
        if (d < bestD) {
          bestD = d;
          reactor = a;
        }
      }
    }

    if (reactor) {
      const line = generateTrafficOrBumpLine(
        reactor.ai,
        kind === 'pedestrian_near_miss' ? 'car_close' : 'driver_stuck',
        this.languageMode,
        elapsed + reactor.id
      );
      triggerNpcEmotion(reactor.ai, line.emotion, 0.85, 11);
      if (reactor.role === 'town' && reactor.townState === 'walking') {
        reactor.townState = 'pausing';
        reactor.stateTimer = 2.8;
        reactor.pose.yaw = Math.atan2(x - reactor.pose.x, z - reactor.pose.z);
      }
      if (Math.hypot(reactor.pose.x - playerX, reactor.pose.z - playerZ) < 28) {
        this.lastTrafficReactMs = now;
        this.emitAmbientSpeech({
          speakerId: reactor.id,
          speakerName: reactor.ai.identity.nickname || reactor.ai.identity.fullName,
          listenerId: null,
          topic: 'paese',
          line: line.text,
          mood: line.mood,
          emotion: reactor.ai.emotion,
          language: line.language,
          placeName: 'Strada di Riesi',
          x: reactor.pose.x,
          z: reactor.pose.z,
          timestampMs: now,
        });
      }
      return;
    }

    // Driver inside car complaining if player is close by
    if (Math.hypot(x - playerX, z - playerZ) < 24) {
      this.lastTrafficReactMs = now;
      const sampleDriver = this.agents[Math.floor(elapsed) % this.agents.length];
      if (!sampleDriver) return;
      const line = generateTrafficOrBumpLine(sampleDriver.ai, 'driver_stuck', this.languageMode, elapsed);
      this.emitAmbientSpeech({
        speakerId: -2,
        speakerName: 'Automobilista di passaggio',
        listenerId: null,
        topic: 'paese',
        line: line.text,
        mood: line.mood,
        emotion: 'frustrazione',
        language: line.language,
        placeName: 'Traffico a Riesi',
        x,
        z,
        timestampMs: now,
      });
    }
  }

  public setSimHour(hour: number, wrappedDayDelta = 0) {
    const prevPhase = this.lastPhase;
    this.simHour = ((hour % 24) + 24) % 24;
    if (wrappedDayDelta > 0) this.simDay += wrappedDayDelta;
    this.lastPhase = getTimeOfDayPhase(this.simHour);

    // When time-of-day phase shifts (e.g. slider moved to Night or Morning), stagger routine re-decisions
    if (prevPhase !== this.lastPhase) {
      for (let i = 0; i < this.agents.length; i++) {
        const a = this.agents[i];
        if (a.role === 'town' && a.townState !== 'talking_to_player') {
          a.aiDecisionTimer = 0.2 + (i % 10) * 0.25;
          if (a.townState === 'at_home' && this.lastPhase !== 'notte') {
            a.stateTimer = Math.min(a.stateTimer, 1.5);
          } else if (this.lastPhase === 'notte' && a.townState !== 'at_home') {
            a.stateTimer = Math.min(a.stateTimer, 2.0);
          }
        }
      }
    }
  }

  public update(delta: number, elapsed: number, camera: THREE.Camera) {
    if (this.agents.length === 0) return;
    const dt = Math.min(delta, 0.1);
    this.pathBudgetRemaining = 3;

    // Update needs & emotion decay for all 200 NPCs every 1.0s without per-frame overhead
    this.needsTimer += dt;
    if (this.needsTimer >= 1.0) {
      const nDt = this.needsTimer;
      this.needsTimer = 0;
      for (let i = 0; i < this.agents.length; i++) {
        updateNpcNeeds(this.agents[i].ai, nDt, this.simHour);
        updateNpcEmotion(this.agents[i].ai, nDt);
      }
    }

    // Periodic non-blocking autosave every 20 seconds (deferred off render frame)
    this.autosaveTimer += dt;
    if (this.autosaveTimer >= 20) {
      this.autosaveTimer = 0;
      const runSave = () => {
        if (this.agents.length === 0) return;
        saveWorldAiState(this.cachedAllProfiles, this.simHour, this.simDay);
      };
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
          runSave,
          { timeout: 1500 }
        );
      } else {
        setTimeout(runSave, 0);
      }
    }

    // Update camera frustum for true frustum culling
    camera.updateMatrixWorld();
    _projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMat);

    const camPos = camera.position;
    const camGround = this.terrain.getHeight(camPos.x, camPos.z);
    const camAlt = Math.max(0, camPos.y - camGround);
    const isGroundView = camAlt < 12;

    const lod0Dist = camAlt > 85 ? 40 : 56;
    const lod1Dist = camAlt > 110 ? 115 : 140;
    const lod2Dist = camAlt > 160 ? 430 : 350;
    const lod0DistSq = lod0Dist * lod0Dist;
    const lod1DistSq = lod1Dist * lod1Dist;
    const lod2DistSq = lod2Dist * lod2Dist;

    const pg = this.osm.piazzaGaribaldiCenter;
    const distToPiazzaSq = (camPos.x - pg.x) ** 2 + (camPos.z - pg.z) ** 2;
    const playerNearPiazza = distToPiazzaSq < lod1DistSq && isGroundView;
    if (distToPiazzaSq < lod1DistSq || this.farBatchOffset === 0) {
      const groupDt = distToPiazzaSq < lod1DistSq ? dt : Math.min(dt * 6, 0.45);
      this.updateElderConversations(groupDt, elapsed, camPos.x, camPos.z, playerNearPiazza);
    }

    const lod0List = this.lod0List;
    const lod1List = this.lod1List;
    const lod2List = this.lod2List;
    const nearTownForSocial = this.nearTownForSocial;
    lod0List.length = 0;
    lod1List.length = 0;
    lod2List.length = 0;
    nearTownForSocial.length = 0;

    const midSlice = this.midBatchOffset;
    const farSlice = this.farBatchOffset;
    this.midBatchOffset = (this.midBatchOffset + 1) % 2;
    this.farBatchOffset = (this.farBatchOffset + 1) % 6;

    let culledCount = 0;

    this.rig.beginFrame();

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const dx = a.pose.x - camPos.x;
      const dz = a.pose.z - camPos.z;
      const dSq = dx * dx + dz * dz;

      if (a.role === 'town') {
        if (dSq <= lod1DistSq) {
          a.accumDt = 0;
          this.advanceTownAgent(a, dt, elapsed, dSq <= lod0DistSq, camPos.x, camPos.z);
          if (dSq <= lod0DistSq) nearTownForSocial.push(a);
        } else if (dSq <= lod2DistSq) {
          a.accumDt += dt;
          if (i % 2 === midSlice) {
            this.advanceTownAgent(a, Math.min(a.accumDt, 0.25), elapsed, false, camPos.x, camPos.z);
            a.accumDt = 0;
          }
        } else {
          a.accumDt += dt;
          if (i % 6 === farSlice) {
            this.advanceTownAgent(a, Math.min(a.accumDt, 0.5), elapsed, false, camPos.x, camPos.z);
            a.accumDt = 0;
          }
        }
      }

      if (dSq > lod2DistSq) {
        culledCount++;
        continue;
      }

      if (dSq > 16) {
        _cullSphere.center.set(a.pose.x, a.pose.y + 0.9, a.pose.z);
        _cullSphere.radius = 1.4;
        if (!_frustum.intersectsSphere(_cullSphere)) {
          culledCount++;
          continue;
        }
      }

      if (dSq <= lod0DistSq) {
        lod0List.push(a);
      } else if (dSq <= lod1DistSq) {
        lod1List.push(a);
      } else {
        lod2List.push(a);
      }
    }

    this.applyPeerSeparationAndSocial(nearTownForSocial, dt, elapsed, camPos.x, camPos.z);
    this.updatePlayerAwareness(dt, elapsed, camPos.x, camPos.z, isGroundView);

    for (let i = 0; i < lod0List.length; i++) {
      const a = lod0List[i];
      this.rig.pushArticulated(a.appearance, a.pose, elapsed, a.seed, true);
    }
    for (let i = 0; i < lod1List.length; i++) {
      const a = lod1List[i];
      this.rig.pushArticulated(a.appearance, a.pose, elapsed, a.seed, false);
    }
    for (let i = 0; i < lod2List.length; i++) {
      const a = lod2List[i];
      this.rig.pushFarSilhouette(a.appearance, a.pose);
    }

    this.rig.commitFrame();

    this.lastRigCounts = {
      lod0: lod0List.length,
      lod1: lod1List.length,
      lod2: lod2List.length,
      culled: culledCount,
    };
  }

  public findNearestInteractableNpc(
    px: number,
    pz: number,
    maxDist = 8.0
  ): NearbyNpcInfo | null {
    let best: NpcAgent | null = null;
    let bestDist = maxDist;
    for (const a of this.agents) {
      const d = Math.hypot(a.pose.x - px, a.pose.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = a;
      }
    }
    if (!best) return null;
    return {
      id: best.id,
      fullName: best.ai.identity.fullName,
      nickname: best.ai.identity.nickname,
      occupation: best.ai.identity.occupation,
      age: best.ai.identity.age,
      role: best.role,
      distance: bestDist,
      activity: best.ai.activity,
      activityLabel: best.ai.activityLabel,
      destinationLabel: best.ai.destinationLabel,
      personalityLabels: best.ai.personalityLabels,
      personality: { ...best.ai.personality },
      needs: { ...best.ai.needs },
      playerRelation: { ...best.ai.playerRelation },
      mood: best.ai.mood,
      emotion: best.ai.emotion,
      emotionIntensity: best.ai.emotionIntensity,
      portrait: best.ai.portrait ?? toPortraitAppearance(best.appearance),
    };
  }

  public pickNpcAtRay(ray: THREE.Ray, maxDist = 22): number | null {
    let bestId: number | null = null;
    let bestRayDist = maxDist;
    const center = new THREE.Vector3();
    for (const a of this.agents) {
      const camDist = ray.origin.distanceTo(center.set(a.pose.x, a.pose.y + 0.95, a.pose.z));
      if (camDist > maxDist) continue;
      const d = ray.distanceToPoint(center);
      if (d < 0.72 && camDist < bestRayDist) {
        bestRayDist = camDist;
        bestId = a.id;
      }
    }
    return bestId;
  }

  public startPlayerConversation(npcId: number): NpcAiProfile | null {
    const target = this.agents[npcId];
    if (!target) return null;

    if (this.activePlayerChatNpcId >= 0 && this.activePlayerChatNpcId !== npcId) {
      this.endPlayerConversation();
    }

    this.activePlayerChatNpcId = npcId;
    this.playerSpeakingTimer = 2.6;

    if (target.role === 'piazza_elder') {
      target.elderState = 'talking_to_player';
    } else {
      this.releaseBenchIfAny(target);
      target.townState = 'talking_to_player';
    }
    target.ai.activity = 'talking_to_player';
    target.ai.activityLabel = 'Parla con te';
    if (!target.ai.portrait) {
      target.ai.portrait = toPortraitAppearance(target.appearance);
    }
    return target.ai;
  }

  public notifyPlayerReplyApplied(
    npcId: number,
    affinityDelta: number,
    familiarityDelta: number,
    topic: ConversationTopic,
    mood: NpcAiProfile['mood'],
    memorySummary?: string,
    emotion?: NpcEmotion,
    playerMemoryPatch?: PlayerMemoryPatch
  ) {
    const a = this.agents[npcId];
    if (!a) return;
    a.ai.mood = mood;
    if (emotion) {
      triggerNpcEmotion(
        a.ai,
        emotion,
        emotion === 'calma' ? 0.25 : 0.76,
        emotion === 'calma' ? 10 : 18
      );
    }
    if (playerMemoryPatch) {
      recordPlayerMemoryUpdate(a.ai, {
        ...playerMemoryPatch,
        simHours: this.getSimTotalHours(),
      });
    }
    this.playerSpeakingTimer = 2.8;
    updatePlayerRelationship(
      a.ai,
      this.getSimTotalHours(),
      affinityDelta,
      familiarityDelta,
      topic,
      memorySummary
    );
    saveWorldAiState(
      this.agents.map((ag) => ag.ai),
      this.simHour,
      this.simDay
    );
  }

  public endPlayerConversation() {
    if (this.activePlayerChatNpcId < 0) return;
    const a = this.agents[this.activePlayerChatNpcId];
    this.activePlayerChatNpcId = -1;
    this.playerSpeakingTimer = 0;
    if (!a) return;

    if (a.role === 'piazza_elder') {
      a.elderState = 'walking_back';
      a.ai.activity = 'hanging_out_plaza';
      a.ai.activityLabel = getActivityLabel('hanging_out_plaza');
    } else {
      a.townState = 'walking';
      a.stateTimer = 8;
      a.aiDecisionTimer = 1.0;
      a.ai.activity = 'strolling';
      a.ai.activityLabel = getActivityLabel('strolling');
    }
    saveWorldAiState(
      this.agents.map((ag) => ag.ai),
      this.simHour,
      this.simDay
    );
  }

  public getNpcProfile(npcId: number): NpcAiProfile | null {
    return this.agents[npcId]?.ai ?? null;
  }

  public getAllNpcProfiles(): NpcAiProfile[] {
    return this.agents.map((a) => a.ai);
  }

  public getNpcWorldPosition(npcId: number): { x: number; y: number; z: number } | null {
    const a = this.agents[npcId];
    if (!a) return null;
    return { x: a.pose.x, y: a.pose.y, z: a.pose.z };
  }

  public getNpcTransform(npcId: number): { x: number; y: number; z: number; yaw: number } | null {
    const a = this.agents[npcId];
    if (!a) return null;
    return { x: a.pose.x, y: a.pose.y, z: a.pose.z, yaw: a.pose.yaw };
  }

  public getWorldPlacesSnapshot(): WorldPlaces {
    return this.worldPlaces;
  }

  public getTownAiOverview(): TownAiOverview {
    const counts = {
      walking: 0,
      chatting: 0,
      sitting: 0,
      shopping: 0,
      plazaOrLandmark: 0,
      atHome: 0,
      goingHome: 0,
    };
    const emotionCounts: Record<NpcEmotion, number> = {
      calma: 0,
      felicita: 0,
      tristezza: 0,
      rabbia: 0,
      paura: 0,
      sorpresa: 0,
      frustrazione: 0,
    };

    for (const a of this.agents) {
      const act = a.ai.activity;
      if (act === 'chatting' || act === 'talking_to_player') counts.chatting++;
      else if (act === 'sitting_bench') counts.sitting++;
      else if (act === 'shopping') counts.shopping++;
      else if (act === 'at_home') counts.atHome++;
      else if (act === 'going_home') counts.goingHome++;
      else if (act === 'hanging_out_plaza' || act === 'visiting_landmark') counts.plazaOrLandmark++;
      else counts.walking++;
      emotionCounts[a.ai.emotion]++;
    }

    return {
      simHour: this.simHour,
      simDay: this.simDay,
      phase: getTimeOfDayPhase(this.simHour),
      totalNpcs: this.agents.length,
      countsByActivity: counts,
      emotionCounts,
      eldersInPiazza: this.agents.filter((a) => a.role === 'piazza_elder').length,
    };
  }

  public getNpcSnapshots(): NpcSnapshotSummary[] {
    const simHours = this.getSimTotalHours();
    return this.agents.map((a) => {
      const rels = Object.values(a.ai.relationships);
      const friends = rels.filter((r) => r.affinity >= 25 && r.familiarity >= 30);
      const acquaintances = rels.filter((r) => r.familiarity >= 15);
      const avoiding = rels.filter((r) => r.avoidUntilSimHours > simHours || r.affinity < -30);
      const topFriends = [...rels]
        .sort((x, y) => y.affinity - x.affinity)
        .slice(0, 4)
        .map((r) => ({
          id: r.targetId,
          name:
            this.agents[r.targetId]?.ai.identity.nickname ||
            this.agents[r.targetId]?.ai.identity.fullName ||
            `NPC #${r.targetId}`,
          affinity: r.affinity,
          familiarity: r.familiarity,
        }));

      return {
        id: a.id,
        fullName: a.ai.identity.fullName,
        nickname: a.ai.identity.nickname,
        age: a.ai.identity.age,
        gender: a.appearance.gender,
        occupation: a.ai.identity.occupation,
        role: a.role,
        elderGroupId: a.elderGroupId,
        personality: { ...a.ai.personality },
        facets: { ...a.ai.facets },
        personalityLabels: [...a.ai.personalityLabels],
        backstory: { ...a.ai.backstory, hobbies: [...a.ai.backstory.hobbies] },
        habits: { ...a.ai.habits, favoriteTopics: [...a.ai.habits.favoriteTopics] },
        needs: { ...a.ai.needs },
        activity: a.ai.activity,
        activityLabel: a.ai.activityLabel,
        destinationLabel: a.ai.destinationLabel,
        mood: a.ai.mood,
        emotion: a.ai.emotion,
        emotionIntensity: a.ai.emotionIntensity,
        friendCount: friends.length,
        acquaintanceCount: acquaintances.length,
        avoidingCount: avoiding.length,
        topFriends,
        memories: a.ai.memories.slice().reverse(),
        playerRelation: { ...a.ai.playerRelation },
        playerMemory: {
          ...a.ai.playerMemory,
          playerInterests: [...a.ai.playerMemory.playerInterests],
          promises: [...a.ai.playerMemory.promises],
          factsLearned: [...a.ai.playerMemory.factsLearned],
          topicsDiscussed: [...a.ai.playerMemory.topicsDiscussed],
        },
        portrait: a.ai.portrait ?? toPortraitAppearance(a.appearance),
        x: a.pose.x,
        z: a.pose.z,
      };
    });
  }

  public saveAiStateNow(): boolean {
    return saveWorldAiState(
      this.agents.map((a) => a.ai),
      this.simHour,
      this.simDay
    );
  }

  public resetAiStateNow(): void {
    clearWorldAiState();
    for (const a of this.agents) {
      const fresh = createInitialNpcProfile(
        a.id,
        a.appearance.gender,
        a.appearance.ageGroup,
        a.role,
        a.elderGroupId,
        a.elderSlotIdx,
        this.worldPlaces,
        { x: a.homeX, z: a.homeZ }
      );
      fresh.portrait = toPortraitAppearance(a.appearance);
      a.ai = fresh;
    }
    this.cachedAllProfiles = this.agents.map((a) => a.ai);
    seedInitialSocialGraph(this.cachedAllProfiles);
    this.saveAiStateNow();
  }

  public getStats(): PedestrianStats {
    let men = 0;
    let women = 0;
    const elderGroups: [number, number, number] = [0, 0, 0];
    for (const a of this.agents) {
      if (a.appearance.gender === 'male') men++;
      else women++;
      if (a.role === 'piazza_elder' && a.elderGroupId !== -1) {
        elderGroups[a.elderGroupId]++;
      }
    }
    return {
      total: this.agents.length,
      men,
      women,
      eldersInPiazza: elderGroups[0] + elderGroups[1] + elderGroups[2],
      elderGroups,
      groupCenters: this.elderGroups.map((g) => ({ x: g.centerX, z: g.centerZ })),
      piazzaChiesaMadreCenter: {
        x: this.osm.sagratoChiesaMadreCenter.x,
        z: this.osm.sagratoChiesaMadreCenter.z,
      },
      rigCounts: { ...this.lastRigCounts },
    };
  }

  public dispose() {
    this.saveAiStateNow();
    this.rig.dispose();
    this.agents = [];
    this.elderGroups = [];
    this.nodes = [];
    this.buildingGrid.clear();
    this.obstacleGrid.clear();
    this.npcGrid.clear();
  }
}
