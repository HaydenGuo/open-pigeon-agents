import * as THREE from "three";
import {
  DEFAULT_SOLO_CONFIG,
  PIGEON_EYE_HEIGHT,
  WEAPON_ORDER,
} from "../../shared/constants.js";
import { createInitialChimneys } from "../../shared/map.js";
import { GameSimulation } from "../../shared/simulation.js";
import type {
  BotDifficulty,
  GameEvent,
  LobbyState,
  MatchRankingEntry,
  MatchSnapshot,
  PlayerInput,
  RoomConfig,
  WeaponId,
} from "../../shared/types.js";
import { SoundEngine } from "../audio/SoundEngine.js";
import { InputController } from "../input/InputController.js";
import { NetworkClient } from "../net/NetworkClient.js";
import { preloadPigeonModel } from "../render/PigeonMesh.js";
import { RooftopScene } from "../render/RooftopScene.js";
import { I18N, type Lang } from "../ui/i18n.js";

type Screen = "home" | "lobby" | "playing" | "ended";

export class GameClient {
  private uiRoot: HTMLElement;
  private rooftop: RooftopScene;
  private input: InputController;
  private sound = new SoundEngine();
  private net: NetworkClient;

  private lang: Lang = "en";
  private screen: Screen = "home";
  private paused = false;
  private mode: "menu" | "solo" | "online" = "menu";

  private soloConfig: RoomConfig = { ...DEFAULT_SOLO_CONFIG };
  private sim: GameSimulation | null = null;
  private menuSim: GameSimulation;
  private lastSnapshot: MatchSnapshot | null = null;
  private localId: string | null = null;
  private lobby: LobbyState | null = null;
  private endData: {
    winnerId: string | null;
    winnerName: string | null;
    rankings: MatchRankingEntry[];
  } | null = null;

  private playerName = "Agent Coo";
  private errorMsg = "";
  private joinCode = "";
  private inputSeq = 0;
  private netSendAccum = 0;
  private lastFrameTime = performance.now();
  private killfeed: Array<{ text: string; ttl: number }> = [];
  private toastText = "";
  private toastTtl = 0;
  private hitmarkerTtl = 0;
  private damageFlash = 0;
  private wasAlive = true;
  private emptyWarnCooldown = 0;
  private rafId = 0;

  // Active playtime telemetry (forwarded to parent wiki page when embedded)
  private playSessionId = "";
  private playActiveSec = 0;
  private playEndedReported = false;
  private playMilestonesHit = new Set<number>();
  private playTickSyncAccum = 0;
  private playLastTickMs = 0;
  private playIntervalId: number | null = null;
  private playMode: "solo" | "online" = "solo";

  // Cached HUD DOM nodes for 60fps updates without full re-renders
  private hudAliveEl: HTMLElement | null = null;
  private hudTimerEl: HTMLElement | null = null;
  private hudKillsEl: HTMLElement | null = null;
  private hudHpFill: HTMLElement | null = null;
  private hudStatusEl: HTMLElement | null = null;
  private hudKillfeedEl: HTMLElement | null = null;
  private hudToastEl: HTMLElement | null = null;
  private hudCrosshairEl: HTMLElement | null = null;
  private hudHitmarkerEl: HTMLElement | null = null;
  private hudDamageEl: HTMLElement | null = null;
  private hudBinoEl: HTMLElement | null = null;
  private hudBinoDistEl: HTMLElement | null = null;
  private hudWeaponBtns = new Map<WeaponId, HTMLElement>();
  private hudBlendBtn: HTMLElement | null = null;
  private hudScopeBtn: HTMLElement | null = null;
  private joyBaseEl: HTMLElement | null = null;
  private joyKnobEl: HTMLElement | null = null;

  private raycaster = new THREE.Raycaster();
  private ndcCenter = new THREE.Vector2(0, 0);
  private baseChimneys = createInitialChimneys();

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.uiRoot = uiRoot;
    this.input = new InputController(canvas);
    this.rooftop = new RooftopScene(canvas, this.input.isTouchDevice);

    // Preload realistic CC0 skeletal Rock Pigeon GLB and upgrade live rigs smoothly
    preloadPigeonModel().then((ok) => {
      if (ok) this.rooftop.rebuildPigeonRigs();
    });

    const savedName = localStorage.getItem("opa_name");
    if (savedName) this.playerName = savedName;
    const savedLang = localStorage.getItem("opa_lang");
    if (savedLang === "zh" || savedLang === "en") this.lang = savedLang;

    // Live animated rooftop flock behind the title screen!
    this.menuSim = new GameSimulation(
      { maxAgents: 4, civilianCount: 24, difficulty: "easy", discoMode: false, matchDurationSec: 9999 },
      []
    );
    this.rooftop.syncSnapshot(this.menuSim.getSnapshot(true), null, 0.016, true);

    this.net = new NetworkClient({
      onLobby: (lobby) => {
        this.lobby = lobby;
        if (this.screen === "home" || this.screen === "lobby") {
          this.screen = "lobby";
          this.errorMsg = "";
          this.renderUI();
        }
      },
      onMatchStart: (yourId, snapshot, config) => {
        this.localId = yourId;
        this.mode = "online";
        this.screen = "playing";
        this.paused = false;
        this.endData = null;
        this.killfeed = [];
        this.wasAlive = true;
        this.emptyWarnCooldown = 0;
        this.lastSnapshot = snapshot;
        this.rooftop.clearEntities();
        this.rooftop.setDiscoMode(config.discoMode);
        this.sound.setPaused(false);
        this.sound.setBgmMode(config.discoMode ? "disco" : "stealth");
        this.rooftop.syncSnapshot(snapshot, yourId, 0.016, true);
        const me = snapshot.agents.find((a) => a.id === yourId);
        if (me) this.input.yaw = me.yaw;
        this.input.weapon = "none";
        this.input.binoculars = false;
        this.input.autoBlend = false;
        this.input.setActive(true);
        this.beginPlayTelemetry("online", config.difficulty, config.discoMode);
        this.renderUI();
      },
      onSnapshot: (snapshot) => {
        this.lastSnapshot = snapshot;
      },
      onEvents: (events) => {
        this.processEvents(events);
      },
      onError: (msg) => {
        this.errorMsg = msg;
        this.renderUI();
      },
      onClose: () => {
        if (this.mode === "online" && this.screen === "lobby") {
          this.errorMsg = I18N[this.lang].errorConnect;
          this.screen = "home";
          this.renderUI();
        }
      },
    });

