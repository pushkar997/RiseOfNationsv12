# Classic Rise of Nations (2003 / Extended Edition) — Authoritative Mechanics Spec

Target architecture for **Epochs of Dominion** expansion (keep current `server/` + `client/` working while upgrading in sequential slices).

## 1. Core Simulation Constants
- **Tick Rate:** 10–15 Hz authoritative server tick (`economyWindow = 30s`, e.g., 450 ticks at 15 Hz or 300 ticks at 10 Hz).
- **Map Scale:** Expand from `36×24` to `72×48` (4× area) with ocean borders, islands, shallow crossings, and `archipelago` map.
- **Commerce Limit (Resource flow cap per 30s):** Food, Timber, Metal, Wealth, Oil start at `70/30s`; step via Commerce tech `70 → 100 → 150 → 200 → 260 → 320 → 400 → 500 → 999`. Knowledge ignores Commerce Limit (caps at `999`).
- **Population Limit:** Starts at `25`, `+25` per Military tech up to `200` at Military 7. Artillery & most ships cost `2` pop; others `1` pop. Queued units freeze at 100% if at cap.

## 2. Diplomacy State Machine (Always-Connected Pairs)
Every pair `(A, B)` is always in `ally`, `peace`, or `war`:
- **Ally:** `0` attrition inside each other's borders; can build inside ally territory; international Caravan trade (Commerce 3+) pays **full income to both nations** simultaneously. Breaking an alliance drops to `peace` first.
- **Peace (Neutral):** Foreign military units & buildings take **+200% attrition (3×)** compared to War; no building; no trade. Declaring War costs Wealth.
- **War:** Standard attrition rate; no building; no trade. Attacking an ally auto-flips to War.
- **World Government (Future Tech):** Forces permanent War on all non-allies; disables Peace; instant assimilation & victory timers.

## 3. Borders, Attrition & Supply Wagons
- Borders push from: Cities (Small→Large→Major), Civic Library tech, Temples (+Religion), Forts/Castles, and Wonders.
- Building outside own/ally borders blocked except coastal colonization on a new landmass after Commerce 2 (`Coinage`).
- **Attrition:** Base `1 HP / 3.2s` for land military units in non-allied territory. Each Tower Attrition tech doubles the rate. Buildings take fixed `8 HP / 2.1s` (not shielded by Supply Wagons).
- **Immunities:** Scouts, Spies, Supply Wagons, Air & Naval units (standard modes).
- **Supply Wagon:** Medieval Age, Siege Factory. `80F / 80T` ramping `+40/+40` (cap `240/240`). `90 HP`, `14`-tile radius, shields own units only (never allies), speeds nearby siege reload.

## 4. Cities — Capture & Assimilation (Cannot Be Destroyed)
Dropping a City to `0 HP` and moving Infantry or Cavalry adjacent flips ownership immediately (along with its civic buildings & Wonders):
| Tier | Unlock | HP | Armor | Garrison | Eco Radius | Building HP Aura |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Small City | Starting / founded | 1,200 | 3 | 10 | 20 | Base |
| Large City | Medieval + 5 unique buildings | 2,500 | 5 | 15 | 24 | +35% |
| Major City | Industrial + 9 unique buildings | 5,000 | 7 | 20 | 28 | +70% |

- **Assimilation:** ~133s default (cannot train Citizens, garrison, or self-repair during assimilation).
- **Razing constraints:** Cannot raze Capital; cannot raze city while civic buildings remain in radius.

## 5. Naval & Island Expansion Layer (New)
- **Dock:** Coastal building placed on land adjacent to water. Trains ships & serves as naval repair/drop-off.
- **Transport Ship:** Carries up to 6 land units across ocean to colonize islands.
- **Warship:** Age-scaled (`Trireme → Caravel → Frigate → Destroyer → Missile Cruiser`).
- **Water-only pathfinding** for ships; shallow water crossings for islands where appropriate.

## 6. Combat, Economy, Market & Victory
- **Counters:** Heavy Infantry (Pikemen) > Cavalry; Ranged (Archers) > Heavy Infantry; Cavalry > Ranged / Light Infantry / Siege.
- **Flanking / Positional:** Front `1.0×`, Rear `1.5×`, Flank `2.0×`.
- **Caravans:** Cap `1 + Commerce level`. Formula: `(2 + 2×Large + 4×Major + BuildingsInEitherRadius) × DistanceMultiplier` (capped at `2.0×`). Base `10F/30T`, ramps `+10F/+5T`, `90 HP`, `50W` plunder.
- **Market:** Unlocks Commerce 1 (`Barter`); Buy/Sell opens Commerce 2 (`Coinage`). Knowledge untradeable. Global dynamic supply/demand price drift.
- **Armageddon Clock:** Starts at `4 + N_nations + 2×N_teams` on first nuke. Each nuke `-1` (0 = global defeat). Missile Shield Future Tech `+2`.
- **Victory:** Capital timer / Conquest, `70%` Territory (configurable `50–60%`), or Wonder Point lead (`+8` default).

## 7. Deterministic Server Tick Order
1. Diplomacy & border recomputation
2. Economy accumulation (clamp to `commerceLimit`, Knowledge uncapped to `999`) + Market price reversion
3. War Zone Attrition (land units + buildings outside non-allied borders, check Supply Wagon radius)
4. Combat (RPS counter + facing dot product + siege reload) & City Capture/Assimilation
5. Victory & Armageddon Clock evaluation → broadcast compact diffs
