import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { PigeonState, WeaponId } from "../../shared/types.js";

// Shared low-poly materials for minimal Draw Calls & fast mobile rendering
const MAT_CACHE = new Map<string, THREE.MeshLambertMaterial>();

function mat(hex: number): THREE.MeshLambertMaterial {
  const key = String(hex);
  let m = MAT_CACHE.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: hex });
    MAT_CACHE.set(key, m);
  }
  return m;
}

const MAT_BEAK = mat(0xf59e0b);
const MAT_FEET = mat(0xe8735a);
const MAT_EYE_WHITE = mat(0xffffff);
const MAT_EYE_PUPIL = mat(0x111827);
const MAT_EYE_ANGRY = new THREE.MeshBasicMaterial({ color: 0xff2222 });
const MAT_SHADE_LENS = new THREE.MeshStandardMaterial({
  color: 0x0b0f18,
  metalness: 0.85,
  roughness: 0.15,
});
const MAT_SHADE_FRAME = mat(0xe5e7eb);
const MAT_GUN_DARK = mat(0x2d333d);
const MAT_GUN_STEEL = mat(0x6b7280);
const MAT_WOOD = mat(0x7c4a2d);
const MAT_BAZOOKA = mat(0x3f6212);
const MAT_ALERT_RED = new THREE.MeshBasicMaterial({ color: 0xef4444 });
const MAT_BINO = mat(0x1f2937);

const BODY_PALETTES = [
  { body: 0xaab4bf, wing: 0x67727f, neck: 0x3b8f7a },
  { body: 0x9aa4b2, wing: 0x5c6673, neck: 0x6e5494 },
  { body: 0xb7bcc4, wing: 0x737982, neck: 0x3f8f6f },
  { body: 0x8f98a6, wing: 0x555d69, neck: 0x5a6e96 },
];

// Shared natural vertex-color material variants for the GLB Rock Pigeon
const GLB_TINTS = [0xffffff, 0xf0f4f8, 0xe3e8f0, 0xf6efe8];
const GLB_MATERIALS = GLB_TINTS.map(
  (hex) =>
    new THREE.MeshStandardMaterial({
      color: hex,
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
    })
);

let glbTemplate: THREE.Group | null = null;
let glbClips: THREE.AnimationClip[] = [];
let glbLoadPromise: Promise<boolean> | null = null;

export function isGlbModelReady(): boolean {
  return glbTemplate !== null;
}

export function preloadPigeonModel(): Promise<boolean> {
  if (glbTemplate) return Promise.resolve(true);
  if (glbLoadPromise) return glbLoadPromise;

  const loader = new GLTFLoader();
  glbLoadPromise = new Promise<boolean>((resolve) => {
    loader.load(
      `${import.meta.env.BASE_URL}models/pigeon.glb`,
      (gltf) => {
        glbTemplate = gltf.scene;
        glbClips = gltf.animations ?? [];
        resolve(true);
      },
      undefined,
      () => {
        glbLoadPromise = null;
        resolve(false);
      }
    );
  });
  return glbLoadPromise;
}

export type GlbAnimKey = "idle" | "look" | "walk" | "peck" | "fly" | "takeoff";

export interface PigeonRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headPivot: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  sunglasses: THREE.Group;
  binoculars: THREE.Group;
  eyesNormal: THREE.Group;
  eyesAngry: THREE.Group;
  angryBadge: THREE.Mesh;
  exposedRing: THREE.Mesh;
  weapons: Record<Exclude<WeaponId, "none">, THREE.Group>;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  snapped: boolean;
  usesGlb: boolean;
  colorSeed: number;
  mixer?: THREE.AnimationMixer;
  actions?: Partial<Record<GlbAnimKey, THREE.AnimationAction>>;
  currentAnim?: GlbAnimKey;
  weaponMount?: THREE.Group;
  weaponBaseZ?: number;
}

function createRevolverMesh(): THREE.Group {
  const g = new THREE.Group();
  const barrel = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.09, 0.42),
    MAT_GUN_STEEL
  );
  barrel.position.set(0, 0.05, 0.24);
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.065, 0.14, 8),
    MAT_GUN_DARK
  );
  drum.rotation.x = Math.PI / 2;
  drum.position.set(0, 0.02, 0.08);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.09), MAT_WOOD);
  grip.position.set(0, -0.08, 0);
  grip.rotation.x = 0.25;
  g.add(barrel, drum, grip);
  return g;
}