    this.bindInputCallbacks();
    window.addEventListener("resize", () => this.rooftop.resize());
    window.addEventListener("orientationchange", () => {
      window.setTimeout(() => this.rooftop.resize(), 120);
    });
    document.addEventListener("fullscreenchange", () => {
      const fsBtn = this.uiRoot.querySelector("#hud-fs");
      if (fsBtn) fsBtn.textContent = document.fullscreenElement ? "🗗" : "⛶";
      this.rooftop.resize();
    });
    window.addEventListener("pagehide", () => this.finishPlayTelemetry("pagehide", false));
    document.addEventListener("visibilitychange", () => {
      this.tickPlayTelemetry();
      this.sound.setPaused(this.paused || document.hidden);
    });

    // Check URL invite code (?room=XXXX)
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    if (roomParam) {
      this.joinCode = roomParam.toUpperCase().slice(0, 4);
    }

    this.renderUI();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private get t() {
    return I18N[this.lang];
  }

  private bindInputCallbacks(): void {
    this.input.onFirstInteract = () => this.sound.unlock();
    this.input.onWeaponChanged = (w) => {
      if (w === "none") this.sound.playHolster();
      else this.sound.playDrawSunglasses();
      this.updateHudActiveButtons();
    };
    this.input.onBinocularsChanged = (on) => {
      this.sound.playBinoculars(on);
      if (this.hudBinoEl) this.hudBinoEl.style.display = on ? "block" : "none";
      if (this.hudCrosshairEl) this.hudCrosshairEl.style.display = on ? "none" : "block";
      this.updateHudActiveButtons();
    };
    this.input.onAutoBlendChanged = () => {
      this.updateHudActiveButtons();
    };
    this.input.onPauseRequested = () => {
      if (this.screen === "playing") {
        this.paused = !this.paused;
        this.input.setActive(!this.paused);
        this.sound.setPaused(this.paused);
        this.renderPauseOverlay();
      }
    };
    this.input.onJoystickUpdate = (dx, dy, sprinting, active) => {
      if (this.joyKnobEl) {
        this.joyKnobEl.style.transform = `translate(${dx}px, ${dy}px)`;
      }
      if (this.joyBaseEl) {
        this.joyBaseEl.classList.toggle("sprinting", active && sprinting);
      }
    };
  }

  private savePrefs(): void {
    localStorage.setItem("opa_name", this.playerName);
    localStorage.setItem("opa_lang", this.lang);
  }

