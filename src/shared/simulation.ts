import { AgentAIBrain, AutoBlendController, updateCivilianAI } from "./ai.js";
import {
  AGENT_MAX_HP,
  AGENT_SPRINT_SPEED,
  AGENT_WALK_SPEED,
  ANGRY_FLOCK_COUNT,
  ANGRY_FLOCK_DPS,
  ANGRY_FLOCK_DURATION_SEC,
  ANGRY_FLOCK_EXPOSE_SEC,
  BOT_CALLSIGNS,
  CIVILIAN_MAX_HP,
  CRUMB_INTERACT_RADIUS,
  CRUMB_RESPAWN_SEC,
  GRAVITY,
  HOP_VY,
  INTEL_PING_INTERVAL,
  INTEL_PING_START_REMAINING,
  PIGEON_EYE_HEIGHT,
  PIGEON_HIT_RADIUS,
  PIGEON_RADIUS,
  WEAPONS,
} from "./constants.js";
import {
  AGENT_SPAWN_POINTS,
  ROOF_WAYPOINTS,
  createInitialBreadcrumbs,
  createInitialChimneys,
  getActiveBoxes,
  getGroundY,
  raycastBoxes,
  resolveHorizontalCollision,
} from "./map.js";
import type {
  AgentState,
  BreadcrumbState,
  ChimneyState,
  CivilianState,
  EquippableWeaponId,
  GameEvent,
  MatchRankingEntry,
  MatchSnapshot,
  PlayerInput,
  RocketState,
  RoomConfig,
  StaticBox,
} from "./types.js";

function raySphereDistance(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number
): number | null {
  const lx = cx - ox;
  const ly = cy - oy;
  const lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca < 0) return null;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = radius * radius;
  if (d2 > r2) return null;
  const thc = Math.sqrt(r2 - d2);
  let t = tca - thc;
  if (t < 0) t = tca + thc;
  if (t < 0 || t > maxDist) return null;
  return t;
}

export class GameSimulation {
  readonly config: RoomConfig;
  agents: AgentState[] = [];
  civilians: CivilianState[] = [];
  chimneys: ChimneyState[] = [];
  breadcrumbs: BreadcrumbState[] = [];
  rockets: RocketState[] = [];

  phase: "playing" | "ended" = "playing";
  tickCount = 0;
  timeElapsed = 0;
  timeRemaining: number;

  private inputs = new Map<string, PlayerInput>();
  private brains = new Map<string, AgentAIBrain>();
  private autoBlends = new Map<string, AutoBlendController>();
  private events: GameEvent[] = [];
  private nextRocketId = 1;
  private nextIntelPingAt: number;

  constructor(
    config: RoomConfig,
    humanPlayers: Array<{ id: string; name: string }>
  ) {
    this.config = { ...config };
    this.timeRemaining = config.matchDurationSec;
    this.nextIntelPingAt = INTEL_PING_START_REMAINING;

    this.chimneys = createInitialChimneys();
    this.breadcrumbs = createInitialBreadcrumbs();

    const spawnList = [...AGENT_SPAWN_POINTS].sort(() => Math.random() - 0.5);
    const totalAgents = Math.max(humanPlayers.length, config.maxAgents);

    // Spawn human players
    for (let i = 0; i < humanPlayers.length; i++) {
      const p = humanPlayers[i];
      const sp = spawnList[i % spawnList.length];
      const agent = this.createAgent(p.id, p.name, false, sp.x, sp.z, i);
      this.agents.push(agent);
      this.autoBlends.set(p.id, new AutoBlendController());
    }

    // Backfill remaining slots with AI agents (avoid duplicating human names)
    const usedNames = new Set(humanPlayers.map((p) => p.name.toLowerCase()));
    const availableCallsigns = BOT_CALLSIGNS.filter(
      (n) => !usedNames.has(n.toLowerCase())
    );
    const callsignPool =
      availableCallsigns.length > 0 ? availableCallsigns : BOT_CALLSIGNS;
    let botIdx = 0;
    for (let i = humanPlayers.length; i < totalAgents; i++) {
      const sp = spawnList[i % spawnList.length];
      const botId = `bot-${i + 1}`;
      const callsign = callsignPool[botIdx % callsignPool.length];
      botIdx++;
      const agent = this.createAgent(botId, callsign, true, sp.x, sp.z, i + 10);
      this.agents.push(agent);
      this.brains.set(botId, new AgentAIBrain(config.difficulty));
    }

    // Spawn civilian flock
    for (let i = 0; i < config.civilianCount; i++) {
      const wp = ROOF_WAYPOINTS[i % ROOF_WAYPOINTS.length];
      const x = wp.x + (Math.random() - 0.5) * 4.2;
      const z = wp.z + (Math.random() - 0.5) * 4.2;
      const targetWp =
        ROOF_WAYPOINTS[Math.floor(Math.random() * ROOF_WAYPOINTS.length)];
      this.civilians.push({
        id: `civ-${i + 1}`,
        x,
        y: 0,
        z,
        yaw: Math.random() * Math.PI * 2,
        vy: 0,
        hp: CIVILIAN_MAX_HP,
        state: Math.random() < 0.45 ? "peck" : "walk",
        targetX: targetWp.x + (Math.random() - 0.5) * 3,
        targetZ: targetWp.z + (Math.random() - 0.5) * 3,
        speed: AGENT_WALK_SPEED,
        stateTimer: 1.5 + Math.random() * 3.5,
        angryTargetId: null,
        angryUntil: 0,
        scaredUntil: 0,
        alive: true,
        animPhase: Math.random() * Math.PI * 2,
        colorSeed: Math.floor(Math.random() * 1000),
        peckCooldown: 0,
      });
    }
  }

