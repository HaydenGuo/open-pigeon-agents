import {
  AGENT_WALK_SPEED,
  ANGRY_SPEED,
  CIVILIAN_WALK_SPEED,
  PIGEON_EYE_HEIGHT,
  PIGEON_RADIUS,
  SCARED_SPEED,
} from "./constants.js";
import {
  ROOF_WAYPOINTS,
  getGroundY,
  hasLineOfSight,
  resolveHorizontalCollision,
} from "./map.js";
import type {
  AgentState,
  BotDifficulty,
  BreadcrumbState,
  ChimneyState,
  CivilianState,
  EquippableWeaponId,
  PlayerInput,
  StaticBox,
  WeaponId,
} from "./types.js";

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function moveAngleToward(current: number, target: number, maxStep: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

function pickRandomWaypoint(): { x: number; z: number } {
  const wp = ROOF_WAYPOINTS[Math.floor(Math.random() * ROOF_WAYPOINTS.length)];
  const jitterX = (Math.random() - 0.5) * 3.4;
  const jitterZ = (Math.random() - 0.5) * 3.4;
  return { x: wp.x + jitterX, z: wp.z + jitterZ };
}

export function updateCivilianAI(
  civ: CivilianState,
  dt: number,
  now: number,
  agents: AgentState[],
  boxes: StaticBox[]
): number {
  if (!civ.alive) return 0;
  let peckDamageToTargetId = 0;

  // Check angry flock state
  if (civ.angryTargetId && now < civ.angryUntil) {
    const target = agents.find((a) => a.id === civ.angryTargetId && a.alive);
    if (target) {
      civ.state = "angry";
      const dx = target.x - civ.x;
      const dz = target.z - civ.z;
      const dist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dx, dz);
      civ.yaw = moveAngleToward(civ.yaw, desiredYaw, 8.5 * dt);
      if (dist > 0.85) {
        const move = ANGRY_SPEED * dt;
        const resolved = resolveHorizontalCollision(
          civ.x + (dx / dist) * move,
          civ.y,
          civ.z + (dz / dist) * move,
          PIGEON_RADIUS * 0.9,
          boxes
        );
        civ.x = resolved.x;
        civ.z = resolved.z;
      } else {
        peckDamageToTargetId = 1;
      }
      civ.animPhase += dt * 16;
      const groundY = getGroundY(civ.x, civ.z, civ.y, boxes);
      civ.y = groundY;
      return peckDamageToTargetId;
    } else {
      civ.angryTargetId = null;
    }
  } else if (civ.angryTargetId) {
    civ.angryTargetId = null;
    civ.state = "idle";
    civ.stateTimer = 0.8;
  }

  // Scared flutter away from gunfire/explosion
  if (now < civ.scaredUntil) {
    civ.state = "scared";
    const dx = civ.targetX - civ.x;
    const dz = civ.targetZ - civ.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.4) {
      civ.yaw = moveAngleToward(civ.yaw, Math.atan2(dx, dz), 9 * dt);
      const move = SCARED_SPEED * dt;
      const resolved = resolveHorizontalCollision(
        civ.x + (dx / dist) * move,
        civ.y,
        civ.z + (dz / dist) * move,
        PIGEON_RADIUS * 0.9,
        boxes
      );
      civ.x = resolved.x;
      civ.z = resolved.z;
    } else {
      const wp = pickRandomWaypoint();
      civ.targetX = wp.x;
      civ.targetZ = wp.z;
    }
    civ.animPhase += dt * 18;
    civ.y = getGroundY(civ.x, civ.z, civ.y, boxes);
    return 0;
  }

  civ.stateTimer -= dt;
  if (civ.state === "walk") {
    const dx = civ.targetX - civ.x;
    const dz = civ.targetZ - civ.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.6 || civ.stateTimer <= 0) {
      const roll = Math.random();
      if (roll < 0.48) {
        civ.state = "peck";
        civ.stateTimer = 1.2 + Math.random() * 1.8;
      } else {
        civ.state = "idle";
        civ.stateTimer = 0.9 + Math.random() * 2.2;
      }
    } else {
      const desiredYaw = Math.atan2(dx, dz);
      civ.yaw = moveAngleToward(civ.yaw, desiredYaw, 4.2 * dt);
      const move = CIVILIAN_WALK_SPEED * dt;
      const nx = civ.x + Math.sin(civ.yaw) * move;
      const nz = civ.z + Math.cos(civ.yaw) * move;
      const resolved = resolveHorizontalCollision(
        nx,
        civ.y,
        nz,
        PIGEON_RADIUS * 0.9,
        boxes
      );
      // If stuck on a wall, choose a new waypoint
      if (Math.hypot(resolved.x - civ.x, resolved.z - civ.z) < move * 0.25) {
        const wp = pickRandomWaypoint();
        civ.targetX = wp.x;
        civ.targetZ = wp.z;
      }
      civ.x = resolved.x;
      civ.z = resolved.z;
      civ.animPhase += dt * 9.5;
    }
  } else if (civ.state === "peck") {
    civ.animPhase += dt * 8;
    if (civ.stateTimer <= 0) {
      const wp = pickRandomWaypoint();
      civ.targetX = wp.x;
      civ.targetZ = wp.z;
      civ.state = "walk";
      civ.stateTimer = 4 + Math.random() * 5;
    }
  } else {
    // idle
    civ.animPhase += dt * 2.2;
    if (civ.stateTimer <= 0) {
      if (Math.random() < 0.3) {
        civ.state = "peck";
        civ.stateTimer = 1.1 + Math.random() * 1.6;
      } else {
        const wp = pickRandomWaypoint();
        civ.targetX = wp.x;
        civ.targetZ = wp.z;
        civ.state = "walk";
        civ.stateTimer = 4.5 + Math.random() * 5.5;
      }
    }
  }

  civ.y = getGroundY(civ.x, civ.z, civ.y, boxes);
  return 0;
}