function createShotgunMesh(): THREE.Group {
  const g = new THREE.Group();
  const barrel = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.1, 0.72),
    MAT_GUN_DARK
  );
  barrel.position.set(0, 0.05, 0.26);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.28), MAT_WOOD);
  stock.position.set(0, 0, -0.18);
  stock.rotation.x = 0.2;
  const pump = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.2), MAT_WOOD);
  pump.position.set(0, 0.01, 0.28);
  g.add(barrel, stock, pump);
  return g;
}

function createSmgMesh(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.14, 0.44),
    MAT_GUN_DARK
  );
  body.position.set(0, 0.04, 0.14);
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6),
    MAT_GUN_STEEL
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.06, 0.42);
  const mag = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.24, 0.08),
    MAT_GUN_STEEL
  );
  mag.position.set(0, -0.11, 0.16);
  mag.rotation.x = 0.22;
  g.add(body, barrel, mag);
  return g;
}

function createBazookaMesh(): THREE.Group {
  const g = new THREE.Group();
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.96, 8),
    MAT_BAZOOKA
  );
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0.08, 0.16);
  const muzzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.12, 8),
    MAT_GUN_DARK
  );
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.08, 0.6);
  const back = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.12, 0.14, 8),
    MAT_GUN_DARK
  );
  back.rotation.x = Math.PI / 2;
  back.position.set(0, 0.08, -0.32);
  const warhead = new THREE.Mesh(
    new THREE.ConeGeometry(0.095, 0.2, 8),
    mat(0xdc2626)
  );
  warhead.rotation.x = Math.PI / 2;
  warhead.position.set(0, 0.08, 0.68);
  g.add(tube, muzzle, back, warhead);
  return g;
}

function createSunglassesMesh(): THREE.Group {
  const sunglasses = new THREE.Group();
  sunglasses.visible = false;
  const lensGeo = new THREE.BoxGeometry(0.115, 0.09, 0.03);
  const lensL = new THREE.Mesh(lensGeo, MAT_SHADE_LENS);
  lensL.position.set(0.075, 0, 0.01);
  const lensR = new THREE.Mesh(lensGeo, MAT_SHADE_LENS);
  lensR.position.set(-0.075, 0, 0.01);
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.27, 0.022, 0.025),
    MAT_SHADE_FRAME
  );
  bridge.position.set(0, 0.04, 0.01);
  const armL = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.02, 0.2),
    MAT_SHADE_FRAME
  );
  armL.position.set(0.145, 0.02, -0.09);
  const armR = armL.clone();
  armR.position.x = -0.145;
  sunglasses.add(lensL, lensR, bridge, armL, armR);
  return sunglasses;
}

function createBinocularsMesh(): THREE.Group {
  const binoculars = new THREE.Group();
  binoculars.visible = false;
  [-0.068, 0.068].forEach((bx) => {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.04, 0.18, 8),
      MAT_BINO
    );
    tube.rotation.x = Math.PI / 2;
    tube.position.set(bx, 0, 0);
    binoculars.add(tube);
  });
  return binoculars;
}

function createWeaponsSet(): Record<Exclude<WeaponId, "none">, THREE.Group> {
  const weapons: Record<Exclude<WeaponId, "none">, THREE.Group> = {
    revolver: createRevolverMesh(),
    shotgun: createShotgunMesh(),
    smg: createSmgMesh(),
    bazooka: createBazookaMesh(),
  };
  Object.values(weapons).forEach((w) => {
    w.visible = false;
  });
  return weapons;
}

function createCommonIndicators(): {
  angryBadge: THREE.Mesh;
  exposedRing: THREE.Mesh;
} {
  const angryBadge = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.34, 5),
    MAT_ALERT_RED
  );
  angryBadge.rotation.x = Math.PI;
  angryBadge.position.set(0, 1.32, 0);
  angryBadge.visible = false;

  const exposedRing = new THREE.Mesh(
    new THREE.RingGeometry(0.56, 0.72, 20),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.82,
    })
  );
  exposedRing.rotation.x = -Math.PI / 2;
  exposedRing.position.set(0, 0.04, 0);
  exposedRing.visible = false;

  return { angryBadge, exposedRing };
}