  private createAgent(
    id: string,
    name: string,
    isBot: boolean,
    x: number,
    z: number,
    seed: number
  ): AgentState {
    return {
      id,
      name,
      isBot,
      x,
      y: 0,
      z,
      yaw: Math.atan2(-x, -z),
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: AGENT_MAX_HP,
      maxHp: AGENT_MAX_HP,
      alive: true,
      weapon: "none",
      sunglasses: false,
      binoculars: false,
      autoBlend: false,
      state: "idle",
      ammo: {
        revolver: WEAPONS.revolver.startingAmmo,
        shotgun: WEAPONS.shotgun.startingAmmo,
        smg: WEAPONS.smg.startingAmmo,
        bazooka: WEAPONS.bazooka.startingAmmo,
      },
      kills: 0,
      civilianKills: 0,
      angryTargetUntil: 0,
      exposedUntil: 0,
      fireCooldown: 0,
      peckCooldown: 0,
      hopCooldown: 0,
      recoil: 0,
      animPhase: Math.random() * Math.PI * 2,
      colorSeed: seed,
      crumbStreak: 0,
      lastCrumbTime: -99,
      radarRevealUntil: 0,
    };
  }

  applyInput(agentId: string, input: PlayerInput): void {
    this.inputs.set(agentId, input);
  }