interface DiffProfile {
  suspicionThreshold: number;
  reactionDelay: number;
  aimJitter: number;
  visionRange: number;
  sightFovCos: number;
}

const DIFFICULTY_PROFILES: Record<BotDifficulty, DiffProfile> = {
  easy: {
    suspicionThreshold: 84,
    reactionDelay: 0.78,
    aimJitter: 0.14,
    visionRange: 20,
    sightFovCos: Math.cos((110 * Math.PI) / 180 / 2),
  },
  normal: {
    suspicionThreshold: 66,
    reactionDelay: 0.44,
    aimJitter: 0.072,
    visionRange: 25,
    sightFovCos: Math.cos((125 * Math.PI) / 180 / 2),
  },
  hard: {
    suspicionThreshold: 52,
    reactionDelay: 0.24,
    aimJitter: 0.036,
    visionRange: 30,
    sightFovCos: Math.cos((145 * Math.PI) / 180 / 2),
  },
};

export class AutoBlendController {
  private mode: "idle" | "walk" | "peck" = "idle";
  private timer = 0.6;
  private targetX = 0;
  private targetZ = 0;
  private initialized = false;

  update(
    agent: AgentState,
    dt: number
  ): { moveX: number; moveZ: number; yaw: number; peck: boolean } {
    if (!this.initialized) {
      const wp = pickRandomWaypoint();
      this.targetX = wp.x;
      this.targetZ = wp.z;
      this.mode = "walk";
      this.timer = 3 + Math.random() * 3;
      this.initialized = true;
    }

    this.timer -= dt;
    if (this.mode === "walk") {
      const dx = this.targetX - agent.x;
      const dz = this.targetZ - agent.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.9 || this.timer <= 0) {
        if (Math.random() < 0.55) {
          this.mode = "peck";
          this.timer = 1.2 + Math.random() * 1.4;
        } else {
          this.mode = "idle";
          this.timer = 0.8 + Math.random() * 1.6;
        }
        return { moveX: 0, moveZ: 0, yaw: agent.yaw, peck: this.mode === "peck" };
      }
      const desiredYaw = Math.atan2(dx, dz);
      const nextYaw = moveAngleToward(agent.yaw, desiredYaw, 3.8 * dt);
      return {
        moveX: 0,
        moveZ: 1,
        yaw: nextYaw,
        peck: false,
      };
    }