function findClip(name: string): THREE.AnimationClip | undefined {
  return glbClips.find((c) => c.name === name);
}

function createGlbPigeonRig(colorSeed: number, isMobile: boolean): PigeonRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const modelRoot = cloneSkinned(glbTemplate!) as THREE.Group;
  modelRoot.scale.setScalar(1.92);
  bodyGroup.add(modelRoot);

  const sharedMat = GLB_MATERIALS[Math.abs(colorSeed) % GLB_MATERIALS.length];
  modelRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.material = sharedMat;
      mesh.castShadow = !isMobile;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
    }
  });

  const headBone = modelRoot.getObjectByName("Head") ?? modelRoot;
  const bodyBone = modelRoot.getObjectByName("Body") ?? modelRoot;

  // Sunglasses attached to Head bone so they track every bob & peck!
  const sunglasses = createSunglassesMesh();
  sunglasses.position.set(0, 0.016, 0.058);
  sunglasses.scale.set(0.36, 0.44, 0.44);
  headBone.add(sunglasses);

  // Binoculars attached to Head bone
  const binoculars = createBinocularsMesh();
  binoculars.position.set(0, 0.012, 0.098);
  binoculars.scale.setScalar(0.44);
  headBone.add(binoculars);

  // Angry glowing red eyes on Head bone
  const eyesAngry = new THREE.Group();
  eyesAngry.visible = false;
  [-0.044, 0.044].forEach((ex) => {
    const ea = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 6, 6),
      MAT_EYE_ANGRY
    );
    ea.position.set(ex, 0.018, 0.052);
    eyesAngry.add(ea);
  });
  headBone.add(eyesAngry);

  // Weapon mount attached to Body bone so guns aim steadily while wings flap
  const weaponMount = new THREE.Group();
  const weaponBaseZ = 0.065;
  weaponMount.position.set(-0.118, 0.018, weaponBaseZ);
  weaponMount.scale.setScalar(0.56);
  bodyBone.add(weaponMount);

  const weapons = createWeaponsSet();
  Object.values(weapons).forEach((w) => weaponMount.add(w));

  // Common indicators
  const { angryBadge, exposedRing } = createCommonIndicators();
  root.add(angryBadge, exposedRing);

  // Dummy placeholders for unused procedural refs
  const eyesNormal = new THREE.Group();
  const headPivot = new THREE.Group();
  const wingL = new THREE.Group();
  const wingR = new THREE.Group();
  const legL = new THREE.Mesh();
  const legR = new THREE.Mesh();

  // Skeletal animation mixer + 6 mapped clips
  const mixer = new THREE.AnimationMixer(modelRoot);
  const actions: Partial<Record<GlbAnimKey, THREE.AnimationAction>> = {};
  const clipMap: Array<[GlbAnimKey, string]> = [
    ["idle", "Idle"],
    ["look", "LookAround"],
    ["walk", "Hop"],
    ["peck", "Peck"],
    ["fly", "Fly"],
    ["takeoff", "TakeOff"],
  ];
  for (const [key, clipName] of clipMap) {
    const clip = findClip(clipName);
    if (clip) {
      const act = mixer.clipAction(clip);
      act.loop = THREE.LoopRepeat;
      actions[key] = act;
    }
  }

  const startAnim: GlbAnimKey =
    Math.abs(colorSeed) % 2 === 0 && actions.idle ? "idle" : actions.look ? "look" : "idle";
  const startAction = actions[startAnim];
  if (startAction) {
    startAction.play();
    startAction.time = (Math.abs(colorSeed) * 0.37) % Math.max(0.1, startAction.getClip().duration);
    mixer.update(0);
  }

  return {
    root,
    bodyGroup,
    headPivot,
    wingL,
    wingR,
    legL,
    legR,
    sunglasses,
    binoculars,
    eyesNormal,
    eyesAngry,
    angryBadge,
    exposedRing,
    weapons,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    targetYaw: 0,
    snapped: false,
    usesGlb: true,
    colorSeed,
    mixer,
    actions,
    currentAnim: startAnim,
    weaponMount,
    weaponBaseZ,
  };
}