  convertPlayerToBot(agentId: string): void {
    const agent = this.agents.find((a) => a.id === agentId);
    if (!agent || agent.isBot) return;
    agent.isBot = true;
    this.brains.set(agentId, new AgentAIBrain(this.config.difficulty));
    this.inputs.delete(agentId);
  }

  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  step(dt: number): void {
    if (this.phase !== "playing") return;
    const safeDt = Math.min(dt, 0.08);
    this.tickCount++;
    this.timeElapsed += safeDt;
    this.timeRemaining = Math.max(0, this.timeRemaining - safeDt);

    const boxes = getActiveBoxes(this.chimneys);

    // Respawn eaten breadcrumbs
    for (const c of this.breadcrumbs) {
      if (!c.active && this.timeElapsed >= c.respawnAt) {
        c.active = true;
      }
    }

    // Periodic radar intel ping in final 32 seconds to stop endless stalemates
    if (
      this.timeRemaining <= this.nextIntelPingAt &&
      this.timeRemaining > 0.5
    ) {
      this.nextIntelPingAt -= INTEL_PING_INTERVAL;
      const living = this.agents.filter((a) => a.alive);
      if (living.length > 1) {
        for (const a of living) {
          a.radarRevealUntil = this.timeElapsed + 3.0;
        }
        this.events.push({
          type: "intel_ping",
          positions: living.map((a) => ({ id: a.id, x: a.x, z: a.z })),
        });
      }
    }

    // Update agents
    for (const agent of this.agents) {
      if (!agent.alive) continue;
      agent.fireCooldown = Math.max(0, agent.fireCooldown - safeDt);
      agent.peckCooldown = Math.max(0, agent.peckCooldown - safeDt);
      agent.hopCooldown = Math.max(0, agent.hopCooldown - safeDt);
      agent.recoil = Math.max(0, agent.recoil - safeDt * 6);

      let input: PlayerInput;
      if (agent.isBot) {
        const brain = this.brains.get(agent.id);
        if (!brain) continue;
        input = brain.think(
          agent,
          safeDt,
          this.timeElapsed,
          this.agents,
          this.breadcrumbs,
          this.chimneys,
          boxes
        );
      } else {
        input = this.inputs.get(agent.id) ?? {
          seq: 0,
          moveX: 0,
          moveZ: 0,
          sprint: false,
          yaw: agent.yaw,
          pitch: agent.pitch,
          aimDirX: Math.sin(agent.yaw),
          aimDirY: 0,
          aimDirZ: Math.cos(agent.yaw),
          fire: false,
          peck: false,
          hop: false,
          weapon: "none",
          binoculars: false,
          autoBlend: false,
        };
      }

      this.processAgentInput(agent, input, safeDt, boxes);
    }

    // Update rockets
    this.updateRockets(safeDt, boxes);

    // Update civilians & angry flock damage
    for (const civ of this.civilians) {
      if (!civ.alive) continue;
      civ.peckCooldown = Math.max(0, civ.peckCooldown - safeDt);
      const peckHit = updateCivilianAI(
        civ,
        safeDt,
        this.timeElapsed,
        this.agents,
        boxes
      );
      if (peckHit && civ.angryTargetId) {
        const victim = this.agents.find(
          (a) => a.id === civ.angryTargetId && a.alive
        );
        if (victim) {
          if (civ.peckCooldown <= 0) {
            civ.peckCooldown = 0.45;
            this.events.push({
              type: "hit",
              attackerId: civ.id,
              targetId: victim.id,
              targetKind: "agent",
              damage: Math.round(ANGRY_FLOCK_DPS * 0.45),
              x: victim.x,
              y: victim.y + 0.5,
              z: victim.z,
            });
          }
          this.applyDamage(
            victim,
            ANGRY_FLOCK_DPS * safeDt,
            civ.id,
            "The Angry Flock",
            "flock",
            true
          );
        }
      }
    }

    // Check match end conditions
    const aliveAgents = this.agents.filter((a) => a.alive);
    if (aliveAgents.length <= 1 || this.timeRemaining <= 0) {
      this.endMatch(aliveAgents.length <= 1 ? "last_standing" : "time_up");
    }
  }

