import * as THREE from 'three';
import { LocalPoint, TerrainModel } from './geo';
import { RoadClass, RiesiOsmData } from './osm';
import { TrafficStats, VehicleCategory } from './npcTypes';
import { SpatialHash2D } from './spatialGrid';
import { VEHICLE_SPECS, VehicleInstancedRig, VehiclePose } from './vehicleRig';

export interface ParkedCarCollider {
  x: number;
  z: number;
  angle: number;
  radius: number;
}

export interface TrafficLightEvent {
  vehicleId: number;
  kind: 'driver_horn' | 'driver_angry' | 'pedestrian_near_miss';
  x: number;
  z: number;
  vehicleYaw: number;
  nearPedestrianIndex?: number;
}

export interface ActiveVehicleInfo {
  id: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  category: VehicleCategory;
  isBraking: boolean;
  halfWidth: number;
  halfLength: number;
}

interface TrafficNode {
  id: number;
  x: number;
  z: number;
  outEdges: number[];
  inEdges: number[];
  isPerimeter: boolean;
  isCentral: boolean;
  trafficLightId: number; // -1 if uncontrolled
}

interface TrafficEdge {
  id: number;
  from: number;
  to: number;
  roadId: number;
  roadName: string;
  roadClass: RoadClass;
  width: number;
  oneway: boolean;
  isMainAxis: boolean;
  length: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  yaw: number;
  laneOffset: number;
  speedLimit: number; // m/s
  weight: number;
}

interface TrafficLightJunction {
  id: number;
  nodeId: number;
  x: number;
  z: number;
  primaryAxisAngle: number; // radians in [0, PI)
  phaseTimer: number;
  activeGroup: 0 | 1; // 0 = aligned with primaryAxisAngle, 1 = perpendicular
  signalState: 'green' | 'amber' | 'all_red';
  lightMatA: THREE.MeshBasicMaterial | null;
  lightMatB: THREE.MeshBasicMaterial | null;
  lastColorKey: string;
  edgePhaseGroup: Map<number, 0 | 1>;
}

interface VehicleAgent {
  id: number;
  category: VehicleCategory;
  color: THREE.Color;
  rimColor: THREE.Color;
  edgeId: number;
  nextEdgeId: number;
  s: number; // distance along current edge (m)
  speed: number; // m/s
  desiredSpeedFactor: number; // 0.82 .. 1.15
  lateralShift: number; // dynamic avoidance shift around parked cars
  wheelSpin: number;
  steerAngle: number;
  isBraking: boolean;
  stoppedForLight: boolean;
  stoppedForVehicle: boolean;
  waitSeconds: number;
  hornCooldown: number;
  tripEdgesLeft: number;
  pose: VehiclePose;
}

const CAR_PALETTES: Record<VehicleCategory, string[]> = {
  utilitaria: ['#e5e7eb', '#d6d3d1', '#b91c1c', '#1d4ed8', '#374151', '#f5f5f4', '#0f766e'],
  compatta: ['#f8fafc', '#fbbf24', '#ef4444', '#60a5fa', '#9ca3af', '#4b5563'],
  berlina: ['#1f2937', '#334155', '#cbd5e1', '#1e3a5f', '#78350f', '#0f172a', '#e2e8f0'],
  suv: ['#27272a', '#475569', '#f1f5f9', '#3f3f46', '#1e293b', '#7f1d1d'],
  commerciale: ['#f8fafc', '#e5e7eb', '#d97706', '#2563eb'],
  furgone: ['#f8fafc', '#e2e8f0', '#cbd5e1', '#1e40af'],
};

const RIM_COLORS = [new THREE.Color('#cbd5e1'), new THREE.Color('#94a3b8'), new THREE.Color('#475569')];

const _projScreenMat = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _cullSphere = new THREE.Sphere();

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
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

