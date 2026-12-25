# Epochs of Dominion

A playable, local-Wi-Fi & online-ready multiplayer 2D real-time strategy game (**Target Version B**: pure HTML5 2D Canvas + native WebSocket, React 19, TypeScript, Tailwind CSS, procedural Web Audio). Zero copyrighted assets, zero external audio files, zero heavy game-engine overhead (~110 KB gzipped total client bundle).

## Features
- **Authoritative 10 Hz Server (`ws`) + 60 FPS Interpolated Canvas Client**: Server owns resources, pathing, combat, timers, and territory. Clients send compact intent commands only.
- **2 Symmetric Maps (`36x24`)**: `river_crossing` (winding river + 2 stone bridges + central ore) and `open_plains` (4 symmetric spawns + rich central plateau). Offscreen-cached terrain + dynamic Caravan roads.
- **4 Original Balanced Nations**: `Aurelia` (Scholar), `Vespera` (Trade), `Kaldor` (Fortress), `Verdant` (Economy).
- **All 8 Ages**: Ancient → Classical → Medieval → Gunpowder → Enlightenment → Industrial → Modern → Information (+ repeatable Future Tech and Catch-Up discount rule).
- **6 Basic Resources**: Food, Timber, Metal, Oil, Wealth, Knowledge (non-tradeable) + dynamic Market Buy/Sell exchange.
- **Caravan Economy & Persistent Roads**: Loops between owned cities (or allied at Commerce 3), paints persistent road tiles on the map, computes live Wealth formula, plunderable for 50 Wealth.
- **Granary, Temple, Lumber Mill, Smelter, Refinery, Library, University, Barracks, Stable/Auto Plant, Siege Factory, Tower, Fort, Airbase, Missile Silo, Wonder**: Distinct multi-age architectural silhouettes & special tech upgrades.
- **Combat, Counters, Attrition & Supply Wagons**: Rock-paper-scissors scaling, City/Fort garrison healing, enemy territory attrition damage negated by Supply Wagons, aircraft strikes, and Cruise/Nuclear missile strikes with shockwave VFX.
- **Dynamic Web Audio Engine**: Smooth 2.5s crossfade mood state machine (`PEACE_START`, `WAR_ATTACK`, `UNDER_ATTACK`, `VICTORY`, `DEFEAT`) with nation-specific timbres + full throttled procedural SFX map + `localStorage` volume mixer.
- **Tablet Touch-First Controls**: Pinch-to-zoom, two-finger pan, hold-to-drag-box select (radial ring), double-tap select all same type, `>= 48x48px` command icons, left-edge quick pills (`Citizen`, `Army`, `Capital`), interactive minimap.

## Quick Start

```bash
npm install
```

### Local Wi-Fi / Tablet Play (Recommended)
```bash
npm run dev:lan
```
Starts the authoritative server (`0.0.0.0:3001`) and Vite dev server (`0.0.0.0:5173`), prints your Mac LAN IP URL and a scannable **QR code** in the terminal so Android/iOS tablets can join instantly on the same Wi-Fi.

### Production Build & Run
```bash
npm run build
npm run start
```
Serves the compiled client bundle and WebSocket endpoint together on `http://0.0.0.0:3001`.

### Tests & Typecheck
```bash
npm run typecheck
npm run test        # Runs headless simulation smoke tests + 2-client WebSocket sync/reconnect test
```

## Architecture
- `shared/types.ts` — Shared state snapshots, commands, entity enums.
- `shared/gameData.ts` — Single source of truth for Ages, Nations, Resources, Buildings, Units, Techs, Maps.
- `server/src/index.ts` — Node.js HTTP + `ws` server, 4-char room codes, AI bots, 60s reconnect window.
- `server/src/simulation.ts` — Deterministic 10 Hz RTS engine.
- `server/src/ai.ts` — Lightweight AI bot controller.
- `client/src/game/` — 60 FPS Canvas renderer (`Renderer.ts`), multi-age silhouettes (`textures.ts`), mouse/touch controller (`InputController.ts`).
- `client/src/audio/` — Procedural Web Audio mood & SFX engine (`AudioEngine.ts`) + optional external `.ogg` hook (`musicLoader.ts`).
- `client/src/components/` — Lobby, custom SVG icons, TopBar + Market drawer, Minimap, CommandTray, TechPopover, DiplomacyDrawer, AudioSettings.