  private processAgentInput(
    agent: AgentState,
    input: PlayerInput,
    dt: number,
    boxes: StaticBox[]
  ): void {
    // Handle Auto-Blend for human players
    let moveX = Math.max(-1, Math.min(1, input.moveX));
    let moveZ = Math.max(-1, Math.min(1, input.moveZ));
    let sprint = input.sprint;
    let peck = input.peck;
    let weapon = input.weapon;
    const camYaw = input.yaw;
    let moveYaw = camYaw;

    const manualMoving = Math.hypot(moveX, moveZ) > 0.14;
    if (!agent.isBot && input.autoBlend && !manualMoving && !input.fire) {
      agent.autoBlend = true;
      weapon = "none"; // Put gun away automatically when blending!
      sprint = false;
      const blendCtrl = this.autoBlends.get(agent.id);
      if (blendCtrl) {
        const b = blendCtrl.update(agent, dt);
        moveX = b.moveX;
        moveZ = b.moveZ;
        moveYaw = b.yaw;
        peck = peck || b.peck;
      }
    } else {
      agent.autoBlend = false;
    }

    // Apply weapon & iconic aviator sunglasses!
    if (weapon !== "none" && !WEAPONS[weapon]) {
      weapon = "none";
    }
    agent.weapon = weapon;
    agent.sunglasses = weapon !== "none";
    agent.binoculars = !agent.sunglasses && input.binoculars;
    agent.pitch = Math.max(-1.15, Math.min(1.05, input.pitch));

    // Movement vector relative to moveYaw (forward = +sin(yaw), +cos(yaw))
    const sinY = Math.sin(moveYaw);
    const cosY = Math.cos(moveYaw);
    // Right vector for left-handed look: (-cosY, sinY)
    const rightX = -cosY;
    const rightZ = sinY;

    let worldDx = sinY * moveZ + rightX * moveX;
    let worldDz = cosY * moveZ + rightZ * moveX;
    const moveMag = Math.hypot(worldDx, worldDz);

    // Decouple body facing (agent.yaw) from camera yaw when unarmed so
    // pressing A/D smoothly turns the pigeon instead of crab-strafing!
    if (agent.autoBlend) {
      agent.yaw = moveYaw;
    } else if (agent.weapon !== "none" || agent.binoculars || agent.isBot) {
      agent.yaw = camYaw;
    } else if (moveMag > 0.05 && !peck) {
      const targetYaw = Math.atan2(worldDx, worldDz);
      let diff = targetYaw - agent.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const maxTurn = 11 * dt;
      if (Math.abs(diff) <= maxTurn) agent.yaw = targetYaw;
      else agent.yaw += Math.sign(diff) * maxTurn;
    }

    const speed =
      sprint && !peck && !agent.binoculars
        ? AGENT_SPRINT_SPEED
        : AGENT_WALK_SPEED;

    if (moveMag > 0.01 && !peck) {
      const clampedMag = Math.min(1, moveMag);
      worldDx = (worldDx / moveMag) * clampedMag * speed;
      worldDz = (worldDz / moveMag) * clampedMag * speed;
    } else {
      worldDx = 0;
      worldDz = 0;
    }

    agent.vx = worldDx;
    agent.vz = worldDz;

    // Hop
    const groundNow = getGroundY(agent.x, agent.z, agent.y, boxes);
    const onGround = agent.y <= groundNow + 0.05;
    if (input.hop && onGround && agent.hopCooldown <= 0) {
      agent.vy = HOP_VY;
      agent.hopCooldown = 0.45;
    }

    // Gravity
    agent.vy += GRAVITY * dt;
    agent.y += agent.vy * dt;

    // Horizontal move + collision
    const resolved = resolveHorizontalCollision(
      agent.x + agent.vx * dt,
      agent.y,
      agent.z + agent.vz * dt,
      PIGEON_RADIUS,
      boxes
    );
    agent.x = resolved.x;
    agent.z = resolved.z;

    const newGround = getGroundY(agent.x, agent.z, agent.y, boxes);
    if (agent.y <= newGround) {
      agent.y = newGround;
      agent.vy = 0;
    }

    // Visual state & animation phase
    const actualSpeed = Math.hypot(agent.vx, agent.vz);
    if (agent.y > newGround + 0.12) {
      agent.state = "hop";
      agent.animPhase += dt * 15;
    } else if (peck) {
      agent.state = "peck";
      agent.animPhase += dt * 8.5;
    } else if (actualSpeed > AGENT_WALK_SPEED + 0.9) {
      agent.state = "sprint";
      agent.animPhase += dt * 15;
    } else if (actualSpeed > 0.25) {
      agent.state = "walk";
      agent.animPhase += dt * 9.5;
    } else {
      agent.state = "idle";
      agent.animPhase += dt * 2.2;
    }

    // Breadcrumb pecking refills ammo!
    if (peck && agent.peckCooldown <= 0) {
      const crumb = this.breadcrumbs.find(
        (c) =>
          c.active &&
          Math.hypot(c.x - agent.x, c.z - agent.z) <= CRUMB_INTERACT_RADIUS
      );
      if (crumb) {
        crumb.active = false;
        crumb.respawnAt = this.timeElapsed + CRUMB_RESPAWN_SEC;
        agent.peckCooldown = 0.7;

        // Track suspicious consecutive vacuuming of breadcrumbs
        if (this.timeElapsed - agent.lastCrumbTime < 9) {
          agent.crumbStreak++;
        } else {
          agent.crumbStreak = 1;
        }
        agent.lastCrumbTime = this.timeElapsed;

        const suspicious = agent.crumbStreak >= 3;
        if (suspicious) {
          agent.exposedUntil = Math.max(
            agent.exposedUntil,
            this.timeElapsed + 3.0
          );
        }

        // Refill all weapons
        (Object.keys(WEAPONS) as EquippableWeaponId[]).forEach((wid) => {
          const spec = WEAPONS[wid];
          agent.ammo[wid] = Math.min(spec.maxAmmo, agent.ammo[wid] + spec.crumbRefill);
        });

        this.events.push({
          type: "crumb_eaten",
          agentId: agent.id,
          crumbId: crumb.id,
          x: crumb.x,
          z: crumb.z,
          suspicious,
        });
      }
    }

    // Firing weapon
    if (input.fire && agent.weapon !== "none" && agent.fireCooldown <= 0) {
      this.fireWeapon(agent, input, boxes);
    }
  }

