import * as THREE from 'three';

export type NpcGender = 'male' | 'female';
export type NpcAgeGroup = 'young' | 'adult' | 'elder';
export type NpcOutfitStyle = 'casual' | 'sporty' | 'elegant';

export interface NpcAppearance {
  gender: NpcGender;
  ageGroup: NpcAgeGroup;
  outfitStyle: NpcOutfitStyle;
  heightScale: number;
  widthScale: number;
  depthScale: number;
  faceScaleX: number;
  faceScaleY: number;
  faceScaleZ: number;
  headShape: 0 | 1; // 0: oval/round, 1: square/sculpted (paired with smooth vs aged material)
  noseShape: 0 | 1 | 2; // 0: straight, 1: aquiline/prominent, 2: soft/rounded
  hairStyle: 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0:short, 1:curly, 2:receding, 3:long, 4:bob, 5:bun, 6:coppola/hat
  facialHair: 0 | 1 | 2 | 3; // 0:none, 1:full beard, 2:mustache, 3:goatee
  longSleeves: boolean;
  useSkirt: boolean;
  hasBag: boolean;
  hasCane: boolean;
  hunch: number;
  skinColor: THREE.Color;
  lipColor: THREE.Color;
  irisColor: THREE.Color;
  hairColor: THREE.Color;
  topColor: THREE.Color;
  bottomColor: THREE.Color;
  shoeColor: THREE.Color;
  bagColor: THREE.Color;
  caneColor: THREE.Color;
}

export interface NpcPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  walkBlend: number;
  gaitPhase: number;
  headYaw: number;
  headPitch: number;
  torsoLeanOffset: number;
  torsoTwistOffset: number;
  armGestureL: number; // extra pitch lift (negative = forward/up)
  armGestureR: number;
  armOutL: number; // extra lateral spread
  armOutR: number;
  elbowBendExtraL: number;
  elbowBendExtraR: number;
  mouthOpen: number; // 0..1
  smileAmount: number; // 0..1
  browRaise: number; // -0.5..1
  browFurrow?: number; // 0..1 (angry/frustrated inward slant)
  crossedArms?: number; // 0..1 (arms folded across torso)
  pointingR?: number; // 0..1 (extended right arm pointing gesture)
  eyeWiden?: number; // 0..1 (surprise/fear wide eyes)
  blink: number; // 0 = open, 1 = closed
  caneTilt: number; // pitch angle of walking cane
  isPausing: boolean;
  sitAmount?: number; // 0..1 (bench sitting posture)
}

export interface NpcRigCounts {
  lod0: number;
  lod1: number;
  lod2: number;
  culled: number;
}