    if (this.mode === "peck") {
      if (this.timer <= 0) {
        const wp = pickRandomWaypoint();
        this.targetX = wp.x;
        this.targetZ = wp.z;
        this.mode = "walk";
        this.timer = 3.5 + Math.random() * 4.5;
      }
      return { moveX: 0, moveZ: 0, yaw: agent.yaw, peck: true };
    }

    // idle
    if (this.timer <= 0) {
      const wp = pickRandomWaypoint();
      this.targetX = wp.x;
      this.targetZ = wp.z;
      this.mode = "walk";
      this.timer = 3.5 + Math.random() * 4.5;
    }
    return { moveX: 0, moveZ: 0, yaw: agent.yaw, peck: false };
  }
}

export class AgentAIBrain {
  private suspicion = new Map<string, number>();
  private lastYaw = new Map<string, number>();
  private targetId: string | null = null;
  private mode: "blending" | "engaging" | "seeking_crumb" = "blending";
  private subState: "idle" | "walk" | "peck" = "walk";
  private timer = 1.2;
  private reactionTimer = 0;
  private targetX = 0;
  private targetZ = 0;
  private engageTimer = 0;
  private seq = 0;
  private difficulty: BotDifficulty;

  constructor(difficulty: BotDifficulty) {
    this.difficulty = difficulty;
    const wp = pickRandomWaypoint();
    this.targetX = wp.x;
    this.targetZ = wp.z;
  }

