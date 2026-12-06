import * as THREE from 'three';
import { VehicleCategory } from './npcTypes';

export interface VehicleSpec {
  category: VehicleCategory;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelBaseHalf: number;
  trackHalf: number;
  headlightZ: number;
  headlightY: number;
  headlightX: number;
  taillightZ: number;
  taillightY: number;
  taillightX: number;
}

export interface VehiclePose {
  category: VehicleCategory;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  steerAngle: number;
  wheelSpin: number;
  color: THREE.Color;
  rimColor: THREE.Color;
  isBraking: boolean;
  headlightsOn: boolean;
}

export const VEHICLE_SPECS: Record<VehicleCategory, VehicleSpec> = {
  compatta: {
    category: 'compatta',
    length: 3.15,
    width: 1.62,
    height: 1.5,
    wheelRadius: 0.27,
    wheelBaseHalf: 0.98,
    trackHalf: 0.72,
    headlightZ: 1.54,
    headlightY: 0.54,
    headlightX: 0.56,
    taillightZ: -1.55,
    taillightY: 0.58,
    taillightX: 0.56,
  },
  utilitaria: {
    category: 'utilitaria',
    length: 3.82,
    width: 1.72,
    height: 1.48,
    wheelRadius: 0.29,
    wheelBaseHalf: 1.2,
    trackHalf: 0.78,
    headlightZ: 1.88,
    headlightY: 0.56,
    headlightX: 0.62,
    taillightZ: -1.89,
    taillightY: 0.62,
    taillightX: 0.62,
  },
  berlina: {
    category: 'berlina',
    length: 4.58,
    width: 1.82,
    height: 1.46,
    wheelRadius: 0.31,
    wheelBaseHalf: 1.42,
    trackHalf: 0.84,
    headlightZ: 2.26,
    headlightY: 0.55,
    headlightX: 0.66,
    taillightZ: -2.26,
    taillightY: 0.64,
    taillightX: 0.66,
  },
  suv: {
    category: 'suv',
    length: 4.52,
    width: 1.9,
    height: 1.74,
    wheelRadius: 0.36,
    wheelBaseHalf: 1.38,
    trackHalf: 0.88,
    headlightZ: 2.22,
    headlightY: 0.74,
    headlightX: 0.7,
    taillightZ: -2.22,
    taillightY: 0.84,
    taillightX: 0.7,
  },
  commerciale: {
    category: 'commerciale',
    length: 4.18,
    width: 1.74,
    height: 1.82,
    wheelRadius: 0.31,
    wheelBaseHalf: 1.32,
    trackHalf: 0.8,
    headlightZ: 2.06,
    headlightY: 0.62,
    headlightX: 0.63,
    taillightZ: -2.07,
    taillightY: 0.68,
    taillightX: 0.66,
  },
  furgone: {
    category: 'furgone',
    length: 4.98,
    width: 1.96,
    height: 2.22,
    wheelRadius: 0.34,
    wheelBaseHalf: 1.56,
    trackHalf: 0.9,
    headlightZ: 2.46,
    headlightY: 0.68,
    headlightX: 0.72,
    taillightZ: -2.47,
    taillightY: 0.82,
    taillightX: 0.76,
  },
};

// Scratch math (zero GC in loop)
const _matRoot = new THREE.Matrix4();
const _matLocal = new THREE.Matrix4();
const _matPart = new THREE.Matrix4();
const _vecPos = new THREE.Vector3();
const _vecScale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _colorTemp = new THREE.Color();
const _brakeBright = new THREE.Color('#ff2b2b');
const _brakeDim = new THREE.Color('#7f1d1d');
const _headBright = new THREE.Color('#fff7d6');
const _headDim = new THREE.Color('#9ca3af');
const _trimDark = new THREE.Color('#1f2937');