  private fireWeapon(
    agent: AgentState,
    input: PlayerInput,
    boxes: StaticBox[]
  ): void {
    const weaponId = agent.weapon;
    if (weaponId === "none") return;
    const spec = WEAPONS[weaponId];
    if (agent.ammo[weaponId] <= 0) {
      agent.fireCooldown = 0.25;
      return;
    }

    agent.ammo[weaponId]--;
    agent.fireCooldown = spec.fireRate;
    agent.recoil = 1.0;

    // Brief cover exposure when firing
    agent.exposedUntil = Math.max(agent.exposedUntil, this.timeElapsed + 2.2);

    // Origin near pigeon's beak/wing
    const ox =
      input.aimOriginX !== undefined &&
      Math.hypot(input.aimOriginX - agent.x, input.aimOriginZ! - agent.z) < 2.2
        ? input.aimOriginX
        : agent.x + Math.sin(agent.yaw) * 0.45;
    const oy =
      input.aimOriginY !== undefined &&
      Math.abs(input.aimOriginY - (agent.y + PIGEON_EYE_HEIGHT)) < 1.5
        ? input.aimOriginY
        : agent.y + PIGEON_EYE_HEIGHT;
    const oz =
      input.aimOriginZ !== undefined &&
      Math.hypot(input.aimOriginX! - agent.x, input.aimOriginZ - agent.z) < 2.2
        ? input.aimOriginZ
        : agent.z + Math.cos(agent.yaw) * 0.45;

    let dLen = Math.hypot(input.aimDirX, input.aimDirY, input.aimDirZ);
    let baseDx = dLen > 0.001 ? input.aimDirX / dLen : Math.sin(agent.yaw);
    let baseDy = dLen > 0.001 ? input.aimDirY / dLen : 0;
    let baseDz = dLen > 0.001 ? input.aimDirZ / dLen : Math.cos(agent.yaw);

    // Scare nearby civilians
    for (const civ of this.civilians) {
      if (!civ.alive || (civ.angryTargetId && this.timeElapsed < civ.angryUntil))
        continue;
      const dist = Math.hypot(civ.x - agent.x, civ.z - agent.z);
      if (dist < 10.5) {
        civ.scaredUntil = this.timeElapsed + 2.4;
        const awayX = civ.x - agent.x;
        const awayZ = civ.z - agent.z;
        const len = Math.hypot(awayX, awayZ) || 1;
        civ.targetX = civ.x + (awayX / len) * 6.5;
        civ.targetZ = civ.z + (awayZ / len) * 6.5;
      }
    }

    if (spec.isExplosive && spec.rocketSpeed) {
      const id = `r-${this.nextRocketId++}`;
      this.rockets.push({
        id,
        ownerId: agent.id,
        x: ox + baseDx * 0.6,
        y: oy + baseDy * 0.6,
        z: oz + baseDz * 0.6,
        vx: baseDx * spec.rocketSpeed,
        vy: baseDy * spec.rocketSpeed,
        vz: baseDz * spec.rocketSpeed,
        ttl: 3.0,
      });
      this.events.push({
        type: "shot",
        shooterId: agent.id,
        weapon: weaponId,
        ox,
        oy,
        oz,
        tx: ox + baseDx * 4,
        ty: oy + baseDy * 4,
        tz: oz + baseDz * 4,
      });
      return;
    }

    // Hitscan pellets
    for (let p = 0; p < spec.pellets; p++) {
      let dx = baseDx + (Math.random() - 0.5) * spec.spread * 2;
      let dy = baseDy + (Math.random() - 0.5) * spec.spread * 1.4;
      let dz = baseDz + (Math.random() - 0.5) * spec.spread * 2;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len;
      dy /= len;
      dz /= len;

      const boxHit = raycastBoxes(ox, oy, oz, dx, dy, dz, spec.range, boxes);
      let maxT = boxHit ? boxHit.distance : spec.range;

      // Also check floor hit
      if (dy < -0.001) {
        const floorT = -oy / dy;
        if (floorT > 0 && floorT < maxT) {
          maxT = floorT;
        }
      }

      let hitAgent: AgentState | null = null;
      let hitCiv: CivilianState | null = null;
      let bestT = maxT;

      for (const target of this.agents) {
        if (target.id === agent.id || !target.alive) continue;
        const t = raySphereDistance(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          target.x,
          target.y + 0.48,
          target.z,
          PIGEON_HIT_RADIUS,
          bestT
        );
        if (t !== null && t < bestT) {
          bestT = t;
          hitAgent = target;
          hitCiv = null;
        }
      }

      for (const civ of this.civilians) {
        if (!civ.alive) continue;
        const t = raySphereDistance(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          civ.x,
          civ.y + 0.45,
          civ.z,
          PIGEON_HIT_RADIUS * 0.92,
          bestT
        );
        if (t !== null && t < bestT) {
          bestT = t;
          hitCiv = civ;
          hitAgent = null;
        }
      }

      const tx = ox + dx * bestT;
      const ty = oy + dy * bestT;
      const tz = oz + dz * bestT;

      this.events.push({
        type: "shot",
        shooterId: agent.id,
        weapon: weaponId,
        ox,
        oy,
        oz,
        tx,
        ty,
        tz,
        silent: p > 0 ? true : undefined,
      });

      if (hitAgent) {
        this.events.push({
          type: "hit",
          attackerId: agent.id,
          targetId: hitAgent.id,
          targetKind: "agent",
          damage: spec.damage,
          x: tx,
          y: ty,
          z: tz,
        });
        this.events.push({
          type: "feather_burst",
          x: tx,
          y: ty,
          z: tz,
          count: 14,
          colorSeed: hitAgent.colorSeed,
        });
        this.applyDamage(
          hitAgent,
          spec.damage,
          agent.id,
          agent.name,
          weaponId,
          true
        );
      } else if (hitCiv) {
        this.events.push({
          type: "hit",
          attackerId: agent.id,
          targetId: hitCiv.id,
          targetKind: "civilian",
          damage: spec.damage,
          x: tx,
          y: ty,
          z: tz,
        });
        this.events.push({
          type: "feather_burst",
          x: tx,
          y: ty,
          z: tz,
          count: 18,
          colorSeed: hitCiv.colorSeed,
        });
        hitCiv.hp = Math.max(0, hitCiv.hp - spec.damage);
        if (hitCiv.alive && hitCiv.hp <= 0) {
          hitCiv.alive = false;
          hitCiv.state = "dead";
          agent.civilianKills++;
          this.events.push({
            type: "kill",
            attackerId: agent.id,
            attackerName: agent.name,
            victimId: hitCiv.id,
            victimName: "Innocent Pigeon",
            victimKind: "civilian",
            weapon: weaponId,
            x: hitCiv.x,
            y: hitCiv.y + 0.5,
            z: hitCiv.z,
          });
          this.triggerAngryFlock(agent, hitCiv.x, hitCiv.z);
        } else if (hitCiv.alive) {
          hitCiv.scaredUntil = Math.max(hitCiv.scaredUntil, this.timeElapsed + 3.0);
        }
      }
    }
  }