export function createPigeonRig(colorSeed: number, isMobile = false): PigeonRig {
  if (glbTemplate) {
    return createGlbPigeonRig(colorSeed, isMobile);
  }

  const palette = BODY_PALETTES[Math.abs(colorSeed) % BODY_PALETTES.length];
  const mBody = mat(palette.body);
  const mWing = mat(palette.wing);
  const mNeck = mat(palette.neck);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Plump stylized low-poly torso
  const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 1), mBody);
  torso.scale.set(0.95, 0.88, 1.25);
  torso.position.set(0, 0.36, 0);
  torso.castShadow = !isMobile;
  bodyGroup.add(torso);

  // Iridescent chest/neck band
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.24, 7), mNeck);
  neck.position.set(0, 0.56, 0.12);
  neck.rotation.x = 0.25;
  neck.castShadow = !isMobile;
  bodyGroup.add(neck);

  // Tail feathers
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.34), mWing);
  tail.position.set(0, 0.31, -0.38);
  tail.rotation.x = -0.32;
  bodyGroup.add(tail);

  // Wings (left & right pivots)
  const wingGeo = new THREE.BoxGeometry(0.09, 0.22, 0.42);
  const wingL = new THREE.Group();
  wingL.position.set(0.25, 0.42, -0.02);
  const wLMesh = new THREE.Mesh(wingGeo, mWing);
  wLMesh.position.set(0.04, -0.05, -0.02);
  wingL.add(wLMesh);
  bodyGroup.add(wingL);

  const wingR = new THREE.Group();
  wingR.position.set(-0.25, 0.42, -0.02);
  const wRMesh = new THREE.Mesh(wingGeo, mWing);
  wRMesh.position.set(-0.04, -0.05, -0.02);
  wingR.add(wRMesh);
  bodyGroup.add(wingR);

  // Head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.65, 0.18);
  bodyGroup.add(headPivot);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.165, 1), mBody);
  head.position.set(0, 0.08, 0.02);
  head.castShadow = !isMobile;
  headPivot.add(head);

  // Beak (+Z is forward)
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.18, 6), MAT_BEAK);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.06, 0.21);
  headPivot.add(beak);

  // Normal eyes
  const eyesNormal = new THREE.Group();
  const eyeWGeo = new THREE.SphereGeometry(0.042, 6, 6);
  const eyePGeo = new THREE.SphereGeometry(0.024, 6, 6);
  [-0.1, 0.1].forEach((ex) => {
    const ew = new THREE.Mesh(eyeWGeo, MAT_EYE_WHITE);
    ew.position.set(ex, 0.11, 0.12);
    const ep = new THREE.Mesh(eyePGeo, MAT_EYE_PUPIL);
    ep.position.set(ex * 1.15, 0.11, 0.15);
    eyesNormal.add(ew, ep);
  });
  headPivot.add(eyesNormal);

  // Angry glowing red eyes
  const eyesAngry = new THREE.Group();
  eyesAngry.visible = false;
  [-0.1, 0.1].forEach((ex) => {
    const ea = new THREE.Mesh(new THREE.SphereGeometry(0.048, 6, 6), MAT_EYE_ANGRY);
    ea.position.set(ex, 0.11, 0.13);
    eyesAngry.add(ea);
  });
  headPivot.add(eyesAngry);

  // Black aviator sunglasses
  const sunglasses = createSunglassesMesh();
  sunglasses.position.set(0, 0.11, 0.17);
  headPivot.add(sunglasses);

  // Binoculars prop on face
  const binoculars = createBinocularsMesh();
  binoculars.position.set(0, 0.1, 0.23);
  headPivot.add(binoculars);

  // Legs
  const legGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.22, 5);
  const legL = new THREE.Mesh(legGeo, MAT_FEET);
  legL.position.set(0.1, 0.11, 0.02);
  const legR = new THREE.Mesh(legGeo, MAT_FEET);
  legR.position.set(-0.1, 0.11, 0.02);
  root.add(legL, legR);

  // Weapons anchored to right wing
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.34, 0.43, 0.14);
  bodyGroup.add(weaponMount);

  const weapons = createWeaponsSet();
  Object.values(weapons).forEach((w) => weaponMount.add(w));

  const { angryBadge, exposedRing } = createCommonIndicators();
  root.add(angryBadge, exposedRing);

  return {
    root,
    bodyGroup,
    headPivot,
    wingL,
    wingR,
    legL,
    legR,
    sunglasses,
    binoculars,
    eyesNormal,
    eyesAngry,
    angryBadge,
    exposedRing,
    weapons,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    targetYaw: 0,
    snapped: false,
    usesGlb: false,
    colorSeed,
    weaponMount,
    weaponBaseZ: 0.14,
  };
}