function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const c = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
    }
    totalVerts += g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  let posOff = 0;
  let uvOff = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position.array as Float32Array;
    const norm = g.attributes.normal.array as Float32Array;
    const uv = g.attributes.uv.array as Float32Array;
    positions.set(pos, posOff);
    normals.set(norm, posOff);
    uvs.set(uv, uvOff);
    posOff += pos.length;
    uvOff += uv.length;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

/**
 * Extrudes a 2D side silhouette (Z forward, Y up) centered along X width.
 */
function extrudeSideProfile(
  pts: Array<[number, number]>,
  width: number,
  bevelSize = 0.05
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const innerW = Math.max(0.2, width - bevelSize * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerW,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize,
    bevelThickness: bevelSize,
  });
  // Shape X -> world Z, Shape Y -> world Y, Extrusion Z -> world X
  geo.translate(0, 0, -innerW * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildCategoryGeometries(cat: VehicleCategory): {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  lodFar: THREE.BufferGeometry;
} {
  const spec = VEHICLE_SPECS[cat];
  const halfL = spec.length * 0.5;
  const w = spec.width;

  let body: THREE.BufferGeometry;
  let glass: THREE.BufferGeometry;
  let trim: THREE.BufferGeometry;

  if (cat === 'compatta') {
    body = extrudeSideProfile(
      [
        [-halfL + 0.05, 0.25],
        [halfL - 0.06, 0.25],
        [halfL, 0.55],
        [halfL - 0.34, 0.78],
        [halfL - 0.72, 1.44],
        [-halfL + 0.32, 1.46],
        [-halfL + 0.02, 0.92],
      ],
      w,
      0.055
    );
    glass = extrudeSideProfile(
      [
        [-halfL + 0.24, 0.85],
        [halfL - 0.44, 0.84],
        [halfL - 0.72, 1.38],
        [-halfL + 0.36, 1.39],
      ],
      w * 0.86,
      0.02
    );
    const fBump = new THREE.BoxGeometry(w * 0.96, 0.17, 0.14);
    fBump.translate(0, 0.31, halfL - 0.02);
    const rBump = new THREE.BoxGeometry(w * 0.96, 0.17, 0.14);
    rBump.translate(0, 0.31, -halfL + 0.02);
    const grille = new THREE.BoxGeometry(w * 0.54, 0.14, 0.05);
    grille.translate(0, 0.52, halfL + 0.01);
    trim = mergeGeos([fBump, rBump, grille]);
  } else if (cat === 'utilitaria') {
    body = extrudeSideProfile(
      [
        [-halfL + 0.06, 0.26],
        [halfL - 0.06, 0.26],
        [halfL, 0.56],
        [halfL - 0.56, 0.78],
        [halfL - 1.06, 1.42],
        [-halfL + 0.42, 1.44],
        [-halfL + 0.04, 0.92],
      ],
      w,
      0.055
    );
    glass = extrudeSideProfile(
      [
        [-halfL + 0.3, 0.84],
        [halfL - 0.64, 0.83],
        [halfL - 1.04, 1.36],
        [-halfL + 0.44, 1.37],
      ],
      w * 0.86,
      0.02
    );
    const fBump = new THREE.BoxGeometry(w * 0.96, 0.18, 0.14);
    fBump.translate(0, 0.32, halfL - 0.02);
    const rBump = new THREE.BoxGeometry(w * 0.96, 0.18, 0.14);
    rBump.translate(0, 0.32, -halfL + 0.02);
    const grille = new THREE.BoxGeometry(w * 0.56, 0.15, 0.05);
    grille.translate(0, 0.52, halfL + 0.01);
    trim = mergeGeos([fBump, rBump, grille]);
  } else if (cat === 'berlina') {
    body = extrudeSideProfile(
      [
        [-halfL + 0.06, 0.27],
        [halfL - 0.05, 0.27],
        [halfL, 0.56],
        [halfL - 0.86, 0.78],
        [halfL - 1.42, 1.38],
        [-halfL + 0.92, 1.38],
        [-halfL + 0.42, 0.84],
        [-halfL + 0.02, 0.76],
      ],
      w,
      0.055
    );
    glass = extrudeSideProfile(
      [
        [-halfL + 0.62, 0.84],
        [halfL - 0.94, 0.84],
        [halfL - 1.4, 1.32],
        [-halfL + 0.94, 1.32],
      ],
      w * 0.86,
      0.02
    );
    const fBump = new THREE.BoxGeometry(w * 0.96, 0.18, 0.15);
    fBump.translate(0, 0.33, halfL - 0.02);
    const rBump = new THREE.BoxGeometry(w * 0.96, 0.18, 0.15);
    rBump.translate(0, 0.33, -halfL + 0.02);
    const grille = new THREE.BoxGeometry(w * 0.58, 0.17, 0.05);
    grille.translate(0, 0.52, halfL + 0.01);
    trim = mergeGeos([fBump, rBump, grille]);
  } else if (cat === 'suv') {
    body = extrudeSideProfile(
      [
        [-halfL + 0.06, 0.35],
        [halfL - 0.06, 0.35],
        [halfL, 0.74],
        [halfL - 0.72, 0.98],
        [halfL - 1.18, 1.68],
        [-halfL + 0.32, 1.68],
        [-halfL + 0.04, 1.05],
      ],
      w,
      0.065
    );
    glass = extrudeSideProfile(
      [
        [-halfL + 0.28, 1.04],
        [halfL - 0.8, 1.04],
        [halfL - 1.18, 1.6],
        [-halfL + 0.36, 1.6],
      ],
      w * 0.88,
      0.02
    );
    const fBump = new THREE.BoxGeometry(w * 0.97, 0.22, 0.16);
    fBump.translate(0, 0.42, halfL - 0.02);
    const rBump = new THREE.BoxGeometry(w * 0.97, 0.22, 0.16);
    rBump.translate(0, 0.42, -halfL + 0.02);
    const railL = new THREE.BoxGeometry(0.06, 0.07, spec.length * 0.52);
    railL.translate(-w * 0.36, 1.75, -0.2);
    const railR = new THREE.BoxGeometry(0.06, 0.07, spec.length * 0.52);
    railR.translate(w * 0.36, 1.75, -0.2);
    const grille = new THREE.BoxGeometry(w * 0.6, 0.22, 0.05);
    grille.translate(0, 0.68, halfL + 0.01);
    trim = mergeGeos([fBump, rBump, railL, railR, grille]);
  } else if (cat === 'commerciale') {
    // Cab + rear cargo box
    const cab = extrudeSideProfile(
      [
        [-0.1, 0.3],
        [halfL - 0.05, 0.3],
        [halfL, 0.64],
        [halfL - 0.46, 0.9],
        [halfL - 0.86, 1.62],
        [-0.1, 1.62],
      ],
      w,
      0.05
    );
    const cargo = new THREE.BoxGeometry(w * 0.98, 1.44, halfL - 0.08);
    cargo.translate(0, 1.06, -halfL * 0.5 - 0.02);
    body = mergeGeos([cab, cargo]);
    glass = extrudeSideProfile(
      [
        [0.08, 0.94],
        [halfL - 0.52, 0.94],
        [halfL - 0.86, 1.54],
        [0.08, 1.54],
      ],
      w * 0.88,
      0.02
    );
    const fBump = new THREE.BoxGeometry(w * 0.97, 0.19, 0.15);
    fBump.translate(0, 0.36, halfL - 0.02);
    const rBump = new THREE.BoxGeometry(w * 0.97, 0.18, 0.15);
    rBump.translate(0, 0.36, -halfL + 0.02);
    const rack = new THREE.BoxGeometry(w * 0.78, 0.07, spec.length * 0.42);
    rack.translate(0, 1.82, -0.75);
    trim = mergeGeos([fBump, rBump, rack]);
  } else {
    // furgone (high-roof delivery van)
    body = extrudeSideProfile(
      [
        [-halfL + 0.04, 0.33],
        [halfL - 0.05, 0.33],
        [halfL, 0.76],
        [halfL - 0.46, 1.1],
        [halfL - 0.94, 2.16],
        [-halfL + 0.06, 2.18],
        [-halfL + 0.02, 1.15],
      ],
      w,
      0.06
    );
    glass = extrudeSideProfile(
      [
        [halfL - 1.25, 1.12],
        [halfL - 0.52, 1.12],
        [halfL - 0.94, 1.98],
        [halfL - 1.25, 1.98],
      ],
      w * 0.9,
      0.02
    );
    const fBump = new THREE.BoxGeometry(w * 0.98, 0.22, 0.16);
    fBump.translate(0, 0.4, halfL - 0.02);
    const rBump = new THREE.BoxGeometry(w * 0.98, 0.22, 0.16);
    rBump.translate(0, 0.4, -halfL + 0.02);
    const grille = new THREE.BoxGeometry(w * 0.62, 0.24, 0.05);
    grille.translate(0, 0.68, halfL + 0.01);
    trim = mergeGeos([fBump, rBump, grille]);
  }

  // Simplified LOD 2 silhouette
  const lodLower = new THREE.BoxGeometry(w, spec.height * 0.52, spec.length);
  lodLower.translate(0, spec.wheelRadius + spec.height * 0.24, 0);
  const lodUpper = new THREE.BoxGeometry(w * 0.88, spec.height * 0.38, spec.length * 0.64);
  lodUpper.translate(0, spec.wheelRadius + spec.height * 0.66, -spec.length * 0.06);
  const lodFar = mergeGeos([lodLower, lodUpper]);

  return { body, glass, trim, lodFar };
}

function createCarShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 6, 32, 32, 30);
  grad.addColorStop(0, 'rgba(10, 10, 12, 0.65)');
  grad.addColorStop(0.6, 'rgba(10, 10, 12, 0.25)');
  grad.addColorStop(1, 'rgba(10, 10, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VehicleInstancedRig {
  private scene: THREE.Scene;
  private capacity: number;
  private allMeshes: THREE.InstancedMesh[] = [];
  private textures: THREE.Texture[] = [];

  private bodyInsts: Record<VehicleCategory, THREE.InstancedMesh>;
  private glassInsts: Record<VehicleCategory, THREE.InstancedMesh>;
  private trimInsts: Record<VehicleCategory, THREE.InstancedMesh>;
  private lodFarInsts: Record<VehicleCategory, THREE.InstancedMesh>;

  private tireInst!: THREE.InstancedMesh;
  private rimInst!: THREE.InstancedMesh;
  private headlightInst!: THREE.InstancedMesh;
  private taillightInst!: THREE.InstancedMesh;
  private shadowInst!: THREE.InstancedMesh;

  private counts = {
    cat: {
      compatta: 0,
      utilitaria: 0,
      berlina: 0,
      suv: 0,
      commerciale: 0,
      furgone: 0,
    } as Record<VehicleCategory, number>,
    far: {
      compatta: 0,
      utilitaria: 0,
      berlina: 0,
      suv: 0,
      commerciale: 0,
      furgone: 0,
    } as Record<VehicleCategory, number>,
    wheels: 0,
    lights: 0,
    shadows: 0,
  };

  constructor(scene: THREE.Scene, capacity = 140, isSoftwareGl = false) {
    this.scene = scene;
    this.capacity = capacity;

    const paintMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.28,
      metalness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#1b2634',
      roughness: 0.12,
      metalness: 0.72,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.75,
      metalness: 0.14,
    });

    const categories: VehicleCategory[] = [
      'compatta',
      'utilitaria',
      'berlina',
      'suv',
      'commerciale',
      'furgone',
    ];

    const bodyInsts = {} as Record<VehicleCategory, THREE.InstancedMesh>;
    const glassInsts = {} as Record<VehicleCategory, THREE.InstancedMesh>;
    const trimInsts = {} as Record<VehicleCategory, THREE.InstancedMesh>;
    const lodFarInsts = {} as Record<VehicleCategory, THREE.InstancedMesh>;

    for (const cat of categories) {
      const geos = buildCategoryGeometries(cat);
      bodyInsts[cat] = this.createInst(geos.body, paintMat, capacity, !isSoftwareGl);
      glassInsts[cat] = this.createInst(geos.glass, glassMat, capacity, false);
      trimInsts[cat] = this.createInst(geos.trim, trimMat, capacity, false);
      lodFarInsts[cat] = this.createInst(geos.lodFar, paintMat, capacity, false);
    }

    this.bodyInsts = bodyInsts;
    this.glassInsts = glassInsts;
    this.trimInsts = trimInsts;
    this.lodFarInsts = lodFarInsts;

    // Normalized wheel tire & metallic rim (scaled by wheelRadius per vehicle)
    const tireGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.22, 12);
    tireGeo.rotateZ(Math.PI / 2);
    this.tireInst = this.createInst(
      tireGeo,
      new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.88, metalness: 0.05 }),
      capacity * 4,
      false
    );

    const rimBody = new THREE.CylinderGeometry(0.62, 0.62, 0.235, 8);
    rimBody.rotateZ(Math.PI / 2);
    const spokeA = new THREE.BoxGeometry(0.245, 0.96, 0.14);
    const spokeB = new THREE.BoxGeometry(0.245, 0.14, 0.96);
    const rimGeo = mergeGeos([rimBody, spokeA, spokeB]);
    this.rimInst = this.createInst(
      rimGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.82 }),
      capacity * 4,
      false
    );

    // Headlights & Taillights
    const lampGeo = new THREE.BoxGeometry(0.22, 0.11, 0.06);
    this.headlightInst = this.createInst(
      lampGeo,
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      capacity * 2,
      false
    );
    this.taillightInst = this.createInst(
      lampGeo,
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      capacity * 2,
      false
    );

    // Contact shadow plane
    const shadowTex = createCarShadowTexture();
    this.textures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.64,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.shadowInst = this.createInst(shadowGeo, shadowMat, capacity, false);
  }

  private createInst(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    castShadow: boolean
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.frustumCulled = false;
    inst.castShadow = castShadow;
    inst.receiveShadow = castShadow;
    inst.count = 0;
    this.allMeshes.push(inst);
    this.scene.add(inst);
    return inst;
  }

  public beginFrame() {
    for (const key of Object.keys(this.counts.cat) as VehicleCategory[]) {
      this.counts.cat[key] = 0;
      this.counts.far[key] = 0;
    }
    this.counts.wheels = 0;
    this.counts.lights = 0;
    this.counts.shadows = 0;
  }

  public pushDetailedVehicle(pose: VehiclePose) {
    const spec = VEHICLE_SPECS[pose.category];
    const ci = this.counts.cat[pose.category];
    if (ci >= this.capacity) return;
    this.counts.cat[pose.category]++;

    _euler.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(pose.x, pose.y, pose.z);
    _vecScale.set(1, 1, 1);
    _matRoot.compose(_vecPos, _quat, _vecScale);

    const bodyInst = this.bodyInsts[pose.category];
    bodyInst.setMatrixAt(ci, _matRoot);
    bodyInst.setColorAt(ci, pose.color);

    const glassInst = this.glassInsts[pose.category];
    glassInst.setMatrixAt(ci, _matRoot);

    const trimInst = this.trimInsts[pose.category];
    trimInst.setMatrixAt(ci, _matRoot);
    trimInst.setColorAt(ci, _trimDark);

    // Contact shadow
    const si = this.counts.shadows++;
    _euler.set(0, pose.yaw, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(pose.x, pose.y + 0.03, pose.z);
    _vecScale.set(spec.width * 1.25, 1, spec.length * 1.15);
    _matPart.compose(_vecPos, _quat, _vecScale);
    this.shadowInst.setMatrixAt(si, _matPart);

    // 4 wheels (front 2 with steering angle + spin, rear 2 with spin)
    const wheelOffsets: Array<[number, number, boolean]> = [
      [-spec.trackHalf, spec.wheelBaseHalf, true],
      [spec.trackHalf, spec.wheelBaseHalf, true],
      [-spec.trackHalf, -spec.wheelBaseHalf, false],
      [spec.trackHalf, -spec.wheelBaseHalf, false],
    ];
    for (const [wx, wz, isFront] of wheelOffsets) {
      if (this.counts.wheels >= this.capacity * 4) break;
      const wi = this.counts.wheels++;
      const steer = isFront ? pose.steerAngle : 0;
      _euler.set(pose.wheelSpin, steer, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(wx, spec.wheelRadius, wz);
      _vecScale.set(1, spec.wheelRadius, spec.wheelRadius);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matPart.multiplyMatrices(_matRoot, _matLocal);
      this.tireInst.setMatrixAt(wi, _matPart);
      this.rimInst.setMatrixAt(wi, _matPart);
      this.rimInst.setColorAt(wi, pose.rimColor);
    }

    // 2 headlights + 2 brake/taillights
    const headCol = pose.headlightsOn ? _headBright : _headDim;
    const tailCol = pose.isBraking ? _brakeBright : pose.headlightsOn ? _colorTemp.set('#c81e1e') : _brakeDim;
    for (const side of [-1, 1]) {
      if (this.counts.lights >= this.capacity * 2) break;
      const li = this.counts.lights++;
      _quat.identity();
      _vecScale.set(1, 1, 1);

      _vecPos.set(side * spec.headlightX, spec.headlightY, spec.headlightZ);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matPart.multiplyMatrices(_matRoot, _matLocal);
      this.headlightInst.setMatrixAt(li, _matPart);
      this.headlightInst.setColorAt(li, headCol);

      _vecPos.set(side * spec.taillightX, spec.taillightY, spec.taillightZ);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _matPart.multiplyMatrices(_matRoot, _matLocal);
      this.taillightInst.setMatrixAt(li, _matPart);
      this.taillightInst.setColorAt(li, tailCol);
    }
  }

  public pushFarVehicle(pose: VehiclePose) {
    const fi = this.counts.far[pose.category];
    if (fi >= this.capacity) return;
    this.counts.far[pose.category]++;

    _euler.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(pose.x, pose.y, pose.z);
    _vecScale.set(1, 1, 1);
    _matRoot.compose(_vecPos, _quat, _vecScale);

    const inst = this.lodFarInsts[pose.category];
    inst.setMatrixAt(fi, _matRoot);
    inst.setColorAt(fi, pose.color);
  }

  public commitFrame() {
    for (const cat of Object.keys(this.counts.cat) as VehicleCategory[]) {
      const c = this.counts.cat[cat];
      this.bodyInsts[cat].count = c;
      this.glassInsts[cat].count = c;
      this.trimInsts[cat].count = c;
      this.lodFarInsts[cat].count = this.counts.far[cat];
    }
    this.tireInst.count = this.counts.wheels;
    this.rimInst.count = this.counts.wheels;
    this.headlightInst.count = this.counts.lights;
    this.taillightInst.count = this.counts.lights;
    this.shadowInst.count = this.counts.shadows;

    for (const inst of this.allMeshes) {
      if (inst.count > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose() {
    for (const inst of this.allMeshes) {
      this.scene.remove(inst);
      inst.geometry.dispose();
      if (Array.isArray(inst.material)) inst.material.forEach((m) => m.dispose());
      else inst.material.dispose();
    }
    for (const tex of this.textures) {
      tex.dispose();
    }
    this.allMeshes = [];
    this.textures = [];
  }
}