// Pre-allocated scratch math objects (zero GC in render loop)
const _mat4 = new THREE.Matrix4();
const _matRoot = new THREE.Matrix4();
const _matTorso = new THREE.Matrix4();
const _matHead = new THREE.Matrix4();
const _matHeadScaled = new THREE.Matrix4();
const _matHip = new THREE.Matrix4();
const _matKnee = new THREE.Matrix4();
const _matShoulder = new THREE.Matrix4();
const _matElbowL = new THREE.Matrix4();
const _matElbowR = new THREE.Matrix4();
const _matLocal = new THREE.Matrix4();
const _vecPos = new THREE.Vector3();
const _vecScale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _white = new THREE.Color('#ffffff');
const _darkPupil = new THREE.Color('#09090b');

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

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(12, 10, 9, 0.56)');
  grad.addColorStop(0.55, 'rgba(12, 10, 9, 0.22)');
  grad.addColorStop(1, 'rgba(12, 10, 9, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createElderWrinkleBumpTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal forehead creases & weathered skin texture
  ctx.strokeStyle = 'rgba(40, 40, 40, 0.55)';
  ctx.lineWidth = 2;
  for (let y = 58; y <= 82; y += 7) {
    ctx.beginPath();
    ctx.moveTo(82, y);
    ctx.quadraticCurveTo(128, y - 3, 174, y);
    ctx.stroke();
  }

  // Crow's feet & nasolabial crease accents
  for (const side of [-1, 1]) {
    const cx = 128 + side * 38;
    ctx.beginPath();
    ctx.moveTo(cx, 118);
    ctx.lineTo(cx + side * 14, 112);
    ctx.moveTo(cx, 122);
    ctx.lineTo(cx + side * 15, 124);
    ctx.stroke();

    // Cheek / smile lines
    ctx.beginPath();
    ctx.moveTo(128 + side * 14, 140);
    ctx.quadraticCurveTo(128 + side * 26, 158, 128 + side * 22, 178);
    ctx.stroke();
  }

  // Fine pore / weathered grain
  for (let i = 0; i < 1200; i++) {
    const v = 110 + Math.floor(Math.random() * 36);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createFabricTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, y, 128, 1);
  }
  for (let x = 0; x < 128; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.03)';
    ctx.fillRect(x, 0, 1, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

export class NpcInstancedRig {
  private scene: THREE.Scene;
  private capacity: number;
  private isSoftwareGl: boolean;

  private allMeshes: THREE.InstancedMesh[] = [];
  private textures: THREE.Texture[] = [];

  // Articulated Body Parts (LOD 0 + LOD 1)
  private torsoInst!: THREE.InstancedMesh;
  private pelvisInst!: THREE.InstancedMesh;
  private skirtInst!: THREE.InstancedMesh;
  private upperArmLInst!: THREE.InstancedMesh;
  private upperArmRInst!: THREE.InstancedMesh;
  private forearmLInst!: THREE.InstancedMesh;
  private forearmRInst!: THREE.InstancedMesh;
  private handLInst!: THREE.InstancedMesh;
  private handRInst!: THREE.InstancedMesh;
  private thighLInst!: THREE.InstancedMesh;
  private thighRInst!: THREE.InstancedMesh;
  private calfLInst!: THREE.InstancedMesh;
  private calfRInst!: THREE.InstancedMesh;
  private shoeLInst!: THREE.InstancedMesh;
  private shoeRInst!: THREE.InstancedMesh;
  private bagInst!: THREE.InstancedMesh;
  private caneInst!: THREE.InstancedMesh;
  private shadowInst!: THREE.InstancedMesh;

  // Head Shapes: [0]=smooth oval, [1]=smooth square, [2]=aged oval, [3]=aged square
  private headInsts: THREE.InstancedMesh[] = [];

  // Hairstyles & Hats (LOD 0 + LOD 1)
  // 0:short, 1:curly, 2:receding, 3:long, 4:bob, 5:bun, 6:coppola/hat
  private hairInsts: THREE.InstancedMesh[] = [];

  // Detailed 3D Facial Features (LOD 0 ONLY for close realism + high FPS)
  private eyeScleraInst!: THREE.InstancedMesh;
  private eyeIrisInst!: THREE.InstancedMesh;
  private eyePupilInst!: THREE.InstancedMesh;
  private noseInsts: THREE.InstancedMesh[] = [];
  private mouthInst!: THREE.InstancedMesh;
  private earInst!: THREE.InstancedMesh;
  private browInst!: THREE.InstancedMesh;
  private facialHairInsts: THREE.InstancedMesh[] = []; // [0]=beard, [1]=mustache, [2]=goatee

  // LOD 2 Single-Mesh Distant Silhouette
  private lodFarInst!: THREE.InstancedMesh;

  // Active frame counters
  private counts = {
    body: 0,
    pelvis: 0,
    skirt: 0,
    bag: 0,
    cane: 0,
    heads: [0, 0, 0, 0],
    hairs: [0, 0, 0, 0, 0, 0, 0],
    eyes: 0,
    noses: [0, 0, 0],
    mouth: 0,
    ears: 0,
    brows: 0,
    facialHairs: [0, 0, 0],
    far: 0,
  };

  constructor(scene: THREE.Scene, capacity: number, isSoftwareGl: boolean) {
    this.scene = scene;
    this.capacity = capacity;
    this.isSoftwareGl = isSoftwareGl;
    this.buildMeshes();
  }

  private createInst(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    maxCount: number,
    castShadow: boolean,
    receiveShadow = false
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geo, mat, maxCount);
    inst.frustumCulled = false;
    inst.castShadow = castShadow && !this.isSoftwareGl;
    inst.receiveShadow = receiveShadow && !this.isSoftwareGl;
    inst.count = 0;
    for (let i = 0; i < maxCount; i++) {
      inst.setColorAt(i, _white);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.allMeshes.push(inst);
    this.scene.add(inst);
    return inst;
  }

  private buildMeshes() {
    const fabricTex = createFabricTexture();
    const wrinkleBump = createElderWrinkleBumpTexture();
    this.textures.push(fabricTex, wrinkleBump);

    const clothMat = (roughness = 0.84) =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: fabricTex,
        roughness,
        metalness: 0.02,
      });

    const skinSmoothMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.68,
      metalness: 0.02,
    });

    const skinAgedMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.78,
      metalness: 0.01,
      bumpMap: wrinkleBump,
      bumpScale: 0.016,
    });

    // --- BODY GEOMETRIES ---
    const torsoGeo = (() => {
      const chest = new THREE.CylinderGeometry(0.166, 0.132, 0.46, 8);
      chest.scale(1.12, 1, 0.68);
      chest.translate(0, 0.23, 0);
      const collar = new THREE.CylinderGeometry(0.075, 0.118, 0.06, 8);
      collar.translate(0, 0.47, 0);
      return mergeGeos([chest, collar]);
    })();

    const pelvisGeo = (() => {
      const waist = new THREE.CylinderGeometry(0.135, 0.142, 0.16, 8);
      waist.scale(1.06, 1, 0.72);
      waist.translate(0, 0.04, 0);
      return waist;
    })();

    const skirtGeo = (() => {
      const sk = new THREE.CylinderGeometry(0.135, 0.225, 0.38, 9);
      sk.scale(1.06, 1, 0.85);
      sk.translate(0, -0.07, 0);
      return sk;
    })();

    const upperArmGeo = (() => {
      const sh = new THREE.SphereGeometry(0.055, 7, 6);
      const sleeve = new THREE.CylinderGeometry(0.052, 0.044, 0.26, 7);
      sleeve.translate(0, -0.13, 0);
      return mergeGeos([sh, sleeve]);
    })();

    const forearmGeo = (() => {
      const arm = new THREE.CylinderGeometry(0.041, 0.032, 0.23, 7);
      arm.translate(0, -0.115, 0);
      return arm;
    })();

    const handGeo = (() => {
      const palm = new THREE.BoxGeometry(0.046, 0.068, 0.058);
      palm.translate(0, -0.255, 0.008);
      return palm;
    })();

    const thighGeo = (() => {
      const th = new THREE.CylinderGeometry(0.072, 0.056, 0.42, 7);
      th.translate(0, -0.21, 0);
      return th;
    })();

    const calfGeo = (() => {
      const cf = new THREE.CylinderGeometry(0.054, 0.04, 0.39, 7);
      cf.translate(0, -0.195, 0);
      return cf;
    })();

    const shoeGeo = (() => {
      const heel = new THREE.BoxGeometry(0.092, 0.07, 0.17);
      heel.translate(0, -0.425, 0.025);
      const toe = new THREE.BoxGeometry(0.084, 0.052, 0.075);
      toe.translate(0, -0.434, 0.125);
      return mergeGeos([heel, toe]);
    })();

    const bagGeo = (() => {
      const body = new THREE.BoxGeometry(0.085, 0.22, 0.24);
      body.translate(0, -0.05, 0);
      const handle = new THREE.BoxGeometry(0.03, 0.08, 0.12);
      handle.translate(0, 0.08, 0);
      return mergeGeos([body, handle]);
    })();

    // Wooden walking cane (pivoted at hand grip `(0, 0, 0)`, extending down to ground)
    const caneGeo = (() => {
      const shaft = new THREE.CylinderGeometry(0.014, 0.011, 0.78, 6);
      shaft.translate(0, -0.39, 0.02);
      const handle = new THREE.BoxGeometry(0.028, 0.028, 0.11);
      handle.translate(0, 0.01, -0.015);
      const tip = new THREE.CylinderGeometry(0.016, 0.018, 0.035, 6);
      tip.translate(0, -0.785, 0.02);
      return mergeGeos([shaft, handle, tip]);
    })();

    // --- HEAD SHAPES (Oval vs Square/Sculpted Jawline) ---
    const makeHeadGeo = (squareJaw: boolean) => {
      const neck = new THREE.CylinderGeometry(0.045, 0.052, 0.09, 7);
      neck.translate(0, 0.04, 0);
      const cranium = new THREE.SphereGeometry(0.104, 10, 9);
      cranium.scale(squareJaw ? 0.96 : 0.9, 1.08, 0.98);
      cranium.translate(0, 0.184, -0.004);
      const jaw = squareJaw
        ? new THREE.BoxGeometry(0.132, 0.082, 0.125)
        : new THREE.CylinderGeometry(0.082, 0.054, 0.085, 8);
      if (!squareJaw) jaw.scale(0.95, 1, 1.05);
      jaw.translate(0, 0.122, 0.022);
      const cheekbones = new THREE.BoxGeometry(0.158, 0.036, 0.08);
      cheekbones.translate(0, 0.162, 0.036);
      return mergeGeos([neck, cranium, jaw, cheekbones]);
    };

    const ovalHeadGeo = makeHeadGeo(false);
    const squareHeadGeo = makeHeadGeo(true);

    // 4 Head InstancedMeshes: [0]=smooth oval, [1]=smooth square, [2]=aged oval, [3]=aged square
    this.headInsts = [
      this.createInst(ovalHeadGeo, skinSmoothMat, this.capacity, false),
      this.createInst(squareHeadGeo, skinSmoothMat, this.capacity, false),
      this.createInst(ovalHeadGeo.clone(), skinAgedMat, this.capacity, false),
      this.createInst(squareHeadGeo.clone(), skinAgedMat, this.capacity, false),
    ];

    // --- 7 HAIRSTYLE / HEADGEAR GEOMETRIES ---
    // 0: Short neat parted hair
    const hairShortGeo = (() => {
      const cap = new THREE.SphereGeometry(0.111, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.56);
      cap.scale(0.95, 1.06, 1.02);
      cap.translate(0, 0.192, -0.012);
      const back = new THREE.BoxGeometry(0.172, 0.1, 0.075);
      back.translate(0, 0.165, -0.072);
      return mergeGeos([cap, back]);
    })();

    // 1: Curly / wavy fuller Mediterranean crop
    const hairCurlyGeo = (() => {
      const puffs: THREE.BufferGeometry[] = [];
      const top = new THREE.DodecahedronGeometry(0.106, 0);
      top.scale(0.98, 0.85, 1.04);
      top.translate(0, 0.225, -0.008);
      puffs.push(top);
      const back = new THREE.DodecahedronGeometry(0.095, 0);
      back.scale(0.98, 1.05, 0.72);
      back.translate(0, 0.175, -0.065);
      puffs.push(back);
      return mergeGeos(puffs);
    })();

    // 2: Receding / thinning elder hair (crown bare, side & back hair fringe)
    const hairRecedingGeo = (() => {
      const sideL = new THREE.BoxGeometry(0.032, 0.068, 0.11);
      sideL.translate(0.088, 0.19, -0.025);
      const sideR = new THREE.BoxGeometry(0.032, 0.068, 0.11);
      sideR.translate(-0.088, 0.19, -0.025);
      const back = new THREE.BoxGeometry(0.172, 0.082, 0.052);
      back.translate(0, 0.175, -0.084);
      return mergeGeos([sideL, sideR, back]);
    })();

    // 3: Long flowing hair past shoulders
    const hairLongGeo = (() => {
      const cap = new THREE.SphereGeometry(0.113, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
      cap.scale(0.97, 1.08, 1.04);
      cap.translate(0, 0.192, -0.014);
      const drape = new THREE.CylinderGeometry(0.098, 0.132, 0.28, 8);
      drape.scale(0.96, 1, 0.65);
      drape.translate(0, 0.072, -0.065);
      return mergeGeos([cap, drape]);
    })();

    // 4: Medium bob cut
    const hairBobGeo = (() => {
      const cap = new THREE.SphereGeometry(0.114, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.6);
      cap.scale(0.98, 1.08, 1.04);
      cap.translate(0, 0.192, -0.012);
      const sides = new THREE.CylinderGeometry(0.106, 0.114, 0.14, 8, 1, false, Math.PI * 0.35, Math.PI * 1.3);
      sides.scale(0.96, 1, 0.92);
      sides.translate(0, 0.14, -0.015);
      return mergeGeos([cap, sides]);
    })();

    // 5: Tied-back bun / chignon
    const hairBunGeo = (() => {
      const cap = new THREE.SphereGeometry(0.111, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
      cap.scale(0.95, 1.07, 1.02);
      cap.translate(0, 0.192, -0.012);
      const bun = new THREE.SphereGeometry(0.048, 7, 6);
      bun.translate(0, 0.195, -0.125);
      return mergeGeos([cap, bun]);
    })();

    // 6: Sicilian coppola flat cap
    const hatGeo = (() => {
      const crown = new THREE.CylinderGeometry(0.108, 0.115, 0.068, 9);
      crown.scale(0.96, 1, 1.14);
      crown.translate(0, 0.256, -0.004);
      const brim = new THREE.CylinderGeometry(
        0.122,
        0.122,
        0.018,
        9,
        1,
        false,
        -Math.PI * 0.45,
        Math.PI * 0.9
      );
      brim.scale(0.96, 1, 1.16);
      brim.translate(0, 0.23, 0.056);
      return mergeGeos([crown, brim]);
    })();

    const hairMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });
    this.hairInsts = [
      this.createInst(hairShortGeo, hairMat, this.capacity, false),
      this.createInst(hairCurlyGeo, hairMat, this.capacity, false),
      this.createInst(hairRecedingGeo, hairMat, this.capacity, false),
      this.createInst(hairLongGeo, hairMat, this.capacity, false),
      this.createInst(hairBobGeo, hairMat, this.capacity, false),
      this.createInst(hairBunGeo, hairMat, this.capacity, false),
      this.createInst(hatGeo, clothMat(0.82), this.capacity, false),
    ];

    // --- 3D FACIAL FEATURES (LOD 0) ---
    const scleraGeo = new THREE.SphereGeometry(0.016, 7, 6);
    scleraGeo.scale(1.22, 0.78, 0.65);
    const irisGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 8);
    irisGeo.rotateX(Math.PI / 2);
    const pupilGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.005, 7);
    pupilGeo.rotateX(Math.PI / 2);

    this.eyeScleraInst = this.createInst(
      scleraGeo,
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.25 }),
      this.capacity * 2,
      false
    );
    this.eyeIrisInst = this.createInst(
      irisGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.2 }),
      this.capacity * 2,
      false
    );
    this.eyePupilInst = this.createInst(
      pupilGeo,
      new THREE.MeshBasicMaterial({ color: '#09090b' }),
      this.capacity * 2,
      false
    );

    // 3 Nose geometries
    const noseStraight = (() => {
      const bridge = new THREE.BoxGeometry(0.022, 0.044, 0.026);
      bridge.rotateX(-0.22);
      bridge.translate(0, 0.172, 0.104);
      const tip = new THREE.BoxGeometry(0.028, 0.02, 0.026);
      tip.translate(0, 0.151, 0.11);
      return mergeGeos([bridge, tip]);
    })();
    const noseAquiline = (() => {
      const bridge = new THREE.BoxGeometry(0.024, 0.048, 0.034);
      bridge.rotateX(-0.32);
      bridge.translate(0, 0.171, 0.108);
      const tip = new THREE.BoxGeometry(0.026, 0.022, 0.032);
      tip.rotateX(0.18);
      tip.translate(0, 0.148, 0.114);
      return mergeGeos([bridge, tip]);
    })();
    const noseButton = (() => {
      const bridge = new THREE.BoxGeometry(0.024, 0.034, 0.022);
      bridge.rotateX(-0.18);
      bridge.translate(0, 0.17, 0.101);
      const tip = new THREE.SphereGeometry(0.017, 6, 5);
      tip.scale(1.15, 0.85, 0.95);
      tip.translate(0, 0.153, 0.108);
      return mergeGeos([bridge, tip]);
    })();

    this.noseInsts = [
      this.createInst(noseStraight, skinSmoothMat, this.capacity, false),
      this.createInst(noseAquiline, skinSmoothMat, this.capacity, false),
      this.createInst(noseButton, skinSmoothMat, this.capacity, false),
    ];

    // Animated Mouth/Lips (centered at origin so local Y-scale opens/closes lips cleanly)
    const mouthGeo = (() => {
      const upper = new THREE.BoxGeometry(0.044, 0.0085, 0.016);
      upper.translate(0, 0.005, 0);
      const lower = new THREE.BoxGeometry(0.04, 0.009, 0.015);
      lower.translate(0, -0.005, -0.001);
      return mergeGeos([upper, lower]);
    })();
    this.mouthInst = this.createInst(
      mouthGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
      this.capacity,
      false
    );

    // Ears (2 per LOD 0 NPC)
    const earGeo = (() => {
      const shell = new THREE.CylinderGeometry(0.016, 0.014, 0.014, 6);
      shell.rotateZ(Math.PI / 2);
      shell.scale(1, 1.45, 0.9);
      return shell;
    })();
    this.earInst = this.createInst(earGeo, skinSmoothMat, this.capacity * 2, false);

    // Eyebrows (2 per LOD 0 NPC)
    const browGeo = new THREE.BoxGeometry(0.028, 0.0075, 0.012);
    this.browInst = this.createInst(browGeo, hairMat, this.capacity * 2, false);

    // Facial hair: [0]=full beard, [1]=mustache, [2]=goatee
    const beardGeo = (() => {
      const chin = new THREE.CylinderGeometry(0.088, 0.056, 0.095, 8);
      chin.scale(0.95, 1, 0.95);
      chin.translate(0, 0.108, 0.028);
      const jawFront = new THREE.BoxGeometry(0.115, 0.058, 0.055);
      jawFront.translate(0, 0.116, 0.068);
      return mergeGeos([chin, jawFront]);
    })();
    const mustacheGeo = (() => {
      const l = new THREE.BoxGeometry(0.028, 0.012, 0.016);
      l.rotateZ(-0.18);
      l.translate(0.013, 0.136, 0.102);
      const r = new THREE.BoxGeometry(0.028, 0.012, 0.016);
      r.rotateZ(0.18);
      r.translate(-0.013, 0.136, 0.102);
      return mergeGeos([l, r]);
    })();
    const goateeGeo = (() => {
      const chin = new THREE.BoxGeometry(0.044, 0.045, 0.032);
      chin.translate(0, 0.098, 0.084);
      const stache = new THREE.BoxGeometry(0.046, 0.011, 0.015);
      stache.translate(0, 0.136, 0.101);
      return mergeGeos([chin, stache]);
    })();
    this.facialHairInsts = [
      this.createInst(beardGeo, hairMat, this.capacity, false),
      this.createInst(mustacheGeo, hairMat, this.capacity, false),
      this.createInst(goateeGeo, hairMat, this.capacity, false),
    ];

    // --- BODY INSTANCED MESHES ---
    this.torsoInst = this.createInst(torsoGeo, clothMat(0.84), this.capacity, true);
    this.pelvisInst = this.createInst(pelvisGeo, clothMat(0.86), this.capacity, false);
    this.skirtInst = this.createInst(skirtGeo, clothMat(0.84), this.capacity, true);
    this.upperArmLInst = this.createInst(upperArmGeo, clothMat(0.84), this.capacity, false);
    this.upperArmRInst = this.createInst(upperArmGeo, clothMat(0.84), this.capacity, false);
    this.forearmLInst = this.createInst(forearmGeo, clothMat(0.78), this.capacity, false);
    this.forearmRInst = this.createInst(forearmGeo, clothMat(0.78), this.capacity, false);
    this.handLInst = this.createInst(handGeo, skinSmoothMat, this.capacity, false);
    this.handRInst = this.createInst(handGeo, skinSmoothMat, this.capacity, false);
    this.thighLInst = this.createInst(thighGeo, clothMat(0.86), this.capacity, false);
    this.thighRInst = this.createInst(thighGeo, clothMat(0.86), this.capacity, false);
    this.calfLInst = this.createInst(calfGeo, clothMat(0.86), this.capacity, false);
    this.calfRInst = this.createInst(calfGeo, clothMat(0.86), this.capacity, false);
    this.shoeLInst = this.createInst(
      shoeGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, metalness: 0.08 }),
      this.capacity,
      false
    );
    this.shoeRInst = this.createInst(
      shoeGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.52, metalness: 0.08 }),
      this.capacity,
      false
    );
    this.bagInst = this.createInst(
      bagGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.48, metalness: 0.12 }),
      this.capacity,
      false
    );
    this.caneInst = this.createInst(
      caneGeo,
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.08 }),
      this.capacity,
      false
    );

    // Contact shadow plane
    const shadowTex = createContactShadowTexture();
    this.textures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(0.72, 0.72);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    this.shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, this.capacity);
    this.shadowInst.frustumCulled = false;
    this.shadowInst.count = 0;
    this.allMeshes.push(this.shadowInst);
    this.scene.add(this.shadowInst);

    // LOD 2 Far Single-Mesh Silhouette
    const lodFarGeo = (() => {
      const legs = new THREE.CylinderGeometry(0.11, 0.09, 0.86, 6);
      legs.scale(1.1, 1, 0.72);
      legs.translate(0, 0.43, 0);
      const body = new THREE.CylinderGeometry(0.17, 0.13, 0.56, 6);
      body.scale(1.12, 1, 0.68);
      body.translate(0, 1.14, 0);
      const head = new THREE.SphereGeometry(0.105, 6, 5);
      head.translate(0, 1.56, 0);
      return mergeGeos([legs, body, head]);
    })();
    this.lodFarInst = this.createInst(lodFarGeo, clothMat(0.86), this.capacity, false);
  }

  public beginFrame() {
    this.counts.body = 0;
    this.counts.pelvis = 0;
    this.counts.skirt = 0;
    this.counts.bag = 0;
    this.counts.cane = 0;
    this.counts.heads.fill(0);
    this.counts.hairs.fill(0);
    this.counts.eyes = 0;
    this.counts.noses.fill(0);
    this.counts.mouth = 0;
    this.counts.ears = 0;
    this.counts.brows = 0;
    this.counts.facialHairs.fill(0);
    this.counts.far = 0;
  }

  public pushArticulated(
    app: NpcAppearance,
    pose: NpcPose,
    elapsed: number,
    seed: number,
    includeDetailedFace: boolean
  ) {
    const idx = this.counts.body++;
    const wb = pose.walkBlend;
    const ph = pose.gaitPhase;

    const sit = pose.sitAmount ?? 0;
    const sitHipDrop = sit * 0.39;

    // Inverted-pendulum gait kinematics + sitting + gesture/conversation offsets
    const absSin = Math.abs(Math.sin(ph));
    const bobY = (0.015 - absSin * 0.058 * wb) * (1 - sit);
    const hipRoll = Math.sin(ph) * 0.035 * wb * (1 - sit);
    const torsoTwist = -Math.sin(ph) * 0.08 * wb + pose.torsoTwistOffset;
    const torsoLean = app.hunch + 0.05 * wb + pose.torsoLeanOffset;

    const thighSwingL = Math.sin(ph) * 0.52 * wb * (1 - sit) - sit * 1.42;
    const thighSwingR = -Math.sin(ph) * 0.52 * wb * (1 - sit) - sit * 1.42;
    const kneeBendL =
      (Math.max(0, -Math.cos(ph)) * 0.68 + Math.max(0, Math.sin(ph)) * 0.14) * wb * (1 - sit) +
      sit * 1.42;
    const kneeBendR =
      (Math.max(0, Math.cos(ph)) * 0.68 + Math.max(0, -Math.sin(ph)) * 0.14) * wb * (1 - sit) +
      sit * 1.42;

    const cross = pose.crossedArms ?? 0;
    const pointR = pose.pointingR ?? 0;
    const armSwingL =
      (-Math.sin(ph) * 0.44 * wb + pose.armGestureL) * (1 - cross) + cross * -0.62;
    const armSwingR =
      ((Math.sin(ph) * 0.44 * wb + pose.armGestureR) * (1 - cross) + cross * -0.62) * (1 - pointR) +
      pointR * -1.32;
    const elbowBendL = -(
      (0.14 + Math.max(0, Math.sin(ph)) * 0.28 * wb + pose.elbowBendExtraL) * (1 - cross) +
      cross * 1.48
    );
    const elbowBendR = -(
      ((0.14 + Math.max(0, -Math.sin(ph)) * 0.28 * wb + pose.elbowBendExtraR) * (1 - cross) +
        cross * 1.48) *
        (1 - pointR) +
      pointR * 0.08
    );

    const idleBreath = Math.sin(elapsed * 1.75 + seed) * 0.011 * (1 - wb);

    // Root world transform
    _euler.set(0, pose.yaw, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(pose.x, pose.y + bobY, pose.z);
    _vecScale.set(app.widthScale, app.heightScale, app.depthScale);
    _matRoot.compose(_vecPos, _quat, _vecScale);

    // Contact shadow on ground
    _vecPos.set(pose.x, pose.y + 0.02, pose.z);
    _quat.identity();
    _vecScale.set(app.widthScale, 1, app.depthScale);
    _mat4.compose(_vecPos, _quat, _vecScale);
    this.shadowInst.setMatrixAt(idx, _mat4);

    // Pelvis / Skirt
    _euler.set(0, 0, hipRoll, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, 0.86 - sitHipDrop, 0);
    _vecScale.set(1, 1, 1);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _mat4.multiplyMatrices(_matRoot, _matLocal);
    if (app.useSkirt) {
      const si = this.counts.skirt++;
      this.skirtInst.setMatrixAt(si, _mat4);
      this.skirtInst.setColorAt(si, app.bottomColor);
    } else {
      const pi = this.counts.pelvis++;
      this.pelvisInst.setMatrixAt(pi, _mat4);
      this.pelvisInst.setColorAt(pi, app.bottomColor);
    }

    // Torso
    _euler.set(torsoLean, torsoTwist, -hipRoll * 0.6, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, 0.94 + idleBreath - sitHipDrop, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matTorso.multiplyMatrices(_matRoot, _matLocal);
    this.torsoInst.setMatrixAt(idx, _matTorso);
    this.torsoInst.setColorAt(idx, app.topColor);

    // Head base + custom face proportions
    _euler.set(pose.headPitch - torsoLean * 0.45, pose.headYaw, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, 0.48, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matHead.multiplyMatrices(_matTorso, _matLocal);

    _vecPos.set(0, 0, 0);
    _quat.identity();
    _vecScale.set(app.faceScaleX, app.faceScaleY, app.faceScaleZ);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matHeadScaled.multiplyMatrices(_matHead, _matLocal);

    const headBucket = (app.ageGroup === 'elder' ? 2 : 0) + app.headShape;
    const hi = this.counts.heads[headBucket]++;
    this.headInsts[headBucket].setMatrixAt(hi, _matHeadScaled);
    this.headInsts[headBucket].setColorAt(hi, app.skinColor);

    // Hair / Hat
    const hairBucket = app.hairStyle;
    const hai = this.counts.hairs[hairBucket]++;
    this.hairInsts[hairBucket].setMatrixAt(hai, _matHeadScaled);
    this.hairInsts[hairBucket].setColorAt(hai, app.hairColor);

    // LOD 0 Detailed 3D Facial Features
    if (includeDetailedFace) {
      const widen = pose.eyeWiden ?? 0;
      const furrow = pose.browFurrow ?? 0;
      const eyeOpenY = Math.max(
        0.12,
        1.0 - pose.blink * 0.88 + widen * 0.34 - furrow * 0.22
      );
      for (const side of [-1, 1]) {
        const ex = side * 0.036;
        const ei = this.counts.eyes++;

        // Sclera
        _quat.identity();
        _vecPos.set(ex, 0.186, 0.086);
        _vecScale.set(1, eyeOpenY, 1);
        _matLocal.compose(_vecPos, _quat, _vecScale);
        _mat4.multiplyMatrices(_matHeadScaled, _matLocal);
        this.eyeScleraInst.setMatrixAt(ei, _mat4);
        this.eyeScleraInst.setColorAt(ei, _white);

        // Iris
        _vecPos.set(ex, 0.186, 0.095);
        _matLocal.compose(_vecPos, _quat, _vecScale);
        _mat4.multiplyMatrices(_matHeadScaled, _matLocal);
        this.eyeIrisInst.setMatrixAt(ei, _mat4);
        this.eyeIrisInst.setColorAt(ei, app.irisColor);

        // Pupil
        _vecPos.set(ex, 0.186, 0.097);
        _matLocal.compose(_vecPos, _quat, _vecScale);
        _mat4.multiplyMatrices(_matHeadScaled, _matLocal);
        this.eyePupilInst.setMatrixAt(ei, _mat4);
        this.eyePupilInst.setColorAt(ei, _darkPupil);

        // Eyebrow (supports raise, surprise, and angry furrow)
        const bi = this.counts.brows++;
        _euler.set(0, 0, side * (0.06 - pose.browRaise * 0.14 + furrow * 0.36));
        _quat.setFromEuler(_euler);
        _vecPos.set(ex, 0.213 + pose.browRaise * 0.008 - furrow * 0.008, 0.094);
        _vecScale.set(1, 1, 1);
        _matLocal.compose(_vecPos, _quat, _vecScale);
        _mat4.multiplyMatrices(_matHeadScaled, _matLocal);
        this.browInst.setMatrixAt(bi, _mat4);
        this.browInst.setColorAt(bi, app.hairColor);

        // Ear
        const eari = this.counts.ears++;
        _quat.identity();
        _vecPos.set(side * 0.098, 0.174, -0.008);
        _matLocal.compose(_vecPos, _quat, _vecScale);
        _mat4.multiplyMatrices(_matHeadScaled, _matLocal);
        this.earInst.setMatrixAt(eari, _mat4);
        this.earInst.setColorAt(eari, app.skinColor);
      }

      // 3D Nose
      const ni = this.counts.noses[app.noseShape]++;
      this.noseInsts[app.noseShape].setMatrixAt(ni, _matHeadScaled);
      this.noseInsts[app.noseShape].setColorAt(ni, app.skinColor);

      // Animated Mouth / Lips
      const mi = this.counts.mouth++;
      _quat.identity();
      _vecPos.set(0, 0.122 - pose.mouthOpen * 0.004, 0.093);
      _vecScale.set(1 + pose.smileAmount * 0.18 - pose.mouthOpen * 0.12, 0.75 + pose.mouthOpen * 1.9, 1);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _mat4.multiplyMatrices(_matHeadScaled, _matLocal);
      this.mouthInst.setMatrixAt(mi, _mat4);
      this.mouthInst.setColorAt(mi, app.lipColor);

      // Facial hair (beard / mustache / goatee)
      if (app.facialHair > 0) {
        const fhBucket = app.facialHair - 1;
        const fhi = this.counts.facialHairs[fhBucket]++;
        this.facialHairInsts[fhBucket].setMatrixAt(fhi, _matHeadScaled);
        this.facialHairInsts[fhBucket].setColorAt(fhi, app.hairColor);
      }
    }

    // Reset scratch scale for limbs
    _vecScale.set(1, 1, 1);

    // Left Leg
    _euler.set(thighSwingL, 0, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0.095, 0.86 - sitHipDrop, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matHip.multiplyMatrices(_matRoot, _matLocal);
    this.thighLInst.setMatrixAt(idx, _matHip);
    this.thighLInst.setColorAt(idx, app.bottomColor);

    _euler.set(kneeBendL, 0, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, -0.415, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matKnee.multiplyMatrices(_matHip, _matLocal);
    this.calfLInst.setMatrixAt(idx, _matKnee);
    this.calfLInst.setColorAt(idx, app.useSkirt ? app.skinColor : app.bottomColor);
    this.shoeLInst.setMatrixAt(idx, _matKnee);
    this.shoeLInst.setColorAt(idx, app.shoeColor);

    // Right Leg
    _euler.set(thighSwingR, 0, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(-0.095, 0.86 - sitHipDrop, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matHip.multiplyMatrices(_matRoot, _matLocal);
    this.thighRInst.setMatrixAt(idx, _matHip);
    this.thighRInst.setColorAt(idx, app.bottomColor);

    _euler.set(kneeBendR, 0, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, -0.415, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matKnee.multiplyMatrices(_matHip, _matLocal);
    this.calfRInst.setMatrixAt(idx, _matKnee);
    this.calfRInst.setColorAt(idx, app.useSkirt ? app.skinColor : app.bottomColor);
    this.shoeRInst.setMatrixAt(idx, _matKnee);
    this.shoeRInst.setColorAt(idx, app.shoeColor);

    // Left Arm (Shoulder +0.21 X)
    const armRollL = (0.07 + pose.armOutL) * (1 - cross) - cross * 0.34;
    _euler.set(armSwingL, cross * 0.55, armRollL, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0.21, 0.43, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matShoulder.multiplyMatrices(_matTorso, _matLocal);
    this.upperArmLInst.setMatrixAt(idx, _matShoulder);
    this.upperArmLInst.setColorAt(idx, app.topColor);

    _euler.set(elbowBendL, cross * 0.65, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, -0.25, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matElbowL.multiplyMatrices(_matShoulder, _matLocal);
    this.forearmLInst.setMatrixAt(idx, _matElbowL);
    this.forearmLInst.setColorAt(idx, app.longSleeves ? app.topColor : app.skinColor);
    this.handLInst.setMatrixAt(idx, _matElbowL);
    this.handLInst.setColorAt(idx, app.skinColor);

    // Right Arm (Shoulder -0.21 X)
    const armRollR = (-0.07 - pose.armOutR) * (1 - cross) + cross * 0.34;
    _euler.set(armSwingR, -cross * 0.55, armRollR, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(-0.21, 0.43, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matShoulder.multiplyMatrices(_matTorso, _matLocal);
    this.upperArmRInst.setMatrixAt(idx, _matShoulder);
    this.upperArmRInst.setColorAt(idx, app.topColor);

    _euler.set(elbowBendR, -cross * 0.65, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(0, -0.25, 0);
    _matLocal.compose(_vecPos, _quat, _vecScale);
    _matElbowR.multiplyMatrices(_matShoulder, _matLocal);
    this.forearmRInst.setMatrixAt(idx, _matElbowR);
    this.forearmRInst.setColorAt(idx, app.longSleeves ? app.topColor : app.skinColor);
    this.handRInst.setMatrixAt(idx, _matElbowR);
    this.handRInst.setColorAt(idx, app.skinColor);

    // Bag on left hand
    if (app.hasBag) {
      const bi = this.counts.bag++;
      _quat.identity();
      _vecPos.set(0, -0.27, 0.02);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _mat4.multiplyMatrices(_matElbowL, _matLocal);
      this.bagInst.setMatrixAt(bi, _mat4);
      this.bagInst.setColorAt(bi, app.bagColor);
    }

    // Walking cane in right hand (planted toward ground)
    if (app.hasCane) {
      const ci = this.counts.cane++;
      _euler.set(-(armSwingR + elbowBendR) + pose.caneTilt, 0, 0, 'YXZ');
      _quat.setFromEuler(_euler);
      _vecPos.set(0, -0.26, 0.02);
      _matLocal.compose(_vecPos, _quat, _vecScale);
      _mat4.multiplyMatrices(_matElbowR, _matLocal);
      this.caneInst.setMatrixAt(ci, _mat4);
      this.caneInst.setColorAt(ci, app.caneColor);
    }
  }

  public pushFarSilhouette(app: NpcAppearance, pose: NpcPose) {
    const fi = this.counts.far++;
    const bob = Math.abs(Math.sin(pose.gaitPhase)) * 0.04 * pose.walkBlend;
    _euler.set(0, pose.yaw, 0, 'YXZ');
    _quat.setFromEuler(_euler);
    _vecPos.set(pose.x, pose.y + bob, pose.z);
    _vecScale.set(app.widthScale, app.heightScale, app.depthScale);
    _mat4.compose(_vecPos, _quat, _vecScale);
    this.lodFarInst.setMatrixAt(fi, _mat4);
    this.lodFarInst.setColorAt(fi, app.topColor);
  }

  public commitFrame() {
    const c = this.counts;
    this.torsoInst.count = c.body;
    this.upperArmLInst.count = c.body;
    this.upperArmRInst.count = c.body;
    this.forearmLInst.count = c.body;
    this.forearmRInst.count = c.body;
    this.handLInst.count = c.body;
    this.handRInst.count = c.body;
    this.thighLInst.count = c.body;
    this.thighRInst.count = c.body;
    this.calfLInst.count = c.body;
    this.calfRInst.count = c.body;
    this.shoeLInst.count = c.body;
    this.shoeRInst.count = c.body;
    this.shadowInst.count = c.body;
    this.pelvisInst.count = c.pelvis;
    this.skirtInst.count = c.skirt;
    this.bagInst.count = c.bag;
    this.caneInst.count = c.cane;

    for (let i = 0; i < this.headInsts.length; i++) this.headInsts[i].count = c.heads[i];
    for (let i = 0; i < this.hairInsts.length; i++) this.hairInsts[i].count = c.hairs[i];
    for (let i = 0; i < this.noseInsts.length; i++) this.noseInsts[i].count = c.noses[i];
    for (let i = 0; i < this.facialHairInsts.length; i++) {
      this.facialHairInsts[i].count = c.facialHairs[i];
    }

    this.eyeScleraInst.count = c.eyes;
    this.eyeIrisInst.count = c.eyes;
    this.eyePupilInst.count = c.eyes;
    this.mouthInst.count = c.mouth;
    this.earInst.count = c.ears;
    this.browInst.count = c.brows;
    this.lodFarInst.count = c.far;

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
