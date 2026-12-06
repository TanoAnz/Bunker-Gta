import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localToLatLon, TerrainModel } from './geo';
import {
  BuildingArchetype,
  BuildingFootprint,
  BuildingOverride,
  BuildingStyle,
  PointOfInterest,
  RiesiOsmData,
  RoofShape,
  ShopSignKind,
} from './osm';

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
  onSelectBuilding?: (building: BuildingFootprint | null) => void;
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

type WallPbrVariant = 'white' | 'cream' | 'ochre' | 'tufo' | 'concrete';

interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function heightFieldToNormalTexture(
  heights: Float32Array,
  w: number,
  h: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (heights[y * w + xp] - heights[y * w + xm]) * strength;
      const dy = (heights[yp * w + x] - heights[ym * w + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * w + x) * 4;
      d[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createWallPbrTextures(
  variant: WallPbrVariant,
  maxAnisotropy: number
): PbrTextureSet {
  const w = 512;
  const h = 512;

  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const cctx = colCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = w;
  rghCanvas.height = h;
  const rctx = rghCanvas.getContext('2d')!;

  const heights = new Float32Array(w * h);

  const palettes: Record<WallPbrVariant, { base: [number, number, number]; rough: number }> = {
    white: { base: [243, 238, 228], rough: 214 },
    cream: { base: [236, 224, 202], rough: 212 },
    ochre: { base: [224, 190, 138], rough: 218 },
    tufo: { base: [198, 168, 126], rough: 238 },
    concrete: { base: [154, 150, 143], rough: 244 },
  };
  const pal = palettes[variant];
  const [br, bg, bb] = pal.base;

  // Deterministic pseudo-random helper for crisp repeatable procedural stone/plaster
  let seed =
    variant === 'white'
      ? 11
      : variant === 'cream'
      ? 23
      : variant === 'ochre'
      ? 37
      : variant === 'tufo'
      ? 53
      : 71;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  cctx.fillStyle = `rgb(${br},${bg},${bb})`;
  cctx.fillRect(0, 0, w, h);
  rctx.fillStyle = `rgb(${pal.rough},${pal.rough},${pal.rough})`;
  rctx.fillRect(0, 0, w, h);

  if (variant === 'tufo') {
    // Sicilian cut tuff stone courses (conci di tufo) + recessed lime mortar
    const rowH = 32;
    const colW = 64;
    for (let y = 0; y < h; y += rowH) {
      const stagger = ((y / rowH) % 2) * (colW * 0.5);
      for (let x = -colW; x < w + colW; x += colW) {
        const tone = (rand() - 0.5) * 26;
        const r = Math.min(255, Math.max(0, Math.round(br + tone)));
        const g = Math.min(255, Math.max(0, Math.round(bg + tone * 0.88)));
        const b = Math.min(255, Math.max(0, Math.round(bb + tone * 0.72)));
        cctx.fillStyle = `rgb(${r},${g},${b})`;
        cctx.fillRect(x + stagger + 2, y + 2, colW - 4, rowH - 4);
      }
      // Mortar bed line
      cctx.fillStyle = 'rgba(115, 102, 86, 0.58)';
      cctx.fillRect(0, y, w, 3);
    }
    for (let y = 0; y < h; y += rowH) {
      const stagger = ((y / rowH) % 2) * (colW * 0.5);
      for (let x = -colW; x < w + colW; x += colW) {
        cctx.fillStyle = 'rgba(115, 102, 86, 0.52)';
        cctx.fillRect(x + stagger, y, 3, rowH);
      }
    }
    // Pitted limestone pores
    for (let i = 0; i < 6500; i++) {
      const px = Math.floor(rand() * w);
      const py = Math.floor(rand() * h);
      const dark = rand() > 0.38;
      cctx.fillStyle = dark ? 'rgba(92, 74, 52, 0.16)' : 'rgba(255, 244, 224, 0.12)';
      cctx.fillRect(px, py, 2, 2);
      heights[py * w + px] += dark ? -0.35 : 0.25;
    }
    for (let py = 0; py < h; py++) {
      const rowMod = py % rowH;
      const stagger = (Math.floor(py / rowH) % 2) * (colW * 0.5);
      for (let px = 0; px < w; px++) {
        const colMod = (px + stagger) % colW;
        if (rowMod < 3 || colMod < 3) {
          heights[py * w + px] -= 0.75;
        } else {
          heights[py * w + px] += 0.25;
        }
      }
    }
  } else if (variant === 'concrete') {
    // Raw rough concrete with aggregate grain & horizontal formwork bands
    for (let y = 0; y < h; y += 64) {
      cctx.fillStyle = 'rgba(55, 52, 48, 0.24)';
      cctx.fillRect(0, y, w, 3);
      for (let px = 0; px < w; px++) {
        heights[y * w + px] -= 0.45;
        heights[((y + 1) % h) * w + px] -= 0.45;
      }
    }
    for (let i = 0; i < 12000; i++) {
      const px = Math.floor(rand() * w);
      const py = Math.floor(rand() * h);
      const sz = rand() > 0.8 ? 3 : 2;
      const v = rand() > 0.5 ? 'rgba(225,222,216,0.12)' : 'rgba(50,48,45,0.16)';
      cctx.fillStyle = v;
      cctx.fillRect(px, py, sz, sz);
      heights[py * w + px] += (rand() - 0.5) * 0.65;
    }
  } else {
    // Sicilian sun-weathered plaster (micro-grain, mottled washes, age streaks)
    for (let i = 0; i < 120; i++) {
      const cx = rand() * w;
      const cy = rand() * h;
      const rad = 22 + rand() * 54;
      const grad = cctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
      const warm = rand() > 0.45;
      grad.addColorStop(0, warm ? 'rgba(175, 146, 108, 0.08)' : 'rgba(255, 250, 240, 0.09)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      cctx.fillStyle = grad;
      cctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

      const rg = Math.min(255, Math.max(165, Math.round(pal.rough + (warm ? 18 : -16))));
      rctx.fillStyle = `rgba(${rg},${rg},${rg},0.22)`;
      rctx.beginPath();
      rctx.arc(cx, cy, rad * 0.8, 0, Math.PI * 2);
      rctx.fill();
    }

    // Subtle horizontal stringcourse cornice lines (marcapiano) without painted windows
    for (const bandY of [0, 170, 340]) {
      cctx.fillStyle = 'rgba(138, 120, 96, 0.16)';
      cctx.fillRect(0, bandY, w, 5);
      for (let px = 0; px < w; px++) {
        heights[bandY * w + px] += 0.35;
        heights[((bandY + 2) % h) * w + px] += 0.25;
      }
    }

    // Vertical weathering drip trails
    for (let i = 0; i < 75; i++) {
      const sx = rand() * w;
      const sy = rand() * h;
      const slen = 28 + rand() * 90;
      cctx.fillStyle = 'rgba(110, 92, 70, 0.055)';
      cctx.fillRect(sx, sy, 2 + rand() * 3, slen);
    }

    // Fine stucco micro-grain
    for (let i = 0; i < 14000; i++) {
      const px = Math.floor(rand() * w);
      const py = Math.floor(rand() * h);
      const dark = rand() > 0.48;
      cctx.fillStyle = dark ? 'rgba(105, 86, 62, 0.06)' : 'rgba(255, 252, 245, 0.07)';
      cctx.fillRect(px, py, 2, 2);
      heights[py * w + px] += dark ? -0.18 : 0.18;
    }
  }

  const repeatX = 0.11;
  const repeatY = 0.11;

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rghCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = heightFieldToNormalTexture(
    heights,
    w,
    h,
    variant === 'tufo' || variant === 'concrete' ? 2.4 : 1.35,
    repeatX,
    repeatY,
    maxAnisotropy
  );

  return { map, normalMap, roughnessMap };
}

function createRoofPbrTextures(maxAnisotropy: number): PbrTextureSet {
  const w = 512;
  const h = 512;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const ctx = colCanvas.getContext('2d')!;

  const rghCanvas = document.createElement('canvas');
  rghCanvas.width = w;
  rghCanvas.height = h;
  const rctx = rghCanvas.getContext('2d')!;

  const heights = new Float32Array(w * h);

  ctx.fillStyle = '#9f4b2f';
  ctx.fillRect(0, 0, w, h);
  rctx.fillStyle = 'rgb(198,198,198)';
  rctx.fillRect(0, 0, w, h);

  let seed = 91;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Staggered Sicilian terracotta barrel tiles (coppi siciliani)
  const tileW = 16;
  const tileH = 32;
  const palette = [
    [186, 92, 58],
    [168, 82, 50],
    [199, 114, 72],
    [152, 74, 46],
    [176, 98, 62],
    [136, 78, 52],
  ];

  for (let ty = 0; ty < h; ty += tileH) {
    for (let tx = 0; tx < w; tx += tileW) {
      const c = palette[Math.floor(rand() * palette.length)];
      const shade = (rand() - 0.5) * 18;
      const r = Math.min(255, Math.max(0, Math.round(c[0] + shade)));
      const g = Math.min(255, Math.max(0, Math.round(c[1] + shade * 0.7)));
      const b = Math.min(255, Math.max(0, Math.round(c[2] + shade * 0.5)));

      const grad = ctx.createLinearGradient(tx, 0, tx + tileW, 0);
      grad.addColorStop(0, `rgb(${Math.max(0, r - 34)},${Math.max(0, g - 22)},${Math.max(0, b - 16)})`);
      grad.addColorStop(0.35, `rgb(${Math.min(255, r + 18)},${Math.min(255, g + 14)},${Math.min(255, b + 10)})`);
      grad.addColorStop(0.68, `rgb(${r},${g},${b})`);
      grad.addColorStop(1, `rgb(${Math.max(0, r - 40)},${Math.max(0, g - 26)},${Math.max(0, b - 18)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(tx, ty, tileW, tileH);

      // Overlap shadow at bottom edge of each barrel tile
      ctx.fillStyle = 'rgba(42, 14, 6, 0.36)';
      ctx.fillRect(tx, ty + tileH - 3, tileW, 3);

      const rg = Math.round(170 + rand() * 55);
      rctx.fillStyle = `rgb(${rg},${rg},${rg})`;
      rctx.fillRect(tx + 1, ty + 1, tileW - 2, tileH - 3);

      for (let py = 0; py < tileH; py++) {
        const yFade = 1 - (py / tileH) * 0.35;
        for (let px = 0; px < tileW; px++) {
          const arch = Math.sin((px / tileW) * Math.PI);
          heights[(ty + py) * w + (tx + px)] = arch * yFade;
        }
      }
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.24, 0.24);
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rghCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(0.24, 0.24);
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = heightFieldToNormalTexture(heights, w, h, 2.8, 0.24, 0.24, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

function createPavingPbrTextures(
  kind: 'asphalt' | 'basolato' | 'piazza',
  maxAnisotropy: number
): PbrTextureSet {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = w;
  rc.height = h;
  const rctx = rc.getContext('2d')!;

  const heights = new Float32Array(w * h);

  let seed = kind === 'piazza' ? 101 : kind === 'basolato' ? 202 : 303;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (kind === 'basolato' || kind === 'piazza') {
    ctx.fillStyle = kind === 'piazza' ? '#cfc4ae' : '#bdb39d';
    ctx.fillRect(0, 0, w, h);
    rctx.fillStyle = 'rgb(220,220,220)';
    rctx.fillRect(0, 0, w, h);

    const rowH = kind === 'piazza' ? 32 : 28;
    const colW = kind === 'piazza' ? 48 : 42;
    for (let y = 0; y < h; y += rowH) {
      const offset = (Math.floor(y / rowH) % 2) * (colW * 0.5);
      for (let x = -colW; x < w + colW; x += colW) {
        const shade = (kind === 'piazza' ? 204 : 185) + Math.floor(rand() * 22);
        ctx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 19})`;
        ctx.fillRect(x + offset + 2, y + 2, colW - 4, rowH - 4);
        const rg = Math.round(178 + rand() * 44);
        rctx.fillStyle = `rgb(${rg},${rg},${rg})`;
        rctx.fillRect(x + offset + 2, y + 2, colW - 4, rowH - 4);
      }
    }
    for (let py = 0; py < h; py++) {
      const rm = py % rowH;
      const offset = (Math.floor(py / rowH) % 2) * (colW * 0.5);
      for (let px = 0; px < w; px++) {
        const cm = (px + offset) % colW;
        heights[py * w + px] = rm < 3 || cm < 3 ? -0.65 : 0.25 + (rand() - 0.5) * 0.1;
      }
    }
  } else {
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, w, h);
    rctx.fillStyle = 'rgb(214,214,214)';
    rctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 11000; i++) {
      const px = Math.floor(rand() * w);
      const py = Math.floor(rand() * h);
      const light = rand() > 0.5;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(px, py, 2, 2);
      heights[py * w + px] = light ? 0.16 : -0.16;
    }
    // Crisp white center dashed road markings & edge lines
    ctx.fillStyle = 'rgba(248, 248, 245, 0.78)';
    ctx.fillRect(247, 20, 18, 164);
    ctx.fillRect(247, 276, 18, 164);
    rctx.fillStyle = 'rgb(165,165,165)';
    rctx.fillRect(247, 20, 18, 164);
    rctx.fillRect(247, 276, 18, 164);

    ctx.fillStyle = 'rgba(235, 235, 230, 0.38)';
    ctx.fillRect(10, 0, 7, h);
    ctx.fillRect(w - 17, 0, 7, h);
  }

  const rep = kind === 'piazza' ? 0.09 : kind === 'basolato' ? 0.18 : 1;
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(rep, rep);
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(rep, rep);
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = heightFieldToNormalTexture(
    heights,
    w,
    h,
    kind === 'asphalt' ? 1.2 : 2.1,
    rep,
    rep,
    maxAnisotropy
  );

  return { map, normalMap, roughnessMap };
}

function createBaseAoTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(18, 14, 11, 0.0)');
  grad.addColorStop(0.55, 'rgba(18, 14, 11, 0.34)');
  grad.addColorStop(0.86, 'rgba(12, 9, 7, 0.56)');
  grad.addColorStop(1, 'rgba(12, 9, 7, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createShopSignTexture(
  label: ShopSignKind,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;

  const palettes: Record<ShopSignKind, { bg: string; fg: string; border: string }> = {
    BAR: { bg: '#3f2214', fg: '#fbbf24', border: '#d97706' },
    CAFFÈ: { bg: '#451a03', fg: '#fde68a', border: '#f59e0b' },
    RISTORANTE: { bg: '#7f1d1d', fg: '#fef2f2', border: '#f87171' },
    TABACCHI: { bg: '#1e3a8a', fg: '#ffffff', border: '#93c5fd' },
    PANIFICIO: { bg: '#78350f', fg: '#fef3c7', border: '#f59e0b' },
    FARMACIA: { bg: '#14532d', fg: '#ffffff', border: '#4ade80' },
    BANCA: { bg: '#0f172a', fg: '#e2e8f0', border: '#38bdf8' },
    SCUOLA: { bg: '#1e293b', fg: '#fef3c7', border: '#f59e0b' },
    NEGOZIO: { bg: '#1f2937', fg: '#f3f4f6', border: '#d1d5db' },
  };
  const p = palettes[label];
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 56);

  ctx.fillStyle = p.fg;
  ctx.font = 'bold 28px system-ui, sans-serif';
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

function ensureGeometryColor(geo: THREE.BufferGeometry, hexColor: string) {
  const count = geo.attributes.position.count;
  const col = new THREE.Color(hexColor);
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = col.r;
    arr[i * 3 + 1] = col.g;
    arr[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

function safeMerge(geos: THREE.BufferGeometry[], preserveColor = false): THREE.BufferGeometry | null {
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
    if (preserveColor && !nonIdx.attributes.color) {
      ensureGeometryColor(nonIdx, '#ffffff');
    }
    for (const key of Object.keys(nonIdx.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && !(preserveColor && key === 'color')) {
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

  private glassLitMat!: THREE.MeshStandardMaterial;
  private vitrineMat!: THREE.MeshStandardMaterial;
  private lampBulbMat!: THREE.MeshStandardMaterial;
  private piazzaNightLights: THREE.PointLight[] = [];
  private clickablePins: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointerVec = new THREE.Vector2();

  private buildingsGroup = new THREE.Group();
  private buildingHitMeshes: THREE.Mesh[] = [];
  private buildingTriMap = new Map<string, Array<{ startTri: number; endTri: number; buildingId: number }>>();
  private buildingById = new Map<number, BuildingFootprint>();
  private baseBuildingMap = new Map<
    number,
    {
      style: BuildingStyle;
      archetype: BuildingArchetype;
      levels: number;
      height: number;
      roofShape: RoofShape;
      customColor?: string;
      hasBalconies: boolean;
      isCommercialGround: boolean;
    }
  >();
  private selectedHighlight: THREE.LineSegments | null = null;
  private selectedBuildingId: number | null = null;
  private editMode = false;

  private cachedWallPbr?: Record<WallPbrVariant, PbrTextureSet>;
  private cachedRoofPbr?: PbrTextureSet;
  private cachedAoTex?: THREE.CanvasTexture;
  private cachedShopTex?: Partial<Record<ShopSignKind, THREE.CanvasTexture>>;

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
    this.scene.environmentIntensity = 0.65;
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

    this.scene.add(this.buildingsGroup);
    for (const b of this.osm.buildings) {
      this.buildingById.set(b.id, b);
      this.baseBuildingMap.set(b.id, {
        style: b.style,
        archetype: b.archetype,
        levels: b.levels,
        height: b.height,
        roofShape: b.roofShape,
        customColor: b.customColor,
        hasBalconies: b.hasBalconies,
        isCommercialGround: b.isCommercialGround,
      });
    }

    this.buildSkyAndLights();
    this.buildTerrainAndMinieraTrabia();
    this.buildPlazasRoadsAndStairs();
    this.buildPiazzaGaribaldiFurniture();
    this.buildBuildingsBalconiesAndShopSigns();
    this.buildHistoricChurches();
    this.buildMunicipioPalazzo();
    this.buildVillaComunale();
    this.buildBelvedereAndDryStoneWalls();
    this.buildCountrysideOrchardsAndVineyards();
    this.buildCarsAndStreetSigns();
    this.buildLandmarkPins();

    this.updateAtmosphere();
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private buildSkyAndLights() {
    this.hemiLight = new THREE.HemisphereLight('#c4dff7', '#9b8264', 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff3db', 2.45);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 420;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 1700;
    this.sunLight.shadow.bias = -0.00042;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.6;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Shadowless warm pools in Piazza Garibaldi & Corso entrance for atmospheric dusk/night illumination
    const pg = this.osm.piazzaGaribaldiCenter;
    const poolCoords = [
      { x: pg.x - 18, z: pg.z - 12 },
      { x: pg.x + 18, z: pg.z - 12 },
      { x: pg.x - 16, z: pg.z + 14 },
      { x: pg.x + 16, z: pg.z + 14 },
      { x: pg.x + 28, z: pg.z - 42 },
    ];
    for (const pc of poolCoords) {
      const pl = new THREE.PointLight('#ffae52', 0, 56, 1.65);
      pl.position.set(pc.x, this.terrain.getHeight(pc.x, pc.z) + 5.6, pc.z);
      this.scene.add(pl);
      this.piazzaNightLights.push(pl);
    }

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
    const asphaltPbr = createPavingPbrTextures('asphalt', maxAniso);
    const basolatoPbr = createPavingPbrTextures('basolato', maxAniso);
    const piazzaPbr = createPavingPbrTextures('piazza', maxAniso);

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
        map: piazzaPbr.map,
        normalMap: piazzaPbr.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: piazzaPbr.roughnessMap,
        color: '#e5dbc9',
        roughness: 0.8,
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
      footway: [],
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
          : r.roadClass === 'footway'
          ? 0.23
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
            ((r.roadClass === 'service' || r.roadClass === 'pedestrian' || r.roadClass === 'footway') &&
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

        if (
          len > 18 &&
          r.roadClass !== 'service' &&
          r.roadClass !== 'pedestrian' &&
          r.roadClass !== 'footway' &&
          r.roadClass !== 'steps' &&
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

    const roadSpecs: Array<{ key: string; color: string; pbr: PbrTextureSet; roughness: number }> = [
      { key: 'corso', color: '#e2d8c6', pbr: basolatoPbr, roughness: 0.78 },
      { key: 'pedestrian', color: '#d8ceba', pbr: basolatoPbr, roughness: 0.8 },
      { key: 'footway', color: '#d0c6b2', pbr: basolatoPbr, roughness: 0.84 },
      { key: 'primary', color: '#424750', pbr: asphaltPbr, roughness: 0.86 },
      { key: 'secondary', color: '#4c515a', pbr: asphaltPbr, roughness: 0.88 },
      { key: 'tertiary', color: '#585c65', pbr: asphaltPbr, roughness: 0.89 },
      { key: 'residential', color: '#61666f', pbr: asphaltPbr, roughness: 0.91 },
      { key: 'service', color: '#918879', pbr: basolatoPbr, roughness: 0.92 },
    ];

    for (const spec of roadSpecs) {
      const merged = safeMerge(buckets[spec.key]);
      if (!merged) continue;
      const mat = new THREE.MeshStandardMaterial({
        map: spec.pbr.map,
        normalMap: spec.pbr.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: spec.pbr.roughnessMap,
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
    if (!this.cachedWallPbr) {
      this.cachedWallPbr = {
        white: createWallPbrTextures('white', maxAniso),
        cream: createWallPbrTextures('cream', maxAniso),
        ochre: createWallPbrTextures('ochre', maxAniso),
        tufo: createWallPbrTextures('tufo', maxAniso),
        concrete: createWallPbrTextures('concrete', maxAniso),
      };
    }
    if (!this.cachedRoofPbr) this.cachedRoofPbr = createRoofPbrTextures(maxAniso);
    if (!this.cachedAoTex) this.cachedAoTex = createBaseAoTexture(maxAniso);
    if (!this.cachedShopTex) this.cachedShopTex = {};

    const pbrWhite = this.cachedWallPbr.white;
    const pbrCream = this.cachedWallPbr.cream;
    const pbrOchre = this.cachedWallPbr.ochre;
    const pbrTufo = this.cachedWallPbr.tufo;
    const pbrConcrete = this.cachedWallPbr.concrete;
    const roofPbr = this.cachedRoofPbr;
    const aoTex = this.cachedAoTex;

    this.buildingHitMeshes = [];
    this.buildingTriMap.clear();

    const wallBuckets: Record<BuildingStyle, Array<{ geo: THREE.BufferGeometry; id: number }>> = {
      'chiesa-madre': [],
      church: [],
      municipio: [],
      'plaster-white': [],
      'plaster-cream': [],
      'plaster-ochre': [],
      'plaster-tufo': [],
      'raw-concrete': [],
    };
    const roofGeos: THREE.BufferGeometry[] = [];
    const flatRoofGeos: THREE.BufferGeometry[] = [];
    const corniceGeos: THREE.BufferGeometry[] = [];
    const domeGeos: THREE.BufferGeometry[] = [];
    const aoPositions: number[] = [];
    const aoUvs: number[] = [];

    const balconySpots: Array<{ x: number; y: number; z: number; angle: number; narrow: boolean }> = [];
    const windowSpots: Array<{
      x: number;
      y: number;
      z: number;
      angle: number;
      lit: boolean;
      shutterColor: string;
    }> = [];
    const doorSpots: Array<{ x: number; y: number; z: number; angle: number; hasStep: boolean }> = [];
    const wallLampSpots: Array<{ x: number; y: number; z: number; angle: number }> = [];
    const shopSpots: Array<{
      x: number;
      y: number;
      z: number;
      angle: number;
      color: string;
      kind: ShopSignKind;
      hasDehors: boolean;
    }> = [];
    const osmDehorsSpots: Array<{ x: number; y: number; z: number; color: string }> = [];

    const fallbackSignKinds: ShopSignKind[] = ['BAR', 'TABACCHI', 'PANIFICIO', 'FARMACIA', 'BANCA'];
    const awningPalette = ['#993d2b', '#2f4f4f', '#b45309', '#3f6212', '#1e3a5f'];
    const shutterPalette = ['#2d4d36', '#5b3a24', '#3b4a54', '#4a3525'];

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
      if (b.customColor) {
        ensureGeometryColor(wallGeo, b.customColor);
      }
      const targetBucket: BuildingStyle =
        b.customColor && b.style !== 'plaster-tufo' && b.style !== 'raw-concrete'
          ? 'plaster-white'
          : b.style;
      wallBuckets[targetBucket].push({ geo: wallGeo, id: b.id });

      // Overhanging roof cornice (cornicione sporgente)
      const corniceGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.26,
        bevelEnabled: true,
        bevelThickness: 0.14,
        bevelSize: 0.24,
        bevelSegments: 1,
        curveSegments: 1,
      });
      corniceGeo.rotateX(-Math.PI / 2);
      corniceGeo.translate(0, topY - 0.12, 0);
      corniceGeos.push(corniceGeo);

      if (b.roofShape === 'flat') {
        // Sicilian flat concrete terrace + perimeter parapet rim
        const flatGeo = new THREE.ExtrudeGeometry(shape, {
          depth: 0.34,
          bevelEnabled: true,
          bevelThickness: 0.08,
          bevelSize: 0.1,
          bevelSegments: 1,
          curveSegments: 1,
        });
        flatGeo.rotateX(-Math.PI / 2);
        flatGeo.translate(0, topY + 0.14, 0);
        if (b.roofColor) ensureGeometryColor(flatGeo, b.roofColor);
        flatRoofGeos.push(flatGeo);
      } else {
        // Sloped terracotta coppi roof with slight overhang
        const roofGeo = new THREE.ExtrudeGeometry(shape, {
          depth: 0.24,
          bevelEnabled: true,
          bevelThickness: b.style === 'church' || b.style === 'chiesa-madre' ? 1.85 : 1.25,
          bevelSize: -0.62,
          bevelSegments: 2,
          curveSegments: 1,
        });
        roofGeo.rotateX(-Math.PI / 2);
        roofGeo.translate(0, topY + 0.16, 0);
        if (b.roofColor) ensureGeometryColor(roofGeo, b.roofColor);
        roofGeos.push(roofGeo);
      }

      if (b.style === 'church' || (b.archetype === 'chiesa-monumento' && b.style !== 'chiesa-madre' && b.style !== 'municipio')) {
        const tower = new THREE.BoxGeometry(3.8, 7.2, 3.8);
        tower.translate(b.center.x + 3.0, topY + 3.4, b.center.z);
        wallBuckets.church.push({ geo: tower, id: b.id });

        const dome = new THREE.ConeGeometry(2.6, 3.6, 4);
        dome.rotateY(Math.PI / 4);
        dome.translate(b.center.x + 3.0, topY + 8.6, b.center.z);
        domeGeos.push(dome);
      }

      // Base Ambient Occlusion contact collar around building perimeter
      if (aoPositions.length < 360000) {
        for (let i = 0; i < b.points.length; i++) {
          const p0 = b.points[i];
          const p1 = b.points[(i + 1) % b.points.length];
          const dx = p1.x - p0.x;
          const dz = p1.z - p0.z;
          const len = Math.hypot(dx, dz);
          if (len < 0.8) continue;
          const midX = (p0.x + p1.x) * 0.5;
          const midZ = (p0.z + p1.z) * 0.5;
          let nx = -dz / len;
          let nz = dx / len;
          if (nx * (midX - b.center.x) + nz * (midZ - b.center.z) < 0) {
            nx = -nx;
            nz = -nz;
          }
          const y0 = this.terrain.getHeight(p0.x, p0.z) + 0.12;
          const y1 = this.terrain.getHeight(p1.x, p1.z) + 0.12;
          const gx0 = p0.x + nx * 0.58;
          const gz0 = p0.z + nz * 0.58;
          const gx1 = p1.x + nx * 0.58;
          const gz1 = p1.z + nz * 0.58;
          const wx0 = p0.x + nx * 0.04;
          const wz0 = p0.z + nz * 0.04;
          const wx1 = p1.x + nx * 0.04;
          const wz1 = p1.z + nz * 0.04;
          const uy0 = y0 + 0.92;
          const uy1 = y1 + 0.92;

          aoPositions.push(
            wx0, y0 + 0.14, wz0,
            gx0, y0 + 0.12, gz0,
            wx1, y1 + 0.14, wz1,
            wx1, y1 + 0.14, wz1,
            gx0, y0 + 0.12, gz0,
            gx1, y1 + 0.12, gz1
          );
          aoUvs.push(0, 0.25, 0, 1, 1, 0.25, 1, 0.25, 0, 1, 1, 1);

          aoPositions.push(
            wx0, uy0, wz0,
            wx0, y0 + 0.14, wz0,
            wx1, uy1, wz1,
            wx1, uy1, wz1,
            wx0, y0 + 0.14, wz0,
            wx1, y1 + 0.14, wz1
          );
          aoUvs.push(0, 0, 0, 0.25, 1, 0, 1, 0, 0, 0.25, 1, 0.25);
        }
      }

      const isSpecial = b.style === 'chiesa-madre' || b.style === 'church' || b.style === 'municipio';
      if (!isSpecial && b.points.length >= 3) {
        let bestEdgeIdx = 0;
        let bestEdgeLen = 0;
        const facadeEdges: Array<{ idx: number; len: number }> = [];
        for (let i = 0; i < b.points.length; i++) {
          const p0 = b.points[i];
          const p1 = b.points[(i + 1) % b.points.length];
          const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
          if (len > 4.2) {
            facadeEdges.push({ idx: i, len });
            if (len > bestEdgeLen) {
              bestEdgeLen = len;
              bestEdgeIdx = i;
            }
          }
        }

        const shutterCol = shutterPalette[b.id % shutterPalette.length];
        for (let fe = 0; fe < Math.min(2, facadeEdges.length); fe++) {
          if (windowSpots.length >= 4800) break;
          const edge = facadeEdges[fe];
          const p0 = b.points[edge.idx];
          const p1 = b.points[(edge.idx + 1) % b.points.length];
          const ex = p1.x - p0.x;
          const ez = p1.z - p0.z;
          const midX = (p0.x + p1.x) * 0.5;
          const midZ = (p0.z + p1.z) * 0.5;
          let nx = -ez / edge.len;
          let nz = ex / edge.len;
          if (nx * (midX - b.center.x) + nz * (midZ - b.center.z) < 0) {
            nx = -nx;
            nz = -nz;
          }
          const facadeAngle = Math.atan2(nx, nz);
          const winPerRow = Math.min(4, Math.max(1, Math.floor((edge.len - 1.4) / 3.1)));
          const maxFl = Math.min(4, Math.max(1, b.levels));
          for (let fl = 0; fl < maxFl; fl++) {
            if (fl === 0 && fe === 0) continue;
            const wy = maxTerrain + fl * 3.15 + 1.48;
            if (wy > topY - 1.25) continue;
            for (let wi = 0; wi < winPerRow; wi++) {
              if (windowSpots.length >= 4800) break;
              const t = (wi + 1) / (winPerRow + 1);
              windowSpots.push({
                x: p0.x + ex * t + nx * 0.09,
                y: wy,
                z: p0.z + ez * t + nz * 0.09,
                angle: facadeAngle,
                lit: ((b.id * 7 + fl * 5 + wi * 3) % 100) < 38,
                shutterColor: shutterCol,
              });
            }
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
              const balCount = !b.isNarrowAlley && bestEdgeLen > 10 ? 2 : 1;
              for (let k = 0; k < balCount; k++) {
                const t = balCount === 1 ? 0.5 : k === 0 ? 0.3 : 0.7;
                balconySpots.push({
                  x: p0.x + ex * t + nx * 0.42,
                  y: fy,
                  z: p0.z + ez * t + nz * 0.42,
                  angle: facadeAngle,
                  narrow: b.isNarrowAlley,
                });
              }
            }
          }

          if (b.isNarrowAlley && wallLampSpots.length < 360 && b.id % 3 === 0) {
            const lx = midX + nx * 0.25;
            const lz = midZ + nz * 0.25;
            wallLampSpots.push({
              x: lx,
              y: this.terrain.getHeight(lx, lz) + 3.0,
              z: lz,
              angle: facadeAngle,
            });
          }

          if (b.isCommercialGround && shopSpots.length < 260) {
            const sx = midX + nx * 0.45;
            const sz = midZ + nz * 0.45;
            const sy = this.terrain.getHeight(sx, sz);
            const kind = b.commercialKind || fallbackSignKinds[b.id % fallbackSignKinds.length];
            const hasDehors = Boolean(b.hasDehors || kind === 'BAR' || kind === 'CAFFÈ' || kind === 'RISTORANTE');
            shopSpots.push({
              x: sx,
              y: sy,
              z: sz,
              angle: facadeAngle,
              color: awningPalette[b.id % awningPalette.length],
              kind,
              hasDehors,
            });
            if (hasDehors && osmDehorsSpots.length < 130) {
              const dx = sx + nx * 2.4;
              const dz = sz + nz * 2.4;
              osmDehorsSpots.push({
                x: dx,
                y: this.terrain.getHeight(dx, dz) + 0.32,
                z: dz,
                color: kind === 'BAR' || kind === 'CAFFÈ' ? '#b45309' : '#f5efe2',
              });
            }
          } else if (doorSpots.length < 2200) {
            const dx = midX + nx * 0.12;
            const dz = midZ + nz * 0.12;
            doorSpots.push({
              x: dx,
              y: this.terrain.getHeight(dx, dz),
              z: dz,
              angle: facadeAngle,
              hasStep: b.isNarrowAlley,
            });
          }
        }
      }
    }

    for (const cp of this.osm.commercialPois) {
      if (cp.attachedToBuildingId || shopSpots.length >= 280) continue;
      const sy = this.terrain.getHeight(cp.x, cp.z);
      shopSpots.push({
        x: cp.x,
        y: sy,
        z: cp.z,
        angle: Math.atan2(-cp.x, -cp.z),
        color: '#b45309',
        kind: cp.kind,
        hasDehors: cp.hasDehors,
      });
      if (cp.hasDehors && osmDehorsSpots.length < 140) {
        osmDehorsSpots.push({
          x: cp.x + 2.1,
          y: this.terrain.getHeight(cp.x + 2.1, cp.z + 2.1) + 0.32,
          z: cp.z + 2.1,
          color: '#f5efe2',
        });
      }
    }

    const styleConfigs: Array<{
      style: BuildingStyle;
      pbr: PbrTextureSet;
      color: string;
      roughness: number;
      normalScale: number;
    }> = [
      { style: 'plaster-white', pbr: pbrWhite, color: '#ffffff', roughness: 0.85, normalScale: 0.55 },
      { style: 'plaster-cream', pbr: pbrCream, color: '#ffffff', roughness: 0.84, normalScale: 0.6 },
      { style: 'plaster-ochre', pbr: pbrOchre, color: '#ffffff', roughness: 0.86, normalScale: 0.65 },
      { style: 'plaster-tufo', pbr: pbrTufo, color: '#ffffff', roughness: 0.92, normalScale: 0.95 },
      { style: 'raw-concrete', pbr: pbrConcrete, color: '#ffffff', roughness: 0.95, normalScale: 0.9 },
      { style: 'church', pbr: pbrCream, color: '#f3e7d1', roughness: 0.78, normalScale: 0.6 },
      { style: 'chiesa-madre', pbr: pbrCream, color: '#f5ead6', roughness: 0.74, normalScale: 0.65 },
      { style: 'municipio', pbr: pbrCream, color: '#efe2cb', roughness: 0.76, normalScale: 0.6 },
    ];

    for (const cfg of styleConfigs) {
      const items = wallBuckets[cfg.style];
      if (items.length === 0) continue;
      const triRanges: Array<{ startTri: number; endTri: number; buildingId: number }> = [];
      let triCursor = 0;
      const geos: THREE.BufferGeometry[] = [];
      for (const item of items) {
        const g = item.geo.index ? item.geo.toNonIndexed() : item.geo;
        const triCount = g.attributes.position.count / 3;
        triRanges.push({ startTri: triCursor, endTri: triCursor + triCount, buildingId: item.id });
        triCursor += triCount;
        geos.push(g);
      }
      const merged = safeMerge(geos, true);
      if (!merged) continue;
      const mat = new THREE.MeshStandardMaterial({
        map: cfg.pbr.map,
        normalMap: cfg.pbr.normalMap,
        normalScale: new THREE.Vector2(cfg.normalScale, cfg.normalScale),
        roughnessMap: cfg.pbr.roughnessMap,
        color: cfg.color,
        vertexColors: true,
        roughness: cfg.roughness,
        metalness: 0.02,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = !this.isSoftwareGl;
      this.buildingsGroup.add(mesh);
      this.buildingHitMeshes.push(mesh);
      this.buildingTriMap.set(mesh.uuid, triRanges);
    }

    const mergedCornices = safeMerge(corniceGeos);
    if (mergedCornices) {
      const corniceMesh = new THREE.Mesh(
        mergedCornices,
        new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.78 })
      );
      corniceMesh.castShadow = !this.isSoftwareGl;
      corniceMesh.receiveShadow = !this.isSoftwareGl;
      this.buildingsGroup.add(corniceMesh);
    }

    const mergedRoofs = safeMerge(roofGeos, true);
    if (mergedRoofs) {
      const roofMesh = new THREE.Mesh(
        mergedRoofs,
        new THREE.MeshStandardMaterial({
          map: roofPbr.map,
          normalMap: roofPbr.normalMap,
          normalScale: new THREE.Vector2(1.05, 1.05),
          roughnessMap: roofPbr.roughnessMap,
          color: '#d4744c',
          vertexColors: true,
          roughness: 0.75,
          metalness: 0.02,
        })
      );
      roofMesh.castShadow = !this.isSoftwareGl;
      roofMesh.receiveShadow = !this.isSoftwareGl;
      this.buildingsGroup.add(roofMesh);
    }

    const mergedFlatRoofs = safeMerge(flatRoofGeos, true);
    if (mergedFlatRoofs) {
      const flatMesh = new THREE.Mesh(
        mergedFlatRoofs,
        new THREE.MeshStandardMaterial({
          map: pbrConcrete.map,
          normalMap: pbrConcrete.normalMap,
          normalScale: new THREE.Vector2(0.75, 0.75),
          roughnessMap: pbrConcrete.roughnessMap,
          color: '#c9c1b3',
          vertexColors: true,
          roughness: 0.9,
        })
      );
      flatMesh.castShadow = !this.isSoftwareGl;
      flatMesh.receiveShadow = !this.isSoftwareGl;
      this.buildingsGroup.add(flatMesh);
    }

    const mergedDomes = safeMerge(domeGeos);
    if (mergedDomes) {
      const domeMesh = new THREE.Mesh(
        mergedDomes,
        new THREE.MeshStandardMaterial({
          map: roofPbr.map,
          normalMap: roofPbr.normalMap,
          color: '#a15a3e',
          roughness: 0.62,
        })
      );
      domeMesh.castShadow = !this.isSoftwareGl;
      this.buildingsGroup.add(domeMesh);
    }

    if (aoPositions.length > 0) {
      const aoGeo = new THREE.BufferGeometry();
      aoGeo.setAttribute('position', new THREE.Float32BufferAttribute(aoPositions, 3));
      aoGeo.setAttribute('uv', new THREE.Float32BufferAttribute(aoUvs, 2));
      const aoMat = new THREE.MeshBasicMaterial({
        map: aoTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -6,
      });
      const aoMesh = new THREE.Mesh(aoGeo, aoMat);
      this.buildingsGroup.add(aoMesh);
    }

    if (windowSpots.length > 0) {
      const frameTop = new THREE.BoxGeometry(1.16, 0.1, 0.18);
      frameTop.translate(0, 0.74, 0.02);
      const frameBot = new THREE.BoxGeometry(1.24, 0.1, 0.26);
      frameBot.translate(0, -0.74, 0.06);
      const frameL = new THREE.BoxGeometry(0.1, 1.44, 0.16);
      frameL.translate(-0.53, 0, 0.02);
      const frameR = new THREE.BoxGeometry(0.1, 1.44, 0.16);
      frameR.translate(0.53, 0, 0.02);
      const frameMullion = new THREE.BoxGeometry(0.05, 1.38, 0.08);
      frameMullion.translate(0, 0, 0.02);
      const winFrameGeo = safeMerge([frameTop, frameBot, frameL, frameR, frameMullion])!;

      const glassGeo = new THREE.BoxGeometry(0.96, 1.38, 0.06);
      glassGeo.translate(0, 0, -0.01);

      const leafL = new THREE.BoxGeometry(0.45, 1.38, 0.05);
      leafL.translate(-0.225, 0, 0);
      leafL.rotateY(-0.42);
      leafL.translate(-0.56, 0, 0.08);
      const leafR = new THREE.BoxGeometry(0.45, 1.38, 0.05);
      leafR.translate(0.225, 0, 0);
      leafR.rotateY(0.42);
      leafR.translate(0.56, 0, 0.08);
      const shutterGeo = safeMerge([leafL, leafR])!;

      const litWindows = windowSpots.filter((w) => w.lit);
      const darkWindows = windowSpots.filter((w) => !w.lit);

      const frameInst = new THREE.InstancedMesh(
        winFrameGeo,
        new THREE.MeshStandardMaterial({ color: '#ddd2bf', roughness: 0.8 }),
        windowSpots.length
      );
      const shutterInst = new THREE.InstancedMesh(
        shutterGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68 }),
        windowSpots.length
      );

      if (!this.glassLitMat) {
        this.glassLitMat = new THREE.MeshStandardMaterial({
          color: '#1b2632',
          emissive: new THREE.Color('#ffbe66'),
          emissiveIntensity: 0,
          roughness: 0.08,
          metalness: 0.85,
          envMapIntensity: 1.45,
        });
      }
      const glassDarkMat = new THREE.MeshStandardMaterial({
        color: '#16202a',
        roughness: 0.08,
        metalness: 0.85,
        envMapIntensity: 1.45,
      });

      for (let i = 0; i < windowSpots.length; i++) {
        const ws = windowSpots[i];
        _dummy.position.set(ws.x, ws.y, ws.z);
        _dummy.rotation.set(0, ws.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        frameInst.setMatrixAt(i, _dummy.matrix);
        shutterInst.setMatrixAt(i, _dummy.matrix);
        shutterInst.setColorAt(i, _colorA.set(ws.shutterColor));
      }
      frameInst.instanceMatrix.needsUpdate = true;
      shutterInst.instanceMatrix.needsUpdate = true;
      if (shutterInst.instanceColor) shutterInst.instanceColor.needsUpdate = true;
      frameInst.computeBoundingSphere();
      shutterInst.computeBoundingSphere();
      this.buildingsGroup.add(frameInst, shutterInst);

      if (litWindows.length > 0) {
        const litInst = new THREE.InstancedMesh(glassGeo, this.glassLitMat, litWindows.length);
        for (let i = 0; i < litWindows.length; i++) {
          const ws = litWindows[i];
          _dummy.position.set(ws.x, ws.y, ws.z);
          _dummy.rotation.set(0, ws.angle, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          litInst.setMatrixAt(i, _dummy.matrix);
        }
        litInst.instanceMatrix.needsUpdate = true;
        litInst.computeBoundingSphere();
        this.buildingsGroup.add(litInst);
      }

      if (darkWindows.length > 0) {
        const darkInst = new THREE.InstancedMesh(glassGeo, glassDarkMat, darkWindows.length);
        for (let i = 0; i < darkWindows.length; i++) {
          const ws = darkWindows[i];
          _dummy.position.set(ws.x, ws.y, ws.z);
          _dummy.rotation.set(0, ws.angle, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          darkInst.setMatrixAt(i, _dummy.matrix);
        }
        darkInst.instanceMatrix.needsUpdate = true;
        darkInst.computeBoundingSphere();
        this.buildingsGroup.add(darkInst);
      }
    }

    if (doorSpots.length > 0) {
      const jambL = new THREE.BoxGeometry(0.2, 2.38, 0.28);
      jambL.translate(-0.62, 1.19, 0.05);
      const jambR = new THREE.BoxGeometry(0.2, 2.38, 0.28);
      jambR.translate(0.62, 1.19, 0.05);
      const lintel = new THREE.BoxGeometry(1.52, 0.24, 0.34);
      lintel.translate(0, 2.46, 0.08);
      const threshold = new THREE.BoxGeometry(1.48, 0.12, 0.36);
      threshold.translate(0, 0.06, 0.08);
      const frameGeo = safeMerge([jambL, jambR, lintel, threshold])!;

      const doorLeafL = new THREE.BoxGeometry(0.5, 2.24, 0.12);
      doorLeafL.translate(-0.26, 1.18, -0.02);
      const doorLeafR = new THREE.BoxGeometry(0.5, 2.24, 0.12);
      doorLeafR.translate(0.26, 1.18, -0.02);
      const panelGeo = safeMerge([doorLeafL, doorLeafR])!;

      const handleGeo = new THREE.BoxGeometry(0.18, 0.08, 0.06);
      handleGeo.translate(0, 1.15, 0.06);

      const frameInst = new THREE.InstancedMesh(
        frameGeo,
        new THREE.MeshStandardMaterial({ color: '#d8ceb9', roughness: 0.8 }),
        doorSpots.length
      );
      const panelInst = new THREE.InstancedMesh(
        panelGeo,
        new THREE.MeshStandardMaterial({ color: '#462b19', roughness: 0.72 }),
        doorSpots.length
      );
      const handleInst = new THREE.InstancedMesh(
        handleGeo,
        new THREE.MeshStandardMaterial({ color: '#c49a45', roughness: 0.35, metalness: 0.85 }),
        doorSpots.length
      );

      const stepDoors = doorSpots.filter((d) => d.hasStep);
      for (let i = 0; i < doorSpots.length; i++) {
        const ds = doorSpots[i];
        _dummy.position.set(ds.x, ds.y + (ds.hasStep ? 0.24 : 0.15), ds.z);
        _dummy.rotation.set(0, ds.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        frameInst.setMatrixAt(i, _dummy.matrix);
        panelInst.setMatrixAt(i, _dummy.matrix);
        handleInst.setMatrixAt(i, _dummy.matrix);
      }
      frameInst.instanceMatrix.needsUpdate = true;
      panelInst.instanceMatrix.needsUpdate = true;
      handleInst.instanceMatrix.needsUpdate = true;
      frameInst.computeBoundingSphere();
      panelInst.computeBoundingSphere();
      handleInst.computeBoundingSphere();
      this.buildingsGroup.add(frameInst, panelInst, handleInst);

      if (stepDoors.length > 0) {
        const stepGeo = new THREE.BoxGeometry(1.75, 0.28, 0.72);
        stepGeo.translate(0, 0.14, 0.34);
        const stepInst = new THREE.InstancedMesh(
          stepGeo,
          new THREE.MeshStandardMaterial({ color: '#cfc4af', roughness: 0.88 }),
          stepDoors.length
        );
        for (let i = 0; i < stepDoors.length; i++) {
          const ds = stepDoors[i];
          _dummy.position.set(ds.x, ds.y, ds.z);
          _dummy.rotation.set(0, ds.angle, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          stepInst.setMatrixAt(i, _dummy.matrix);
        }
        stepInst.instanceMatrix.needsUpdate = true;
        stepInst.computeBoundingSphere();
        this.buildingsGroup.add(stepInst);
      }
    }

    if (wallLampSpots.length > 0) {
      const armGeo = new THREE.BoxGeometry(0.08, 0.08, 0.44);
      armGeo.translate(0, 0, 0.22);
      const hoodGeo = new THREE.ConeGeometry(0.22, 0.16, 6);
      hoodGeo.translate(0, 0.08, 0.42);
      const wLampGeo = safeMerge([armGeo, hoodGeo])!;
      const wBulbGeo = new THREE.SphereGeometry(0.11, 6, 6);
      wBulbGeo.translate(0, -0.04, 0.42);

      const armInst = new THREE.InstancedMesh(
        wLampGeo,
        new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.42, metalness: 0.8 }),
        wallLampSpots.length
      );
      const bulbInst = new THREE.InstancedMesh(wBulbGeo, this.lampBulbMat, wallLampSpots.length);
      for (let i = 0; i < wallLampSpots.length; i++) {
        const wl = wallLampSpots[i];
        _dummy.position.set(wl.x, wl.y, wl.z);
        _dummy.rotation.set(0, wl.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        armInst.setMatrixAt(i, _dummy.matrix);
        bulbInst.setMatrixAt(i, _dummy.matrix);
      }
      armInst.instanceMatrix.needsUpdate = true;
      bulbInst.instanceMatrix.needsUpdate = true;
      armInst.computeBoundingSphere();
      bulbInst.computeBoundingSphere();
      this.buildingsGroup.add(armInst, bulbInst);
    }

    if (balconySpots.length > 0) {
      const slabMain = new THREE.BoxGeometry(2.34, 0.16, 0.92);
      const corbelL = new THREE.BoxGeometry(0.18, 0.32, 0.72);
      corbelL.translate(-0.85, -0.22, -0.08);
      const corbelR = new THREE.BoxGeometry(0.18, 0.32, 0.72);
      corbelR.translate(0.85, -0.22, -0.08);
      const slabGeo = safeMerge([slabMain, corbelL, corbelR])!;
      const slabMat = new THREE.MeshStandardMaterial({ color: '#ddd3c2', roughness: 0.8 });

      const railFront = new THREE.BoxGeometry(2.34, 0.06, 0.06);
      railFront.translate(0, 0.94, 0.43);
      const railMid = new THREE.BoxGeometry(2.3, 0.035, 0.035);
      railMid.translate(0, 0.52, 0.43);
      const railSideL = new THREE.BoxGeometry(0.055, 0.06, 0.88);
      railSideL.translate(-1.14, 0.94, 0);
      const railSideR = new THREE.BoxGeometry(0.055, 0.06, 0.88);
      railSideR.translate(1.14, 0.94, 0);
      const bars: THREE.BufferGeometry[] = [railFront, railMid, railSideL, railSideR];
      for (let bx = -1.04; bx <= 1.05; bx += 0.26) {
        const bar = new THREE.BoxGeometry(0.035, 0.88, 0.035);
        bar.translate(bx, 0.5, 0.43);
        bars.push(bar);
      }
      const railGeo = safeMerge(bars)!;
      const railMat = new THREE.MeshStandardMaterial({
        color: '#1e2024',
        roughness: 0.38,
        metalness: 0.82,
      });

      const slabs = new THREE.InstancedMesh(slabGeo, slabMat, balconySpots.length);
      const rails = new THREE.InstancedMesh(railGeo, railMat, balconySpots.length);
      slabs.castShadow = !this.isSoftwareGl;

      for (let i = 0; i < balconySpots.length; i++) {
        const bs = balconySpots[i];
        _dummy.position.set(bs.x, bs.y, bs.z);
        _dummy.rotation.set(0, bs.angle, 0);
        _dummy.scale.set(bs.narrow ? 0.68 : 1, 1, bs.narrow ? 0.78 : 1);
        _dummy.updateMatrix();
        slabs.setMatrixAt(i, _dummy.matrix);
        rails.setMatrixAt(i, _dummy.matrix);
      }
      slabs.instanceMatrix.needsUpdate = true;
      rails.instanceMatrix.needsUpdate = true;
      slabs.computeBoundingSphere();
      rails.computeBoundingSphere();
      this.buildingsGroup.add(slabs, rails);
    }

    if (shopSpots.length > 0) {
      const vitrineGeo = new THREE.BoxGeometry(3.4, 2.5, 0.25);
      vitrineGeo.translate(0, 1.35, -0.2);
      if (!this.vitrineMat) {
        this.vitrineMat = new THREE.MeshStandardMaterial({
          color: '#18222c',
          emissive: '#ffb85c',
          emissiveIntensity: 0.25,
          roughness: 0.14,
          metalness: 0.72,
          envMapIntensity: 1.35,
        });
      }

      const awningGeo = new THREE.BoxGeometry(3.6, 0.18, 1.35);
      awningGeo.rotateX(0.28);
      awningGeo.translate(0, 2.75, 0.45);
      const awningMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });

      const vitrines = new THREE.InstancedMesh(vitrineGeo, this.vitrineMat, shopSpots.length);
      const awnings = new THREE.InstancedMesh(awningGeo, awningMat, shopSpots.length);

      const signLabels: ShopSignKind[] = [
        'BAR',
        'CAFFÈ',
        'RISTORANTE',
        'PANIFICIO',
        'FARMACIA',
        'BANCA',
        'SCUOLA',
        'TABACCHI',
        'NEGOZIO',
      ];
      const signGroups: Record<ShopSignKind, typeof shopSpots> = {
        BAR: [],
        CAFFÈ: [],
        RISTORANTE: [],
        PANIFICIO: [],
        FARMACIA: [],
        BANCA: [],
        SCUOLA: [],
        TABACCHI: [],
        NEGOZIO: [],
      };

      for (let i = 0; i < shopSpots.length; i++) {
        const ss = shopSpots[i];
        _dummy.position.set(ss.x, ss.y + 0.2, ss.z);
        _dummy.rotation.set(0, ss.angle, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        vitrines.setMatrixAt(i, _dummy.matrix);
        awnings.setMatrixAt(i, _dummy.matrix);
        awnings.setColorAt(i, _colorA.set(ss.color));
        signGroups[ss.kind].push(ss);
      }
      vitrines.instanceMatrix.needsUpdate = true;
      awnings.instanceMatrix.needsUpdate = true;
      if (awnings.instanceColor) awnings.instanceColor.needsUpdate = true;
      vitrines.computeBoundingSphere();
      awnings.computeBoundingSphere();
      this.buildingsGroup.add(vitrines, awnings);

      const signGeo = new THREE.BoxGeometry(2.6, 0.65, 0.12);
      signGeo.translate(0, 3.35, 0.12);
      for (const label of signLabels) {
        const list = signGroups[label];
        if (list.length === 0) continue;
        const signTex =
          this.cachedShopTex[label] || (this.cachedShopTex[label] = createShopSignTexture(label, maxAniso));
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
        this.buildingsGroup.add(sMesh);
      }
    }

    if (osmDehorsSpots.length > 0) {
      const pole = new THREE.CylinderGeometry(0.05, 0.05, 2.35, 6);
      pole.translate(0, 1.18, 0);
      const table = new THREE.CylinderGeometry(0.58, 0.58, 0.06, 10);
      table.translate(0, 0.76, 0);
      const chairA = new THREE.BoxGeometry(0.4, 0.45, 0.4);
      chairA.translate(-0.72, 0.24, 0);
      const chairB = new THREE.BoxGeometry(0.4, 0.45, 0.4);
      chairB.translate(0.72, 0.24, 0);
      const baseGeo = safeMerge([pole, table, chairA, chairB])!;
      const canopyGeo = new THREE.ConeGeometry(1.4, 0.55, 8);
      canopyGeo.translate(0, 2.45, 0);

      const bases = new THREE.InstancedMesh(
        baseGeo,
        new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.65 }),
        osmDehorsSpots.length
      );
      const canopies = new THREE.InstancedMesh(
        canopyGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75 }),
        osmDehorsSpots.length
      );
      for (let i = 0; i < osmDehorsSpots.length; i++) {
        const ds = osmDehorsSpots[i];
        _dummy.position.set(ds.x, ds.y, ds.z);
        _dummy.rotation.set(0, i * 0.7, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        bases.setMatrixAt(i, _dummy.matrix);
        canopies.setMatrixAt(i, _dummy.matrix);
        canopies.setColorAt(i, _colorA.set(ds.color));
      }
      bases.instanceMatrix.needsUpdate = true;
      canopies.instanceMatrix.needsUpdate = true;
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
      bases.computeBoundingSphere();
      canopies.computeBoundingSphere();
      this.buildingsGroup.add(bases, canopies);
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
    const trimMat = new THREE.MeshStandardMaterial({ color: '#d8c5a8', roughness: 0.68 });
    const portalMat = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.74 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#1e2c3a',
      emissive: '#ffb85c',
      emissiveIntensity: 0.2,
      roughness: 0.14,
      metalness: 0.75,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#b45a3c', roughness: 0.72 });

    // Stepped sagrato staircase + stone plinth
    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(11.6 - s * 0.8, 0.35, 1.45), trimMat);
      step.position.set(0, 0.18 + s * 0.32, 7.65 - s * 0.65);
      step.receiveShadow = !this.isSoftwareGl;
      group.add(step);
    }

    // Main facade screen + moulded base plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.35, 2.3), trimMat);
    plinth.position.set(0, 0.68, 5.8);
    const facade = new THREE.Mesh(new THREE.BoxGeometry(15.2, 18.8, 2.0), stoneMat);
    facade.position.set(0, 9.4, 5.8);
    facade.castShadow = !this.isSoftwareGl;
    facade.receiveShadow = !this.isSoftwareGl;
    group.add(plinth, facade);

    // 4 Paired pilasters (lesene) with base & capital
    for (const px of [-6.4, -2.6, 2.6, 6.4]) {
      const pilBase = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.85, 0.72), trimMat);
      pilBase.position.set(px, 1.7, 6.86);
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.95, 16.2, 0.55), trimMat);
      pil.position.set(px, 10.1, 6.86);
      const pilCap = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.7, 0.76), trimMat);
      pilCap.position.set(px, 18.1, 6.88);
      group.add(pilBase, pil, pilCap);
    }

    // Deep projecting entablature cornice
    const entablature = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.92, 2.45), trimMat);
    entablature.position.set(0, 18.8, 5.95);
    group.add(entablature);

    // Sculpted triangular pediment (timpano) + recessed tympanum frame
    const pedShape = new THREE.Shape([
      new THREE.Vector2(-7.8, 0),
      new THREE.Vector2(7.8, 0),
      new THREE.Vector2(0, 4.2),
    ]);
    const pediment = new THREE.Mesh(
      new THREE.ExtrudeGeometry(pedShape, { depth: 1.6, bevelEnabled: false }),
      stoneMat
    );
    pediment.position.set(0, 19.25, 5.05);
    pediment.castShadow = !this.isSoftwareGl;
    group.add(pediment);

    // Cross finial
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), trimMat);
    crossV.position.set(0, 24.3, 5.9);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.26, 0.28), trimMat);
    crossH.position.set(0, 24.6, 5.9);
    group.add(crossV, crossH);

    // Central carved stone portal + recessed double wood doors + upper sculpted rose window
    const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(4.1, 5.8, 0.65), trimMat);
    portalFrame.position.set(0, 3.7, 6.75);
    const portalHeader = new THREE.Mesh(new THREE.BoxGeometry(4.7, 0.55, 0.9), trimMat);
    portalHeader.position.set(0, 6.75, 6.88);
    const portalDoor = new THREE.Mesh(new THREE.BoxGeometry(2.6, 4.6, 0.48), portalMat);
    portalDoor.position.set(0, 3.2, 6.72);
    const roseRing = new THREE.Mesh(new THREE.TorusGeometry(1.26, 0.2, 8, 20), trimMat);
    roseRing.position.set(0, 13.6, 6.9);
    const upperWindow = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 0.35, 16), glassMat);
    upperWindow.rotation.x = Math.PI / 2;
    upperWindow.position.set(0, 13.6, 6.76);
    group.add(portalFrame, portalHeader, portalDoor, roseRing, upperWindow);

    // Towering lateral bell tower with belfry arches & clock
    const tx = 9.4 * towerSide;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 26.5, 4.4), stoneMat);
    tower.position.set(tx, 13.25, 3.4);
    tower.castShadow = !this.isSoftwareGl;
    group.add(tower);

    const belfryArch = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.8, 4.55), portalMat);
    belfryArch.position.set(tx, 24.2, 3.4);
    const belfryArchSide = new THREE.Mesh(new THREE.BoxGeometry(4.55, 2.8, 1.7), portalMat);
    belfryArchSide.position.set(tx, 24.2, 3.4);
    const belfryCap = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.7, 4.95), trimMat);
    belfryCap.position.set(tx, 26.55, 3.4);
    const spire = hasDomedSpire
      ? new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), roofMat)
      : new THREE.Mesh(new THREE.ConeGeometry(3.1, 4.4, 4), roofMat);
    if (!hasDomedSpire) spire.rotation.y = Math.PI / 4;
    spire.position.set(tx, hasDomedSpire ? 28.0 : 29.0, 3.4);
    group.add(belfryArch, belfryArchSide, belfryCap, spire);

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
    // 4. All additional churches discovered dynamically in OpenStreetMap
    for (let i = 0; i < Math.min(8, this.osm.extraChurches.length); i++) {
      const ec = this.osm.extraChurches[i];
      this.buildChurchMonument(ec, pg, 0.78, i % 2 === 0 ? 1 : -1, i % 2 === 1);
    }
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
    const archDark = new THREE.MeshStandardMaterial({ color: '#3b281c', roughness: 0.76 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#1b2632',
      roughness: 0.08,
      metalness: 0.85,
      envMapIntensity: 1.45,
    });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1f2124', roughness: 0.38, metalness: 0.82 });

    // Main historic institutional facade + rusticated base plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(20.4, 1.15, 11.4), trimMat);
    plinth.position.set(0, 0.58, 0);
    const body = new THREE.Mesh(new THREE.BoxGeometry(20, 13.5, 11), wallMat);
    body.position.set(0, 6.75, 0);
    body.castShadow = !this.isSoftwareGl;
    body.receiveShadow = !this.isSoftwareGl;
    group.add(plinth, body);

    // Paired pilasters & horizontal stringcourse belt
    for (const px of [-8.8, -2.7, 2.7, 8.8]) {
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.65, 12.2, 0.32), trimMat);
      pil.position.set(px, 6.8, 5.56);
      group.add(pil);
    }
    const belt = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.35, 11.35), trimMat);
    belt.position.set(0, 5.2, 0);
    group.add(belt);

    // Cornice & institutional parapet clock crest
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.75, 11.6), trimMat);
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

    // Ground-floor arched portals (3 bays) + upper-floor institutional windows with stone pediments
    for (const ax of [-5.2, 0, 5.2]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 0.5), trimMat);
      frame.position.set(ax, 2.3, 5.55);
      const archRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.22, 6, 14, Math.PI), trimMat);
      archRing.position.set(ax, 3.65, 5.72);
      const portal = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.6, 0.45), archDark);
      portal.position.set(ax, 1.9, 5.48);
      group.add(frame, archRing, portal);

      for (const wy of [7.2, 10.6]) {
        const wFrame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.25, 0.26), trimMat);
        wFrame.position.set(ax, wy, 5.54);
        const wPed = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.24, 0.38), trimMat);
        wPed.position.set(ax, wy + 1.2, 5.6);
        const wGlass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.85, 0.14), glassMat);
        wGlass.position.set(ax, wy, 5.58);
        group.add(wFrame, wPed, wGlass);
      }
    }

    // Central Honor Balcony (balcone centrale d'onore) with stone corbels
    const honorSlab = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.28, 1.45), trimMat);
    honorSlab.position.set(0, 5.4, 6.15);
    const honorRail = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.95, 0.12), ironMat);
    honorRail.position.set(0, 6.0, 6.8);
    for (const cx of [-2.3, 0, 2.3]) {
      const corb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 1.05), trimMat);
      corb.position.set(cx, 5.0, 5.95);
      group.add(corb);
    }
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

    const benchPositions: Array<{ x: number; z: number; rot: number }> = [
      { x: pg.x - 19, z: pg.z - 4, rot: Math.PI / 2 },
      { x: pg.x - 19, z: pg.z + 4, rot: Math.PI / 2 },
      { x: pg.x - 5, z: pg.z - 15, rot: 0 },
      { x: pg.x + 5, z: pg.z - 15, rot: 0 },
      { x: pg.x + 18, z: pg.z + 2, rot: -Math.PI / 2 },
      { x: pg.x + 6, z: pg.z + 15, rot: Math.PI },
      { x: pg.x - 6, z: pg.z + 15, rot: Math.PI },
    ];
    for (const ob of this.osm.osmBenches) {
      if (benchPositions.length >= 160) break;
      benchPositions.push({ x: ob.x, z: ob.z, rot: (benchPositions.length % 4) * (Math.PI / 2) });
    }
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

    // 3. Palm trees (Piazza Garibaldi) + real OSM natural=tree & leisure=park/garden urban trees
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

    const urbanTreeSpots: Array<{ x: number; z: number; sc: number; col: string }> = [];
    for (let i = 0; i < this.osm.osmTrees.length; i++) {
      const t = this.osm.osmTrees[i];
      urbanTreeSpots.push({
        x: t.x,
        z: t.z,
        sc: 0.9 + (i % 3) * 0.16,
        col: i % 3 === 0 ? '#4b733e' : i % 3 === 1 ? '#5f844e' : '#3d5e34',
      });
    }
    for (const pl of this.osm.plazas) {
      if (pl.kind !== 'park' || urbanTreeSpots.length >= 600) continue;
      for (let i = 0; i < pl.points.length; i += 2) {
        const pt = pl.points[i];
        const tx = pl.center.x + (pt.x - pl.center.x) * 0.58;
        const tz = pl.center.z + (pt.z - pl.center.z) * 0.58;
        urbanTreeSpots.push({
          x: tx,
          z: tz,
          sc: 1.0 + (i % 3) * 0.14,
          col: i % 2 === 0 ? '#436938' : '#587c47',
        });
      }
    }
    if (urbanTreeSpots.length > 0) {
      const utTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6);
      utTrunkGeo.translate(0, 1.6, 0);
      const utCrownGeo = new THREE.DodecahedronGeometry(2.1, 0);
      utCrownGeo.translate(0, 4.1, 0);
      const utTrunks = new THREE.InstancedMesh(
        utTrunkGeo,
        new THREE.MeshStandardMaterial({ color: '#5c4331', roughness: 0.92 }),
        urbanTreeSpots.length
      );
      const utCrowns = new THREE.InstancedMesh(
        utCrownGeo,
        new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }),
        urbanTreeSpots.length
      );
      utTrunks.castShadow = !this.isSoftwareGl;
      utCrowns.castShadow = !this.isSoftwareGl;
      for (let i = 0; i < urbanTreeSpots.length; i++) {
        const ts = urbanTreeSpots[i];
        _dummy.position.set(ts.x, this.terrain.getHeight(ts.x, ts.z) + 0.22, ts.z);
        _dummy.rotation.set(0, i * 0.8, 0);
        _dummy.scale.setScalar(ts.sc);
        _dummy.updateMatrix();
        utTrunks.setMatrixAt(i, _dummy.matrix);
        utCrowns.setMatrixAt(i, _dummy.matrix);
        utCrowns.setColorAt(i, _colorA.set(ts.col));
      }
      utTrunks.instanceMatrix.needsUpdate = true;
      utCrowns.instanceMatrix.needsUpdate = true;
      if (utCrowns.instanceColor) utCrowns.instanceColor.needsUpdate = true;
      utTrunks.computeBoundingSphere();
      utCrowns.computeBoundingSphere();
      this.scene.add(utTrunks, utCrowns);
    }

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

    // 5. Real OSM highway=street_lamp + historic cast-iron streetlamps along Piazza Garibaldi & roads
    const lampSpots: Array<{ x: number; z: number }> = [
      { x: pg.x - 21, z: pg.z - 13 },
      { x: pg.x + 21, z: pg.z - 13 },
      { x: pg.x - 21, z: pg.z + 13 },
      { x: pg.x + 21, z: pg.z + 13 },
      ...this.osm.osmLamps.slice(0, 350),
    ];
    for (const r of this.osm.roads) {
      if (!r.isMainAxis && r.roadClass !== 'pedestrian' && r.roadClass !== 'secondary') continue;
      for (let i = 0; i < r.points.length; i += 2) {
        if (lampSpots.length >= 420) break;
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
    const carSpots: Array<{ x: number; z: number; angle: number; color: string }> = [];
    const signSpots: Array<{ x: number; z: number; angle: number; kind: 'oneway' | 'crosswalk' | 'stop' }> = [];
    const carColors = ['#e5e7eb', '#9ca3af', '#374151', '#1e3a5f', '#7f1d1d', '#d6d3d1'];

    for (let rIdx = 0; rIdx < this.osm.roads.length; rIdx++) {
      const r = this.osm.roads[rIdx];
      if (
        r.roadClass === 'service' ||
        r.roadClass === 'pedestrian' ||
        r.roadClass === 'footway' ||
        r.roadClass === 'steps'
      ) {
        continue;
      }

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
          carSpots.push({
            x: a.x + dx * 0.45 + nx * latOffset,
            z: a.z + dz * 0.45 + nz * latOffset,
            angle: curbSide > 0 ? angle : angle + Math.PI,
            color: carColors[(rIdx + i) % carColors.length],
          });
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
    this.sunHour = THREE.MathUtils.clamp(hour, 5.5, 21.5);
    this.updateAtmosphere();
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
    const golden = THREE.MathUtils.clamp(1 - Math.abs(daylight - 0.36) * 2.1, 0, 1);

    const skyTop = _colorA.set('#0b1324').lerp(_colorB.set('#2665ad'), daylight);
    const horizon = new THREE.Color('#192133')
      .lerp(new THREE.Color('#f4a261'), golden * 0.9)
      .lerp(new THREE.Color('#d2e2ef'), Math.max(0, daylight - golden * 0.42));

    this.skyMat.uniforms.topColor.value.copy(skyTop);
    this.skyMat.uniforms.horizonColor.value.copy(horizon);
    this.skyMat.uniforms.sunDir.value.copy(sunDir);

    this.fog.color.copy(horizon);
    this.fog.density = 0.00009 + this.fogDensityFactor * 0.00125;

    this.sunLight.intensity = 0.16 + daylight * 2.45 + golden * 0.35;
    this.sunLight.color
      .set('#ff8f48')
      .lerp(new THREE.Color('#fff7e6'), THREE.MathUtils.clamp(daylight * 1.12 - golden * 0.25, 0, 1));

    this.hemiLight.intensity = 0.38 + daylight * 0.72;
    this.hemiLight.color.copy(skyTop).lerp(new THREE.Color('#d4e7f9'), daylight);
    this.hemiLight.groundColor
      .set('#4c3c2d')
      .lerp(new THREE.Color('#a88c6c'), daylight);

    const nightGlow = 1 - THREE.MathUtils.smoothstep(daylight, 0.1, 0.48);
    if (this.glassLitMat) {
      this.glassLitMat.emissiveIntensity = nightGlow * 1.45;
    }
    if (this.vitrineMat) {
      this.vitrineMat.emissiveIntensity = 0.22 + nightGlow * 1.25;
    }
    if (this.lampBulbMat) {
      this.lampBulbMat.emissiveIntensity = 0.15 + nightGlow * 2.4;
    }
    for (const pl of this.piazzaNightLights) {
      pl.intensity = nightGlow * 42;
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

      if (this.editMode && this.buildingHitMeshes.length > 0) {
        this.raycaster.layers.set(0);
        this.raycaster.setFromCamera(this.pointerVec, this.camera);
        const bHits = this.raycaster.intersectObjects(this.buildingHitMeshes, false);
        if (bHits.length > 0 && bHits[0].faceIndex !== undefined && bHits[0].faceIndex !== null) {
          const hitMesh = bHits[0].object;
          const triRanges = this.buildingTriMap.get(hitMesh.uuid);
          if (triRanges) {
            const tri = bHits[0].faceIndex;
            let lo = 0;
            let hi = triRanges.length - 1;
            let foundId: number | null = null;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              const r = triRanges[mid];
              if (tri < r.startTri) hi = mid - 1;
              else if (tri >= r.endTri) lo = mid + 1;
              else {
                foundId = r.buildingId;
                break;
              }
            }
            if (foundId !== null) {
              const building = this.buildingById.get(foundId) || null;
              this.highlightBuilding(foundId);
              this.callbacks.onSelectBuilding?.(building);
              this.isPointerDown = false;
              return;
            }
          }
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

  public setEditMode(enabled: boolean) {
    this.editMode = enabled;
    this.renderer.domElement.style.cursor = enabled ? 'crosshair' : '';
    if (!enabled) {
      this.highlightBuilding(null);
      this.callbacks.onSelectBuilding?.(null);
    }
  }

  public highlightBuilding(id: number | null) {
    this.selectedBuildingId = id;
    if (this.selectedHighlight) {
      this.scene.remove(this.selectedHighlight);
      this.selectedHighlight.geometry.dispose();
      (this.selectedHighlight.material as THREE.Material).dispose();
      this.selectedHighlight = null;
    }
    if (id === null) return;
    const b = this.buildingById.get(id);
    if (!b || b.points.length < 3) return;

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
    minTerrain = Math.min(minTerrain, ch);
    maxTerrain = Math.max(maxTerrain, ch);
    const baseY = minTerrain - 0.5;
    const topY = maxTerrain + b.height + 0.35;

    const ext = new THREE.ExtrudeGeometry(new THREE.Shape(shapePts), {
      depth: Math.max(2.6, topY - baseY),
      bevelEnabled: false,
      curveSegments: 1,
    });
    ext.rotateX(-Math.PI / 2);
    ext.translate(0, baseY, 0);
    const edges = new THREE.EdgesGeometry(ext, 18);
    ext.dispose();

    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: '#f59e0b', depthTest: true })
    );
    this.scene.add(line);
    this.selectedHighlight = line;
  }

  public applyBuildingOverrides(overrides: Record<number, BuildingOverride>) {
    for (const b of this.osm.buildings) {
      const base = this.baseBuildingMap.get(b.id);
      if (!base) continue;
      const ov = overrides[b.id];
      if (!ov) {
        b.style = base.style;
        b.archetype = base.archetype;
        b.levels = base.levels;
        b.height = base.height;
        b.roofShape = base.roofShape;
        b.customColor = base.customColor;
        b.hasBalconies = base.hasBalconies;
        b.isCommercialGround = base.isCommercialGround;
        continue;
      }

      const arch = ov.archetype ?? base.archetype;
      b.archetype = arch;
      const levels = ov.levels ?? base.levels;
      b.levels = levels;
      b.height = ov.levels !== undefined ? Math.max(3.4, levels * 3.18) : base.height;
      b.customColor = ov.customColor !== undefined ? ov.customColor : base.customColor;

      if (arch === 'palazzo-storico') {
        b.style =
          base.style === 'plaster-ochre' || base.style === 'plaster-cream' || base.style === 'plaster-white'
            ? base.style
            : 'plaster-cream';
        b.roofShape = 'pitched';
        b.hasBalconies = true;
        b.isCommercialGround = base.isCommercialGround;
      } else if (arch === 'casa-vicolo') {
        b.style = base.style === 'plaster-tufo' ? 'plaster-tufo' : 'plaster-ochre';
        b.roofShape = 'pitched';
        b.hasBalconies = true;
        b.isCommercialGround = false;
      } else if (arch === 'chiesa-monumento') {
        b.style =
          base.style === 'chiesa-madre' || base.style === 'municipio' ? base.style : 'church';
        b.roofShape = 'pitched';
        b.hasBalconies = false;
        b.isCommercialGround = false;
      } else if (arch === 'bar-negozio') {
        b.style = base.style === 'raw-concrete' ? 'plaster-cream' : base.style;
        b.roofShape = base.roofShape;
        b.hasBalconies = true;
        b.isCommercialGround = true;
        if (!b.commercialKind) b.commercialKind = 'BAR';
      } else if (arch === 'cemento-tufo') {
        b.style = b.id % 2 === 0 ? 'raw-concrete' : 'plaster-tufo';
        b.roofShape = 'flat';
        b.hasBalconies = false;
        b.isCommercialGround = false;
      }
    }

    this.disposeBuildingsGroupContents();
    this.buildBuildingsBalconiesAndShopSigns();
    this.updateAtmosphere();
    if (this.selectedBuildingId !== null) {
      this.highlightBuilding(this.selectedBuildingId);
    }
  }

  private disposeBuildingsGroupContents() {
    const sharedMats = new Set<THREE.Material | undefined>([
      this.glassLitMat,
      this.vitrineMat,
      this.lampBulbMat,
    ]);
    while (this.buildingsGroup.children.length > 0) {
      const child = this.buildingsGroup.children[0];
      this.buildingsGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            for (const m of obj.material) {
              if (!sharedMats.has(m)) m.dispose();
            }
          } else if (obj.material && !sharedMats.has(obj.material)) {
            obj.material.dispose();
          }
        }
      });
    }
  }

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

      this.updateNavigation(delta);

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
    this.highlightBuilding(null);
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else if (obj.material) obj.material.dispose();
      }
    });
    if (this.cachedWallPbr) {
      for (const set of Object.values(this.cachedWallPbr)) {
        set.map.dispose();
        set.normalMap.dispose();
        set.roughnessMap.dispose();
      }
    }
    if (this.cachedRoofPbr) {
      this.cachedRoofPbr.map.dispose();
      this.cachedRoofPbr.normalMap.dispose();
      this.cachedRoofPbr.roughnessMap.dispose();
    }
    this.cachedAoTex?.dispose();
    if (this.cachedShopTex) {
      for (const tex of Object.values(this.cachedShopTex)) {
        tex?.dispose();
      }
    }
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
