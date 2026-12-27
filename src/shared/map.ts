import {
  ARENA_HALF_SIZE,
  PARAPET_HEIGHT,
  PARAPET_THICKNESS,
} from "./constants.js";
import type { BreadcrumbState, ChimneyState, StaticBox } from "./types.js";

const P = PARAPET_THICKNESS;
const H = ARENA_HALF_SIZE;

// Fixed non-destructible architectural features on "The Roof"
export const STATIC_OBSTACLES: StaticBox[] = [
  // Perimeter brick parapet walls (keep pigeons safely on rooftop)
  {
    id: "wall-n",
    kind: "parapet",
    x: 0,
    y: 0,
    z: -(H + P / 2),
    width: H * 2 + P * 2,
    depth: P,
    height: PARAPET_HEIGHT,
  },
  {
    id: "wall-s",
    kind: "parapet",
    x: 0,
    y: 0,
    z: H + P / 2,
    width: H * 2 + P * 2,
    depth: P,
    height: PARAPET_HEIGHT,
  },
  {
    id: "wall-w",
    kind: "parapet",
    x: -(H + P / 2),
    y: 0,
    z: 0,
    width: P,
    depth: H * 2,
    height: PARAPET_HEIGHT,
  },
  {
    id: "wall-e",
    kind: "parapet",
    x: H + P / 2,
    y: 0,
    z: 0,
    width: P,
    depth: H * 2,
    height: PARAPET_HEIGHT,
  },

  // 4 HVAC metal vent units (indestructible low cover, pigeons can hop on top!)
  {
    id: "hvac-nw",
    kind: "hvac",
    x: -11.5,
    y: 0,
    z: -10,
    width: 3.4,
    depth: 2.1,
    height: 1.35,
    walkableTop: true,
  },
  {
    id: "hvac-ne",
    kind: "hvac",
    x: 11.5,
    y: 0,
    z: -10,
    width: 3.4,
    depth: 2.1,
    height: 1.35,
    walkableTop: true,
  },
  {
    id: "hvac-sw",
    kind: "hvac",
    x: -11.5,
    y: 0,
    z: 10,
    width: 3.4,
    depth: 2.1,
    height: 1.35,
    walkableTop: true,
  },
  {
    id: "hvac-se",
    kind: "hvac",
    x: 11.5,
    y: 0,
    z: 10,
    width: 3.4,
    depth: 2.1,
    height: 1.35,
    walkableTop: true,
  },

  // 2 Elevated skylight / maintenance decks (hop-on height 0.85m!)
  {
    id: "plat-w",
    kind: "platform",
    x: -16.5,
    y: 0,
    z: 0,
    width: 4.4,
    depth: 6.2,
    height: 0.85,
    walkableTop: true,
  },
  {
    id: "plat-e",
    kind: "platform",
    x: 16.5,
    y: 0,
    z: 0,
    width: 4.4,
    depth: 6.2,
    height: 0.85,
    walkableTop: true,
  },

  // Iconic rooftop water tower legs near north-center landmark (0, -15.5)
  {
    id: "wt-leg-1",
    kind: "watertower_leg",
    x: -1.7,
    y: 0,
    z: -17.2,
    width: 0.45,
    depth: 0.45,
    height: 4.8,
  },
  {
    id: "wt-leg-2",
    kind: "watertower_leg",
    x: 1.7,
    y: 0,
    z: -17.2,
    width: 0.45,
    depth: 0.45,
    height: 4.8,
  },
  {
    id: "wt-leg-3",
    kind: "watertower_leg",
    x: -1.7,
    y: 0,
    z: -13.8,
    width: 0.45,
    depth: 0.45,
    height: 4.8,
  },
  {
    id: "wt-leg-4",
    kind: "watertower_leg",
    x: 1.7,
    y: 0,
    z: -13.8,
    width: 0.45,
    depth: 0.45,
    height: 4.8,
  },
];

export const WATER_TOWER_CENTER = { x: 0, z: -15.5 };

export function createInitialChimneys(): ChimneyState[] {
  const coords: Array<[string, number, number]> = [
    ["ch-1", -6.0, -5.0],
    ["ch-2", 6.0, -5.0],
    ["ch-3", -6.0, 5.0],
    ["ch-4", 6.0, 5.0],
    ["ch-5", -16.0, -16.0],
    ["ch-6", 16.0, -16.0],
    ["ch-7", -16.0, 16.0],
    ["ch-8", 16.0, 16.0],
  ];
  return coords.map(([id, x, z]) => ({
    id,
    x,
    z,
    width: 2.2,
    depth: 2.2,
    height: 3.6,
    hp: 100,
    intact: true,
  }));
}

export function createInitialBreadcrumbs(): BreadcrumbState[] {
  const coords: Array<[number, number]> = [
    [0, 0],
    [-3.5, 0],
    [3.5, 0],
    [0, -6.5],
    [0, 6.5],
    [-9.5, -4.5],
    [9.5, -4.5],
    [-9.5, 4.5],
    [9.5, 4.5],
    [0, 13.5],
    [0, -11.0],
    [-16.5, 0],
    [16.5, 0],
    [0, 19.0],
  ];
  return coords.map(([x, z], i) => ({
    id: `crumb-${i + 1}`,
    x,
    z,
    active: true,
    respawnAt: 0,
  }));
}

export interface Waypoint {
  x: number;
  z: number;
}

