import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localToLatLon, TerrainModel } from './geo';
import { BuildingStyle, PointOfInterest, RiesiOsmData } from './osm';
import {
  AmbientSpeechEvent,
  ConversationTopic,
  DialogueMood,
  LanguageMode,
  NearbyNpcInfo,
  NpcAiProfile,
  NpcEmotion,
  NpcSnapshotSummary,
  TownAiOverview,
  TrafficStats,
  WorldPlaces,
} from './npcTypes';
import { PlayerMemoryPatch } from './npcBrain';
import { loadWorldUserPrefs } from './npcPersistence';
import { PedestrianStats, PedestrianSystem } from './pedestrians';
import { ParkedCarCollider, TrafficSystem } from './trafficSystem';

export type ExploreMode = 'aerial' | 'street';

export interface TelemetrySnapshot {
  lat: number;
  lon: number;
  altitudeMeters: number;
  cameraHeightAboveGround: number;
  nearestPlace: string;
}

export interface WorldCallbacks {
  onTelemetry?: (snap: TelemetrySnapshot) => void;
  onSelectPoi?: (poi: PointOfInterest | null) => void;
  onNearbyNpcChange?: (npc: NearbyNpcInfo | null) => void;
  onAmbientSpeech?: (ev: AmbientSpeechEvent) => void;
  onPlayerGreeting?: (ev: AmbientSpeechEvent) => void;
  onSimTimeChange?: (simHour: number, simDay: number) => void;
  onPlayerNpcClicked?: (npcId: number) => void;
  onPlayerChatAutoEnded?: () => void;
  onTrafficStats?: (stats: TrafficStats) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3Forward = new THREE.Vector3();
const _vec3Right = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _dummy = new THREE.Object3D();

function detectSoftwareWebGL(): boolean {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function createFacadeTextures(
  variant: 'cream-green' | 'ochre-brown' | 'sand-brown' | 'terracotta-green' | 'raw-tufo',
  maxAnisotropy: number
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 256;
  const h = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const ectx = emCanvas.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const baseColors: Record<typeof variant, string> = {
    'cream-green': '#f2eadc',
    'ochre-brown': '#e4c796',
    'sand-brown': '#e9d8b8',
    'terracotta-green': '#d89b80',
    'raw-tufo': '#a69a8b',
  };
  ctx.fillStyle = baseColors[variant];
  ctx.fillRect(0, 0, w, h);

  if (variant === 'raw-tufo') {
    for (let y = 0; y < h; y += 16) {
      ctx.fillStyle = y % 64 === 0 ? '#7c766e' : 'rgba(135, 92, 66, 0.25)';
      ctx.fillRect(0, y, w, y % 64 === 0 ? 7 : 12);
    }
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = '#7e7870';
      ctx.fillRect(x, 0, 6, h);
    }
  } else {
    for (let i = 0; i < 2000; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(90,68,45,0.05)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  }

  const shutterColor =
    variant === 'cream-green' || variant === 'terracotta-green'
      ? '#36543b'
      : variant === 'raw-tufo'
      ? '#4f4943'
      : '#5e3d28';
  const cols = 4;
  const rows = 4;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = variant === 'raw-tufo' ? '#6e6860' : 'rgba(155, 136, 112, 0.35)';
    ctx.fillRect(0, r * cellH, w, 4);

    for (let c = 0; c < cols; c++) {
      const wx = c * cellW + cellW * 0.27;
      const wy = r * cellH + cellH * 0.2;
      const ww = cellW * 0.46;
      const wh = cellH * 0.58;

      if (variant !== 'raw-tufo') {
        ctx.fillStyle = shutterColor;
        ctx.fillRect(wx - 6, wy, 5, wh);
        ctx.fillRect(wx + ww + 1, wy, 5, wh);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        for (let ly = wy + 3; ly < wy + wh - 2; ly += 4) {
          ctx.fillRect(wx - 5, ly, 4, 1);
          ctx.fillRect(wx + ww + 1, ly, 4, 1);
        }
      }

      ctx.fillStyle = '#222b33';
      ctx.fillRect(wx, wy, ww, wh);
      ctx.strokeStyle = variant === 'raw-tufo' ? '#8b8378' : '#dfd4c2';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, ww, wh);

      if ((r * 7 + c * 11) % 3 !== 0) {
        ectx.fillStyle = (r + c) % 2 === 0 ? '#ffd078' : '#ffb54c';
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.16, 0.13);
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(0.16, 0.13);
  emissiveMap.anisotropy = maxAnisotropy;

  return { map, emissiveMap };
}

function createRoofTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b95c3c';
  ctx.fillRect(0, 0, 128, 128);

  for (let x = 0; x < 128; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(65, 20, 8, 0.24)' : 'rgba(255, 205, 165, 0.12)';
    ctx.fillRect(x, 0, 4, 128);
  }
  for (let y = 0; y < 128; y += 14) {
    ctx.fillStyle = 'rgba(55, 18, 8, 0.18)';
    ctx.fillRect(0, y, 128, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.28, 0.28);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createPavingTexture(
  kind: 'asphalt' | 'basolato' | 'piazza',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  if (kind === 'basolato' || kind === 'piazza') {
    ctx.fillStyle = kind === 'piazza' ? '#d8ceb9' : '#c7bda8';
    ctx.fillRect(0, 0, 256, 256);
    const rowH = kind === 'piazza' ? 24 : 20;
    const colW = kind === 'piazza' ? 36 : 30;
    for (let y = 0; y < 256; y += rowH) {
      const offset = (Math.floor(y / rowH) % 2) * (colW * 0.5);
      for (let x = -colW; x < 256 + colW; x += colW) {
        const shade = (kind === 'piazza' ? 202 : 184) + Math.floor(Math.random() * 20);
        ctx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 18})`;
        ctx.fillRect(x + offset + 1.5, y + 1.5, colW - 3, rowH - 3);
      }
    }
  } else {
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    // Crisp white center dashed road markings
    ctx.fillStyle = 'rgba(248, 248, 245, 0.72)';
    ctx.fillRect(123, 10, 10, 82);
    ctx.fillRect(123, 138, 10, 82);
    // Edge lines
    ctx.fillStyle = 'rgba(235, 235, 230, 0.35)';
    ctx.fillRect(6, 0, 4, 256);
    ctx.fillRect(246, 0, 4, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createShopSignTexture(
  label: 'BAR' | 'TABACCHI' | 'PANIFICIO' | 'FARMACIA',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;

  const palettes: Record<typeof label, { bg: string; fg: string; border: string }> = {
    BAR: { bg: '#3f2214', fg: '#fbbf24', border: '#d97706' },
    TABACCHI: { bg: '#1e3a8a', fg: '#ffffff', border: '#93c5fd' },
    PANIFICIO: { bg: '#78350f', fg: '#fef3c7', border: '#f59e0b' },
    FARMACIA: { bg: '#14532d', fg: '#ffffff', border: '#4ade80' },
  };
  const p = palettes[label];
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);

  ctx.fillStyle = p.fg;
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSignTexture(kind: 'oneway' | 'crosswalk' | 'stop'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  if (kind === 'oneway') {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(12, 12, 104, 104);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeRect(16, 16, 96, 96);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(54, 48, 20, 48);
    ctx.beginPath();
    ctx.moveTo(64, 26);
    ctx.lineTo(90, 54);
    ctx.lineTo(38, 54);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'crosswalk') {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(10, 10, 108, 108);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, 100, 100);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.lineTo(100, 98);
    ctx.lineTo(28, 98);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(58, 54, 12, 28);
  } else {
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(26, 54, 76, 20);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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

/**
 * Builds an upward-facing (+Y normal) 3D road ribbon with dense terrain sampling
 * and grounded side skirts (-0.75 m) so roads are always clearly visible above terrain.
 */
function buildRoadStripGeometry(
  pts: Array<{ x: number; z: number }>,
  width: number,
  terrain: TerrainModel,
  yOffset: number
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;

  const dense: Array<{ x: number; z: number }> = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / 6));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const halfW = width * 0.5;
  const skirtDrop = 0.75;
  let accumLen = 0;

  for (let i = 0; i < dense.length - 1; i++) {
    const p0 = dense[i];
    const p1 = dense[i + 1];
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.05) continue;

    const nx = (-dz / segLen) * halfW;
    const nz = (dx / segLen) * halfW;

    const x0L = p0.x + nx;
    const z0L = p0.z + nz;
    const x0R = p0.x - nx;
    const z0R = p0.z - nz;
    const x1L = p1.x + nx;
    const z1L = p1.z + nz;
    const x1R = p1.x - nx;
    const z1R = p1.z - nz;

    const y0L = terrain.getHeight(x0L, z0L) + yOffset;
    const y0R = terrain.getHeight(x0R, z0R) + yOffset;
    const y1L = terrain.getHeight(x1L, z1L) + yOffset;
    const y1R = terrain.getHeight(x1R, z1R) + yOffset;

    const v0 = accumLen / 10;
    accumLen += segLen;
    const v1 = accumLen / 10;

    // Top road surface with CCW (+Y normal) winding
    positions.push(
      x0L, y0L, z0L,
      x1L, y1L, z1L,
      x0R, y0R, z0R,
      x1L, y1L, z1L,
      x1R, y1R, z1R,
      x0R, y0R, z0R
    );
    uvs.push(0, v0, 0, v1, 1, v0, 0, v1, 1, v1, 1, v0);

    // Left embankment skirt
    positions.push(
      x0L, y0L, z0L,
      x0L, y0L - skirtDrop, z0L,
      x1L, y1L, z1L,
      x1L, y1L, z1L,
      x0L, y0L - skirtDrop, z0L,
      x1L, y1L - skirtDrop, z1L
    );
    uvs.push(0, v0, 0, v0, 0, v1, 0, v1, 0, v0, 0, v1);

    // Right embankment skirt
    positions.push(
      x0R, y0R, z0R,
      x1R, y1R, z1R,
      x0R, y0R - skirtDrop, z0R,
      x1R, y1R, z1R,
      x1R, y1R - skirtDrop, z1R,
      x0R, y0R - skirtDrop, z0R
    );
    uvs.push(1, v0, 1, v1, 1, v0, 1, v1, 1, v1, 1, v0);
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildCurbRibbons(
  pts: Array<{ x: number; z: number }>,
  roadWidth: number,
  terrain: TerrainModel
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;

  const dense: Array<{ x: number; z: number }> = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / 8));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }

  const curbWidth = 1.45;
  const curbTopOff = 0.44;
  const curbBotOff = -0.35;
  const positions: number[] = [];
  const uvs: number[] = [];
  const innerOff = roadWidth * 0.5;
  const outerOff = innerOff + curbWidth;

  for (const side of [-1, 1]) {
    for (let i = 0; i < dense.length - 1; i++) {
      const p0 = dense[i];
      const p1 = dense[i + 1];
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;

      const nx = (-dz / len) * side;
      const nz = (dx / len) * side;

      const x0i = p0.x + nx * innerOff;
      const z0i = p0.z + nz * innerOff;
      const x0o = p0.x + nx * outerOff;
      const z0o = p0.z + nz * outerOff;
      const x1i = p1.x + nx * innerOff;
      const z1i = p1.z + nz * innerOff;
      const x1o = p1.x + nx * outerOff;
      const z1o = p1.z + nz * outerOff;

      const y0i = terrain.getHeight(x0i, z0i);
      const y0o = terrain.getHeight(x0o, z0o);
      const y1i = terrain.getHeight(x1i, z1i);
      const y1o = terrain.getHeight(x1o, z1o);

      // Top sidewalk surface
      positions.push(
        x0i, y0i + curbTopOff, z0i,
        x1i, y1i + curbTopOff, z1i,
        x0o, y0o + curbTopOff, z0o,
        x1i, y1i + curbTopOff, z1i,
        x1o, y1o + curbTopOff, z1o,
        x0o, y0o + curbTopOff, z0o
      );
      uvs.push(0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0);

      // Vertical inner curb step
      positions.push(
        x0i, y0i + curbBotOff, z0i,
        x0i, y0i + curbTopOff, z0i,
        x1i, y1i + curbBotOff, z1i,
        x1i, y1i + curbBotOff, z1i,
        x0i, y0i + curbTopOff, z0i,
        x1i, y1i + curbTopOff, z1i
      );
      uvs.push(0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1);
    }
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export class RiesiWorldEngine {
  private container: HTMLElement;
  private terrain: TerrainModel;
  private osm: RiesiOsmData;
  private callbacks: WorldCallbacks;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private fog!: THREE.FogExp2;
  private skyMat!: THREE.ShaderMaterial;
  private skyMesh!: THREE.Mesh;

  private buildingMaterials: THREE.MeshStandardMaterial[] = [];
  private lampBulbMat!: THREE.MeshStandardMaterial;
  private clickablePins: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointerVec = new THREE.Vector2();

  private mode: ExploreMode = 'aerial';
  private sunHour = 10.5;
  private fogDensityFactor = 0.24;

  private keys: Record<string, boolean> = {};
  private frameId = 0;
  private disposed = false;

  private flyActive = false;
  private flyCamTarget = new THREE.Vector3();
  private flyLookTarget = new THREE.Vector3();

  private streetYaw = 0;
  private streetPitch = -0.04;
  private streetHeightOffset = 0;
  private isPointerDown = false;
  private pointerMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private lastTelemetryTime = 0;
  private lastSimTimeEmit = 0;
  private lastTrafficStatsEmit = 0;
  private autoTimeEnabled = true;
  private simDay = 1;
  private inPlayerChat = false;
  private parkedCars: ParkedCarCollider[] = [];
  private pedestrians: PedestrianSystem;
  private traffic: TrafficSystem;
  private lastPlayerPos = new THREE.Vector3();
  private hasLastPlayerPos = false;

  constructor(
    container: HTMLElement,
    terrain: TerrainModel,
    osm: RiesiOsmData,
    callbacks: WorldCallbacks = {}
  ) {
    this.container = container;
    this.terrain = terrain;
    this.osm = osm;
    this.callbacks = callbacks;

    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#cde0ee', 0.00042);
    this.scene.fog = this.fog;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.58;
    pmrem.dispose();

    const aspect =
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.35, 8500);
    const pg = this.osm.piazzaGaribaldiCenter;
    const startGround = this.terrain.getHeight(pg.x, pg.z);
    this.camera.position.set(pg.x - 58, startGround + 48, pg.z + 78);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.488;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 2600;
    this.controls.target.set(pg.x + 12, startGround + 6, pg.z - 12);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.flyActive = false;
    });

    this.buildSkyAndLights();
    this.buildTerrainAndMinieraTrabia();
    this.buildPlazasRoadsAndStairs();
    this.buildBuildingsBalconiesAndShopSigns();
    this.buildHistoricChurches();
    this.buildMunicipioPalazzo();
    this.buildPiazzaGaribaldiFurniture();
    this.buildVillaComunale();
    this.buildBelvedereAndDryStoneWalls();
    this.buildCountrysideOrchardsAndVineyards();
    this.buildCarsAndStreetSigns();
    this.buildLandmarkPins();
    const userPrefs = loadWorldUserPrefs();
    this.pedestrians = new PedestrianSystem(this.scene, this.terrain, this.osm, this.isSoftwareGl, {
      onAmbientSpeech: (ev) => this.callbacks.onAmbientSpeech?.(ev),
      onPlayerGreeting: (ev) => this.callbacks.onPlayerGreeting?.(ev),
      onSimTimeLoaded: (simHour, simDay) => {
        this.sunHour = ((simHour % 24) + 24) % 24;
        this.simDay = simDay;
        this.updateAtmosphere();
        this.traffic?.setSimHour(this.sunHour);
        this.callbacks.onSimTimeChange?.(this.sunHour, this.simDay);
      },
      onPlayerChatAutoEnded: () => {
        this.inPlayerChat = false;
        this.callbacks.onPlayerChatAutoEnded?.();
      },
    });
    this.pedestrians.setLanguageMode(userPrefs.languageMode);

    this.traffic = new TrafficSystem(
      this.scene,
      this.terrain,
      this.osm,
      this.parkedCars,
      this.isSoftwareGl,
      userPrefs.vehicleCount,
      (ev) => {
        const camPos = this.camera.position;
        this.pedestrians.notifyTrafficEvent(
          ev.kind,
          ev.x,
          ev.z,
          ev.nearPedestrianIndex,
          camPos.x,
          camPos.z,
          this.clock.getElapsedTime()
        );
      }
    );
    this.traffic.setSimHour(this.sunHour);
    this.callbacks.onTrafficStats?.(this.traffic.getTrafficStats());

    this.updateAtmosphere();
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private buildSkyAndLights() {
    this.hemiLight = new THREE.HemisphereLight('#c4dff7', '#8a765e', 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff3db', 2.35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 420;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 1700;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const skyGeo = new THREE.SphereGeometry(6200, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#2767b0') },
        horizonColor: { value: new THREE.Color('#cde0ee') },
        sunDir: { value: new THREE.Vector3(0.4, 0.65, 0.4).normalize() },
        sunColor: { value: new THREE.Color('#ffe8b8') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.5));
          float sunDot = max(dot(dir, normalize(sunDir)), 0.0);
          col += sunColor * pow(sunDot, 24.0) * 0.45;
          col += sunColor * pow(sunDot, 360.0) * 1.25;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.scene.add(this.skyMesh);
  }

  private buildTerrainAndMinieraTrabia() {
    const size = 5000;
    const segs = 150;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const dist = Math.hypot(x, z);
      let h = this.terrain.getHeight(x, z);
      if (dist > 2300) h -= (dist - 2300) * 0.02;
      pos.setY(i, h);

      const hx = this.terrain.getHeight(x + 8, z);
      const hz = this.terrain.getHeight(x, z + 8);
      const slope = Math.hypot(hx - h, hz - h) / 8;

      if (dist < 620) {
        _colorA.set('#bfb5a0');
      } else if (slope > 0.21) {
        _colorA.set('#cfc5b0');
      } else {
        const patch = Math.sin(x * 0.007) * Math.cos(z * 0.007);
        const target = patch > 0.25 ? _colorB.set('#cec4aa') : _colorB.set('#969a6b');
        const mixT = Math.min(1, (dist - 620) / 700);
        _colorA.set('#bfb5a0').lerp(target, mixT);
      }
      colors[i * 3] = _colorA.r;
      colors[i * 3 + 1] = _colorA.g;
      colors[i * 3 + 2] = _colorA.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 })
    );
    terrainMesh.receiveShadow = !this.isSoftwareGl;
    this.scene.add(terrainMesh);

    // Distant hills toward Miniera Trabia Tallarita (NE/E ridge)
    const ridgeMat = new THREE.MeshStandardMaterial({ color: '#9c9582', roughness: 0.95 });
    const ridgeSpecs = [
      { x: 2950, z: -1450, rx: 1200, ry: 235, rz: 760, rot: 0.35, hasMine: true },
      { x: 3250, z: 650, rx: 1250, ry: 185, rz: 850, rot: -0.2, hasMine: false },
      { x: -2900, z: -1800, rx: 1300, ry: 195, rz: 900, rot: 0.5, hasMine: false },
      { x: 400, z: -3400, rx: 1600, ry: 215, rz: 950, rot: 0.1, hasMine: false },
    ];
    for (const rs of ridgeSpecs) {
      const mGeo = new THREE.ConeGeometry(1, 1, 7);
      mGeo.scale(rs.rx, rs.ry, rs.rz);
      const mMesh = new THREE.Mesh(mGeo, ridgeMat);
      const baseH = this.terrain.getHeight(rs.x, rs.z) + rs.ry * 0.25 - 35;
      mMesh.position.set(rs.x, baseH, rs.z);
      mMesh.rotation.y = rs.rot;
      this.scene.add(mMesh);

      if (rs.hasMine) {
        // Subtle historic mining headframe (castello di estrazione) silhouette on Trabia Tallarita ridge
        const towerMat = new THREE.MeshStandardMaterial({ color: '#5c534a', roughness: 0.85 });
        const headframe = new THREE.Mesh(new THREE.BoxGeometry(18, 42, 18), towerMat);
        headframe.position.set(rs.x - 120, baseH + rs.ry * 0.35, rs.z + 80);
        const chimney = new THREE.Mesh(new THREE.CylinderGeometry(4, 7, 52, 8), towerMat);
        chimney.position.set(rs.x - 70, baseH + rs.ry * 0.36, rs.z + 100);
        this.scene.add(headframe, chimney);
      }
    }
  }

  private buildPlazasRoadsAndStairs() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const asphaltTex = createPavingTexture('asphalt', maxAniso);
    const basolatoTex = createPavingTexture('basolato', maxAniso);
    basolatoTex.repeat.set(0.18, 0.18);
    const piazzaTex = createPavingTexture('piazza', maxAniso);
    piazzaTex.repeat.set(0.09, 0.09);

    const piazzaGeos: THREE.BufferGeometry[] = [];
    const parkGeos: THREE.BufferGeometry[] = [];

    for (const pl of this.osm.plazas) {
      const shapePts: THREE.Vector2[] = [];
      for (const p of pl.points) {
        if (
          shapePts.length === 0 ||
          Math.hypot(p.x - shapePts[shapePts.length - 1].x, -p.z - shapePts[shapePts.length - 1].y) > 0.3
        ) {
          shapePts.push(new THREE.Vector2(p.x, -p.z));
        }
      }
      if (shapePts.length < 3) continue;
      const g = new THREE.ShapeGeometry(new THREE.Shape(shapePts));
      g.rotateX(-Math.PI / 2);

      const pos = g.attributes.position;
      const yOff = pl.kind === 'park' ? 0.22 : 0.32;
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, this.terrain.getHeight(pos.getX(i), pos.getZ(i)) + yOff);
      }
      g.computeVertexNormals();
      if (pl.kind === 'park') parkGeos.push(g);
      else piazzaGeos.push(g);
    }

    // Main stone basolato terrace of Piazza Garibaldi
    const pg = this.osm.piazzaGaribaldiCenter;
    const pgPlane = new THREE.PlaneGeometry(58, 44, 14, 14);
    pgPlane.rotateX(-Math.PI / 2);
    const pgPos = pgPlane.attributes.position;
    for (let i = 0; i < pgPos.count; i++) {
      const wx = pgPos.getX(i) + pg.x;
      const wz = pgPos.getZ(i) + pg.z;
      pgPos.setXYZ(i, wx, this.terrain.getHeight(wx, wz) + 0.33, wz);
    }
    pgPlane.computeVertexNormals();
    piazzaGeos.push(pgPlane);

    const mergedPiazza = safeMerge(piazzaGeos);
    if (mergedPiazza) {
      const mat = new THREE.MeshStandardMaterial({
        map: piazzaTex,
        color: '#e0d6c4',
        roughness: 0.78,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(mergedPiazza, mat);
      mesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(mesh);
    }

    const mergedParks = safeMerge(parkGeos);
    if (mergedParks) {
      const mesh = new THREE.Mesh(
        mergedParks,
        new THREE.MeshStandardMaterial({
          color: '#637e49',
          roughness: 0.9,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        })
      );
      mesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(mesh);
    }

    // 3D Road Ribbons + Raised Curbs + Crosswalks + Parking Lines + Stone Staircases
    const buckets: Record<string, THREE.BufferGeometry[]> = {
      corso: [],
      primary: [],
      secondary: [],
      tertiary: [],
      pedestrian: [],
      residential: [],
      service: [],
    };
    const curbGeos: THREE.BufferGeometry[] = [];
    const crosswalkSpots: Array<{ x: number; z: number; angle: number; width: number }> = [];
    const parkingStripes: Array<{ x: number; z: number; angle: number; blue: boolean }> = [];
    const stairSteps: Array<{ x: number; y: number; z: number; angle: number; width: number }> = [];

    for (const r of this.osm.roads) {
      const yOff =
        r.roadClass === 'corso'
          ? 0.34
          : r.roadClass === 'pedestrian'
          ? 0.31
          : r.roadClass === 'primary'
          ? 0.3
          : r.roadClass === 'secondary'
          ? 0.28
          : r.roadClass === 'tertiary'
          ? 0.26
          : r.roadClass === 'residential'
          ? 0.24
          : 0.21;

      if (r.roadClass !== 'steps') {
        const g = buildRoadStripGeometry(r.points, r.width, this.terrain, yOff);
        if (g) buckets[r.roadClass].push(g);
      }

      if (r.isMainAxis || r.roadClass === 'secondary') {
        const cg = buildCurbRibbons(r.points, r.width, this.terrain);
        if (cg) curbGeos.push(cg);
      }

      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 1.5) continue;
        const angle = Math.atan2(dx, dz);

        // Stone staircases on OSM steps OR steep historic alleys
        const ha = this.terrain.getHeight(a.x, a.z);
        const hb = this.terrain.getHeight(b.x, b.z);
        const grade = Math.abs(hb - ha) / len;
        const isSteepAlley =
          (r.roadClass === 'steps' ||
            ((r.roadClass === 'service' || r.roadClass === 'pedestrian') &&
              grade > 0.13 &&
              Math.hypot(a.x, a.z) < 550)) &&
          stairSteps.length < 700;

        if (isSteepAlley) {
          const stepCount = Math.min(28, Math.max(4, Math.floor(len / 0.8)));
          for (let s = 0; s < stepCount; s++) {
            const t = (s + 0.5) / stepCount;
            const sx = a.x + dx * t;
            const sz = a.z + dz * t;
            stairSteps.push({
              x: sx,
              y: this.terrain.getHeight(sx, sz) + 0.28,
              z: sz,
              angle,
              width: Math.min(3.6, r.width),
            });
          }
        }

        if ((r.isMainAxis || r.roadClass === 'secondary') && len > 12 && i % 2 === 0 && crosswalkSpots.length < 95) {
          const t = 4.5 / len;
          crosswalkSpots.push({
            x: a.x + dx * t,
            z: a.z + dz * t,
            angle,
            width: r.width * 0.78,
          });
        }

        if (len > 18 && r.roadClass !== 'service' && r.roadClass !== 'pedestrian' && r.roadClass !== 'steps' && parkingStripes.length < 280) {
          const nx = -dz / len;
          const nz = dx / len;
          const midX = (a.x + b.x) * 0.5 + nx * (r.width * 0.36);
          const midZ = (a.z + b.z) * 0.5 + nz * (r.width * 0.36);
          parkingStripes.push({
            x: midX,
            z: midZ,
            angle,
            blue: r.isMainAxis || Math.hypot(midX, midZ) < 280,
          });
        }
      }
    }

    const roadSpecs: Array<{ key: string; color: string; tex: THREE.CanvasTexture; roughness: number }> = [
      { key: 'corso', color: '#dfd5c3', tex: basolatoTex, roughness: 0.76 },
      { key: 'pedestrian', color: '#d6ccb8', tex: basolatoTex, roughness: 0.78 },
      { key: 'primary', color: '#3b3f47', tex: asphaltTex, roughness: 0.85 },
      { key: 'secondary', color: '#454952', tex: asphaltTex, roughness: 0.87 },
      { key: 'tertiary', color: '#51555e', tex: asphaltTex, roughness: 0.88 },
      { key: 'residential', color: '#5c6068', tex: asphaltTex, roughness: 0.9 },
      { key: 'service', color: '#8a8274', tex: basolatoTex, roughness: 0.92 },
    ];

    for (const spec of roadSpecs) {
      const merged = safeMerge(buckets[spec.key]);
      if (!merged) continue;
      const mat = new THREE.MeshStandardMaterial({
        map: spec.tex,
        color: spec.color,
        roughness: spec.roughness,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(mesh);
    }

    const mergedCurbs = safeMerge(curbGeos);
    if (mergedCurbs) {
      const curbMesh = new THREE.Mesh(
        mergedCurbs,
        new THREE.MeshStandardMaterial({
          color: '#d8cfbd',
          roughness: 0.82,
          side: THREE.DoubleSide,
        })
      );
      curbMesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(curbMesh);
    }

    // Stone staircases (scalinate in pietra)
    if (stairSteps.length > 0) {
      const stepGeo = new THREE.BoxGeometry(1, 0.28, 0.65);
      const stepInst = new THREE.InstancedMesh(
        stepGeo,
        new THREE.MeshStandardMaterial({ color: '#cfc5b2', roughness: 0.84 }),
        stairSteps.length
      );
      for (let i = 0; i < stairSteps.length; i++) {
        const st = stairSteps[i];
        _dummy.position.set(st.x, st.y, st.z);
        _dummy.rotation.set(0, st.angle, 0);
        _dummy.scale.set(st.width, 1, 1);
        _dummy.updateMatrix();
        stepInst.setMatrixAt(i, _dummy.matrix);
      }
      stepInst.instanceMatrix.needsUpdate = true;
      stepInst.computeBoundingSphere();
      this.scene.add(stepInst);
    }

    // Pedestrian zebra crosswalks
    if (crosswalkSpots.length > 0) {
      const stripeGeo = new THREE.PlaneGeometry(0.55, 2.6);
      stripeGeo.rotateX(-Math.PI / 2);
      const stripeMat = new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        roughness: 0.72,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
      });
      const inst = new THREE.InstancedMesh(stripeGeo, stripeMat, crosswalkSpots.length * 5);
      let idx = 0;
      for (const cw of crosswalkSpots) {
        const perpX = Math.cos(cw.angle);
        const perpZ = -Math.sin(cw.angle);
        for (let s = -2; s <= 2; s++) {
          const sx = cw.x + perpX * (s * (cw.width / 5));
          const sz = cw.z + perpZ * (s * (cw.width / 5));
          const slope = this.terrain.getSlopeAngle(sx, sz);
          _dummy.position.set(sx, this.terrain.getHeight(sx, sz) + 0.36, sz);
          _dummy.rotation.set(-slope.dz * 0.7, cw.angle, slope.dx * 0.7);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          inst.setMatrixAt(idx++, _dummy.matrix);
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.scene.add(inst);
    }

    // Blue & white parking stripes
    if (parkingStripes.length > 0) {
      const pGeo = new THREE.PlaneGeometry(0.16, 4.6);
      pGeo.rotateX(-Math.PI / 2);
      const pMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.75,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
      });
      const inst = new THREE.InstancedMesh(pGeo, pMat, parkingStripes.length);
      for (let i = 0; i < parkingStripes.length; i++) {
        const ps = parkingStripes[i];
        _dummy.position.set(ps.x, this.terrain.getHeight(ps.x, ps.z) + 0.33, ps.z);
        _dummy.rotation.set(0, ps.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        inst.setMatrixAt(i, _dummy.matrix);
        inst.setColorAt(i, _colorA.set(ps.blue ? '#2563eb' : '#f8fafc'));
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      this.scene.add(inst);
    }
  }

  private buildBuildingsBalconiesAndShopSigns() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const texCream = createFacadeTextures('cream-green', maxAniso);
    const texOchre = createFacadeTextures('ochre-brown', maxAniso);
    const texSand = createFacadeTextures('sand-brown', maxAniso);
    const texTerracotta = createFacadeTextures('terracotta-green', maxAniso);
    const texTufo = createFacadeTextures('raw-tufo', maxAniso);
    const roofMap = createRoofTexture(maxAniso);

    const wallBuckets: Record<BuildingStyle, THREE.BufferGeometry[]> = {
      'chiesa-madre': [],
      church: [],
      municipio: [],
      'plaster-cream': [],
      'plaster-ochre': [],
      'plaster-sand': [],
      'plaster-terracotta': [],
      'raw-tufo': [],
    };
    const roofGeos: THREE.BufferGeometry[] = [];
    const domeGeos: THREE.BufferGeometry[] = [];

    const balconySpots: Array<{ x: number; y: number; z: number; angle: number }> = [];
    const shopSpots: Array<{ x: number; y: number; z: number; angle: number; color: string; kindIdx: number }> = [];

    for (const b of this.osm.buildings) {
      const shapePts: THREE.Vector2[] = [];
      for (const p of b.points) {
        const last = shapePts[shapePts.length - 1];
        if (!last || Math.hypot(p.x - last.x, -p.z - last.y) > 0.25) {
          shapePts.push(new THREE.Vector2(p.x, -p.z));
        }
      }
      if (shapePts.length < 3) continue;
      if (Math.abs(THREE.ShapeUtils.area(shapePts)) < 2.0) continue;

      let minTerrain = Infinity;
      let maxTerrain = -Infinity;
      for (const p of b.points) {
        const h = this.terrain.getHeight(p.x, p.z);
        if (h < minTerrain) minTerrain = h;
        if (h > maxTerrain) maxTerrain = h;
      }
      const ch = this.terrain.getHeight(b.center.x, b.center.z);
      if (ch < minTerrain) minTerrain = ch;
      if (ch > maxTerrain) maxTerrain = ch;

      const baseY = minTerrain - 3.2;
      const topY = maxTerrain + b.height;
      const extrudeDepth = Math.max(2.6, topY - baseY);

      const shape = new THREE.Shape(shapePts);
      const wallGeo = new THREE.ExtrudeGeometry(shape, {
        depth: extrudeDepth,
        bevelEnabled: false,
        curveSegments: 1,
      });
      wallGeo.rotateX(-Math.PI / 2);
      wallGeo.translate(0, baseY, 0);
      wallBuckets[b.style].push(wallGeo);

      const roofGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.25,
        bevelEnabled: true,
        bevelThickness: b.style === 'church' || b.style === 'chiesa-madre' ? 1.8 : 1.15,
        bevelSize: -0.65,
        bevelSegments: 2,
        curveSegments: 1,
      });
      roofGeo.rotateX(-Math.PI / 2);
      roofGeo.translate(0, topY + 0.04, 0);
      roofGeos.push(roofGeo);

      if (b.style === 'church') {
        const tower = new THREE.BoxGeometry(3.8, 7.2, 3.8);
        tower.translate(b.center.x + 3.0, topY + 3.4, b.center.z);
        wallBuckets.church.push(tower);

        const dome = new THREE.ConeGeometry(2.6, 3.6, 4);
        dome.rotateY(Math.PI / 4);
        dome.translate(b.center.x + 3.0, topY + 8.6, b.center.z);
        domeGeos.push(dome);
      }

      if ((b.hasBalconies || Boolean(b.defaultShop)) && b.points.length >= 3) {
        let bestEdgeIdx = 0;
        let bestEdgeLen = 0;
        for (let i = 0; i < b.points.length; i++) {
          const p0 = b.points[i];
          const p1 = b.points[(i + 1) % b.points.length];
          const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
          if (len > bestEdgeLen && len > 4.2) {
            bestEdgeLen = len;
            bestEdgeIdx = i;
          }
        }

        if (bestEdgeLen > 4.2) {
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
          const facadeAngle = Math.atan2(nx, nz);

          if (b.hasBalconies && balconySpots.length < 1800) {
            const floors = Math.min(3, Math.max(1, b.levels - 1));
            for (let fl = 1; fl <= floors; fl++) {
              const fy = maxTerrain + fl * 3.15 + 0.15;
              if (fy > topY - 1.0) continue;
              const balCount = bestEdgeLen > 10 ? 2 : 1;
              for (let k = 0; k < balCount; k++) {
                const t = balCount === 1 ? 0.5 : k === 0 ? 0.3 : 0.7;
                balconySpots.push({
                  x: p0.x + ex * t + nx * 0.42,
                  y: fy,
                  z: p0.z + ez * t + nz * 0.42,
                  angle: facadeAngle,
                });
              }
            }
          }

          if (b.defaultShop && shopSpots.length < 220) {
            const sx = midX + nx * 0.45;
            const sz = midZ + nz * 0.45;
            const sy = this.terrain.getHeight(sx, sz);
            const awningPalette = ['#993d2b', '#2f4f4f', '#b45309', '#3f6212', '#1e3a5f'];
            shopSpots.push({
              x: sx,
              y: sy,
              z: sz,
              angle: facadeAngle,
              color: awningPalette[b.id % awningPalette.length],
              kindIdx: b.id % 4,
            });
          }
        }
      }
    }

    const styleConfigs: Array<{
      style: BuildingStyle;
      tex: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
      color: string;
      roughness: number;
    }> = [
      { style: 'plaster-cream', tex: texCream, color: '#ffffff', roughness: 0.84 },
      { style: 'plaster-ochre', tex: texOchre, color: '#ffffff', roughness: 0.86 },
      { style: 'plaster-sand', tex: texSand, color: '#ffffff', roughness: 0.85 },
      { style: 'plaster-terracotta', tex: texTerracotta, color: '#ffffff', roughness: 0.85 },
      { style: 'raw-tufo', tex: texTufo, color: '#ffffff', roughness: 0.94 },
      { style: 'church', tex: texCream, color: '#f3e7d1', roughness: 0.78 },
      { style: 'chiesa-madre', tex: texCream, color: '#f5ead6', roughness: 0.74 },
      { style: 'municipio', tex: texCream, color: '#efe2cb', roughness: 0.76 },
    ];

    for (const cfg of styleConfigs) {
      const merged = safeMerge(wallBuckets[cfg.style]);
      if (!merged) continue;
      const mat = new THREE.MeshStandardMaterial({
        map: cfg.tex.map,
        emissiveMap: cfg.tex.emissiveMap,
        emissive: new THREE.Color('#ffbe66'),
        emissiveIntensity: 0,
        color: cfg.color,
        roughness: cfg.roughness,
        metalness: 0.02,
      });
      this.buildingMaterials.push(mat);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(mesh);
    }

    const mergedRoofs = safeMerge(roofGeos);
    if (mergedRoofs) {
      const roofMesh = new THREE.Mesh(
        mergedRoofs,
        new THREE.MeshStandardMaterial({
          map: roofMap,
          color: '#c76944',
          roughness: 0.72,
          metalness: 0.03,
        })
      );
      roofMesh.castShadow = !this.isSoftwareGl;
      roofMesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(roofMesh);
    }

    const mergedDomes = safeMerge(domeGeos);
    if (mergedDomes) {
      const domeMesh = new THREE.Mesh(
        mergedDomes,
        new THREE.MeshStandardMaterial({ color: '#8f5238', roughness: 0.58 })
      );
      domeMesh.castShadow = !this.isSoftwareGl;
      this.scene.add(domeMesh);
    }

    // 3D Balconies (stone slab + wrought-iron railings)
    if (balconySpots.length > 0) {
      const slabGeo = new THREE.BoxGeometry(2.3, 0.16, 0.9);
      const slabMat = new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.82 });

      const railFront = new THREE.BoxGeometry(2.3, 0.07, 0.07);
      railFront.translate(0, 0.92, 0.42);
      const railSideL = new THREE.BoxGeometry(0.06, 0.07, 0.88);
      railSideL.translate(-1.12, 0.92, 0);
      const railSideR = new THREE.BoxGeometry(0.06, 0.07, 0.88);
      railSideR.translate(1.12, 0.92, 0);
      const bars: THREE.BufferGeometry[] = [railFront, railSideL, railSideR];
      for (let bx = -1.0; bx <= 1.01; bx += 0.33) {
        const bar = new THREE.BoxGeometry(0.04, 0.86, 0.04);
        bar.translate(bx, 0.48, 0.42);
        bars.push(bar);
      }
      const railGeo = safeMerge(bars)!;
      const railMat = new THREE.MeshStandardMaterial({
        color: '#202225',
        roughness: 0.45,
        metalness: 0.78,
      });

      const slabs = new THREE.InstancedMesh(slabGeo, slabMat, balconySpots.length);
      const rails = new THREE.InstancedMesh(railGeo, railMat, balconySpots.length);
      slabs.castShadow = !this.isSoftwareGl;

      for (let i = 0; i < balconySpots.length; i++) {
        const bs = balconySpots[i];
        _dummy.position.set(bs.x, bs.y, bs.z);
        _dummy.rotation.set(0, bs.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        slabs.setMatrixAt(i, _dummy.matrix);
        rails.setMatrixAt(i, _dummy.matrix);
      }
      slabs.instanceMatrix.needsUpdate = true;
      rails.instanceMatrix.needsUpdate = true;
      slabs.computeBoundingSphere();
      rails.computeBoundingSphere();
      this.scene.add(slabs, rails);
    }

    // Ground-floor shopfronts, awnings, and local activity signs (Bar, Tabacchi, Panificio, Farmacia)
    if (shopSpots.length > 0) {
      const vitrineGeo = new THREE.BoxGeometry(3.4, 2.5, 0.25);
      vitrineGeo.translate(0, 1.35, -0.2);
      const vitrineMat = new THREE.MeshStandardMaterial({
        color: '#1b232b',
        emissive: '#ffb85c',
        emissiveIntensity: 0.25,
        roughness: 0.25,
        metalness: 0.4,
      });

      const awningGeo = new THREE.BoxGeometry(3.6, 0.18, 1.35);
      awningGeo.rotateX(0.28);
      awningGeo.translate(0, 2.75, 0.45);
      const awningMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });

      const vitrines = new THREE.InstancedMesh(vitrineGeo, vitrineMat, shopSpots.length);
      const awnings = new THREE.InstancedMesh(awningGeo, awningMat, shopSpots.length);

      const signLabels = ['BAR', 'TABACCHI', 'PANIFICIO', 'FARMACIA'] as const;
      const signGroups: Array<typeof shopSpots> = [[], [], [], []];

      for (let i = 0; i < shopSpots.length; i++) {
        const ss = shopSpots[i];
        _dummy.position.set(ss.x, ss.y + 0.2, ss.z);
        _dummy.rotation.set(0, ss.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        vitrines.setMatrixAt(i, _dummy.matrix);
        awnings.setMatrixAt(i, _dummy.matrix);
        awnings.setColorAt(i, _colorA.set(ss.color));
        signGroups[ss.kindIdx].push(ss);
      }
      vitrines.instanceMatrix.needsUpdate = true;
      awnings.instanceMatrix.needsUpdate = true;
      if (awnings.instanceColor) awnings.instanceColor.needsUpdate = true;
      vitrines.computeBoundingSphere();
      awnings.computeBoundingSphere();
      this.scene.add(vitrines, awnings);

      const signGeo = new THREE.BoxGeometry(2.6, 0.65, 0.12);
      signGeo.translate(0, 3.35, 0.12);
      for (let k = 0; k < 4; k++) {
        const list = signGroups[k];
        if (list.length === 0) continue;
        const signTex = createShopSignTexture(signLabels[k], maxAniso);
        const sMesh = new THREE.InstancedMesh(
          signGeo,
          new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }),
          list.length
        );
        for (let i = 0; i < list.length; i++) {
          const ss = list[i];
          _dummy.position.set(ss.x, ss.y + 0.2, ss.z);
          _dummy.rotation.set(0, ss.angle, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          sMesh.setMatrixAt(i, _dummy.matrix);
        }
        sMesh.instanceMatrix.needsUpdate = true;
        sMesh.computeBoundingSphere();
        this.scene.add(sMesh);
      }
    }
  }

  private buildChurchMonument(
    pos: { x: number; z: number },
    lookAtPos: { x: number; z: number },
    scale: number,
    towerSide: number,
    hasDomedSpire: boolean
  ) {
    const groundY = this.terrain.getHeight(pos.x, pos.z);
    const group = new THREE.Group();
    group.position.set(pos.x, groundY, pos.z);
    group.rotation.y = Math.atan2(lookAtPos.x - pos.x, lookAtPos.z - pos.z);
    group.scale.setScalar(scale);

    const stoneMat = new THREE.MeshStandardMaterial({ color: '#efe3cd', roughness: 0.74 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#dccab0', roughness: 0.68 });
    const portalMat = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.78 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#b45a3c', roughness: 0.72 });

    // Entrance steps
    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(11 - s * 0.8, 0.35, 1.4), trimMat);
      step.position.set(0, 0.18 + s * 0.32, 7.6 - s * 0.65);
      step.receiveShadow = true;
      group.add(step);
    }

    // Main facade screen
    const facade = new THREE.Mesh(new THREE.BoxGeometry(15.2, 18.8, 2.0), stoneMat);
    facade.position.set(0, 9.4, 5.8);
    facade.castShadow = !this.isSoftwareGl;
    facade.receiveShadow = !this.isSoftwareGl;
    group.add(facade);

    // 4 Vertical pilasters
    for (const px of [-6.4, -2.6, 2.6, 6.4]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.95, 17.6, 0.55), trimMat);
      pil.position.set(px, 8.9, 6.85);
      group.add(pil);
    }

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(16.0, 0.85, 2.3), trimMat);
    cornice.position.set(0, 18.7, 5.9);
    group.add(cornice);

    // Triangular pediment
    const pedShape = new THREE.Shape([
      new THREE.Vector2(-7.8, 0),
      new THREE.Vector2(7.8, 0),
      new THREE.Vector2(0, 4.2),
    ]);
    const pediment = new THREE.Mesh(
      new THREE.ExtrudeGeometry(pedShape, { depth: 1.6, bevelEnabled: false }),
      stoneMat
    );
    pediment.position.set(0, 19.1, 5.05);
    pediment.castShadow = !this.isSoftwareGl;
    group.add(pediment);

    // Cross finial
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), trimMat);
    crossV.position.set(0, 24.2, 5.9);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.26, 0.28), trimMat);
    crossH.position.set(0, 24.5, 5.9);
    group.add(crossV, crossH);

    // Central portal + upper rose window
    const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.6, 0.6), trimMat);
    portalFrame.position.set(0, 3.6, 6.75);
    const portalDoor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.6, 0.65), portalMat);
    portalDoor.position.set(0, 3.2, 6.85);
    const upperWindow = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.5, 16), portalMat);
    upperWindow.rotation.x = Math.PI / 2;
    upperWindow.position.set(0, 13.6, 6.78);
    group.add(portalFrame, portalDoor, upperWindow);

    // Towering lateral bell tower
    const tx = 9.4 * towerSide;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 26.5, 4.4), stoneMat);
    tower.position.set(tx, 13.25, 3.4);
    tower.castShadow = !this.isSoftwareGl;
    group.add(tower);

    const belfryCap = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.65, 4.8), trimMat);
    belfryCap.position.set(tx, 26.5, 3.4);
    const spire = hasDomedSpire
      ? new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), roofMat)
      : new THREE.Mesh(new THREE.ConeGeometry(3.1, 4.4, 4), roofMat);
    if (!hasDomedSpire) spire.rotation.y = Math.PI / 4;
    spire.position.set(tx, hasDomedSpire ? 28.0 : 29.0, 3.4);
    group.add(belfryCap, spire);

    const clockFace = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 0.2, 16),
      new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.4 })
    );
    clockFace.rotation.x = Math.PI / 2;
    clockFace.position.set(tx, 20.5, 5.65);
    group.add(clockFace);

    this.scene.add(group);
  }

  private buildHistoricChurches() {
    const pg = this.osm.piazzaGaribaldiCenter;
    // 1. Chiesa Madre (Maria SS. della Catena) on NE side of Piazza Garibaldi
    this.buildChurchMonument(this.osm.chiesaMadreCenter, pg, 1.0, 1, false);
    // 2. Chiesa del Santissimo Crocifisso
    this.buildChurchMonument(this.osm.crocifissoCenter, pg, 0.85, -1, true);
    // 3. Chiesa di San Giovanni Bosco (Oratorio Salesiano)
    this.buildChurchMonument(this.osm.sanGiovanniBoscoCenter, pg, 0.9, 1, false);
  }

  private buildMunicipioPalazzo() {
    // Palazzo di Città (Municipio) facing Piazza Garibaldi
    const mu = this.osm.municipioCenter;
    const pg = this.osm.piazzaGaribaldiCenter;
    const groundY = this.terrain.getHeight(mu.x, mu.z);

    const group = new THREE.Group();
    group.position.set(mu.x, groundY, mu.z);
    group.rotation.y = Math.atan2(pg.x - mu.x, pg.z - mu.z);

    const wallMat = new THREE.MeshStandardMaterial({ color: '#efe2cb', roughness: 0.76 });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#d5c4a8', roughness: 0.7 });
    const archDark = new THREE.MeshStandardMaterial({ color: '#2b2420', roughness: 0.8 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1f2124', roughness: 0.45, metalness: 0.78 });

    // Main historic institutional facade
    const body = new THREE.Mesh(new THREE.BoxGeometry(20, 13.5, 11), wallMat);
    body.position.set(0, 6.75, 0);
    body.castShadow = !this.isSoftwareGl;
    body.receiveShadow = !this.isSoftwareGl;
    group.add(body);

    // Cornice & institutional parapet clock crest
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.7, 11.6), trimMat);
    cornice.position.set(0, 13.5, 0);
    const crest = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 0.9), trimMat);
    crest.position.set(0, 14.8, 5.2);
    const clock = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.68, 0.25, 16),
      new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.4 })
    );
    clock.rotation.x = Math.PI / 2;
    clock.position.set(0, 14.8, 5.65);
    group.add(cornice, crest, clock);

    // Ground-floor arched portals (3 bays)
    for (const ax of [-5.2, 0, 5.2]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.5), trimMat);
      frame.position.set(ax, 2.3, 5.55);
      const portal = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.6, 0.6), archDark);
      portal.position.set(ax, 1.9, 5.62);
      group.add(frame, portal);
    }

    // Central Honor Balcony (balcone centrale d'onore)
    const honorSlab = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 1.45), trimMat);
    honorSlab.position.set(0, 5.4, 6.15);
    const honorRail = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.95, 0.12), ironMat);
    honorRail.position.set(0, 6.0, 6.8);
    group.add(honorSlab, honorRail);

    // 3 Official Flags: Italy (green/white/red), EU (blue), Sicily (red/yellow)
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 3.8, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#d4d4d8', metalness: 0.8, roughness: 0.3 });

    const createFlag = (xPos: number, bands: string[]) => {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(xPos, 7.2, 6.55);
      pole.rotation.x = 0.28;
      group.add(pole);

      const c = document.createElement('canvas');
      c.width = 96;
      c.height = 64;
      const ctx = c.getContext('2d')!;
      if (bands.length === 3) {
        bands.forEach((col, i) => {
          ctx.fillStyle = col;
          ctx.fillRect(i * 32, 0, 32, 64);
        });
      } else if (bands.length === 2) {
        // Sicilian yellow & red diagonal
        ctx.fillStyle = bands[0];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(96, 0);
        ctx.lineTo(0, 64);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = bands[1];
        ctx.beginPath();
        ctx.moveTo(96, 0);
        ctx.lineTo(96, 64);
        ctx.lineTo(0, 64);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = bands[0];
        ctx.fillRect(0, 0, 96, 64);
        ctx.fillStyle = '#facc15';
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          ctx.fillRect(48 + Math.cos(a) * 18 - 2, 32 + Math.sin(a) * 18 - 2, 4, 4);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const flagMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.3, 0.85),
        new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.7 })
      );
      flagMesh.position.set(xPos + 0.62, 8.35, 7.05);
      group.add(flagMesh);
    };

    createFlag(-1.7, ['#16a34a', '#ffffff', '#dc2626']); // Italia
    createFlag(0, ['#1d4ed8']); // Europa
    createFlag(1.7, ['#dc2626', '#facc15']); // Sicilia

    this.scene.add(group);
  }

  private buildPiazzaGaribaldiFurniture() {
    const pg = this.osm.piazzaGaribaldiCenter;

    // 1. Monumento ai Caduti
    const monX = pg.x - 10;
    const monZ = pg.z + 6;
    const monY = this.terrain.getHeight(monX, monZ);
    const monGroup = new THREE.Group();
    monGroup.position.set(monX, monY + 0.32, monZ);

    const marbleMat = new THREE.MeshStandardMaterial({ color: '#e8dfd1', roughness: 0.58 });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#5c4938', roughness: 0.38, metalness: 0.72 });

    const base1 = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.45, 6.2), marbleMat);
    base1.position.y = 0.22;
    const base2 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.65, 4.2), marbleMat);
    base2.position.y = 0.75;
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.2), marbleMat);
    pedestal.position.y = 2.15;
    const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.92, 4.4, 4), marbleMat);
    obelisk.rotation.y = Math.PI / 4;
    obelisk.position.y = 5.4;
    const statueTop = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), bronzeMat);
    statueTop.position.y = 7.85;
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.3, 0.15), bronzeMat);
    plaque.position.set(0, 2.2, 1.12);
    monGroup.add(base1, base2, pedestal, obelisk, statueTop, plaque);
    monGroup.traverse((c) => {
      if (c instanceof THREE.Mesh) c.castShadow = !this.isSoftwareGl;
    });
    this.scene.add(monGroup);

    // 2. Flowerbeds + Benches
    const aiuolaCenters = [
      { x: pg.x - 16, z: pg.z - 10 },
      { x: pg.x + 15, z: pg.z + 10 },
      { x: pg.x - 15, z: pg.z + 14 },
    ];
    const curbMat = new THREE.MeshStandardMaterial({ color: '#dcd2c0', roughness: 0.82 });
    const soilMat = new THREE.MeshStandardMaterial({ color: '#4d3b2b', roughness: 0.95 });

    for (const ac of aiuolaCenters) {
      const ay = this.terrain.getHeight(ac.x, ac.z) + 0.32;
      const border = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.35, 4.6), curbMat);
      border.position.set(ac.x, ay + 0.17, ac.z);
      const soil = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.38, 3.9), soilMat);
      soil.position.set(ac.x, ay + 0.18, ac.z);
      this.scene.add(border, soil);
    }

    const seatGeo = new THREE.BoxGeometry(1.9, 0.1, 0.55);
    seatGeo.translate(0, 0.46, 0);
    const backGeo = new THREE.BoxGeometry(1.9, 0.45, 0.08);
    backGeo.translate(0, 0.72, -0.24);
    const benchWoodGeo = safeMerge([seatGeo, backGeo])!;
    const legL = new THREE.BoxGeometry(0.1, 0.46, 0.5);
    legL.translate(-0.78, 0.23, 0);
    const legR = new THREE.BoxGeometry(0.1, 0.46, 0.5);
    legR.translate(0.78, 0.23, 0);
    const benchIronGeo = safeMerge([legL, legR])!;

    const benchPositions = [
      { x: pg.x - 19, z: pg.z - 4, rot: Math.PI / 2 },
      { x: pg.x - 19, z: pg.z + 4, rot: Math.PI / 2 },
      { x: pg.x - 5, z: pg.z - 15, rot: 0 },
      { x: pg.x + 5, z: pg.z - 15, rot: 0 },
      { x: pg.x + 18, z: pg.z + 2, rot: -Math.PI / 2 },
      { x: pg.x + 6, z: pg.z + 15, rot: Math.PI },
      { x: pg.x - 6, z: pg.z + 15, rot: Math.PI },
    ];
    const benchWoodInst = new THREE.InstancedMesh(
      benchWoodGeo,
      new THREE.MeshStandardMaterial({ color: '#784b2a', roughness: 0.78 }),
      benchPositions.length
    );
    const benchIronInst = new THREE.InstancedMesh(
      benchIronGeo,
      new THREE.MeshStandardMaterial({ color: '#1e2022', roughness: 0.45, metalness: 0.7 }),
      benchPositions.length
    );
    for (let i = 0; i < benchPositions.length; i++) {
      const bp = benchPositions[i];
      _dummy.position.set(bp.x, this.terrain.getHeight(bp.x, bp.z) + 0.34, bp.z);
      _dummy.rotation.set(0, bp.rot, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      benchWoodInst.setMatrixAt(i, _dummy.matrix);
      benchIronInst.setMatrixAt(i, _dummy.matrix);
    }
    benchWoodInst.instanceMatrix.needsUpdate = true;
    benchIronInst.instanceMatrix.needsUpdate = true;
    this.scene.add(benchWoodInst, benchIronInst);

    // 3. Palm trees
    const palmSpots = [
      { x: pg.x - 16, z: pg.z - 10 },
      { x: pg.x + 15, z: pg.z + 10 },
      { x: pg.x - 15, z: pg.z + 14 },
      { x: pg.x + 17, z: pg.z - 12 },
    ];
    const pTrunk = new THREE.CylinderGeometry(0.22, 0.36, 7.2, 7);
    pTrunk.translate(0, 3.6, 0);
    const frondGeos: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 7; f++) {
      const fr = new THREE.BoxGeometry(0.55, 0.08, 3.2);
      fr.translate(0, 0, 1.5);
      fr.rotateX(0.32);
      fr.rotateY((f / 7) * Math.PI * 2);
      fr.translate(0, 7.2, 0);
      frondGeos.push(fr);
    }
    const pCrown = safeMerge(frondGeos)!;
    const pTrunks = new THREE.InstancedMesh(
      pTrunk,
      new THREE.MeshStandardMaterial({ color: '#7a634b', roughness: 0.9 }),
      palmSpots.length
    );
    const pCrowns = new THREE.InstancedMesh(
      pCrown,
      new THREE.MeshStandardMaterial({ color: '#4d7c3f', roughness: 0.78 }),
      palmSpots.length
    );
    pTrunks.castShadow = !this.isSoftwareGl;
    pCrowns.castShadow = !this.isSoftwareGl;
    for (let i = 0; i < palmSpots.length; i++) {
      const ps = palmSpots[i];
      _dummy.position.set(ps.x, this.terrain.getHeight(ps.x, ps.z) + 0.34, ps.z);
      _dummy.rotation.set(0, i * 0.9, 0);
      _dummy.scale.setScalar(0.95 + (i % 2) * 0.12);
      _dummy.updateMatrix();
      pTrunks.setMatrixAt(i, _dummy.matrix);
      pCrowns.setMatrixAt(i, _dummy.matrix);
    }
    pTrunks.instanceMatrix.needsUpdate = true;
    pCrowns.instanceMatrix.needsUpdate = true;
    this.scene.add(pTrunks, pCrowns);

    // 4. Bar Dehors
    const dehorsSpots = [
      { x: pg.x - 19, z: pg.z - 16 },
      { x: pg.x - 15, z: pg.z - 16 },
      { x: pg.x + 12, z: pg.z + 18 },
      { x: pg.x + 16, z: pg.z + 18 },
      { x: pg.x + 25, z: pg.z - 55 },
      { x: pg.x + 28, z: pg.z - 60 },
    ];
    const paraPole = new THREE.CylinderGeometry(0.05, 0.05, 2.35, 6);
    paraPole.translate(0, 1.18, 0);
    const tableTop = new THREE.CylinderGeometry(0.55, 0.55, 0.06, 10);
    tableTop.translate(0, 0.76, 0);
    const paraBase = safeMerge([paraPole, tableTop])!;
    const paraCanopy = new THREE.ConeGeometry(1.45, 0.55, 8);
    paraCanopy.translate(0, 2.45, 0);

    const dehorsBaseInst = new THREE.InstancedMesh(
      paraBase,
      new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.6 }),
      dehorsSpots.length
    );
    const dehorsCanopyInst = new THREE.InstancedMesh(
      paraCanopy,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }),
      dehorsSpots.length
    );
    for (let i = 0; i < dehorsSpots.length; i++) {
      const ds = dehorsSpots[i];
      _dummy.position.set(ds.x, this.terrain.getHeight(ds.x, ds.z) + 0.34, ds.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      dehorsBaseInst.setMatrixAt(i, _dummy.matrix);
      dehorsCanopyInst.setMatrixAt(i, _dummy.matrix);
      dehorsCanopyInst.setColorAt(i, _colorA.set(i % 2 === 0 ? '#f5efe2' : '#b45309'));
    }
    dehorsBaseInst.instanceMatrix.needsUpdate = true;
    dehorsCanopyInst.instanceMatrix.needsUpdate = true;
    if (dehorsCanopyInst.instanceColor) dehorsCanopyInst.instanceColor.needsUpdate = true;
    this.scene.add(dehorsBaseInst, dehorsCanopyInst);

    // 5. Historic dark cast-iron streetlamps
    const lampSpots: Array<{ x: number; z: number }> = [
      { x: pg.x - 21, z: pg.z - 13 },
      { x: pg.x + 21, z: pg.z - 13 },
      { x: pg.x - 21, z: pg.z + 13 },
      { x: pg.x + 21, z: pg.z + 13 },
    ];
    for (const r of this.osm.roads) {
      if (!r.isMainAxis && r.roadClass !== 'pedestrian') continue;
      for (let i = 0; i < r.points.length; i += 2) {
        if (lampSpots.length >= 170) break;
        const p = r.points[i];
        lampSpots.push({ x: p.x + r.width * 0.56, z: p.z + 0.8 });
      }
    }

    const postBase = new THREE.CylinderGeometry(0.16, 0.26, 0.9, 6);
    postBase.translate(0, 0.45, 0);
    const postShaft = new THREE.CylinderGeometry(0.06, 0.11, 4.3, 6);
    postShaft.translate(0, 3.05, 0);
    const bracket = new THREE.BoxGeometry(0.75, 0.08, 0.08);
    bracket.translate(0.32, 5.1, 0);
    const poleGeo = safeMerge([postBase, postShaft, bracket])!;
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#1b1d20',
      roughness: 0.4,
      metalness: 0.8,
    });

    const bulbGeo = new THREE.CylinderGeometry(0.18, 0.12, 0.38, 6);
    bulbGeo.translate(0.62, 5.32, 0);
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: new THREE.Color('#ffaa38'),
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSpots.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, this.lampBulbMat, lampSpots.length);
    for (let i = 0; i < lampSpots.length; i++) {
      const s = lampSpots[i];
      _dummy.position.set(s.x, this.terrain.getHeight(s.x, s.z) + 0.32, s.z);
      _dummy.rotation.set(0, (i % 4) * (Math.PI / 2), 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      poles.setMatrixAt(i, _dummy.matrix);
      bulbs.setMatrixAt(i, _dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    bulbs.computeBoundingSphere();
    this.scene.add(poles, bulbs);
  }

  private buildVillaComunale() {
    // Villa Comunale (Giardini Pubblici) with lawn, gravel walkways, flowerbeds, benches, tall trees
    const vc = this.osm.villaComunaleCenter;
    const baseY = this.terrain.getHeight(vc.x, vc.z) + 0.26;

    const group = new THREE.Group();
    group.position.set(vc.x, baseY, vc.z);

    // Manicured lawn platform + stone retaining edge
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(52, 0.65, 42),
      new THREE.MeshStandardMaterial({ color: '#d5cbb8', roughness: 0.85 })
    );
    edge.position.y = -0.15;
    const lawn = new THREE.Mesh(
      new THREE.BoxGeometry(49, 0.45, 39),
      new THREE.MeshStandardMaterial({ color: '#5b7a42', roughness: 0.9 })
    );
    lawn.position.y = 0.02;
    lawn.receiveShadow = !this.isSoftwareGl;
    group.add(edge, lawn);

    // Cross pedestrian paths (vialetti pedonali) + central fountain basin
    const pathMat = new THREE.MeshStandardMaterial({ color: '#ded4c2', roughness: 0.8 });
    const pathX = new THREE.Mesh(new THREE.BoxGeometry(49, 0.08, 4.2), pathMat);
    pathX.position.y = 0.28;
    const pathZ = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.08, 39), pathMat);
    pathZ.position.y = 0.28;
    const fountainBase = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 4.2, 0.65, 16),
      new THREE.MeshStandardMaterial({ color: '#e5ddd0', roughness: 0.72 })
    );
    fountainBase.position.y = 0.52;
    const fountainWater = new THREE.Mesh(
      new THREE.CylinderGeometry(3.3, 3.3, 0.68, 16),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.15, metalness: 0.2 })
    );
    fountainWater.position.y = 0.54;
    group.add(pathX, pathZ, fountainBase, fountainWater);

    // Tall trees (alberi ad alto fusto) in the four quadrants
    const treeMatTrunk = new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.92 });
    const treeMatLeaf = new THREE.MeshStandardMaterial({ color: '#3f6234', roughness: 0.82 });
    const treeCoords = [
      [-16, -12], [-8, -13], [-18, -5],
      [16, -12], [9, -13], [18, -5],
      [-16, 12], [-9, 13], [-18, 5],
      [16, 12], [8, 13], [18, 5],
    ];
    for (const [tx, tz] of treeCoords) {
      const tTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 4.8, 6), treeMatTrunk);
      tTrunk.position.set(tx, 2.4, tz);
      const tCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.8, 0), treeMatLeaf);
      tCrown.position.set(tx, 6.1, tz);
      tTrunk.castShadow = !this.isSoftwareGl;
      tCrown.castShadow = !this.isSoftwareGl;
      group.add(tTrunk, tCrown);
    }

    // Villa benches along paths
    const bMat = new THREE.MeshStandardMaterial({ color: '#784b2a', roughness: 0.78 });
    for (const [bx, bz, rot] of [
      [-10, 3.2, 0], [10, 3.2, 0], [-10, -3.2, Math.PI], [10, -3.2, Math.PI],
      [3.2, 10, -Math.PI / 2], [-3.2, -10, Math.PI / 2],
    ]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.5, 0.65), bMat);
      bench.position.set(bx, 0.5, bz);
      bench.rotation.y = rot;
      group.add(bench);
    }

    this.scene.add(group);
  }

  private buildBelvedereAndDryStoneWalls() {
    // Belvedere panoramic terrace + dry stone walls (muretti a secco) + iron parapets overlooking countryside
    const bv = this.osm.belvedereCenter;
    const baseY = this.terrain.getHeight(bv.x, bv.z);

    const group = new THREE.Group();
    group.position.set(bv.x, baseY + 0.25, bv.z);

    const stoneMat = new THREE.MeshStandardMaterial({ color: '#cfc4af', roughness: 0.88 });
    const dryWallMat = new THREE.MeshStandardMaterial({ color: '#b8ac96', roughness: 0.94 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1f2124', roughness: 0.45, metalness: 0.8 });

    // Paved belvedere terrace
    const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 24), stoneMat);
    deck.position.y = -0.35;
    deck.receiveShadow = !this.isSoftwareGl;
    group.add(deck);

    // Dry stone parapet base + dark iron railing along eastern cliff view
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 24), dryWallMat);
    wall.position.set(7.7, 0.75, 0);
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 24), ironMat);
    railTop.position.set(7.7, 1.55, 0);
    group.add(wall, railTop);

    for (let z = -11; z <= 11; z += 2.2) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.08), ironMat);
      post.position.set(7.7, 1.32, z);
      group.add(post);
    }

    // Perimeter dry-stone walls (muretti a secco) along outer ridge roads
    const murettoGeo = new THREE.BoxGeometry(10, 0.95, 0.65);
    const wallSpots: Array<{ x: number; z: number; rot: number }> = [];
    for (let i = 0; i < 60; i++) {
      const ang = (i / 60) * Math.PI * 2;
      const rad = 540 + (i % 5) * 45;
      wallSpots.push({ x: Math.cos(ang) * rad, z: Math.sin(ang) * rad, rot: ang + Math.PI / 2 });
    }
    const wallInst = new THREE.InstancedMesh(murettoGeo, dryWallMat, wallSpots.length);
    for (let i = 0; i < wallSpots.length; i++) {
      const ws = wallSpots[i];
      _dummy.position.set(ws.x, this.terrain.getHeight(ws.x, ws.z) + 0.35, ws.z);
      _dummy.rotation.set(0, ws.rot, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      wallInst.setMatrixAt(i, _dummy.matrix);
    }
    wallInst.instanceMatrix.needsUpdate = true;
    wallInst.computeBoundingSphere();
    this.scene.add(group, wallInst);
  }

  private buildCountrysideOrchardsAndVineyards() {
    // 1. Filari di ulivi e mandorli (ordered Sicilian orchard rows!)
    const orchardSpots: Array<{ x: number; z: number; scale: number; isAlmond: boolean }> = [];
    for (let row = 0; row < 28; row++) {
      const ang = row * 0.225;
      const baseR = 660 + (row % 4) * 190;
      for (let col = 0; col < 10; col++) {
        const r = baseR + col * 38;
        const x = Math.cos(ang) * r + col * 8;
        const z = Math.sin(ang) * r - col * 6;
        orchardSpots.push({
          x,
          z,
          scale: 0.85 + ((row + col) % 4) * 0.08,
          isAlmond: row % 3 === 0,
        });
      }
    }

    if (orchardSpots.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.0, 6);
      trunkGeo.translate(0, 1.0, 0);
      const crownA = new THREE.DodecahedronGeometry(1.5, 0);
      crownA.translate(0, 2.85, 0);
      const crownB = new THREE.DodecahedronGeometry(1.1, 0);
      crownB.translate(0.55, 3.6, -0.35);
      const crownGeo = safeMerge([crownA, crownB])!;

      const trunks = new THREE.InstancedMesh(
        trunkGeo,
        new THREE.MeshStandardMaterial({ color: '#5b4331', roughness: 0.92 }),
        orchardSpots.length
      );
      const crowns = new THREE.InstancedMesh(
        crownGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }),
        orchardSpots.length
      );
      trunks.castShadow = !this.isSoftwareGl;
      crowns.castShadow = !this.isSoftwareGl;

      const olivePal = ['#6e8554', '#5c7546', '#7b9162'];
      const almondPal = ['#9ab079', '#dfd1c0', '#8aa368'];
      for (let i = 0; i < orchardSpots.length; i++) {
        const os = orchardSpots[i];
        _dummy.position.set(os.x, this.terrain.getHeight(os.x, os.z), os.z);
        _dummy.rotation.set(0, i * 1.15, 0);
        _dummy.scale.setScalar(os.scale);
        _dummy.updateMatrix();
        trunks.setMatrixAt(i, _dummy.matrix);
        crowns.setMatrixAt(i, _dummy.matrix);
        const pal = os.isAlmond ? almondPal : olivePal;
        crowns.setColorAt(i, _colorA.set(pal[i % pal.length]));
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      crowns.computeBoundingSphere();
      this.scene.add(trunks, crowns);
    }

    // 2. Vigneti (ordered Sicilian vineyard trellised rows!)
    const vineRows: Array<{ x: number; z: number; rot: number }> = [];
    for (let patch = 0; patch < 14; patch++) {
      const ang = patch * 0.45 + 0.25;
      const dist = 760 + (patch % 3) * 260;
      const px = Math.cos(ang) * dist;
      const pz = Math.sin(ang) * dist;
      for (let r = -3; r <= 3; r++) {
        vineRows.push({
          x: px + Math.cos(ang + Math.PI / 2) * r * 5.2,
          z: pz + Math.sin(ang + Math.PI / 2) * r * 5.2,
          rot: ang,
        });
      }
    }
    if (vineRows.length > 0) {
      const vineGeo = new THREE.BoxGeometry(1.1, 1.35, 22);
      vineGeo.translate(0, 0.72, 0);
      const vineInst = new THREE.InstancedMesh(
        vineGeo,
        new THREE.MeshStandardMaterial({ color: '#4d6f32', roughness: 0.88 }),
        vineRows.length
      );
      for (let i = 0; i < vineRows.length; i++) {
        const vr = vineRows[i];
        _dummy.position.set(vr.x, this.terrain.getHeight(vr.x, vr.z), vr.z);
        _dummy.rotation.set(0, vr.rot, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        vineInst.setMatrixAt(i, _dummy.matrix);
      }
      vineInst.instanceMatrix.needsUpdate = true;
      vineInst.computeBoundingSphere();
      this.scene.add(vineInst);
    }

    // 3. Fichi d'India (prickly pear cactus pad clusters along dry slopes & outskirts)
    const padA = new THREE.BoxGeometry(0.55, 0.75, 0.16);
    padA.translate(0, 0.45, 0);
    const padB = new THREE.BoxGeometry(0.45, 0.65, 0.15);
    padB.rotateZ(0.42);
    padB.translate(0.32, 0.95, 0.05);
    const padC = new THREE.BoxGeometry(0.45, 0.65, 0.15);
    padC.rotateZ(-0.38);
    padC.translate(-0.28, 0.92, -0.05);
    const cactusGeo = safeMerge([padA, padB, padC])!;

    const cactusCount = 180;
    const cactusInst = new THREE.InstancedMesh(
      cactusGeo,
      new THREE.MeshStandardMaterial({ color: '#4f7a3e', roughness: 0.84 }),
      cactusCount
    );
    for (let i = 0; i < cactusCount; i++) {
      const ang = i * 1.61803;
      const rad = 550 + (i % 24) * 48;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      _dummy.position.set(cx, this.terrain.getHeight(cx, cz), cz);
      _dummy.rotation.set(0, i * 0.8, 0);
      _dummy.scale.setScalar(0.95 + (i % 4) * 0.18);
      _dummy.updateMatrix();
      cactusInst.setMatrixAt(i, _dummy.matrix);
    }
    cactusInst.instanceMatrix.needsUpdate = true;
    cactusInst.computeBoundingSphere();
    this.scene.add(cactusInst);
  }

  private buildCarsAndStreetSigns() {
    this.parkedCars = [];
    const carSpots: Array<{ x: number; z: number; angle: number; color: string }> = [];
    const signSpots: Array<{ x: number; z: number; angle: number; kind: 'oneway' | 'crosswalk' | 'stop' }> = [];
    const carColors = ['#e5e7eb', '#9ca3af', '#374151', '#1e3a5f', '#7f1d1d', '#d6d3d1'];

    for (let rIdx = 0; rIdx < this.osm.roads.length; rIdx++) {
      const r = this.osm.roads[rIdx];
      if (r.roadClass === 'service' || r.roadClass === 'pedestrian' || r.roadClass === 'steps') continue;

      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 16) continue;

        const angle = Math.atan2(dx, dz);
        const nx = -dz / len;
        const nz = dx / len;

        // Park cars only on wider streets (>= 7.0m) away from junction ends so moving traffic flows freely
        if (carSpots.length < 95 && (rIdx + i) % 2 === 0 && r.width >= 7.0 && len >= 22) {
          const curbSide = (rIdx + i) % 4 === 0 ? -1 : 1;
          const latOffset = curbSide * (r.width * 0.37);
          const px = a.x + dx * 0.5 + nx * latOffset;
          const pz = a.z + dz * 0.5 + nz * latOffset;
          const pAngle = curbSide > 0 ? angle : angle + Math.PI;
          carSpots.push({
            x: px,
            z: pz,
            angle: pAngle,
            color: carColors[(rIdx + i) % carColors.length],
          });
          this.parkedCars.push({ x: px, z: pz, angle: pAngle, radius: 1.05 });
        }

        if (signSpots.length < 95 && (r.isMainAxis || r.roadClass === 'secondary') && i % 2 === 0) {
          signSpots.push({
            x: a.x + nx * (r.width * 0.56),
            z: a.z + nz * (r.width * 0.56),
            angle,
            kind: r.oneway ? 'oneway' : i % 4 === 0 ? 'crosswalk' : 'stop',
          });
        }
      }
    }

    if (carSpots.length > 0) {
      const bodyGeo = new THREE.BoxGeometry(1.72, 0.65, 3.85);
      bodyGeo.translate(0, 0.52, 0);
      const wheelGeos = [
        [-0.82, 0.28, 1.15],
        [0.82, 0.28, 1.15],
        [-0.82, 0.28, -1.15],
        [0.82, 0.28, -1.15],
      ].map(([wx, wy, wz]) => {
        const w = new THREE.CylinderGeometry(0.28, 0.28, 0.22, 8);
        w.rotateZ(Math.PI / 2);
        w.translate(wx, wy, wz);
        return w;
      });
      const cabinGeo = new THREE.BoxGeometry(1.48, 0.54, 1.95);
      cabinGeo.translate(0, 1.06, -0.15);

      const carsBody = new THREE.InstancedMesh(
        bodyGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.32, metalness: 0.45 }),
        carSpots.length
      );
      const carsCabin = new THREE.InstancedMesh(
        cabinGeo,
        new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.15, metalness: 0.6 }),
        carSpots.length
      );
      const carsWheels = new THREE.InstancedMesh(
        safeMerge(wheelGeos)!,
        new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.85 }),
        carSpots.length
      );

      for (let i = 0; i < carSpots.length; i++) {
        const cs = carSpots[i];
        const slope = this.terrain.getSlopeAngle(cs.x, cs.z);
        _dummy.position.set(cs.x, this.terrain.getHeight(cs.x, cs.z) + 0.28, cs.z);
        _dummy.rotation.set(-slope.dz * 0.5, cs.angle, slope.dx * 0.5);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        carsBody.setMatrixAt(i, _dummy.matrix);
        carsCabin.setMatrixAt(i, _dummy.matrix);
        carsWheels.setMatrixAt(i, _dummy.matrix);
        carsBody.setColorAt(i, _colorA.set(cs.color));
      }
      carsBody.instanceMatrix.needsUpdate = true;
      carsCabin.instanceMatrix.needsUpdate = true;
      carsWheels.instanceMatrix.needsUpdate = true;
      if (carsBody.instanceColor) carsBody.instanceColor.needsUpdate = true;
      carsBody.computeBoundingSphere();
      carsCabin.computeBoundingSphere();
      carsWheels.computeBoundingSphere();
      this.scene.add(carsBody, carsCabin, carsWheels);
    }

    if (signSpots.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6);
      poleGeo.translate(0, 1.18, 0);
      const poles = new THREE.InstancedMesh(
        poleGeo,
        new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.4, metalness: 0.7 }),
        signSpots.length
      );

      const plateGeo = new THREE.BoxGeometry(0.56, 0.56, 0.04);
      plateGeo.translate(0, 2.32, 0);
      const texMap = {
        oneway: createSignTexture('oneway'),
        crosswalk: createSignTexture('crosswalk'),
        stop: createSignTexture('stop'),
      };

      const byKind: Record<'oneway' | 'crosswalk' | 'stop', typeof signSpots> = {
        oneway: [],
        crosswalk: [],
        stop: [],
      };
      for (let i = 0; i < signSpots.length; i++) {
        const ss = signSpots[i];
        _dummy.position.set(ss.x, this.terrain.getHeight(ss.x, ss.z) + 0.35, ss.z);
        _dummy.rotation.set(0, ss.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        poles.setMatrixAt(i, _dummy.matrix);
        byKind[ss.kind].push(ss);
      }
      poles.instanceMatrix.needsUpdate = true;
      poles.computeBoundingSphere();
      this.scene.add(poles);

      for (const k of ['oneway', 'crosswalk', 'stop'] as const) {
        const list = byKind[k];
        if (list.length === 0) continue;
        const plates = new THREE.InstancedMesh(
          plateGeo,
          new THREE.MeshStandardMaterial({ map: texMap[k], roughness: 0.4 }),
          list.length
        );
        for (let i = 0; i < list.length; i++) {
          const ss = list[i];
          _dummy.position.set(ss.x, this.terrain.getHeight(ss.x, ss.z) + 0.35, ss.z);
          _dummy.rotation.set(0, ss.angle, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          plates.setMatrixAt(i, _dummy.matrix);
        }
        plates.instanceMatrix.needsUpdate = true;
        plates.computeBoundingSphere();
        this.scene.add(plates);
      }
    }
  }

  private buildLandmarkPins() {
    const landmarkPois = this.osm.pois
      .filter((p) => p.category === 'piazza' || p.category === 'chiesa' || p.category === 'monumento' || p.category === 'servizio')
      .slice(0, 32);

    const pinGeo = new THREE.OctahedronGeometry(2.0, 0);
    const stemGeo = new THREE.CylinderGeometry(0.16, 0.16, 11, 6);

    for (const poi of landmarkPois) {
      const groundY = this.terrain.getHeight(poi.x, poi.z);
      const color = poi.category === 'chiesa' ? '#f59e0b' : poi.category === 'piazza' ? '#38bdf8' : '#e7e5e4';
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.3,
      });

      const pin = new THREE.Mesh(pinGeo, mat);
      pin.position.set(poi.x, groundY + 29, poi.z);
      pin.layers.enable(1);
      pin.userData.poi = poi;

      const stem = new THREE.Mesh(
        stemGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 })
      );
      stem.position.set(poi.x, groundY + 22, poi.z);

      this.scene.add(stem, pin);
      this.clickablePins.push(pin);
    }
  }

  public setSunHour(hour: number) {
    this.sunHour = ((hour % 24) + 24) % 24;
    this.pedestrians.setSimHour(this.sunHour, 0);
    this.traffic.setSimHour(this.sunHour);
    this.updateAtmosphere();
    this.callbacks.onSimTimeChange?.(this.sunHour, this.simDay);
  }

  public getSunHour(): number {
    return this.sunHour;
  }

  public setAutoTimeEnabled(enabled: boolean) {
    this.autoTimeEnabled = enabled;
  }

  public getAutoTimeEnabled(): boolean {
    return this.autoTimeEnabled;
  }

  public setFogLevel(level: number) {
    this.fogDensityFactor = THREE.MathUtils.clamp(level, 0, 1);
    this.updateAtmosphere();
  }

  private updateAtmosphere() {
    const dayProgress = THREE.MathUtils.clamp((this.sunHour - 6.0) / 14.2, -0.08, 1.08);
    const elevAngle = Math.sin(THREE.MathUtils.clamp(dayProgress, 0, 1) * Math.PI) * (Math.PI * 0.43);
    const azimAngle = (dayProgress - 0.5) * Math.PI * 1.15;

    const sunDir = new THREE.Vector3(
      Math.sin(azimAngle) * Math.cos(elevAngle),
      Math.max(-0.08, Math.sin(elevAngle)),
      Math.cos(azimAngle) * Math.cos(elevAngle) * 0.55
    ).normalize();

    const sunPos = sunDir.clone().multiplyScalar(720);
    this.sunLight.position.copy(this.controls.target).add(sunPos);
    this.sunLight.target.position.copy(this.controls.target);
    this.sunLight.target.updateMatrixWorld();

    const daylight = THREE.MathUtils.smoothstep(Math.sin(elevAngle), -0.05, 0.35);
    const golden = THREE.MathUtils.clamp(1 - Math.abs(daylight - 0.38) * 2.2, 0, 1);

    const skyTop = _colorA.set('#0e172a').lerp(_colorB.set('#2767b0'), daylight);
    const horizon = new THREE.Color('#1a2234')
      .lerp(new THREE.Color('#f0a268'), golden * 0.85)
      .lerp(new THREE.Color('#cde0ee'), Math.max(0, daylight - golden * 0.4));

    this.skyMat.uniforms.topColor.value.copy(skyTop);
    this.skyMat.uniforms.horizonColor.value.copy(horizon);
    this.skyMat.uniforms.sunDir.value.copy(sunDir);

    this.fog.color.copy(horizon);
    this.fog.density = 0.0001 + this.fogDensityFactor * 0.00135;

    this.sunLight.intensity = 0.16 + daylight * 2.35;
    this.sunLight.color
      .set('#ff9955')
      .lerp(new THREE.Color('#fff7e6'), THREE.MathUtils.clamp(daylight * 1.15, 0, 1));

    this.hemiLight.intensity = 0.35 + daylight * 0.68;
    this.hemiLight.color.copy(skyTop).lerp(new THREE.Color('#d2e6f9'), daylight);

    const nightGlow = 1 - THREE.MathUtils.smoothstep(daylight, 0.12, 0.48);
    for (const mat of this.buildingMaterials) {
      mat.emissiveIntensity = nightGlow * 0.85;
    }
    if (this.lampBulbMat) {
      this.lampBulbMat.emissiveIntensity = 0.15 + nightGlow * 2.2;
    }
  }

  public setMode(mode: ExploreMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.flyActive = false;

    if (mode === 'street') {
      this.controls.enabled = false;
      this.streetHeightOffset = 0;
      const targetX = THREE.MathUtils.clamp(this.controls.target.x, -1650, 1650);
      const targetZ = THREE.MathUtils.clamp(this.controls.target.z, -1650, 1650);
      const groundAtTarget = this.terrain.getHeight(targetX, targetZ);

      this.camera.position.set(targetX, groundAtTarget + 1.9, targetZ);
      _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.streetYaw = _euler.y;
      this.streetPitch = -0.04;
    } else {
      this.controls.enabled = true;
      const gx = this.camera.position.x;
      const gz = this.camera.position.z;
      const ground = this.terrain.getHeight(gx, gz);
      _vec3Forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.controls.target.set(
        gx + _vec3Forward.x * 45,
        Math.max(ground + 2, this.camera.position.y - 12),
        gz + _vec3Forward.z * 45
      );
      this.camera.position.y = Math.max(this.camera.position.y, ground + 24);
      this.controls.update();
    }
  }

  public flyTo(poi: PointOfInterest) {
    this.flyActive = true;
    const groundY = this.terrain.getHeight(poi.x, poi.z);

    if (poi.id === 'tp-panorama') {
      this.setMode('aerial');
      this.flyLookTarget.set(0, groundY + 12, 0);
      this.flyCamTarget.set(-340, groundY + 250, 420);
      return;
    }

    if (this.mode === 'street') {
      this.flyCamTarget.set(poi.x, groundY + 1.9, poi.z);
      this.flyLookTarget.set(poi.x + 12, groundY + 4, poi.z - 22);
      this.streetHeightOffset = 0;
    } else {
      this.flyLookTarget.set(poi.x, groundY + 6, poi.z);
      this.flyCamTarget.set(poi.x - 42, groundY + 38, poi.z + 55);
    }
  }

  public getPedestrianStats(): PedestrianStats {
    return this.pedestrians.getStats();
  }

  public setVehicleCount(count: number) {
    this.traffic.setTargetVehicleCount(count);
    this.callbacks.onTrafficStats?.(this.traffic.getTrafficStats());
  }

  public getTrafficStats(): TrafficStats {
    return this.traffic.getTrafficStats();
  }

  public setLanguageMode(mode: LanguageMode) {
    this.pedestrians.setLanguageMode(mode);
  }

  public getLanguageMode(): LanguageMode {
    return this.pedestrians.getLanguageMode();
  }

  public startNpcConversation(npcId: number): NpcAiProfile | null {
    const profile = this.pedestrians.startPlayerConversation(npcId);
    if (profile) {
      this.inPlayerChat = true;
      const pos = this.pedestrians.getNpcWorldPosition(npcId);
      if (pos && this.mode === 'street') {
        const dx = pos.x - this.camera.position.x;
        const dz = pos.z - this.camera.position.z;
        if (Math.hypot(dx, dz) > 0.3) {
          this.streetYaw = Math.atan2(-dx, -dz);
          this.streetPitch = -0.06;
        }
      }
    }
    return profile;
  }

  public notifyNpcReplyApplied(
    npcId: number,
    affinityDelta: number,
    familiarityDelta: number,
    topic: ConversationTopic,
    mood: DialogueMood,
    memorySummary?: string,
    emotion?: NpcEmotion,
    playerMemoryPatch?: PlayerMemoryPatch
  ) {
    this.pedestrians.notifyPlayerReplyApplied(
      npcId,
      affinityDelta,
      familiarityDelta,
      topic,
      mood,
      memorySummary,
      emotion,
      playerMemoryPatch
    );
  }

  public getWorldPlaces(): WorldPlaces {
    return this.pedestrians.getWorldPlacesSnapshot();
  }

  public getNpcTransform(npcId: number): { x: number; y: number; z: number; yaw: number } | null {
    return this.pedestrians.getNpcTransform(npcId);
  }

  public endNpcConversation() {
    this.inPlayerChat = false;
    this.pedestrians.endPlayerConversation();
  }

  public getNpcProfile(npcId: number): NpcAiProfile | null {
    return this.pedestrians.getNpcProfile(npcId);
  }

  public getAllNpcProfiles(): NpcAiProfile[] {
    return this.pedestrians.getAllNpcProfiles();
  }

  public getTownAiOverview(): TownAiOverview {
    return this.pedestrians.getTownAiOverview();
  }

  public getNpcSnapshots(): NpcSnapshotSummary[] {
    return this.pedestrians.getNpcSnapshots();
  }

  public focusNpc(npcId: number) {
    const pos = this.pedestrians.getNpcWorldPosition(npcId);
    if (!pos) return;
    this.flyActive = true;
    if (this.mode === 'street') {
      this.flyCamTarget.set(pos.x + 2.8, pos.y + 1.8, pos.z + 2.8);
      this.flyLookTarget.set(pos.x, pos.y + 1.3, pos.z);
      this.streetHeightOffset = 0;
    } else {
      this.flyLookTarget.set(pos.x, pos.y + 1.2, pos.z);
      this.flyCamTarget.set(pos.x - 10, pos.y + 8.5, pos.z + 12);
    }
  }

  public saveAiStateNow(): boolean {
    return this.pedestrians.saveAiStateNow();
  }

  public resetAiStateNow(): void {
    this.pedestrians.resetAiStateNow();
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    this.keys[e.code] = true;
    if (
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(
        e.code
      )
    ) {
      this.flyActive = false;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys[e.code] = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    this.isPointerDown = true;
    this.pointerMoved = false;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isPointerDown) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    if (Math.hypot(dx, dy) > 3) this.pointerMoved = true;

    if (this.mode === 'street') {
      this.flyActive = false;
      this.streetYaw -= dx * 0.0038;
      this.streetPitch = THREE.MathUtils.clamp(this.streetPitch - dy * 0.0032, -1.15, 1.25);
    }

    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.isPointerDown && !this.pointerMoved) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.clickablePins.length > 0) {
        this.raycaster.layers.set(1);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const hits = this.raycaster.intersectObjects(this.clickablePins, false);
        if (hits.length > 0) {
          const poi = hits[0].object.userData.poi as PointOfInterest | undefined;
          if (poi) {
            this.callbacks.onSelectPoi?.(poi);
            this.flyTo(poi);
            this.isPointerDown = false;
            return;
          }
        }
      }

      const camGround = this.terrain.getHeight(this.camera.position.x, this.camera.position.z);
      const camAlt = this.camera.position.y - camGround;
      if (this.mode === 'street' || camAlt < 24) {
        this.raycaster.layers.set(0);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const npcId = this.pedestrians.pickNpcAtRay(this.raycaster.ray, 24);
        if (npcId !== null) {
          this.callbacks.onPlayerNpcClicked?.(npcId);
        }
      }
    }
    this.isPointerDown = false;
  };

  private updateNavigation(delta: number) {
    const dt = Math.min(delta, 0.1);
    if (this.inPlayerChat && !this.flyActive) {
      if (this.mode === 'street') {
        _euler.set(this.streetPitch, this.streetYaw, 0, 'YXZ');
        this.camera.quaternion.setFromEuler(_euler);
      } else {
        this.controls.update();
      }
      this.skyMesh.position.copy(this.camera.position);
      return;
    }

    if (this.flyActive) {
      const k = 4.5;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.flyCamTarget.x, k, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.flyCamTarget.y, k, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.flyCamTarget.z, k, dt);

      if (this.mode === 'aerial') {
        this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.flyLookTarget.x, k, dt);
        this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.flyLookTarget.y, k, dt);
        this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.flyLookTarget.z, k, dt);
        this.controls.update();
      } else {
        this.camera.lookAt(this.flyLookTarget);
        _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.streetYaw = _euler.y;
        this.streetPitch = _euler.x;
      }

      if (this.camera.position.distanceTo(this.flyCamTarget) < 0.75) {
        this.flyActive = false;
      }
      return;
    }

    const fwd =
      (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
      (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
    const strafe =
      (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
      (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
    const up =
      (this.keys['KeyQ'] || this.keys['Space'] ? 1 : 0) -
      (this.keys['KeyE'] || this.keys['ShiftLeft'] || this.keys['ShiftRight'] ? 1 : 0);

    if (this.mode === 'street') {
      _euler.set(this.streetPitch, this.streetYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);

      const walkSpeed = 22;
      _vec3Forward.set(-Math.sin(this.streetYaw), 0, -Math.cos(this.streetYaw)).normalize();
      _vec3Right.set(Math.cos(this.streetYaw), 0, -Math.sin(this.streetYaw)).normalize();

      if (fwd !== 0 || strafe !== 0) {
        _vec3A
          .set(0, 0, 0)
          .addScaledVector(_vec3Forward, fwd)
          .addScaledVector(_vec3Right, strafe)
          .normalize()
          .multiplyScalar(walkSpeed * dt);

        this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x + _vec3A.x, -1850, 1850);
        this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z + _vec3A.z, -1850, 1850);
      }

      if (up !== 0) {
        this.streetHeightOffset = THREE.MathUtils.clamp(this.streetHeightOffset + up * 12 * dt, 0, 16);
      }

      const ground = this.terrain.getHeight(this.camera.position.x, this.camera.position.z);
      const targetY = ground + 1.9 + this.streetHeightOffset;
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, 12, dt);
    } else {
      const altAboveGround = Math.max(
        10,
        this.camera.position.y - this.terrain.getHeight(this.camera.position.x, this.camera.position.z)
      );
      const flySpeed = THREE.MathUtils.clamp(altAboveGround * 0.85, 34, 260);

      this.camera.getWorldDirection(_vec3Forward);
      _vec3Forward.y = 0;
      if (_vec3Forward.lengthSq() > 0.0001) _vec3Forward.normalize();
      _vec3Right.crossVectors(_vec3Forward, THREE.Object3D.DEFAULT_UP).normalize();

      if (fwd !== 0 || strafe !== 0) {
        _vec3A
          .set(0, 0, 0)
          .addScaledVector(_vec3Forward, fwd)
          .addScaledVector(_vec3Right, strafe)
          .normalize()
          .multiplyScalar(flySpeed * dt);

        this.camera.position.add(_vec3A);
        this.controls.target.add(_vec3A);
      }

      if (up !== 0) {
        const dy = up * flySpeed * 0.65 * dt;
        this.camera.position.y += dy;
        this.controls.target.y += dy;
      }

      const groundCam = this.terrain.getHeight(this.camera.position.x, this.camera.position.z);
      if (this.camera.position.y < groundCam + 4) {
        this.camera.position.y = groundCam + 4;
      }

      this.controls.update();
    }

    this.skyMesh.position.copy(this.camera.position);
  }

  private emitTelemetry(elapsed: number) {
    if (elapsed - this.lastTelemetryTime < 0.25) return;
    this.lastTelemetryTime = elapsed;

    const groundY = this.terrain.getHeight(this.camera.position.x, this.camera.position.z);
    const camAlt = this.camera.position.y - groundY;

    if (this.callbacks.onNearbyNpcChange) {
      if (this.mode === 'street' || camAlt < 14) {
        const nearby = this.pedestrians.findNearestInteractableNpc(
          this.camera.position.x,
          this.camera.position.z,
          7.5
        );
        this.callbacks.onNearbyNpcChange(nearby);
      } else {
        this.callbacks.onNearbyNpcChange(null);
      }
    }

    if (!this.callbacks.onTelemetry) return;

    const tx = this.mode === 'street' ? this.camera.position.x : this.controls.target.x;
    const tz = this.mode === 'street' ? this.camera.position.z : this.controls.target.z;
    const ll = localToLatLon(tx, tz);
    const alt = this.terrain.getAltitudeMeters(tx, tz);

    let nearest = 'Riesi';
    let bestD = Infinity;
    for (const poi of this.osm.pois) {
      const d = Math.hypot(poi.x - tx, poi.z - tz);
      if (d < bestD) {
        bestD = d;
        nearest = poi.name;
      }
    }

    this.callbacks.onTelemetry({
      lat: ll.lat,
      lon: ll.lon,
      altitudeMeters: Math.round(alt),
      cameraHeightAboveGround: Math.max(1, Math.round(camAlt)),
      nearestPlace: bestD < 260 ? nearest : 'Territorio di Riesi',
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const delta = this.clock.getDelta();
      const elapsed = this.clock.getElapsedTime();

      if (this.autoTimeEnabled) {
        // Gentle real-time progression: 1 game hour every 60 real seconds
        const nextHour = this.sunHour + Math.min(delta, 0.1) / 60;
        let wrapped = 0;
        if (nextHour >= 24) {
          this.sunHour = nextHour - 24;
          wrapped = 1;
          this.simDay += 1;
        } else {
          this.sunHour = nextHour;
        }
        this.pedestrians.setSimHour(this.sunHour, wrapped);
        this.traffic.setSimHour(this.sunHour);
        this.updateAtmosphere();
        if (elapsed - this.lastSimTimeEmit >= 1.0) {
          this.lastSimTimeEmit = elapsed;
          this.callbacks.onSimTimeChange?.(this.sunHour, this.simDay);
        }
      }

      this.updateNavigation(delta);

      const dtClamped = Math.max(0.008, Math.min(delta, 0.1));
      if (!this.hasLastPlayerPos) {
        this.lastPlayerPos.copy(this.camera.position);
        this.hasLastPlayerPos = true;
      }
      const playerMoveDist = Math.hypot(
        this.camera.position.x - this.lastPlayerPos.x,
        this.camera.position.z - this.lastPlayerPos.z
      );
      const playerSpeed = playerMoveDist / dtClamped;
      this.lastPlayerPos.copy(this.camera.position);

      const camGround = this.terrain.getHeight(this.camera.position.x, this.camera.position.z);
      if (this.mode === 'street' || this.camera.position.y - camGround < 12) {
        this.pedestrians.reportPlayerMovement(
          this.camera.position.x,
          this.camera.position.z,
          playerSpeed,
          elapsed
        );
      }

      this.pedestrians.update(delta, elapsed, this.camera);
      this.traffic.update(
        delta,
        this.camera,
        this.pedestrians.getActivePedestrianPositions()
      );

      if (elapsed - this.lastTrafficStatsEmit >= 1.0) {
        this.lastTrafficStatsEmit = elapsed;
        this.callbacks.onTrafficStats?.(this.traffic.getTrafficStats());
      }

      for (let i = 0; i < this.clickablePins.length; i++) {
        this.clickablePins[i].rotation.y = elapsed * 0.9 + i * 0.4;
      }

      this.emitTelemetry(elapsed);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    tick();
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('webglcontextlost', this.onContextLost);

    this.controls.dispose();
    this.pedestrians.dispose();
    this.traffic.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
