import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localToLatLon, TerrainModel } from './geo';
import {
  BuildingFootprint,
  BuildingStyle,
  GroundShopInfo,
  PointOfInterest,
  RiesiOsmData,
  ShopKind,
} from './osm';
import { PedestrianStats, PedestrianSystem } from './pedestrians';
import { ParkedCarCollider, TrafficSystem } from './trafficSystem';
import {
  AmbientSpeechEvent,
  ConversationTopic,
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
import { RealPhotoPoint } from './realPhotos';

export type ExploreMode = 'aerial' | 'street';

export interface BuildingEditEntry {
  action: 'residential' | 'shop' | 'keep';
  name?: string;
  tipo?: ShopKind;
  edgeIdx?: number;
  height?: number;
  style?: BuildingStyle;
}

export interface BuildingEditSelection {
  building: BuildingFootprint;
  edgeIdx: number;
  activeShop: GroundShopInfo | null;
  effectiveHeight: number;
  effectiveStyle: BuildingStyle;
}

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
  onSelectBuildingForEdit?: (sel: BuildingEditSelection | null) => void;
  onSelectRealPhoto?: (photo: RealPhotoPoint | null) => void;
  onProximityPhoto?: (photo: RealPhotoPoint) => void;
  onNearbyNpcChange?: (npc: NearbyNpcInfo | null) => void;
  onAmbientSpeech?: (ev: AmbientSpeechEvent) => void;
  onPlayerGreeting?: (ev: AmbientSpeechEvent) => void;
  onSimTimeChange?: (hour: number, day: number) => void;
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

function createNormalMapFromHeightCanvas(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createFacadeTextures(
  variant: 'cream-green' | 'ochre-brown' | 'sand-brown' | 'terracotta-warm' | 'raw-tufo' | 'ashlar-stone',
  maxAnisotropy: number
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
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

  const hCanvas = document.createElement('canvas');
  hCanvas.width = w;
  hCanvas.height = h;
  const hctx = hCanvas.getContext('2d')!;
  hctx.fillStyle = '#a0a0a0';
  hctx.fillRect(0, 0, w, h);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rctx = rCanvas.getContext('2d')!;
  rctx.fillStyle = variant === 'raw-tufo' ? '#f2f2f2' : '#dcdcdc';
  rctx.fillRect(0, 0, w, h);

  const baseColors: Record<typeof variant, string> = {
    'cream-green': '#f0e7d6',
    'ochre-brown': '#e3c087',
    'sand-brown': '#e4d1af',
    'terracotta-warm': '#d89b80',
    'raw-tufo': '#a69a8b',
    'ashlar-stone': '#cbb38c',
  };
  ctx.fillStyle = baseColors[variant];
  ctx.fillRect(0, 0, w, h);

  if (variant === 'raw-tufo') {
    for (let y = 0; y < h; y += 16) {
      const isBand = y % 64 === 0;
      ctx.fillStyle = isBand ? '#7c766e' : 'rgba(135, 92, 66, 0.28)';
      ctx.fillRect(0, y, w, isBand ? 7 : 12);
      hctx.fillStyle = isBand ? '#c8c8c8' : '#808080';
      hctx.fillRect(0, y, w, isBand ? 7 : 2);
    }
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = '#7e7870';
      ctx.fillRect(x, 0, 6, h);
      hctx.fillStyle = '#d0d0d0';
      hctx.fillRect(x, 0, 6, h);
    }
  } else if (variant === 'ashlar-stone') {
    const rowH = 24;
    for (let y = 0; y < h; y += rowH) {
      const shift = (Math.floor(y / rowH) % 2) * 26;
      for (let x = -48; x < w + 48; x += 52) {
        const tone = 188 + Math.floor(((x * 17 + y * 31) & 15) * 1.4);
        ctx.fillStyle = `rgb(${tone}, ${tone - 22}, ${tone - 52})`;
        ctx.fillRect(x + shift + 1, y + 1, 50, rowH - 2);
        hctx.fillStyle = `rgb(${155 + ((x + y) % 25)}, ${155 + ((x + y) % 25)}, ${155 + ((x + y) % 25)})`;
        hctx.fillRect(x + shift + 2, y + 2, 48, rowH - 4);
      }
      ctx.fillStyle = 'rgba(110, 88, 60, 0.36)';
      ctx.fillRect(0, y, w, 1.5);
      hctx.fillStyle = '#555555';
      hctx.fillRect(0, y, w, 2);
    }
  } else {
    for (let i = 0; i < 2800; i++) {
      const gx = ((i * 73) % w);
      const gy = ((i * 137) % h);
      const bright = i % 2 === 0;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.065)' : 'rgba(90,68,45,0.055)';
      ctx.fillRect(gx, gy, 2, 2);
      hctx.fillStyle = bright ? 'rgba(220,220,220,0.18)' : 'rgba(90,90,90,0.18)';
      hctx.fillRect(gx, gy, 2, 2);
    }
  }

  const shutterColor =
    variant === 'cream-green' || variant === 'terracotta-warm'
      ? '#2f4b35'
      : variant === 'raw-tufo'
      ? '#4f4943'
      : '#4d3627';
  const cols = 4;
  const rows = 4;
  const cellW = w / cols;
  const cellH = h / rows;

  if (variant !== 'ashlar-stone') {
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = variant === 'raw-tufo' ? '#6e6860' : 'rgba(150, 132, 108, 0.44)';
      ctx.fillRect(0, r * cellH, w, 4);
      hctx.fillStyle = '#d4d4d4';
      hctx.fillRect(0, r * cellH, w, 4);

      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + cellW * 0.27;
        const wy = r * cellH + cellH * 0.2;
        const ww = cellW * 0.46;
        const wh = cellH * 0.58;

        if (variant !== 'raw-tufo') {
          ctx.fillStyle = shutterColor;
          ctx.fillRect(wx - 6, wy, 5, wh);
          ctx.fillRect(wx + ww + 1, wy, 5, wh);
          hctx.fillStyle = '#c8c8c8';
          hctx.fillRect(wx - 6, wy, 5, wh);
          hctx.fillRect(wx + ww + 1, wy, 5, wh);
          rctx.fillStyle = '#a8a8a8';
          rctx.fillRect(wx - 6, wy, 5, wh);
          rctx.fillRect(wx + ww + 1, wy, 5, wh);
          ctx.fillStyle = 'rgba(0,0,0,0.24)';
          for (let ly = wy + 3; ly < wy + wh - 2; ly += 4) {
            ctx.fillRect(wx - 5, ly, 4, 1);
            ctx.fillRect(wx + ww + 1, ly, 4, 1);
          }
        }

        // Reflective glass pane gradient + window frame relief
        const grad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
        grad.addColorStop(0, '#2a3b4c');
        grad.addColorStop(0.45, '#1b2632');
        grad.addColorStop(1, '#314354');
        ctx.fillStyle = grad;
        ctx.fillRect(wx, wy, ww, wh);
        ctx.strokeStyle = variant === 'raw-tufo' ? '#8b8378' : '#dfd4c2';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(wx, wy, ww, wh);

        // Recessed glass height + glossy roughness on window glass
        hctx.fillStyle = '#484848';
        hctx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
        rctx.fillStyle = '#242424';
        rctx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);

        if ((r * 7 + c * 11) % 3 !== 0) {
          ectx.fillStyle = (r + c) % 2 === 0 ? '#ffd078' : '#ffb54c';
          ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
      }
    }
  }

  const repX = variant === 'ashlar-stone' ? 0.22 : 0.16;
  const repY = variant === 'ashlar-stone' ? 0.22 : 0.13;

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repX, repY);
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.repeat.set(repX, repY);
  emissiveMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repX, repY);
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = createNormalMapFromHeightCanvas(hCanvas, 2.2, repX, repY, maxAnisotropy);

  return { map, emissiveMap, normalMap, roughnessMap };
}

function createRoofTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 128;
  hc.height = 128;
  const hctx = hc.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 128;
  rc.height = 128;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = '#b95c3c';
  ctx.fillRect(0, 0, 128, 128);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, 128, 128);

  // Cylindrical Sicilian coppi barrel tile ridges
  for (let x = 0; x < 128; x += 8) {
    const g = ctx.createLinearGradient(x, 0, x + 8, 0);
    g.addColorStop(0, 'rgba(65, 22, 10, 0.34)');
    g.addColorStop(0.5, 'rgba(255, 210, 175, 0.18)');
    g.addColorStop(1, 'rgba(65, 22, 10, 0.32)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 8, 128);

    const hg = hctx.createLinearGradient(x, 0, x + 8, 0);
    hg.addColorStop(0, '#383838');
    hg.addColorStop(0.5, '#f0f0f0');
    hg.addColorStop(1, '#383838');
    hctx.fillStyle = hg;
    hctx.fillRect(x, 0, 8, 128);
  }
  for (let y = 0; y < 128; y += 14) {
    ctx.fillStyle = 'rgba(55, 18, 8, 0.22)';
    ctx.fillRect(0, y, 128, 2);
    hctx.fillStyle = '#404040';
    hctx.fillRect(0, y, 128, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.28, 0.28);
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(0.28, 0.28);
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = createNormalMapFromHeightCanvas(hc, 2.8, 0.28, 0.28, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

function createTerrainTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const sz = 256;
  const c = document.createElement('canvas');
  c.width = sz;
  c.height = sz;
  const ctx = c.getContext('2d')!;
  const hc = document.createElement('canvas');
  hc.width = sz;
  hc.height = sz;
  const hctx = hc.getContext('2d')!;

  ctx.fillStyle = '#d4cbb8';
  ctx.fillRect(0, 0, sz, sz);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, sz, sz);

  // Calcareous limestone pebbles, dry grass tufts, and subtle Sicilian soil mottling
  for (let i = 0; i < 4200; i++) {
    const x = (i * 53 + Math.floor(i / 17) * 19) % sz;
    const y = (i * 97 + Math.floor(i / 23) * 13) % sz;
    const s = 1 + (i % 4);
    const kind = i % 5;
    if (kind === 0) {
      ctx.fillStyle = 'rgba(246, 240, 224, 0.22)';
      hctx.fillStyle = 'rgba(220, 220, 220, 0.25)';
    } else if (kind === 1) {
      ctx.fillStyle = 'rgba(132, 128, 96, 0.16)';
      hctx.fillStyle = 'rgba(110, 110, 110, 0.22)';
    } else {
      ctx.fillStyle = 'rgba(105, 92, 72, 0.12)';
      hctx.fillStyle = 'rgba(85, 85, 85, 0.2)';
    }
    ctx.fillRect(x, y, s, s);
    hctx.fillRect(x, y, s, s);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(68, 68);
  map.anisotropy = maxAnisotropy;

  const normalMap = createNormalMapFromHeightCanvas(hc, 2.0, 68, 68, maxAnisotropy);
  return { map, normalMap };
}

function createPavingTexture(
  kind: 'asphalt' | 'basolato' | 'piazza' | 'cobble',
  maxAnisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = 256;
  hc.height = 256;
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#888888';
  hctx.fillRect(0, 0, 256, 256);

  if (kind === 'basolato' || kind === 'piazza') {
    ctx.fillStyle = kind === 'piazza' ? '#95989c' : '#c7bda8';
    ctx.fillRect(0, 0, 256, 256);
    hctx.fillStyle = '#404040';
    hctx.fillRect(0, 0, 256, 256);
    const rowH = kind === 'piazza' ? 24 : 20;
    const colW = kind === 'piazza' ? 36 : 30;
    for (let y = 0; y < 256; y += rowH) {
      const offset = (Math.floor(y / rowH) % 2) * (colW * 0.5);
      for (let x = -colW; x < 256 + colW; x += colW) {
        const shade = (kind === 'piazza' ? 148 : 184) + Math.floor(Math.random() * 18);
        ctx.fillStyle =
          kind === 'piazza'
            ? `rgb(${shade}, ${shade}, ${shade - 2})`
            : `rgb(${shade}, ${shade - 8}, ${shade - 18})`;
        ctx.fillRect(x + offset + 1.5, y + 1.5, colW - 3, rowH - 3);
        hctx.fillStyle = '#d8d8d8';
        hctx.fillRect(x + offset + 2, y + 2, colW - 4, rowH - 4);
      }
    }
  } else if (kind === 'cobble') {
    ctx.fillStyle = '#5f6368';
    ctx.fillRect(0, 0, 256, 256);
    hctx.fillStyle = '#303030';
    hctx.fillRect(0, 0, 256, 256);
    const rowH = 16;
    const colW = 24;
    for (let y = 0; y < 256; y += rowH) {
      const off = (Math.floor(y / rowH) % 2) * (colW * 0.5);
      for (let x = -colW; x < 256 + colW; x += colW) {
        const v = 96 + Math.floor(Math.random() * 24);
        ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 4})`;
        ctx.fillRect(x + off + 1, y + 1, colW - 2, rowH - 2);
        hctx.fillStyle = '#dcdcdc';
        hctx.fillRect(x + off + 2, y + 2, colW - 4, rowH - 4);
      }
    }
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  } else {
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2400; i++) {
      const rx = ((i * 61) % 256);
      const ry = ((i * 113) % 256);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(rx, ry, 2, 2);
      hctx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#686868';
      hctx.fillRect(rx, ry, 2, 2);
    }
    ctx.fillStyle = 'rgba(248, 248, 245, 0.72)';
    ctx.fillRect(123, 10, 10, 82);
    ctx.fillRect(123, 138, 10, 82);
    ctx.fillStyle = 'rgba(235, 235, 230, 0.35)';
    ctx.fillRect(6, 0, 4, 256);
    ctx.fillRect(246, 0, 4, 256);
  }

  const rep = kind === 'basolato' ? 0.18 : kind === 'cobble' ? 0.24 : kind === 'piazza' ? 0.09 : 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rep, rep);
  tex.anisotropy = maxAnisotropy;

  const normalMap = createNormalMapFromHeightCanvas(hc, kind === 'asphalt' ? 1.2 : 2.1, rep, rep, maxAnisotropy);
  return { map: tex, normalMap };
}

/**
 * Iconic Piazza Garibaldi Riesi geometric paving:
 * Dark/medium grey basalt stone squares intersected by bold pale travertine
 * diagonal diamond & longitudinal framing bands (matching Google Street View photos).
 */
function createPiazzaGaribaldiGeometricTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Grey volcanic basalt tile base
  ctx.fillStyle = '#7b7f84';
  ctx.fillRect(0, 0, size, size);

  const tile = 16;
  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const jitter = ((x * 7 + y * 13) % 19) - 9;
      const v = 122 + jitter;
      ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 2})`;
      ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }

  // Pale cream-travertine inlaid geometric diamond & longitudinal stone bands
  const drawStoneBand = (x1: number, y1: number, x2: number, y2: number, width: number) => {
    ctx.strokeStyle = '#62666b';
    ctx.lineWidth = width + 5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.strokeStyle = '#dfd7c6';
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Subtle stone slab joints across band
    ctx.strokeStyle = 'rgba(130, 122, 108, 0.35)';
    ctx.lineWidth = 1.5;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (width * 0.5);
    const ny = (dx / len) * (width * 0.5);
    const steps = Math.max(2, Math.floor(len / 28));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const px = x1 + dx * t;
      const py = y1 + dy * t;
      ctx.beginPath();
      ctx.moveTo(px - nx, py - ny);
      ctx.lineTo(px + nx, py + ny);
      ctx.stroke();
    }
  };

  ctx.lineCap = 'square';
  // Large crisscrossing diamonds + horizontal/vertical ribs across 512x512 repeating cell
  drawStoneBand(0, 0, size, size, 28);
  drawStoneBand(size, 0, 0, size, 28);
  drawStoneBand(size * 0.5, 0, size, size * 0.5, 24);
  drawStoneBand(0, size * 0.5, size * 0.5, size, 24);
  drawStoneBand(size * 0.5, 0, 0, size * 0.5, 24);
  drawStoneBand(size, size * 0.5, size * 0.5, size, 24);
  drawStoneBand(0, size * 0.5, size, size * 0.5, 20);
  drawStoneBand(size * 0.5, 0, size * 0.5, size, 20);

  // Subtle center diamond medallion
  ctx.fillStyle = '#e3dccb';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.5 - 32);
  ctx.lineTo(size * 0.5 + 32, size * 0.5);
  ctx.lineTo(size * 0.5, size * 0.5 + 32);
  ctx.lineTo(size * 0.5 - 32, size * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#8b8f94';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.5 - 18);
  ctx.lineTo(size * 0.5 + 18, size * 0.5);
  ctx.lineTo(size * 0.5, size * 0.5 + 18);
  ctx.lineTo(size * 0.5 - 18, size * 0.5);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

const SHOP_STORAGE_KEY = 'riesi3d_building_edits_v1';

function pointInPolygonXZ(px: number, pz: number, pts: Array<{ x: number; z: number }>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const zi = pts[i].z;
    const xj = pts[j].x;
    const zj = pts[j].z;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function createShopSignTexture(
  label: string,
  kind: ShopKind | 'NAIF',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;

  const isNaif = kind === 'NAIF' || /naif/i.test(label);
  const palettes: Record<ShopKind | 'NAIF', { bg: string; fg: string; border: string }> = {
    bar: { bg: '#3f2214', fg: '#fbbf24', border: '#d97706' },
    negozio: { bg: '#1e3a8a', fg: '#ffffff', border: '#93c5fd' },
    panificio: { bg: '#78350f', fg: '#fef3c7', border: '#f59e0b' },
    farmacia: { bg: '#14532d', fg: '#ffffff', border: '#4ade80' },
    banca: { bg: '#1f2937', fg: '#f8fafc', border: '#eab308' },
    NAIF: { bg: '#141416', fg: '#f8fafc', border: '#f59e0b' },
  };
  const p = isNaif ? palettes.NAIF : palettes[kind];
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);

  const text = (label || 'Attività').trim();
  const isPharmacy = kind === 'farmacia' && /farmaci/i.test(text);
  const textX = isPharmacy ? 142 : 128;
  const maxW = isPharmacy ? 186 : 228;

  if (isPharmacy) {
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(22, 18, 10, 28);
    ctx.fillRect(13, 27, 28, 10);
  }

  ctx.fillStyle = p.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let fontSize = isNaif ? 32 : 27;
  ctx.font = isNaif ? `italic bold ${fontSize}px Georgia, serif` : `bold ${fontSize}px system-ui, sans-serif`;
  while (ctx.measureText(text).width > maxW && fontSize > 14) {
    fontSize -= 2;
    ctx.font = isNaif
      ? `italic bold ${fontSize}px Georgia, serif`
      : `bold ${fontSize}px system-ui, sans-serif`;
  }

  if (ctx.measureText(text).width > maxW && text.includes(' ')) {
    const words = text.split(/\s+/);
    const mid = Math.ceil(words.length / 2);
    const l1 = words.slice(0, mid).join(' ');
    const l2 = words.slice(mid).join(' ');
    ctx.font = `bold 17px system-ui, sans-serif`;
    ctx.fillText(l1, textX, 22, maxW);
    ctx.fillText(l2, textX, 44, maxW);
  } else {
    ctx.fillText(text, textX, 33, maxW);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createStreetPlaqueTexture(text: string, maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#ece6da';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#78716c';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 244, 84);

  // Small Riesi crest dot on left
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(22, 28, 18, 24);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(26, 33, 10, 14);

  ctx.fillStyle = '#292524';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 144, 49);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createSignTexture(kind: 'oneway' | 'crosswalk' | 'stop' | 'pedestrian' | 'busstop'): THREE.CanvasTexture {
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
  } else if (kind === 'pedestrian') {
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(64, 38, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(58, 48, 12, 32);
    ctx.fillRect(48, 76, 10, 24);
    ctx.fillRect(68, 76, 10, 24);
  } else if (kind === 'busstop') {
    ctx.fillStyle = '#d6d3d1';
    ctx.fillRect(14, 14, 100, 100);
    ctx.strokeStyle = '#44403c';
    ctx.lineWidth = 5;
    ctx.strokeRect(16, 16, 96, 96);
    ctx.fillStyle = '#1c1917';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('fermata', 64, 52);
    ctx.fillText('bus', 64, 80);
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
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private shopRectLights: THREE.RectAreaLight[] = [];

  private buildingMaterials: THREE.MeshStandardMaterial[] = [];
  private buildingMeshes: THREE.Mesh[] = [];
  private facadeTextures = new Map<BuildingStyle, ReturnType<typeof createFacadeTextures>>();
  private roofTextures!: ReturnType<typeof createRoofTextures>;
  private buildingWallSlices = new Map<
    number,
    {
      wallMesh: THREE.Mesh;
      wallStart: number;
      wallCount: number;
      roofMesh?: THREE.Mesh;
      roofStart: number;
      roofCount: number;
      aoMesh?: THREE.Mesh;
      aoStart: number;
      aoCount: number;
      ridgeMesh?: THREE.Mesh;
      ridgeStart: number;
      ridgeCount: number;
    }
  >();
  private hiddenMergedBuildings = new Set<number>();
  private editedBuildingsGroup = new THREE.Group();
  private editedBuildingPickMeshes = new Map<number, THREE.Mesh>();
  private editedBuildingGroups = new Map<number, THREE.Group>();
  private groundFloorGroup = new THREE.Group();
  private editHighlightGroup = new THREE.Group();
  private buildingEdits = new Map<number, BuildingEditEntry>();
  private signTextureCache = new Map<string, THREE.CanvasTexture>();
  private editMode = false;
  private lampBulbMat!: THREE.MeshStandardMaterial;
  private clickablePins: THREE.Mesh[] = [];
  private photoMarkersGroup = new THREE.Group();
  private photoBeacons: THREE.Mesh[] = [];
  private realPhotos: RealPhotoPoint[] = [];
  private photoMarkersVisible = true;
  private dismissedPhotoIds = new Set<string>();
  private lastProximityCheckTime = 0;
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
  private piazzaAxisAngle = -0.34;
  private parkedCars: ParkedCarCollider[] = [];
  private pedestrians: PedestrianSystem;
  private traffic: TrafficSystem;
  private simDay = 1;
  private autoTimeEnabled = true;
  private lastSimTimeEmit = 0;
  private lastNearbyEmitTime = 0;
  private lastNearbyNpcId: number | null = null;
  private lastTrafficStatsTime = 0;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private hasPrevPlayerPos = false;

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
    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
    }
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    const initW = container.clientWidth || window.innerWidth;
    const initH = container.clientHeight || window.innerHeight;
    this.renderer.setSize(initW, initH);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#dfd5c1', 0.00042);
    this.scene.fog = this.fog;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.56;
    pmrem.dispose();

    const aspect =
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.35, 8500);
    const pg = this.osm.piazzaGaribaldiCenter;
    const startGround = this.terrain.getHeight(pg.x, pg.z);
    this.camera.position.set(pg.x - 16, startGround + 24, pg.z + 44);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.488;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 2600;
    this.controls.target.set(pg.x + 2, startGround + 4, pg.z - 4);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.flyActive = false;
    });

    this.piazzaAxisAngle = this.computePiazzaAxisAngle();
    this.loadBuildingEdits();
    this.scene.add(
      this.groundFloorGroup,
      this.editHighlightGroup,
      this.editedBuildingsGroup,
      this.photoMarkersGroup
    );

    this.buildSkyAndLights();
    this.buildTerrainAndMinieraTrabia();
    this.buildPlazasRoadsAndStairs();
    this.buildBuildingsBalconiesAndShopSigns();
    this.rebuildGroundFloors();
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
      onSimTimeLoaded: (hour, day) => {
        this.sunHour = ((hour % 24) + 24) % 24;
        this.simDay = Math.max(1, day);
        this.updateAtmosphere();
        this.traffic?.setSimHour(this.sunHour);
        this.callbacks.onSimTimeChange?.(this.sunHour, this.simDay);
      },
      onPlayerChatAutoEnded: () => this.callbacks.onPlayerChatAutoEnded?.(),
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
        const px = this.mode === 'street' ? this.camera.position.x : this.controls.target.x;
        const pz = this.mode === 'street' ? this.camera.position.z : this.controls.target.z;
        this.pedestrians.notifyTrafficEvent(
          ev.kind,
          ev.x,
          ev.z,
          ev.nearPedestrianIndex,
          px,
          pz,
          this.clock.getElapsedTime()
        );
      }
    );
    this.traffic.setSimHour(this.sunHour);

    this.updateAtmosphere();
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.22, 0.35, 0.92);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private computePiazzaAxisAngle(): number {
    const poly = this.osm.piazzaGaribaldiPolygon;
    if (poly && poly.length >= 3) {
      let bestLen = 0;
      let bestAng = -0.34;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len > bestLen) {
          bestLen = len;
          bestAng = Math.atan2(dx, dz);
        }
      }
      if (Math.abs(Math.cos(bestAng)) < 0.35) {
        bestAng += Math.PI * 0.5;
      }
      if (Math.cos(bestAng) < 0) {
        bestAng += Math.PI;
      }
      return bestAng;
    }
    return -0.34;
  }

  private computeChiesaMadrePose(): {
    anchorPos: { x: number; z: number };
    frontMid: { x: number; z: number };
    rotY: number;
  } {
    const pg = this.osm.piazzaGaribaldiCenter;
    const cm = this.osm.chiesaMadreCenter;
    const fp = this.osm.chiesaMadreFootprint;
    const fallbackRotY = this.piazzaAxisAngle + Math.PI * 0.5;

    if (fp && fp.points.length >= 3) {
      let bestScore = -Infinity;
      let bestMid: { x: number; z: number } | null = null;
      let bestNormal: { x: number; z: number } | null = null;

      for (let i = 0; i < fp.points.length; i++) {
        const a = fp.points[i];
        const b = fp.points[(i + 1) % fp.points.length];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 4) continue;

        const mid = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
        let nx = dz / len;
        let nz = -dx / len;
        const toPgX = pg.x - mid.x;
        const toPgZ = pg.z - mid.z;
        const distPg = Math.hypot(toPgX, toPgZ) || 1;
        let dot = (nx * toPgX + nz * toPgZ) / distPg;
        if (dot < 0) {
          nx = -nx;
          nz = -nz;
          dot = -dot;
        }
        if (dot < 0.55) continue;

        const score = len * dot - distPg * 0.65;
        if (score > bestScore) {
          bestScore = score;
          bestMid = mid;
          bestNormal = { x: nx, z: nz };
        }
      }

      if (bestMid && bestNormal) {
        return {
          anchorPos: {
            x: bestMid.x - bestNormal.x * 6.9,
            z: bestMid.z - bestNormal.z * 6.9,
          },
          frontMid: bestMid,
          rotY: Math.atan2(bestNormal.x, bestNormal.z),
        };
      }
    }

    const nx = Math.sin(fallbackRotY);
    const nz = Math.cos(fallbackRotY);
    return {
      anchorPos: cm,
      frontMid: { x: cm.x + nx * 6.9, z: cm.z + nz * 6.9 },
      rotY: fallbackRotY,
    };
  }

  private piazzaLocal(along: number, across: number): { x: number; z: number } {
    const pg = this.osm.piazzaGaribaldiCenter;
    const s = Math.sin(this.piazzaAxisAngle);
    const c = Math.cos(this.piazzaAxisAngle);
    return {
      x: pg.x + along * s + across * c,
      z: pg.z + along * c - across * s,
    };
  }

  private buildSkyAndLights() {
    this.hemiLight = new THREE.HemisphereLight('#d6e7f7', '#83725d', 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff3db', 2.4);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 420;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 1700;
    this.sunLight.shadow.bias = -0.0001;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.radius = 2.6;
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
        _colorA.set('#dad0bc');
      } else if (slope > 0.21) {
        _colorA.set('#e0d6c2');
      } else {
        const patch = Math.sin(x * 0.007) * Math.cos(z * 0.007);
        const target = patch > 0.25 ? _colorB.set('#dfd4ba') : _colorB.set('#a8ad78');
        const mixT = Math.min(1, (dist - 620) / 700);
        _colorA.set('#dad0bc').lerp(target, mixT);
      }
      colors[i * 3] = _colorA.r;
      colors[i * 3 + 1] = _colorA.g;
      colors[i * 3 + 2] = _colorA.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainTex = createTerrainTextures(this.renderer.capabilities.getMaxAnisotropy());
    const terrainMesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: terrainTex.map,
        normalMap: terrainTex.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.94,
        metalness: 0,
      })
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
    const cobbleTex = createPavingTexture('cobble', maxAniso);
    const piazzaTex = createPavingTexture('piazza', maxAniso);
    const piazzaGaribaldiTex = createPiazzaGaribaldiGeometricTexture(maxAniso);

    const piazzaGaribaldiGeos: THREE.BufferGeometry[] = [];
    const piazzaGeos: THREE.BufferGeometry[] = [];
    const parkGeos: THREE.BufferGeometry[] = [];
    const pg = this.osm.piazzaGaribaldiCenter;
    const sinA = Math.sin(this.piazzaAxisAngle);
    const cosA = Math.cos(this.piazzaAxisAngle);
    let hasGaribaldiPolygon = false;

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

      const isGaribaldi =
        pl.kind !== 'park' &&
        (/garibaldi/i.test(pl.name || '') || Math.hypot(pl.center.x - pg.x, pl.center.z - pg.z) < 40);
      if (isGaribaldi) hasGaribaldiPolygon = true;

      const pos = g.attributes.position;
      const uvAttr = g.attributes.uv;
      const yOff = pl.kind === 'park' ? 0.22 : isGaribaldi ? 0.36 : 0.32;
      for (let i = 0; i < pos.count; i++) {
        const wx = pos.getX(i);
        const wz = pos.getZ(i);
        pos.setY(i, this.terrain.getHeight(wx, wz) + yOff);
        if (isGaribaldi && uvAttr) {
          const dx = wx - pg.x;
          const dz = wz - pg.z;
          const along = dx * sinA + dz * cosA;
          const across = dx * cosA - dz * sinA;
          uvAttr.setXY(i, across * 0.095, along * 0.095);
        }
      }
      g.computeVertexNormals();
      if (pl.kind === 'park') parkGeos.push(g);
      else if (isGaribaldi) piazzaGaribaldiGeos.push(g);
      else piazzaGeos.push(g);
    }

    // Iconic oriented geometric island of Piazza Garibaldi (raised travertine curb + grey basalt & cream diamond inlay)
    const islandW = 24;
    const islandL = 48;
    const pgIsland = new THREE.PlaneGeometry(islandW, islandL, 10, 18);
    pgIsland.rotateX(-Math.PI / 2);
    const pgPos = pgIsland.attributes.position;
    const pgUv = pgIsland.attributes.uv;
    for (let i = 0; i < pgPos.count; i++) {
      const lx = pgPos.getX(i);
      const lz = pgPos.getZ(i);
      const wx = pg.x + lz * sinA + lx * cosA;
      const wz = pg.z + lz * cosA - lx * sinA;
      pgPos.setXYZ(i, wx, this.terrain.getHeight(wx, wz) + (hasGaribaldiPolygon ? 0.38 : 0.36), wz);
      if (pgUv) {
        pgUv.setXY(i, lx * 0.095, lz * 0.095);
      }
    }
    pgIsland.computeVertexNormals();
    piazzaGaribaldiGeos.push(pgIsland);

    // Raised pale travertine curb frame around Piazza Garibaldi island
    const curbBorderGeos: THREE.BufferGeometry[] = [];
    const islandHalfW = islandW * 0.5;
    const islandHalfL = islandL * 0.5;
    const borderSegments: Array<[number, number, number, number]> = [
      [-islandHalfL, -islandHalfW, islandHalfL, -islandHalfW],
      [islandHalfL, -islandHalfW, islandHalfL, islandHalfW],
      [islandHalfL, islandHalfW, -islandHalfL, islandHalfW],
      [-islandHalfL, islandHalfW, -islandHalfL, -islandHalfW],
    ];
    for (const [a0, c0, a1, c1] of borderSegments) {
      const p0 = this.piazzaLocal(a0, c0);
      const p1 = this.piazzaLocal(a1, c1);
      const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const segGeo = new THREE.BoxGeometry(0.48, 0.16, segLen + 0.48);
      const mx = (p0.x + p1.x) * 0.5;
      const mz = (p0.z + p1.z) * 0.5;
      segGeo.rotateY(Math.atan2(p1.x - p0.x, p1.z - p0.z));
      segGeo.translate(mx, this.terrain.getHeight(mx, mz) + 0.34, mz);
      curbBorderGeos.push(segGeo);
    }

    const mergedPg = safeMerge(piazzaGaribaldiGeos);
    if (mergedPg) {
      const mat = new THREE.MeshStandardMaterial({
        map: piazzaGaribaldiTex,
        normalMap: piazzaTex.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        color: '#f2efe9',
        roughness: 0.68,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const mesh = new THREE.Mesh(mergedPg, mat);
      mesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(mesh);
    }

    const mergedPiazza = safeMerge(piazzaGeos);
    if (mergedPiazza) {
      const mat = new THREE.MeshStandardMaterial({
        map: piazzaTex.map,
        normalMap: piazzaTex.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        color: '#d8d5cf',
        roughness: 0.76,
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

    // 3D Road Ribbons + Raised Curbs + Crosswalks + Yellow Bus Zone + Parking Lines + Stone Staircases
    const buckets: Record<string, THREE.BufferGeometry[]> = {
      corso: [],
      piazzaCobble: [],
      primary: [],
      secondary: [],
      tertiary: [],
      pedestrian: [],
      residential: [],
      service: [],
    };
    const curbGeos: THREE.BufferGeometry[] = [...curbBorderGeos];
    const crosswalkSpots: Array<{ x: number; z: number; angle: number; width: number }> = [];
    const parkingStripes: Array<{ x: number; z: number; angle: number; blue: boolean }> = [];
    const stairSteps: Array<{ x: number; y: number; z: number; angle: number; width: number }> = [];

    for (const r of this.osm.roads) {
      const isCobbleLoop =
        r.isPiazzaPerimeter &&
        !r.isMainAxis &&
        r.roadClass !== 'pedestrian' &&
        r.roadClass !== 'service' &&
        r.roadClass !== 'steps';

      const yOff =
        r.roadClass === 'corso'
          ? 0.34
          : r.roadClass === 'pedestrian'
          ? 0.31
          : isCobbleLoop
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
        if (g) {
          if (isCobbleLoop) buckets.piazzaCobble.push(g);
          else buckets[r.roadClass].push(g);
        }
      }

      if (r.isMainAxis || r.roadClass === 'secondary' || r.isPiazzaPerimeter) {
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

        if ((r.isMainAxis || r.roadClass === 'secondary' || r.isPiazzaPerimeter) && len > 10 && i % 2 === 0 && crosswalkSpots.length < 105) {
          const t = 4.2 / len;
          crosswalkSpots.push({
            x: a.x + dx * t,
            z: a.z + dz * t,
            angle,
            width: r.width * 0.78,
          });
        }

        if (
          len > 18 &&
          r.roadClass !== 'service' &&
          r.roadClass !== 'pedestrian' &&
          r.roadClass !== 'steps' &&
          !r.isPiazzaPerimeter &&
          parkingStripes.length < 280
        ) {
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

    // Prominent zebra crosswalk at Via Roma / Piazza Garibaldi SW junction (Photo 8)
    const swCross = this.piazzaLocal(25, -13.5);
    crosswalkSpots.push({ x: swCross.x, z: swCross.z, angle: this.piazzaAxisAngle + Math.PI * 0.5, width: 5.2 });

    const roadSpecs: Array<{
      key: string;
      color: string;
      tex: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture };
      roughness: number;
    }> = [
      { key: 'corso', color: '#cfc8bc', tex: basolatoTex, roughness: 0.74 },
      { key: 'piazzaCobble', color: '#8f949a', tex: cobbleTex, roughness: 0.8 },
      { key: 'pedestrian', color: '#c8c2b7', tex: basolatoTex, roughness: 0.76 },
      { key: 'primary', color: '#3b3f47', tex: asphaltTex, roughness: 0.84 },
      { key: 'secondary', color: '#454952', tex: asphaltTex, roughness: 0.86 },
      { key: 'tertiary', color: '#51555e', tex: asphaltTex, roughness: 0.88 },
      { key: 'residential', color: '#5c6068', tex: asphaltTex, roughness: 0.9 },
      { key: 'service', color: '#8a8274', tex: basolatoTex, roughness: 0.92 },
    ];

    for (const spec of roadSpecs) {
      const merged = safeMerge(buckets[spec.key]);
      if (!merged) continue;
      const mat = new THREE.MeshStandardMaterial({
        map: spec.tex.map,
        normalMap: spec.tex.normalMap,
        normalScale: new THREE.Vector2(0.58, 0.58),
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
          color: '#ded6c6',
          roughness: 0.8,
          side: THREE.DoubleSide,
        })
      );
      curbMesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(curbMesh);
    }

    // Yellow zig-zag / diagonal bus stop markings in front of Chiesa Madre (Photo 3 & 7)
    const yellowLineMat = new THREE.MeshStandardMaterial({
      color: '#eab308',
      roughness: 0.72,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    const busZigGeo = new THREE.PlaneGeometry(0.18, 2.2);
    busZigGeo.rotateX(-Math.PI / 2);
    const busZigInst = new THREE.InstancedMesh(busZigGeo, yellowLineMat, 8);
    const cmPose = this.computeChiesaMadrePose();
    const cmNx = Math.sin(cmPose.rotY);
    const cmNz = Math.cos(cmPose.rotY);
    const cmTx = -cmNz;
    const cmTz = cmNx;
    for (let i = 0; i < 8; i++) {
      const alongOff = -4.5 + i * 1.45;
      const pos = this.osm.chiesaMadreFootprint
        ? {
            x: cmPose.frontMid.x + cmNx * 3.8 + cmTx * alongOff,
            z: cmPose.frontMid.z + cmNz * 3.8 + cmTz * alongOff,
          }
        : this.piazzaLocal(2 + i * 1.45, -14.8);
      const slope = this.terrain.getSlopeAngle(pos.x, pos.z);
      _dummy.position.set(pos.x, this.terrain.getHeight(pos.x, pos.z) + 0.34, pos.z);
      _dummy.rotation.set(-slope.dz * 0.6, cmPose.rotY - Math.PI * 0.5 + (i % 2 === 0 ? 0.65 : -0.65), slope.dx * 0.6);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      busZigInst.setMatrixAt(i, _dummy.matrix);
    }
    busZigInst.instanceMatrix.needsUpdate = true;
    busZigInst.computeBoundingSphere();
    this.scene.add(busZigInst);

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
    const texTerracotta = createFacadeTextures('terracotta-warm', maxAniso);
    const texTufo = createFacadeTextures('raw-tufo', maxAniso);
    const roofTex = createRoofTextures(maxAniso);

    this.roofTextures = roofTex;
    this.facadeTextures.set('plaster-cream', texCream);
    this.facadeTextures.set('plaster-ochre', texOchre);
    this.facadeTextures.set('plaster-sand', texSand);
    this.facadeTextures.set('plaster-terracotta', texTerracotta);
    this.facadeTextures.set('raw-tufo', texTufo);
    this.facadeTextures.set('church', texCream);
    this.facadeTextures.set('chiesa-madre', texCream);
    this.facadeTextures.set('municipio', texCream);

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
    const wallBucketCounts: Record<BuildingStyle, number> = {
      'chiesa-madre': 0,
      church: 0,
      municipio: 0,
      'plaster-cream': 0,
      'plaster-ochre': 0,
      'plaster-sand': 0,
      'plaster-terracotta': 0,
      'raw-tufo': 0,
    };
    const pendingWallSlices: Record<
      BuildingStyle,
      Array<{ id: number; start: number; count: number }>
    > = {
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
    let roofVertCursor = 0;
    const pendingRoofSlices = new Map<number, { start: number; count: number }>();

    const ridgeGeos: THREE.BufferGeometry[] = [];
    let ridgeVertCursor = 0;
    const pendingRidgeSlices = new Map<number, { start: number; count: number }>();

    const aoPlinthGeos: THREE.BufferGeometry[] = [];
    let aoVertCursor = 0;
    const pendingAoSlices = new Map<number, { start: number; count: number }>();

    const domeGeos: THREE.BufferGeometry[] = [];

    const balconySpots: Array<{ x: number; y: number; z: number; angle: number }> = [];
    const windowSpots: Array<{ x: number; y: number; z: number; angle: number; shutterColor: string }> = [];

    for (const b of this.osm.buildings) {
      // Chiesa Madre is rendered as an authentic detailed ashlar monument in buildHistoricChurches()
      if (b.style === 'chiesa-madre') continue;

      const edit = this.buildingEdits.get(b.id);
      const effHeight = edit?.height && edit.height >= 3 ? edit.height : b.height;
      const effStyle: BuildingStyle =
        edit?.style && edit.style !== 'chiesa-madre' ? edit.style : b.style;
      const effLevels = Math.max(1, Math.round(effHeight / 3.2));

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
      const topY = maxTerrain + effHeight;
      const extrudeDepth = Math.max(2.6, topY - baseY);

      const shape = new THREE.Shape(shapePts);
      const rawWallGeo = new THREE.ExtrudeGeometry(shape, {
        depth: extrudeDepth,
        bevelEnabled: false,
        curveSegments: 1,
      });
      rawWallGeo.rotateX(-Math.PI / 2);
      rawWallGeo.translate(0, baseY, 0);
      const wallGeo = rawWallGeo.index ? rawWallGeo.toNonIndexed() : rawWallGeo;
      if (wallGeo !== rawWallGeo) rawWallGeo.dispose();
      const wCount = wallGeo.attributes.position.count;
      pendingWallSlices[effStyle].push({
        id: b.id,
        start: wallBucketCounts[effStyle],
        count: wCount,
      });
      wallBucketCounts[effStyle] += wCount;
      wallBuckets[effStyle].push(wallGeo);

      const rawRoofGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.25,
        bevelEnabled: true,
        bevelThickness: effStyle === 'church' ? 1.8 : 1.15,
        bevelSize: -0.65,
        bevelSegments: 2,
        curveSegments: 1,
      });
      rawRoofGeo.rotateX(-Math.PI / 2);
      rawRoofGeo.translate(0, topY + 0.04, 0);
      const roofGeo = rawRoofGeo.index ? rawRoofGeo.toNonIndexed() : rawRoofGeo;
      if (roofGeo !== rawRoofGeo) rawRoofGeo.dispose();
      const rCount = roofGeo.attributes.position.count;
      pendingRoofSlices.set(b.id, { start: roofVertCursor, count: rCount });
      roofVertCursor += rCount;
      roofGeos.push(roofGeo);

      // Ground-contact Ambient Occlusion plinth skirt at building base
      if (Math.hypot(b.center.x, b.center.z) < 760) {
        const aoTop = minTerrain + Math.min(2.2, maxTerrain - minTerrain + 0.42);
        const aoDepth = Math.max(0.55, aoTop - (minTerrain - 0.8));
        const rawAoGeo = new THREE.ExtrudeGeometry(shape, {
          depth: aoDepth,
          bevelEnabled: true,
          bevelThickness: 0.04,
          bevelSize: 0.14,
          bevelSegments: 1,
          curveSegments: 1,
        });
        rawAoGeo.rotateX(-Math.PI / 2);
        rawAoGeo.translate(0, minTerrain - 0.8, 0);
        const aoGeo = rawAoGeo.index ? rawAoGeo.toNonIndexed() : rawAoGeo;
        if (aoGeo !== rawAoGeo) rawAoGeo.dispose();
        const aCount = aoGeo.attributes.position.count;
        pendingAoSlices.set(b.id, { start: aoVertCursor, count: aCount });
        aoVertCursor += aCount;
        aoPlinthGeos.push(aoGeo);
      }

      // 3D Terracotta Roof Ridge Cap (colmo) along main roof axis
      if (b.points.length >= 3 && ridgeGeos.length < 1800) {
        let longLen = 0;
        let longAng = 0;
        for (let i = 0; i < b.points.length; i++) {
          const a0 = b.points[i];
          const a1 = b.points[(i + 1) % b.points.length];
          const l = Math.hypot(a1.x - a0.x, a1.z - a0.z);
          if (l > longLen) {
            longLen = l;
            longAng = Math.atan2(a1.x - a0.x, a1.z - a0.z);
          }
        }
        if (longLen > 5.0) {
          const ridgeLen = Math.max(2.2, longLen * 0.62);
          const rawRidgeGeo = new THREE.CylinderGeometry(0.16, 0.2, ridgeLen, 6);
          rawRidgeGeo.rotateX(Math.PI / 2);
          rawRidgeGeo.rotateY(longAng);
          rawRidgeGeo.translate(
            b.center.x,
            topY + (effStyle === 'church' ? 1.88 : 1.24),
            b.center.z
          );
          const ridgeGeo = rawRidgeGeo.index ? rawRidgeGeo.toNonIndexed() : rawRidgeGeo;
          if (ridgeGeo !== rawRidgeGeo) rawRidgeGeo.dispose();
          const rgCount = ridgeGeo.attributes.position.count;
          pendingRidgeSlices.set(b.id, { start: ridgeVertCursor, count: rgCount });
          ridgeVertCursor += rgCount;
          ridgeGeos.push(ridgeGeo);
        }
      }

      if (effStyle === 'church') {
        const tower = new THREE.BoxGeometry(3.8, 7.2, 3.8);
        tower.translate(b.center.x + 3.0, topY + 3.4, b.center.z);
        const towerNonIdx = tower.toNonIndexed();
        tower.dispose();
        wallBucketCounts.church += towerNonIdx.attributes.position.count;
        wallBuckets.church.push(towerNonIdx);

        const dome = new THREE.ConeGeometry(2.6, 3.6, 4);
        dome.rotateY(Math.PI / 4);
        dome.translate(b.center.x + 3.0, topY + 8.6, b.center.z);
        domeGeos.push(dome);
      }

      if (b.points.length >= 3) {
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
            const floors = Math.min(3, Math.max(1, effLevels - 1));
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

          // 3D Stone Window Frames + Half-Open Louvered Shutters (persiane socchiuse)
          if (
            effStyle !== 'church' &&
            effStyle !== 'municipio' &&
            effStyle !== 'raw-tufo' &&
            Math.hypot(b.center.x, b.center.z) < 520 &&
            windowSpots.length < 2200
          ) {
            const shutterCol =
              effStyle === 'plaster-cream' || effStyle === 'plaster-terracotta' ? '#2c4a34' : '#4a3425';
            const floors = Math.min(3, Math.max(1, effLevels - 1));
            const winSlots = bestEdgeLen > 12 ? [0.16, 0.5, 0.84] : bestEdgeLen > 7.5 ? [0.22, 0.78] : [0.5];
            for (let fl = 1; fl <= floors; fl++) {
              const wy = maxTerrain + fl * 3.15 + 1.45;
              if (wy > topY - 1.2) continue;
              for (const t of winSlots) {
                if (b.hasBalconies && Math.abs(t - 0.5) < 0.12 && bestEdgeLen <= 10) continue;
                windowSpots.push({
                  x: p0.x + ex * t + nx * 0.12,
                  y: wy,
                  z: p0.z + ez * t + nz * 0.12,
                  angle: facadeAngle,
                  shutterColor: shutterCol,
                });
              }
            }
          }
        }
      }
    }

    const styleConfigs: Array<{
      style: BuildingStyle;
      tex: {
        map: THREE.CanvasTexture;
        emissiveMap: THREE.CanvasTexture;
        normalMap: THREE.CanvasTexture;
        roughnessMap: THREE.CanvasTexture;
      };
      color: string;
      roughness: number;
    }> = [
      { style: 'plaster-cream', tex: texCream, color: '#ffffff', roughness: 1.0 },
      { style: 'plaster-ochre', tex: texOchre, color: '#ffffff', roughness: 1.0 },
      { style: 'plaster-sand', tex: texSand, color: '#ffffff', roughness: 1.0 },
      { style: 'plaster-terracotta', tex: texTerracotta, color: '#ffffff', roughness: 1.0 },
      { style: 'raw-tufo', tex: texTufo, color: '#ffffff', roughness: 1.0 },
      { style: 'church', tex: texCream, color: '#f3e7d1', roughness: 0.94 },
      { style: 'chiesa-madre', tex: texCream, color: '#f5ead6', roughness: 0.92 },
      { style: 'municipio', tex: texCream, color: '#efe2cb', roughness: 0.92 },
    ];

    const mergedWallMeshesByBuilding = new Map<
      number,
      { wallMesh: THREE.Mesh; wallStart: number; wallCount: number }
    >();

    for (const cfg of styleConfigs) {
      const merged = safeMerge(wallBuckets[cfg.style]);
      if (!merged) continue;
      const vCount = merged.attributes.position.count;
      const colArr = new Float32Array(vCount * 3);
      colArr.fill(1);
      merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));

      const mat = new THREE.MeshStandardMaterial({
        map: cfg.tex.map,
        normalMap: cfg.tex.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: cfg.tex.roughnessMap,
        emissiveMap: cfg.tex.emissiveMap,
        emissive: new THREE.Color('#ffbe66'),
        emissiveIntensity: 0,
        color: cfg.color,
        vertexColors: true,
        roughness: cfg.roughness,
        metalness: 0.04,
      });
      this.buildingMaterials.push(mat);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = !this.isSoftwareGl;
      if (cfg.style !== 'church' && cfg.style !== 'chiesa-madre' && cfg.style !== 'municipio') {
        this.buildingMeshes.push(mesh);
      }
      this.scene.add(mesh);

      for (const s of pendingWallSlices[cfg.style]) {
        mergedWallMeshesByBuilding.set(s.id, {
          wallMesh: mesh,
          wallStart: s.start,
          wallCount: s.count,
        });
      }
    }

    let aoMesh: THREE.Mesh | undefined;
    const mergedAo = safeMerge(aoPlinthGeos);
    if (mergedAo) {
      aoMesh = new THREE.Mesh(
        mergedAo,
        new THREE.MeshStandardMaterial({
          color: '#3f3830',
          roughness: 0.98,
          metalness: 0,
        })
      );
      aoMesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(aoMesh);
    }

    let roofMesh: THREE.Mesh | undefined;
    const mergedRoofs = safeMerge(roofGeos);
    if (mergedRoofs) {
      roofMesh = new THREE.Mesh(
        mergedRoofs,
        new THREE.MeshStandardMaterial({
          map: roofTex.map,
          normalMap: roofTex.normalMap,
          normalScale: new THREE.Vector2(1.15, 1.15),
          roughnessMap: roofTex.roughnessMap,
          color: '#c96b46',
          roughness: 1.0,
          metalness: 0.02,
        })
      );
      roofMesh.castShadow = !this.isSoftwareGl;
      roofMesh.receiveShadow = !this.isSoftwareGl;
      this.scene.add(roofMesh);
    }

    let ridgeMesh: THREE.Mesh | undefined;
    const mergedRidges = safeMerge(ridgeGeos);
    if (mergedRidges) {
      ridgeMesh = new THREE.Mesh(
        mergedRidges,
        new THREE.MeshStandardMaterial({ color: '#9c4b2f', roughness: 0.78 })
      );
      ridgeMesh.castShadow = !this.isSoftwareGl;
      this.scene.add(ridgeMesh);
    }

    mergedWallMeshesByBuilding.forEach((wInfo, bId) => {
      const rSlice = pendingRoofSlices.get(bId);
      const aSlice = pendingAoSlices.get(bId);
      const rgSlice = pendingRidgeSlices.get(bId);
      this.buildingWallSlices.set(bId, {
        wallMesh: wInfo.wallMesh,
        wallStart: wInfo.wallStart,
        wallCount: wInfo.wallCount,
        roofMesh,
        roofStart: rSlice?.start ?? 0,
        roofCount: rSlice?.count ?? 0,
        aoMesh,
        aoStart: aSlice?.start ?? 0,
        aoCount: aSlice?.count ?? 0,
        ridgeMesh,
        ridgeStart: rgSlice?.start ?? 0,
        ridgeCount: rgSlice?.count ?? 0,
      });
    });

    const mergedDomes = safeMerge(domeGeos);
    if (mergedDomes) {
      const domeMesh = new THREE.Mesh(
        mergedDomes,
        new THREE.MeshStandardMaterial({ color: '#8f5238', roughness: 0.58 })
      );
      domeMesh.castShadow = !this.isSoftwareGl;
      this.scene.add(domeMesh);
    }

    // 3D Balconies (stone slab + wrought-iron railings + ornate scroll corbel brackets/mensole)
    if (balconySpots.length > 0) {
      const slabGeo = new THREE.BoxGeometry(2.35, 0.16, 0.92);
      const slabMat = new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.82 });

      const railFront = new THREE.BoxGeometry(2.35, 0.07, 0.07);
      railFront.translate(0, 0.92, 0.43);
      const railSideL = new THREE.BoxGeometry(0.06, 0.07, 0.88);
      railSideL.translate(-1.14, 0.92, 0);
      const railSideR = new THREE.BoxGeometry(0.06, 0.07, 0.88);
      railSideR.translate(1.14, 0.92, 0);
      const ironParts: THREE.BufferGeometry[] = [railFront, railSideL, railSideR];
      for (let bx = -1.0; bx <= 1.01; bx += 0.33) {
        const bar = new THREE.BoxGeometry(0.04, 0.86, 0.04);
        bar.translate(bx, 0.48, 0.43);
        ironParts.push(bar);
      }
      // Curved/stepped Sicilian dark iron scroll corbels (mensole) under each balcony slab (Photo 5)
      for (const cx of [-0.82, 0.82]) {
        const topBrace = new THREE.BoxGeometry(0.11, 0.08, 0.82);
        topBrace.translate(cx, -0.11, 0.01);
        const diagScroll = new THREE.BoxGeometry(0.09, 0.54, 0.12);
        diagScroll.rotateX(0.68);
        diagScroll.translate(cx, -0.32, -0.08);
        const scrollVolute = new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8);
        scrollVolute.rotateZ(Math.PI / 2);
        scrollVolute.translate(cx, -0.26, 0.22);
        ironParts.push(topBrace, diagScroll, scrollVolute);
      }
      const railGeo = safeMerge(ironParts)!;
      const railMat = new THREE.MeshStandardMaterial({
        color: '#202225',
        roughness: 0.44,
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

    // 3D Window Relief (stone sills/frames) + Half-Open Louvered Shutters (persiane socchiuse)
    if (windowSpots.length > 0) {
      const sillBottom = new THREE.BoxGeometry(1.24, 0.1, 0.22);
      sillBottom.translate(0, -0.74, 0.04);
      const lintelTop = new THREE.BoxGeometry(1.22, 0.11, 0.18);
      lintelTop.translate(0, 0.74, 0.02);
      const jambL = new THREE.BoxGeometry(0.1, 1.44, 0.12);
      jambL.translate(-0.54, 0, -0.01);
      const jambR = new THREE.BoxGeometry(0.1, 1.44, 0.12);
      jambR.translate(0.54, 0, -0.01);
      const winFrameGeo = safeMerge([sillBottom, lintelTop, jambL, jambR])!;
      const winFrameMat = new THREE.MeshStandardMaterial({ color: '#dfd5c3', roughness: 0.82 });

      const shLeft = new THREE.BoxGeometry(0.46, 1.38, 0.06);
      shLeft.translate(-0.23, 0, 0);
      shLeft.rotateY(-0.52);
      shLeft.translate(-0.54, 0, 0.06);
      const shRight = new THREE.BoxGeometry(0.46, 1.38, 0.06);
      shRight.translate(0.23, 0, 0);
      shRight.rotateY(0.52);
      shRight.translate(0.54, 0, 0.06);
      const shutterGeo = safeMerge([shLeft, shRight])!;
      const shutterMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 });

      const winFramesInst = new THREE.InstancedMesh(winFrameGeo, winFrameMat, windowSpots.length);
      const shuttersInst = new THREE.InstancedMesh(shutterGeo, shutterMat, windowSpots.length);
      winFramesInst.castShadow = !this.isSoftwareGl;
      shuttersInst.castShadow = !this.isSoftwareGl;

      for (let i = 0; i < windowSpots.length; i++) {
        const ws = windowSpots[i];
        _dummy.position.set(ws.x, ws.y, ws.z);
        _dummy.rotation.set(0, ws.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        winFramesInst.setMatrixAt(i, _dummy.matrix);
        shuttersInst.setMatrixAt(i, _dummy.matrix);
        shuttersInst.setColorAt(i, _colorA.set(ws.shutterColor));
      }
      winFramesInst.instanceMatrix.needsUpdate = true;
      shuttersInst.instanceMatrix.needsUpdate = true;
      if (shuttersInst.instanceColor) shuttersInst.instanceColor.needsUpdate = true;
      winFramesInst.computeBoundingSphere();
      shuttersInst.computeBoundingSphere();
      this.scene.add(winFramesInst, shuttersInst);
    }
  }

  private loadBuildingEdits() {
    this.buildingEdits.clear();
    try {
      const raw = window.localStorage.getItem(SHOP_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, BuildingEditEntry>;
      for (const [k, v] of Object.entries(parsed)) {
        const id = Number(k);
        if (
          Number.isFinite(id) &&
          v &&
          (v.action === 'residential' || v.action === 'shop' || v.action === 'keep')
        ) {
          this.buildingEdits.set(id, v);
        }
      }
    } catch {
      // ignore invalid storage
    }
  }

  private saveBuildingEdits() {
    try {
      const obj: Record<string, BuildingEditEntry> = {};
      this.buildingEdits.forEach((v, k) => {
        obj[String(k)] = v;
      });
      window.localStorage.setItem(SHOP_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore storage quota
    }
  }

  public getActiveShopForBuilding(b: BuildingFootprint): GroundShopInfo | null {
    const edit = this.buildingEdits.get(b.id);
    if (edit) {
      if (edit.action === 'residential') return null;
      if (edit.action === 'shop' && edit.name && edit.tipo) {
        return {
          name: edit.name,
          kind: edit.tipo,
          source: 'custom',
          edgeIdx: edit.edgeIdx ?? b.defaultShop?.edgeIdx,
        };
      }
    }
    return b.defaultShop;
  }

  public getEffectiveBuildingParams(b: BuildingFootprint): {
    height: number;
    style: BuildingStyle;
  } {
    const edit = this.buildingEdits.get(b.id);
    return {
      height: edit?.height && edit.height >= 3 ? edit.height : b.height,
      style: edit?.style && edit.style !== 'chiesa-madre' ? edit.style : b.style,
    };
  }

  public setEditMode(enabled: boolean) {
    this.editMode = enabled;
    this.renderer.domElement.style.cursor = enabled ? 'crosshair' : '';
    if (!enabled) {
      this.clearEditHighlight();
      this.callbacks.onSelectBuildingForEdit?.(null);
    }
  }

  private collapseSlice(mesh: THREE.Mesh | undefined, start: number, count: number) {
    if (!mesh || count <= 0) return;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (!pos) return;
    for (let i = start; i < start + count; i++) {
      pos.setXYZ(i, 0, -9999, 0);
    }
    pos.needsUpdate = true;
  }

  private rebuildEditedBuildingMesh(b: BuildingFootprint) {
    if (!this.hiddenMergedBuildings.has(b.id)) {
      this.hiddenMergedBuildings.add(b.id);
      const sl = this.buildingWallSlices.get(b.id);
      if (sl) {
        this.collapseSlice(sl.wallMesh, sl.wallStart, sl.wallCount);
        this.collapseSlice(sl.roofMesh, sl.roofStart, sl.roofCount);
        this.collapseSlice(sl.aoMesh, sl.aoStart, sl.aoCount);
        this.collapseSlice(sl.ridgeMesh, sl.ridgeStart, sl.ridgeCount);
      }
    }

    const oldGroup = this.editedBuildingGroups.get(b.id);
    if (oldGroup) {
      this.editedBuildingsGroup.remove(oldGroup);
      oldGroup.traverse((ch) => {
        if (ch instanceof THREE.Mesh) {
          ch.geometry.dispose();
          if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
          else ch.material.dispose();
        }
      });
      this.editedBuildingGroups.delete(b.id);
      this.editedBuildingPickMeshes.delete(b.id);
    }

    const shapePts: THREE.Vector2[] = [];
    for (const p of b.points) {
      const last = shapePts[shapePts.length - 1];
      if (!last || Math.hypot(p.x - last.x, -p.z - last.y) > 0.25) {
        shapePts.push(new THREE.Vector2(p.x, -p.z));
      }
    }
    if (shapePts.length < 3) return;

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

    const { height: effHeight, style: effStyle } = this.getEffectiveBuildingParams(b);
    const baseY = minTerrain - 3.2;
    const topY = maxTerrain + effHeight;
    const extrudeDepth = Math.max(2.6, topY - baseY);
    const shape = new THREE.Shape(shapePts);

    const wallGeo = new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: false,
      curveSegments: 1,
    });
    wallGeo.rotateX(-Math.PI / 2);
    wallGeo.translate(0, baseY, 0);

    const tex =
      this.facadeTextures.get(effStyle) || this.facadeTextures.get('plaster-cream')!;
    const photoTint = this.getSampledPhotoTintForBuilding(b);
    const wallMat = new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.92, 0.92),
      roughnessMap: tex.roughnessMap,
      emissiveMap: tex.emissiveMap,
      emissive: new THREE.Color('#ffbe66'),
      emissiveIntensity: 0,
      color: photoTint || '#ffffff',
      roughness: 1.0,
      metalness: 0.04,
    });
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.castShadow = !this.isSoftwareGl;
    wallMesh.receiveShadow = !this.isSoftwareGl;
    wallMesh.userData.buildingId = b.id;

    const roofGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.25,
      bevelEnabled: true,
      bevelThickness: 1.15,
      bevelSize: -0.65,
      bevelSegments: 2,
      curveSegments: 1,
    });
    roofGeo.rotateX(-Math.PI / 2);
    roofGeo.translate(0, topY + 0.04, 0);
    const roofMesh = new THREE.Mesh(
      roofGeo,
      new THREE.MeshStandardMaterial({
        map: this.roofTextures.map,
        normalMap: this.roofTextures.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: this.roofTextures.roughnessMap,
        color: '#c96b46',
        roughness: 1.0,
        metalness: 0.02,
      })
    );
    roofMesh.castShadow = !this.isSoftwareGl;
    roofMesh.receiveShadow = !this.isSoftwareGl;

    const grp = new THREE.Group();
    grp.add(wallMesh, roofMesh);
    this.editedBuildingsGroup.add(grp);
    this.editedBuildingGroups.set(b.id, grp);
    this.editedBuildingPickMeshes.set(b.id, wallMesh);
  }

  public applyBuildingEdit(buildingId: number, edit: BuildingEditEntry | null) {
    const existing = this.buildingEdits.get(buildingId);
    if (edit === null) {
      this.buildingEdits.delete(buildingId);
    } else {
      const merged: BuildingEditEntry = {
        action: edit.action,
        name: edit.action === 'shop' ? edit.name : edit.action === 'keep' ? existing?.name : undefined,
        tipo: edit.action === 'shop' ? edit.tipo : edit.action === 'keep' ? existing?.tipo : undefined,
        edgeIdx: edit.edgeIdx ?? existing?.edgeIdx,
        height: edit.height ?? existing?.height,
        style: edit.style ?? existing?.style,
      };
      this.buildingEdits.set(buildingId, merged);
    }
    this.saveBuildingEdits();
    this.rebuildGroundFloors();
    const b = this.osm.buildings.find((item) => item.id === buildingId);
    if (b && (edit?.height !== undefined || edit?.style !== undefined || this.hiddenMergedBuildings.has(buildingId))) {
      this.rebuildEditedBuildingMesh(b);
    }
  }

  public applyBuildingStructureEdit(
    buildingId: number,
    patch: { height?: number; style?: BuildingStyle }
  ) {
    const existing = this.buildingEdits.get(buildingId);
    const next: BuildingEditEntry = {
      action: existing?.action ?? 'keep',
      name: existing?.name,
      tipo: existing?.tipo,
      edgeIdx: existing?.edgeIdx,
      height: patch.height !== undefined ? THREE.MathUtils.clamp(patch.height, 3.2, 24) : existing?.height,
      style: patch.style !== undefined ? patch.style : existing?.style,
    };
    this.buildingEdits.set(buildingId, next);
    this.saveBuildingEdits();
    const b = this.osm.buildings.find((item) => item.id === buildingId);
    if (b) {
      this.rebuildEditedBuildingMesh(b);
    }
  }

  private getSampledPhotoTintForBuilding(b: BuildingFootprint): THREE.Color | null {
    let bestDist = 30.0;
    let bestHex: string | null = null;
    for (const p of this.realPhotos) {
      if (!p.sampledColor) continue;
      let d = Math.hypot(b.center.x - p.x, b.center.z - p.z);
      if (d > bestDist) {
        for (const pt of b.points) {
          const pd = Math.hypot(pt.x - p.x, pt.z - p.z);
          if (pd < d) d = pd;
        }
      }
      if (d <= bestDist) {
        bestDist = d;
        bestHex = p.sampledColor;
      }
    }
    if (!bestHex) return null;
    return new THREE.Color('#ffffff').lerp(new THREE.Color(bestHex), 0.78);
  }

  public setRealPhotos(photos: RealPhotoPoint[]) {
    this.realPhotos = photos;
    this.rebuildPhotoMarkers();
    this.applyPhotoColorsToBuildings();
  }

  public updatePhotoSampledColor(photoId: string, hexColor: string) {
    const target = this.realPhotos.find((p) => p.id === photoId);
    if (target) {
      target.sampledColor = hexColor;
      this.applyPhotoColorsToBuildings();
    }
  }

  public setPhotoMarkersVisible(visible: boolean) {
    this.photoMarkersVisible = visible;
    this.photoMarkersGroup.visible = visible;
  }

  public dismissPhotoProximity(photoId: string) {
    this.dismissedPhotoIds.add(photoId);
  }

  public flyToPhoto(photo: RealPhotoPoint) {
    this.flyActive = true;
    const gy = this.terrain.getHeight(photo.x, photo.z);
    if (this.mode === 'street') {
      this.flyCamTarget.set(photo.x - 4, gy + 1.9, photo.z + 6);
      this.flyLookTarget.set(photo.x, gy + 3.2, photo.z);
    } else {
      this.flyLookTarget.set(photo.x, gy + 4.5, photo.z);
      this.flyCamTarget.set(photo.x - 24, gy + 24, photo.z + 32);
    }
  }

  private rebuildPhotoMarkers() {
    while (this.photoMarkersGroup.children.length > 0) {
      const ch = this.photoMarkersGroup.children[0];
      this.photoMarkersGroup.remove(ch);
      ch.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this.photoBeacons = [];
    this.photoMarkersGroup.visible = this.photoMarkersVisible;
    if (this.realPhotos.length === 0) return;

    const beaconGeo = new THREE.OctahedronGeometry(0.85, 0);
    const ringGeo = new THREE.TorusGeometry(1.15, 0.08, 8, 24);
    ringGeo.rotateX(Math.PI / 2);
    const stemGeo = new THREE.CylinderGeometry(0.06, 0.08, 3.6, 6);

    for (const photo of this.realPhotos) {
      const gy = this.terrain.getHeight(photo.x, photo.z);
      const beaconMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.35,
      });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(photo.x, gy + 4.1, photo.z);
      beacon.userData.photo = photo;
      beacon.userData.baseY = gy + 4.1;

      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.72 })
      );
      ring.position.set(photo.x, gy + 0.35, photo.z);

      const stem = new THREE.Mesh(
        stemGeo,
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.45 })
      );
      stem.position.set(photo.x, gy + 2.0, photo.z);

      this.photoMarkersGroup.add(beacon, ring, stem);
      this.photoBeacons.push(beacon);
    }
  }

  public applyPhotoColorsToBuildings(): number {
    const touchedAttrs = new Set<THREE.BufferAttribute>();
    let tintedCount = 0;

    for (const b of this.osm.buildings) {
      if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
      const tint = this.getSampledPhotoTintForBuilding(b);
      if (!tint) continue;

      tintedCount++;
      const editedPick = this.editedBuildingPickMeshes.get(b.id);
      if (editedPick && editedPick.material instanceof THREE.MeshStandardMaterial) {
        editedPick.material.color.copy(tint);
        continue;
      }

      const sl = this.buildingWallSlices.get(b.id);
      if (!sl || this.hiddenMergedBuildings.has(b.id)) continue;
      const colAttr = sl.wallMesh.geometry.attributes.color as THREE.BufferAttribute | undefined;
      if (!colAttr) continue;
      for (let i = sl.wallStart; i < sl.wallStart + sl.wallCount; i++) {
        colAttr.setXYZ(i, tint.r, tint.g, tint.b);
      }
      touchedAttrs.add(colAttr);
    }

    touchedAttrs.forEach((attr) => {
      attr.needsUpdate = true;
    });
    return tintedCount;
  }

  private clearEditHighlight() {
    while (this.editHighlightGroup.children.length > 0) {
      const ch = this.editHighlightGroup.children[0];
      this.editHighlightGroup.remove(ch);
      if (ch instanceof THREE.Mesh) {
        ch.geometry.dispose();
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material.dispose();
      }
    }
  }

  private highlightBuildingEdge(b: BuildingFootprint, edgeIdx: number) {
    this.clearEditHighlight();
    if (b.points.length < 3) return;
    const p0 = b.points[edgeIdx % b.points.length];
    const p1 = b.points[(edgeIdx + 1) % b.points.length];
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.hypot(dx, dz) || 1;
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    let nx = -dz / len;
    let nz = dx / len;
    if (nx * (mx - b.center.x) + nz * (mz - b.center.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const y = this.terrain.getHeight(mx, mz) + 1.85;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(2.6, Math.min(len, 8.5)), 3.4, 0.55),
      new THREE.MeshBasicMaterial({
        color: '#f59e0b',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    box.position.set(mx + nx * 0.35, y, mz + nz * 0.35);
    box.rotation.y = Math.atan2(nx, nz);
    this.editHighlightGroup.add(box);
  }

  private getEdgePose(
    b: BuildingFootprint,
    preferredEdgeIdx?: number
  ): { x: number; y: number; z: number; angle: number; nx: number; nz: number; len: number } | null {
    if (b.points.length < 3) return null;
    let idx = -1;
    if (typeof preferredEdgeIdx === 'number' && preferredEdgeIdx >= 0 && preferredEdgeIdx < b.points.length) {
      const a = b.points[preferredEdgeIdx];
      const c = b.points[(preferredEdgeIdx + 1) % b.points.length];
      if (Math.hypot(c.x - a.x, c.z - a.z) > 2.8) idx = preferredEdgeIdx;
    }
    if (idx === -1) {
      let bestLen = 0;
      for (let i = 0; i < b.points.length; i++) {
        const a = b.points[i];
        const c = b.points[(i + 1) % b.points.length];
        const l = Math.hypot(c.x - a.x, c.z - a.z);
        if (l > bestLen && l > 3.6) {
          bestLen = l;
          idx = i;
        }
      }
    }
    if (idx === -1) return null;
    const p0 = b.points[idx];
    const p1 = b.points[(idx + 1) % b.points.length];
    const ex = p1.x - p0.x;
    const ez = p1.z - p0.z;
    const len = Math.hypot(ex, ez) || 1;
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    let nx = -ez / len;
    let nz = ex / len;
    if (nx * (mx - b.center.x) + nz * (mz - b.center.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    return {
      x: mx + nx * 0.28,
      y: this.terrain.getHeight(mx, mz),
      z: mz + nz * 0.28,
      angle: Math.atan2(nx, nz),
      nx,
      nz,
      len,
    };
  }

  private rebuildGroundFloors() {
    for (const rl of this.shopRectLights) {
      this.scene.remove(rl);
      rl.dispose();
    }
    this.shopRectLights = [];

    while (this.groundFloorGroup.children.length > 0) {
      const obj = this.groundFloorGroup.children[0];
      this.groundFloorGroup.remove(obj);
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      });
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const resWoodDoors: Array<{ x: number; y: number; z: number; angle: number }> = [];
    const resShutters: Array<{ x: number; y: number; z: number; angle: number }> = [];
    const realShops: Array<{
      x: number;
      y: number;
      z: number;
      angle: number;
      nx: number;
      nz: number;
      shop: GroundShopInfo;
    }> = [];

    for (const b of this.osm.buildings) {
      if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
      const activeShop = this.getActiveShopForBuilding(b);
      const pose = this.getEdgePose(b, activeShop?.edgeIdx);
      if (!pose) continue;

      if (activeShop) {
        realShops.push({ ...pose, shop: activeShop });
      } else if (resWoodDoors.length + resShutters.length < 1800) {
        if (b.id % 3 === 0) {
          resShutters.push({ x: pose.x, y: pose.y, z: pose.z, angle: pose.angle });
        } else {
          resWoodDoors.push({ x: pose.x, y: pose.y, z: pose.z, angle: pose.angle });
        }
      }
    }

    // 1. Sicilian residential ground-floor portals (portoncini in legno + saracinesche/garage chiusi)
    const stoneTrimMat = new THREE.MeshStandardMaterial({ color: '#d9ceb8', roughness: 0.78 });
    if (resWoodDoors.length > 0) {
      const frameGeo = new THREE.BoxGeometry(1.52, 2.55, 0.24);
      frameGeo.translate(0, 1.32, -0.05);
      const doorGeo = new THREE.BoxGeometry(1.16, 2.28, 0.28);
      doorGeo.translate(0, 1.2, -0.03);
      const doorMat = new THREE.MeshStandardMaterial({ color: '#4c3222', roughness: 0.76 });
      const frames = new THREE.InstancedMesh(frameGeo, stoneTrimMat, resWoodDoors.length);
      const doors = new THREE.InstancedMesh(doorGeo, doorMat, resWoodDoors.length);
      for (let i = 0; i < resWoodDoors.length; i++) {
        const d = resWoodDoors[i];
        _dummy.position.set(d.x, d.y + 0.15, d.z);
        _dummy.rotation.set(0, d.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        frames.setMatrixAt(i, _dummy.matrix);
        doors.setMatrixAt(i, _dummy.matrix);
      }
      frames.instanceMatrix.needsUpdate = true;
      doors.instanceMatrix.needsUpdate = true;
      frames.computeBoundingSphere();
      doors.computeBoundingSphere();
      this.groundFloorGroup.add(frames, doors);
    }

    if (resShutters.length > 0) {
      const gFrameGeo = new THREE.BoxGeometry(2.55, 2.45, 0.24);
      gFrameGeo.translate(0, 1.26, -0.05);
      const shutterGeo = new THREE.BoxGeometry(2.2, 2.22, 0.28);
      shutterGeo.translate(0, 1.15, -0.03);
      const shutterMat = new THREE.MeshStandardMaterial({
        color: '#5a605d',
        roughness: 0.62,
        metalness: 0.35,
      });
      const gFrames = new THREE.InstancedMesh(gFrameGeo, stoneTrimMat, resShutters.length);
      const shutters = new THREE.InstancedMesh(shutterGeo, shutterMat, resShutters.length);
      for (let i = 0; i < resShutters.length; i++) {
        const s = resShutters[i];
        _dummy.position.set(s.x, s.y + 0.15, s.z);
        _dummy.rotation.set(0, s.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        gFrames.setMatrixAt(i, _dummy.matrix);
        shutters.setMatrixAt(i, _dummy.matrix);
      }
      gFrames.instanceMatrix.needsUpdate = true;
      shutters.instanceMatrix.needsUpdate = true;
      gFrames.computeBoundingSphere();
      shutters.computeBoundingSphere();
      this.groundFloorGroup.add(gFrames, shutters);
    }

    // 2. Real OSM + NEGOZI_REALI_RIESI + user-edited shops only
    if (realShops.length > 0) {
      const vitrineGeo = new THREE.BoxGeometry(3.4, 2.5, 0.25);
      vitrineGeo.translate(0, 1.35, -0.08);
      const vitrineMat = new THREE.MeshStandardMaterial({
        color: '#1b232b',
        emissive: '#ffb85c',
        emissiveIntensity: 0.24,
        roughness: 0.25,
        metalness: 0.4,
      });
      const awningGeo = new THREE.BoxGeometry(3.6, 0.18, 1.35);
      awningGeo.rotateX(0.28);
      awningGeo.translate(0, 2.75, 0.56);
      const awningMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });
      const signGeo = new THREE.BoxGeometry(2.85, 0.68, 0.12);
      signGeo.translate(0, 3.38, 0.22);

      const awningPalette: Record<ShopKind, string> = {
        bar: '#993d2b',
        negozio: '#1e3a5f',
        panificio: '#b45309',
        farmacia: '#15803d',
        banca: '#334155',
      };

      const vitrines = new THREE.InstancedMesh(vitrineGeo, vitrineMat, realShops.length);
      const awnings = new THREE.InstancedMesh(awningGeo, awningMat, realShops.length);

      const pg = this.osm.piazzaGaribaldiCenter;
      const darkFurnMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.55 });
      const tableSpots: Array<{ x: number; y: number; z: number }> = [];

      for (let i = 0; i < realShops.length; i++) {
        const rs = realShops[i];
        _dummy.position.set(rs.x, rs.y + 0.2, rs.z);
        _dummy.rotation.set(0, rs.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        vitrines.setMatrixAt(i, _dummy.matrix);
        awnings.setMatrixAt(i, _dummy.matrix);
        awnings.setColorAt(i, _colorA.set(awningPalette[rs.shop.kind]));

        const cacheKey = `${rs.shop.kind}:${rs.shop.name}`;
        let signTex = this.signTextureCache.get(cacheKey);
        if (!signTex) {
          signTex = createShopSignTexture(rs.shop.name, rs.shop.kind, maxAniso);
          this.signTextureCache.set(cacheKey, signTex);
        }
        const signMesh = new THREE.Mesh(
          signGeo,
          new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42 })
        );
        signMesh.position.set(rs.x, rs.y + 0.2, rs.z);
        signMesh.rotation.y = rs.angle;
        this.groundFloorGroup.add(signMesh);

        if (rs.shop.kind === 'bar') {
          const isNaifPiazza =
            /naif/i.test(rs.shop.name) && Math.hypot(rs.x - pg.x, rs.z - pg.z) < 42;
          if (isNaifPiazza) {
            this.buildBarNaifPergola(maxAniso);
          } else {
            const tx = -rs.nz;
            const tz = rs.nx;
            for (const off of [-0.95, 0.95]) {
              const dx = rs.x + rs.nx * 1.45 + tx * off;
              const dz = rs.z + rs.nz * 1.45 + tz * off;
              tableSpots.push({ x: dx, y: this.terrain.getHeight(dx, dz) + 0.24, z: dz });
            }
          }
        }
      }

      vitrines.instanceMatrix.needsUpdate = true;
      awnings.instanceMatrix.needsUpdate = true;
      if (awnings.instanceColor) awnings.instanceColor.needsUpdate = true;
      vitrines.computeBoundingSphere();
      awnings.computeBoundingSphere();
      this.groundFloorGroup.add(vitrines, awnings);

      // Warm RectAreaLights on main shopfront vitrines (Corso Vittorio Emanuele & Piazza Garibaldi)
      if (!this.isSoftwareGl) {
        const sortedShops = [...realShops].sort(
          (a, b) => Math.hypot(a.x - pg.x, a.z - pg.z) - Math.hypot(b.x - pg.x, b.z - pg.z)
        );
        const maxLights = Math.min(14, sortedShops.length);
        for (let i = 0; i < maxLights; i++) {
          const rs = sortedShops[i];
          const rectLight = new THREE.RectAreaLight('#ffba66', 0.35, 3.2, 2.1);
          rectLight.position.set(rs.x + rs.nx * 0.62, rs.y + 1.65, rs.z + rs.nz * 0.62);
          rectLight.lookAt(rs.x + rs.nx * 6, rs.y + 1.0, rs.z + rs.nz * 6);
          this.scene.add(rectLight);
          this.shopRectLights.push(rectLight);
        }
        this.syncShopLightsIntensity();
      }

      if (tableSpots.length > 0) {
        const tblTop = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 8);
        tblTop.translate(0, 0.76, 0);
        const tblLeg = new THREE.CylinderGeometry(0.05, 0.16, 0.76, 6);
        tblLeg.translate(0, 0.38, 0);
        const tblGeo = safeMerge([tblTop, tblLeg])!;
        const tblInst = new THREE.InstancedMesh(tblGeo, darkFurnMat, tableSpots.length);
        for (let i = 0; i < tableSpots.length; i++) {
          const t = tableSpots[i];
          _dummy.position.set(t.x, t.y, t.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          tblInst.setMatrixAt(i, _dummy.matrix);
        }
        tblInst.instanceMatrix.needsUpdate = true;
        tblInst.computeBoundingSphere();
        this.groundFloorGroup.add(tblInst);
      }
    }
  }

  private buildBarNaifPergola(maxAnisotropy: number) {
    const naifPos = this.piazzaLocal(-12, 10.6);
    const naifGroup = new THREE.Group();
    naifGroup.position.set(naifPos.x, this.terrain.getHeight(naifPos.x, naifPos.z) + 0.36, naifPos.z);
    naifGroup.rotation.y = this.piazzaAxisAngle;

    const whiteSteelMat = new THREE.MeshStandardMaterial({ color: '#f4f4f5', roughness: 0.45, metalness: 0.25 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#f9f8f4', roughness: 0.72 });
    const darkFurnMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.55 });
    const terracottaAccentMat = new THREE.MeshStandardMaterial({ color: '#a54a36', roughness: 0.8 });

    const pergolaRoof = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.18, 11.4), canopyMat);
    pergolaRoof.position.set(0, 3.05, 0);
    pergolaRoof.rotation.z = 0.05;
    pergolaRoof.castShadow = !this.isSoftwareGl;
    naifGroup.add(pergolaRoof);

    for (const px of [-2.35, 2.35]) {
      for (const pz of [-5.2, 0, 5.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.05, 0.12), whiteSteelMat);
        post.position.set(px, 1.52, pz);
        naifGroup.add(post);
      }
    }

    for (const tz of [-3.6, -1.2, 1.2, 3.6]) {
      for (const tx of [-1.0, 0.9]) {
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 8), darkFurnMat);
        tbl.position.set(tx, 0.78, tz);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.14, 0.78, 6), darkFurnMat);
        leg.position.set(tx, 0.39, tz);
        naifGroup.add(tbl, leg);
      }
    }

    const naifCorner = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.3, 6.2), terracottaAccentMat);
    naifCorner.position.set(3.2, 1.65, -2.6);
    const naifSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.65, 2.8),
      new THREE.MeshStandardMaterial({ map: createShopSignTexture('Naif', 'NAIF', maxAnisotropy), roughness: 0.4 })
    );
    naifSign.position.set(2.9, 3.25, -1.8);
    naifGroup.add(naifCorner, naifSign);

    const binMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.72 });
    for (const bz of [-4.9, -5.6]) {
      const bin = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.85, 0.48), binMat);
      bin.position.set(2.55, 0.425, bz);
      naifGroup.add(bin);
    }
    this.groundFloorGroup.add(naifGroup);
  }

  private buildChurchMonument(
    pos: { x: number; z: number },
    lookAtPos: { x: number; z: number },
    scale: number,
    towerSide: number,
    hasDomedSpire: boolean,
    isChiesaMadre = false
  ) {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const cmPose = isChiesaMadre ? this.computeChiesaMadrePose() : null;
    const placePos = cmPose ? cmPose.anchorPos : pos;
    const groundY = this.terrain.getHeight(placePos.x, placePos.z);
    const group = new THREE.Group();
    group.position.set(placePos.x, groundY, placePos.z);
    group.rotation.y = cmPose
      ? cmPose.rotY
      : Math.atan2(lookAtPos.x - placePos.x, lookAtPos.z - placePos.z);
    group.scale.setScalar(scale);

    if (isChiesaMadre) {
      // Authentic Chiesa Madre (Maria SS. della Catena) aligned flush with Piazza Garibaldi's west edge:
      // Warm honey sandstone ashlar blocks, flat classical horizontal cornice, rectangular upper window,
      // carved coat-of-arms (stemma), arched wood double doors, 3 crisp marble steps,
      // flanking ribbed stone planters with dwarf fan palms, glass floor uplights, and terracotta bell tower
      const ashlarTex = createFacadeTextures('ashlar-stone', maxAniso);
      const ashlarMat = new THREE.MeshStandardMaterial({
        map: ashlarTex.map,
        normalMap: ashlarTex.normalMap,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughnessMap: ashlarTex.roughnessMap,
        color: '#eadbc2',
        roughness: 0.96,
      });
      const trimMat = new THREE.MeshStandardMaterial({ color: '#dccab0', roughness: 0.72 });
      const marbleMat = new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.45 });
      const woodMat = new THREE.MeshStandardMaterial({ color: '#462a18', roughness: 0.74 });
      const brickTowerMat = new THREE.MeshStandardMaterial({ color: '#b75d45', roughness: 0.8 });
      const ironMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.45, metalness: 0.78 });
      const palmLeafMat = new THREE.MeshStandardMaterial({ color: '#4d7c3f', roughness: 0.76 });

      // Main church nave volume behind facade
      const nave = new THREE.Mesh(new THREE.BoxGeometry(13.8, 15.2, 20), ashlarMat);
      nave.position.set(0, 7.6, -4.4);
      nave.castShadow = !this.isSoftwareGl;
      nave.receiveShadow = !this.isSoftwareGl;
      group.add(nave);

      // Tall ashlar sandstone facade screen (front face at z = +6.9)
      const facade = new THREE.Mesh(new THREE.BoxGeometry(14.4, 16.8, 2.2), ashlarMat);
      facade.position.set(0, 8.4, 5.8);
      facade.castShadow = !this.isSoftwareGl;
      facade.receiveShadow = !this.isSoftwareGl;
      group.add(facade);

      // Flat horizontal moulded entablature + dentil cornice (no triangular pediment!)
      const lowerBand = new THREE.Mesh(new THREE.BoxGeometry(14.7, 0.42, 2.42), trimMat);
      lowerBand.position.set(0, 7.8, 5.85);
      const topCornice = new THREE.Mesh(new THREE.BoxGeometry(15.1, 0.95, 2.65), trimMat);
      topCornice.position.set(0, 16.65, 5.9);
      const atticCrest = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.35, 1.4), trimMat);
      atticCrest.position.set(0, 17.7, 5.75);
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.8, 0.22), ironMat);
      crossV.position.set(0, 19.2, 5.8);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.2, 0.2), ironMat);
      crossH.position.set(0, 19.5, 5.8);
      group.add(lowerBand, topCornice, atticCrest, crossV, crossH);

      // 4 Sandstone vertical pilasters + 2 low entrance pedestals (Photo 3 & 7)
      for (const px of [-6.1, -2.2, 2.2, 6.1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.88, 15.8, 0.48), trimMat);
        pil.position.set(px, 8.0, 6.85);
        group.add(pil);
      }
      for (const px of [-2.2, 2.2]) {
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.24, 1.75, 0.88), trimMat);
        plinth.position.set(px, 0.9, 7.05);
        const plinthCap = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.22, 1.04), trimMat);
        plinthCap.position.set(px, 1.85, 7.05);
        group.add(plinth, plinthCap);
      }

      // Tall arched portal with moulded sandstone architrave & recessed dark carved wooden doors
      const portalLintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.52, 0.72), trimMat);
      portalLintel.position.set(0, 6.75, 6.85);
      const portalArch = new THREE.Mesh(
        new THREE.CylinderGeometry(1.78, 1.78, 0.52, 18, 1, false, 0, Math.PI),
        trimMat
      );
      portalArch.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      portalArch.position.set(0, 4.7, 6.85);
      const doorBase = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.3, 0.42), woodMat);
      doorBase.position.set(0, 2.85, 6.82);
      const doorArch = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.4, 0.42, 16, 1, false, 0, Math.PI),
        woodMat
      );
      doorArch.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      doorArch.position.set(0, 4.7, 6.82);
      group.add(portalLintel, portalArch, doorBase, doorArch);

      // Carved stone coat-of-arms (stemma) + rectangular stone-framed upper window (Photo 3)
      const stemma = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.55, 0.35), trimMat);
      stemma.position.set(0, 8.85, 6.95);
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.0, 0.45), trimMat);
      winFrame.position.set(0, 12.1, 6.88);
      const winGlass = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 2.2, 0.5),
        new THREE.MeshStandardMaterial({ color: '#1e2733', roughness: 0.25, metalness: 0.4 })
      );
      winGlass.position.set(0, 12.1, 6.9);
      group.add(stemma, winFrame, winGlass);

      // 3 Crisp white marble entrance steps + compact pale stone sidewalk apron
      const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(16.0, 0.26, 2.5), trimMat);
      sidewalk.position.set(0, 0.14, 8.05);
      sidewalk.receiveShadow = !this.isSoftwareGl;
      group.add(sidewalk);

      for (let s = 0; s < 3; s++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(4.2 - s * 0.25, 0.2, 1.15 - s * 0.28), marbleMat);
        step.position.set(0, 0.3 + s * 0.19, 7.45 - s * 0.24);
        step.receiveShadow = true;
        group.add(step);
      }

      // Recessed square glass floor uplights + 2 round ribbed stone planters with dwarf fan palms (Photo 7)
      const uplightMat = new THREE.MeshStandardMaterial({
        color: '#99d5e8',
        emissive: '#38bdf8',
        emissiveIntensity: 0.25,
        roughness: 0.15,
      });
      for (const ux of [-4.6, -2.8, 2.8, 4.6]) {
        const up = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.42), uplightMat);
        up.position.set(ux, 0.28, 8.2);
        group.add(up);
      }
      for (const px of [-2.55, 2.55]) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.65, 12), trimMat);
        pot.position.set(px, 0.58, 7.95);
        const potBand = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.08, 12), ironMat);
        potBand.position.set(px, 0.7, 7.95);
        group.add(pot, potBand);
        for (let f = 0; f < 6; f++) {
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.82, 5), palmLeafMat);
          const a = (f / 6) * Math.PI * 2;
          frond.position.set(px + Math.cos(a) * 0.22, 1.12, 7.95 + Math.sin(a) * 0.22);
          frond.rotation.set(Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65);
          group.add(frond);
        }
      }

      // "fermata bus" pole sign on left edge of Chiesa Madre sidewalk (Photo 7)
      const busPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 2.4, 6), ironMat);
      busPole.position.set(-5.2, 1.45, 8.85);
      const busSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.52, 0.04),
        new THREE.MeshStandardMaterial({ map: createSignTexture('busstop'), roughness: 0.45 })
      );
      busSign.position.set(-5.2, 2.45, 8.85);
      group.add(busPole, busSign);

      // Terracotta-brick Left Bell Tower (Campanile) with circular clock & open metal belfry (Photo 2 & 3)
      const tx = -5.8;
      const tz = 2.6;
      const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(4.0, 21.8, 4.0), brickTowerMat);
      towerShaft.position.set(tx, 10.9, tz);
      towerShaft.castShadow = !this.isSoftwareGl;
      group.add(towerShaft);

      // Corner pale stone quoins & tower cornices
      const towerCap = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.58, 4.45), trimMat);
      towerCap.position.set(tx, 21.8, tz);
      const towerMidCap = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.42, 4.3), trimMat);
      towerMidCap.position.set(tx, 16.5, tz);
      group.add(towerCap, towerMidCap);

      // Circular white clock face with dark rim & hands facing Piazza Garibaldi
      const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.2, 18), ironMat);
      clockRim.rotation.x = Math.PI / 2;
      clockRim.position.set(tx, 18.6, tz + 2.04);
      const clockFace = new THREE.Mesh(
        new THREE.CylinderGeometry(0.9, 0.9, 0.24, 18),
        new THREE.MeshStandardMaterial({ color: '#fafaf9', roughness: 0.35 })
      );
      clockFace.rotation.x = Math.PI / 2;
      clockFace.position.set(tx, 18.6, tz + 2.05);
      const handH = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.04), ironMat);
      handH.position.set(tx, 18.78, tz + 2.19);
      const handM = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.07, 0.04), ironMat);
      handM.position.set(tx + 0.24, 18.6, tz + 2.19);
      group.add(clockRim, clockFace, handH, handM);

      // Open iron belfry cage (campaniletto metallico) + bronze bell + cross finial on top of tower
      for (const [cx, cz] of [
        [-1.1, -1.1],
        [1.1, -1.1],
        [-1.1, 1.1],
        [1.1, 1.1],
      ]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.2, 0.14), ironMat);
        post.position.set(tx + cx, 23.6, tz + cz);
        group.add(post);
      }
      const belfryTop = new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.2, 4), ironMat);
      belfryTop.rotation.y = Math.PI / 4;
      belfryTop.position.set(tx, 25.7, tz);
      const bell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.58, 0.85, 10),
        new THREE.MeshStandardMaterial({ color: '#785a3a', roughness: 0.4, metalness: 0.72 })
      );
      bell.position.set(tx, 23.8, tz);
      const towerCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 0.12), ironMat);
      towerCrossV.position.set(tx, 26.8, tz);
      const towerCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.12), ironMat);
      towerCrossH.position.set(tx, 27.1, tz);
      group.add(belfryTop, bell, towerCrossV, towerCrossH);

      this.scene.add(group);
      return;
    }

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
    // 1. Chiesa Madre (Maria SS. della Catena) on west side facing ESE across Piazza Garibaldi
    this.buildChurchMonument(this.osm.chiesaMadreCenter, pg, 1.0, -1, false, true);
    // 2. Chiesa del Santissimo Crocifisso
    this.buildChurchMonument(this.osm.crocifissoCenter, pg, 0.85, -1, true, false);
    // 3. Chiesa di San Giovanni Bosco (Oratorio Salesiano)
    this.buildChurchMonument(this.osm.sanGiovanniBoscoCenter, pg, 0.9, 1, false, false);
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
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // 1. Modern pale travertine slab benches with cream block pedestals (Photos 2 & 4)
    const benchSlab = new THREE.BoxGeometry(2.15, 0.16, 0.62);
    benchSlab.translate(0, 0.46, 0);
    const benchFootL = new THREE.BoxGeometry(0.28, 0.38, 0.56);
    benchFootL.translate(-0.72, 0.19, 0);
    const benchFootR = new THREE.BoxGeometry(0.28, 0.38, 0.56);
    benchFootR.translate(0.72, 0.19, 0);
    const benchGeo = safeMerge([benchSlab, benchFootL, benchFootR])!;
    const benchMat = new THREE.MeshStandardMaterial({ color: '#dfd6c5', roughness: 0.7 });

    const benchLocalCoords: Array<[number, number, number]> = [
      [-17, -7.8, Math.PI * 0.5],
      [-11, -7.8, Math.PI * 0.5],
      [-5, -7.8, Math.PI * 0.5],
      [1, -7.8, Math.PI * 0.5],
      [7, -7.8, Math.PI * 0.5],
      [13, -7.8, Math.PI * 0.5],
      [-17, 7.6, -Math.PI * 0.5],
      [-7, 7.6, -Math.PI * 0.5],
      [3, 7.6, -Math.PI * 0.5],
      [12, 7.6, -Math.PI * 0.5],
      [18, 7.6, -Math.PI * 0.5],
      [20, 0, 0],
    ];
    const benchInst = new THREE.InstancedMesh(benchGeo, benchMat, benchLocalCoords.length);
    benchInst.castShadow = !this.isSoftwareGl;
    benchInst.receiveShadow = !this.isSoftwareGl;
    for (let i = 0; i < benchLocalCoords.length; i++) {
      const [along, across, rot] = benchLocalCoords[i];
      const p = this.piazzaLocal(along, across);
      _dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + 0.36, p.z);
      _dummy.rotation.set(0, this.piazzaAxisAngle + rot, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      benchInst.setMatrixAt(i, _dummy.matrix);
    }
    benchInst.instanceMatrix.needsUpdate = true;
    benchInst.computeBoundingSphere();
    this.scene.add(benchInst);

    // 2. Square concrete planters with compact ornamental citrus/ficus trees (Photos 1 & 4)
    const planterCoords: Array<[number, number]> = [
      [-14, -8.2],
      [-2, -8.2],
      [10, -8.2],
      [18, -8.2],
      [-14, 8.0],
      [-1, 8.0],
      [9, 8.0],
      [17, 8.0],
    ];
    const planterBoxGeo = new THREE.BoxGeometry(1.18, 0.85, 1.18);
    planterBoxGeo.translate(0, 0.425, 0);
    const planterRimGeo = new THREE.BoxGeometry(1.26, 0.1, 1.26);
    planterRimGeo.translate(0, 0.86, 0);
    const planterMergedGeo = safeMerge([planterBoxGeo, planterRimGeo])!;
    const planterInst = new THREE.InstancedMesh(
      planterMergedGeo,
      new THREE.MeshStandardMaterial({ color: '#9ca0a4', roughness: 0.82 }),
      planterCoords.length
    );

    const citrusTrunkGeo = new THREE.CylinderGeometry(0.06, 0.08, 1.45, 6);
    citrusTrunkGeo.translate(0, 1.45, 0);
    const citrusCrownA = new THREE.DodecahedronGeometry(0.88, 0);
    citrusCrownA.translate(0, 2.35, 0);
    const citrusCrownB = new THREE.DodecahedronGeometry(0.55, 0);
    citrusCrownB.translate(0.32, 2.65, -0.2);
    const citrusCrownGeo = safeMerge([citrusCrownA, citrusCrownB])!;

    const trunkInst = new THREE.InstancedMesh(
      citrusTrunkGeo,
      new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.9 }),
      planterCoords.length
    );
    const crownInst = new THREE.InstancedMesh(
      citrusCrownGeo,
      new THREE.MeshStandardMaterial({ color: '#5b8a36', roughness: 0.78 }),
      planterCoords.length
    );
    planterInst.castShadow = !this.isSoftwareGl;
    crownInst.castShadow = !this.isSoftwareGl;

    for (let i = 0; i < planterCoords.length; i++) {
      const [along, across] = planterCoords[i];
      const p = this.piazzaLocal(along, across);
      _dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + 0.36, p.z);
      _dummy.rotation.set(0, this.piazzaAxisAngle + i * 0.7, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      planterInst.setMatrixAt(i, _dummy.matrix);
      trunkInst.setMatrixAt(i, _dummy.matrix);
      crownInst.setMatrixAt(i, _dummy.matrix);
    }
    planterInst.instanceMatrix.needsUpdate = true;
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    planterInst.computeBoundingSphere();
    trunkInst.computeBoundingSphere();
    crownInst.computeBoundingSphere();
    this.scene.add(planterInst, trunkInst, crownInst);

    // 3. Carved cream limestone totem / drinking fountain with 3 dark niches (Photos 1 & 4)
    const totemPos = this.piazzaLocal(4, -7.2);
    const totemGroup = new THREE.Group();
    totemGroup.position.set(totemPos.x, this.terrain.getHeight(totemPos.x, totemPos.z) + 0.36, totemPos.z);
    totemGroup.rotation.y = this.piazzaAxisAngle + Math.PI * 0.5;
    const totemStoneMat = new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.74 });
    const nicheMat = new THREE.MeshStandardMaterial({ color: '#443d35', roughness: 0.85 });
    const totemBody = new THREE.Mesh(new THREE.BoxGeometry(0.58, 2.25, 0.56), totemStoneMat);
    totemBody.position.y = 1.125;
    totemBody.castShadow = !this.isSoftwareGl;
    totemGroup.add(totemBody);
    for (const ny of [0.75, 1.32, 1.85]) {
      const niche = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.14), nicheMat);
      niche.position.set(0, ny, 0.24);
      totemGroup.add(niche);
    }
    this.scene.add(totemGroup);

    // 4. Cylindrical anthracite grooved bollards along pedestrian perimeter curb (Photo 1)
    const bollardCoords: Array<[number, number]> = [];
    for (let along = -22; along <= 22; along += 4.4) {
      bollardCoords.push([along, -11.4]);
      bollardCoords.push([along, 11.4]);
    }
    const bollardGeo = new THREE.CylinderGeometry(0.14, 0.15, 0.82, 10);
    bollardGeo.translate(0, 0.41, 0);
    const bollardInst = new THREE.InstancedMesh(
      bollardGeo,
      new THREE.MeshStandardMaterial({ color: '#26292d', roughness: 0.42, metalness: 0.75 }),
      bollardCoords.length
    );
    for (let i = 0; i < bollardCoords.length; i++) {
      const [along, across] = bollardCoords[i];
      const p = this.piazzaLocal(along, across);
      _dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + 0.36, p.z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      bollardInst.setMatrixAt(i, _dummy.matrix);
    }
    bollardInst.instanceMatrix.needsUpdate = true;
    bollardInst.computeBoundingSphere();
    this.scene.add(bollardInst);

    // 5. Small cream stone cherub/putto pedestal + folded white umbrella (Photo 2)
    const whiteSteelMat = new THREE.MeshStandardMaterial({ color: '#f4f4f5', roughness: 0.45, metalness: 0.25 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#f9f8f4', roughness: 0.72 });
    const puttoPos = this.piazzaLocal(-4.5, 6.2);
    const puttoGroup = new THREE.Group();
    puttoGroup.position.set(puttoPos.x, this.terrain.getHeight(puttoPos.x, puttoPos.z) + 0.36, puttoPos.z);
    const puttoPed = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.05, 0.75), totemStoneMat);
    puttoPed.position.y = 0.525;
    const puttoStat = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), new THREE.MeshStandardMaterial({ color: '#d7be9d', roughness: 0.68 }));
    puttoStat.position.y = 1.3;
    const umbPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.4, 6), whiteSteelMat);
    umbPole.position.set(0.95, 1.7, -0.4);
    const umbFold = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.9, 8), canopyMat);
    umbFold.position.set(0.95, 2.35, -0.4);
    puttoGroup.add(puttoPed, puttoStat, umbPole, umbFold);
    this.scene.add(puttoGroup);

    // 6. Round stone pots with dwarf fan palms along east storefronts (Photos 1 & 2)
    const eastPotCoords: Array<[number, number]> = [
      [1, 12.6],
      [6, 12.6],
      [11, 12.6],
      [16, 12.6],
    ];
    const potGeo = new THREE.CylinderGeometry(0.42, 0.34, 0.58, 10);
    potGeo.translate(0, 0.29, 0);
    const palmBallGeo = new THREE.DodecahedronGeometry(0.68, 0);
    palmBallGeo.translate(0, 0.95, 0);
    const potInst = new THREE.InstancedMesh(potGeo, totemStoneMat, eastPotCoords.length);
    const palmBallInst = new THREE.InstancedMesh(
      palmBallGeo,
      new THREE.MeshStandardMaterial({ color: '#4d7c3f', roughness: 0.78 }),
      eastPotCoords.length
    );
    for (let i = 0; i < eastPotCoords.length; i++) {
      const p = this.piazzaLocal(eastPotCoords[i][0], eastPotCoords[i][1]);
      _dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + 0.36, p.z);
      _dummy.rotation.set(0, i * 0.9, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      potInst.setMatrixAt(i, _dummy.matrix);
      palmBallInst.setMatrixAt(i, _dummy.matrix);
    }
    potInst.instanceMatrix.needsUpdate = true;
    palmBallInst.instanceMatrix.needsUpdate = true;
    this.scene.add(potInst, palmBallInst);

    // 7. Marble Street Plaques ("VIA ROMA" SW corner, "P.ZZA GARIBALDI" NE corner - Photos 6 & 8)
    const viaRomaSpot = this.piazzaLocal(25.5, -14.8);
    const viaRomaPlaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.45, 0.08),
      new THREE.MeshStandardMaterial({ map: createStreetPlaqueTexture('VIA ROMA', maxAniso), roughness: 0.5 })
    );
    viaRomaPlaque.position.set(viaRomaSpot.x, this.terrain.getHeight(viaRomaSpot.x, viaRomaSpot.z) + 3.2, viaRomaSpot.z);
    viaRomaPlaque.rotation.y = this.piazzaAxisAngle + Math.PI * 0.5;
    this.scene.add(viaRomaPlaque);

    const pzzaPlaqueSpot = this.piazzaLocal(-21.5, 14.2);
    const pzzaPlaque = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.45, 0.08),
      new THREE.MeshStandardMaterial({ map: createStreetPlaqueTexture('P.ZZA GARIBALDI', maxAniso), roughness: 0.5 })
    );
    pzzaPlaque.position.set(pzzaPlaqueSpot.x, this.terrain.getHeight(pzzaPlaqueSpot.x, pzzaPlaqueSpot.z) + 3.3, pzzaPlaqueSpot.z);
    pzzaPlaque.rotation.y = this.piazzaAxisAngle - Math.PI * 0.5;
    this.scene.add(pzzaPlaque);

    // 8. Ornate 4-lantern cast-iron streetlamps (Lampioni a 4 bracci) in Piazza Garibaldi (Photos 1, 2, 4, 6)
    const fourLampLocal: Array<[number, number]> = [
      [-19, -9.8],
      [-6, -9.8],
      [8, -9.8],
      [20, -9.8],
      [-19, 9.6],
      [-5, 9.6],
      [8, 9.6],
      [20, 9.6],
      [-23, 0],
      [23, 0],
    ];
    const pBase = new THREE.CylinderGeometry(0.18, 0.28, 1.0, 8);
    pBase.translate(0, 0.5, 0);
    const pShaft = new THREE.CylinderGeometry(0.07, 0.12, 4.1, 8);
    pShaft.translate(0, 3.05, 0);
    const pFinial = new THREE.ConeGeometry(0.12, 0.55, 6);
    pFinial.translate(0, 5.4, 0);
    const fourParts: THREE.BufferGeometry[] = [pBase, pShaft, pFinial];
    const fourBulbGeos: THREE.BufferGeometry[] = [];
    for (let a = 0; a < 4; a++) {
      const ang = (a / 4) * Math.PI * 2 + Math.PI * 0.25;
      const arm = new THREE.BoxGeometry(0.75, 0.07, 0.07);
      arm.translate(0.38, 0, 0);
      arm.rotateY(ang);
      arm.translate(0, 4.95, 0);
      fourParts.push(arm);

      const hood = new THREE.ConeGeometry(0.24, 0.18, 6);
      hood.translate(Math.cos(ang) * 0.72, 5.44, -Math.sin(ang) * 0.72);
      fourParts.push(hood);

      const lantern = new THREE.CylinderGeometry(0.18, 0.12, 0.38, 6);
      lantern.translate(Math.cos(ang) * 0.72, 5.18, -Math.sin(ang) * 0.72);
      fourBulbGeos.push(lantern);
    }

    const poleMat = new THREE.MeshStandardMaterial({
      color: '#1b1d20',
      roughness: 0.4,
      metalness: 0.8,
    });
    this.lampBulbMat = new THREE.MeshStandardMaterial({
      color: '#fff4d4',
      emissive: new THREE.Color('#ffaa38'),
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });

    const fourPoles = new THREE.InstancedMesh(safeMerge(fourParts)!, poleMat, fourLampLocal.length);
    const fourBulbs = new THREE.InstancedMesh(safeMerge(fourBulbGeos)!, this.lampBulbMat, fourLampLocal.length);
    for (let i = 0; i < fourLampLocal.length; i++) {
      const p = this.piazzaLocal(fourLampLocal[i][0], fourLampLocal[i][1]);
      _dummy.position.set(p.x, this.terrain.getHeight(p.x, p.z) + 0.36, p.z);
      _dummy.rotation.set(0, this.piazzaAxisAngle, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      fourPoles.setMatrixAt(i, _dummy.matrix);
      fourBulbs.setMatrixAt(i, _dummy.matrix);
    }
    fourPoles.instanceMatrix.needsUpdate = true;
    fourBulbs.instanceMatrix.needsUpdate = true;
    fourPoles.computeBoundingSphere();
    fourBulbs.computeBoundingSphere();
    this.scene.add(fourPoles, fourBulbs);

    // Single-lantern historic streetlamps along Corso Vittorio Emanuele & outer pedestrian alleys
    const lampSpots: Array<{ x: number; z: number }> = [];
    for (const r of this.osm.roads) {
      if (!r.isMainAxis && r.roadClass !== 'pedestrian') continue;
      for (let i = 0; i < r.points.length; i += 2) {
        if (lampSpots.length >= 160) break;
        const p = r.points[i];
        lampSpots.push({ x: p.x + r.width * 0.56, z: p.z + 0.8 });
      }
    }

    if (lampSpots.length > 0) {
      const postBase = new THREE.CylinderGeometry(0.16, 0.26, 0.9, 6);
      postBase.translate(0, 0.45, 0);
      const postShaft = new THREE.CylinderGeometry(0.06, 0.11, 4.3, 6);
      postShaft.translate(0, 3.05, 0);
      const bracket = new THREE.BoxGeometry(0.75, 0.08, 0.08);
      bracket.translate(0.32, 5.1, 0);
      const poleGeo = safeMerge([postBase, postShaft, bracket])!;
      const bulbGeo = new THREE.CylinderGeometry(0.18, 0.12, 0.38, 6);
      bulbGeo.translate(0.62, 5.32, 0);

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

    // 9. Urban Litter Bins (Cestini gettacarte) in Piazza Garibaldi, Corso V.E. & corners
    const binLocalCoords: Array<[number, number]> = [
      [-18, -9.2], [-3, -9.2], [11, -9.2], [21, -9.2],
      [-18, 9.0], [2, 9.0], [15, 9.0],
    ];
    const binSpots: Array<{ x: number; y: number; z: number }> = [];
    for (const [al, ac] of binLocalCoords) {
      const p = this.piazzaLocal(al, ac);
      binSpots.push({ x: p.x, y: this.terrain.getHeight(p.x, p.z) + 0.36, z: p.z });
    }
    for (let i = 0; i < lampSpots.length; i += 6) {
      if (binSpots.length >= 42) break;
      const s = lampSpots[i];
      binSpots.push({ x: s.x + 0.65, y: this.terrain.getHeight(s.x + 0.65, s.z) + 0.32, z: s.z });
    }
    if (binSpots.length > 0) {
      const binPost = new THREE.CylinderGeometry(0.05, 0.05, 0.92, 6);
      binPost.translate(0, 0.46, 0);
      const binDrum = new THREE.CylinderGeometry(0.19, 0.16, 0.56, 10);
      binDrum.translate(0, 0.58, 0);
      const binHood = new THREE.ConeGeometry(0.22, 0.14, 10);
      binHood.translate(0, 0.96, 0);
      const binGeo = safeMerge([binPost, binDrum, binHood])!;
      const binMat = new THREE.MeshStandardMaterial({ color: '#1f4d36', roughness: 0.52, metalness: 0.35 });
      const binInst = new THREE.InstancedMesh(binGeo, binMat, binSpots.length);
      binInst.castShadow = !this.isSoftwareGl;
      for (let i = 0; i < binSpots.length; i++) {
        const bs = binSpots[i];
        _dummy.position.set(bs.x, bs.y, bs.z);
        _dummy.rotation.set(0, i * 0.7, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        binInst.setMatrixAt(i, _dummy.matrix);
      }
      binInst.instanceMatrix.needsUpdate = true;
      binInst.computeBoundingSphere();
      this.scene.add(binInst);
    }

    // 10. Mediterranean Palms (Palme mediterranee) framing Villa Comunale, Corso & outer squares
    const palmSpots: Array<{ x: number; z: number; scale: number }> = [];
    const vc = this.osm.villaComunaleCenter;
    for (const [ox, oz] of [
      [-23, -18], [23, -18], [-23, 18], [23, 18], [-24, 0], [24, 0],
    ]) {
      palmSpots.push({ x: vc.x + ox, z: vc.z + oz, scale: 0.95 + (Math.abs(ox + oz) % 3) * 0.12 });
    }
    const bv = this.osm.belvedereCenter;
    for (const bz of [-10, 10]) {
      palmSpots.push({ x: bv.x - 6, z: bv.z + bz, scale: 1.05 });
    }
    for (let i = 0; i < lampSpots.length && palmSpots.length < 32; i += 12) {
      const s = lampSpots[i];
      if (Math.hypot(s.x - this.osm.piazzaGaribaldiCenter.x, s.z - this.osm.piazzaGaribaldiCenter.z) > 68) {
        palmSpots.push({ x: s.x + 1.4, z: s.z + 1.2, scale: 0.88 + (i % 4) * 0.08 });
      }
    }
    if (palmSpots.length > 0) {
      const pTrunkParts: THREE.BufferGeometry[] = [];
      for (let seg = 0; seg < 6; seg++) {
        const segGeo = new THREE.CylinderGeometry(0.2 - seg * 0.015, 0.23 - seg * 0.015, 0.98, 7);
        segGeo.translate(Math.sin(seg * 0.18) * 0.24, 0.48 + seg * 0.9, 0);
        pTrunkParts.push(segGeo);
      }
      const pTrunkGeo = safeMerge(pTrunkParts)!;
      const frondParts: THREE.BufferGeometry[] = [];
      for (let f = 0; f < 9; f++) {
        const a = (f / 9) * Math.PI * 2;
        const frond = new THREE.ConeGeometry(0.44, 2.55, 5);
        frond.scale(1, 1, 0.35);
        frond.rotateX(1.08);
        frond.rotateY(a);
        frond.translate(Math.sin(a) * 1.1, 5.75, Math.cos(a) * 1.1);
        frondParts.push(frond);
      }
      const pCrownGeo = safeMerge(frondParts)!;
      const palmTrunks = new THREE.InstancedMesh(
        pTrunkGeo,
        new THREE.MeshStandardMaterial({ color: '#745b43', roughness: 0.94 }),
        palmSpots.length
      );
      const palmCrowns = new THREE.InstancedMesh(
        pCrownGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 }),
        palmSpots.length
      );
      palmTrunks.castShadow = !this.isSoftwareGl;
      palmCrowns.castShadow = !this.isSoftwareGl;
      const palmGreens = ['#4b7a38', '#568542', '#3f6c2f'];
      for (let i = 0; i < palmSpots.length; i++) {
        const ps = palmSpots[i];
        _dummy.position.set(ps.x, this.terrain.getHeight(ps.x, ps.z) + 0.15, ps.z);
        _dummy.rotation.set(0, i * 1.37, 0);
        _dummy.scale.setScalar(ps.scale);
        _dummy.updateMatrix();
        palmTrunks.setMatrixAt(i, _dummy.matrix);
        palmCrowns.setMatrixAt(i, _dummy.matrix);
        palmCrowns.setColorAt(i, _colorA.set(palmGreens[i % palmGreens.length]));
      }
      palmTrunks.instanceMatrix.needsUpdate = true;
      palmCrowns.instanceMatrix.needsUpdate = true;
      if (palmCrowns.instanceColor) palmCrowns.instanceColor.needsUpdate = true;
      palmTrunks.computeBoundingSphere();
      palmCrowns.computeBoundingSphere();
      this.scene.add(palmTrunks, palmCrowns);
    }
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

    // Tall Mediterranean Holm Oaks (Lecci) in the four quadrants
    const treeMatTrunk = new THREE.MeshStandardMaterial({ color: '#584130', roughness: 0.92 });
    const treeMatLeaf = new THREE.MeshStandardMaterial({ color: '#35592d', roughness: 0.82 });
    const treeCoords = [
      [-16, -12], [-8, -13], [-18, -5],
      [16, -12], [9, -13], [18, -5],
      [-16, 12], [-9, 13], [-18, 5],
      [16, 12], [8, 13], [18, 5],
    ];
    for (let i = 0; i < treeCoords.length; i++) {
      const [tx, tz] = treeCoords[i];
      const sc = 0.88 + (i % 4) * 0.09;
      const tTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 4.6, 7), treeMatTrunk);
      tTrunk.position.set(tx, 2.3 * sc, tz);
      tTrunk.scale.setScalar(sc);
      const cMain = new THREE.Mesh(new THREE.DodecahedronGeometry(2.65, 1), treeMatLeaf);
      cMain.position.set(tx, 5.7 * sc, tz);
      cMain.scale.set(1.12 * sc, 0.88 * sc, 1.08 * sc);
      const cSub = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 1), treeMatLeaf);
      cSub.position.set(tx + (i % 2 === 0 ? 1.1 : -1.1), 6.2 * sc, tz + 0.6);
      cSub.scale.setScalar(sc);
      tTrunk.castShadow = !this.isSoftwareGl;
      cMain.castShadow = !this.isSoftwareGl;
      cSub.castShadow = !this.isSoftwareGl;
      group.add(tTrunk, cMain, cSub);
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
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }),
      cactusCount
    );
    const cactusColors = ['#4f7a3e', '#598744', '#436c34'];
    for (let i = 0; i < cactusCount; i++) {
      const ang = i * 1.61803;
      const rad = 550 + (i % 24) * 48;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      _dummy.position.set(cx, this.terrain.getHeight(cx, cz), cz);
      _dummy.rotation.set(0, i * 0.8, 0);
      _dummy.scale.setScalar(0.85 + (i % 5) * 0.14);
      _dummy.updateMatrix();
      cactusInst.setMatrixAt(i, _dummy.matrix);
      cactusInst.setColorAt(i, _colorA.set(cactusColors[i % cactusColors.length]));
    }
    cactusInst.instanceMatrix.needsUpdate = true;
    if (cactusInst.instanceColor) cactusInst.instanceColor.needsUpdate = true;
    cactusInst.computeBoundingSphere();
    this.scene.add(cactusInst);

    // 4. Lecci mediterranei (Mediterranean Holm Oaks along hillside ridges and town perimeter)
    const leccioCount = 96;
    const lTrunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 3.6, 7);
    lTrunkGeo.translate(0, 1.8, 0);
    const lCrownA = new THREE.DodecahedronGeometry(2.3, 1);
    lCrownA.scale(1.12, 0.86, 1.05);
    lCrownA.translate(0, 4.4, 0);
    const lCrownB = new THREE.DodecahedronGeometry(1.5, 1);
    lCrownB.translate(0.9, 4.9, -0.5);
    const lCrownGeo = safeMerge([lCrownA, lCrownB])!;
    const leccioTrunks = new THREE.InstancedMesh(
      lTrunkGeo,
      new THREE.MeshStandardMaterial({ color: '#584130', roughness: 0.92 }),
      leccioCount
    );
    const leccioCrowns = new THREE.InstancedMesh(
      lCrownGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }),
      leccioCount
    );
    leccioTrunks.castShadow = !this.isSoftwareGl;
    leccioCrowns.castShadow = !this.isSoftwareGl;
    const leccioPal = ['#35592d', '#3e6635', '#2d4e27'];
    for (let i = 0; i < leccioCount; i++) {
      const ang = i * 2.39996;
      const rad = 520 + (i % 16) * 42;
      const lx = Math.cos(ang) * rad;
      const lz = Math.sin(ang) * rad;
      _dummy.position.set(lx, this.terrain.getHeight(lx, lz), lz);
      _dummy.rotation.set(0, i * 1.1, 0);
      _dummy.scale.setScalar(0.84 + (i % 5) * 0.1);
      _dummy.updateMatrix();
      leccioTrunks.setMatrixAt(i, _dummy.matrix);
      leccioCrowns.setMatrixAt(i, _dummy.matrix);
      leccioCrowns.setColorAt(i, _colorA.set(leccioPal[i % leccioPal.length]));
    }
    leccioTrunks.instanceMatrix.needsUpdate = true;
    leccioCrowns.instanceMatrix.needsUpdate = true;
    if (leccioCrowns.instanceColor) leccioCrowns.instanceColor.needsUpdate = true;
    leccioTrunks.computeBoundingSphere();
    leccioCrowns.computeBoundingSphere();
    this.scene.add(leccioTrunks, leccioCrowns);
  }

  private buildCarsAndStreetSigns() {
    const carSpots: Array<{ x: number; z: number; angle: number; color: string }> = [];
    const signSpots: Array<{ x: number; z: number; angle: number; kind: 'oneway' | 'crosswalk' | 'stop' | 'pedestrian' }> = [];
    const carColors = ['#e5e7eb', '#9ca3af', '#60a5fa', '#1e3a5f', '#7f1d1d', '#374151'];
    const cm = this.osm.chiesaMadreCenter;
    const cmPose = this.computeChiesaMadrePose();

    // Realistic parked compact cars along the west carriageway of Piazza Garibaldi (skipping Chiesa Madre entrance steps)
    for (const along of [-18, -12, -6, 16]) {
      const p = this.piazzaLocal(along, -13.6);
      if (
        Math.hypot(p.x - cm.x, p.z - cm.z) < 8.5 ||
        Math.hypot(p.x - cmPose.frontMid.x, p.z - cmPose.frontMid.z) < 9.5
      ) {
        continue;
      }
      carSpots.push({
        x: p.x,
        z: p.z,
        angle: this.piazzaAxisAngle + Math.PI,
        color: carColors[Math.abs(along) % carColors.length],
      });
    }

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

        if (carSpots.length < 130 && (rIdx + i) % 2 === 0 && r.width >= 5.2) {
          const curbSide = (rIdx + i) % 4 === 0 ? -1 : 1;
          const latOffset = curbSide * (r.width * 0.33);
          const cx = a.x + dx * 0.45 + nx * latOffset;
          const cz = a.z + dz * 0.45 + nz * latOffset;
          if (Math.hypot(cx - cm.x, cz - cm.z) > 9.5) {
            carSpots.push({
              x: cx,
              z: cz,
              angle: curbSide > 0 ? angle : angle + Math.PI,
              color: carColors[(rIdx + i) % carColors.length],
            });
          }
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

    // Blue pedestrian-zone circular sign near Bar Naif / Via Pasqualino entrance (Photo 6) + Red No-Entry at Via Roma (Photo 8)
    const naifSignSpot = this.piazzaLocal(-19, 13.4);
    signSpots.push({ x: naifSignSpot.x, z: naifSignSpot.z, angle: this.piazzaAxisAngle + Math.PI, kind: 'pedestrian' });
    const swPedSpot = this.piazzaLocal(22, -12.2);
    signSpots.push({ x: swPedSpot.x, z: swPedSpot.z, angle: this.piazzaAxisAngle, kind: 'pedestrian' });
    const viaRomaStop = this.piazzaLocal(26.2, -13.8);
    signSpots.push({ x: viaRomaStop.x, z: viaRomaStop.z, angle: this.piazzaAxisAngle + Math.PI * 0.5, kind: 'stop' });

    if (carSpots.length > 0) {
      // Compact Italian hatchback silhouette (sloped bonnet, angled cabin, silver rims, headlights & taillights)
      const lowerChassis = new THREE.BoxGeometry(1.68, 0.56, 3.72);
      lowerChassis.translate(0, 0.48, 0);
      const hood = new THREE.BoxGeometry(1.56, 0.22, 1.15);
      hood.rotateX(0.14);
      hood.translate(0, 0.72, 1.12);
      const bodyGeo = safeMerge([lowerChassis, hood])!;

      const cabinGeo = new THREE.BoxGeometry(1.42, 0.52, 1.98);
      cabinGeo.translate(0, 1.02, -0.32);

      const wheelGeos = [
        [-0.81, 0.27, 1.12],
        [0.81, 0.27, 1.12],
        [-0.81, 0.27, -1.12],
        [0.81, 0.27, -1.12],
      ].map(([wx, wy, wz]) => {
        const w = new THREE.CylinderGeometry(0.27, 0.27, 0.22, 10);
        w.rotateZ(Math.PI / 2);
        w.translate(wx, wy, wz);
        return w;
      });
      const rimGeos = [
        [-0.83, 0.27, 1.12],
        [0.83, 0.27, 1.12],
        [-0.83, 0.27, -1.12],
        [0.83, 0.27, -1.12],
      ].map(([wx, wy, wz]) => {
        const w = new THREE.CylinderGeometry(0.15, 0.15, 0.23, 8);
        w.rotateZ(Math.PI / 2);
        w.translate(wx, wy, wz);
        return w;
      });

      const carsBody = new THREE.InstancedMesh(
        bodyGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.28, metalness: 0.48 }),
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
      const carsRims = new THREE.InstancedMesh(
        safeMerge(rimGeos)!,
        new THREE.MeshStandardMaterial({ color: '#d4d4d8', roughness: 0.35, metalness: 0.78 }),
        carSpots.length
      );

      for (let i = 0; i < carSpots.length; i++) {
        const cs = carSpots[i];
        this.parkedCars.push({ x: cs.x, z: cs.z, angle: cs.angle, radius: 2.15 });
        const slope = this.terrain.getSlopeAngle(cs.x, cs.z);
        _dummy.position.set(cs.x, this.terrain.getHeight(cs.x, cs.z) + 0.3, cs.z);
        _dummy.rotation.set(-slope.dz * 0.5, cs.angle, slope.dx * 0.5);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        carsBody.setMatrixAt(i, _dummy.matrix);
        carsCabin.setMatrixAt(i, _dummy.matrix);
        carsWheels.setMatrixAt(i, _dummy.matrix);
        carsRims.setMatrixAt(i, _dummy.matrix);
        carsBody.setColorAt(i, _colorA.set(cs.color));
      }
      carsBody.instanceMatrix.needsUpdate = true;
      carsCabin.instanceMatrix.needsUpdate = true;
      carsWheels.instanceMatrix.needsUpdate = true;
      carsRims.instanceMatrix.needsUpdate = true;
      if (carsBody.instanceColor) carsBody.instanceColor.needsUpdate = true;
      carsBody.computeBoundingSphere();
      carsCabin.computeBoundingSphere();
      carsWheels.computeBoundingSphere();
      carsRims.computeBoundingSphere();
      this.scene.add(carsBody, carsCabin, carsWheels, carsRims);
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
        pedestrian: createSignTexture('pedestrian'),
      };

      const byKind: Record<'oneway' | 'crosswalk' | 'stop' | 'pedestrian', typeof signSpots> = {
        oneway: [],
        crosswalk: [],
        stop: [],
        pedestrian: [],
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

      for (const k of ['oneway', 'crosswalk', 'stop', 'pedestrian'] as const) {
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
    this.sunHour = THREE.MathUtils.clamp(hour, 0, 23.95);
    this.pedestrians?.setSimHour(this.sunHour, 0);
    this.traffic?.setSimHour(this.sunHour);
    this.updateAtmosphere();
  }

  public getSunHour(): number {
    return this.sunHour;
  }

  public setAutoTimeEnabled(enabled: boolean) {
    this.autoTimeEnabled = enabled;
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

  public startNpcConversation(npcId: number): NpcAiProfile | null {
    return this.pedestrians.startPlayerConversation(npcId);
  }

  public endNpcConversation() {
    this.pedestrians.endPlayerConversation();
  }

  public notifyNpcReplyApplied(
    npcId: number,
    affinityDelta: number,
    familiarityDelta: number,
    topic: ConversationTopic,
    mood: NpcAiProfile['mood'],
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

  public getNpcProfile(npcId: number): NpcAiProfile | null {
    return this.pedestrians.getNpcProfile(npcId);
  }

  public getAllNpcProfiles(): NpcAiProfile[] {
    return this.pedestrians.getAllNpcProfiles();
  }

  public getNpcTransform(npcId: number): { x: number; y: number; z: number; yaw: number } | null {
    return this.pedestrians.getNpcTransform(npcId);
  }

  public getWorldPlaces(): WorldPlaces {
    return this.pedestrians.getWorldPlacesSnapshot();
  }

  public getTownAiOverview(): TownAiOverview {
    return this.pedestrians.getTownAiOverview();
  }

  public getNpcSnapshots(): NpcSnapshotSummary[] {
    return this.pedestrians.getNpcSnapshots();
  }

  public saveAiStateNow(): boolean {
    return this.pedestrians.saveAiStateNow();
  }

  public resetAiStateNow(): void {
    this.pedestrians.resetAiStateNow();
  }

  public focusNpc(npcId: number): void {
    const pos = this.pedestrians.getNpcWorldPosition(npcId);
    if (!pos) return;
    this.flyActive = true;
    if (this.mode === 'street') {
      this.flyCamTarget.set(pos.x + 2.6, pos.y + 1.85, pos.z + 2.6);
      this.flyLookTarget.set(pos.x, pos.y + 1.45, pos.z);
    } else {
      this.flyLookTarget.set(pos.x, pos.y + 1.5, pos.z);
      this.flyCamTarget.set(pos.x - 16, pos.y + 14, pos.z + 20);
    }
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
      .lerp(new THREE.Color('#d7d3c5'), Math.max(0, daylight - golden * 0.4));

    this.skyMat.uniforms.topColor.value.copy(skyTop);
    this.skyMat.uniforms.horizonColor.value.copy(horizon);
    this.skyMat.uniforms.sunDir.value.copy(sunDir);

    // Warm cream-ochre Mediterranean atmospheric haze
    const hazeCol = new THREE.Color('#1a2234')
      .lerp(new THREE.Color('#eab07a'), golden * 0.72)
      .lerp(new THREE.Color('#e3d7be'), Math.max(0, daylight - golden * 0.25));
    this.fog.color.copy(hazeCol);
    this.fog.density = 0.0001 + this.fogDensityFactor * 0.00135;

    this.sunLight.intensity = 0.16 + daylight * 2.4;
    this.sunLight.color
      .set('#ff9955')
      .lerp(new THREE.Color('#fff7e6'), THREE.MathUtils.clamp(daylight * 1.15, 0, 1));

    this.hemiLight.intensity = 0.38 + daylight * 0.68;
    this.hemiLight.color.copy(skyTop).lerp(new THREE.Color('#d6e7f7'), daylight);
    this.hemiLight.groundColor.set('#2c2824').lerp(new THREE.Color('#8a7861'), daylight);

    const nightGlow = 1 - THREE.MathUtils.smoothstep(daylight, 0.12, 0.48);
    for (const mat of this.buildingMaterials) {
      mat.emissiveIntensity = nightGlow * 0.85;
    }
    if (this.lampBulbMat) {
      this.lampBulbMat.emissiveIntensity = 0.15 + nightGlow * 2.2;
    }
    this.syncShopLightsIntensity(nightGlow);
  }

  private syncShopLightsIntensity(nightGlowOverride?: number) {
    if (this.shopRectLights.length === 0) return;
    let nightGlow = nightGlowOverride;
    if (typeof nightGlow !== 'number') {
      const dayProgress = THREE.MathUtils.clamp((this.sunHour - 6.0) / 14.2, -0.08, 1.08);
      const elevAngle = Math.sin(THREE.MathUtils.clamp(dayProgress, 0, 1) * Math.PI) * (Math.PI * 0.43);
      const daylight = THREE.MathUtils.smoothstep(Math.sin(elevAngle), -0.05, 0.35);
      nightGlow = 1 - THREE.MathUtils.smoothstep(daylight, 0.12, 0.48);
    }
    const intensity = 0.25 + nightGlow * 5.2;
    for (const rl of this.shopRectLights) {
      rl.intensity = intensity;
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
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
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

      if (this.editMode && (this.buildingMeshes.length > 0 || this.editedBuildingPickMeshes.size > 0)) {
        this.raycaster.layers.set(0);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const pickables = [...this.buildingMeshes, ...this.editedBuildingPickMeshes.values()];
        const hits = this.raycaster.intersectObjects(pickables, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const pt = hit.point;
          let picked: BuildingFootprint | null = null;
          const directId = hit.object.userData.buildingId as number | undefined;
          if (typeof directId === 'number') {
            picked = this.osm.buildings.find((b) => b.id === directId) || null;
          }
          if (!picked) {
            for (const b of this.osm.buildings) {
              if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
              if (pointInPolygonXZ(pt.x, pt.z, b.points)) {
                picked = b;
                break;
              }
            }
          }
          if (!picked) {
            let bestDist = 18;
            for (const b of this.osm.buildings) {
              if (b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio') continue;
              const d = Math.hypot(b.center.x - pt.x, b.center.z - pt.z);
              if (d < bestDist) {
                bestDist = d;
                picked = b;
              }
            }
          }
          if (picked && picked.points.length >= 3) {
            let bestEdgeIdx = 0;
            let bestEdgeDist = Infinity;
            for (let i = 0; i < picked.points.length; i++) {
              const a = picked.points[i];
              const c = picked.points[(i + 1) % picked.points.length];
              if (Math.hypot(c.x - a.x, c.z - a.z) < 2.8) continue;
              const mx = (a.x + c.x) * 0.5;
              const mz = (a.z + c.z) * 0.5;
              const d = Math.hypot(mx - pt.x, mz - pt.z);
              if (d < bestEdgeDist) {
                bestEdgeDist = d;
                bestEdgeIdx = i;
              }
            }
            this.highlightBuildingEdge(picked, bestEdgeIdx);
            const eff = this.getEffectiveBuildingParams(picked);
            this.callbacks.onSelectBuildingForEdit?.({
              building: picked,
              edgeIdx: bestEdgeIdx,
              activeShop: this.getActiveShopForBuilding(picked),
              effectiveHeight: eff.height,
              effectiveStyle: eff.style,
            });
          }
        }
        this.isPointerDown = false;
        return;
      }

      if (!this.editMode && this.photoMarkersVisible && this.photoBeacons.length > 0) {
        this.raycaster.layers.set(0);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const photoHits = this.raycaster.intersectObjects(this.photoBeacons, false);
        if (photoHits.length > 0) {
          const photo = photoHits[0].object.userData.photo as RealPhotoPoint | undefined;
          if (photo) {
            this.callbacks.onSelectRealPhoto?.(photo);
            this.isPointerDown = false;
            return;
          }
        }
      }

      if (!this.editMode) {
        this.raycaster.layers.set(0);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const clickedNpcId = this.pedestrians.pickNpcAtRay(this.raycaster.ray, 28);
        if (clickedNpcId !== null) {
          this.callbacks.onPlayerNpcClicked?.(clickedNpcId);
          this.isPointerDown = false;
          return;
        }
      }

      if (this.clickablePins.length > 0) {
        this.raycaster.layers.set(1);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const hits = this.raycaster.intersectObjects(this.clickablePins, false);
        if (hits.length > 0) {
          const poi = hits[0].object.userData.poi as PointOfInterest | undefined;
          if (poi) {
            this.callbacks.onSelectPoi?.(poi);
            this.flyTo(poi);
          }
        }
      }
    }
    this.isPointerDown = false;
  };

  private updateNavigation(delta: number) {
    const dt = Math.min(delta, 0.1);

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
    if (!this.callbacks.onTelemetry || elapsed - this.lastTelemetryTime < 0.25) return;
    this.lastTelemetryTime = elapsed;

    const tx = this.mode === 'street' ? this.camera.position.x : this.controls.target.x;
    const tz = this.mode === 'street' ? this.camera.position.z : this.controls.target.z;
    const ll = localToLatLon(tx, tz);
    const groundY = this.terrain.getHeight(this.camera.position.x, this.camera.position.z);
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
      cameraHeightAboveGround: Math.max(1, Math.round(this.camera.position.y - groundY)),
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
        const dtClamped = Math.min(delta, 0.1);
        const nextHour = this.sunHour + dtClamped * 0.015;
        let wrappedDays = 0;
        if (nextHour >= 24) {
          wrappedDays = Math.floor(nextHour / 24);
          this.sunHour = nextHour % 24;
          this.simDay += wrappedDays;
        } else {
          this.sunHour = nextHour;
        }
        this.pedestrians.setSimHour(this.sunHour, wrappedDays);
        this.traffic.setSimHour(this.sunHour);
        this.updateAtmosphere();
        if (elapsed - this.lastSimTimeEmit >= 1.2 || wrappedDays > 0) {
          this.lastSimTimeEmit = elapsed;
          this.callbacks.onSimTimeChange?.(this.sunHour, this.simDay);
        }
      }

      this.updateNavigation(delta);

      if (this.mode === 'street') {
        const px = this.camera.position.x;
        const pz = this.camera.position.z;
        if (this.hasPrevPlayerPos && delta > 0.001) {
          const playerSpeed = Math.hypot(px - this.prevPlayerX, pz - this.prevPlayerZ) / Math.min(delta, 0.1);
          this.pedestrians.reportPlayerMovement(px, pz, playerSpeed, elapsed);
        }
        this.prevPlayerX = px;
        this.prevPlayerZ = pz;
        this.hasPrevPlayerPos = true;
      } else {
        this.hasPrevPlayerPos = false;
      }

      this.pedestrians.update(delta, elapsed, this.camera);
      this.traffic.update(delta, this.camera, this.pedestrians.getActivePedestrianPositions());

      if (this.callbacks.onNearbyNpcChange && elapsed - this.lastNearbyEmitTime >= 0.25) {
        this.lastNearbyEmitTime = elapsed;
        const nearby =
          this.mode === 'street'
            ? this.pedestrians.findNearestInteractableNpc(this.camera.position.x, this.camera.position.z, 7.5)
            : null;
        const nextId = nearby?.id ?? null;
        if (nextId !== this.lastNearbyNpcId || nextId !== null) {
          this.lastNearbyNpcId = nextId;
          this.callbacks.onNearbyNpcChange(nearby);
        }
      }

      if (this.callbacks.onTrafficStats && elapsed - this.lastTrafficStatsTime >= 1.5) {
        this.lastTrafficStatsTime = elapsed;
        this.callbacks.onTrafficStats(this.traffic.getTrafficStats());
      }

      for (let i = 0; i < this.clickablePins.length; i++) {
        this.clickablePins[i].rotation.y = elapsed * 0.9 + i * 0.4;
      }

      if (this.photoMarkersVisible && this.photoBeacons.length > 0) {
        for (let i = 0; i < this.photoBeacons.length; i++) {
          const pb = this.photoBeacons[i];
          pb.rotation.y = elapsed * 1.3 + i * 0.6;
          pb.position.y = (pb.userData.baseY as number) + Math.sin(elapsed * 2.2 + i) * 0.22;
        }

        if (
          this.callbacks.onProximityPhoto &&
          !this.editMode &&
          elapsed - this.lastProximityCheckTime >= 0.45
        ) {
          this.lastProximityCheckTime = elapsed;
          const camX = this.camera.position.x;
          const camZ = this.camera.position.z;
          const camAlt = this.camera.position.y - this.terrain.getHeight(camX, camZ);
          if (this.mode === 'street' || camAlt < 18) {
            let closest: RealPhotoPoint | null = null;
            let closestD = 12.0;
            for (const p of this.realPhotos) {
              const d = Math.hypot(p.x - camX, p.z - camZ);
              if (d > 24 && this.dismissedPhotoIds.has(p.id)) {
                this.dismissedPhotoIds.delete(p.id);
              }
              if (d < closestD) {
                closestD = d;
                closest = p;
              }
            }
            if (closest && !this.dismissedPhotoIds.has(closest.id)) {
              this.dismissedPhotoIds.add(closest.id);
              this.callbacks.onProximityPhoto(closest);
            }
          }
        }
      }

      this.emitTelemetry(elapsed);
      if (!this.isSoftwareGl && this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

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

    for (const rl of this.shopRectLights) {
      this.scene.remove(rl);
      rl.dispose();
    }
    this.shopRectLights = [];
    this.composer?.dispose();
    this.controls.dispose();
    this.traffic.dispose();
    this.pedestrians.dispose();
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
