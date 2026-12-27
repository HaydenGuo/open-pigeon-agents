import type {
  ClientMessage,
  GameEvent,
  LobbyState,
  MatchSnapshot,
  PlayerInput,
  RoomConfig,
  ServerMessage,
} from "../../shared/types.js";

export interface NetworkCallbacks {
  onWelcome?: (playerId: string) => void;
  onLobby?: (lobby: LobbyState) => void;
  onMatchStart?: (yourId: string, snapshot: MatchSnapshot, config: RoomConfig) => void;
  onSnapshot?: (snapshot: MatchSnapshot) => void;
  onEvents?: (events: GameEvent[]) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private cb: NetworkCallbacks;
  playerId: string | null = null;

  constructor(cb: NetworkCallbacks) {
    this.cb = cb;
  }

  get connected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private resolveUrl(): string | null {
    const params = new URLSearchParams(window.location.search);
    const paramWs = params.get("ws")?.trim();
    if (paramWs && /^wss?:\/\//i.test(paramWs)) return paramWs;
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (envUrl) return envUrl;
    if (window.location.hostname.endsWith(".github.io")) {
      return null;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws`;
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    const url = this.resolveUrl();
    if (!url) {
      return Promise.reject(
        new Error("Static hosting: use ?ws=wss://your-server/ws or play Solo vs AI.")
      );
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error("Connection timed out"));
        }
      }, 6000);

      ws.onopen = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve();
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new Error("WebSocket error"));
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as ServerMessage;
          this.handleMessage(msg);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        window.clearTimeout(timer);
        if (this.ws === ws) this.ws = null;
        this.cb.onClose?.();
      };
    });
  }

  private handleMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case "welcome":
        this.playerId = msg.playerId;
        this.cb.onWelcome?.(msg.playerId);
        break;
      case "lobby_state":
        this.cb.onLobby?.(msg.lobby);
        break;
      case "match_start":
        this.playerId = msg.yourId;
        this.cb.onMatchStart?.(msg.yourId, msg.snapshot, msg.config);
        break;
      case "snapshot":
        this.cb.onSnapshot?.(msg.snapshot);
        break;
      case "events":
        this.cb.onEvents?.(msg.events);
        break;
      case "error":
        this.cb.onError?.(msg.message);
        break;
    }
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendInput(input: PlayerInput): void {
    this.send({ type: "input", input });
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
