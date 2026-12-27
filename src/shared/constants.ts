import type { EquippableWeaponId, RoomConfig, WeaponSpec } from "./types.js";

export const ARENA_HALF_SIZE = 23;
export const ARENA_SIZE = ARENA_HALF_SIZE * 2;
export const PARAPET_THICKNESS = 0.8;
export const PARAPET_HEIGHT = 1.35;

export const PIGEON_RADIUS = 0.42;
export const PIGEON_HIT_RADIUS = 0.58;
export const PIGEON_HEIGHT = 0.92;
export const PIGEON_EYE_HEIGHT = 0.68;

export const CIVILIAN_WALK_SPEED = 2.2;
export const AGENT_WALK_SPEED = 2.2; // Exact match to civilian speed!
export const AGENT_SPRINT_SPEED = 5.4;
export const ANGRY_SPEED = 4.6;
export const SCARED_SPEED = 4.1;

export const GRAVITY = -22;
export const HOP_VY = 6.2;

export const AGENT_MAX_HP = 100;
export const CIVILIAN_MAX_HP = 25;

export const CRUMB_INTERACT_RADIUS = 1.75;
export const CRUMB_RESPAWN_SEC = 12;

export const ANGRY_FLOCK_COUNT = 6;
export const ANGRY_FLOCK_DURATION_SEC = 11;
export const ANGRY_FLOCK_DPS = 7.5;
export const ANGRY_FLOCK_EXPOSE_SEC = 5.5;

export const WEAPON_ORDER: EquippableWeaponId[] = [
  "revolver",
  "shotgun",
  "smg",
  "bazooka",
];

export const WEAPONS: Record<EquippableWeaponId, WeaponSpec> = {
  revolver: {
    id: "revolver",
    damage: 100, // Classic one-clean-shot elimination!
    pellets: 1,
    fireRate: 0.72,
    range: 42,
    spread: 0.012,
    startingAmmo: 6,
    maxAmmo: 18,
    crumbRefill: 3,
  },
  shotgun: {
    id: "shotgun",
    damage: 24,
    pellets: 6,
    fireRate: 0.92,
    range: 16,
    spread: 0.11,
    startingAmmo: 4,
    maxAmmo: 12,
    crumbRefill: 2,
  },
  smg: {
    id: "smg",
    damage: 22,
    pellets: 1,
    fireRate: 0.12,
    range: 30,
    spread: 0.045,
    startingAmmo: 24,
    maxAmmo: 72,
    crumbRefill: 10,
  },
  bazooka: {
    id: "bazooka",
    damage: 110,
    pellets: 1,
    fireRate: 1.75,
    range: 60,
    spread: 0.008,
    startingAmmo: 2,
    maxAmmo: 6,
    crumbRefill: 1,
    isExplosive: true,
    splashRadius: 4.8,
    rocketSpeed: 24,
    chimneyDamage: 100,
  },
};

export const DEFAULT_SOLO_CONFIG: RoomConfig = {
  maxAgents: 6,
  civilianCount: 30,
  difficulty: "normal",
  discoMode: false,
  matchDurationSec: 180,
};

export const DEFAULT_MULTI_CONFIG: RoomConfig = {
  maxAgents: 6,
  civilianCount: 28,
  difficulty: "normal",
  discoMode: false,
  matchDurationSec: 180,
};

export const BOT_CALLSIGNS = [
  "Agent Coo",
  "Wingman",
  "BreadHawk",
  "BeakZero",
  "RoofShade",
  "Feather6",
  "CrumbSpy",
  "Gutter007",
  "Aviator",
  "SkyRuse",
];

export const INTEL_PING_START_REMAINING = 32;
export const INTEL_PING_INTERVAL = 10;
export const SERVER_TICK_HZ = 20;
export const SERVER_TICK_DT = 1 / SERVER_TICK_HZ;
