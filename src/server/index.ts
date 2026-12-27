import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import {
  DEFAULT_MULTI_CONFIG,
  SERVER_TICK_DT,
  SERVER_TICK_HZ,
} from "../shared/constants.js";
import { GameSimulation } from "../shared/simulation.js";
import type {
  ClientMessage,
  LobbyState,
  RoomConfig,
  ServerMessage,
} from "../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "../../dist");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
};

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateRoomCode(existing: Set<string>): string {
  for (let i = 0; i < 64; i++) {
    let code = "";
    for (let j = 0; j < 4; j++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== "string") return "Agent";
  const cleaned = raw.replace(/[\r\n\t<>]/g, "").trim().slice(0, 18);
  return cleaned || "Agent";
}

function getLanUrls(port: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    const entries = nets[name];
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === "IPv4" && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

interface ConnectedClient {
  id: string;
  name: string;
  ws: WebSocket;
  roomCode: string | null;
}

interface Room {
  code: string;
  hostId: string;
  config: RoomConfig;
  players: Map<string, ConnectedClient>;
  simulation: GameSimulation | null;
  tickTimer: NodeJS.Timeout | null;
  publicLobby: boolean;
  endedAt: number | null;
}

export class GameServer {
  readonly port: number;
  readonly server: http.Server;
  private wss: WebSocketServer;
  private clients = new Map<string, ConnectedClient>();
  private rooms = new Map<string, Room>();
  private nextPlayerNum = 1;

  constructor(port?: number) {
    this.port =
      port ??
      Number(
        process.env.PORT || (process.env.NODE_ENV === "development" ? 3001 : 3000)
      );

    this.server = http.createServer((req, res) => this.handleHttp(req, res));
    this.wss = new WebSocketServer({ noServer: true });

    this.server.on("upgrade", (req, socket, head) => {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (reqUrl.pathname === "/ws") {
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.wss.emit("connection", ws, req);
        });
      } else {
        socket.destroy();
      }
    });

    this.wss.on("connection", (ws) => this.handleConnection(ws));
  }

  private handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = reqUrl.pathname;

    if (pathname === "/api/info") {
      const payload = JSON.stringify({
        ok: true,
        port: this.port,
        lanUrls: getLanUrls(this.port),
        rooms: this.rooms.size,
        players: this.clients.size,
      });
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(payload);
      return;
    }

    if (!fs.existsSync(DIST_DIR)) {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Open Pigeon Agents server running. Run `pnpm build` to serve the client.");
      return;
    }

    let filePath = path.join(DIST_DIR, pathname === "/" ? "index.html" : pathname);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(DIST_DIR)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      filePath = path.join(DIST_DIR, "index.html");
    } else {
      filePath = resolved;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const headers: Record<string, string> = { "Content-Type": contentType };
    if (pathname.startsWith("/models/")) {
      headers["Cache-Control"] = "public, max-age=86400";
    }
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      res.writeHead(200, headers);
      res.end(data);
    });
  }

  private send(client: ConnectedClient, msg: ServerMessage): void {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify(msg));
    }
  }

  private broadcastRoom(room: Room, msg: ServerMessage): void {
    const raw = JSON.stringify(msg);
    for (const p of room.players.values()) {
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(raw);
      }
    }
  }

  private buildLobbyState(room: Room): LobbyState {
    return {
      roomCode: room.code,
      hostId: room.hostId,
      inMatch: room.simulation !== null && room.simulation.phase === "playing",
      config: { ...room.config },
      players: [...room.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        isHost: p.id === room.hostId,
        ready: true,
      })),
    };
  }

  private handleConnection(ws: WebSocket): void {
    const id = `p-${this.nextPlayerNum++}-${Math.random().toString(36).slice(2, 6)}`;
    const client: ConnectedClient = {
      id,
      name: "Agent",
      ws,
      roomCode: null,
    };
    this.clients.set(id, client);
    this.send(client, { type: "welcome", playerId: id });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as ClientMessage;
        this.handleMessage(client, msg);
      } catch {
        this.send(client, {
          type: "error",
          code: "BAD_MESSAGE",
          message: "Invalid message format",
        });
      }
    });

    ws.on("close", () => {
      this.removeClientFromRoom(client);
      this.clients.delete(client.id);
    });
  }

  private clampConfig(base: RoomConfig, partial?: Partial<RoomConfig>): RoomConfig {
    const merged: RoomConfig = {
      maxAgents: partial?.maxAgents ?? base.maxAgents,
      civilianCount: partial?.civilianCount ?? base.civilianCount,
      difficulty: partial?.difficulty ?? base.difficulty,
      discoMode: partial?.discoMode ?? base.discoMode,
      matchDurationSec: partial?.matchDurationSec ?? base.matchDurationSec,
    };
    merged.maxAgents = Math.max(2, Math.min(8, Math.round(merged.maxAgents)));
    merged.civilianCount = Math.max(10, Math.min(45, Math.round(merged.civilianCount)));
    merged.matchDurationSec = Math.max(
      60,
      Math.min(360, Math.round(merged.matchDurationSec))
    );
    if (!["easy", "normal", "hard"].includes(merged.difficulty)) {
      merged.difficulty = "normal";
    }
    merged.discoMode = Boolean(merged.discoMode);
    return merged;
  }

  private createRoom(
    host: ConnectedClient,
    publicLobby: boolean,
    cfg?: Partial<RoomConfig>
  ): Room {
    this.removeClientFromRoom(host);
    const code = generateRoomCode(new Set(this.rooms.keys()));
    const room: Room = {
      code,
      hostId: host.id,
      config: this.clampConfig(DEFAULT_MULTI_CONFIG, cfg),
      players: new Map([[host.id, host]]),
      simulation: null,
      tickTimer: null,
      publicLobby,
      endedAt: null,
    };
    host.roomCode = code;
    this.rooms.set(code, room);
    this.broadcastRoom(room, {
      type: "lobby_state",
      lobby: this.buildLobbyState(room),
    });
    return room;
  }

  private handleMessage(client: ConnectedClient, msg: ClientMessage): void {
    switch (msg.type) {
      case "ping": {
        this.send(client, { type: "pong", ts: msg.ts });
        break;
      }
      case "create_room": {
        client.name = sanitizeName(msg.name);
        this.createRoom(client, false, msg.config);
        break;
      }
      case "quick_play": {
        client.name = sanitizeName(msg.name);
        // Find an open public lobby that isn't mid-match
        let open: Room | undefined;
        for (const r of this.rooms.values()) {
          if (
            r.publicLobby &&
            !r.simulation &&
            r.players.size < r.config.maxAgents
          ) {
            open = r;
            break;
          }
        }
        if (open) {
          this.joinRoom(client, open.code);
        } else {
          this.createRoom(client, true);
        }
        break;
      }
      case "join_room": {
        client.name = sanitizeName(msg.name);
        const code = String(msg.roomCode || "").trim().toUpperCase();
        this.joinRoom(client, code);
        break;
      }
      case "update_config": {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room || room.hostId !== client.id || room.simulation) return;
        room.config = this.clampConfig(room.config, msg.config);
        this.broadcastRoom(room, {
          type: "lobby_state",
          lobby: this.buildLobbyState(room),
        });
        break;
      }
      case "start_match": {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room || room.hostId !== client.id) return;
        this.startRoomMatch(room);
        break;
      }
      case "input": {
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (!room || !room.simulation || room.simulation.phase !== "playing") return;
        room.simulation.applyInput(client.id, msg.input);
        break;
      }
      case "leave_room": {
        this.removeClientFromRoom(client);
        break;
      }
    }
  }

  private joinRoom(client: ConnectedClient, code: string): void {
    const room = this.rooms.get(code);
    if (!room) {
      this.send(client, {
        type: "error",
        code: "ROOM_NOT_FOUND",
        message: `Room ${code} not found`,
      });
      return;
    }
    if (room.simulation && room.simulation.phase === "playing") {
      this.send(client, {
        type: "error",
        code: "MATCH_IN_PROGRESS",
        message: "Match already in progress",
      });
      return;
    }
    if (room.players.size >= room.config.maxAgents) {
      this.send(client, {
        type: "error",
        code: "ROOM_FULL",
        message: "Room is full",
      });
      return;
    }

    this.removeClientFromRoom(client);
    room.players.set(client.id, client);
    client.roomCode = room.code;
    this.broadcastRoom(room, {
      type: "lobby_state",
      lobby: this.buildLobbyState(room),
    });
  }

  private startRoomMatch(room: Room): void {
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
    const humans = [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
    }));
    const sim = new GameSimulation(room.config, humans);
    room.simulation = sim;
    room.endedAt = null;

    const initialSnap = sim.getSnapshot(true);
    for (const p of room.players.values()) {
      this.send(p, {
        type: "match_start",
        yourId: p.id,
        snapshot: initialSnap,
        config: { ...room.config },
      });
    }

    room.tickTimer = setInterval(() => {
      const sim = room.simulation;
      if (!sim) return;
      if (sim.phase === "playing") {
        sim.step(SERVER_TICK_DT);
        const events = sim.drainEvents();
        if (events.length > 0) {
          this.broadcastRoom(room, { type: "events", events });
        }
        const endedNow = events.some((e) => e.type === "match_end");
        // Send civilians every 4th tick (5Hz) to save mobile bandwidth, agents every tick (20Hz)
        const includeCivs = sim.tickCount % 4 === 0 || endedNow;
        this.broadcastRoom(room, {
          type: "snapshot",
          snapshot: sim.getSnapshot(includeCivs),
        });

        if (endedNow) {
          room.endedAt = Date.now();
          this.broadcastRoom(room, {
            type: "lobby_state",
            lobby: this.buildLobbyState(room),
          });
        }
      } else if (room.endedAt && Date.now() - room.endedAt > 6000) {
        // Keep room alive in lobby mode so host can rematch cleanly
        if (room.tickTimer) {
          clearInterval(room.tickTimer);
          room.tickTimer = null;
        }
        room.simulation = null;
        room.endedAt = null;
        this.broadcastRoom(room, {
          type: "lobby_state",
          lobby: this.buildLobbyState(room),
        });
      }
    }, Math.round(1000 / SERVER_TICK_HZ));
  }

  private removeClientFromRoom(client: ConnectedClient): void {
    const code = client.roomCode;
    if (!code) return;
    client.roomCode = null;
    const room = this.rooms.get(code);
    if (!room) return;

    room.players.delete(client.id);
    if (room.simulation) {
      room.simulation.convertPlayerToBot(client.id);
    }

    if (room.players.size === 0) {
      if (room.tickTimer) clearInterval(room.tickTimer);
      this.rooms.delete(code);
      return;
    }

    if (room.hostId === client.id) {
      const nextHost = room.players.values().next().value;
      if (nextHost) room.hostId = nextHost.id;
    }
    this.broadcastRoom(room, {
      type: "lobby_state",
      lobby: this.buildLobbyState(room),
    });
  }

  listen(): Promise<number> {
    return new Promise((resolve) => {
      this.server.listen(this.port, "0.0.0.0", () => {
        const addr = this.server.address();
        const actualPort =
          typeof addr === "object" && addr ? addr.port : this.port;
        resolve(actualPort);
      });
    });
  }

  close(): Promise<void> {
    for (const r of this.rooms.values()) {
      if (r.tickTimer) clearInterval(r.tickTimer);
    }
    this.rooms.clear();
    return new Promise((resolve) => {
      this.wss.close(() => {
        this.server.close(() => resolve());
      });
    });
  }
}

// Run standalone when executed directly
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const gs = new GameServer();
  gs.listen().then((port) => {
    const lanUrls = getLanUrls(port);
    console.log("");
    console.log("  🐦 Open Pigeon Agents Server Ready!");
    console.log(`  Local:   http://localhost:${port}`);
    if (lanUrls.length > 0) {
      console.log("  Phone / LAN Wi-Fi:");
      for (const u of lanUrls) console.log(`    → ${u}`);
    }
    console.log("");
  });
}