  private updateRockets(dt: number, boxes: StaticBox[]): void {
    const remaining: RocketState[] = [];
    for (const r of this.rockets) {
      r.ttl -= dt;
      const speed = Math.hypot(r.vx, r.vy, r.vz);
      const stepDist = speed * dt;
      const dx = r.vx / speed;
      const dy = r.vy / speed;
      const dz = r.vz / speed;

      let exploded = r.ttl <= 0;
      let ex = r.x;
      let ey = r.y;
      let ez = r.z;

      const boxHit = raycastBoxes(r.x, r.y, r.z, dx, dy, dz, stepDist, boxes);
      if (boxHit) {
        exploded = true;
        ex = boxHit.x;
        ey = boxHit.y;
        ez = boxHit.z;
      }

      if (!exploded) {
        for (const a of this.agents) {
          if (!a.alive || a.id === r.ownerId) continue;
          const t = raySphereDistance(
            r.x,
            r.y,
            r.z,
            dx,
            dy,
            dz,
            a.x,
            a.y + 0.5,
            a.z,
            PIGEON_HIT_RADIUS + 0.25,
            stepDist
          );
          if (t !== null) {
            exploded = true;
            ex = r.x + dx * t;
            ey = r.y + dy * t;
            ez = r.z + dz * t;
            break;
          }
        }
      }

      if (!exploded) {
        for (const civ of this.civilians) {
          if (!civ.alive) continue;
          const t = raySphereDistance(
            r.x,
            r.y,
            r.z,
            dx,
            dy,
            dz,
            civ.x,
            civ.y + 0.45,
            civ.z,
            PIGEON_HIT_RADIUS + 0.18,
            stepDist
          );
          if (t !== null) {
            exploded = true;
            ex = r.x + dx * t;
            ey = r.y + dy * t;
            ez = r.z + dz * t;
            break;
          }
        }
      }

      if (!exploded) {
        const nx = r.x + r.vx * dt;
        const ny = r.y + r.vy * dt;
        const nz = r.z + r.vz * dt;
        if (ny <= 0.15) {
          exploded = true;
          ex = nx;
          ey = 0.2;
          ez = nz;
        } else {
          r.x = nx;
          r.y = ny;
          r.z = nz;
        }
      }

      if (exploded) {
        this.detonateRocket(r.ownerId, ex, ey, ez);
      } else {
        remaining.push(r);
      }
    }
    this.rockets = remaining;
  }

