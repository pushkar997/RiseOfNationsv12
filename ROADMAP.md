# Epochs of Dominion — Visual & Audio Upgrade Roadmap

Goal: Keep the working authoritative multiplayer server (`server/`) and shared game rules (`shared/`) intact, and replace the procedural flat Canvas 2D shapes in `client/src/game/textures.ts` with a real *Rise of Nations*-style isometric/textured art, WebGL/sprite renderer, and orchestral audio pipeline.

---

## Ownership Summary

| Track | Owner | Deliverable |
| :--- | :--- | :--- |
| Phase 0 — Environment & Repo Prep | **You** (Mac Terminal) | Node 22 LTS (`arm64`) + working `npm run dev:lan` |
| Phase 1 — Asset Pipeline & Sprite Sheet Manifest | **Gemini** (done in repo) + **You** (generate/fetch assets) | `ROADMAP.md`, `client/public/assets/` folders, isometric PNG/WebP sprites |
| Phase 2 — Real Audio Tracks | **You** (download CC0 loops) + **Codex** (wire manifest) | `client/public/audio/*.ogg` + wired `OptionalMusicLoader` |
| Phase 3 — Sprite-Based Renderer Upgrade | **Codex** | `client/src/game/assets.ts` + upgraded `Renderer.ts` / `textures.ts` |
| Phase 4 — Isometric / High-Detail Terrain Pass | **Codex** | Blended terrain tiles, coastline/river transitions, soft shadows, fog/atmosphere |
| Phase 5 — Unit Scale, Squads & Polish | **Codex** | Y-depth sorting, squad visual grouping, richer particles, `npm run build` check |

---

## Phase 0 — Unblock Local Dev (You — Mac Terminal)
- Install native `arm64` Node 22 LTS (`brew install node@22` or `nvm install 22`).
- Run `rm -rf node_modules package-lock.json && npm install && npm run dev:lan`.
- Verify `http://localhost:5173` loads on desktop and `http://<LAN_IP>:5173` loads on tablet.

## Phase 1 — Asset Sourcing & Generation (You — Tools & Prompts)
Create this folder structure inside the repo:
- `client/public/assets/terrain/` — seamless grass, water, plateau, dirt road, forest, mountain, oil patch
- `client/public/assets/buildings/` — isometric PNGs with transparent background (key buildings per era tier: Ancient/Medieval, Gunpowder/Enlightenment, Industrial/Modern)
- `client/public/assets/units/` — isometric directional PNGs or small sprite sheets
- `client/public/audio/` — CC0 `.ogg` music loops (`peace.ogg`, `war.ogg`, `alarm.ogg`, `victory.ogg`, `defeat.ogg`)

Recommended tools:
- **OpenGameArt.org / Kenney.nl / Itch.io (CC0)** — fastest free isometric terrain, trees, castles, ships, medieval/modern units.
- **Image generator (Gemini / Midjourney / ChatGPT Image)** — cohesive custom isometric buildings/units matching a single camera angle & lighting direction.
- **Aseprite / Photopea / GIMP** — trim transparent padding, align bottom-center anchor points, export WebP/PNG spritesheets.
- **TexturePacker (or free `free-tex-packer`)** — pack sprites into one atlas PNG + JSON for 60 FPS WebGL/Canvas batching on 8 GB M1 & tablets.

## Phase 2 — Sprite Loader + Fallback Rendering (Codex)
Prompt Codex to add `client/src/game/assets.ts` that preloads `client/public/assets/manifest.json` and falls back to the existing `textures.ts` procedural drawing for any missing sprite — so you can swap in art one building/unit at a time without breaking gameplay.

## Phase 3 — Textured Terrain & Depth-Sorted Renderer (Codex)
Upgrade `Renderer.ts` and `textures.ts` to:
- Draw tiled PNG terrain textures with feathered edges and noise blending (no hard grid lines).
- Sort all buildings, trees, mountains, and ground units by bottom Y coordinate (`painter's algorithm`) so silhouettes overlap naturally.
- Add grounded contact shadows and subtle ambient lighting/vignette.

## Phase 4 — Wire CC0 Music Loops (Codex)
Connect `client/src/audio/musicLoader.ts` (`OptionalMusicLoader`) inside `AudioEngine.ts` so `.ogg` files in `client/public/audio/` smoothly crossfade between `PEACE_START`, `WAR_ATTACK`, `UNDER_ATTACK`, `VICTORY`, and `DEFEAT`, falling back to procedural synth if absent.

## Phase 5 — Scale, Atmosphere & Tablet Performance Audit (Codex)
- Keep `devicePixelRatio` capped at `2`.
- Keep all off-screen culling and object pooling (`particles`, `projectiles`, `floatingTexts`).
- Verify `npm run build` and `npm run typecheck` pass, and test locked 60 FPS on Mac + tablet over Wi-Fi.
