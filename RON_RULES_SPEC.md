# Rise of Nations: Extended Edition — Rules & Architecture Spec (Corrected)

This spec replaces earlier simplified drafts with verified **Rise of Nations: Extended Edition** (including *Thrones & Patriots*) rules to guide incremental TypeScript expansion of **Epochs of Dominion**.

## 1. Key Corrections Over Earlier Drafts

| System | Accurate Extended Edition Rule |
|---|---|
| **Diplomacy** | Directional stances per ordered pair (`stances[targetId]`: `war \| peace \| alliance`). Effective relation: `war` if **either** declares war; `ally` only if **both** choose alliance; otherwise `peace`. Cancelling an alliance drops to `peace` first. |
| **Attrition** | Standard base period is **48 simulation frames** (at 15 Hz), modified by territory owner's attrition strength and Forage/Supply/Logistics techs. **Peace** has its own special **8-frame** attrition period. |
| **City Capture** | Reducing a City Center to `0 HP` does **not** destroy or immediately transfer it. Infantry must approach, and attacker military strength inside the city radius must exceed defender strength. |
| **City Assimilation** | Surrounding territory becomes **neutral** while assimilation runs. Territory transfers to the new owner once assimilation finishes. |
| **City Growth** | Stock thresholds require **more than 5** distinct building types (**6**) for Large City and **more than 9** (**10**) for Major City inside the city radius. |
| **Economy** | Income accumulates **continuously** via fixed-point fractional remainder each tick (rates displayed per 30s). Commerce Limit caps **income rate**, not treasury size (cap `999`; Knowledge ignores Commerce Limit and caps at `999`). |
| **Territory** | Computed over **4×4 tile blocks** comparing weighted influence from Cities, Forts, Temples, Wonders, and Civic tech — not simple circles. |
| **Combat Flanking** | Ordinary land units: Front `1.0×`, Rear `1.5×`, Flank `2.0×`. Mounted units (~`7%`/level) and vehicles (~`6%`/level) receive much smaller flank bonuses. |
| **Caravans** | Individual route valuation based on city sizes, associated buildings, distance, international status, and bonuses. One route per city pair. Pays half value to each participating city. |
| **Victory** | Wonder points and Territory % (`30%–90%`, default `70%`) are configurable. Losing the lead **pauses** the countdown rather than resetting it. |

## 2. Core Simulation Timing

- **Simulation Tick**: Fixed `15 Hz` (`15 frames = 1 second`) decoupled from `60 FPS` Canvas rendering (`requestAnimationFrame` + interpolation). (Current repo runs `10 Hz`; migrate carefully when ready.)
- **Update Order (Proposed)**:
  1. Apply player commands
  2. Technology & production queues
  3. Diplomacy & territory (`4×4` blocks)
  4. Unit order queues, movement & collisions
  5. Combat, attrition & supply wagons
  6. Continuous economy, shared market & caravans
  7. City growth, capture & assimilation
  8. Victory conditions & Armageddon clock

## 3. Governments & Patriots (Thrones & Patriots)

Senate unlocks in the Classical Age (building it in a non-capital city moves the capital). One choice per tier; earlier bonuses stack:

| Tier / Age | Choice A | Choice B |
|---|---|---|
| **Classical** | **Despotism** (cheaper Military tech/units) — *Despot* | **Republic** (higher Commerce Limit) — *Senator* |
| **Gunpowder** | **Monarchy** (cheaper/faster Cavalry) — *King* | **Democracy** (cheaper non-Library tech) — *President* |
| **Industrial** | **Socialism** (cheaper/faster Factory/Airbase/Dock units) — *Comrade* | **Capitalism** (+100 Oil/30s, +500 Oil) — *CEO* |

One Patriot allowed per player at a time.

## 4. Recommended Modular Split (When Expanding)

Keep simulation separate from rendering and avoid a single giant `simulation.ts`. Split incrementally into:
- `server/src/simulation/diplomacy.ts` (directional stances, tribute tax `51% + 7% × commerceLevel`)
- `server/src/simulation/territory.ts` (`4×4` influence blocks, border tinting including mountains/forests)
- `server/src/simulation/cities.ts` (capture strength check, neutral assimilation, 6/10 growth)
- `server/src/simulation/economy.ts` (continuous fixed-point income, Commerce Limit, shared Market)
- `server/src/simulation/combat.ts` (order queues, counter matrix, directional flanking, garrisons, attrition)
- `server/src/simulation/naval.ts` (`dock`, `warship`, `transport_ship`, water pathfinding)

## 5. Already-Prepared Sprite Assets

All isometric WebP assets live in `client/public/assets/` (30° angle, warm top-left sunlight, chroma-keyed `#FF00FF`, compressed):
- **Terrain**: `grass.webp`, `forest.webp`, `mountain.webp`
- **Buildings**: `city`, `barracks`, `market`, `farm`, `temple`, `library`, `tower`, `woodcutter`, `granary`, `dock` (`_ancient.webp`)
- **Units**: `citizen`, `scout`, `light_infantry`, `heavy_infantry`, `ranged`, `cavalry`, `caravan`, `warship`, `transport_ship` (`.webp`)

*(Note: `dock_ancient.webp`, `warship.webp`, and `transport_ship.webp` are staged and ready to add to `manifest.json` once Codex adds naval types to `shared/types.ts`.)*
