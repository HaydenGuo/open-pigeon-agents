import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { GameServer } from "../src/server/index.js";
import type { ServerMessage } from "../src/shared/types.js";

function openClient(port: number): Promise<{
  ws: WebSocket;
  nextMsg: (pred: (m: ServerMessage) => boolean, timeoutMs?: number) => Promise<ServerMessage>;
  send: (data: unknown) => void;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const queue: ServerMessage[] = [];
    const waiters: Array<{
      pred: (m: ServerMessage) => boolean;
      res: (m: ServerMessage) => void;
    }> = [];

    ws.on("message", (raw) => {
      const msg = JSON.parse(String(raw)) as ServerMessage;
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const [w] = waiters.splice(idx, 1);
        w.res(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.on("open", () => {
      resolve({
        ws,
        send: (data) => ws.send(JSON.stringify(data)),
        nextMsg: (pred, timeoutMs = 4000) => {
          const hit = queue.findIndex(pred);
          if (hit >= 0) {
            return Promise.resolve(queue.splice(hit, 1)[0]);
          }
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error("WS message timeout")), timeoutMs);
            waiters.push({
              pred,
              res: (m) => {
                clearTimeout(t);
                res(m);
              },
            });
          });
        },
      });
    });

    ws.on("error", reject);
  });
}

describe("GameServer multiplayer room flow", () => {
  let gs: GameServer | null = null;

  afterEach(async () => {
    if (gs) {
      await gs.close();
      gs = null;
    }
  });

  it("creates a room, joins a second player, starts match, and streams snapshots", async () => {
    gs = new GameServer(0);
    const port = await gs.listen();

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    await c1.nextMsg((m) => m.type === "welcome");
    await c2.nextMsg((m) => m.type === "welcome");

    // Host creates room
    c1.send({
      type: "create_room",
      name: "HostBird",
      config: { maxAgents: 4, civilianCount: 12 },
    });
    const lobby1 = await c1.nextMsg((m) => m.type === "lobby_state");
    expect(lobby1.type).toBe("lobby_state");
    if (lobby1.type !== "lobby_state") return;
    const code = lobby1.lobby.roomCode;
    expect(code).toHaveLength(4);

    // Second player joins room
    c2.send({ type: "join_room", name: "GuestBird", roomCode: code });
    const lobby2 = await c2.nextMsg((m) => m.type === "lobby_state");
    if (lobby2.type !== "lobby_state") return;
    expect(lobby2.lobby.players).toHaveLength(2);

    // Host starts match
    c1.send({ type: "start_match" });
    const start1 = await c1.nextMsg((m) => m.type === "match_start");
    const start2 = await c2.nextMsg((m) => m.type === "match_start");
    expect(start1.type).toBe("match_start");
    expect(start2.type).toBe("match_start");
    if (start1.type === "match_start") {
      expect(start1.snapshot.agents).toHaveLength(4); // 2 humans + 2 AI backfill!
    }

    // Snapshots stream live
    const snap = await c2.nextMsg((m) => m.type === "snapshot");
    expect(snap.type).toBe("snapshot");

    // Graceful disconnect does not crash room
    c2.ws.close();
    const afterLeave = await c1.nextMsg(
      (m) => m.type === "lobby_state" && m.lobby.players.length === 1
    );
    expect(afterLeave.type).toBe("lobby_state");

    c1.ws.close();
  });
});
