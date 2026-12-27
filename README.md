# Open Pigeon Agents 🐦🕶️

**Free, open-source (MIT) 3D mobile-first browser social-stealth shooter** — playable instantly on **Android, iOS, Mac, and PC** with no APK download or install required.

- 🎮 **Play Now (on Wiki)**: [https://pigeonagent.wiki/game/](https://pigeonagent.wiki/game/)
- 🚀 **Direct Fullscreen Play (GitHub Pages)**: [https://haydenguo.github.io/open-pigeon-agents/](https://haydenguo.github.io/open-pigeon-agents/)
- 📖 **Pigeon Agents Wiki, Controls & Guides**: [https://pigeonagent.wiki/](https://pigeonagent.wiki/)
- 🛡️ **Platform, Mac, iOS & Android APK Safety Guide**: [https://pigeonagent.wiki/platform/](https://pigeonagent.wiki/platform/)

> **Independent Fan Project**: Open Pigeon Agents is a 100% original, open-source web tribute built from scratch in Three.js + TypeScript. It is **not affiliated with, endorsed by, or reusing any assets from** Mr Anderson, G4H, or Valve. Looking for the official Windows PC release? Visit [Pigeon Agents on Steam (AppID 5538620)](https://store.steampowered.com/app/5538620/Pigeon_Agents/).

## Features

- **Classic Rooftop Stealth-Action Loop ("The Roof")**:
  - Blend into ~30 animated CC0 Rock Pigeons by walking, pausing, and pecking golden breadcrumbs (which refill your ammo!).
  - Draw a weapon → **black aviator sunglasses snap onto your pigeon's face** instantly.
  - **4 low-poly weapons**: One-shot **Revolver**, **Shotgun**, **SMG**, and **Bazooka** (blows up brick chimneys!).
  - **4x Binoculars** scouting zoom (local pigeon hides automatically for an unobstructed view).
  - **Angry Flock Penalty**: shoot an innocent pigeon and a red-eyed furious swarm hunts you across the rooftop.
  - **Optional Disco Mode**: twilight rooftop + rotating party lights + funky procedural Web Audio beat.
- **Non-Cheating AI Agents** (`Easy / Normal / Hard`): fair line-of-sight vision cones + suspicion meter. No wallhacks.
- **Mobile-First Controls**: dynamic multi-touch virtual joystick (amber ring warns when sprinting), right-thumb swipe camera look, **Auto-Blend** one-tap disguise button, subtle aim assist, safe-area layout, and PWA manifest.
- **Bilingual UI**: instant toggle between **English** and **中文**.
- **Self-Hostable Online Multiplayer**: single-port Node.js + WebSocket (`ws`) server supporting Quick Play, 4-char Room Codes, `?room=XXXX` invites, and automatic AI backfill. (Pass `?ws=wss://your-server/ws` to connect the GitHub Pages frontend to your own server!)

## Quick Start (Local + Phone LAN)

```bash
pnpm install
pnpm run build
pnpm start
```

Or on Windows PowerShell:

```powershell
.\scripts\start-lan.ps1
```

The server binds `0.0.0.0:3000` and prints your local Wi-Fi URL(s). Open that URL on your phone (same Wi-Fi) to play solo or join the same room code as your PC!

## Development Scripts

- `pnpm run dev:server` — WebSocket/HTTP server on port `3001` with hot reload
- `pnpm run dev:client` — Vite client on port `5173` (proxies `/ws` & `/api` to `3001`)
- `pnpm run typecheck` — strict TypeScript check
- `pnpm test` — Vitest simulation & multiplayer server tests
- `pnpm run build` — production bundle to `dist/`

## Deployment Notes

- **Solo vs AI Mode** runs 100% client-side (zero server load) — deployed automatically via GitHub Actions to **GitHub Pages** (`dist/`).
- **Multiplayer Server** (`src/server/index.ts`) runs as a single lightweight Node.js process (`0.0.0.0:$PORT`) suitable for **Fly.io / Railway / any 1C1G VPS**. Pass `?ws=wss://your-server-host/ws` in the browser URL or set `VITE_WS_URL=wss://your-server-host/ws` at build time.

## License & Credits

- **Source Code**: [MIT License](LICENSE)
- **3D Rock Pigeon Model**: *Slate Rock Pigeon* (22-joint rigged GLB, 9 animations) from the [Carve Alderwing Birds Pack](https://www.getcarve.app/assets/alderwing-birds-slate-rock-pigeon) — licensed **CC0** (Public Domain).