  private detonateRocket(ownerId: string, x: number, y: number, z: number): void {
    const spec = WEAPONS.bazooka;
    const radius = spec.splashRadius ?? 4.8;
    const owner = this.agents.find((a) => a.id === ownerId);
    const ownerName = owner ? owner.name : "Agent";

    this.events.push({
      type: "explosion",
      ownerId,
      x,
      y,
      z,
      radius,
    });

    // Shatter nearby destructible brick chimneys!
    for (const ch of this.chimneys) {
      if (!ch.intact) continue;
      const dist = Math.hypot(ch.x - x, ch.z - z);
      if (dist <= radius + 1.0) {
        ch.intact = false;
        ch.hp = 0;
        this.events.push({
          type: "chimney_destroyed",
          chimneyId: ch.id,
          x: ch.x,
          y: 1.6,
          z: ch.z,
        });
      }
    }

    // Splash damage to agents
    for (const a of this.agents) {
      if (!a.alive) continue;
      const dist = Math.hypot(a.x - x, a.y + 0.45 - y, a.z - z);
      if (dist <= radius) {
        const falloff = Math.max(0.25, 1 - dist / (radius * 1.15));
        const dmg = Math.round(spec.damage * falloff);
        this.events.push({
          type: "hit",
          attackerId: ownerId,
          targetId: a.id,
          targetKind: "agent",
          damage: dmg,
          x: a.x,
          y: a.y + 0.5,
          z: a.z,
        });
        this.events.push({
          type: "feather_burst",
          x: a.x,
          y: a.y + 0.5,
          z: a.z,
          count: 16,
          colorSeed: a.colorSeed,
        });
        this.applyDamage(a, dmg, ownerId, ownerName, "bazooka", true);
      }
    }

    // Splash damage to civilians
    let civHitCount = 0;
    for (const civ of this.civilians) {
      if (!civ.alive) continue;
      const dist = Math.hypot(civ.x - x, civ.z - z);
      if (dist <= radius * 0.92) {
        civ.alive = false;
        civ.state = "dead";
        civHitCount++;
        this.events.push({
          type: "feather_burst",
          x: civ.x,
          y: civ.y + 0.5,
          z: civ.z,
          count: 14,
          colorSeed: civ.colorSeed,
        });
      }
    }
    if (civHitCount > 0 && owner) {
      owner.civilianKills += civHitCount;
      if (owner.alive) {
        this.triggerAngryFlock(owner, x, z);
      }
    }
  }

  private triggerAngryFlock(offender: AgentState, x: number, z: number): void {
    offender.angryTargetUntil = this.timeElapsed + ANGRY_FLOCK_DURATION_SEC;
    offender.exposedUntil = Math.max(
      offender.exposedUntil,
      this.timeElapsed + ANGRY_FLOCK_EXPOSE_SEC
    );

    const candidates = this.civilians
      .filter((c) => c.alive)
      .sort(
        (a, b) =>
          Math.hypot(a.x - offender.x, a.z - offender.z) -
          Math.hypot(b.x - offender.x, b.z - offender.z)
      )
      .slice(0, ANGRY_FLOCK_COUNT);

    for (const c of candidates) {
      c.angryTargetId = offender.id;
      c.angryUntil = this.timeElapsed + ANGRY_FLOCK_DURATION_SEC;
      c.state = "angry";
    }

    if (candidates.length > 0) {
      this.events.push({
        type: "angry_flock",
        targetId: offender.id,
        count: candidates.length,
        x,
        z,
      });
    }
  }