export const ROOF_WAYPOINTS: Waypoint[] = [
  { x: 0, z: 0 },
  { x: -3.2, z: -2.0 },
  { x: 3.2, z: -2.0 },
  { x: -3.2, z: 2.0 },
  { x: 3.2, z: 2.0 },
  { x: 0, z: -7.0 },
  { x: 0, z: 7.0 },
  { x: -10.5, z: 0 },
  { x: 10.5, z: 0 },
  { x: -9.5, z: -5.2 },
  { x: 9.5, z: -5.2 },
  { x: -9.5, z: 5.2 },
  { x: 9.5, z: 5.2 },
  { x: -6.0, z: -10.5 },
  { x: 6.0, z: -10.5 },
  { x: -6.0, z: 10.5 },
  { x: 6.0, z: 10.5 },
  { x: 0, z: -11.2 },
  { x: 0, z: 13.8 },
  { x: -16.5, z: -7.5 },
  { x: 16.5, z: -7.5 },
  { x: -16.5, z: 7.5 },
  { x: 16.5, z: 7.5 },
  { x: -11.0, z: -16.5 },
  { x: 11.0, z: -16.5 },
  { x: -11.0, z: 16.5 },
  { x: 11.0, z: 16.5 },
  { x: 0, z: 19.2 },
];

export const AGENT_SPAWN_POINTS: Waypoint[] = [
  { x: -10.5, z: -14.5 },
  { x: 10.5, z: -14.5 },
  { x: -10.5, z: 14.5 },
  { x: 10.5, z: 14.5 },
  { x: 0, z: 18.5 },
  { x: 0, z: -10.5 },
  { x: -13.0, z: 0 },
  { x: 13.0, z: 0 },
];

export function getActiveBoxes(chimneys: ChimneyState[]): StaticBox[] {
  const result = STATIC_OBSTACLES.slice();
  for (const ch of chimneys) {
    if (!ch.intact) continue;
    result.push({
      id: ch.id,
      kind: "chimney",
      x: ch.x,
      y: 0,
      z: ch.z,
      width: ch.width,
      depth: ch.depth,
      height: ch.height,
    });
  }
  return result;
}

export function getGroundY(
  x: number,
  z: number,
  currentY: number,
  boxes: StaticBox[]
): number {
  let ground = 0;
  for (const b of boxes) {
    if (!b.walkableTop) continue;
    const halfW = b.width * 0.5 + 0.12;
    const halfD = b.depth * 0.5 + 0.12;
    if (
      x >= b.x - halfW &&
      x <= b.x + halfW &&
      z >= b.z - halfD &&
      z <= b.z + halfD
    ) {
      const top = b.y + b.height;
      // Can stand on top if already near/above top surface
      if (currentY >= top - 0.52 && top > ground) {
        ground = top;
      }
    }
  }
  return ground;
}

export function resolveHorizontalCollision(
  x: number,
  y: number,
  z: number,
  radius: number,
  boxes: StaticBox[]
): { x: number; z: number } {
  let rx = x;
  let rz = z;

  const limit = ARENA_HALF_SIZE - radius - 0.08;
  if (rx < -limit) rx = -limit;
  if (rx > limit) rx = limit;
  if (rz < -limit) rz = -limit;
  if (rz > limit) rz = limit;

  for (let pass = 0; pass < 2; pass++) {
    for (const b of boxes) {
      if (b.kind === "parapet") continue;
      // If standing on top of a walkable box, skip horizontal pushout
      if (b.walkableTop && y >= b.y + b.height - 0.38) continue;
      if (y > b.y + b.height - 0.05) continue;

      const minX = b.x - b.width * 0.5;
      const maxX = b.x + b.width * 0.5;
      const minZ = b.z - b.depth * 0.5;
      const maxZ = b.z + b.depth * 0.5;

      const closestX = Math.max(minX, Math.min(rx, maxX));
      const closestZ = Math.max(minZ, Math.min(rz, maxZ));

      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          // Inside box: push out along nearest edge
          const left = rx - minX;
          const right = maxX - rx;
          const top = rz - minZ;
          const bottom = maxZ - rz;
          const minEdge = Math.min(left, right, top, bottom);
          if (minEdge === left) rx = minX - radius;
          else if (minEdge === right) rx = maxX + radius;
          else if (minEdge === top) rz = minZ - radius;
          else rz = maxZ + radius;
        }
      }
    }
  }

  return { x: rx, z: rz };
}

export interface BoxHit {
  distance: number;
  box: StaticBox;
  x: number;
  y: number;
  z: number;
}

export function raycastBoxes(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  boxes: StaticBox[]
): BoxHit | null {
  let closestT = maxDist;
  let closestBox: StaticBox | null = null;

  for (const b of boxes) {
    const minX = b.x - b.width * 0.5;
    const maxX = b.x + b.width * 0.5;
    const minY = b.y;
    const maxY = b.y + b.height;
    const minZ = b.z - b.depth * 0.5;
    const maxZ = b.z + b.depth * 0.5;

    let tmin = 0;
    let tmax = closestT;

    // X slab
    if (Math.abs(dx) < 1e-8) {
      if (ox < minX || ox > maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (minX - ox) * inv;
      let t2 = (maxX - ox) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Y slab
    if (Math.abs(dy) < 1e-8) {
      if (oy < minY || oy > maxY) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (minY - oy) * inv;
      let t2 = (maxY - oy) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    // Z slab
    if (Math.abs(dz) < 1e-8) {
      if (oz < minZ || oz > maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (minZ - oz) * inv;
      let t2 = (maxZ - oz) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (tmin >= 0 && tmin < closestT) {
      closestT = tmin;
      closestBox = b;
    }
  }

  if (!closestBox) return null;
  return {
    distance: closestT,
    box: closestBox,
    x: ox + dx * closestT,
    y: oy + dy * closestT,
    z: oz + dz * closestT,
  };
}

export function hasLineOfSight(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  boxes: StaticBox[]
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const hit = raycastBoxes(
    ax,
    ay,
    az,
    dx / dist,
    dy / dist,
    dz / dist,
    dist - 0.1,
    boxes
  );
  return hit === null;
}
