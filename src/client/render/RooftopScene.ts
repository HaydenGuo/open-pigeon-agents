import * as THREE from "three";
import { ARENA_HALF_SIZE, ARENA_SIZE } from "../../shared/constants.js";
import {
  STATIC_OBSTACLES,
  WATER_TOWER_CENTER,
  createInitialBreadcrumbs,
  createInitialChimneys,
  getActiveBoxes,
  raycastBoxes,
} from "../../shared/map.js";
import type {
  ChimneyState,
  GameEvent,
  MatchSnapshot,
} from "../../shared/types.js";
import {
  type PigeonRig,
  createPigeonRig,
  updatePigeonRig,
} from "./PigeonMesh.js";

function makeCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatX = 1,
  repeatY = 1,
  size = 128
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  vrx: number;
  vry: number;
  ttl: number;
  maxTtl: number;
  kind: "feather" | "brick" | "smoke";
}

interface Tracer {
  line: THREE.Line;
  ttl: number;
  maxTtl: number;
}

interface ExplosionSphere {
  mesh: THREE.Mesh;
  ttl: number;
  maxTtl: number;
  maxRadius: number;
}

export class RooftopScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private agentRigs = new Map<string, PigeonRig>();
  private civilianRigs = new Map<string, PigeonRig>();
  private chimneyMeshes = new Map<string, THREE.Group>();
  private crumbMeshes = new Map<string, THREE.Group>();
  private rocketMeshes = new Map<string, THREE.Mesh>();
  private radarRings = new Map<string, THREE.Mesh>();
  private clouds: THREE.Group[] = [];

  private particles: Particle[] = [];
  private tracers: Tracer[] = [];
  private explosions: ExplosionSphere[] = [];

  private featherGeo = new THREE.PlaneGeometry(0.18, 0.09);
  private brickGeo = new THREE.BoxGeometry(0.28, 0.16, 0.22);
  private smokeGeo = new THREE.SphereGeometry(0.26, 6, 6);
  private rocketGeo = new THREE.ConeGeometry(0.14, 0.56, 7);
  private rocketMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  private expGeo = new THREE.SphereGeometry(1, 12, 10);

  private discoGroup = new THREE.Group();
  private discoLights: THREE.PointLight[] = [];
  private discoMode = false;
  private skyDayColor = new THREE.Color(0x87c4f0);
  private skyDiscoColor = new THREE.Color(0x1f1938);
  private fogDayColor = new THREE.Color(0xbce0f7);
  private fogDiscoColor = new THREE.Color(0x2a1f4b);

  private hemiLight: THREE.HemisphereLight;
  private dirLight: THREE.DirectionalLight;

  private shakeMag = 0;
  private elapsed = 0;
  private isMobile: boolean;

  constructor(canvas: HTMLCanvasElement, isMobile: boolean) {
    this.isMobile = isMobile;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isMobile,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2)
    );
    this.renderer.shadowMap.enabled = !isMobile;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.background = this.skyDayColor.clone();
    this.scene.fog = new THREE.Fog(this.fogDayColor.getHex(), 48, 125);

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.2,
      200
    );

    // Warm sunlit lighting
    this.hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x998c7a, 0.95);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff4df, 1.35);
    this.dirLight.position.set(28, 42, 22);
    if (!isMobile) {
      this.dirLight.castShadow = true;
      this.dirLight.shadow.mapSize.set(1024, 1024);
      this.dirLight.shadow.camera.near = 5;
      this.dirLight.shadow.camera.far = 110;
      const s = 30;
      this.dirLight.shadow.camera.left = -s;
      this.dirLight.shadow.camera.right = s;
      this.dirLight.shadow.camera.top = s;
      this.dirLight.shadow.camera.bottom = -s;
      this.dirLight.shadow.bias = -0.0005;
    }
    this.scene.add(this.dirLight);

    this.buildArena();
    this.buildCitySkyline();
    this.buildClouds();
    this.buildDiscoRig();

    this.resize();
  }

  private buildArena(): void {
    // Rooftop concrete tiles
    const floorTex = makeCanvasTexture(
      (ctx, sz) => {
        ctx.fillStyle = "#c8c2b6";
        ctx.fillRect(0, 0, sz, sz);
        ctx.fillStyle = "#bfb8aa";
        ctx.fillRect(0, 0, sz / 2, sz / 2);
        ctx.fillRect(sz / 2, sz / 2, sz / 2, sz / 2);
        ctx.strokeStyle = "#aba394";
        ctx.lineWidth = 3;
        ctx.strokeRect(0, 0, sz, sz);
        ctx.beginPath();
        ctx.moveTo(sz / 2, 0);
        ctx.lineTo(sz / 2, sz);
        ctx.moveTo(0, sz / 2);
        ctx.lineTo(sz, sz / 2);
        ctx.stroke();
        // Subtle gravel specks
        for (let i = 0; i < 65; i++) {
          ctx.fillStyle = i % 2 === 0 ? "#b2aa9c" : "#d6d0c4";
          ctx.fillRect(
            Math.random() * sz,
            Math.random() * sz,
            2 + Math.random() * 2,
            2 + Math.random() * 2
          );
        }
      },
      12,
      12
    );

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA_SIZE + 2, 18, ARENA_SIZE + 2),
      [
        new THREE.MeshLambertMaterial({ color: 0x8d5b4c }),
        new THREE.MeshLambertMaterial({ color: 0x8d5b4c }),
        new THREE.MeshLambertMaterial({ map: floorTex }),
        new THREE.MeshLambertMaterial({ color: 0x5d433b }),
        new THREE.MeshLambertMaterial({ color: 0x7b4c3f }),
        new THREE.MeshLambertMaterial({ color: 0x7b4c3f }),
      ]
    );
    floor.position.set(0, -9, 0);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Subtle painted roof square lines for orientation
    const trimMat = new THREE.MeshBasicMaterial({ color: 0xdfd6c3 });
    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(4.6, 4.82, 32),
      trimMat
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.015;
    this.scene.add(innerRing);

    // Brick texture for parapets and chimneys
    const brickTex = makeCanvasTexture(
      (ctx, sz) => {
        ctx.fillStyle = "#b05842";
        ctx.fillRect(0, 0, sz, sz);
        ctx.fillStyle = "#d9cfc2";
        const rows = 4;
        const rowH = sz / rows;
        for (let r = 0; r < rows; r++) {
          ctx.fillRect(0, r * rowH, sz, 4);
          const offset = r % 2 === 0 ? 0 : sz / 4;
          ctx.fillRect(offset, r * rowH, 4, rowH);
          ctx.fillRect((offset + sz / 2) % sz, r * rowH, 4, rowH);
        }
        ctx.fillStyle = "#9c4b37";
        ctx.fillRect(10, 12, 34, 16);
        ctx.fillRect(72, 46, 36, 16);
      },
      2,
      2
    );
    const brickMat = new THREE.MeshLambertMaterial({ map: brickTex });
    const capMat = new THREE.MeshLambertMaterial({ color: 0xdad4c8 });
    const metalMat = new THREE.MeshLambertMaterial({ color: 0x8d99a6 });
    const metalDark = new THREE.MeshLambertMaterial({ color: 0x4b5563 });
    const deckMat = new THREE.MeshLambertMaterial({ color: 0x6b8299 });
    const skylightGlass = new THREE.MeshStandardMaterial({
      color: 0x90d5f7,
      roughness: 0.25,
      metalness: 0.35,
    });
    const legMat = new THREE.MeshLambertMaterial({ color: 0x5c4636 });

    for (const b of STATIC_OBSTACLES) {
      if (b.kind === "parapet") {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(b.width, b.height, b.depth),
          brickMat
        );
        mesh.position.set(b.x, b.y + b.height / 2, b.z);
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        this.scene.add(mesh);

        // Stone parapet coping cap
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(b.width + 0.14, 0.16, b.depth + 0.16),
          capMat
        );
        cap.position.set(b.x, b.y + b.height + 0.06, b.z);
        this.scene.add(cap);
      } else if (b.kind === "hvac") {
        const g = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(b.width, b.height, b.depth),
          metalMat
        );
        body.position.set(b.x, b.height / 2, b.z);
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);

        // Fan vent circles on top
        [-0.75, 0.75].forEach((ox) => {
          const fan = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 0.55, 0.08, 12),
            metalDark
          );
          fan.position.set(b.x + ox, b.height + 0.02, b.z);
          g.add(fan);
        });
        this.scene.add(g);
      } else if (b.kind === "platform") {
        const g = new THREE.Group();
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(b.width, b.height, b.depth),
          deckMat
        );
        base.position.set(b.x, b.height / 2, b.z);
        base.castShadow = true;
        base.receiveShadow = true;
        g.add(base);

        // Skylight glass panels on top
        [-1.5, 1.5].forEach((oz) => {
          const pane = new THREE.Mesh(
            new THREE.BoxGeometry(b.width - 1.1, 0.06, 2.0),
            skylightGlass
          );
          pane.position.set(b.x, b.height + 0.02, b.z + oz);
          g.add(pane);
        });
        this.scene.add(g);
      } else if (b.kind === "watertower_leg") {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(b.width, b.height, b.depth),
          legMat
        );
        leg.position.set(b.x, b.height / 2, b.z);
        leg.castShadow = true;
        this.scene.add(leg);
      }
    }

    // Elevated water tower tank
    const tankGroup = new THREE.Group();
    tankGroup.position.set(WATER_TOWER_CENTER.x, 4.8, WATER_TOWER_CENTER.z);
    const plat = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.35, 4.4),
      legMat
    );
    tankGroup.add(plat);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.1, 3.6, 12),
      new THREE.MeshLambertMaterial({ color: 0xa47148 })
    );
    barrel.position.y = 1.95;
    barrel.castShadow = true;
    tankGroup.add(barrel);
    // Steel hoops
    [0.9, 2.0, 3.1].forEach((hy) => {
      const hoop = new THREE.Mesh(
        new THREE.TorusGeometry(2.13, 0.06, 6, 18),
        metalDark
      );
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      tankGroup.add(hoop);
    });
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(2.35, 1.8, 12),
      new THREE.MeshLambertMaterial({ color: 0x52606d })
    );
    cone.position.y = 4.65;
    cone.castShadow = true;
    tankGroup.add(cone);
    this.scene.add(tankGroup);

    // 8 Destructible brick chimneys
    const chimneys = createInitialChimneys();
    for (const ch of chimneys) {
      const cg = new THREE.Group();
      cg.position.set(ch.x, 0, ch.z);
      const col = new THREE.Mesh(
        new THREE.BoxGeometry(ch.width, ch.height, ch.depth),
        brickMat
      );
      col.position.y = ch.height / 2;
      col.castShadow = true;
      col.receiveShadow = true;
      cg.add(col);
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(ch.width + 0.32, 0.28, ch.depth + 0.32),
        capMat
      );
      cap.position.y = ch.height + 0.14;
      cg.add(cap);
      const flue = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.5, 0.65, 8),
        new THREE.MeshLambertMaterial({ color: 0x8f5d47 })
      );
      flue.position.y = ch.height + 0.55;
      cg.add(flue);
      this.scene.add(cg);
      this.chimneyMeshes.set(ch.id, cg);
    }

    // 14 Golden breadcrumb piles
    const crumbs = createInitialBreadcrumbs();
    const crumbMat = new THREE.MeshLambertMaterial({
      color: 0xf5c542,
      emissive: 0x705000,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xffe27a,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    for (const c of crumbs) {
      const g = new THREE.Group();
      g.position.set(c.x, 0, c.z);
      for (let i = 0; i < 4; i++) {
        const dot = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), crumbMat);
        const ang = (i / 4) * Math.PI * 2;
        dot.position.set(Math.cos(ang) * 0.24, 0.08, Math.sin(ang) * 0.24);
        g.add(dot);
      }
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.52, 16), glowMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.025;
      g.add(halo);
      this.scene.add(g);
      this.crumbMeshes.set(c.id, g);
    }
  }

  private buildCitySkyline(): void {
    const colors = [0x90a4b8, 0xa8b8c8, 0xc2b6a8, 0x7c90a4, 0xd4c7b4, 0x869bad];
    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
      const dist = 48 + Math.random() * 28;
      const w = 9 + Math.random() * 12;
      const d = 9 + Math.random() * 12;
      const h = 24 + Math.random() * 44;
      const topY = -2 - Math.random() * 14;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshLambertMaterial({ color: colors[i % colors.length] })
      );
      b.position.set(
        Math.cos(angle) * dist,
        topY - h / 2 + Math.random() * 16,
        Math.sin(angle) * dist
      );
      this.scene.add(b);
    }
  }

  private buildClouds(): void {
    const cMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    });
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      for (let j = 0; j < 3; j++) {
        const puff = new THREE.Mesh(
          new THREE.IcosahedronGeometry(2.6 + Math.random() * 1.6, 1),
          cMat
        );
        puff.scale.set(1.5, 0.55, 1);
        puff.position.set((j - 1) * 3.0, Math.random() * 0.6, Math.random() * 1.1);
        g.add(puff);
      }
      g.position.set(
        (Math.random() - 0.5) * 110,
        24 + Math.random() * 12,
        (Math.random() - 0.5) * 110
      );
      this.clouds.push(g);
      this.scene.add(g);
    }
  }

  private buildDiscoRig(): void {
    this.discoGroup.visible = false;
    const palette = [0xff3b9a, 0x3bfff0, 0xffe43b];
    palette.forEach((col) => {
      const pl = new THREE.PointLight(col, 6, 36);
      pl.position.set(0, 8, 0);
      this.discoLights.push(pl);
      this.discoGroup.add(pl);
    });
    this.scene.add(this.discoGroup);
  }

  setDiscoMode(enabled: boolean): void {
    this.discoMode = enabled;
    this.discoGroup.visible = enabled;
    if (enabled) {
      this.scene.background = this.skyDiscoColor.clone();
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(this.fogDiscoColor);
      }
      this.hemiLight.intensity = 0.45;
      this.dirLight.intensity = 0.4;
    } else {
      this.scene.background = this.skyDayColor.clone();
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.copy(this.fogDayColor);
      }
      this.hemiLight.intensity = 0.95;
      this.dirLight.intensity = 1.35;
    }
  }

  resize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  rebuildPigeonRigs(): void {
    for (const [id, rig] of this.agentRigs.entries()) {
      if (!rig.usesGlb) {
        this.scene.remove(rig.root);
        this.agentRigs.delete(id);
      }
    }
    for (const [id, rig] of this.civilianRigs.entries()) {
      if (!rig.usesGlb) {
        this.scene.remove(rig.root);
        this.civilianRigs.delete(id);
      }
    }
  }

  clearEntities(): void {
    for (const r of this.agentRigs.values()) this.scene.remove(r.root);
    for (const r of this.civilianRigs.values()) this.scene.remove(r.root);
    for (const m of this.rocketMeshes.values()) this.scene.remove(m);
    for (const r of this.radarRings.values()) this.scene.remove(r);
    this.agentRigs.clear();
    this.civilianRigs.clear();
    this.rocketMeshes.clear();
    this.radarRings.clear();
    this.chimneyMeshes.forEach((g) => (g.visible = true));
    this.crumbMeshes.forEach((g) => (g.visible = true));
  }

  syncSnapshot(
    snap: MatchSnapshot,
    localPlayerId: string | null,
    dt: number,
    immediate = false
  ): void {
    if (snap.discoMode !== this.discoMode) {
      this.setDiscoMode(snap.discoMode);
    }

    // Chimneys
    for (const ch of snap.chimneys) {
      const m = this.chimneyMeshes.get(ch.id);
      if (m) m.visible = ch.intact;
    }

    // Breadcrumbs
    for (const c of snap.breadcrumbs) {
      const m = this.crumbMeshes.get(c.id);
      if (m) {
        m.visible = c.active;
        if (c.active) {
          m.rotation.y += dt * 0.8;
        }
      }
    }

    // Agents
    for (const a of snap.agents) {
      let rig = this.agentRigs.get(a.id);
      if (!rig) {
        rig = createPigeonRig(a.colorSeed, this.isMobile);
        this.agentRigs.set(a.id, rig);
        this.scene.add(rig.root);
      }
      updatePigeonRig(
        rig,
        {
          x: a.x,
          y: a.y,
          z: a.z,
          yaw: a.yaw,
          state: a.state,
          alive: a.alive,
          animPhase: a.animPhase,
          weapon: a.weapon,
          sunglasses: a.sunglasses,
          binoculars: a.binoculars,
          angry: a.angryActive,
          exposed: a.exposed && a.id !== localPlayerId,
          recoil: a.recoil,
        },
        dt,
        immediate
      );

      // Radar pulse ring during endgame intel ping
      const showRadar = a.alive && a.radarReveal && a.id !== localPlayerId;
      let rMesh = this.radarRings.get(a.id);
      if (showRadar) {
        if (!rMesh) {
          rMesh = new THREE.Mesh(
            new THREE.RingGeometry(1.1, 1.45, 24),
            new THREE.MeshBasicMaterial({
              color: 0x38bdf8,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.78,
            })
          );
          rMesh.rotation.x = -Math.PI / 2;
          this.radarRings.set(a.id, rMesh);
          this.scene.add(rMesh);
        }
        rMesh.visible = true;
        const pulse = 1 + Math.sin(this.elapsed * 9) * 0.25;
        rMesh.scale.set(pulse, pulse, 1);
        rMesh.position.set(a.x, a.y + 0.08, a.z);
      } else if (rMesh) {
        rMesh.visible = false;
      }
    }

    // Civilians
    if (snap.civilians) {
      for (const c of snap.civilians) {
        let rig = this.civilianRigs.get(c.id);
        if (!rig) {
          rig = createPigeonRig(c.colorSeed, this.isMobile);
          this.civilianRigs.set(c.id, rig);
          this.scene.add(rig.root);
        }
        updatePigeonRig(
          rig,
          {
            x: c.x,
            y: c.y,
            z: c.z,
            yaw: c.yaw,
            state: c.state,
            alive: c.alive,
            animPhase: c.animPhase,
            angry: c.angry,
          },
          dt,
          immediate
        );
      }
    }

    // Rockets
    const activeIds = new Set<string>();
    for (const r of snap.rockets) {
      activeIds.add(r.id);
      let m = this.rocketMeshes.get(r.id);
      if (!m) {
        m = new THREE.Mesh(this.rocketGeo, this.rocketMat);
        this.rocketMeshes.set(r.id, m);
        this.scene.add(m);
      }
      m.position.set(r.x, r.y, r.z);
      const dir = new THREE.Vector3(r.vx, r.vy, r.vz).normalize();
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      // Light smoke trail
      if (Math.random() < 0.65) {
        this.spawnSmoke(r.x, r.y, r.z);
      }
    }
    for (const [id, m] of this.rocketMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(m);
        this.rocketMeshes.delete(id);
      }
    }
  }

  applyEvent(ev: GameEvent, localPos: THREE.Vector3): void {
    if (ev.type === "shot") {
      this.spawnTracer(ev.ox, ev.oy, ev.oz, ev.tx, ev.ty, ev.tz);
      if (ev.weapon === "bazooka") {
        const d = localPos.distanceTo(new THREE.Vector3(ev.ox, ev.oy, ev.oz));
        if (d < 12) this.shakeMag = Math.max(this.shakeMag, 0.25);
      }
    } else if (ev.type === "feather_burst") {
      this.spawnFeathers(ev.x, ev.y, ev.z, this.isMobile ? Math.min(10, ev.count) : ev.count);
    } else if (ev.type === "chimney_destroyed") {
      this.spawnBricks(ev.x, ev.y, ev.z, this.isMobile ? 12 : 18);
      this.shakeMag = Math.max(this.shakeMag, 0.55);
    } else if (ev.type === "explosion") {
      this.spawnExplosion(ev.x, ev.y, ev.z, ev.radius);
      const d = localPos.distanceTo(new THREE.Vector3(ev.x, ev.y, ev.z));
      if (d < 20) {
        this.shakeMag = Math.max(this.shakeMag, Math.max(0.18, (1 - d / 20) * 0.8));
      }
    }
  }

  private spawnTracer(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number
  ): void {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ox, oy, oz),
      new THREE.Vector3(tx, ty, tz),
    ]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffec99,
      transparent: true,
      opacity: 0.9,
    });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.tracers.push({ line, ttl: 0.1, maxTtl: 0.1 });
  }

  private spawnFeathers(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        this.featherGeo,
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xf3f4f6 : 0x9ca3af,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.95,
        })
      );
      m.position.set(x, y, z);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 6,
        vy: 2 + Math.random() * 4,
        vz: (Math.random() - 0.5) * 6,
        vrx: (Math.random() - 0.5) * 10,
        vry: (Math.random() - 0.5) * 10,
        ttl: 1.1 + Math.random() * 0.7,
        maxTtl: 1.8,
        kind: "feather",
      });
    }
  }

  private spawnBricks(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        this.brickGeo,
        new THREE.MeshLambertMaterial({
          color: i % 2 === 0 ? 0xb05842 : 0x8f4634,
        })
      );
      m.position.set(
        x + (Math.random() - 0.5) * 1.4,
        y + (Math.random() - 0.5) * 2.0,
        z + (Math.random() - 0.5) * 1.4
      );
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 12,
        vy: 5 + Math.random() * 8,
        vz: (Math.random() - 0.5) * 12,
        vrx: (Math.random() - 0.5) * 12,
        vry: (Math.random() - 0.5) * 12,
        ttl: 1.8 + Math.random() * 0.8,
        maxTtl: 2.6,
        kind: "brick",
      });
    }
  }

  private spawnSmoke(x: number, y: number, z: number): void {
    if (this.particles.length > 90) return;
    const m = new THREE.Mesh(
      this.smokeGeo,
      new THREE.MeshBasicMaterial({
        color: 0xe5e7eb,
        transparent: true,
        opacity: 0.65,
      })
    );
    m.position.set(x, y, z);
    this.scene.add(m);
    this.particles.push({
      mesh: m,
      vx: (Math.random() - 0.5) * 0.6,
      vy: 0.6,
      vz: (Math.random() - 0.5) * 0.6,
      vrx: 0,
      vry: 0,
      ttl: 0.45,
      maxTtl: 0.45,
      kind: "smoke",
    });
  }

  private spawnExplosion(x: number, y: number, z: number, radius: number): void {
    const m = new THREE.Mesh(
      this.expGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff8c1a,
        transparent: true,
        opacity: 0.85,
      })
    );
    m.position.set(x, y, z);
    m.scale.setScalar(0.3);
    this.scene.add(m);
    this.explosions.push({ mesh: m, ttl: 0.42, maxTtl: 0.42, maxRadius: radius * 0.95 });
  }

  updateCameraOrbitMenu(dt: number): void {
    this.elapsed += dt;
    const ang = this.elapsed * 0.14;
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      Math.cos(ang) * 24,
      11.5 + Math.sin(ang * 0.7) * 1.5,
      Math.sin(ang) * 24
    );
    this.camera.lookAt(0, 1.1, 0);
    this.updateAmbientEffects(dt);
  }

  updateCameraFollow(
    targetX: number,
    targetY: number,
    targetZ: number,
    yaw: number,
    pitch: number,
    binoculars: boolean,
    chimneys: ChimneyState[],
    dt: number
  ): void {
    this.elapsed += dt;
    const targetFov = binoculars ? 18 : 62;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
      this.camera.updateProjectionMatrix();
    }

    const headX = targetX;
    const headY = targetY + (binoculars ? 0.82 : 1.05);
    const headZ = targetZ;

    // Look vector matches agent forward (+sin(yaw), +cos(yaw))
    const cp = Math.cos(pitch);
    const forwardX = Math.sin(yaw) * cp;
    const forwardY = Math.sin(pitch);
    const forwardZ = Math.cos(yaw) * cp;

    const desiredDist = binoculars ? 0.45 : 4.6;
    let camDist = desiredDist;

    if (!binoculars) {
      const boxes = getActiveBoxes(chimneys);
      const backHit = raycastBoxes(
        headX,
        headY,
        headZ,
        -forwardX,
        -forwardY + 0.18,
        -forwardZ,
        desiredDist,
        boxes
      );
      if (backHit) {
        camDist = Math.max(1.1, backHit.distance - 0.35);
      }
    }

    let camX = headX - forwardX * camDist;
    let camY = Math.max(0.65, headY - forwardY * camDist + (binoculars ? 0 : 0.72));
    let camZ = headZ - forwardZ * camDist;

    // Clamp slightly inside rooftop perimeter
    camX = Math.max(-ARENA_HALF_SIZE + 0.4, Math.min(ARENA_HALF_SIZE - 0.4, camX));
    camZ = Math.max(-ARENA_HALF_SIZE + 0.4, Math.min(ARENA_HALF_SIZE - 0.4, camZ));

    // Apply subtle camera shake
    if (this.shakeMag > 0.01) {
      camX += (Math.random() - 0.5) * this.shakeMag;
      camY += (Math.random() - 0.5) * this.shakeMag;
      this.shakeMag = Math.max(0, this.shakeMag - dt * 2.2);
    }

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(
      headX + forwardX * 22,
      headY + forwardY * 22,
      headZ + forwardZ * 22
    );

    this.updateAmbientEffects(dt);
  }

  private updateAmbientEffects(dt: number): void {
    // Drift clouds slowly
    for (const c of this.clouds) {
      c.position.x += dt * 1.1;
      if (c.position.x > 65) c.position.x = -65;
    }

    // Disco lights orbit
    if (this.discoMode) {
      this.discoLights.forEach((pl, i) => {
        const a = this.elapsed * 2.6 + (i / 3) * Math.PI * 2;
        pl.position.set(Math.cos(a) * 11, 7 + Math.sin(a * 1.5) * 2, Math.sin(a) * 11);
      });
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === "feather") {
        p.vy -= 2.8 * dt;
        p.vx *= 0.96;
        p.vz *= 0.96;
        p.mesh.position.x += p.vx * dt + Math.sin(this.elapsed * 8 + i) * dt * 0.6;
        p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += p.vrx * dt;
        p.mesh.rotation.y += p.vry * dt;
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, p.ttl / 0.6);
      } else if (p.kind === "brick") {
        p.vy -= 22 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        if (p.mesh.position.y < 0.09) {
          p.mesh.position.y = 0.09;
          p.vy *= -0.35;
          p.vx *= 0.72;
          p.vz *= 0.72;
        }
        p.mesh.rotation.x += p.vrx * dt;
        p.mesh.rotation.y += p.vry * dt;
      } else {
        p.mesh.position.y += p.vy * dt;
        p.mesh.scale.addScalar(dt * 1.4);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity =
          (p.ttl / p.maxTtl) * 0.6;
      }
    }

    // Update tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.ttl -= dt;
      if (t.ttl <= 0) {
        this.scene.remove(t.line);
        t.line.geometry.dispose();
        (t.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (t.line.material as THREE.LineBasicMaterial).opacity = t.ttl / t.maxTtl;
      }
    }

    // Update explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const e = this.explosions[i];
      e.ttl -= dt;
      if (e.ttl <= 0) {
        this.scene.remove(e.mesh);
        (e.mesh.material as THREE.Material).dispose();
        this.explosions.splice(i, 1);
      } else {
        const prog = 1 - e.ttl / e.maxTtl;
        e.mesh.scale.setScalar(0.3 + prog * e.maxRadius);
        const mat = e.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - prog) * 0.85;
        mat.color.setHex(prog < 0.35 ? 0xffe066 : 0xf97316);
      }
    }
  }

  getAgentRigPosition(id: string): THREE.Vector3 | null {
    const r = this.agentRigs.get(id);
    return r ? r.root.position.clone() : null;
  }

  setLocalAgentVisible(id: string | null, visible: boolean): void {
    if (!id) return;
    const r = this.agentRigs.get(id);
    if (r) r.root.visible = visible;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