  private applyDamage(
    victim: AgentState,
    amount: number,
    attackerId: string,
    attackerName: string,
    weapon: EquippableWeaponId | "flock",
    allowKillCredit: boolean
  ): void {
    if (!victim.alive) return;
    victim.hp = Math.max(0, victim.hp - amount);
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.state = "dead";
      victim.sunglasses = false;
      victim.weapon = "none";

      if (allowKillCredit && attackerId !== victim.id && weapon !== "flock") {
        const attacker = this.agents.find((a) => a.id === attackerId);
        if (attacker) attacker.kills++;
      }

      this.events.push({
        type: "kill",
        attackerId,
        attackerName,
        victimId: victim.id,
        victimName: victim.name,
        victimKind: "agent",
        weapon,
        x: victim.x,
        y: victim.y + 0.5,
        z: victim.z,
      });
    }
  }

  private endMatch(reason: "last_standing" | "time_up"): void {
    if (this.phase === "ended") return;
    this.phase = "ended";

    const rankings: MatchRankingEntry[] = [...this.agents]
      .sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (a.kills !== b.kills) return b.kills - a.kills;
        if (a.hp !== b.hp) return b.hp - a.hp;
        return a.civilianKills - b.civilianKills;
      })
      .map((a) => ({
        id: a.id,
        name: a.name,
        isBot: a.isBot,
        alive: a.alive,
        kills: a.kills,
        civilianKills: a.civilianKills,
        hp: Math.round(a.hp),
      }));

    const top = rankings[0] ?? null;
    this.events.push({
      type: "match_end",
      winnerId: top ? top.id : null,
      winnerName: top ? top.name : null,
      reason,
      rankings,
    });
  }

  getSnapshot(includeCivilians = true): MatchSnapshot {
    const snap: MatchSnapshot = {
      tick: this.tickCount,
      timeRemaining: this.timeRemaining,
      phase: this.phase,
      discoMode: this.config.discoMode,
      agents: this.agents.map((a) => ({
        id: a.id,
        name: a.name,
        isBot: a.isBot,
        x: Number(a.x.toFixed(2)),
        y: Number(a.y.toFixed(2)),
        z: Number(a.z.toFixed(2)),
        yaw: Number(a.yaw.toFixed(3)),
        pitch: Number(a.pitch.toFixed(3)),
        hp: Math.round(a.hp),
        maxHp: a.maxHp,
        alive: a.alive,
        weapon: a.weapon,
        sunglasses: a.sunglasses,
        binoculars: a.binoculars,
        autoBlend: a.autoBlend,
        state: a.state,
        ammo: { ...a.ammo },
        kills: a.kills,
        civilianKills: a.civilianKills,
        angryActive: this.timeElapsed < a.angryTargetUntil,
        exposed: this.timeElapsed < a.exposedUntil,
        recoil: Number(a.recoil.toFixed(2)),
        animPhase: Number(a.animPhase.toFixed(2)),
        colorSeed: a.colorSeed,
        radarReveal: this.timeElapsed < a.radarRevealUntil,
      })),
      chimneys: this.chimneys.map((c) => ({ id: c.id, intact: c.intact })),
      breadcrumbs: this.breadcrumbs.map((b) => ({ id: b.id, active: b.active })),
      rockets: this.rockets.map((r) => ({
        id: r.id,
        x: Number(r.x.toFixed(2)),
        y: Number(r.y.toFixed(2)),
        z: Number(r.z.toFixed(2)),
        vx: Number(r.vx.toFixed(2)),
        vy: Number(r.vy.toFixed(2)),
        vz: Number(r.vz.toFixed(2)),
      })),
    };

    if (includeCivilians) {
      snap.civilians = this.civilians.map((c) => ({
        id: c.id,
        x: Number(c.x.toFixed(2)),
        y: Number(c.y.toFixed(2)),
        z: Number(c.z.toFixed(2)),
        yaw: Number(c.yaw.toFixed(3)),
        state: c.state,
        alive: c.alive,
        animPhase: Number(c.animPhase.toFixed(2)),
        colorSeed: c.colorSeed,
        angry: Boolean(c.angryTargetId && this.timeElapsed < c.angryUntil),
      }));
    }

    return snap;
  }
}
