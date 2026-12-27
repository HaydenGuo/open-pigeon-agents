export type WeaponId = "none" | "revolver" | "shotgun" | "smg" | "bazooka";
export type EquippableWeaponId = Exclude<WeaponId, "none">;
export type BotDifficulty = "easy" | "normal" | "hard";
export type PigeonState =
  | "idle"
  | "walk"
  | "sprint"
  | "peck"
  | "hop"
  | "scared"
  | "angry"
  | "dead";

export interface WeaponSpec {
  id: EquippableWeaponId;
  damage: number;
  pellets: number;
  fireRate: number;
  range: number;
  spread: number;
  startingAmmo: number;
  maxAmmo: number;
  crumbRefill: number;
  isExplosive?: boolean;
  splashRadius?: number;
  rocketSpeed?: number;
  chimneyDamage?: number;
}

export interface AgentState {
  id: string;
  name: string;
  isBot: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  weapon: WeaponId;
  sunglasses: boolean;
  binoculars: boolean;
  autoBlend: boolean;
  state: PigeonState;
  ammo: Record<EquippableWeaponId, number>;
  kills: number;
  civilianKills: number;
  angryTargetUntil: number;
  exposedUntil: number;
  fireCooldown: number;
  peckCooldown: number;
  hopCooldown: number;
  recoil: number;
  animPhase: number;
  colorSeed: number;
  crumbStreak: number;
  lastCrumbTime: number;
  radarRevealUntil: number;
}

export interface CivilianState {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vy: number;
  hp: number;
  state: PigeonState;
  targetX: number;
  targetZ: number;
  speed: number;
  stateTimer: number;
  angryTargetId: string | null;
  angryUntil: number;
  scaredUntil: number;
  alive: boolean;
  animPhase: number;
  colorSeed: number;
  peckCooldown: number;
}

export interface StaticBox {
  id: string;
  kind: "parapet" | "hvac" | "platform" | "watertower_leg" | "chimney";
  x: number;
  y: number; // bottom y
  z: number;
  width: number;
  depth: number;
  height: number;
  walkableTop?: boolean;
}

export interface ChimneyState {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  hp: number;
  intact: boolean;
}

export interface BreadcrumbState {
  id: string;
  x: number;
  z: number;
  active: boolean;
  respawnAt: number;
}

export interface RocketState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttl: number;
}

export type GameEvent =
  | {
      type: "shot";
      shooterId: string;
      weapon: EquippableWeaponId;
      ox: number;
      oy: number;
      oz: number;
      tx: number;
      ty: number;
      tz: number;
      silent?: boolean;
    }
  | {
      type: "explosion";
      ownerId: string;
      x: number;
      y: number;
      z: number;
      radius: number;
    }
  | {
      type: "hit";
      attackerId: string;
      targetId: string;
      targetKind: "agent" | "civilian";
      damage: number;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: "kill";
      attackerId: string;
      attackerName: string;
      victimId: string;
      victimName: string;
      victimKind: "agent" | "civilian";
      weapon: EquippableWeaponId | "flock";
      x: number;
      y: number;
      z: number;
    }
  | {
      type: "feather_burst";
      x: number;
      y: number;
      z: number;
      count: number;
      colorSeed: number;
    }
  | {
      type: "chimney_destroyed";
      chimneyId: string;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: "crumb_eaten";
      agentId: string;
      crumbId: string;
      x: number;
      z: number;
      suspicious: boolean;
    }
  | {
      type: "angry_flock";
      targetId: string;
      count: number;
      x: number;
      z: number;
    }
  | {
      type: "intel_ping";
      positions: Array<{ id: string; x: number; z: number }>;
    }
  | {
      type: "match_end";
      winnerId: string | null;
      winnerName: string | null;
      reason: "last_standing" | "time_up";
      rankings: MatchRankingEntry[];
    };

export interface MatchRankingEntry {
  id: string;
  name: string;
  isBot: boolean;
  alive: boolean;
  kills: number;
  civilianKills: number;
  hp: number;
}

export interface PlayerInput {
  seq: number;
  moveX: number; // -1..1 (camera-relative right)
  moveZ: number; // -1..1 (camera-relative forward)
  sprint: boolean;
  yaw: number;
  pitch: number;
  aimOriginX?: number;
  aimOriginY?: number;
  aimOriginZ?: number;
  aimDirX: number;
  aimDirY: number;
  aimDirZ: number;
  fire: boolean;
  peck: boolean;
  hop: boolean;
  weapon: WeaponId;
  binoculars: boolean;
  autoBlend: boolean;
}

export interface RoomConfig {
  maxAgents: number;
  civilianCount: number;
  difficulty: BotDifficulty;
  discoMode: boolean;
  matchDurationSec: number;
}

export interface MatchSnapshot {
  tick: number;
  timeRemaining: number;
  phase: "playing" | "ended";
  discoMode: boolean;
  agents: Array<{
    id: string;
    name: string;
    isBot: boolean;
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    hp: number;
    maxHp: number;
    alive: boolean;
    weapon: WeaponId;
    sunglasses: boolean;
    binoculars: boolean;
    autoBlend: boolean;
    state: PigeonState;
    ammo: Record<EquippableWeaponId, number>;
    kills: number;
    civilianKills: number;
    angryActive: boolean;
    exposed: boolean;
    recoil: number;
    animPhase: number;
    colorSeed: number;
    radarReveal: boolean;
  }>;
  civilians?: Array<{
    id: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    state: PigeonState;
    alive: boolean;
    animPhase: number;
    colorSeed: number;
    angry: boolean;
  }>;
  chimneys: Array<{
    id: string;
    intact: boolean;
  }>;
  breadcrumbs: Array<{
    id: string;
    active: boolean;
  }>;
  rockets: Array<{
    id: string;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
  }>;
}

export interface LobbyPlayerInfo {
  id: string;
  name: string;
  isHost: boolean;
  ready: boolean;
}

export interface LobbyState {
  roomCode: string;
  hostId: string;
  inMatch: boolean;
  config: RoomConfig;
  players: LobbyPlayerInfo[];
}

export type ClientMessage =
  | { type: "quick_play"; name: string }
  | { type: "create_room"; name: string; config?: Partial<RoomConfig> }
  | { type: "join_room"; name: string; roomCode: string }
  | { type: "update_config"; config: Partial<RoomConfig> }
  | { type: "start_match" }
  | { type: "input"; input: PlayerInput }
  | { type: "leave_room" }
  | { type: "ping"; ts: number };

export type ServerMessage =
  | { type: "welcome"; playerId: string }
  | { type: "lobby_state"; lobby: LobbyState }
  | { type: "match_start"; yourId: string; snapshot: MatchSnapshot; config: RoomConfig }
  | { type: "snapshot"; snapshot: MatchSnapshot }
  | { type: "events"; events: GameEvent[] }
  | { type: "error"; code: string; message: string }
  | { type: "pong"; ts: number };