function seededRand(seed: number): () => number {
  let s = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class TrafficSystem {
  private scene: THREE.Scene | null;
  private terrain: TerrainModel;
  private osm: RiesiOsmData;
  private parkedCars: ParkedCarCollider[];
  private rig: VehicleInstancedRig | null = null;
  private signalGroup: THREE.Group | null = null;

  private nodes: TrafficNode[] = [];
  private edges: TrafficEdge[] = [];
  private junctions: TrafficLightJunction[] = [];
  private vehicles: VehicleAgent[] = [];
  private centralEdges: number[] = [];
  private allSpawnEdges: number[] = [];
  private perimeterEdges: number[] = [];

  private buildingBounds: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; points: LocalPoint[] }> = [];
  private edgeVehiclesMap: Map<number, VehicleAgent[]> = new Map();
  private nodeBusyMap: Map<number, VehicleAgent[]> = new Map();
  private pedGrid = new SpatialHash2D<{ id: number; x: number; z: number }>(8);
  private parkedGrid = new SpatialHash2D<ParkedCarCollider>(10);

  private targetVehicleCount = 60;
  private nextVehicleId = 1;
  private simHour = 10.5;
  private rng = seededRand(202604);
  private totalTrafficLights = 0;

  private onTrafficEvent?: (ev: TrafficLightEvent) => void;

  constructor(
    scene: THREE.Scene | null,
    terrain: TerrainModel,
    osm: RiesiOsmData,
    parkedCars: ParkedCarCollider[] = [],
    isSoftwareGl = false,
    initialVehicleCount = 60,
    onTrafficEvent?: (ev: TrafficLightEvent) => void
  ) {
    this.scene = scene;
    this.terrain = terrain;
    this.osm = osm;
    this.parkedCars = parkedCars;
    for (let i = 0; i < parkedCars.length; i++) {
      this.parkedGrid.insert(parkedCars[i].x, parkedCars[i].z, parkedCars[i]);
    }
    this.targetVehicleCount = Math.max(0, Math.min(120, Math.round(initialVehicleCount)));
    this.onTrafficEvent = onTrafficEvent;

    if (this.scene) {
      this.rig = new VehicleInstancedRig(this.scene, 140, isSoftwareGl);
    }

    this.indexBuildings();
    this.buildRoadGraph();
    this.buildTrafficLights();
    this.populateVehicles(this.targetVehicleCount);
  }

  private indexBuildings() {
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
      this.buildingBounds.push({ minX, maxX, minZ, maxZ, points: b.points });
    }
  }

  private isInsideBuildingOrPlaza(x: number, z: number, margin = 1.65): boolean {
    const pg = this.osm.piazzaGaribaldiCenter;
    if ((x - pg.x) ** 2 + (z - pg.z) ** 2 < 23 * 23) return true;
    if (this.osm.piazzaGaribaldiPolygon && pointInPolygon(x, z, this.osm.piazzaGaribaldiPolygon)) {
      return true;
    }
    const sg = this.osm.sagratoChiesaMadreCenter;
    if ((x - sg.x) ** 2 + (z - sg.z) ** 2 < 14 * 14) return true;

    for (const b of this.buildingBounds) {
      if (
        x >= b.minX - margin &&
        x <= b.maxX + margin &&
        z >= b.minZ - margin &&
        z <= b.maxZ + margin
      ) {
        if (pointInPolygon(x, z, b.points)) return true;
        // Close wall clearance check
        for (let i = 0; i < b.points.length; i++) {
          const p = b.points[i];
          if ((x - p.x) ** 2 + (z - p.z) ** 2 < margin * margin) return true;
        }
      }
    }
    return false;
  }

  private buildRoadGraph() {
    const pg = this.osm.piazzaGaribaldiCenter;
    const nodeHash = new Map<string, number>();

    const getOrCreateNode = (x: number, z: number): number => {
      const key = `${Math.round(x * 0.45)},${Math.round(z * 0.45)}`;
      const existing = nodeHash.get(key);
      if (existing !== undefined) return existing;
      const id = this.nodes.length;
      const dist = Math.hypot(x - pg.x, z - pg.z);
      this.nodes.push({
        id,
        x,
        z,
        outEdges: [],
        inEdges: [],
        isPerimeter: dist > 620,
        isCentral: dist < 360,
        trafficLightId: -1,
      });
      nodeHash.set(key, id);
      return id;
    };

    const addDirectedEdge = (
      fromId: number,
      toId: number,
      roadId: number,
      roadName: string,
      roadClass: RoadClass,
      width: number,
      oneway: boolean,
      isMainAxis: boolean
    ) => {
      if (fromId === toId) return;
      const a = this.nodes[fromId];
      const b = this.nodes[toId];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 4.0) return;

      const dirX = dx / len;
      const dirZ = dz / len;
      // Right-hand side normal in Three.js (+Y up, +Z forward)
      const rightX = -dirZ;
      const rightZ = dirX;
      const yaw = Math.atan2(dirX, dirZ);

      // Right-hand lane offset staying safely inside asphalt carriageway (away from sidewalks)
      const laneOffset = oneway
        ? Math.min(0.65, width * 0.1)
        : width >= 7.2
        ? Math.min(1.72, width * 0.21)
        : Math.min(1.18, width * 0.2);

      // Check midpoints along the right-hand lane don't clip buildings/plazas
      const midX = (a.x + b.x) * 0.5 + rightX * laneOffset;
      const midZ = (a.z + b.z) * 0.5 + rightZ * laneOffset;
      if (this.isInsideBuildingOrPlaza(midX, midZ, 1.35)) return;

      const speedLimit =
        roadClass === 'primary'
          ? 12.2 // ~44 km/h
          : roadClass === 'corso' || roadClass === 'secondary'
          ? 10.2 // ~37 km/h
          : roadClass === 'tertiary'
          ? 8.8 // ~32 km/h
          : 7.2; // ~26 km/h residential

      const midDist = Math.hypot(midX - pg.x, midZ - pg.z);
      const centralBoost = midDist < 340 ? 2.6 : midDist < 650 ? 1.4 : 0.7;
      const classWeight =
        roadClass === 'primary' || roadClass === 'corso'
          ? 4.0
          : roadClass === 'secondary'
          ? 3.0
          : roadClass === 'tertiary'
          ? 2.0
          : 1.0;

      const id = this.edges.length;
      this.edges.push({
        id,
        from: fromId,
        to: toId,
        roadId,
        roadName,
        roadClass,
        width,
        oneway,
        isMainAxis,
        length: len,
        dirX,
        dirZ,
        rightX,
        rightZ,
        yaw,
        laneOffset,
        speedLimit,
        weight: classWeight * centralBoost,
      });

      a.outEdges.push(id);
      b.inEdges.push(id);
      this.allSpawnEdges.push(id);
      if (midDist < 420 || isMainAxis || roadClass === 'secondary') {
        this.centralEdges.push(id);
      }
      if (a.isPerimeter || b.isPerimeter) {
        this.perimeterEdges.push(id);
      }
    };

    for (const road of this.osm.roads) {
      if (
        road.roadClass === 'pedestrian' ||
        road.roadClass === 'steps' ||
        road.roadClass === 'service'
      ) {
        continue;
      }

      for (let i = 0; i < road.points.length - 1; i++) {
        const p0 = road.points[i];
        const p1 = road.points[i + 1];
        const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        if (segLen < 3.5) continue;

        const n0 = getOrCreateNode(p0.x, p0.z);
        const n1 = getOrCreateNode(p1.x, p1.z);

        addDirectedEdge(
          n0,
          n1,
          road.id,
          road.name || 'Via di Riesi',
          road.roadClass,
          road.width,
          road.oneway,
          road.isMainAxis
        );

        if (!road.oneway) {
          addDirectedEdge(
            n1,
            n0,
            road.id,
            road.name || 'Via di Riesi',
            road.roadClass,
            road.width,
            false,
            road.isMainAxis
          );
        }
      }
    }
  }

  private buildTrafficLights() {
    // Select principal 3+/4+ intersections separated by >= 58m
    const candidates: Array<{ node: TrafficNode; score: number }> = [];
    for (const n of this.nodes) {
      const totalDeg = n.outEdges.length + n.inEdges.length;
      if (totalDeg < 4 || n.outEdges.length < 2 || n.inEdges.length < 2) continue;

      let hasMajor = false;
      for (const eid of n.outEdges) {
        const rc = this.edges[eid].roadClass;
        if (rc === 'primary' || rc === 'secondary' || rc === 'corso' || rc === 'tertiary') {
          hasMajor = true;
          break;
        }
      }
      if (!hasMajor) continue;

      // Check angular spread so it's a real crossing rather than a bend
      let hasCrossing = false;
      for (let i = 0; i < n.inEdges.length; i++) {
        const eA = this.edges[n.inEdges[i]];
        for (let j = i + 1; j < n.inEdges.length; j++) {
          const eB = this.edges[n.inEdges[j]];
          const dot = Math.abs(eA.dirX * eB.dirX + eA.dirZ * eB.dirZ);
          if (dot < 0.65) {
            hasCrossing = true;
            break;
          }
        }
        if (hasCrossing) break;
      }
      if (!hasCrossing) continue;

      const score = totalDeg * 2 + (n.isCentral ? 8 : 0);
      candidates.push({ node: n, score });
    }

    candidates.sort((a, b) => b.score - a.score);

    const chosenNodes: TrafficNode[] = [];
    for (const c of candidates) {
      if (chosenNodes.length >= 14) break;
      const tooClose = chosenNodes.some(
        (other) => (other.x - c.node.x) ** 2 + (other.z - c.node.z) ** 2 < 58 * 58
      );
      if (tooClose) continue;
      chosenNodes.push(c.node);
    }

    if (this.scene && chosenNodes.length > 0) {
      this.signalGroup = new THREE.Group();
      this.scene.add(this.signalGroup);
    }

    const poleGeo = new THREE.CylinderGeometry(0.055, 0.065, 3.4, 6);
    poleGeo.translate(0, 1.7, 0);
    const boxGeo = new THREE.BoxGeometry(0.26, 0.72, 0.22);
    const bulbGeo = new THREE.SphereGeometry(0.085, 8, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.7 });
    const housingMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.6, metalness: 0.3 });

    for (let i = 0; i < chosenNodes.length; i++) {
      const node = chosenNodes[i];
      const firstEdge = this.edges[node.inEdges[0]];
      const primaryAxisAngle = ((Math.atan2(firstEdge.dirX, firstEdge.dirZ) % Math.PI) + Math.PI) % Math.PI;

      const edgePhaseGroup = new Map<number, 0 | 1>();
      for (const eid of node.inEdges) {
        const edge = this.edges[eid];
        const ang = ((Math.atan2(edge.dirX, edge.dirZ) % Math.PI) + Math.PI) % Math.PI;
        let diff = Math.abs(ang - primaryAxisAngle);
        if (diff > Math.PI * 0.5) diff = Math.PI - diff;
        edgePhaseGroup.set(eid, diff < Math.PI * 0.25 ? 0 : 1);
      }

      let lightMatA: THREE.MeshBasicMaterial | null = null;
      let lightMatB: THREE.MeshBasicMaterial | null = null;

      if (this.signalGroup) {
        lightMatA = new THREE.MeshBasicMaterial({ color: '#22c55e' });
        lightMatB = new THREE.MeshBasicMaterial({ color: '#ef4444' });

        const cornerOffsets: Array<[number, number, THREE.MeshBasicMaterial]> = [
          [4.2, 4.2, lightMatA],
          [-4.2, -4.2, lightMatB],
        ];
        for (const [ox, oz, mat] of cornerOffsets) {
          const px = node.x + ox;
          const pz = node.z + oz;
          const py = this.terrain.getHeight(px, pz) + 0.28;
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.set(px, py, pz);
          const box = new THREE.Mesh(boxGeo, housingMat);
          box.position.set(px, py + 3.25, pz);
          const bulb = new THREE.Mesh(bulbGeo, mat);
          bulb.position.set(px, py + 3.25, pz);
          this.signalGroup.add(pole, box, bulb);
        }
      }

      node.trafficLightId = i;
      this.junctions.push({
        id: i,
        nodeId: node.id,
        x: node.x,
        z: node.z,
        primaryAxisAngle,
        phaseTimer: (i * 4.7) % 14.0,
        activeGroup: i % 2 === 0 ? 0 : 1,
        signalState: 'green',
        lightMatA,
        lightMatB,
        lastColorKey: '',
        edgePhaseGroup,
      });
    }
    this.totalTrafficLights = this.junctions.length;
  }

  private pickCategory(seed: number): VehicleCategory {
    const r = ((Math.sin(seed * 19.31) + 1) * 0.5) * 100;
    if (r < 34) return 'utilitaria';
    if (r < 54) return 'compatta';
    if (r < 72) return 'berlina';
    if (r < 85) return 'suv';
    if (r < 94) return 'commerciale';
    return 'furgone';
  }

  private pickSpawnEdge(preferPerimeter: boolean): number {
    if (this.edges.length === 0) return -1;
    if (preferPerimeter && this.perimeterEdges.length > 0 && this.rng() < 0.35) {
      return this.perimeterEdges[Math.floor(this.rng() * this.perimeterEdges.length)];
    }
    // Weight central arteries higher than outer streets
    if (this.centralEdges.length > 0 && this.rng() < 0.72) {
      return this.centralEdges[Math.floor(this.rng() * this.centralEdges.length)];
    }
    return this.allSpawnEdges[Math.floor(this.rng() * this.allSpawnEdges.length)];
  }

  private chooseNextEdge(currentEdgeId: number, tripLeft: number): number {
    const cur = this.edges[currentEdgeId];
    if (!cur) return -1;
    const node = this.nodes[cur.to];
    if (!node || node.outEdges.length === 0) return -1;

    const candidates: Array<{ edgeId: number; weight: number }> = [];
    for (const eid of node.outEdges) {
      const e = this.edges[eid];
      if (e.to === cur.from && node.outEdges.length > 1) continue; // Avoid U-turn unless dead end
      const dot = cur.dirX * e.dirX + cur.dirZ * e.dirZ;
      const straightBonus = dot > 0.65 ? 2.4 : dot > 0.05 ? 1.3 : 0.65;
      const exitBias = tripLeft <= 1 && this.nodes[e.to].isPerimeter ? 2.8 : 1.0;
      candidates.push({ edgeId: eid, weight: e.weight * straightBonus * exitBias });
    }

    if (candidates.length === 0) {
      return node.outEdges[0];
    }

    let total = 0;
    for (const c of candidates) total += c.weight;
    let pick = this.rng() * total;
    for (const c of candidates) {
      pick -= c.weight;
      if (pick <= 0) return c.edgeId;
    }
    return candidates[0].edgeId;
  }

  private spawnOneVehicle(preferPerimeter: boolean): VehicleAgent | null {
    if (this.edges.length === 0) return null;

    let chosenEdgeId = -1;
    let chosenS = 2.0;
    for (let attempt = 0; attempt < 16; attempt++) {
      const eid = this.pickSpawnEdge(preferPerimeter);
      if (eid === -1) continue;
      const edge = this.edges[eid];
      const s = preferPerimeter ? 1.5 : 1.5 + this.rng() * Math.max(1, edge.length - 4);
      const wx = this.nodes[edge.from].x + edge.dirX * s + edge.rightX * edge.laneOffset;
      const wz = this.nodes[edge.from].z + edge.dirZ * s + edge.rightZ * edge.laneOffset;

      const blocked = this.vehicles.some(
        (other) => (other.pose.x - wx) ** 2 + (other.pose.z - wz) ** 2 < 8.5 * 8.5
      );
      if (!blocked) {
        chosenEdgeId = eid;
        chosenS = s;
        break;
      }
    }

    if (chosenEdgeId === -1) return null;

    const id = this.nextVehicleId++;
    const category = this.pickCategory(id + this.rng() * 10);
    const palette = CAR_PALETTES[category];
    const color = new THREE.Color(palette[id % palette.length]);
    const rimColor = RIM_COLORS[id % RIM_COLORS.length];
    const edge = this.edges[chosenEdgeId];
    const fromN = this.nodes[edge.from];
    const x = fromN.x + edge.dirX * chosenS + edge.rightX * edge.laneOffset;
    const z = fromN.z + edge.dirZ * chosenS + edge.rightZ * edge.laneOffset;
    const y = this.terrain.getHeight(x, z) + 0.27;
    const tripEdgesLeft = 8 + Math.floor(this.rng() * 14);
    const nextEdgeId = this.chooseNextEdge(chosenEdgeId, tripEdgesLeft);

    const agent: VehicleAgent = {
      id,
      category,
      color,
      rimColor,
      edgeId: chosenEdgeId,
      nextEdgeId,
      s: chosenS,
      speed: edge.speedLimit * (0.45 + this.rng() * 0.35),
      desiredSpeedFactor: 0.84 + this.rng() * 0.28,
      lateralShift: 0,
      wheelSpin: 0,
      steerAngle: 0,
      isBraking: false,
      stoppedForLight: false,
      stoppedForVehicle: false,
      waitSeconds: 0,
      hornCooldown: 0,
      tripEdgesLeft,
      pose: {
        category,
        x,
        y,
        z,
        yaw: edge.yaw,
        pitch: 0,
        roll: 0,
        steerAngle: 0,
        wheelSpin: 0,
        color,
        rimColor,
        isBraking: false,
        headlightsOn: false,
      },
    };

    this.vehicles.push(agent);
    return agent;
  }

  private populateVehicles(count: number) {
    while (this.vehicles.length < count && this.edges.length > 0) {
      const v = this.spawnOneVehicle(false);
      if (!v) break;
    }
    if (this.vehicles.length > count) {
      this.vehicles.length = count;
    }
  }

  public setTargetVehicleCount(count: number) {
    this.targetVehicleCount = Math.max(0, Math.min(120, Math.round(count)));
    if (this.vehicles.length > this.targetVehicleCount) {
      this.vehicles.length = this.targetVehicleCount;
    } else {
      let guard = 0;
      while (this.vehicles.length < this.targetVehicleCount && guard < 160) {
        guard++;
        if (!this.spawnOneVehicle(false)) break;
      }
    }
  }

  public getTargetVehicleCount(): number {
    return this.targetVehicleCount;
  }

  public setSimHour(hour: number) {
    this.simHour = ((hour % 24) + 24) % 24;
  }

  private updateTrafficLights(dt: number) {
    for (const j of this.junctions) {
      j.phaseTimer += dt;
      if (j.signalState === 'green' && j.phaseTimer >= 12.0) {
        j.signalState = 'amber';
        j.phaseTimer = 0;
      } else if (j.signalState === 'amber' && j.phaseTimer >= 2.4) {
        j.signalState = 'all_red';
        j.phaseTimer = 0;
      } else if (j.signalState === 'all_red' && j.phaseTimer >= 1.1) {
        j.activeGroup = j.activeGroup === 0 ? 1 : 0;
        j.signalState = 'green';
        j.phaseTimer = 0;
      }

      if (j.lightMatA && j.lightMatB) {
        const key = `${j.activeGroup}:${j.signalState}`;
        if (key !== j.lastColorKey) {
          j.lastColorKey = key;
          const colA =
            j.activeGroup === 0
              ? j.signalState === 'green'
                ? '#22c55e'
                : j.signalState === 'amber'
                ? '#f59e0b'
                : '#ef4444'
              : '#ef4444';
          const colB =
            j.activeGroup === 1
              ? j.signalState === 'green'
                ? '#22c55e'
                : j.signalState === 'amber'
                ? '#f59e0b'
                : '#ef4444'
              : '#ef4444';
          j.lightMatA.color.set(colA);
          j.lightMatB.color.set(colB);
        }
      }
    }
  }

  private isRedOrAmberForEdge(junctionId: number, edgeId: number): boolean {
    const j = this.junctions[junctionId];
    if (!j) return false;
    const grp = j.edgePhaseGroup.get(edgeId) ?? 0;
    if (j.signalState === 'all_red') return true;
    if (grp !== j.activeGroup) return true;
    return j.signalState === 'amber';
  }

  public update(
    delta: number,
    camera?: THREE.Camera,
    pedestrianPositions: Array<{ id: number; x: number; z: number }> = []
  ) {
    const dt = Math.min(delta, 0.08);
    if (dt <= 0) return;

    this.updateTrafficLights(dt);

    // Maintain target population (vehicles enter/exit organically)
    if (this.vehicles.length < this.targetVehicleCount && this.rng() < 0.35) {
      this.spawnOneVehicle(true);
    }

    // Build spatial lookups per edge, per junction, and per pedestrian grid
    for (const arr of this.edgeVehiclesMap.values()) arr.length = 0;
    for (const arr of this.nodeBusyMap.values()) arr.length = 0;
    this.pedGrid.clear();
    for (let i = 0; i < pedestrianPositions.length; i++) {
      const p = pedestrianPositions[i];
      this.pedGrid.insert(p.x, p.z, p);
    }

    for (const v of this.vehicles) {
      let arr = this.edgeVehiclesMap.get(v.edgeId);
      if (!arr) {
        arr = [];
        this.edgeVehiclesMap.set(v.edgeId, arr);
      }
      arr.push(v);

      const e = this.edges[v.edgeId];
      if (e && e.length - v.s < 8.5) {
        let nb = this.nodeBusyMap.get(e.to);
        if (!nb) {
          nb = [];
          this.nodeBusyMap.set(e.to, nb);
        }
        nb.push(v);
      }
    }

    const headlightsOn = this.simHour >= 18.2 || this.simHour < 6.4;

    for (let idx = this.vehicles.length - 1; idx >= 0; idx--) {
      const v = this.vehicles[idx];
      const edge = this.edges[v.edgeId];
      if (!edge) continue;

      if (v.hornCooldown > 0) v.hornCooldown = Math.max(0, v.hornCooldown - dt);

      const spec = VEHICLE_SPECS[v.category];
      const fromN = this.nodes[edge.from];
      const toN = this.nodes[edge.to];
      const distToEnd = Math.max(0, edge.length - v.s);

      // 1. Curve slowdown at upcoming junction
      let targetSpeed = edge.speedLimit * v.desiredSpeedFactor;
      if (v.nextEdgeId !== -1 && distToEnd < 16) {
        const nextE = this.edges[v.nextEdgeId];
        if (nextE) {
          const dot = Math.max(-1, Math.min(1, edge.dirX * nextE.dirX + edge.dirZ * nextE.dirZ));
          const turnSeverity = (1 - dot) * 0.5; // 0 = straight, 0.5 = 90deg, 1 = 180deg
          const cornerFactor = Math.max(0.36, 1 - turnSeverity * 0.85);
          targetSpeed = Math.min(targetSpeed, nextE.speedLimit * cornerFactor * v.desiredSpeedFactor);
        }
      }

      // 2. Traffic light or uncontrolled intersection yield
      v.stoppedForLight = false;
      v.stoppedForVehicle = false;
      const stopLineDist = 4.6 + spec.length * 0.5;

      if (toN.trafficLightId !== -1) {
        if (
          this.isRedOrAmberForEdge(toN.trafficLightId, edge.id) &&
          distToEnd <= 20 &&
          distToEnd >= stopLineDist - 1.5
        ) {
          const gap = Math.max(0, distToEnd - stopLineDist);
          const safeApproach = Math.sqrt(Math.max(0, 2 * 5.2 * gap));
          targetSpeed = Math.min(targetSpeed, safeApproach);
          if (gap < 1.2) {
            targetSpeed = 0;
            v.stoppedForLight = true;
          }
        }
      } else if (toN.inEdges.length >= 2 && distToEnd < 11 && distToEnd > 2.2) {
        // Right-of-way yield at uncontrolled intersection
        const nearJunction = this.nodeBusyMap.get(toN.id) || [];
        for (const other of nearJunction) {
          if (other.id === v.id || other.edgeId === v.edgeId) continue;
          const otherEdge = this.edges[other.edgeId];
          if (!otherEdge) continue;
          const otherDist = otherEdge.length - other.s;
          // Cross product (edge x otherEdge): vehicle coming from RIGHT has priority in Italy
          const cross = edge.dirX * otherEdge.dirZ - edge.dirZ * otherEdge.dirX;
          const fromRight = cross < -0.25;
          const otherMain = otherEdge.isMainAxis && !edge.isMainAxis;
          const tieBreak = v.waitSeconds < 3.5 && (fromRight || otherMain || (otherDist < 3.8 && other.speed > 1.2));
          if (tieBreak && otherDist < 9.5) {
            targetSpeed = Math.min(targetSpeed, Math.max(0, (distToEnd - 4.5) * 1.1));
            if (distToEnd < 5.4) {
              targetSpeed = 0;
              v.stoppedForVehicle = true;
            }
            break;
          }
        }
      }

      // 3. Safe distance to leading vehicle on same edge or next edge
      let closestLeadGap = Infinity;
      const sameEdgeCars = this.edgeVehiclesMap.get(edge.id) || [];
      for (const other of sameEdgeCars) {
        if (other.id === v.id || other.s <= v.s) continue;
        const otherSpec = VEHICLE_SPECS[other.category];
        const gap = other.s - v.s - spec.length * 0.5 - otherSpec.length * 0.5;
        if (gap < closestLeadGap) closestLeadGap = gap;
      }

      if (v.nextEdgeId !== -1 && distToEnd < 22) {
        const nextCars = this.edgeVehiclesMap.get(v.nextEdgeId);
        if (nextCars) {
          for (const other of nextCars) {
            const otherSpec = VEHICLE_SPECS[other.category];
            const gap = distToEnd + other.s - spec.length * 0.5 - otherSpec.length * 0.5;
            if (gap < closestLeadGap) closestLeadGap = gap;
          }
        }
      }

      const desiredGap = 2.4 + v.speed * 0.58;
      if (closestLeadGap < desiredGap + 10) {
        if (closestLeadGap <= desiredGap) {
          targetSpeed = 0;
          v.stoppedForVehicle = true;
        } else {
          const t = (closestLeadGap - desiredGap) / 10;
          targetSpeed = Math.min(targetSpeed, targetSpeed * Math.max(0.08, t));
        }
      }

      // 4. Pedestrian awareness via spatial grid (brake if pedestrian steps in front of vehicle lane)
      let nearPedId = -1;
      if (pedestrianPositions.length > 0) {
        const vx = v.pose.x;
        const vz = v.pose.z;
        this.pedGrid.forEachNearby(vx, vz, 8, (ped) => {
          const pdx = ped.x - vx;
          const pdz = ped.z - vz;
          const dSq = pdx * pdx + pdz * pdz;
          if (dSq > 64) return;
          const fwd = pdx * edge.dirX + pdz * edge.dirZ;
          const lat = Math.abs(pdx * edge.rightX + pdz * edge.rightZ);
          if (fwd > 0.4 && fwd < 6.8 && lat < spec.width * 0.68 + 0.45) {
            targetSpeed = Math.min(targetSpeed, fwd < 3.2 ? 0 : 2.0);
            if (fwd < 3.2) v.stoppedForVehicle = true;
            nearPedId = ped.id;
            return false;
          }
        });
      }

      // 5. Parked car avoidance nudge via static spatial grid
      let desiredLatShift = 0;
      if (this.parkedCars.length > 0) {
        const vx = v.pose.x;
        const vz = v.pose.z;
        this.parkedGrid.forEachNearby(vx, vz, 10, (pc) => {
          const pdx = pc.x - vx;
          const pdz = pc.z - vz;
          if (pdx * pdx + pdz * pdz > 100) return;
          const fwd = pdx * edge.dirX + pdz * edge.dirZ;
          const lat = pdx * edge.rightX + pdz * edge.rightZ;
          if (fwd > -2.5 && fwd < 9.0 && Math.abs(lat) < spec.width * 0.5 + pc.radius + 0.35) {
            desiredLatShift = lat >= 0 ? -0.65 : 0.45;
            return false;
          }
        });
      }
      v.lateralShift += (desiredLatShift - v.lateralShift) * (1 - Math.exp(-5.0 * dt));

      // 6. Progressive acceleration / braking
      const prevSpeed = v.speed;
      if (targetSpeed < v.speed) {
        const decel = targetSpeed === 0 ? 11.5 : 7.2;
        v.speed = Math.max(targetSpeed, v.speed - decel * dt);
        v.isBraking = v.speed < prevSpeed - 0.02 || v.speed < 0.25;
      } else {
        const accel = 4.1;
        v.speed = Math.min(targetSpeed, v.speed + accel * dt);
        v.isBraking = v.speed < 0.15;
      }

      if (v.speed < 0.35) {
        v.waitSeconds += dt;
        // Emit driver frustration/horn if stuck behind obstacle/other car (not red light)
        if (
          v.stoppedForVehicle &&
          !v.stoppedForLight &&
          v.waitSeconds > 4.5 &&
          v.hornCooldown <= 0
        ) {
          v.hornCooldown = 14 + this.rng() * 10;
          this.onTrafficEvent?.({
            vehicleId: v.id,
            kind: nearPedId >= 0 ? 'pedestrian_near_miss' : 'driver_horn',
            x: v.pose.x,
            z: v.pose.z,
            vehicleYaw: v.pose.yaw,
            nearPedestrianIndex: nearPedId >= 0 ? nearPedId : undefined,
          });
        }
      } else {
        v.waitSeconds = 0;
        if (nearPedId >= 0 && prevSpeed > 4.5 && v.isBraking && v.hornCooldown <= 0) {
          v.hornCooldown = 12;
          this.onTrafficEvent?.({
            vehicleId: v.id,
            kind: 'pedestrian_near_miss',
            x: v.pose.x,
            z: v.pose.z,
            vehicleYaw: v.pose.yaw,
            nearPedestrianIndex: nearPedId,
          });
        }
      }

      // 7. Advance along edge & smooth cornering steering
      v.s += v.speed * dt;
      v.wheelSpin += (v.speed * dt) / spec.wheelRadius;

      if (v.s >= edge.length) {
        const overshoot = v.s - edge.length;
        v.tripEdgesLeft--;

        // Vehicle exiting at perimeter after completing trip
        if (v.tripEdgesLeft <= 0 && toN.isPerimeter && this.vehicles.length >= this.targetVehicleCount) {
          this.vehicles.splice(idx, 1);
          this.spawnOneVehicle(true);
          continue;
        }

        const nextId = v.nextEdgeId !== -1 ? v.nextEdgeId : this.chooseNextEdge(v.edgeId, v.tripEdgesLeft);
        if (nextId === -1) {
          this.vehicles.splice(idx, 1);
          this.spawnOneVehicle(true);
          continue;
        }

        v.edgeId = nextId;
        v.s = Math.min(overshoot, this.edges[nextId].length * 0.45);
        v.nextEdgeId = this.chooseNextEdge(nextId, v.tripEdgesLeft);
      }

      // Recompute pose on current edge
      const curE = this.edges[v.edgeId];
      const curFrom = this.nodes[curE.from];
      const laneLat = curE.laneOffset + v.lateralShift;
      const wx = curFrom.x + curE.dirX * v.s + curE.rightX * laneLat;
      const wz = curFrom.z + curE.dirZ * v.s + curE.rightZ * laneLat;
      const wy = this.terrain.getHeight(wx, wz) + 0.285;

      // Look ahead for smooth yaw & front-wheel steering angle
      let targetYaw = curE.yaw;
      if (v.nextEdgeId !== -1 && curE.length - v.s < 5.5) {
        const ne = this.edges[v.nextEdgeId];
        if (ne) {
          const blend = 1 - Math.max(0, (curE.length - v.s) / 5.5);
          targetYaw = normalizeAngle(curE.yaw + normalizeAngle(ne.yaw - curE.yaw) * blend * 0.45);
        }
      }
      const yawDiff = normalizeAngle(targetYaw - v.pose.yaw);
      v.pose.yaw = normalizeAngle(v.pose.yaw + yawDiff * (1 - Math.exp(-8.5 * dt)));
      v.steerAngle += (Math.max(-0.48, Math.min(0.48, yawDiff * 1.4)) - v.steerAngle) * (1 - Math.exp(-10 * dt));

      const slope = this.terrain.getSlopeAngle(wx, wz);
      const fwdSlope = Math.sin(v.pose.yaw) * slope.dx + Math.cos(v.pose.yaw) * slope.dz;
      const rightSlope = Math.cos(v.pose.yaw) * slope.dx - Math.sin(v.pose.yaw) * slope.dz;

      v.pose.x = wx;
      v.pose.y = wy;
      v.pose.z = wz;
      v.pose.pitch = -Math.atan(fwdSlope);
      v.pose.roll = Math.atan(rightSlope) * 0.65;
      v.pose.steerAngle = v.steerAngle;
      v.pose.wheelSpin = v.wheelSpin;
      v.pose.isBraking = v.isBraking;
      v.pose.headlightsOn = headlightsOn;
    }

    // Render instanced meshes with distance LOD & frustum culling
    if (this.rig && camera) {
      camera.updateMatrixWorld();
      _projScreenMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_projScreenMat);

      const camPos = camera.position;
      const camAlt = Math.max(0, camPos.y - this.terrain.getHeight(camPos.x, camPos.z));
      const detailDistSq = (camAlt > 110 ? 150 : 190) ** 2;
      const maxDistSq = (camAlt > 160 ? 680 : 520) ** 2;

      this.rig.beginFrame();
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        const dx = v.pose.x - camPos.x;
        const dz = v.pose.z - camPos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > maxDistSq) continue;

        if (dSq > 36) {
          _cullSphere.center.set(v.pose.x, v.pose.y + 0.9, v.pose.z);
          _cullSphere.radius = 2.8;
          if (!_frustum.intersectsSphere(_cullSphere)) continue;
        }

        if (dSq <= detailDistSq) {
          this.rig.pushDetailedVehicle(v.pose);
        } else {
          this.rig.pushFarVehicle(v.pose);
        }
      }
      this.rig.commitFrame();
    }
  }

  public getActiveVehicles(): ActiveVehicleInfo[] {
    return this.vehicles.map((v) => {
      const spec = VEHICLE_SPECS[v.category];
      return {
        id: v.id,
        x: v.pose.x,
        z: v.pose.z,
        yaw: v.pose.yaw,
        speed: v.speed,
        category: v.category,
        isBraking: v.isBraking,
        halfWidth: spec.width * 0.5,
        halfLength: spec.length * 0.5,
      };
    });
  }

  public getRoadGraphMetrics(): { nodeCount: number; edgeCount: number; onewayEdges: number } {
    let onewayEdges = 0;
    for (const e of this.edges) if (e.oneway) onewayEdges++;
    return {
      nodeCount: this.nodes.length,
      edgeCount: this.edges.length,
      onewayEdges,
    };
  }

  public getTrafficStats(): TrafficStats {
    const byCategory: Record<VehicleCategory, number> = {
      utilitaria: 0,
      berlina: 0,
      suv: 0,
      compatta: 0,
      furgone: 0,
      commerciale: 0,
    };
    let stoppedForLight = 0;
    let stoppedForVehicle = 0;
    for (const v of this.vehicles) {
      byCategory[v.category]++;
      if (v.stoppedForLight) stoppedForLight++;
      if (v.stoppedForVehicle) stoppedForVehicle++;
    }
    return {
      activeVehicles: this.vehicles.length,
      targetVehicles: this.targetVehicleCount,
      parkedVehicles: this.parkedCars.length,
      trafficLightsCount: this.totalTrafficLights,
      stoppedForLight,
      stoppedForVehicle,
      byCategory,
    };
  }

  public dispose() {
    this.rig?.dispose();
    if (this.signalGroup && this.scene) {
      this.scene.remove(this.signalGroup);
      this.signalGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this.vehicles = [];
    this.nodes = [];
    this.edges = [];
    this.junctions = [];
  }
}
