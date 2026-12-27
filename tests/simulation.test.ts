import { describe, expect, it } from "vitest";
import { DEFAULT_SOLO_CONFIG } from "../src/shared/constants.js";
import { getActiveBoxes } from "../src/shared/map.js";
import { GameSimulation } from "../src/shared/simulation.js";
import type { PlayerInput } from "../src/shared/types.js";

function baseInput(overrides: Partial<PlayerInput> = {}): PlayerInput {
  return {
    seq: 1,
    moveX: 0,
    moveZ: 0,
    sprint: false,
    yaw: 0,
    pitch: 0,
    aimDirX: 0,
    aimDirY: 0,
    aimDirZ: 1,
    fire: false,
    peck: false,
    hop: false,
    weapon: "none",
    binoculars: false,
    autoBlend: false,
    ...overrides,
  };
}

describe("GameSimulation core mechanics", () => {
  it("snaps sunglasses on when drawing a weapon and removes them when holstering", () => {
    const sim = new GameSimulation(DEFAULT_SOLO_CONFIG, [
      { id: "h1", name: "Tester" },
    ]);
    const me = sim.agents.find((a) => a.id === "h1")!;
    expect(me.sunglasses).toBe(false);

    sim.applyInput("h1", baseInput({ weapon: "revolver" }));
    sim.step(0.05);
    expect(me.sunglasses).toBe(true);
    expect(me.weapon).toBe("revolver");

    sim.applyInput("h1", baseInput({ weapon: "none" }));
    sim.step(0.05);
    expect(me.sunglasses).toBe(false);
    expect(me.weapon).toBe("none");
  });

  it("refills ammo when pecking an active breadcrumb", () => {
    const sim = new GameSimulation(DEFAULT_SOLO_CONFIG, [
      { id: "h1", name: "Tester" },
    ]);
    const me = sim.agents.find((a) => a.id === "h1")!;
    const crumb = sim.breadcrumbs[0];
    me.x = crumb.x;
    me.z = crumb.z;
    me.y = 0;
    me.ammo.revolver = 2;
    me.ammo.bazooka = 0;

    sim.applyInput("h1", baseInput({ peck: true }));
    sim.step(0.05);

    expect(crumb.active).toBe(false);
    expect(me.ammo.revolver).toBe(5);
    expect(me.ammo.bazooka).toBe(1);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "crumb_eaten")).toBe(true);
  });

  it("eliminates rival agent with one clean Revolver shot", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "Shooter" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const target = sim.agents.find((a) => a.id !== "h1")!;
    me.x = 0;
    me.y = 0;
    me.z = 0;
    me.yaw = 0;
    target.x = 0;
    target.y = 0;
    target.z = 6;
    target.alive = true;

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "revolver",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.65,
        aimOriginZ: 0.4,
        aimDirX: 0,
        aimDirY: -0.02,
        aimDirZ: 1,
      })
    );
    sim.step(0.05);

    expect(target.alive).toBe(false);
    expect(me.kills).toBe(1);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "kill" && e.victimId === target.id)).toBe(true);
  });

  it("triggers Angry Flock when shooting an innocent civilian pigeon", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 8 },
      [{ id: "h1", name: "Offender" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const civ = sim.civilians[0];
    me.x = 0;
    me.y = 0;
    me.z = 0;
    me.yaw = 0;
    civ.x = 0;
    civ.y = 0;
    civ.z = 4;

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "revolver",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.55,
        aimOriginZ: 0.3,
        aimDirX: 0,
        aimDirY: -0.02,
        aimDirZ: 1,
      })
    );
    sim.step(0.05);

    expect(civ.alive).toBe(false);
    expect(me.civilianKills).toBe(1);
    const angryCount = sim.civilians.filter(
      (c) => c.alive && c.angryTargetId === me.id
    ).length;
    expect(angryCount).toBeGreaterThan(0);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "angry_flock")).toBe(true);
  });

  it("destroys a brick chimney and removes its collision box with Bazooka", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "Demoman" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const ch = sim.chimneys[0]; // (-6, -5)
    expect(ch.intact).toBe(true);
    me.x = ch.x;
    me.y = 0;
    me.z = ch.z + 6;
    me.yaw = Math.PI;

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "bazooka",
        fire: true,
        aimOriginX: ch.x,
        aimOriginY: 0.8,
        aimOriginZ: ch.z + 5.2,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: -1,
      })
    );
    // Fire rocket on first step
    sim.step(0.05);

    // Step until rocket hits chimney (~0.25s)
    for (let i = 0; i < 15; i++) {
      sim.applyInput("h1", baseInput({ weapon: "bazooka", fire: false }));
      sim.step(0.05);
    }

    expect(ch.intact).toBe(false);
    const activeBoxes = getActiveBoxes(sim.chimneys);
    expect(activeBoxes.some((b) => b.id === ch.id)).toBe(false);
  });

  it("non-cheating AI increases suspicion and fights back when seeing an armed agent", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0, difficulty: "hard" },
      [{ id: "h1", name: "ArmedGuy" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const bot = sim.agents.find((a) => a.isBot)!;
    // Place them facing each other in clear view
    me.x = 0;
    me.z = 6;
    me.yaw = Math.PI;
    bot.x = 0;
    bot.z = 0;
    bot.yaw = 0;

    let botFired = false;
    for (let i = 0; i < 30; i++) {
      sim.applyInput(
        "h1",
        baseInput({ weapon: "revolver", fire: false, yaw: Math.PI })
      );
      sim.step(0.05);
      const events = sim.drainEvents();
      if (events.some((e) => e.type === "shot" && e.shooterId === bot.id)) {
        botFired = true;
        break;
      }
    }

    expect(botFired).toBe(true);
  });

  it("moves screen-right on D and smoothly turns unarmed pigeon toward movement direction", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "Walker" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    me.x = 0;
    me.y = 0;
    me.z = 0;
    me.yaw = 0; // Facing +Z; screen-right is -X

    sim.applyInput("h1", baseInput({ moveX: 1, moveZ: 0, yaw: 0, weapon: "none" }));
    for (let i = 0; i < 6; i++) sim.step(0.05);

    expect(me.x).toBeLessThan(-0.3);
    expect(Math.abs(me.z)).toBeLessThan(0.05);
    // Body yaw should turn toward -X (atan2(-1, 0) = -PI/2)
    expect(me.yaw).toBeLessThan(-0.5);
  });

  it("moves screen-left on A and smoothly turns unarmed pigeon toward left direction", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "Walker" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    me.x = 0;
    me.y = 0;
    me.z = 0;
    me.yaw = 0; // Facing +Z; screen-left is +X

    sim.applyInput("h1", baseInput({ moveX: -1, moveZ: 0, yaw: 0, weapon: "none" }));
    for (let i = 0; i < 6; i++) sim.step(0.05);

    expect(me.x).toBeGreaterThan(0.3);
    expect(Math.abs(me.z)).toBeLessThan(0.05);
    // Body yaw should turn toward +X (atan2(+1, 0) = +PI/2)
    expect(me.yaw).toBeGreaterThan(0.5);
  });

  it("locks body yaw to camera yaw when armed for crisp strafing", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "Straffer" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    me.x = 0;
    me.y = 0;
    me.z = 0;
    me.yaw = 0;

    sim.applyInput("h1", baseInput({ moveX: 1, moveZ: 0, yaw: 0.4, weapon: "revolver" }));
    sim.step(0.05);

    expect(me.yaw).toBeCloseTo(0.4, 3);
  });

  it("decouples free-look camera yaw from pigeon heading during Auto-Blend", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "Blender" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    me.x = 0;
    me.z = 0;
    me.yaw = 0;

    sim.applyInput("h1", baseInput({ autoBlend: true, yaw: 0 }));
    sim.step(0.05);
    const initialBodyYaw = me.yaw;

    // Spin camera yaw sharply while Auto-Blend is active
    sim.applyInput("h1", baseInput({ autoBlend: true, yaw: 2.5 }));
    sim.step(0.05);

    expect(me.autoBlend).toBe(true);
    expect(Math.abs(me.yaw - initialBodyYaw)).toBeLessThan(0.35);
    expect(Math.abs(me.yaw - 2.5)).toBeGreaterThan(1.0);
  });

  it("emits hit events for bazooka splash and self-damage", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 0 },
      [{ id: "h1", name: "SelfSplash" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    me.x = 0;
    me.y = 0;
    me.z = 0;
    me.yaw = 0;

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "bazooka",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.7,
        aimOriginZ: 0.4,
        aimDirX: 0,
        aimDirY: -0.9,
        aimDirZ: 0.3,
      })
    );
    sim.step(0.05);
    let sawSelfHit = false;
    for (let i = 0; i < 8; i++) {
      sim.applyInput("h1", baseInput({ weapon: "bazooka", fire: false }));
      sim.step(0.05);
      const events = sim.drainEvents();
      if (events.some((e) => e.type === "hit" && e.targetId === "h1")) {
        sawSelfHit = true;
        break;
      }
    }
    expect(sawSelfHit).toBe(true);
    expect(me.hp).toBeLessThan(me.maxHp);
  });

  it("emits periodic hit events when Angry Flock pecks the offender", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 4 },
      [{ id: "h1", name: "Target" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const civ = sim.civilians[0];
    me.x = 0;
    me.y = 0;
    me.z = 0;
    civ.x = 0.2;
    civ.y = 0;
    civ.z = 0.2;
    civ.angryTargetId = me.id;
    civ.angryUntil = 10;
    civ.peckCooldown = 0;

    sim.applyInput("h1", baseInput());
    sim.step(0.05);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "hit" && e.targetId === me.id)).toBe(true);
    expect(me.hp).toBeLessThan(me.maxHp);
  });

  it("kills a civilian pigeon with two SMG shots and triggers Angry Flock", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 6 },
      [{ id: "h1", name: "SmgTester" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const civ = sim.civilians[0];
    me.x = 0;
    me.y = 0;
    me.z = 0;
    civ.x = 0;
    civ.y = 0;
    civ.z = 3;
    civ.hp = 25;

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "smg",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.45,
        aimOriginZ: 0.3,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: 1,
      })
    );
    sim.step(0.05);
    expect(civ.alive).toBe(true);
    expect(civ.hp).toBeLessThan(25);

    // Wait for SMG fire rate cooldown (0.12s) and fire second shot
    sim.applyInput("h1", baseInput({ weapon: "smg", fire: false }));
    sim.step(0.08);
    sim.step(0.08);
    sim.applyInput(
      "h1",
      baseInput({
        weapon: "smg",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.45,
        aimOriginZ: 0.3,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: 1,
      })
    );
    sim.step(0.05);

    expect(civ.alive).toBe(false);
    expect(me.civilianKills).toBe(1);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "angry_flock")).toBe(true);
  });

  it("emits only one audible shot event per Shotgun blast and kills close civilians", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 6 },
      [{ id: "h1", name: "ShotgunTester" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const civ = sim.civilians[0];
    me.x = 0;
    me.y = 0;
    me.z = 0;
    civ.x = 0;
    civ.y = 0;
    civ.z = 2.0;

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "shotgun",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.45,
        aimOriginZ: 0.3,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: 1,
      })
    );
    sim.step(0.05);

    const events = sim.drainEvents();
    const shots = events.filter((e) => e.type === "shot");
    expect(shots.length).toBe(6);
    expect(shots.filter((e) => !e.silent).length).toBe(1);
    expect(shots.filter((e) => e.silent === true).length).toBe(5);
    expect(civ.alive).toBe(false);
    expect(events.some((e) => e.type === "angry_flock")).toBe(true);
  });

  it("detonates a Bazooka rocket directly on an innocent civilian pigeon", () => {
    const sim = new GameSimulation(
      { ...DEFAULT_SOLO_CONFIG, maxAgents: 2, civilianCount: 6 },
      [{ id: "h1", name: "RocketTester" }]
    );
    const me = sim.agents.find((a) => a.id === "h1")!;
    const civ = sim.civilians[0];
    me.x = 0;
    me.y = 0;
    me.z = 0;
    civ.x = 0;
    civ.y = 0;
    civ.z = 5;
    for (let i = 1; i < sim.civilians.length; i++) {
      sim.civilians[i].x = -18;
      sim.civilians[i].z = -18;
    }

    sim.applyInput(
      "h1",
      baseInput({
        weapon: "bazooka",
        fire: true,
        aimOriginX: 0,
        aimOriginY: 0.45,
        aimOriginZ: 0.4,
        aimDirX: 0,
        aimDirY: 0,
        aimDirZ: 1,
      })
    );
    sim.step(0.05);
    let exploded = false;
    for (let i = 0; i < 8; i++) {
      sim.applyInput("h1", baseInput({ weapon: "bazooka", fire: false }));
      sim.step(0.05);
      const events = sim.drainEvents();
      if (events.some((e) => e.type === "explosion")) {
        exploded = true;
        break;
      }
    }
    expect(exploded).toBe(true);
    expect(civ.alive).toBe(false);
    expect(me.civilianKills).toBe(1);
  });
});