  think(
    me: AgentState,
    dt: number,
    now: number,
    agents: AgentState[],
    breadcrumbs: BreadcrumbState[],
    chimneys: ChimneyState[],
    boxes: StaticBox[]
  ): PlayerInput {
    this.seq++;
    const profile = DIFFICULTY_PROFILES[this.difficulty];
    const forwardX = Math.sin(me.yaw);
    const forwardZ = Math.cos(me.yaw);

    // 1. Fair vision perception — NO wallhacks!
    for (const other of agents) {
      if (other.id === me.id || !other.alive) {
        this.suspicion.delete(other.id);
        continue;
      }

      const prevSusp = this.suspicion.get(other.id) ?? 0;
      const dx = other.x - me.x;
      const dz = other.z - me.z;
      const dist = Math.hypot(dx, dz);

      const prevYaw = this.lastYaw.get(other.id) ?? other.yaw;
      const yawDelta = Math.abs(normalizeAngle(other.yaw - prevYaw)) / Math.max(dt, 0.001);
      this.lastYaw.set(other.id, other.yaw);

      let visible = false;
      if (dist <= profile.visionRange && dist > 0.01) {
        const dot = (dx * forwardX + dz * forwardZ) / dist;
        if (dot >= profile.sightFovCos || dist < 6.5 || other.exposedUntil > now) {
          if (
            hasLineOfSight(
              me.x,
              me.y + PIGEON_EYE_HEIGHT,
              me.z,
              other.x,
              other.y + PIGEON_EYE_HEIGHT,
              other.z,
              boxes
            )
          ) {
            visible = true;
          }
        }
      }

      if (!visible) {
        this.suspicion.set(other.id, Math.max(0, prevSusp - 3.5 * dt));
        continue;
      }

      let nextSusp = prevSusp;
      const speed = Math.hypot(other.vx, other.vz);

      if (other.sunglasses || other.weapon !== "none") {
        nextSusp = 100;
      } else if (other.exposedUntil > now || other.angryTargetUntil > now) {
        nextSusp = 100;
      } else {
        if (speed > AGENT_WALK_SPEED + 1.1) {
          nextSusp += 46 * dt;
        }
        if (other.binoculars) {
          nextSusp += 26 * dt;
        }
        if (yawDelta > 4.2) {
          nextSusp += 20 * dt;
        }
        // Subtle decay if acting completely innocent
        if (speed <= AGENT_WALK_SPEED + 0.3 && !other.binoculars) {
          nextSusp = Math.max(0, nextSusp - 6 * dt);
        }
      }
      this.suspicion.set(other.id, Math.min(100, nextSusp));
    }

    // 2. Pick highest suspicion visible enemy
    let bestTarget: AgentState | null = null;
    let bestScore = profile.suspicionThreshold;
    for (const other of agents) {
      if (other.id === me.id || !other.alive) continue;
      const score = this.suspicion.get(other.id) ?? 0;
      const dist = Math.hypot(other.x - me.x, other.z - me.z);
      if (score >= bestScore && dist < profile.visionRange + 4) {
        const los = hasLineOfSight(
          me.x,
          me.y + PIGEON_EYE_HEIGHT,
          me.z,
          other.x,
          other.y + PIGEON_EYE_HEIGHT,
          other.z,
          boxes
        );
        if (los) {
          bestScore = score;
          bestTarget = other;
        }
      }
    }

    const totalAmmo =
      me.ammo.revolver + me.ammo.shotgun + me.ammo.smg + me.ammo.bazooka;

    // 3. Mode transitions
    if (bestTarget && totalAmmo > 0) {
      if (this.targetId !== bestTarget.id) {
        this.targetId = bestTarget.id;
        this.reactionTimer = profile.reactionDelay;
      }
      this.mode = "engaging";
      this.engageTimer = 3.2;
    } else if (this.mode === "engaging") {
      this.engageTimer -= dt;
      if (this.engageTimer <= 0 || !bestTarget || totalAmmo <= 0) {
        this.mode = "blending";
        this.targetId = null;
      }
    } else if (totalAmmo <= 1) {
      this.mode = "seeking_crumb";
    } else if (this.mode === "seeking_crumb" && totalAmmo >= 5) {
      this.mode = "blending";
    }

    // 4. Produce input based on mode
    if (this.mode === "engaging" && bestTarget) {
      this.reactionTimer = Math.max(0, this.reactionTimer - dt);
      const dx = bestTarget.x - me.x;
      const dy = bestTarget.y + 0.45 - (me.y + PIGEON_EYE_HEIGHT);
      const dz = bestTarget.z - me.z;
      const dist = Math.hypot(dx, dz) || 0.01;
      const desiredYaw = Math.atan2(dx, dz);
      const nextYaw = moveAngleToward(me.yaw, desiredYaw, 7.5 * dt);
      const pitch = Math.atan2(dy, dist);

      // Choose weapon smartly based on range & intact chimneys
      const weapon = this.pickWeapon(me, dist, bestTarget, chimneys);

      // Slight strafe during firefight
      const dirX = dx / Math.hypot(dx, dy, dz);
      const dirY = dy / Math.hypot(dx, dy, dz);
      const dirZ = dz / Math.hypot(dx, dy, dz);
      const jitter = profile.aimJitter;
      const ax = dirX + (Math.random() - 0.5) * jitter;
      const ay = dirY + (Math.random() - 0.5) * jitter * 0.5;
      const az = dirZ + (Math.random() - 0.5) * jitter;
      const alen = Math.hypot(ax, ay, az) || 1;

      const strafeSign = Math.sin(now * 2.1 + me.colorSeed) >= 0 ? 1 : -1;
      const sprint = bestTarget.sunglasses || dist > 14;

      return {
        seq: this.seq,
        moveX: strafeSign * 0.65,
        moveZ: dist > 12 ? 0.45 : dist < 5 ? -0.45 : 0,
        sprint,
        yaw: nextYaw,
        pitch,
        aimDirX: ax / alen,
        aimDirY: ay / alen,
        aimDirZ: az / alen,
        fire: this.reactionTimer <= 0,
        peck: false,
        hop: Math.random() < 0.012,
        weapon,
        binoculars: false,
        autoBlend: false,
      };
    }

    if (this.mode === "seeking_crumb") {
      let nearest: BreadcrumbState | null = null;
      let nearestDist = Infinity;
      for (const c of breadcrumbs) {
        if (!c.active) continue;
        const d = Math.hypot(c.x - me.x, c.z - me.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = c;
        }
      }
      if (nearest) {
        const dx = nearest.x - me.x;
        const dz = nearest.z - me.z;
        const desiredYaw = Math.atan2(dx, dz);
        const nextYaw = moveAngleToward(me.yaw, desiredYaw, 4.5 * dt);
        return {
          seq: this.seq,
          moveX: 0,
          moveZ: nearestDist > 1.0 ? 1 : 0,
          sprint: false, // Walk naturally to avoid blowing cover!
          yaw: nextYaw,
          pitch: 0,
          aimDirX: Math.sin(nextYaw),
          aimDirY: 0,
          aimDirZ: Math.cos(nextYaw),
          fire: false,
          peck: nearestDist <= 1.5,
          hop: false,
          weapon: "none",
          binoculars: false,
          autoBlend: false,
        };
      }
    }

    // Blending mode: mimic civilian pigeon rhythm authentically!
    this.timer -= dt;
    let moveZ = 0;
    let peck = false;
    let yaw = me.yaw;

    if (this.subState === "walk") {
      const dx = this.targetX - me.x;
      const dz = this.targetZ - me.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.85 || this.timer <= 0) {
        const roll = Math.random();
        if (roll < 0.45) {
          this.subState = "peck";
          this.timer = 1.2 + Math.random() * 1.5;
        } else {
          this.subState = "idle";
          this.timer = 0.8 + Math.random() * 1.8;
        }
      } else {
        yaw = moveAngleToward(me.yaw, Math.atan2(dx, dz), 3.8 * dt);
        moveZ = 1;
      }
    } else if (this.subState === "peck") {
      peck = true;
      if (this.timer <= 0) {
        const wp = pickRandomWaypoint();
        this.targetX = wp.x;
        this.targetZ = wp.z;
        this.subState = "walk";
        this.timer = 3.5 + Math.random() * 4.5;
      }
    } else {
      if (this.timer <= 0) {
        const wp = pickRandomWaypoint();
        this.targetX = wp.x;
        this.targetZ = wp.z;
        this.subState = "walk";
        this.timer = 3.5 + Math.random() * 4.5;
      }
    }