export interface PigeonVisualInput {
  x: number;
  y: number;
  z: number;
  yaw: number;
  state: PigeonState;
  alive: boolean;
  animPhase: number;
  weapon?: WeaponId;
  sunglasses?: boolean;
  binoculars?: boolean;
  angry?: boolean;
  exposed?: boolean;
  recoil?: number;
}

export function updatePigeonRig(
  rig: PigeonRig,
  data: PigeonVisualInput,
  dt: number,
  immediate = false
): void {
  rig.targetX = data.x;
  rig.targetY = data.y;
  rig.targetZ = data.z;
  rig.targetYaw = data.yaw;

  if (immediate || !rig.snapped) {
    rig.root.position.set(data.x, data.y, data.z);
    rig.root.rotation.y = data.yaw;
    rig.snapped = true;
  } else {
    const t = Math.min(1, dt * 16);
    rig.root.position.x += (data.x - rig.root.position.x) * t;
    rig.root.position.y += (data.y - rig.root.position.y) * t;
    rig.root.position.z += (data.z - rig.root.position.z) * t;

    let diff = data.yaw - rig.root.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    rig.root.rotation.y += diff * t;
  }

  // GLB Skeletal Animation Path
  if (rig.usesGlb && rig.mixer && rig.actions) {
    if (!data.alive || data.state === "dead") {
      rig.bodyGroup.rotation.z = Math.PI * 0.5;
      rig.bodyGroup.position.y = 0.24;
      rig.sunglasses.visible = false;
      rig.binoculars.visible = false;
      rig.eyesAngry.visible = false;
      rig.angryBadge.visible = false;
      rig.exposedRing.visible = false;
      Object.values(rig.weapons).forEach((w) => (w.visible = false));
      return;
    }

    rig.bodyGroup.rotation.z = 0;
    rig.bodyGroup.position.y = 0;

    let targetAnim: GlbAnimKey = "idle";
    let timeScale = 1.0;

    switch (data.state) {
      case "peck":
        targetAnim = "peck";
        timeScale = 1.25;
        break;
      case "walk":
        targetAnim = "walk";
        timeScale = 1.35;
        break;
      case "sprint":
        targetAnim = "fly";
        timeScale = 1.55;
        break;
      case "angry":
        targetAnim = "fly";
        timeScale = 1.8;
        break;
      case "scared":
        targetAnim = "fly";
        timeScale = 1.45;
        break;
      case "hop":
        targetAnim = "takeoff";
        timeScale = 1.4;
        break;
      default:
        targetAnim =
          Math.abs(rig.colorSeed) % 2 === 0 && rig.actions.idle
            ? "idle"
            : rig.actions.look
              ? "look"
              : "idle";
        timeScale = 1.0;
        break;
    }

    if (targetAnim !== rig.currentAnim) {
      const nextAct = rig.actions[targetAnim];
      const prevAct = rig.currentAnim ? rig.actions[rig.currentAnim] : undefined;
      if (nextAct) {
        nextAct.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).play();
        if (prevAct && prevAct !== nextAct) {
          prevAct.crossFadeTo(nextAct, 0.16, false);
        }
        rig.currentAnim = targetAnim;
      }
    } else if (rig.currentAnim) {
      rig.actions[rig.currentAnim]?.setEffectiveTimeScale(timeScale);
    }

    rig.mixer.update(dt);

    // Sunglasses, binoculars, weapons & recoil
    rig.sunglasses.visible = Boolean(data.sunglasses);
    rig.binoculars.visible = Boolean(data.binoculars);
    const wId = data.weapon ?? "none";
    const recoil = data.recoil ?? 0;
    (Object.keys(rig.weapons) as Array<Exclude<WeaponId, "none">>).forEach((k) => {
      const mesh = rig.weapons[k];
      mesh.visible = k === wId;
      if (k === wId) {
        mesh.rotation.x = -recoil * 0.32;
        mesh.position.z = -recoil * 0.08;
      }
    });

    const isAngry = Boolean(data.angry);
    rig.eyesAngry.visible = isAngry;
    rig.angryBadge.visible = isAngry;
    if (isAngry) {
      rig.angryBadge.position.y = 1.28 + Math.sin(data.animPhase * 0.9) * 0.08;
    }
    rig.exposedRing.visible = Boolean(data.exposed);
    return;
  }

  // Fallback Procedural Animation Path
  if (!data.alive || data.state === "dead") {
    rig.bodyGroup.rotation.z = Math.PI * 0.5;
    rig.bodyGroup.position.y = -0.14;
    rig.sunglasses.visible = false;
    rig.binoculars.visible = false;
    rig.angryBadge.visible = false;
    rig.exposedRing.visible = false;
    Object.values(rig.weapons).forEach((w) => (w.visible = false));
    return;
  }

  rig.bodyGroup.rotation.z = 0;
  rig.bodyGroup.position.y = 0;

  const p = data.animPhase;
  rig.headPivot.rotation.set(0, 0, 0);
  rig.wingL.rotation.set(0, 0, 0);
  rig.wingR.rotation.set(0, 0, 0);
  rig.legL.rotation.x = 0;
  rig.legR.rotation.x = 0;

  if (data.state === "peck") {
    const dip = Math.max(0, Math.sin(p * 1.4));
    rig.headPivot.rotation.x = 0.55 + dip * 0.85;
    rig.bodyGroup.rotation.x = 0.24 + dip * 0.14;
  } else if (data.state === "walk") {
    rig.bodyGroup.rotation.x = 0.04;
    rig.headPivot.rotation.x = Math.sin(p * 2) * 0.16;
    rig.headPivot.position.z = 0.18 + Math.sin(p * 2) * 0.03;
    rig.legL.rotation.x = Math.sin(p) * 0.65;
    rig.legR.rotation.x = -Math.sin(p) * 0.65;
  } else if (
    data.state === "sprint" ||
    data.state === "scared" ||
    data.state === "angry"
  ) {
    rig.bodyGroup.rotation.x = 0.12;
    rig.legL.rotation.x = Math.sin(p) * 0.95;
    rig.legR.rotation.x = -Math.sin(p) * 0.95;
    const flap = Math.abs(Math.sin(p * 1.25)) * 1.15;
    rig.wingL.rotation.z = flap;
    rig.wingR.rotation.z = -flap;
  } else if (data.state === "hop") {
    rig.bodyGroup.rotation.x = -0.1;
    const flap = Math.abs(Math.sin(p * 1.5)) * 1.25;
    rig.wingL.rotation.z = flap;
    rig.wingR.rotation.z = -flap;
  } else {
    rig.bodyGroup.rotation.x = 0;
    rig.headPivot.rotation.y = Math.sin(p * 0.8) * 0.22;
    rig.headPivot.position.z = 0.18;
  }

  rig.sunglasses.visible = Boolean(data.sunglasses);
  rig.binoculars.visible = Boolean(data.binoculars);
  const wId = data.weapon ?? "none";
  const recoil = data.recoil ?? 0;
  (Object.keys(rig.weapons) as Array<Exclude<WeaponId, "none">>).forEach((k) => {
    const mesh = rig.weapons[k];
    mesh.visible = k === wId;
    if (k === wId) {
      mesh.rotation.x = -recoil * 0.35;
      mesh.position.z = -recoil * 0.08;
    }
  });

  const isAngry = Boolean(data.angry);
  rig.eyesNormal.visible = !isAngry;
  rig.eyesAngry.visible = isAngry;
  rig.angryBadge.visible = isAngry;
  if (isAngry) {
    rig.angryBadge.position.y = 1.28 + Math.sin(p * 0.9) * 0.08;
  }

  rig.exposedRing.visible = Boolean(data.exposed);
}