  private async enterMobileFullscreenLandscape(): Promise<void> {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: (opts?: FullscreenOptions) => Promise<void> | void;
    };
    try {
      if (!document.fullscreenElement) {
        if (typeof docEl.requestFullscreen === "function") {
          await docEl.requestFullscreen({ navigationUI: "hide" });
        } else if (typeof docEl.webkitRequestFullscreen === "function") {
          await docEl.webkitRequestFullscreen();
        }
      }
    } catch {
      // Fullscreen may be blocked by in-app/iOS browsers
    }
    try {
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (orientation: string) => Promise<void>;
      };
      if (orient && typeof orient.lock === "function") {
        await orient.lock("landscape");
      }
    } catch {
      // Orientation lock requires fullscreen + browser support
    }
    this.rooftop.resize();
  }

  private async toggleFullscreen(): Promise<void> {
    const doc = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (document.fullscreenElement) {
        if (typeof doc.exitFullscreen === "function") await doc.exitFullscreen();
        else if (typeof doc.webkitExitFullscreen === "function") await doc.webkitExitFullscreen();
        try {
          screen.orientation?.unlock?.();
        } catch {}
        this.rooftop.resize();
        return;
      }
    } catch {
      // ignore exit error
    }
    await this.enterMobileFullscreenLandscape();
  }

  private startSolo(): void {
    this.sound.unlock();
    this.sound.playCoo();
    if (this.input.isTouchDevice) {
      void this.enterMobileFullscreenLandscape();
    }
    this.savePrefs();
    this.errorMsg = "";
    this.mode = "solo";
    this.localId = "human-1";
    this.paused = false;
    this.endData = null;
    this.killfeed = [];
    this.wasAlive = true;
    this.emptyWarnCooldown = 0;
    this.sim = new GameSimulation(this.soloConfig, [
      { id: "human-1", name: this.playerName || "Agent" },
    ]);
    this.lastSnapshot = this.sim.getSnapshot(true);
    this.rooftop.clearEntities();
    this.rooftop.setDiscoMode(this.soloConfig.discoMode);
    this.sound.setPaused(false);
    this.sound.setBgmMode(this.soloConfig.discoMode ? "disco" : "stealth");
    this.rooftop.syncSnapshot(this.lastSnapshot, this.localId, 0.016, true);
    const me = this.lastSnapshot.agents.find((a) => a.id === this.localId);
    if (me) this.input.yaw = me.yaw;
    this.input.pitch = -0.14;
    this.input.weapon = "none";
    this.input.binoculars = false;
    this.input.autoBlend = false;
    this.screen = "playing";
    this.input.setActive(true);
    this.beginPlayTelemetry("solo", this.soloConfig.difficulty, this.soloConfig.discoMode);
    this.renderUI();
  }

  private getDurationBucket(sec: number): string {
    if (sec < 15) return "<15s";
    if (sec < 60) return "15-60s";
    if (sec < 180) return "1-3m";
    if (sec < 300) return "3-5m";
    return "5m+";
  }

  private emitTelemetry(event: string, props: Record<string, unknown>): void {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "opa_telemetry", event, ...props }, "*");
      }
    } catch {
      // ignore cross-frame postMessage errors
    }
  }

  private tickPlayTelemetry(): void {
    if (this.screen !== "playing" || !this.playSessionId || this.playEndedReported) return;
    const nowMs = performance.now();
    if (this.paused || document.hidden) {
      this.playLastTickMs = nowMs;
      return;
    }
    const deltaSec = Math.max(0, Math.min(2.5, (nowMs - this.playLastTickMs) / 1000));
    this.playLastTickMs = nowMs;
    this.playActiveSec += deltaSec;
    this.playTickSyncAccum += deltaSec;

    const meStats = this.lastSnapshot?.agents.find((a) => a.id === this.localId);
    const killsNow = meStats?.kills ?? 0;
    const dev = this.input.isTouchDevice ? "mobile" : "desktop";

    for (const m of [30, 60, 180, 300]) {
      if (this.playActiveSec >= m && !this.playMilestonesHit.has(m)) {
        this.playMilestonesHit.add(m);
        this.emitTelemetry("game_play_heartbeat", {
          session_id: this.playSessionId,
          milestone_sec: m,
          duration_sec: Math.round(this.playActiveSec),
          mode: this.playMode,
          kills: killsNow,
          device: dev,
        });
      }
    }

    if (this.playTickSyncAccum >= 3) {
      this.playTickSyncAccum = 0;
      this.emitTelemetry("play_tick", {
        session_id: this.playSessionId,
        duration_sec: Math.round(this.playActiveSec),
        mode: this.playMode,
        kills: killsNow,
        device: dev,
      });
    }
  }

  private clearPlayTimer(): void {
    if (this.playIntervalId !== null) {
      clearInterval(this.playIntervalId);
      this.playIntervalId = null;
    }
  }

  private beginPlayTelemetry(
    mode: "solo" | "online",
    difficulty: BotDifficulty,
    disco: boolean
  ): void {
    this.clearPlayTimer();
    this.playSessionId = `opa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    this.playMode = mode;
    this.playActiveSec = 0;
    this.playEndedReported = false;
    this.playMilestonesHit.clear();
    this.playTickSyncAccum = 0;
    this.playLastTickMs = performance.now();
    this.playIntervalId = window.setInterval(() => this.tickPlayTelemetry(), 1000);
    this.emitTelemetry("game_play_start", {
      session_id: this.playSessionId,
      mode,
      difficulty,
      disco,
      device: this.input.isTouchDevice ? "mobile" : "desktop",
      locale: this.lang,
    });
  }

  private finishPlayTelemetry(
    reason: "match_end" | "exit" | "pagehide",
    won = false
  ): void {
    if (!this.playSessionId || this.playEndedReported) return;
    this.tickPlayTelemetry();
    this.clearPlayTimer();
    this.playEndedReported = true;
    const me = this.lastSnapshot?.agents.find((a) => a.id === this.localId);
    const dur = Math.round(this.playActiveSec);
    this.emitTelemetry("game_play_session_end", {
      session_id: this.playSessionId,
      duration_sec: dur,
      duration_bucket: this.getDurationBucket(dur),
      end_reason: reason,
      mode: this.playMode,
      won,
      kills: me?.kills ?? 0,
      device: this.input.isTouchDevice ? "mobile" : "desktop",
    });
  }

  private async enterOnline(
    action: "quick_play" | "create_room" | "join_room"
  ): Promise<void> {
    this.sound.unlock();
    this.savePrefs();
    this.errorMsg = this.t.connecting;
    this.renderUI();
    try {
      await this.net.connect();
      this.errorMsg = "";
      if (action === "quick_play") {
        this.net.send({ type: "quick_play", name: this.playerName });
      } else if (action === "create_room") {
        this.net.send({
          type: "create_room",
          name: this.playerName,
          config: this.soloConfig,
        });
      } else {
        this.net.send({
          type: "join_room",
          name: this.playerName,
          roomCode: this.joinCode.toUpperCase(),
        });
      }
    } catch {
      this.errorMsg = window.location.hostname.endsWith(".github.io")
        ? this.t.staticOnlineHint
        : this.t.errorConnect;
      this.renderUI();
    }
  }

  private leaveToHome(): void {
    if (this.screen === "playing" || this.screen === "ended") {
      this.finishPlayTelemetry("exit", false);
    }
    try {
      screen.orientation?.unlock?.();
    } catch {}
    this.paused = false;
    this.input.setActive(false);
    this.sound.setPaused(false);
    this.sound.setBgmMode("none");
    this.rooftop.setDiscoMode(false);
    if (this.mode === "online") {
      this.net.send({ type: "leave_room" });
      this.net.disconnect();
    }
    this.sim = null;
    this.lobby = null;
    this.mode = "menu";
    this.screen = "home";
    this.rooftop.clearEntities();
    this.rooftop.syncSnapshot(this.menuSim.getSnapshot(true), null, 0.016, true);
    this.renderUI();
  }

  private buildAimInput(raw: ReturnType<InputController["sample"]>): PlayerInput {
    // Raycast from camera center for crisp zero-parallax aiming!
    this.raycaster.setFromCamera(this.ndcCenter, this.rooftop.camera);
    const camOrigin = this.raycaster.ray.origin;
    const camDir = this.raycaster.ray.direction;

    let aimOriginX: number | undefined;
    let aimOriginY: number | undefined;
    let aimOriginZ: number | undefined;
    let dx = camDir.x;
    let dy = camDir.y;
    let dz = camDir.z;

    const me = this.lastSnapshot?.agents.find((a) => a.id === this.localId);
    if (me) {
      const mx = me.x + Math.sin(raw.yaw) * 0.42;
      const my = me.y + PIGEON_EYE_HEIGHT;
      const mz = me.z + Math.cos(raw.yaw) * 0.42;
      aimOriginX = mx;
      aimOriginY = my;
      aimOriginZ = mz;

      // Target point far along camera ray
      const targetPtX = camOrigin.x + camDir.x * 32;
      const targetPtY = camOrigin.y + camDir.y * 32;
      const targetPtZ = camOrigin.z + camDir.z * 32;

      dx = targetPtX - mx;
      dy = targetPtY - my;
      dz = targetPtZ - mz;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len;
      dy /= len;
      dz /= len;

      // Subtle Mobile Aim Assist inside a tight 6.5° cone
      if (this.input.isTouchDevice && this.lastSnapshot && raw.weapon !== "none") {
        let bestDot = Math.cos((6.5 * Math.PI) / 180);
        let bestVx = dx;
        let bestVy = dy;
        let bestVz = dz;
        for (const a of this.lastSnapshot.agents) {
          if (!a.alive || a.id === this.localId) continue;
          const vx = a.x - mx;
          const vy = a.y + 0.48 - my;
          const vz = a.z - mz;
          const d = Math.hypot(vx, vy, vz);
          if (d < 0.8 || d > 36) continue;
          const nx = vx / d;
          const ny = vy / d;
          const nz = vz / d;
          const dot = nx * dx + ny * dy + nz * dz;
          if (dot > bestDot) {
            bestDot = dot;
            bestVx = nx;
            bestVy = ny;
            bestVz = nz;
          }
        }
        dx = bestVx;
        dy = bestVy;
        dz = bestVz;
      }
    }

    return {
      seq: ++this.inputSeq,
      moveX: raw.moveX,
      moveZ: raw.moveZ,
      sprint: raw.sprint,
      yaw: raw.yaw,
      pitch: raw.pitch,
      aimOriginX,
      aimOriginY,
      aimOriginZ,
      aimDirX: dx,
      aimDirY: dy,
      aimDirZ: dz,
      fire: raw.fire,
      peck: raw.peck,
      hop: raw.hop,
      weapon: raw.weapon,
      binoculars: raw.binoculars,
      autoBlend: raw.autoBlend,
    };
  }

  private processEvents(events: GameEvent[]): void {
    const mePos =
      (this.localId && this.rooftop.getAgentRigPosition(this.localId)) ||
      new THREE.Vector3();

    for (const ev of events) {
      this.rooftop.applyEvent(ev, mePos);

      if (ev.type === "shot") {
        if (!ev.silent) {
          const d = mePos.distanceTo(new THREE.Vector3(ev.ox, ev.oy, ev.oz));
          const vol = ev.shooterId === this.localId ? 1 : Math.max(0.12, 1 - d / 40);
          this.sound.playShot(ev.weapon, vol);
        }
      } else if (ev.type === "explosion") {
        const d = mePos.distanceTo(new THREE.Vector3(ev.x, ev.y, ev.z));
        this.sound.playExplosion(Math.max(0.2, 1 - d / 42));
      } else if (ev.type === "chimney_destroyed") {
        this.sound.playChimneyShatter();
      } else if (ev.type === "hit") {
        if (ev.attackerId === this.localId && ev.targetId !== this.localId) {
          this.hitmarkerTtl = 0.16;
          this.sound.playHitmarker();
        }
        if (ev.targetId === this.localId) {
          this.damageFlash = Math.min(1, Math.max(this.damageFlash, 0.72));
        }
      } else if (ev.type === "kill") {
        if (ev.attackerId === this.localId && ev.victimKind === "agent") {
          this.sound.playKill();
        }
        const label =
          ev.victimKind === "civilian"
            ? `${ev.attackerName} ❌ 🐦`
            : `${ev.attackerName} → ${ev.victimName}`;
        this.killfeed.unshift({ text: label, ttl: 5.2 });
        if (this.killfeed.length > 3) this.killfeed.pop();
      } else if (ev.type === "crumb_eaten") {
        if (ev.agentId === this.localId) {
          this.sound.playPeck();
          this.showToast(
            ev.suspicious ? this.t.crumbSuspicious : this.t.ammoRefill,
            1.6
          );
        }
      } else if (ev.type === "angry_flock") {
        if (ev.targetId === this.localId) {
          this.sound.playAngryFlock();
          this.showToast(this.t.angryWarning, 2.4);
        }
      } else if (ev.type === "intel_ping") {
        this.showToast(this.t.intelPing, 1.8);
      } else if (ev.type === "match_end") {
        this.finishPlayTelemetry("match_end", ev.winnerId === this.localId);
        this.endData = {
          winnerId: ev.winnerId,
          winnerName: ev.winnerName,
          rankings: ev.rankings,
        };
        this.screen = "ended";
        this.input.setActive(false);
        this.sound.setPaused(false);
        this.sound.setBgmMode("none");
        this.renderUI();
      }
    }
  }

  private showToast(text: string, duration: number): void {
    this.toastText = text;
    this.toastTtl = duration;
  }

  private loop(now: number): void {
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.screen === "home" || this.screen === "lobby") {
      this.menuSim.step(dt);
      this.menuSim.drainEvents();
      this.rooftop.syncSnapshot(this.menuSim.getSnapshot(true), null, dt);
      this.rooftop.updateCameraOrbitMenu(dt);
      this.rooftop.render();
      return;
    }

    this.emptyWarnCooldown = Math.max(0, this.emptyWarnCooldown - dt);

    if (this.screen === "playing" && !this.paused) {
      const rawInput = this.input.sample();
      const meNow = this.lastSnapshot?.agents.find((a) => a.id === this.localId);
      if (
        rawInput.fire &&
        rawInput.weapon !== "none" &&
        meNow &&
        meNow.alive &&
        meNow.ammo[rawInput.weapon] <= 0 &&
        this.emptyWarnCooldown <= 0
      ) {
        this.sound.playDryFire();
        this.showToast(this.t.emptyAmmo, 1.4);
        this.emptyWarnCooldown = 0.85;
      }
      const playerInput = this.buildAimInput(rawInput);

      if (this.mode === "solo" && this.sim && this.localId) {
        this.sim.applyInput(this.localId, playerInput);
        this.sim.step(dt);
        const events = this.sim.drainEvents();
        if (events.length > 0) this.processEvents(events);
        this.lastSnapshot = this.sim.getSnapshot(true);
      } else if (this.mode === "online") {
        this.netSendAccum += dt;
        if (this.netSendAccum >= 0.05) {
          this.netSendAccum = 0;
          this.net.sendInput(playerInput);
        }
      }
    }

    if (this.lastSnapshot) {
      this.rooftop.syncSnapshot(this.lastSnapshot, this.localId, dt);
      const me = this.lastSnapshot.agents.find((a) => a.id === this.localId);
      const followTarget =
        me && me.alive
          ? me
          : this.lastSnapshot.agents.find((a) => a.alive) ?? me;

      if (followTarget) {
        const rigPos = this.rooftop.getAgentRigPosition(followTarget.id);
        const intactMap = new Map(
          this.lastSnapshot.chimneys.map((c) => [c.id, c.intact])
        );
        const chimneys = this.baseChimneys.map((c) => ({
          ...c,
          intact: intactMap.get(c.id) ?? true,
        }));
        const tx = rigPos ? rigPos.x : followTarget.x;
        const ty = rigPos ? rigPos.y : followTarget.y;
        const tz = rigPos ? rigPos.z : followTarget.z;
        const yaw = me && me.alive ? this.input.yaw : followTarget.yaw;
        const pitch = me && me.alive ? this.input.pitch : -0.25;
        const bino = me && me.alive ? this.input.binoculars : false;
        this.rooftop.setLocalAgentVisible(this.localId, !(me && me.alive && bino));
        this.rooftop.updateCameraFollow(tx, ty, tz, yaw, pitch, bino, chimneys, dt);
      }
      this.updateHUD(dt);
    }

    this.rooftop.render();
  }

  private updateHUD(dt: number): void {
    const snap = this.lastSnapshot;
    if (!snap || this.screen !== "playing") return;
    const me = snap.agents.find((a) => a.id === this.localId);
    const aliveCount = snap.agents.filter((a) => a.alive).length;

    if (this.hudAliveEl) this.hudAliveEl.textContent = `🕵️ ${aliveCount}`;
    if (this.hudKillsEl && me) this.hudKillsEl.textContent = `🎯 ${me.kills}`;
    if (this.hudTimerEl) {
      const sec = Math.ceil(snap.timeRemaining);
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      this.hudTimerEl.textContent = `${m}:${s.toString().padStart(2, "0")}`;
    }
    if (this.hudHpFill && me) {
      this.hudHpFill.style.width = `${Math.max(0, (me.hp / me.maxHp) * 100)}%`;
    }
    if (me && !me.alive) {
      if (this.wasAlive) {
        this.wasAlive = false;
        this.input.weapon = "none";
        this.input.binoculars = false;
        this.input.autoBlend = false;
        this.input.clearTransientInputs();
        this.updateHudActiveButtons();
        const wb = this.uiRoot.querySelector<HTMLElement>("#weapon-bar");
        if (wb) wb.style.display = "none";
        const ta = this.uiRoot.querySelector<HTMLElement>(".touch-actions");
        if (ta) ta.style.display = "none";
        const jb = this.uiRoot.querySelector<HTMLElement>("#joy-base");
        if (jb) jb.style.display = "none";
      }
      if (this.hudStatusEl) {
        this.hudStatusEl.className = "hud-pill pill-danger";
        this.hudStatusEl.textContent = `💀 ${this.t.spectating}`;
      }
    } else if (this.hudStatusEl && me) {
      if (me.angryActive || me.exposed) {
        this.hudStatusEl.className = "hud-pill pill-danger";
        this.hudStatusEl.textContent = me.angryActive
          ? this.t.angryWarning
          : this.t.exposed;
      } else if (me.sunglasses) {
        this.hudStatusEl.className = "hud-pill pill-armed";
        this.hudStatusEl.textContent = `🕶️ ${this.t.armed}`;
      } else {
        this.hudStatusEl.className = "hud-pill pill-blend";
        this.hudStatusEl.textContent = `🐦 ${this.t.blending}`;
      }
    }

    const showControls = Boolean(me && me.alive);
    if (this.hudCrosshairEl) {
      const armed = showControls && this.input.weapon !== "none";
      this.hudCrosshairEl.className = armed ? "crosshair ch-armed" : "crosshair ch-dot";
      this.hudCrosshairEl.style.display =
        showControls && !this.input.binoculars ? "block" : "none";
    }

    if (this.hudBinoEl) {
      const showBino = showControls && this.input.binoculars;
      this.hudBinoEl.style.display = showBino ? "flex" : "none";
      if (showBino && this.hudBinoDistEl && me) {
        this.hudBinoDistEl.textContent = `${this.t.opticalScope} · ${Math.round(snap.timeRemaining)}s`;
      }
    }

    // Ammo counts on weapon slots
    if (me) {
      WEAPON_ORDER.forEach((wid) => {
        const el = this.hudWeaponBtns.get(wid);
        const ammoSpan = el?.querySelector(".wpn-ammo");
        if (ammoSpan) ammoSpan.textContent = String(me.ammo[wid]);
      });
    }

    // Hitmarker & damage vignette decay
    if (this.hitmarkerTtl > 0) {
      this.hitmarkerTtl = Math.max(0, this.hitmarkerTtl - dt);
      if (this.hudHitmarkerEl) this.hudHitmarkerEl.style.opacity = "1";
    } else if (this.hudHitmarkerEl) {
      this.hudHitmarkerEl.style.opacity = "0";
    }

    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
      if (this.hudDamageEl) this.hudDamageEl.style.opacity = String(this.damageFlash);
    }

    // Toast decay
    if (this.toastTtl > 0) {
      this.toastTtl = Math.max(0, this.toastTtl - dt);
      if (this.hudToastEl) {
        this.hudToastEl.style.display = "block";
        this.hudToastEl.textContent = this.toastText;
      }
    } else if (this.hudToastEl) {
      this.hudToastEl.style.display = "none";
    }

    // Killfeed decay
    if (this.hudKillfeedEl) {
      let changed = false;
      for (let i = this.killfeed.length - 1; i >= 0; i--) {
        this.killfeed[i].ttl -= dt;
        if (this.killfeed[i].ttl <= 0) {
          this.killfeed.splice(i, 1);
          changed = true;
        }
      }
      if (changed || this.hudKillfeedEl.childElementCount !== this.killfeed.length) {
        this.hudKillfeedEl.innerHTML = this.killfeed
          .map((k) => `<div class="kf-item">${this.escapeHtml(k.text)}</div>`)
          .join("");
      }
    }
  }

  private updateHudActiveButtons(): void {
    this.hudWeaponBtns.forEach((btn, wid) => {
      btn.classList.toggle("active", this.input.weapon === wid);
    });
    if (this.hudBlendBtn) {
      this.hudBlendBtn.classList.toggle("active-blend", this.input.autoBlend);
    }
    if (this.hudScopeBtn) {
      this.hudScopeBtn.classList.toggle("active-scope", this.input.binoculars);
    }
  }

  private escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, (c) => {
      switch (c) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        default:
          return "&#39;";
      }
    });
  }

  private renderUI(): void {
    if (this.screen === "home") this.renderHome();
    else if (this.screen === "lobby") this.renderLobby();
    else if (this.screen === "playing") this.renderPlayingHUD();
    else if (this.screen === "ended") this.renderEnded();
  }

  private renderHome(): void {
    const t = this.t;
    this.uiRoot.innerHTML = `
      <div class="overlay-center">
        <div class="card">
          <div class="card-header">
            <div>
              <h1 class="brand-title">${t.title}</h1>
              <p class="brand-sub">${t.subtitle}</p>
            </div>
            <button id="btn-lang" class="lang-btn">${this.lang === "en" ? "中文" : "EN"}</button>
          </div>

          ${this.errorMsg ? `<div class="err-banner">${this.escapeHtml(this.errorMsg)}</div>` : ""}

          <div class="input-row">
            <input id="inp-name" class="text-input" maxlength="18" placeholder="${t.namePlaceholder}" value="${this.escapeHtml(this.playerName)}" />
          </div>

          <div class="options-grid">
            <div class="opt-box">
              <label>${t.bots}</label>
              <select id="sel-agents" class="opt-select">
                ${[4, 6, 8]
                  .map(
                    (n) =>
                      `<option value="${n}" ${this.soloConfig.maxAgents === n ? "selected" : ""}>${n}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div class="opt-box">
              <label>${t.difficulty}</label>
              <select id="sel-diff" class="opt-select">
                <option value="easy" ${this.soloConfig.difficulty === "easy" ? "selected" : ""}>${t.easy}</option>
                <option value="normal" ${this.soloConfig.difficulty === "normal" ? "selected" : ""}>${t.normal}</option>
                <option value="hard" ${this.soloConfig.difficulty === "hard" ? "selected" : ""}>${t.hard}</option>
              </select>
            </div>
            <div class="opt-box">
              <label>${t.discoMode}</label>
              <select id="sel-disco" class="opt-select">
                <option value="0" ${!this.soloConfig.discoMode ? "selected" : ""}>${t.off}</option>
                <option value="1" ${this.soloConfig.discoMode ? "selected" : ""}>${t.on}</option>
              </select>
            </div>
          </div>

          <div class="btn-stack">
            <button id="btn-solo" class="btn btn-primary">🐦 ${t.playSolo}</button>
            <button id="btn-quick" class="btn btn-sky">🌐 ${t.quickPlay}</button>
            <button id="btn-create" class="btn btn-emerald">🔑 ${t.createRoom}</button>
          </div>

          <div class="input-row">
            <input id="inp-code" class="text-input" maxlength="4" style="text-transform:uppercase;text-align:center;letter-spacing:0.18em;" placeholder="${t.roomCodePlaceholder}" value="${this.escapeHtml(this.joinCode)}" />
            <button id="btn-join" class="btn btn-dark" style="width:auto;padding:10px 18px;">${t.joinRoom}</button>
          </div>

          <div class="tip-box">
            <div>${this.input.isTouchDevice ? t.mobileTip : t.controlsTip}</div>
          </div>

          <div class="home-links">
            <a href="https://pigeonagent.wiki/" target="_blank" rel="noopener">📖 ${t.wikiLink}</a>
            <a href="https://github.com/HaydenGuo/open-pigeon-agents" target="_blank" rel="noopener">⭐ ${t.githubLink}</a>
          </div>
        </div>
      </div>
    `;

    this.uiRoot.querySelector("#btn-lang")?.addEventListener("click", () => {
      this.lang = this.lang === "en" ? "zh" : "en";
      this.savePrefs();
      this.renderUI();
    });
    const inpName = this.uiRoot.querySelector<HTMLInputElement>("#inp-name");
    inpName?.addEventListener("input", () => {
      this.playerName = inpName.value;
    });
    const inpCode = this.uiRoot.querySelector<HTMLInputElement>("#inp-code");
    inpCode?.addEventListener("input", () => {
      this.joinCode = inpCode.value.toUpperCase().slice(0, 4);
    });
    this.uiRoot.querySelector<HTMLSelectElement>("#sel-agents")?.addEventListener("change", (e) => {
      this.soloConfig.maxAgents = Number((e.target as HTMLSelectElement).value);
    });
    this.uiRoot.querySelector<HTMLSelectElement>("#sel-diff")?.addEventListener("change", (e) => {
      this.soloConfig.difficulty = (e.target as HTMLSelectElement).value as BotDifficulty;
    });
    this.uiRoot.querySelector<HTMLSelectElement>("#sel-disco")?.addEventListener("change", (e) => {
      this.soloConfig.discoMode = (e.target as HTMLSelectElement).value === "1";
    });
    this.uiRoot.querySelector("#btn-solo")?.addEventListener("click", () => this.startSolo());
    this.uiRoot.querySelector("#btn-quick")?.addEventListener("click", () => this.enterOnline("quick_play"));
    this.uiRoot.querySelector("#btn-create")?.addEventListener("click", () => this.enterOnline("create_room"));
    this.uiRoot.querySelector("#btn-join")?.addEventListener("click", () => {
      if (this.joinCode.length >= 4) this.enterOnline("join_room");
    });
  }

  private renderLobby(): void {
    const t = this.t;
    const lobby = this.lobby;
    if (!lobby) return;
    const isHost = this.net.playerId === lobby.hostId;
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${lobby.roomCode}`;

    this.uiRoot.innerHTML = `
      <div class="overlay-center">
        <div class="card">
          <div class="card-header">
            <h2 class="brand-title" style="font-size:20px;">${t.lobbyTitle}</h2>
            <button id="btn-leave" class="lang-btn">${t.leave}</button>
          </div>

          <div class="room-code-box">
            <div style="font-size:11px;color:var(--muted);margin-bottom:4px;">ROOM CODE</div>
            <div class="room-code-val">${this.escapeHtml(lobby.roomCode)}</div>
            <button id="btn-copy" class="btn btn-dark" style="margin-top:8px;padding:7px 12px;font-size:12px;">📋 ${t.copyLink}</button>
          </div>

          ${this.errorMsg ? `<div class="err-banner">${this.escapeHtml(this.errorMsg)}</div>` : ""}

          <div class="roster-list">
            ${lobby.players
              .map(
                (p) => `
              <div class="roster-item">
                <span>🐦 ${this.escapeHtml(p.name)}</span>
                ${p.isHost ? `<span class="badge">HOST</span>` : ""}
              </div>`
              )
              .join("")}
            <div style="font-size:11px;color:var(--muted);text-align:center;margin-top:2px;">
              ${t.botsBackfill} (${lobby.players.length}/${lobby.config.maxAgents})
            </div>
          </div>

          ${
            isHost
              ? `
            <div class="options-grid">
              <div class="opt-box">
                <label>${t.bots}</label>
                <select id="lob-agents" class="opt-select">
                  ${[2, 4, 6, 8]
                    .map(
                      (n) =>
                        `<option value="${n}" ${lobby.config.maxAgents === n ? "selected" : ""}>${n}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="opt-box">
                <label>${t.difficulty}</label>
                <select id="lob-diff" class="opt-select">
                  <option value="easy" ${lobby.config.difficulty === "easy" ? "selected" : ""}>${t.easy}</option>
                  <option value="normal" ${lobby.config.difficulty === "normal" ? "selected" : ""}>${t.normal}</option>
                  <option value="hard" ${lobby.config.difficulty === "hard" ? "selected" : ""}>${t.hard}</option>
                </select>
              </div>
              <div class="opt-box">
                <label>${t.discoMode}</label>
                <select id="lob-disco" class="opt-select">
                  <option value="0" ${!lobby.config.discoMode ? "selected" : ""}>${t.off}</option>
                  <option value="1" ${lobby.config.discoMode ? "selected" : ""}>${t.on}</option>
                </select>
              </div>
            </div>
            <button id="btn-start" class="btn btn-primary">▶ ${t.startMatch}</button>
          `
              : `<div class="tip-box" style="text-align:center;">${t.waitingHost}</div>`
          }
        </div>
      </div>
    `;

    this.uiRoot.querySelector("#btn-leave")?.addEventListener("click", () => this.leaveToHome());
    const copyBtn = this.uiRoot.querySelector<HTMLButtonElement>("#btn-copy");
    copyBtn?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(inviteUrl);
        copyBtn.textContent = `✓ ${t.copied}`;
      } catch {
        window.prompt("Copy invite link:", inviteUrl);
      }
    });
    this.uiRoot.querySelector<HTMLSelectElement>("#lob-agents")?.addEventListener("change", (e) => {
      this.net.send({
        type: "update_config",
        config: { maxAgents: Number((e.target as HTMLSelectElement).value) },
      });
    });
    this.uiRoot.querySelector<HTMLSelectElement>("#lob-diff")?.addEventListener("change", (e) => {
      this.net.send({
        type: "update_config",
        config: { difficulty: (e.target as HTMLSelectElement).value as BotDifficulty },
      });
    });
    this.uiRoot.querySelector<HTMLSelectElement>("#lob-disco")?.addEventListener("change", (e) => {
      this.net.send({
        type: "update_config",
        config: { discoMode: (e.target as HTMLSelectElement).value === "1" },
      });
    });
    this.uiRoot.querySelector("#btn-start")?.addEventListener("click", () => {
      if (this.input.isTouchDevice) {
        void this.enterMobileFullscreenLandscape();
      }
      this.net.send({ type: "start_match" });
    });
  }

  private renderPlayingHUD(): void {
    const t = this.t;
    const isTouch = this.input.isTouchDevice;
    const wLabels: Record<WeaponId, string> = {
      none: t.weaponNone,
      revolver: t.weaponRevolver,
      shotgun: t.weaponShotgun,
      smg: t.weaponSmg,
      bazooka: t.weaponBazooka,
    };

    this.uiRoot.innerHTML = `
      <div class="damage-vignette" id="hud-damage"></div>
      <div class="bino-overlay" id="hud-bino" style="display:none;">
        <svg class="bino-svg" viewBox="0 0 1000 600" preserveAspectRatio="xMidYMid slice">
          <defs>
            <mask id="bino-mask">
              <rect x="0" y="0" width="1000" height="600" fill="white" />
              <circle cx="372" cy="300" r="198" fill="black" />
              <circle cx="628" cy="300" r="198" fill="black" />
            </mask>
          </defs>
          <rect x="0" y="0" width="1000" height="600" fill="rgba(0,0,0,0.96)" mask="url(#bino-mask)" />
          <circle cx="372" cy="300" r="198" fill="none" stroke="rgba(56,189,248,0.55)" stroke-width="3" />
          <circle cx="628" cy="300" r="198" fill="none" stroke="rgba(56,189,248,0.55)" stroke-width="3" />
          <line x1="470" y1="300" x2="530" y2="300" stroke="rgba(125,211,252,0.5)" stroke-width="1.5" />
          <line x1="500" y1="270" x2="500" y2="330" stroke="rgba(125,211,252,0.5)" stroke-width="1.5" />
        </svg>
        <div class="bino-badge" id="hud-bino-dist">${t.opticalScope}</div>
      </div>
      <div class="crosshair ch-dot" id="hud-crosshair"></div>
      <div class="hitmarker" id="hud-hitmarker"></div>
      <div class="center-toast" id="hud-toast" style="display:none;"></div>

      ${
        isTouch
          ? `
        <div class="touch-zone-left" id="joy-zone"></div>
        <div class="touch-zone-right" id="look-zone"></div>
      `
          : ""
      }

      <div class="hud-top">
        <div class="hud-pills">
          <div class="hud-pill" id="hud-alive">🕵️ 6</div>
          <div class="hud-pill" id="hud-timer">3:00</div>
          <div class="hud-pill" id="hud-kills">🎯 0</div>
          <div class="hud-pill"><div class="hp-bar-wrap"><div class="hp-bar-fill" id="hud-hp" style="width:100%;"></div></div></div>
          <div class="hud-pill pill-blend" id="hud-status">🐦 ${t.blending}</div>
        </div>
        <div class="hud-pills hud-actions-right pointer-auto">
          <button class="lang-btn" id="hud-fs" aria-label="Fullscreen">${document.fullscreenElement ? "🗗" : "⛶"}</button>
          <button class="lang-btn" id="hud-mute">${this.sound.muted ? "🔇" : "🔊"}</button>
          <button class="lang-btn" id="hud-menu">☰</button>
        </div>
      </div>

      <div class="killfeed" id="hud-killfeed"></div>

      ${
        isTouch
          ? `
        <div class="joy-base" id="joy-base"><div class="joy-knob" id="joy-knob"></div></div>
        <div class="touch-actions">
          <button class="t-btn" id="t-blend">${t.btnBlend}</button>
          <button class="t-btn" id="t-scope">${t.btnScope}</button>
          <button class="t-btn" id="t-peck">${t.btnPeck}</button>
          <button class="t-btn" id="t-hop">${t.btnHop}</button>
          <button class="t-btn" id="t-holster">${t.btnHolster}</button>
          <button class="t-btn fire" id="t-fire">${t.btnFire}</button>
        </div>
      `
          : ""
      }

      <div class="weapon-bar" id="weapon-bar">
        <button class="wpn-slot active" data-w="none">${wLabels.none}<span class="wpn-ammo">R</span></button>
        ${WEAPON_ORDER.map(
          (wid, idx) =>
            `<button class="wpn-slot" data-w="${wid}">${idx + 1}. ${wLabels[wid]}<span class="wpn-ammo">0</span></button>`
        ).join("")}
      </div>
      <div id="pause-host"></div>
    `;

    this.hudAliveEl = this.uiRoot.querySelector("#hud-alive");
    this.hudTimerEl = this.uiRoot.querySelector("#hud-timer");
    this.hudKillsEl = this.uiRoot.querySelector("#hud-kills");
    this.hudHpFill = this.uiRoot.querySelector("#hud-hp");
    this.hudStatusEl = this.uiRoot.querySelector("#hud-status");
    this.hudKillfeedEl = this.uiRoot.querySelector("#hud-killfeed");
    this.hudToastEl = this.uiRoot.querySelector("#hud-toast");
    this.hudCrosshairEl = this.uiRoot.querySelector("#hud-crosshair");
    this.hudHitmarkerEl = this.uiRoot.querySelector("#hud-hitmarker");
    this.hudDamageEl = this.uiRoot.querySelector("#hud-damage");
    this.hudBinoEl = this.uiRoot.querySelector("#hud-bino");
    this.hudBinoDistEl = this.uiRoot.querySelector("#hud-bino-dist");
    this.joyBaseEl = this.uiRoot.querySelector("#joy-base");
    this.joyKnobEl = this.uiRoot.querySelector("#joy-knob");
    this.hudBlendBtn = this.uiRoot.querySelector("#t-blend");
    this.hudScopeBtn = this.uiRoot.querySelector("#t-scope");

    this.hudWeaponBtns.clear();
    this.uiRoot.querySelectorAll<HTMLElement>(".wpn-slot").forEach((btn) => {
      const w = btn.dataset.w as WeaponId;
      this.hudWeaponBtns.set(w, btn);
      btn.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.sound.unlock();
        this.input.setWeapon(w);
      });
    });

    this.uiRoot.querySelector("#hud-fs")?.addEventListener("click", (e) => {
      e.stopPropagation();
      void this.toggleFullscreen();
    });
    this.uiRoot.querySelector("#hud-mute")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.sound.setMuted(!this.sound.muted);
      (e.currentTarget as HTMLElement).textContent = this.sound.muted ? "🔇" : "🔊";
    });
    this.uiRoot.querySelector("#hud-menu")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.paused = !this.paused;
      this.input.setActive(!this.paused);
      this.sound.setPaused(this.paused);
      this.renderPauseOverlay();
    });

    if (isTouch) {
      const joyZone = this.uiRoot.querySelector<HTMLElement>("#joy-zone")!;
      const lookZone = this.uiRoot.querySelector<HTMLElement>("#look-zone")!;
      this.input.attachTouchZones(joyZone, lookZone);

      const bindTap = (sel: string, fn: () => void) => {
        this.uiRoot.querySelector(sel)?.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.sound.unlock();
          fn();
        });
      };
      bindTap("#t-blend", () => this.input.toggleAutoBlend());
      bindTap("#t-scope", () => this.input.toggleBinoculars());
      bindTap("#t-hop", () => this.input.triggerHop());
      bindTap("#t-holster", () => this.input.setWeapon("none"));

      const fireBtn = this.uiRoot.querySelector("#t-fire");
      fireBtn?.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.input.setTouchFire(true);
      });
      const endFire = () => this.input.setTouchFire(false);
      fireBtn?.addEventListener("pointerup", endFire);
      fireBtn?.addEventListener("pointercancel", endFire);
      fireBtn?.addEventListener("pointerleave", endFire);

      const peckBtn = this.uiRoot.querySelector("#t-peck");
      peckBtn?.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.input.setTouchPeck(true);
      });
      const endPeck = () => this.input.setTouchPeck(false);
      peckBtn?.addEventListener("pointerup", endPeck);
      peckBtn?.addEventListener("pointercancel", endPeck);
      peckBtn?.addEventListener("pointerleave", endPeck);
    }

    this.updateHudActiveButtons();
  }

  private renderPauseOverlay(): void {
    const host = this.uiRoot.querySelector("#pause-host");
    if (!host) return;
    if (!this.paused) {
      host.innerHTML = "";
      return;
    }
    const t = this.t;
    host.innerHTML = `
      <div class="overlay-center">
        <div class="card" style="max-width:320px;text-align:center;">
          <h2 class="brand-title" style="font-size:22px;margin-bottom:14px;">${t.paused}</h2>
          <div class="btn-stack">
            <button id="btn-resume" class="btn btn-primary">${t.resume}</button>
            <button id="btn-exit" class="btn btn-danger">${t.backHome}</button>
          </div>
        </div>
      </div>
    `;
    host.querySelector("#btn-resume")?.addEventListener("click", () => {
      this.paused = false;
      this.input.setActive(true);
      this.sound.setPaused(false);
      this.renderPauseOverlay();
    });
    host.querySelector("#btn-exit")?.addEventListener("click", () => {
      this.leaveToHome();
    });
  }

  private renderEnded(): void {
    const t = this.t;
    const won = this.endData?.winnerId === this.localId;
    const rankings = this.endData?.rankings ?? [];
    this.uiRoot.innerHTML = `
      <div class="overlay-center">
        <div class="card">
          <h2 class="brand-title" style="text-align:center;font-size:24px;">
            ${won ? "🏆 " + t.victory : "💥 " + t.eliminated}
          </h2>
          <table class="score-table">
            <thead>
              <tr><th>#</th><th>${t.colAgent}</th><th>${t.kills}</th><th>${t.colStatus}</th></tr>
            </thead>
            <tbody>
              ${rankings
                .map(
                  (r, i) => `
                <tr style="${r.id === this.localId ? "color:#fde68a;font-weight:800;" : ""}">
                  <td>${i + 1}</td>
                  <td>${this.escapeHtml(r.name)} ${r.id === this.localId ? `(${t.you})` : r.isBot ? `(${t.bot})` : ""}</td>
                  <td>${r.kills}</td>
                  <td>${r.alive ? t.statusAlive : t.statusKo}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
          <div class="btn-stack">
            ${
              this.mode === "solo"
                ? `<button id="btn-again" class="btn btn-primary">${t.playAgain}</button>`
                : `<button id="btn-lobby" class="btn btn-primary">${t.lobbyTitle}</button>`
            }
            <button id="btn-home" class="btn btn-dark">${t.backHome}</button>
          </div>
        </div>
      </div>
    `;

    this.uiRoot.querySelector("#btn-again")?.addEventListener("click", () => this.startSolo());
    this.uiRoot.querySelector("#btn-lobby")?.addEventListener("click", () => {
      if (this.lobby) {
        this.screen = "lobby";
        this.renderUI();
      } else {
        this.leaveToHome();
      }
    });
    this.uiRoot.querySelector("#btn-home")?.addEventListener("click", () => this.leaveToHome());
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.clearPlayTimer();
    this.input.setActive(false);
    this.sound.dispose();
    this.net.disconnect();
  }
}