    return {
      seq: this.seq,
      moveX: 0,
      moveZ,
      sprint: false,
      yaw,
      pitch: 0,
      aimDirX: Math.sin(yaw),
      aimDirY: 0,
      aimDirZ: Math.cos(yaw),
      fire: false,
      peck,
      hop: false,
      weapon: "none", // Keep gun holstered & sunglasses off while blending!
      binoculars: false,
      autoBlend: false,
    };
  }

  private pickWeapon(
    me: AgentState,
    dist: number,
    target: AgentState,
    chimneys: ChimneyState[]
  ): WeaponId {
    // Use Bazooka if suspect is hugging an intact chimney!
    if (me.ammo.bazooka > 0 && dist > 6) {
      const nearChimney = chimneys.some(
        (c) => c.intact && Math.hypot(c.x - target.x, c.z - target.z) < 4.0
      );
      if (nearChimney) return "bazooka";
    }
    if (dist < 7.5 && me.ammo.shotgun > 0) return "shotgun";
    if (dist >= 7.5 && dist < 17 && me.ammo.smg > 0) return "smg";
    if (me.ammo.revolver > 0) return "revolver";
    const order: EquippableWeaponId[] = ["smg", "shotgun", "bazooka", "revolver"];
    for (const w of order) {
      if (me.ammo[w] > 0) return w;
    }
    return "none";
  }
}
