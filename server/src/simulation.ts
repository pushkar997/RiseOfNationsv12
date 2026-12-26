import {
  AGES,
  BASE_MARKET_PRICES,
  BUILDINGS,
  CRUISE_MISSILE_COST,
  DEV_FREE_FAST_UPGRADES,
  FUTURE_TECH_COST,
  LIBRARY_TRACKS,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_FARMS_PER_CITY,
  MAX_SCHOLARS_PER_UNIVERSITY,
  NATIONS,
  NUKE_MISSILE_COST,
  RESOURCE_IDS,
  SPECIAL_TECHS,
  STARTING_RESOURCES,
  TERRITORY_VICTORY_PCT,
  TICK_DT,
  TRADE_RESOURCES,
  UNITS,
  WONDER_HOLD_SECONDS,
  canAfford,
  generateMap,
  getCaravanCost,
  getDistanceMultiplier,
  getScaledAgeCost,
} from '../../shared/gameData.js';
import type {
  AgeIndex,
  BuildingState,
  BuildingType,
  CitySize,
  ClientMessage,
  GameEvent,
  GameSnapshot,
  LibraryTrack,
  LobbySettings,
  MapData,
  MarketState,
  MissileProjectile,
  NationId,
  PacingMode,
  PartialResourceBag,
  PlayerState,
  ResourceBag,
  ResourceId,
  RoadTileUpdate,
  TradeResourceId,
  UnitState,
  UnitType,
  Vec2,
  WinnerInfo,
} from '../../shared/types.js';

export interface SimInitPlayer {
  id: string;
  name: string;
  nation: NationId;
  isBot: boolean;
  connected: boolean;
  slotIndex: number;
}

function emptyBag(): ResourceBag {
  return { food: 0, timber: 0, metal: 0, oil: 0, wealth: 0, knowledge: 0 };
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function buildingCenter(b: BuildingState): Vec2 {
  return { x: b.tx + b.size * 0.5, y: b.ty + b.size * 0.5 };
}

function citySizeBonus(sz?: CitySize): number {
  if (sz === 'major') return 4;
  if (sz === 'large') return 2;
  return 0;
}

export class GameSimulation {
  readonly roomCode: string;
  readonly mapData: MapData;
  readonly pacing: PacingMode;
  readonly pacingMult: number;
  readonly wonderVictory: boolean;

  tick = 0;
  elapsedSec = 0;
  phase: 'playing' | 'ended' = 'playing';
  winner?: WinnerInfo;

  players = new Map<string, PlayerState>();
  buildings = new Map<string, BuildingState>();
  units = new Map<string, UnitState>();
  missiles = new Map<string, MissileProjectile>();

  territory: string[] = new Array(MAP_WIDTH * MAP_HEIGHT).fill('');
  roads = new Set<string>(); // "x,y"
  pendingRoadUpdates: RoadTileUpdate[] = [];
  market: MarketState;

  private events: GameEvent[] = [];
  private nextEventId = 1;
  private nextEntityId = 1;
  private territoryDirty = true;
  private marketDecayTimer = 0;
  private alarmCooldowns = new Map<string, number>(); // playerId -> last alarm elapsedSec
  private caravanSoundCooldown = new Map<string, number>();
  private landTileCount = 0;

  constructor(roomCode: string, settings: LobbySettings, initPlayers: SimInitPlayer[]) {
    this.roomCode = roomCode;
    this.mapData = generateMap(settings.mapId);
    this.pacing = settings.pacing;
    this.pacingMult = settings.pacing === 'blitz' ? 1.5 : 0.72;
    this.wonderVictory = settings.wonderVictory;

    for (const t of this.mapData.tiles) {
      if (t !== 'water') this.landTileCount++;
    }

    this.market = {
      buyPrice: {
        food: BASE_MARKET_PRICES.food.buy,
        timber: BASE_MARKET_PRICES.timber.buy,
        metal: BASE_MARKET_PRICES.metal.buy,
        oil: BASE_MARKET_PRICES.oil.buy,
      },
      sellPrice: {
        food: BASE_MARKET_PRICES.food.sell,
        timber: BASE_MARKET_PRICES.timber.sell,
        metal: BASE_MARKET_PRICES.metal.sell,
        oil: BASE_MARKET_PRICES.oil.sell,
      },
    };

    const allIds = initPlayers.map((p) => p.id);

    for (const ip of initPlayers) {
      const n = NATIONS[ip.nation];
      const player: PlayerState = {
        id: ip.id,
        name: ip.name,
        nation: ip.nation,
        color: n.color,
        isBot: ip.isBot,
        connected: ip.connected,
        eliminated: false,
        age: 0,
        ageProgress: 0,
        ageResearchDuration: 0,
        advancingAge: false,
        resources: { ...STARTING_RESOURCES },
        ratesPer30s: emptyBag(),
        pop: 0,
        popCap: 15,
        caravanCount: 0,
        caravanCap: 1 + n.extraCaravanCap,
        caravansBuilt: 0,
        territoryTiles: 0,
        territoryPct: 0,
        score: 0,
        techs: {
          military: 0,
          civic: 0,
          commerce: 0,
          science: 0,
          futureTech: 0,
          special: n.granaryStartsUnlocked ? { granary_innate: 1 } : {},
        },
        allies: [],
        atWarWith: allIds.filter((id) => id !== ip.id),
        ready: true,
        cityCount: 0,
        totalTechsCount: 0,
        wonderOwner: false,
      };
      this.players.set(player.id, player);

      const spawn = this.mapData.spawns[ip.slotIndex % this.mapData.spawns.length];
      // Spawn Capital City
      const city = this.spawnBuilding(player.id, 'city', spawn.x, spawn.y, true, true);
      city.cityName = n.cityNames[0] ?? 'Capital';

      // Spawn starting Citizens (4) and Scout (1)
      const nearestForests = this.findNearestForestTiles(spawn.x + 1, spawn.y + 1, 14, 4);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2 + 0.4;
        const citizen = this.spawnUnit(
          player.id,
          'citizen',
          spawn.x + 1 + Math.cos(angle) * 2.1,
          spawn.y + 1 + Math.sin(angle) * 2.1,
        );
        // Auto-assign starting citizens so workers are immediately visible & productive
        if (nearestForests.length > 0 && i < 3) {
          const ft = nearestForests[i % nearestForests.length];
          citizen.state = 'gather';
          citizen.gatherResource = 'timber';
          citizen.targetPos = { x: ft.x + 0.5, y: ft.y + 0.5 };
          citizen.path = this.findPath(citizen.x, citizen.y, ft.x + 0.5, ft.y + 0.5, false);
        } else {
          const fx = clamp(spawn.x - 1, 1, MAP_WIDTH - 2);
          const fy = clamp(spawn.y + 1, 1, MAP_HEIGHT - 2);
          citizen.state = 'gather';
          citizen.gatherResource = 'food';
          citizen.targetPos = { x: fx + 0.5, y: fy + 0.5 };
          citizen.path = this.findPath(citizen.x, citizen.y, fx + 0.5, fy + 0.5, false);
        }
      }
      this.spawnUnit(player.id, 'scout', spawn.x + 3.2, spawn.y + 1.0);

      // Vespera starts with a Market
      if (n.startsWithMarket) {
        const mPos = this.findFreeTileNear(spawn.x - 1, spawn.y + 2, 1, 4);
        if (mPos) this.spawnBuilding(player.id, 'market', mPos.x, mPos.y, true, false);
      }
    }

    this.recomputeTerritory();
    this.recomputeDerivedStats();
  }

  private genId(prefix: string): string {
    return `${prefix}_${this.nextEntityId++}`;
  }

  private pushEvent(ev: Omit<GameEvent, 'id'>) {
    this.events.push({ id: this.nextEventId++, ...ev });
  }

  private tileAt(x: number, y: number): string {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) return 'water';
    return this.mapData.tiles[ty * MAP_WIDTH + tx];
  }

  isWalkable(tx: number, ty: number, flying = false, isNaval = false): boolean {
    if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) return false;
    if (flying) return true;
    const t = this.mapData.tiles[ty * MAP_WIDTH + tx];
    if (isNaval) return t === 'water';
    return t !== 'water' && t !== 'mountain';
  }

  isWaterAdjacent(tx: number, ty: number, size: number): boolean {
    for (let dy = -1; dy <= size; dy++) {
      for (let dx = -1; dx <= size; dx++) {
        if (dx >= 0 && dx < size && dy >= 0 && dy < size) continue;
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx >= 0 && nx < MAP_WIDTH && ny >= 0 && ny < MAP_HEIGHT) {
          if (this.mapData.tiles[ny * MAP_WIDTH + nx] === 'water') return true;
        }
      }
    }
    return false;
  }

  findNearestWaterTile(cx: number, cy: number, maxR = 4): Vec2 | null {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    const x0 = Math.max(0, Math.floor(cx) - maxR);
    const x1 = Math.min(MAP_WIDTH - 1, Math.ceil(cx) + maxR);
    const y0 = Math.max(0, Math.floor(cy) - maxR);
    const y1 = Math.min(MAP_HEIGHT - 1, Math.ceil(cy) + maxR);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (this.mapData.tiles[y * MAP_WIDTH + x] === 'water') {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (d < bestD) {
            bestD = d;
            best = { x: x + 0.5, y: y + 0.5 };
          }
        }
      }
    }
    return best;
  }

  findNearestLandTile(cx: number, cy: number, maxR = 4): Vec2 | null {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    const x0 = Math.max(0, Math.floor(cx) - maxR);
    const x1 = Math.min(MAP_WIDTH - 1, Math.ceil(cx) + maxR);
    const y0 = Math.max(0, Math.floor(cy) - maxR);
    const y1 = Math.min(MAP_HEIGHT - 1, Math.ceil(cy) + maxR);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (this.isWalkable(x, y, false, false)) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          if (d < bestD) {
            bestD = d;
            best = { x: x + 0.5, y: y + 0.5 };
          }
        }
      }
    }
    return best;
  }

  findNearestForestTiles(cx: number, cy: number, maxR = 14, limit = 4): Vec2[] {
    const found: { x: number; y: number; d: number }[] = [];
    const x0 = Math.max(0, Math.floor(cx) - maxR);
    const x1 = Math.min(MAP_WIDTH - 1, Math.floor(cx) + maxR);
    const y0 = Math.max(0, Math.floor(cy) - maxR);
    const y1 = Math.min(MAP_HEIGHT - 1, Math.floor(cy) + maxR);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (this.mapData.tiles[y * MAP_WIDTH + x] === 'forest') {
          found.push({ x, y, d: Math.hypot(x + 0.5 - cx, y + 0.5 - cy) });
        }
      }
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, limit).map(({ x, y }) => ({ x, y }));
  }

  findFreeTileNear(cx: number, cy: number, size: number, maxR = 6): Vec2 | null {
    for (let r = 0; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (this.canPlaceBuilding(tx, ty, size, 'market', null, true)) {
            return { x: tx, y: ty };
          }
        }
      }
    }
    return null;
  }

  private canPlaceBuilding(
    tx: number,
    ty: number,
    size: number,
    type: BuildingType,
    ownerId: string | null,
    ignoreTerritory = false,
  ): boolean {
    if (tx < 0 || ty < 0 || tx + size > MAP_WIDTH || ty + size > MAP_HEIGHT) return false;

    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const t = this.mapData.tiles[(ty + dy) * MAP_WIDTH + (tx + dx)];
        if (t === 'water' || t === 'bridge') return false;
        if (type === 'mine') {
          // Mine can be placed ON or adjacent to mountain
        } else if (type === 'oil_well') {
          if (t !== 'oil_patch') return false;
        } else if (t === 'mountain') {
          return false;
        }
        if (t === 'mountain' && type !== 'mine') return false;
      }
    }

    // Check Mine adjacency if not directly on mountain
    if (type === 'mine') {
      let nearMtn = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = tx + dx;
          const ny = ty + dy;
          if (nx >= 0 && nx < MAP_WIDTH && ny >= 0 && ny < MAP_HEIGHT) {
            if (this.mapData.tiles[ny * MAP_WIDTH + nx] === 'mountain') nearMtn = true;
          }
        }
      }
      if (!nearMtn) return false;
    }

    // Dock must be placed on land adjacent to water
    if (type === 'dock' && !this.isWaterAdjacent(tx, ty, size)) {
      return false;
    }

    // Overlap check with existing buildings
    for (const b of this.buildings.values()) {
      const overlap =
        tx < b.tx + b.size &&
        tx + size > b.tx &&
        ty < b.ty + b.size &&
        ty + size > b.ty;
      if (overlap) return false;
    }

    // Farm cap: max 5 farms per owned city
    if (ownerId && type === 'farm') {
      let nearestCity: BuildingState | undefined;
      let nearestDist = Infinity;
      for (const b of this.buildings.values()) {
        if (b.ownerId === ownerId && b.type === 'city') {
          const c = buildingCenter(b);
          const d = dist(c.x, c.y, tx + 0.5, ty + 0.5);
          if (d < nearestDist) {
            nearestDist = d;
            nearestCity = b;
          }
        }
      }
      if (!nearestCity || nearestDist > 6.5) return false;
      const nc = buildingCenter(nearestCity);
      let farmCount = 0;
      for (const b of this.buildings.values()) {
        if (b.ownerId === ownerId && b.type === 'farm') {
          const bc = buildingCenter(b);
          if (dist(bc.x, bc.y, nc.x, nc.y) <= 6.5) farmCount++;
        }
      }
      if (farmCount >= MAX_FARMS_PER_CITY) return false;
    }

    // Territory check: must build inside own territory unless City, Mine, Oil Well, or Dock (near coast)
    if (!ignoreTerritory && ownerId && type !== 'city' && type !== 'mine' && type !== 'oil_well' && type !== 'dock') {
      const tOwner = this.territory[ty * MAP_WIDTH + tx];
      if (tOwner !== ownerId) return false;
    }

    return true;
  }

  private getWoodcutterForestBonus(tx: number, ty: number): number {
    let forestTiles = 0;
    for (let y = Math.max(0, ty - 2); y <= Math.min(MAP_HEIGHT - 1, ty + 2); y++) {
      for (let x = Math.max(0, tx - 2); x <= Math.min(MAP_WIDTH - 1, tx + 2); x++) {
        if (this.mapData.tiles[y * MAP_WIDTH + x] === 'forest') forestTiles++;
      }
    }
    return Math.min(0.5, forestTiles * 0.05);
  }

  getBuildingMaxHp(player: PlayerState, type: BuildingType): number {
    const def = BUILDINGS[type];
    const nation = NATIONS[player.nation];
    let mult = 1.0;
    if (type === 'tower' || type === 'fort') mult *= nation.towerFortHpMult;
    const civic = player.techs.civic;
    if (civic >= 1) mult += 0.1;
    if (civic >= 2) mult += 0.1;
    if (civic >= 3) mult += 0.15;
    if (civic >= 5) mult += 0.15;
    if (civic >= 7) mult += 0.2;
    if (player.techs.special['construction_1']) mult += 0.25;
    if (player.techs.special['construction_2']) mult += 0.35;
    if (player.techs.special['construction_3']) mult += 0.45;
    if ((type === 'fort' || type === 'tower') && player.techs.special['fortification_1']) mult += 0.35;
    if ((type === 'fort' || type === 'tower') && player.techs.special['strategic_reserves_3']) mult += 0.45;
    if (type === 'city') {
      let templeCount = 0;
      for (const b of this.buildings.values()) {
        if (b.ownerId === player.id && b.type === 'temple' && b.built) templeCount++;
      }
      if (templeCount > 0) mult += 0.25;
      if (player.techs.special['religion_1']) mult += 0.4;
      if (player.techs.special['religion_2']) mult += 0.4;
      if (player.techs.special['religion_3']) mult += 0.45;
    }
    return Math.round(def.maxHp * mult);
  }

  getUnitMaxHp(player: PlayerState, type: UnitType): number {
    const def = UNITS[type];
    const nation = NATIONS[player.nation];
    let mult = type === 'citizen' || type === 'caravan' || type === 'scholar' ? 1.0 : AGES[player.age].unitScale;
    if (type === 'caravan') mult *= nation.caravanHpMult;
    if (type === 'heavy_infantry') mult *= nation.heavyInfantryHpMult;
    if (def.isCombat) {
      if (player.techs.military >= 3) mult *= 1.1;
      if (player.techs.military >= 5) mult *= 1.12;
      if (player.techs.military >= 7) mult *= 1.15;
      mult *= 1 + player.techs.futureTech * 0.08;
    }
    if (def.isNaval) {
      if (player.techs.special['navigation_1']) mult *= 1.2;
      if (player.techs.special['shipwright_2']) mult *= 1.3;
      if (player.techs.special['armada_3']) mult *= 1.35;
    }
    return Math.round(def.maxHp * mult);
  }

  getUnitAttack(player: PlayerState, type: UnitType): number {
    const def = UNITS[type];
    if (def.attack <= 0) return 0;
    let mult = def.isCombat ? AGES[player.age].unitScale : 1.0;
    if (def.isCombat) {
      if (player.techs.military >= 1) mult *= 1.08;
      if (player.techs.military >= 2) mult *= 1.1;
      if (player.techs.military >= 4) mult *= 1.12;
      if (player.techs.military >= 6) mult *= 1.15;
      if (player.techs.military >= 7) mult *= 1.15;
      mult *= 1 + player.techs.futureTech * 0.08;
    }
    if (def.isNaval) {
      if (player.techs.special['shipwright_2']) mult *= 1.3;
      if (player.techs.special['armada_3']) mult *= 1.35;
    }
    return def.attack * mult;
  }

  private refreshCombatUnitStats(player: PlayerState) {
    for (const unit of this.units.values()) {
      if (unit.ownerId !== player.id || !UNITS[unit.type].isCombat) continue;
      const oldMax = unit.maxHp;
      unit.maxHp = this.getUnitMaxHp(player, unit.type);
      unit.hp = Math.min(unit.maxHp, unit.hp + (unit.maxHp - oldMax));
    }
  }

  getBuildingCost(player: PlayerState, type: BuildingType): PartialResourceBag {
    const base = { ...BUILDINGS[type].cost };
    const nation = NATIONS[player.nation];
    if ((type === 'library' || type === 'university') && base.timber) {
      base.timber = Math.round(base.timber * nation.libUniTimberMult);
    }
    if (type === 'farm' && base.timber) {
      base.timber = Math.round(base.timber * nation.farmTimberMult);
    }
    return base;
  }

  private isDevFast(player: PlayerState): boolean {
    return DEV_FREE_FAST_UPGRADES && !player.isBot;
  }

  private spend(player: PlayerState, cost: PartialResourceBag): boolean {
    if (this.isDevFast(player)) return true;
    if (!canAfford(player.resources, cost)) return false;
    for (const k of RESOURCE_IDS) {
      const v = cost[k] ?? 0;
      if (v > 0) player.resources[k] -= v;
    }
    return true;
  }

  spawnBuilding(
    ownerId: string,
    type: BuildingType,
    tx: number,
    ty: number,
    built = false,
    isCapital = false,
  ): BuildingState {
    const player = this.players.get(ownerId)!;
    const def = BUILDINGS[type];
    const maxHp = this.getBuildingMaxHp(player, type);
    const id = this.genId('b');
    let cityName: string | undefined;
    if (type === 'city') {
      const nation = NATIONS[player.nation];
      const count = Array.from(this.buildings.values()).filter((b) => b.ownerId === ownerId && b.type === 'city').length;
      cityName = nation.cityNames[count % nation.cityNames.length] ?? `City ${count + 1}`;
    }
    const b: BuildingState = {
      id,
      ownerId,
      type,
      tx,
      ty,
      size: def.size,
      hp: built ? maxHp : Math.max(1, Math.round(maxHp * 0.15)),
      maxHp,
      built,
      buildProgress: built ? 1 : 0,
      isCapital: isCapital || undefined,
      citySize: type === 'city' ? 'small' : undefined,
      cityName,
      queue: [],
      attackCooldown: 0,
      garrisonIds: [],
      scholarsAssigned: 0,
      wonderTimer: type === 'wonder' ? 0 : undefined,
    };
    this.buildings.set(id, b);
    if (built) this.territoryDirty = true;
    return b;
  }

  spawnUnit(ownerId: string, type: UnitType, x: number, y: number): UnitState {
    const player = this.players.get(ownerId)!;
    const maxHp = this.getUnitMaxHp(player, type);
    const id = this.genId('u');
    const u: UnitState = {
      id,
      ownerId,
      type,
      x: clamp(x, 0.5, MAP_WIDTH - 0.5),
      y: clamp(y, 0.5, MAP_HEIGHT - 0.5),
      vx: 0,
      vy: 0,
      facing: 0,
      hp: maxHp,
      maxHp,
      state: 'idle',
      attackCooldown: 0,
      attritionActive: false,
      supplied: true,
      recoil: 0,
    };
    this.units.set(id, u);
    return u;
  }

  private assignBuilders(ownerId: string, unitIds: string[], building: BuildingState) {
    const target = buildingCenter(building);
    for (const unitId of unitIds) {
      const unit = this.units.get(unitId);
      if (!unit || unit.ownerId !== ownerId || unit.type !== 'citizen' || unit.garrisonedIn) continue;
      unit.state = 'build';
      unit.targetId = building.id;
      unit.targetPos = { x: target.x, y: target.y };
      unit.gatherResource = undefined;
      unit.gatherTimer = 0;
      unit.path = this.findPath(unit.x, unit.y, target.x, target.y, false);
    }
  }

  private hasAvailableBuilder(ownerId: string, unitIds: string[]): boolean {
    for (const unitId of unitIds) {
      const unit = this.units.get(unitId);
      if (unit && unit.ownerId === ownerId && unit.type === 'citizen' && !unit.garrisonedIn) return true;
    }
    return false;
  }

  private releaseBuilders(buildingId: string) {
    for (const unit of this.units.values()) {
      if (unit.type !== 'citizen' || unit.state !== 'build' || unit.targetId !== buildingId) continue;
      unit.state = 'idle';
      unit.targetId = undefined;
      unit.targetPos = undefined;
      unit.path = undefined;
    }
  }

  private hasBuiltDock(playerId: string): boolean {
    for (const b of this.buildings.values()) {
      if (b.ownerId === playerId && b.type === 'dock' && b.built) return true;
    }
    return false;
  }

  // ===== A* Pathfinding on 92x64 grid =====
  findPath(startX: number, startY: number, goalX: number, goalY: number, flying = false, isNaval = false, canEmbark = false): Vec2[] {
    const sx = clamp(Math.floor(startX), 0, MAP_WIDTH - 1);
    const sy = clamp(Math.floor(startY), 0, MAP_HEIGHT - 1);
    const gx = clamp(Math.floor(goalX), 0, MAP_WIDTH - 1);
    const gy = clamp(Math.floor(goalY), 0, MAP_HEIGHT - 1);

    if (flying) {
      return [{ x: goalX, y: goalY }];
    }
    if (sx === gx && sy === gy) return [{ x: goalX, y: goalY }];

    const canStep = (tx: number, ty: number) => {
      if (this.isWalkable(tx, ty, false, isNaval)) return true;
      if (!isNaval && canEmbark && tx >= 0 && tx < MAP_WIDTH && ty >= 0 && ty < MAP_HEIGHT) {
        return this.mapData.tiles[ty * MAP_WIDTH + tx] === 'water';
      }
      return false;
    };

    // Simple bounded A*
    const key = (x: number, y: number) => y * MAP_WIDTH + x;
    const open: { x: number; y: number; g: number; f: number }[] = [
      { x: sx, y: sy, g: 0, f: Math.hypot(gx - sx, gy - sy) },
    ];
    const cameFrom = new Int32Array(MAP_WIDTH * MAP_HEIGHT).fill(-1);
    const gScore = new Float32Array(MAP_WIDTH * MAP_HEIGHT).fill(Infinity);
    const closed = new Uint8Array(MAP_WIDTH * MAP_HEIGHT);
    gScore[key(sx, sy)] = 0;

    let closestKey = key(sx, sy);
    let closestH = Math.hypot(gx - sx, gy - sy);

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
    ];

    let iterations = 0;
    while (open.length > 0 && iterations++ < 6500) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const cur = open.splice(bestIdx, 1)[0];
      const ck = key(cur.x, cur.y);
      if (closed[ck]) continue;
      closed[ck] = 1;

      if (cur.x === gx && cur.y === gy) {
        closestKey = ck;
        break;
      }

      const hCur = Math.hypot(gx - cur.x, gy - cur.y);
      if (hCur < closestH) {
        closestH = hCur;
        closestKey = ck;
      }

      for (const [dx, dy, cost] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || nx >= MAP_WIDTH || ny < 0 || ny >= MAP_HEIGHT) continue;
        const nk = key(nx, ny);
        if (closed[nk]) continue;
        const isGoal = nx === gx && ny === gy;
        if (!canStep(nx, ny) && !(isGoal && !isNaval)) continue;
        // Avoid cutting diagonally across impassable corners
        if (dx !== 0 && dy !== 0) {
          if (!canStep(cur.x + dx, cur.y) || !canStep(cur.x, cur.y + dy)) {
            continue;
          }
        }
        const isWaterTile = this.mapData.tiles[nk] === 'water';
        const stepMult = !isNaval && canEmbark && isWaterTile ? 1.8 : 1.0;
        const tentG = cur.g + cost * stepMult;
        if (tentG < gScore[nk]) {
          cameFrom[nk] = ck;
          gScore[nk] = tentG;
          open.push({ x: nx, y: ny, g: tentG, f: tentG + Math.hypot(gx - nx, gy - ny) });
        }
      }
    }

    const path: Vec2[] = [];
    let trace = closestKey;
    while (trace !== -1 && trace !== key(sx, sy)) {
      const tx = trace % MAP_WIDTH;
      const ty = Math.floor(trace / MAP_WIDTH);
      path.push({ x: tx + 0.5, y: ty + 0.5 });
      trace = cameFrom[trace];
    }
    path.reverse();
    if (path.length > 0 && closestKey === key(gx, gy)) {
      path[path.length - 1] = { x: clamp(goalX, 0.5, MAP_WIDTH - 0.5), y: clamp(goalY, 0.5, MAP_HEIGHT - 0.5) };
    }
    return path;
  }

  private findNavalRoute(startX: number, startY: number, goalX: number, goalY: number): { path: Vec2[]; target: Vec2 } | null {
    let startTileX = Math.floor(startX);
    let startTileY = Math.floor(startY);
    if (!this.isWalkable(startTileX, startTileY, false, true)) {
      const rescued = this.findNearestWaterTile(startX, startY, 8);
      if (!rescued) return null;
      startX = rescued.x;
      startY = rescued.y;
      startTileX = Math.floor(startX);
      startTileY = Math.floor(startY);
    }

    const goalTileX = Math.floor(goalX);
    const goalTileY = Math.floor(goalY);
    const goalIsWater = this.isWalkable(goalTileX, goalTileY, false, true);
    const path = this.findPath(startX, startY, goalX, goalY, false, true);
    let target = path[path.length - 1];
    if (!target) {
      // A shore click can already be closest to the ship's current water tile.
      target = { x: startTileX + 0.5, y: startTileY + 0.5 };
      path.push(target);
    }

    if (!this.isWalkable(Math.floor(target.x), Math.floor(target.y), false, true)) return null;
    // Allow sailing to the closest reachable water tile if strictly closer than start
    // (avoids getting stuck on distant sea routes across big maps), while never pulling onto land.
    if (goalIsWater && (Math.floor(target.x) !== goalTileX || Math.floor(target.y) !== goalTileY)) {
      const startDist = Math.hypot(goalX - startX, goalY - startY);
      const endDist = Math.hypot(goalX - target.x, goalY - target.y);
      if (endDist >= startDist - 0.5) return null;
    }
    return { path, target };
  }

  private findNavalFiringRoute(unit: UnitState, target: Vec2, extraRange = 0): { path: Vec2[]; target: Vec2 } | null {
    const route = this.findNavalRoute(unit.x, unit.y, target.x, target.y);
    if (!route || dist(route.target.x, route.target.y, target.x, target.y) > UNITS[unit.type].range + extraRange) return null;
    return route;
  }

  // ===== Command Handling (Authoritative Validation) =====
  handleCommand(playerId: string, msg: ClientMessage): string | null {
    if (this.phase !== 'playing') return null;
    const player = this.players.get(playerId);
    if (!player || player.eliminated) return null;

    switch (msg.type) {
      case 'cmd_move': {
        let movedCount = 0;
        let rejectedNavalCount = 0;
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn) continue;
          if (u.type === 'caravan') continue; // caravans stay on routes
          const def = UNITS[u.type];
          const tx = clamp(msg.x, 0.5, MAP_WIDTH - 0.5);
          const ty = clamp(msg.y, 0.5, MAP_HEIGHT - 0.5);
          if (def.isNaval) {
            if (!this.isWalkable(Math.floor(u.x), Math.floor(u.y), false, true)) {
              const water = this.findNearestWaterTile(u.x, u.y, 8);
              if (water) {
                u.x = water.x;
                u.y = water.y;
              }
            }
            const route = this.findNavalRoute(u.x, u.y, tx, ty);
            if (!route) {
              rejectedNavalCount++;
              continue;
            }
            u.state = 'move';
            u.targetId = undefined;
            u.attackMove = false;
            u.attackMoveTarget = undefined;
            u.gatherResource = undefined;
            u.gatherTimer = 0;
            u.targetPos = route.target;
            u.path = route.path;
          } else {
            u.state = 'move';
            u.targetId = undefined;
            u.attackMove = false;
            u.attackMoveTarget = undefined;
            u.gatherResource = undefined;
            u.gatherTimer = 0;
            u.targetPos = { x: tx, y: ty };
            u.path = this.findPath(u.x, u.y, tx, ty, Boolean(def.isFlying), false, this.hasBuiltDock(playerId));
          }
          movedCount++;
        }
        if (movedCount === 0 && rejectedNavalCount > 0) return 'No navigable water route to that destination';
        return null;
      }

      case 'cmd_stop': {
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn || u.type === 'caravan') continue;
          u.state = 'idle';
          u.vx = 0;
          u.vy = 0;
          u.targetId = undefined;
          u.targetPos = undefined;
          u.attackMove = undefined;
          u.attackMoveTarget = undefined;
          u.gatherResource = undefined;
          u.gatherTimer = undefined;
          u.path = undefined;
          u.airStrike = undefined;
        }
        return null;
      }

      case 'cmd_attack_move': {
        let movedCount = 0;
        let rejectedNavalCount = 0;
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn) continue;
          const def = UNITS[u.type];
          if (!def.isCombat) continue;
          const tx = clamp(msg.x, 0.5, MAP_WIDTH - 0.5);
          const ty = clamp(msg.y, 0.5, MAP_HEIGHT - 0.5);
          if (def.isNaval) {
            if (!this.isWalkable(Math.floor(u.x), Math.floor(u.y), false, true)) {
              const water = this.findNearestWaterTile(u.x, u.y, 8);
              if (water) {
                u.x = water.x;
                u.y = water.y;
              }
            }
            const route = this.findNavalRoute(u.x, u.y, tx, ty);
            if (!route) {
              rejectedNavalCount++;
              continue;
            }
            u.state = 'move';
            u.targetId = undefined;
            u.attackMove = true;
            u.attackMoveTarget = route.target;
            u.targetPos = route.target;
            u.path = route.path;
          } else {
            u.state = 'move';
            u.targetId = undefined;
            u.attackMove = true;
            u.attackMoveTarget = { x: tx, y: ty };
            u.targetPos = { x: tx, y: ty };
            u.path = this.findPath(u.x, u.y, tx, ty, Boolean(def.isFlying), false, this.hasBuiltDock(playerId));
          }
          movedCount++;
        }
        if (movedCount === 0 && rejectedNavalCount > 0) return 'No navigable water route to that destination';
        return null;
      }

      case 'cmd_attack': {
        const targetUnit = this.units.get(msg.targetId);
        const targetBldg = this.buildings.get(msg.targetId);
        if (!targetUnit && !targetBldg) return 'Target not found';
        const targetOwner = targetUnit?.ownerId ?? targetBldg?.ownerId;
        if (!targetOwner || targetOwner === playerId) return 'Cannot attack own units';
        const hasCombatUnit = msg.unitIds.some((unitId) => {
          const unit = this.units.get(unitId);
          return Boolean(unit && unit.ownerId === playerId && !unit.garrisonedIn && UNITS[unit.type].isCombat);
        });
        if (!hasCombatUnit) return 'Select a combat unit to attack';

        const goal = targetUnit
          ? { x: targetUnit.x, y: targetUnit.y }
          : buildingCenter(targetBldg!);

        let orderedCount = 0;
        let rejectedNavalCount = 0;
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn) continue;
          const def = UNITS[u.type];
          const canAttackNaval = Boolean(def.isNaval || def.isFlying || u.type === 'siege');
          const canAttackAir = Boolean(def.isFlying || def.canTargetAir);
          if (!def.isCombat) continue;
          if (targetUnit && UNITS[targetUnit.type].isNaval && !canAttackNaval) continue;
          if (targetUnit && UNITS[targetUnit.type].isFlying && !canAttackAir) continue;
          let route: { path: Vec2[]; target: Vec2 } | undefined;
          if (def.isNaval && dist(u.x, u.y, goal.x, goal.y) > def.range + (targetBldg ? targetBldg.size * 0.5 : 0.25)) {
            const firingRoute = this.findNavalFiringRoute(u, goal, targetBldg ? targetBldg.size * 0.5 : 0.25);
            if (!firingRoute) {
              rejectedNavalCount++;
              continue;
            }
            route = firingRoute;
          }
          u.state = 'attack';
          u.targetId = msg.targetId;
          u.attackMove = false;
          u.attackMoveTarget = undefined;
          u.targetPos = route?.target ?? goal;
          u.path = route?.path ?? (def.isNaval ? undefined : this.findPath(u.x, u.y, goal.x, goal.y, Boolean(def.isFlying), false, this.hasBuiltDock(playerId)));
          orderedCount++;
        }
        if (orderedCount === 0 && rejectedNavalCount > 0) return 'No navigable firing position for selected ships';
        if (orderedCount === 0) return 'Selected units cannot reach that target';
        // Auto-declare war only after at least one valid combat order was accepted.
        if (!player.atWarWith.includes(targetOwner)) this.setWar(playerId, targetOwner);
        return null;
      }

      case 'cmd_gather': {
        const tx = Math.floor(msg.tx);
        const ty = Math.floor(msg.ty);
        if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) return 'Choose a resource on the map';
        const terrain = this.mapData.tiles[ty * MAP_WIDTH + tx];
        const validResourceTile = (msg.resource === 'timber' && terrain === 'forest') ||
          (msg.resource === 'metal' && terrain === 'mountain') ||
          (msg.resource === 'oil' && terrain === 'oil_patch');
        let validResourceBldg = false;
        for (const b of this.buildings.values()) {
          if (b.ownerId !== playerId || !b.built) continue;
          if (tx >= b.tx && tx < b.tx + b.size && ty >= b.ty && ty < b.ty + b.size) {
            if (
              (msg.resource === 'food' && b.type === 'farm') ||
              (msg.resource === 'timber' && b.type === 'woodcutter') ||
              (msg.resource === 'metal' && b.type === 'mine') ||
              (msg.resource === 'oil' && b.type === 'oil_well')
            ) {
              validResourceBldg = true;
              break;
            }
          }
        }
        if (!validResourceTile && !validResourceBldg) return 'Citizens can gather at Farms, Camps, Mines, Oil Wells, or resource tiles';
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.type !== 'citizen' || u.garrisonedIn) continue;
          u.state = 'gather';
          u.gatherResource = msg.resource;
          u.targetId = undefined;
          u.targetPos = { x: tx + 0.5, y: ty + 0.5 };
          u.gatherTimer = 0;
          u.path = this.findPath(u.x, u.y, tx + 0.5, ty + 0.5, false);
        }
        return null;
      }

      case 'cmd_build': {
        const def = BUILDINGS[msg.buildingType];
        if (!def) return 'Unknown building';
        if (!this.isDevFast(player) && player.age < def.minAge) return `Requires ${AGES[def.minAge].name} Age`;
        if (msg.buildingType === 'wonder' && !this.wonderVictory) return 'Wonder victory disabled';
        if (!this.hasAvailableBuilder(playerId, msg.unitIds)) return 'Select a Citizen to build';

        // A build order on the footprint of an unfinished matching building resumes that project by ID.
        let existingProject: BuildingState | undefined;
        for (const building of this.buildings.values()) {
          if (building.ownerId === playerId && !building.built && building.type === msg.buildingType &&
            msg.tx >= building.tx && msg.tx < building.tx + building.size &&
            msg.ty >= building.ty && msg.ty < building.ty + building.size) {
            existingProject = building;
            break;
          }
        }
        if (existingProject) {
          this.assignBuilders(playerId, msg.unitIds, existingProject);
          return null;
        }

        if (!this.canPlaceBuilding(msg.tx, msg.ty, def.size, msg.buildingType, playerId)) {
          return 'Invalid building placement';
        }
        const cost = this.getBuildingCost(player, msg.buildingType);
        if (!this.spend(player, cost)) return 'Insufficient resources';

        const b = this.spawnBuilding(playerId, msg.buildingType, msg.tx, msg.ty, false, false);
        this.assignBuilders(playerId, msg.unitIds, b);
        return null;
      }

      case 'cmd_repair': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId) return 'Invalid building';
        if (!this.hasAvailableBuilder(playerId, msg.unitIds)) return 'Select a Citizen to finish or repair this building';
        this.assignBuilders(playerId, msg.unitIds, b);
        return null;
      }

      case 'cmd_garrison': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId || !b.built) return 'Invalid garrison target';
        const maxG = BUILDINGS[b.type].maxGarrison;
        if (maxG <= 0) return 'Building cannot garrison units';
        for (const uid of msg.unitIds) {
          if (b.garrisonIds.length >= maxG) break;
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn || u.type === 'caravan' || UNITS[u.type].isFlying) continue;
          const bc = buildingCenter(b);
          if (dist(u.x, u.y, bc.x, bc.y) <= b.size + 3.5) {
            u.garrisonedIn = b.id;
            u.state = 'idle';
            u.path = undefined;
            b.garrisonIds.push(u.id);
          }
        }
        return null;
      }

      case 'cmd_ungarrison': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId) return 'Invalid building';
        const bc = buildingCenter(b);
        let i = 0;
        for (const uid of b.garrisonIds) {
          const u = this.units.get(uid);
          if (!u) continue;
          u.garrisonedIn = undefined;
          const angle = (i++ / Math.max(1, b.garrisonIds.length)) * Math.PI * 2;
          u.x = clamp(bc.x + Math.cos(angle) * (b.size * 0.75 + 0.6), 0.5, MAP_WIDTH - 0.5);
          u.y = clamp(bc.y + Math.sin(angle) * (b.size * 0.75 + 0.6), 0.5, MAP_HEIGHT - 0.5);
        }
        b.garrisonIds = [];
        return null;
      }

      case 'cmd_embark': {
        const ship = this.units.get(msg.shipId);
        if (!ship || ship.ownerId !== playerId || ship.type !== 'transport_ship') return 'Invalid Transport Ship';
        const maxP = UNITS.transport_ship.maxPassengers ?? 6;
        if (!ship.passengerIds) ship.passengerIds = [];
        for (const uid of msg.unitIds) {
          if (ship.passengerIds.length >= maxP) break;
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn || u.type === 'caravan') continue;
          const uDef = UNITS[u.type];
          if (uDef.isFlying || uDef.isNaval) continue;
          if (dist(u.x, u.y, ship.x, ship.y) <= 3.8) {
            u.garrisonedIn = ship.id;
            u.state = 'idle';
            u.path = undefined;
            ship.passengerIds.push(u.id);
          }
        }
        return null;
      }

      case 'cmd_disembark': {
        const ship = this.units.get(msg.shipId);
        if (!ship || ship.ownerId !== playerId || ship.type !== 'transport_ship') return 'Invalid Transport Ship';
        if (!ship.passengerIds || ship.passengerIds.length === 0) return null;
        const land = this.findNearestLandTile(ship.x, ship.y, 4);
        if (!land) return 'Move closer to shore to disembark';
        let i = 0;
        for (const uid of ship.passengerIds) {
          const u = this.units.get(uid);
          if (!u) continue;
          u.garrisonedIn = undefined;
          const jitterAngle = (i++ / Math.max(1, ship.passengerIds.length)) * Math.PI * 2;
          u.x = clamp(land.x + Math.cos(jitterAngle) * 0.28, 0.5, MAP_WIDTH - 0.5);
          u.y = clamp(land.y + Math.sin(jitterAngle) * 0.28, 0.5, MAP_HEIGHT - 0.5);
        }
        ship.passengerIds = [];
        return null;
      }

      case 'cmd_train': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId || !b.built) return 'Building not ready';
        const bDef = BUILDINGS[b.type];
        if (!bDef.trains.includes(msg.unitType)) return 'Cannot train that unit here';
        const uDef = UNITS[msg.unitType];
        if (!this.isDevFast(player) && player.age < uDef.minAge) return `Requires ${AGES[uDef.minAge].name} Age`;
        if (b.queue.length >= 6) return 'Queue full';

        if (msg.unitType === 'caravan') {
          this.recomputeDerivedStats();
          const queuedCaravans = this.countQueuedUnits(playerId, 'caravan');
          if (player.caravanCount + queuedCaravans >= player.caravanCap) {
            return `Caravan cap reached (${player.caravanCap}). Research Commerce!`;
          }
          const cost = getCaravanCost(player.caravansBuilt + queuedCaravans);
          if (!this.spend(player, cost)) return 'Insufficient resources for Caravan';
          const trainTime = this.isDevFast(player) ? 1.5 : uDef.trainTime / (this.pacingMult * this.getTrainSpeedMult(player));
          b.queue.push({ id: this.genId('q'), kind: 'unit', targetId: 'caravan', progress: 0, duration: trainTime });
          return null;
        }

        if (msg.unitType === 'scholar') {
          if (b.scholarsAssigned + b.queue.length >= MAX_SCHOLARS_PER_UNIVERSITY) {
            return `Max ${MAX_SCHOLARS_PER_UNIVERSITY} Scholars per University`;
          }
        }

        this.recomputeDerivedStats();
        const queuedPop = this.getQueuedPop(playerId);
        if (player.pop + queuedPop + uDef.popCost > player.popCap) {
          return `Population cap reached (${player.pop}/${player.popCap}, +${queuedPop} queued). Research Military!`;
        }
        if (!this.spend(player, uDef.cost)) return 'Insufficient resources';
        const trainTime = this.isDevFast(player) ? 1.5 : uDef.trainTime / (this.pacingMult * this.getTrainSpeedMult(player));
        b.queue.push({ id: this.genId('q'), kind: 'unit', targetId: msg.unitType, progress: 0, duration: trainTime });
        return null;
      }

      case 'cmd_research_library': {
        const lib = Array.from(this.buildings.values()).find((b) => b.ownerId === playerId && b.type === 'library' && b.built);
        if (!lib) return 'Build a Library first';
        const trackDef = LIBRARY_TRACKS[msg.track];
        const currentLvl = player.techs[msg.track];
        if (currentLvl >= trackDef.levels.length) return 'Track maxed';
        if (lib.queue.some((q) => q.kind === 'tech' && q.targetId.startsWith(msg.track + ':'))) {
          return 'Already researching this track';
        }
        const nextDef = trackDef.levels[currentLvl];
        if (!this.spend(player, nextDef.cost)) return 'Insufficient resources';
        const speedMult = NATIONS[player.nation].librarySpeedMult * this.getScienceResearchMult(player) * this.pacingMult;
        lib.queue.push({
          id: this.genId('q'),
          kind: 'tech',
          targetId: `${msg.track}:${currentLvl + 1}`,
          progress: 0,
          duration: this.isDevFast(player) ? 1.5 : nextDef.duration / speedMult,
        });
        return null;
      }

      case 'cmd_research_special': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId || !b.built) return 'Building not ready';
        if (msg.techId === 'future_tech') {
          if (!this.isDevFast(player) && player.age < 7) return 'Requires Information Age';
          if (b.queue.some((q) => q.targetId === 'future_tech')) return 'Already researching';
          if (!this.spend(player, FUTURE_TECH_COST)) return 'Insufficient resources';
          const speedMult = NATIONS[player.nation].librarySpeedMult * this.getScienceResearchMult(player) * this.pacingMult;
          b.queue.push({ id: this.genId('q'), kind: 'tech', targetId: 'future_tech', progress: 0, duration: this.isDevFast(player) ? 1.5 : 25 / speedMult });
          return null;
        }
        const tech = SPECIAL_TECHS[msg.techId];
        if (!tech) return 'Unknown tech';
        if (tech.building !== b.type) return 'Wrong building for tech';
        if (!this.isDevFast(player) && player.age < tech.minAge) return `Requires ${AGES[tech.minAge].name} Age`;
        if (player.techs.special[tech.id]) return 'Already researched';
        if (!this.isDevFast(player) && tech.requires && !player.techs.special[tech.requires]) return 'Requires prerequisite tech';
        if (b.queue.some((q) => q.targetId === tech.id)) return 'Already queued';
        if (!this.spend(player, tech.cost)) return 'Insufficient resources';
        const speedMult = this.getScienceResearchMult(player) * this.pacingMult;
        b.queue.push({ id: this.genId('q'), kind: 'tech', targetId: `special:${tech.id}`, progress: 0, duration: this.isDevFast(player) ? 1.5 : tech.duration / speedMult });
        return null;
      }

      case 'cmd_advance_age': {
        const lib = Array.from(this.buildings.values()).find((b) => b.ownerId === playerId && b.type === 'library' && b.built);
        if (!lib) return 'Build a Library first';
        if (player.advancingAge) return 'Already advancing Age';
        if (player.age >= 7) return 'Already at maximum Age';
        const nextAge = (player.age + 1) as AgeIndex;
        const ageDef = AGES[nextAge];
        if (!this.isDevFast(player) && player.totalTechsCount < ageDef.techReq) {
          return `Need ${ageDef.techReq} Library techs (have ${player.totalTechsCount})`;
        }
        const maxRivalAge = this.getMaxRivalAge(playerId);
        const cost = getScaledAgeCost(nextAge, maxRivalAge);
        if (!this.spend(player, cost)) return 'Insufficient resources for Age-Up';
        const speedMult = NATIONS[player.nation].librarySpeedMult * this.getScienceResearchMult(player) * this.pacingMult;
        player.advancingAge = true;
        player.ageProgress = 0;
        player.ageResearchDuration = this.isDevFast(player) ? 1.5 : ageDef.researchTime / speedMult;
        return null;
      }

      case 'cmd_market': {
        const hasMarket = Array.from(this.buildings.values()).some((b) => b.ownerId === playerId && b.type === 'market' && b.built);
        if (!hasMarket) return 'Build a Market first';
        if (!TRADE_RESOURCES.includes(msg.resource)) return 'Cannot trade Knowledge';
        const amount = clamp(Math.round(msg.amount), 25, 500);
        const factor = amount / 100;
        const r = msg.resource as TradeResourceId;
        if (msg.action === 'buy') {
          const costW = Math.round(this.market.buyPrice[r] * factor);
          if (player.resources.wealth < costW) return 'Not enough Wealth';
          player.resources.wealth -= costW;
          player.resources[r] += amount;
          // Push market prices up
          this.market.buyPrice[r] = Math.min(340, Math.round(this.market.buyPrice[r] + 8 * factor));
          this.market.sellPrice[r] = Math.min(Math.round(this.market.buyPrice[r] * 0.72), Math.round(this.market.sellPrice[r] + 5 * factor));
        } else {
          if (player.resources[r] < amount) return `Not enough ${r}`;
          const gainW = Math.round(this.market.sellPrice[r] * factor);
          player.resources[r] -= amount;
          player.resources.wealth += gainW;
          // Push market prices down
          this.market.sellPrice[r] = Math.max(25, Math.round(this.market.sellPrice[r] - 7 * factor));
          this.market.buyPrice[r] = Math.max(Math.round(this.market.sellPrice[r] * 1.25), Math.round(this.market.buyPrice[r] - 6 * factor));
        }
        return null;
      }

      case 'cmd_launch_missile': {
        const silo = this.buildings.get(msg.siloId);
        if (!silo || silo.ownerId !== playerId || silo.type !== 'missile_silo' || !silo.built) {
          return 'Invalid Missile Silo';
        }
        const cost = msg.kind === 'nuke' ? NUKE_MISSILE_COST : CRUISE_MISSILE_COST;
        if (!this.spend(player, cost)) return 'Insufficient resources for missile';
        const sc = buildingCenter(silo);
        const tx = clamp(msg.x, 0.5, MAP_WIDTH - 0.5);
        const ty = clamp(msg.y, 0.5, MAP_HEIGHT - 0.5);
        const id = this.genId('m');
        this.missiles.set(id, {
          id,
          ownerId: playerId,
          kind: msg.kind,
          x: sc.x,
          y: sc.y,
          startX: sc.x,
          startY: sc.y,
          targetX: tx,
          targetY: ty,
          progress: 0,
          duration: msg.kind === 'nuke' ? 3.5 : 2.2,
        });
        this.pushEvent({ kind: 'missile_launch', x: sc.x, y: sc.y, tx, ty, ownerId: playerId, text: msg.kind.toUpperCase() });
        return null;
      }

      case 'cmd_air_strike': {
        const tx = clamp(msg.x, 0.5, MAP_WIDTH - 0.5);
        const ty = clamp(msg.y, 0.5, MAP_HEIGHT - 0.5);
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || !UNITS[u.type].isFlying) continue;
          const airbase = Array.from(this.buildings.values()).find((b) => b.ownerId === playerId && b.type === 'airbase' && b.built);
          const originId = airbase?.id ?? '';
          u.state = 'strike';
          u.airStrike = {
            targetX: tx,
            targetY: ty,
            originBuildingId: originId,
            returning: false,
            hasDropped: false,
            passesLeft: u.type === 'bomber' ? 3 : 1,
            orbitAngle: 0,
            dropCooldown: 0,
          };
          u.targetPos = { x: tx, y: ty };
          u.path = [{ x: tx, y: ty }];
        }
        return null;
      }

      case 'cmd_set_caravan_route': {
        const u = this.units.get(msg.unitId);
        if (!u || u.ownerId !== playerId || u.type !== 'caravan') return 'Invalid Caravan';
        const c1 = this.buildings.get(msg.fromCityId);
        const c2 = this.buildings.get(msg.toCityId);
        if (!c1 || !c2 || c1.id === c2.id || c1.type !== 'city' || c2.type !== 'city') return 'Invalid city pair';
        const allowAllied = player.techs.commerce >= 3;
        const ok1 = c1.ownerId === playerId || (allowAllied && player.allies.includes(c1.ownerId));
        const ok2 = c2.ownerId === playerId || (allowAllied && player.allies.includes(c2.ownerId));
        if (!ok1 || !ok2) return 'Cities must be owned (or allied at Commerce 3)';
        this.assignCaravanRoute(u, c1, c2);
        return null;
      }

      case 'cmd_diplomacy': {
        const other = this.players.get(msg.targetPlayerId);
        if (!other || other.id === playerId || other.eliminated) return null;
        if (msg.action === 'war') {
          this.setWar(playerId, other.id);
        } else if (msg.action === 'peace') {
          player.atWarWith = player.atWarWith.filter((id) => id !== other.id);
          other.atWarWith = other.atWarWith.filter((id) => id !== playerId);
        } else if (msg.action === 'ally') {
          player.atWarWith = player.atWarWith.filter((id) => id !== other.id);
          other.atWarWith = other.atWarWith.filter((id) => id !== playerId);
          if (!player.allies.includes(other.id)) player.allies.push(other.id);
          if (!other.allies.includes(playerId)) other.allies.push(playerId);
        }
        return null;
      }

      case 'cmd_delete': {
        for (const eid of msg.entityIds) {
          const u = this.units.get(eid);
          if (u && u.ownerId === playerId) {
            this.removeUnit(u);
            continue;
          }
          const b = this.buildings.get(eid);
          if (b && b.ownerId === playerId && !b.isCapital) {
            this.releaseBuilders(b.id);
            this.buildings.delete(eid);
            this.territoryDirty = true;
          }
        }
        return null;
      }

      case 'cmd_surrender': {
        this.eliminatePlayer(playerId);
        this.checkVictory();
        return null;
      }

      default:
        return null;
    }
  }

  private setWar(aId: string, bId: string) {
    const a = this.players.get(aId);
    const b = this.players.get(bId);
    if (!a || !b) return;
    a.allies = a.allies.filter((id) => id !== bId);
    b.allies = b.allies.filter((id) => id !== aId);
    if (!a.atWarWith.includes(bId)) a.atWarWith.push(bId);
    if (!b.atWarWith.includes(aId)) b.atWarWith.push(aId);
  }

  private getMaxRivalAge(playerId: string): AgeIndex {
    let maxA: AgeIndex = 0;
    for (const p of this.players.values()) {
      if (p.id !== playerId && !p.eliminated && p.age > maxA) maxA = p.age;
    }
    return maxA;
  }

  private getScienceResearchMult(p: PlayerState): number {
    let m = 1.0;
    if (p.techs.science >= 1) m += 0.1;
    if (p.techs.science >= 3) m += 0.1;
    if (p.techs.science >= 5) m += 0.15;
    if (p.techs.science >= 6) m += 0.15;
    if (p.techs.science >= 7) m += 0.2;
    return m;
  }

  private getTrainSpeedMult(p: PlayerState): number {
    let m = 1.0;
    if (p.techs.special['healthcare_1']) m += 0.15;
    if (p.techs.special['healthcare_2']) m += 0.2;
    if (p.techs.special['healthcare_3']) m += 0.25;
    return m;
  }

  private getGatherMult(p: PlayerState, res: ResourceId): number {
    let m = NATIONS[p.nation].gatherSpeedMult;
    if (p.techs.commerce >= 1) m += 0.1;
    if (p.techs.commerce >= 4) m += 0.15;
    if (p.techs.commerce >= 6) m += 0.2;
    m += p.techs.futureTech * 0.1;
    if (res === 'food') {
      const hasGranary = Array.from(this.buildings.values()).some((b) => b.ownerId === p.id && b.type === 'granary' && b.built);
      if (hasGranary || NATIONS[p.nation].granaryStartsUnlocked) m *= 1.2;
      if (p.techs.special['agronomics_1']) m *= 1.25;
      if (p.techs.special['agronomics_2']) m *= 1.35;
      if (p.techs.special['agronomics_3']) m *= 1.5;
    } else if (res === 'timber') {
      const hasMill = Array.from(this.buildings.values()).some((b) => b.ownerId === p.id && b.type === 'lumber_mill' && b.built);
      if (hasMill) m *= 1.25;
      if (p.techs.special['sawmill_1']) m *= 1.25;
      if (p.techs.special['sawmill_2']) m *= 1.35;
      if (p.techs.special['sawmill_3']) m *= 1.5;
    } else if (res === 'metal') {
      const hasSmelter = Array.from(this.buildings.values()).some((b) => b.ownerId === p.id && b.type === 'smelter' && b.built);
      if (hasSmelter) m *= 1.25;
      if (p.techs.special['forging_1']) m *= 1.25;
      if (p.techs.special['forging_2']) m *= 1.35;
      if (p.techs.special['forging_3']) m *= 1.5;
    } else if (res === 'oil') {
      let refineries = 0;
      for (const b of this.buildings.values()) {
        if (b.ownerId === p.id && b.type === 'refinery' && b.built) refineries++;
      }
      if (refineries > 0) m *= 1 + 0.33 * refineries;
      if (p.techs.special['cracking_1']) m *= 1.3;
      if (p.techs.special['cracking_2']) m *= 1.4;
    }
    return m;
  }

  private getKnowledgeMult(p: PlayerState): number {
    let m = 1.0;
    if (p.techs.science >= 1) m += 0.15;
    if (p.techs.science >= 2) m += 0.15;
    if (p.techs.science >= 3) m += 0.2;
    if (p.techs.science >= 4) m += 0.2;
    if (p.techs.science >= 5) m += 0.25;
    if (p.techs.science >= 6) m += 0.25;
    if (p.techs.science >= 7) m += 0.35;
    if (p.techs.special['literacy_1']) m *= 1.25;
    if (p.techs.special['printing_press_2']) m *= 1.3;
    if (p.techs.special['scientific_method_3']) m *= 1.35;
    if (p.techs.special['institutional_4']) m *= 1.45;
    if (p.techs.special['supercomputers_5']) m *= 1.6;
    m += p.techs.futureTech * 0.12;
    return m;
  }

  private countQueuedUnits(playerId: string, unitType: UnitType): number {
    let c = 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      for (const q of b.queue) {
        if (q.kind === 'unit' && q.targetId === unitType) c++;
      }
    }
    return c;
  }

  private getQueuedPop(playerId: string): number {
    let total = 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      for (const q of b.queue) {
        if (q.kind === 'unit') {
          total += UNITS[q.targetId as UnitType]?.popCost ?? 0;
        }
      }
    }
    return total;
  }

  // ===== Caravan Assignment & Wealth Math =====
  assignBestCaravanRoute(u: UnitState): boolean {
    const p = this.players.get(u.ownerId);
    if (!p) return false;
    const allowAllied = p.techs.commerce >= 3;
    const candidateCities = Array.from(this.buildings.values()).filter(
      (b) => b.type === 'city' && b.built && (b.ownerId === p.id || (allowAllied && p.allies.includes(b.ownerId))),
    );
    if (candidateCities.length < 2) return false;

    // Collect already used pairs
    const usedPairs = new Set<string>();
    for (const other of this.units.values()) {
      if (other.id !== u.id && other.ownerId === p.id && other.caravan) {
        const a = other.caravan.fromCityId;
        const b = other.caravan.toCityId;
        usedPairs.add(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    }

    let bestA: BuildingState | undefined;
    let bestB: BuildingState | undefined;
    let bestScore = -1;

    for (let i = 0; i < candidateCities.length; i++) {
      for (let j = i + 1; j < candidateCities.length; j++) {
        const c1 = candidateCities[i];
        const c2 = candidateCities[j];
        if (c1.ownerId !== p.id && c2.ownerId !== p.id) continue;
        const pk = c1.id < c2.id ? `${c1.id}|${c2.id}` : `${c2.id}|${c1.id}`;
        if (usedPairs.has(pk)) continue;
        const score = this.computeCaravanWealth(p, c1, c2).wealthPerTick;
        if (score > bestScore) {
          bestScore = score;
          bestA = c1;
          bestB = c2;
        }
      }
    }

    if (bestA && bestB) {
      this.assignCaravanRoute(u, bestA, bestB);
      return true;
    }
    return false;
  }

  computeCaravanWealth(p: PlayerState, c1: BuildingState, c2: BuildingState): { wealthPerTick: number; distanceMult: number } {
    const p1 = buildingCenter(c1);
    const p2 = buildingCenter(c2);
    const d = dist(p1.x, p1.y, p2.x, p2.y);
    const distanceMult = getDistanceMultiplier(d);

    let econCount = 0;
    for (const b of this.buildings.values()) {
      if (!b.built || !BUILDINGS[b.type].economic) continue;
      const bc = buildingCenter(b);
      if (dist(bc.x, bc.y, p1.x, p1.y) <= 4.8 || dist(bc.x, bc.y, p2.x, p2.y) <= 4.8) {
        econCount++;
      }
    }

    const base = 2 + citySizeBonus(c1.citySize) + citySizeBonus(c2.citySize) + econCount;
    let mult = distanceMult * NATIONS[p.nation].caravanWealthMult;
    if (p.techs.commerce >= 2) mult *= 1.15;
    if (p.techs.commerce >= 5) mult *= 1.2;
    if (p.techs.commerce >= 7) mult *= 1.25;
    const wealthPerTick = Math.max(2, Math.round(base * mult));
    return { wealthPerTick, distanceMult };
  }

  private buildVariedCaravanPath(c1: Vec2, c2: Vec2): Vec2[] {
    const dx = c2.x - c1.x;
    const dy = c2.y - c1.y;
    const d = Math.hypot(dx, dy);
    if (d >= 6) {
      const px = -dy / d;
      const py = dx / d;
      const side = Math.random() < 0.5 ? -1 : 1;
      const offset = (3 + Math.random() * 5.5) * side;
      const t = 0.32 + Math.random() * 0.36;
      const mx = clamp(c1.x + dx * t + px * offset, 1.5, MAP_WIDTH - 1.5);
      const my = clamp(c1.y + dy * t + py * offset, 1.5, MAP_HEIGHT - 1.5);
      if (this.isWalkable(Math.floor(mx), Math.floor(my), false)) {
        const leg1 = this.findPath(c1.x, c1.y, mx, my, false);
        const leg2 = this.findPath(mx, my, c2.x, c2.y, false);
        if (leg1.length > 0 && leg2.length > 0) {
          return [...leg1, ...leg2];
        }
      }
    }
    return this.findPath(c1.x, c1.y, c2.x, c2.y, false);
  }

  private assignCaravanRoute(u: UnitState, fromCity: BuildingState, toCity: BuildingState) {
    const p = this.players.get(u.ownerId)!;
    const c1 = buildingCenter(fromCity);
    const c2 = buildingCenter(toCity);
    const path = this.buildVariedCaravanPath(c1, c2);
    const { wealthPerTick, distanceMult } = this.computeCaravanWealth(p, fromCity, toCity);
    u.caravan = {
      fromCityId: fromCity.id,
      toCityId: toCity.id,
      goingToTarget: true,
      wealthPerTick,
      distanceMult,
      path,
      pathIndex: 0,
    };
    u.state = 'trade';
  }

  private removeUnit(u: UnitState) {
    if (u.garrisonedIn) {
      const b = this.buildings.get(u.garrisonedIn);
      if (b) b.garrisonIds = b.garrisonIds.filter((id) => id !== u.id);
      const s = this.units.get(u.garrisonedIn);
      if (s?.passengerIds) s.passengerIds = s.passengerIds.filter((id) => id !== u.id);
    }
    if (u.passengerIds && u.passengerIds.length > 0) {
      for (const pid of u.passengerIds) {
        this.units.delete(pid);
      }
      u.passengerIds = [];
    }
    this.units.delete(u.id);
  }

  // ===== Main 10 Hz Fixed Step =====
  step(dt = TICK_DT) {
    if (this.phase !== 'playing') return;
    this.tick++;
    this.elapsedSec += dt;

    // 1. Decay market prices gently toward baseline
    this.marketDecayTimer += dt;
    if (this.marketDecayTimer >= 10) {
      this.marketDecayTimer = 0;
      for (const r of TRADE_RESOURCES) {
        const bp = BASE_MARKET_PRICES[r].buy;
        const sp = BASE_MARKET_PRICES[r].sell;
        this.market.buyPrice[r] = Math.round(this.market.buyPrice[r] + (bp - this.market.buyPrice[r]) * 0.12);
        this.market.sellPrice[r] = Math.round(this.market.sellPrice[r] + (sp - this.market.sellPrice[r]) * 0.12);
      }
    }

    // 2. Recompute territory if dirty
    if (this.territoryDirty) {
      this.recomputeTerritory();
    }

    // 3. Derived stats + economy passive income
    this.recomputeDerivedStats();
    for (const p of this.players.values()) {
      if (p.eliminated) continue;
      for (const r of RESOURCE_IDS) {
        p.resources[r] += (p.ratesPer30s[r] / 30) * dt;
      }
    }

    // 4. Advance Age research
    for (const p of this.players.values()) {
      if (p.eliminated || !p.advancingAge) continue;
      p.ageProgress += dt / Math.max(1, p.ageResearchDuration);
      if (p.ageProgress >= 1) {
        p.advancingAge = false;
        p.ageProgress = 0;
        p.age = Math.min(7, p.age + 1) as AgeIndex;
        this.territoryDirty = true;
        // Existing units receive their new age-scaled hit points too.
        this.refreshCombatUnitStats(p);
        const cap = Array.from(this.buildings.values()).find((b) => b.ownerId === p.id && b.type === 'city');
        const c = cap ? buildingCenter(cap) : { x: 18, y: 12 };
        this.pushEvent({
          kind: 'age_up',
          x: c.x,
          y: c.y,
          ownerId: p.id,
          text: `${AGES[p.age].name} Age!`,
          color: AGES[p.age].accentColor,
        });
      }
    }

    // 5. Buildings: production queues, attacks, garrison heal, wonder timer
    for (const b of Array.from(this.buildings.values())) {
      const owner = this.players.get(b.ownerId);
      if (!owner || owner.eliminated) continue;
      if (b.damageFlash && b.damageFlash > 0) b.damageFlash = Math.max(0, b.damageFlash - dt * 4);
      if (!b.built) continue;

      // Wonder countdown
      if (b.type === 'wonder' && this.wonderVictory) {
        b.wonderTimer = (b.wonderTimer ?? 0) + dt;
        if (b.wonderTimer >= WONDER_HOLD_SECONDS) {
          this.phase = 'ended';
          this.winner = { playerId: owner.id, playerName: owner.name, nation: owner.nation, reason: 'wonder' };
          return;
        }
      }

      // Garrison heal
      if (b.garrisonIds.length > 0) {
        const healPerSec = owner.techs.special['healthcare_3'] ? 14 : owner.techs.special['healthcare_2'] ? 9 : owner.techs.special['healthcare_1'] ? 6 : 3.5;
        for (const uid of b.garrisonIds) {
          const gu = this.units.get(uid);
          if (gu && gu.hp < gu.maxHp) {
            gu.hp = Math.min(gu.maxHp, gu.hp + healPerSec * dt);
          }
        }
      }

      // Production queue
      if (b.queue.length > 0) {
        const item = b.queue[0];
        item.progress += dt;
        if (item.progress >= item.duration) {
          b.queue.shift();
          this.completeProductionItem(b, owner, item.kind, item.targetId);
        }
      }

      // Building defensive attack (City, Tower, Fort)
      const bDef = BUILDINGS[b.type];
      if (bDef.attack > 0) {
        b.attackCooldown = Math.max(0, b.attackCooldown - dt);
        if (b.attackCooldown <= 0) {
          let extraRange = 0;
          if (b.type === 'city') {
            const hasTemple = Array.from(this.buildings.values()).some((o) => o.ownerId === owner.id && o.type === 'temple' && o.built);
            if (hasTemple) extraRange += 1;
            if (owner.techs.special['religion_1']) extraRange += 1;
            if (owner.techs.special['religion_2']) extraRange += 1;
            if (owner.techs.special['religion_3']) extraRange += 2;
          } else if (b.type === 'fort' || b.type === 'tower') {
            if (owner.techs.special['strategy_1']) extraRange += 1;
            if (owner.techs.special['strategy_2']) extraRange += 1;
          }
          const range = bDef.range + extraRange;
          const bc = buildingCenter(b);
          const target = this.findNearestEnemyUnit(owner, bc.x, bc.y, range, true);
          if (target) {
            let dmg = bDef.attack * (1 + owner.age * 0.22) + b.garrisonIds.length * 4;
            if (b.type === 'fort' && owner.techs.special['bombardment_2']) dmg *= 1.3;
            this.damageUnit(target, dmg, owner.id, 'building');
            b.attackCooldown = bDef.attackRate;
            this.pushEvent({
              kind: owner.age >= 3 ? 'musket_shot' : 'arrow_shot',
              x: bc.x,
              y: bc.y,
              tx: target.x,
              ty: target.y,
              ownerId: owner.id,
            });
          }
        }
      }
    }

    // 6. Units update
    for (const u of Array.from(this.units.values())) {
      if (u.garrisonedIn) continue;
      const owner = this.players.get(u.ownerId);
      if (!owner || owner.eliminated) continue;
      u.vx = 0;
      u.vy = 0;
      u.attackCooldown = Math.max(0, u.attackCooldown - dt);
      if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dt * 5);

      this.updateUnitAttrition(u, owner, dt);
      if (!this.units.has(u.id)) continue; // died to attrition

      if (u.type === 'caravan') {
        this.updateCaravan(u, owner, dt);
      } else if (u.type === 'citizen') {
        this.updateCitizen(u, owner, dt);
      } else if (UNITS[u.type].isFlying) {
        this.updateAircraft(u, owner, dt);
      } else {
        this.updateCombatOrMoveUnit(u, owner, dt);
      }
    }

    // 7. Missiles
    for (const m of Array.from(this.missiles.values())) {
      m.progress += dt / m.duration;
      m.x = m.startX + (m.targetX - m.startX) * Math.min(1, m.progress);
      m.y = m.startY + (m.targetY - m.startY) * Math.min(1, m.progress);
      if (m.progress >= 1) {
        this.missiles.delete(m.id);
        this.detonateMissile(m);
      }
    }

    // 8. Check victory every 5 ticks
    if (this.tick % 5 === 0) {
      this.checkVictory();
    }
  }

  private completeProductionItem(b: BuildingState, owner: PlayerState, kind: 'unit' | 'tech' | 'age', targetId: string) {
    const bc = buildingCenter(b);
    if (kind === 'unit') {
      const uType = targetId as UnitType;
      if (uType === 'scholar') {
        b.scholarsAssigned = Math.min(MAX_SCHOLARS_PER_UNIVERSITY, b.scholarsAssigned + 1);
        this.pushEvent({ kind: 'floating_text', x: bc.x, y: bc.y - 0.5, text: '+Scholar', color: '#38bdf8', ownerId: owner.id });
        return;
      }
      let sx: number;
      let sy: number;
      if (UNITS[uType].isNaval) {
        const wt = this.findNearestWaterTile(bc.x, bc.y, 4);
        if (!wt) return;
        sx = wt.x;
        sy = wt.y;
      } else {
        const spawnAngle = Math.random() * Math.PI * 2;
        sx = clamp(bc.x + Math.cos(spawnAngle) * (b.size * 0.65 + 0.5), 0.5, MAP_WIDTH - 0.5);
        sy = clamp(bc.y + Math.sin(spawnAngle) * (b.size * 0.65 + 0.5), 0.5, MAP_HEIGHT - 0.5);
      }
      const u = this.spawnUnit(owner.id, uType, sx, sy);
      if (uType === 'caravan') {
        owner.caravansBuilt++;
        this.assignBestCaravanRoute(u);
      }
      return;
    }

    if (kind === 'tech') {
      if (targetId === 'future_tech') {
        owner.techs.futureTech++;
        this.refreshCombatUnitStats(owner);
        this.pushEvent({ kind: 'tech_complete', x: bc.x, y: bc.y, ownerId: owner.id, text: `Future Tech ${owner.techs.futureTech}` });
        return;
      }
      if (targetId.startsWith('special:')) {
        const sid = targetId.slice(8);
        owner.techs.special[sid] = 1;
        this.territoryDirty = true;
        const name = SPECIAL_TECHS[sid]?.name ?? sid;
        this.pushEvent({ kind: 'tech_complete', x: bc.x, y: bc.y, ownerId: owner.id, text: name });
        return;
      }
      const [track] = targetId.split(':') as [Exclude<LibraryTrack, 'age'>, string];
      owner.techs[track] = Math.min(7, owner.techs[track] + 1);
      if (track === 'military') this.refreshCombatUnitStats(owner);
      this.territoryDirty = true;
      const lvlName = LIBRARY_TRACKS[track].levels[owner.techs[track] - 1]?.name ?? track;
      this.pushEvent({ kind: 'tech_complete', x: bc.x, y: bc.y, ownerId: owner.id, text: lvlName });
    }
  }

  private updateUnitAttrition(u: UnitState, owner: PlayerState, dt: number) {
    const def = UNITS[u.type];
    if (!def.isCombat || def.isFlying || def.isNaval) {
      u.attritionActive = false;
      u.supplied = true;
      return;
    }
    const tx = clamp(Math.floor(u.x), 0, MAP_WIDTH - 1);
    const ty = clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1);
    const tileOwner = this.territory[ty * MAP_WIDTH + tx];
    if (!tileOwner || tileOwner === owner.id || owner.allies.includes(tileOwner)) {
      u.attritionActive = false;
      u.supplied = true;
      return;
    }
    const enemy = this.players.get(tileOwner);
    if (!enemy || !owner.atWarWith.includes(tileOwner)) {
      u.attritionActive = false;
      u.supplied = true;
      return;
    }

    // Check Supply Wagon radius
    const supplyRadius = owner.techs.special['supply_1'] ? 6.1 : 4.5;
    let supplied = false;
    for (const o of this.units.values()) {
      if (o.type === 'supply_wagon' && !o.garrisonedIn && (o.ownerId === owner.id || owner.allies.includes(o.ownerId))) {
        if (dist(u.x, u.y, o.x, o.y) <= supplyRadius) {
          supplied = true;
          break;
        }
      }
    }
    u.supplied = supplied;
    u.attritionActive = !supplied;
    if (!supplied) {
      let dps = 2.5 + enemy.age * 0.6;
      if (enemy.techs.special['attrition_1']) dps *= 1.5;
      if (enemy.techs.special['attrition_2']) dps *= 2.0;
      if (enemy.techs.special['attrition_3']) dps *= 1.25;
      if (enemy.techs.special['attrition_4']) dps *= 1.3;
      if (owner.techs.special['supply_3']) dps *= 0.25;
      else if (owner.techs.special['supply_2']) dps *= 0.5;
      u.hp -= dps * dt;
      if (u.hp <= 0) {
        this.pushEvent({ kind: 'unit_death', x: u.x, y: u.y, ownerId: u.ownerId });
        this.removeUnit(u);
      }
    }
  }

  private updateCaravan(u: UnitState, owner: PlayerState, dt: number) {
    if (!u.caravan) {
      if (this.assignBestCaravanRoute(u)) return;
      // Wander locally between owned economic buildings if fewer than 2 cities exist
      if (u.state === 'idle' || !u.path || u.path.length === 0) {
        const econBldgs = Array.from(this.buildings.values()).filter(
          (b) => b.ownerId === owner.id && b.built && (b.type === 'city' || BUILDINGS[b.type].economic),
        );
        if (econBldgs.length > 0) {
          const targetB = econBldgs[Math.floor(Math.random() * econBldgs.length)];
          const dest = buildingCenter(targetB);
          u.path = this.buildVariedCaravanPath({ x: u.x, y: u.y }, dest);
          u.targetPos = dest;
          u.state = 'trade';
        }
      } else if (u.targetPos) {
        this.moveAlongPath(u, u.targetPos, UNITS.caravan.speed * 0.85, dt);
      }
      return;
    }
    const c1 = this.buildings.get(u.caravan.fromCityId);
    const c2 = this.buildings.get(u.caravan.toCityId);
    if (!c1 || !c2) {
      u.caravan = undefined;
      this.assignBestCaravanRoute(u);
      return;
    }
    // Recompute wealth periodically
    if (this.tick % 30 === 0) {
      const comp = this.computeCaravanWealth(owner, c1, c2);
      u.caravan.wealthPerTick = comp.wealthPerTick;
      u.caravan.distanceMult = comp.distanceMult;
    }

    const path = u.caravan.path;
    if (!path || path.length === 0) return;

    const targetIdx = u.caravan.goingToTarget ? u.caravan.pathIndex : u.caravan.pathIndex;
    const wp = path[clamp(targetIdx, 0, path.length - 1)];
    const d = dist(u.x, u.y, wp.x, wp.y);
    const speed = UNITS.caravan.speed;

    if (d <= speed * dt + 0.12) {
      // Paint road tile under caravan!
      const rx = clamp(Math.floor(u.x), 0, MAP_WIDTH - 1);
      const ry = clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1);
      const rKey = `${rx},${ry}`;
      if (!this.roads.has(rKey)) {
        this.roads.add(rKey);
        this.pendingRoadUpdates.push({ x: rx, y: ry });
      }

      if (u.caravan.goingToTarget) {
        u.caravan.pathIndex++;
        if (u.caravan.pathIndex >= path.length) {
          this.grantCaravanIncome(u, owner, c2);
          // Re-roll a fresh curved return path instead of repeating the exact same line
          const returnPath = this.buildVariedCaravanPath(buildingCenter(c2), buildingCenter(c1));
          u.caravan.path = returnPath;
          u.caravan.pathIndex = 0;
          u.caravan.goingToTarget = false;
        }
      } else {
        u.caravan.pathIndex++;
        if (u.caravan.pathIndex >= path.length) {
          this.grantCaravanIncome(u, owner, c1);
          // Re-roll a fresh curved outbound path
          const nextPath = this.buildVariedCaravanPath(buildingCenter(c1), buildingCenter(c2));
          u.caravan.path = nextPath;
          u.caravan.pathIndex = 0;
          u.caravan.goingToTarget = true;
        }
      }
    } else {
      const nx = (wp.x - u.x) / d;
      const ny = (wp.y - u.y) / d;
      u.vx = nx * speed;
      u.vy = ny * speed;
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      u.facing = Math.atan2(ny, nx);

      // Paint road tile while moving
      const rx = clamp(Math.floor(u.x), 0, MAP_WIDTH - 1);
      const ry = clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1);
      const rKey = `${rx},${ry}`;
      if (!this.roads.has(rKey)) {
        this.roads.add(rKey);
        this.pendingRoadUpdates.push({ x: rx, y: ry });
      }
    }
  }

  private grantCaravanIncome(u: UnitState, owner: PlayerState, city: BuildingState) {
    const amount = u.caravan?.wealthPerTick ?? 4;
    owner.resources.wealth += amount;
    const bc = buildingCenter(city);
    const lastSound = this.caravanSoundCooldown.get(owner.id) ?? -10;
    if (this.elapsedSec - lastSound > 4) {
      this.caravanSoundCooldown.set(owner.id, this.elapsedSec);
      this.pushEvent({ kind: 'caravan_income', x: bc.x, y: bc.y, ownerId: owner.id, amount });
    }
    this.pushEvent({
      kind: 'floating_text',
      x: bc.x,
      y: bc.y - 0.6,
      ownerId: owner.id,
      text: `+${amount}W`,
      color: '#fbbf24',
      amount,
    });
  }

  private updateCitizen(u: UnitState, owner: PlayerState, dt: number) {
    if (u.state === 'build' && u.targetId) {
      const b = this.buildings.get(u.targetId);
      if (!b || b.ownerId !== owner.id || (b.built && b.hp >= b.maxHp)) {
        u.state = 'idle';
        u.targetId = undefined;
        u.targetPos = undefined;
        u.path = undefined;
        return;
      }
      const bc = buildingCenter(b);
      if (dist(u.x, u.y, bc.x, bc.y) > b.size * 0.75 + 0.9) {
        this.moveAlongPath(u, bc, UNITS.citizen.speed, dt);
        return;
      }
      if (!b.built) {
        const bDef = BUILDINGS[b.type];
        const inc = this.isDevFast(owner) ? dt / 1.5 : (dt * this.pacingMult) / bDef.buildTime;
        b.buildProgress = Math.min(1, b.buildProgress + inc);
        b.hp = Math.min(b.maxHp, b.hp + b.maxHp * inc * 0.85);
        if (b.buildProgress >= 1) {
          b.built = true;
          b.hp = b.maxHp;
          this.territoryDirty = true;
          this.pushEvent({ kind: 'building_complete', x: bc.x, y: bc.y, ownerId: owner.id, text: bDef.name });
          if (b.type === 'temple' || b.type === 'market') {
            owner.resources.wealth += 30;
            this.pushEvent({ kind: 'floating_text', x: bc.x, y: bc.y - 0.6, ownerId: owner.id, text: '+30 Wealth', color: '#fbbf24' });
          }
          const autoRes: ResourceId | null =
            b.type === 'farm' ? 'food' :
            b.type === 'woodcutter' ? 'timber' :
            b.type === 'mine' ? 'metal' :
            b.type === 'oil_well' ? 'oil' : null;
          if (autoRes) {
            u.state = 'gather';
            u.gatherResource = autoRes;
            u.targetId = undefined;
            u.targetPos = { x: bc.x, y: bc.y };
            u.gatherTimer = 0;
            u.path = undefined;
          } else {
            u.state = 'idle';
            u.targetId = undefined;
            u.targetPos = undefined;
            u.path = undefined;
          }
        }
      } else {
        b.hp = Math.min(b.maxHp, b.hp + 25 * this.pacingMult * dt);
      }
      return;
    }

    if (u.state === 'gather' && u.gatherResource && u.targetPos) {
      if (dist(u.x, u.y, u.targetPos.x, u.targetPos.y) > 1.35) {
        this.moveAlongPath(u, u.targetPos, UNITS.citizen.speed, dt);
        return;
      }
      u.gatherTimer = (u.gatherTimer ?? 0) + dt;
      if (u.gatherTimer >= 1.2) {
        u.gatherTimer = 0;
        const base = u.gatherResource === 'food' ? 4.2 : u.gatherResource === 'timber' ? 4.0 : u.gatherResource === 'metal' ? 3.5 : 3.2;
        const gain = base * this.getGatherMult(owner, u.gatherResource) * this.pacingMult;
        owner.resources[u.gatherResource] += gain;
        u.recoil = 0.8;
        if (!owner.isBot) {
          const tag = u.gatherResource === 'timber' ? 'T' : u.gatherResource === 'food' ? 'F' : u.gatherResource === 'metal' ? 'M' : 'O';
          const color = u.gatherResource === 'timber' ? '#a3e635' : u.gatherResource === 'food' ? '#4ade80' : u.gatherResource === 'metal' ? '#cbd5e1' : '#94a3b8';
          this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.35, ownerId: owner.id, text: `+${Math.round(gain)}${tag}`, color, amount: Math.round(gain) });
        }
      }
      return;
    }

    if (u.state === 'move' && u.targetPos) {
      if (this.moveAlongPath(u, u.targetPos, UNITS.citizen.speed, dt)) {
        u.state = 'idle';
        u.targetPos = undefined;
        u.path = undefined;
      }
      return;
    }

    if (u.state === 'idle') {
      this.assignIdleCitizenWork(u, owner);
    }
  }

  private assignIdleCitizenWork(u: UnitState, owner: PlayerState) {
    let bestBuild: BuildingState | undefined;
    let bestBuildD = 14;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== owner.id) continue;
      if (b.built && b.hp >= b.maxHp) continue;
      const bc = buildingCenter(b);
      const d = dist(u.x, u.y, bc.x, bc.y);
      if (d < bestBuildD) {
        bestBuildD = d;
        bestBuild = b;
      }
    }
    if (bestBuild) {
      const bc = buildingCenter(bestBuild);
      u.state = 'build';
      u.targetId = bestBuild.id;
      u.targetPos = { x: bc.x, y: bc.y };
      u.gatherResource = undefined;
      u.gatherTimer = 0;
      u.path = this.findPath(u.x, u.y, bc.x, bc.y, false);
      return;
    }

    let bestGather: { x: number; y: number; resource: ResourceId; d: number } | undefined;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== owner.id || !b.built) continue;
      const resource: ResourceId | null =
        b.type === 'farm' ? 'food' :
        b.type === 'woodcutter' ? 'timber' :
        b.type === 'mine' ? 'metal' :
        b.type === 'oil_well' ? 'oil' : null;
      if (!resource) continue;
      const bc = buildingCenter(b);
      const d = dist(u.x, u.y, bc.x, bc.y);
      if (d <= 16 && (!bestGather || d < bestGather.d)) {
        bestGather = { x: bc.x, y: bc.y, resource, d };
      }
    }
    if (!bestGather) {
      const x0 = Math.max(0, Math.floor(u.x) - 10);
      const x1 = Math.min(MAP_WIDTH - 1, Math.floor(u.x) + 10);
      const y0 = Math.max(0, Math.floor(u.y) - 10);
      const y1 = Math.min(MAP_HEIGHT - 1, Math.floor(u.y) + 10);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const tile = this.mapData.tiles[y * MAP_WIDTH + x];
          const resource: ResourceId | null =
            tile === 'forest' ? 'timber' :
            tile === 'mountain' ? 'metal' :
            tile === 'oil_patch' ? 'oil' : null;
          if (!resource) continue;
          const d = dist(u.x, u.y, x + 0.5, y + 0.5);
          if (!bestGather || d < bestGather.d) bestGather = { x: x + 0.5, y: y + 0.5, resource, d };
        }
      }
    }
    if (!bestGather) return;
    u.state = 'gather';
    u.gatherResource = bestGather.resource;
    u.targetPos = { x: bestGather.x, y: bestGather.y };
    u.gatherTimer = 0;
    u.path = this.findPath(u.x, u.y, bestGather.x, bestGather.y, false);
  }

  private updateAircraft(u: UnitState, owner: PlayerState, dt: number) {
    const def = UNITS[u.type];
    if (u.state !== 'strike' || !u.airStrike) {
      if (u.type === 'fighter') {
        const patrolTarget = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(def.range + 2.5, 6.5), true, true);
        if (patrolTarget) {
          const td = dist(u.x, u.y, patrolTarget.x, patrolTarget.y);
          if (td <= def.range + 0.6) {
            if (u.attackCooldown <= 0) {
              const mult = def.counters[patrolTarget.type] ?? 1;
              this.damageUnit(patrolTarget, this.getUnitAttack(owner, u.type) * mult, owner.id, u.type);
              this.pushEvent({ kind: 'musket_shot', x: patrolTarget.x, y: patrolTarget.y, ownerId: owner.id });
              if (!owner.isBot) {
                this.pushEvent({ kind: 'floating_text', x: patrolTarget.x, y: patrolTarget.y - 0.35, ownerId: owner.id, text: 'Strafing!', color: '#facc15' });
              }
              u.attackCooldown = def.attackRate;
            }
            u.vx = 0;
            u.vy = 0;
            u.facing = Math.atan2(patrolTarget.y - u.y, patrolTarget.x - u.x);
          } else {
            const nx = (patrolTarget.x - u.x) / td;
            const ny = (patrolTarget.y - u.y) / td;
            u.vx = nx * def.speed;
            u.vy = ny * def.speed;
            u.x += u.vx * dt;
            u.y += u.vy * dt;
            u.facing = Math.atan2(ny, nx);
          }
        }
      }
      return;
    }

    const target = u.airStrike.returning
      ? (() => {
          const ab = this.buildings.get(u.airStrike!.originBuildingId);
          return ab ? buildingCenter(ab) : { x: u.x, y: u.y };
        })()
      : { x: u.airStrike.targetX, y: u.airStrike.targetY };

    const dropPayload = () => {
      const dmg = this.getUnitAttack(owner, u.type);
      const splash = def.splashRadius ?? 1.2;
      for (const eu of Array.from(this.units.values())) {
        if (eu.ownerId !== owner.id && owner.atWarWith.includes(eu.ownerId) && dist(eu.x, eu.y, u.airStrike!.targetX, u.airStrike!.targetY) <= splash) {
          const mult = def.counters[eu.type] ?? 1;
          this.damageUnit(eu, dmg * mult, owner.id, u.type);
        }
      }
      for (const eb of Array.from(this.buildings.values())) {
        if (eb.ownerId !== owner.id && owner.atWarWith.includes(eb.ownerId)) {
          const bc = buildingCenter(eb);
          if (dist(bc.x, bc.y, u.airStrike!.targetX, u.airStrike!.targetY) <= splash + eb.size * 0.5) {
            this.damageBuilding(eb, dmg * (def.counters.building ?? 1), owner.id);
          }
        }
      }
      this.pushEvent({ kind: 'cannon_boom', x: u.airStrike!.targetX, y: u.airStrike!.targetY, ownerId: owner.id });
      this.pushEvent({ kind: 'scorch', x: u.airStrike!.targetX, y: u.airStrike!.targetY });
      if (!owner.isBot) {
        this.pushEvent({
          kind: 'floating_text',
          x: u.airStrike!.targetX,
          y: u.airStrike!.targetY - 0.5,
          ownerId: owner.id,
          text: u.type === 'bomber' ? 'Bombs Away!' : 'Strafing!',
          color: u.type === 'bomber' ? '#fb923c' : '#facc15',
        });
      }
      u.airStrike!.hasDropped = true;
    };

    // Bomber orbiting multi-pass strike before returning to Airbase
    if (!u.airStrike.returning && u.type === 'bomber' && u.airStrike.hasDropped && (u.airStrike.passesLeft ?? 0) > 0) {
      const orbitR = 1.8;
      u.airStrike.orbitAngle = (u.airStrike.orbitAngle ?? 0) + (def.speed / orbitR) * dt;
      u.airStrike.dropCooldown = (u.airStrike.dropCooldown ?? 1.1) - dt;
      const ox = clamp(target.x + Math.cos(u.airStrike.orbitAngle) * orbitR, 0.5, MAP_WIDTH - 0.5);
      const oy = clamp(target.y + Math.sin(u.airStrike.orbitAngle) * orbitR, 0.5, MAP_HEIGHT - 0.5);
      u.vx = (ox - u.x) / dt;
      u.vy = (oy - u.y) / dt;
      u.x = ox;
      u.y = oy;
      u.facing = u.airStrike.orbitAngle + Math.PI * 0.5;
      if (u.airStrike.dropCooldown <= 0) {
        dropPayload();
        u.airStrike.passesLeft = (u.airStrike.passesLeft ?? 1) - 1;
        u.airStrike.dropCooldown = 1.1;
        if ((u.airStrike.passesLeft ?? 0) <= 0) {
          u.airStrike.returning = true;
        }
      }
      return;
    }

    const d = dist(u.x, u.y, target.x, target.y);
    if (d <= def.speed * dt + 0.4) {
      if (!u.airStrike.returning) {
        dropPayload();
        if (u.type === 'bomber') {
          const remaining = Math.max(0, (u.airStrike.passesLeft ?? 3) - 1);
          u.airStrike.passesLeft = remaining;
          u.airStrike.orbitAngle = Math.atan2(u.y - target.y, u.x - target.x);
          u.airStrike.dropCooldown = 1.1;
          if (remaining <= 0) u.airStrike.returning = true;
        } else {
          u.airStrike.returning = true;
        }
      } else {
        u.state = 'idle';
        u.airStrike = undefined;
      }
    } else {
      const nx = (target.x - u.x) / d;
      const ny = (target.y - u.y) / d;
      u.vx = nx * def.speed;
      u.vy = ny * def.speed;
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      u.facing = Math.atan2(ny, nx);
    }
  }

  private updateCombatOrMoveUnit(u: UnitState, owner: PlayerState, dt: number) {
    const def = UNITS[u.type];

    // If explicitly attacking a target
    if (u.state === 'attack' && u.targetId) {
      const tu = this.units.get(u.targetId);
      const tb = this.buildings.get(u.targetId);
      if (!tu && !tb) {
        u.targetId = undefined;
        if (u.attackMove && u.attackMoveTarget) {
          u.state = 'move';
          if (def.isNaval) {
            const route = this.findNavalRoute(u.x, u.y, u.attackMoveTarget.x, u.attackMoveTarget.y);
            if (route) {
              u.targetPos = route.target;
              u.path = route.path;
            } else {
              u.state = 'idle';
              u.attackMove = false;
              u.attackMoveTarget = undefined;
              u.targetPos = undefined;
              u.path = undefined;
            }
          } else {
            u.targetPos = { x: u.attackMoveTarget.x, y: u.attackMoveTarget.y };
            u.path = this.findPath(u.x, u.y, u.targetPos.x, u.targetPos.y, Boolean(def.isFlying));
          }
        } else {
          u.state = 'idle';
          u.targetPos = undefined;
          u.path = undefined;
        }
        return;
      }
      const pos = tu ? { x: tu.x, y: tu.y } : buildingCenter(tb!);
      const extraDist = tb ? tb.size * 0.5 : 0.25;
      const d = dist(u.x, u.y, pos.x, pos.y);
      if (d <= def.range + extraDist) {
        u.facing = Math.atan2(pos.y - u.y, pos.x - u.x);
        if (u.attackCooldown <= 0) {
          this.performUnitAttack(u, owner, tu, tb);
          u.attackCooldown = def.attackRate;
        }
      } else {
        let movementTarget = pos;
        if (def.isNaval) {
          if (!u.path || u.path.length === 0 || this.tick % 12 === 0) {
            const route = this.findNavalFiringRoute(u, pos, extraDist);
            if (!route) {
              u.state = 'idle';
              u.targetId = undefined;
              u.targetPos = undefined;
              u.path = undefined;
              return;
            }
            u.path = route.path;
            u.targetPos = route.target;
          }
          movementTarget = u.targetPos ?? pos;
        } else if (!u.path || u.path.length === 0 || this.tick % 12 === 0) {
          u.path = this.findPath(u.x, u.y, pos.x, pos.y, false);
        }
        this.moveAlongPath(u, movementTarget, def.speed, dt);
      }
      return;
    }

    // Attack-move units engage nearby enemies while following their destination.
    if (u.state === 'move' && u.targetPos) {
      if (u.attackMove && def.isCombat && u.attackCooldown <= 0) {
        const enemyUnit = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(def.range + 1.5, 3.8), Boolean(def.isNaval), Boolean(def.canTargetAir));
        if (enemyUnit) {
          const d = dist(u.x, u.y, enemyUnit.x, enemyUnit.y);
          if (d <= def.range + 0.3) {
            u.facing = Math.atan2(enemyUnit.y - u.y, enemyUnit.x - u.x);
            this.performUnitAttack(u, owner, enemyUnit, undefined);
            u.attackCooldown = def.attackRate;
          } else {
            const route = def.isNaval ? this.findNavalFiringRoute(u, enemyUnit, 0.3) : undefined;
            if (!def.isNaval || route) {
              u.state = 'attack';
              u.targetId = enemyUnit.id;
              if (route) {
                u.targetPos = route.target;
                u.path = route.path;
              } else {
                u.path = this.findPath(u.x, u.y, enemyUnit.x, enemyUnit.y, Boolean(def.isFlying));
              }
              return;
            }
          }
        } else {
          const enemyBldg = this.findNearestEnemyBuilding(owner, u.x, u.y, def.range + 1.2);
          if (enemyBldg) {
            const bc = buildingCenter(enemyBldg);
            const extraDist = enemyBldg.size * 0.5;
            if (dist(u.x, u.y, bc.x, bc.y) <= def.range + extraDist) {
              u.facing = Math.atan2(bc.y - u.y, bc.x - u.x);
              this.performUnitAttack(u, owner, undefined, enemyBldg);
              u.attackCooldown = def.attackRate;
            } else {
              const route = def.isNaval ? this.findNavalFiringRoute(u, bc, extraDist) : undefined;
              if (!def.isNaval || route) {
                u.state = 'attack';
                u.targetId = enemyBldg.id;
                if (route) {
                  u.targetPos = route.target;
                  u.path = route.path;
                } else {
                  u.path = this.findPath(u.x, u.y, bc.x, bc.y, Boolean(def.isFlying));
                }
                return;
              }
            }
          }
        }
      }
      let moveSpeed = def.speed;
      if (def.isNaval) {
        if (owner.techs.special['navigation_1']) moveSpeed *= 1.2;
        if (owner.techs.special['armada_3']) moveSpeed *= 1.35;
      }
      if (this.moveAlongPath(u, u.targetPos, moveSpeed, dt)) {
        u.state = 'idle';
        u.targetPos = undefined;
        u.attackMove = false;
        u.attackMoveTarget = undefined;
        u.path = undefined;
      }
      return;
    }

    // Idle auto-acquire nearby enemies
    if (def.isCombat && u.attackCooldown <= 0) {
      const enemyUnit = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(def.range + 1.5, 3.8), Boolean(def.isNaval), Boolean(def.canTargetAir));
      if (enemyUnit) {
        const d = dist(u.x, u.y, enemyUnit.x, enemyUnit.y);
        if (d <= def.range + 0.3) {
          u.facing = Math.atan2(enemyUnit.y - u.y, enemyUnit.x - u.x);
          this.performUnitAttack(u, owner, enemyUnit, undefined);
          u.attackCooldown = def.attackRate;
        } else {
          if (def.isNaval) {
            const route = this.findNavalFiringRoute(u, enemyUnit, 0.3);
            if (!route) return;
            u.state = 'attack';
            u.targetId = enemyUnit.id;
            u.targetPos = route.target;
            u.path = route.path;
          } else {
            u.state = 'attack';
            u.targetId = enemyUnit.id;
            u.path = this.findPath(u.x, u.y, enemyUnit.x, enemyUnit.y, false);
          }
        }
        return;
      }
      const enemyBldg = this.findNearestEnemyBuilding(owner, u.x, u.y, def.range + 1.2);
      if (enemyBldg) {
        const bc = buildingCenter(enemyBldg);
        if (dist(u.x, u.y, bc.x, bc.y) <= def.range + enemyBldg.size * 0.5) {
          u.facing = Math.atan2(bc.y - u.y, bc.x - u.x);
          this.performUnitAttack(u, owner, undefined, enemyBldg);
          u.attackCooldown = def.attackRate;
        } else if (def.isNaval) {
          const extraDist = enemyBldg.size * 0.5;
          const route = this.findNavalFiringRoute(u, bc, extraDist);
          if (route) {
            u.state = 'attack';
            u.targetId = enemyBldg.id;
            u.targetPos = route.target;
            u.path = route.path;
          }
        }
      }
    }

    // Autonomous random exploration for idle Scouts
    if (u.type === 'scout' && u.state === 'idle') {
      if (Math.random() < 0.08) {
        const canEmbark = this.hasBuiltDock(owner.id);
        for (let attempt = 0; attempt < 16; attempt++) {
          const rx = Math.floor(Math.random() * MAP_WIDTH);
          const ry = Math.floor(Math.random() * MAP_HEIGHT);
          if (!this.isWalkable(rx, ry, false, false) && !(canEmbark && this.mapData.tiles[ry * MAP_WIDTH + rx] === 'water')) continue;
          const d = dist(u.x, u.y, rx + 0.5, ry + 0.5);
          if (d < 8) continue;
          const path = this.findPath(u.x, u.y, rx + 0.5, ry + 0.5, false, false, canEmbark);
          if (path.length > 0) {
            u.state = 'move';
            u.targetPos = { x: rx + 0.5, y: ry + 0.5 };
            u.path = path;
            break;
          }
        }
      }
    }
  }

  private performUnitAttack(u: UnitState, owner: PlayerState, tu?: UnitState, tb?: BuildingState) {
    const def = UNITS[u.type];
    const baseDmg = this.getUnitAttack(owner, u.type);
    u.recoil = 1.0;

    if (tu) {
      const mult = def.counters[tu.type] ?? 1.0;
      const total = baseDmg * mult;
      this.damageUnit(tu, total, owner.id, u.type);
      if (def.splashRadius) {
        for (const o of Array.from(this.units.values())) {
          if (o.id !== tu.id && o.ownerId !== owner.id && owner.atWarWith.includes(o.ownerId) && dist(o.x, o.y, tu.x, tu.y) <= def.splashRadius) {
            this.damageUnit(o, total * 0.45, owner.id, u.type);
          }
        }
      }
      const evKind = u.type === 'siege' || Boolean(UNITS[u.type].isNaval) ? 'cannon_boom' : u.type === 'ranged' ? (owner.age >= 3 ? 'musket_shot' : 'arrow_shot') : owner.age >= 3 && u.type === 'light_infantry' ? 'musket_shot' : 'melee_hit';
      this.pushEvent({ kind: evKind, x: u.x, y: u.y, tx: tu.x, ty: tu.y, ownerId: owner.id });
    } else if (tb) {
      const mult = def.counters.building ?? 1.0;
      const bc = buildingCenter(tb);
      this.damageBuilding(tb, baseDmg * mult, owner.id);
      const evKind = u.type === 'siege' || Boolean(UNITS[u.type].isNaval) ? 'cannon_boom' : u.type === 'ranged' ? (owner.age >= 3 ? 'musket_shot' : 'arrow_shot') : 'melee_hit';
      this.pushEvent({ kind: evKind, x: u.x, y: u.y, tx: bc.x, ty: bc.y, ownerId: owner.id });
    }
  }

  private damageUnit(u: UnitState, dmg: number, attackerId: string, _sourceType: string) {
    u.hp -= dmg;
    u.lastHitTime = this.elapsedSec;
    if (u.hp <= 0) {
      if (u.type === 'caravan') {
        const attacker = this.players.get(attackerId);
        if (attacker) {
          attacker.resources.wealth += 50;
          this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.5, ownerId: attackerId, text: 'Plunder +50W', color: '#fbbf24' });
        }
      }
      this.pushEvent({ kind: 'unit_death', x: u.x, y: u.y, ownerId: u.ownerId });
      this.removeUnit(u);
    }
  }

  private damageBuilding(b: BuildingState, dmg: number, attackerId: string) {
    b.hp -= dmg;
    b.damageFlash = 1.0;
    const bc = buildingCenter(b);

    // Trigger city alarm (cooldown 15s)
    const lastAlarm = this.alarmCooldowns.get(b.ownerId) ?? -20;
    if (this.elapsedSec - lastAlarm > 15 && (b.type === 'city' || b.type === 'fort')) {
      this.alarmCooldowns.set(b.ownerId, this.elapsedSec);
      this.pushEvent({ kind: 'city_alarm', x: bc.x, y: bc.y, ownerId: b.ownerId });
    }

    if (b.hp <= 0) {
      if (b.type === 'city') {
        if (b.isCapital) {
          // Capital loss = elimination!
          const victimId = b.ownerId;
          this.buildings.delete(b.id);
          this.pushEvent({ kind: 'building_destroy', x: bc.x, y: bc.y, ownerId: victimId, text: 'Capital Fallen!' });
          this.pushEvent({ kind: 'scorch', x: bc.x, y: bc.y });
          this.eliminatePlayer(victimId);
          this.territoryDirty = true;
          this.checkVictory();
        } else {
          // Capture non-capital city!
          const oldOwner = b.ownerId;
          b.ownerId = attackerId;
          b.hp = Math.round(b.maxHp * 0.45);
          b.queue = [];
          b.garrisonIds = [];
          this.territoryDirty = true;
          this.pushEvent({ kind: 'city_captured', x: bc.x, y: bc.y, ownerId: attackerId, text: `Captured ${b.cityName ?? 'City'}!` });
          this.checkIfNoCities(oldOwner);
        }
      } else {
        // Release garrisoned units on destruction
        for (const uid of b.garrisonIds) {
          const gu = this.units.get(uid);
          if (gu) gu.garrisonedIn = undefined;
        }
        this.buildings.delete(b.id);
        this.territoryDirty = true;
        this.pushEvent({ kind: 'building_destroy', x: bc.x, y: bc.y, ownerId: b.ownerId });
        this.pushEvent({ kind: 'scorch', x: bc.x, y: bc.y });
      }
    }
  }

  private detonateMissile(m: MissileProjectile) {
    const isNuke = m.kind === 'nuke';
    const radius = isNuke ? 4.8 : 2.2;
    const unitDmg = isNuke ? 650 : 210;
    const bldgDmg = isNuke ? 820 : 280;

    for (const u of Array.from(this.units.values())) {
      const d = dist(u.x, u.y, m.targetX, m.targetY);
      if (d <= radius) {
        this.damageUnit(u, unitDmg * (1 - d / (radius * 1.4)), m.ownerId, m.kind);
      }
    }
    for (const b of Array.from(this.buildings.values())) {
      const bc = buildingCenter(b);
      const d = dist(bc.x, bc.y, m.targetX, m.targetY);
      if (d <= radius + b.size * 0.4) {
        this.damageBuilding(b, bldgDmg * (1 - d / (radius * 1.6)), m.ownerId);
      }
    }
    this.pushEvent({
      kind: isNuke ? 'nuke_impact' : 'missile_impact',
      x: m.targetX,
      y: m.targetY,
      ownerId: m.ownerId,
    });
    this.pushEvent({ kind: 'scorch', x: m.targetX, y: m.targetY });
  }

  private checkIfNoCities(playerId: string) {
    const hasCity = Array.from(this.buildings.values()).some((b) => b.ownerId === playerId && b.type === 'city');
    if (!hasCity) {
      this.eliminatePlayer(playerId);
      this.checkVictory();
    }
  }

  private eliminatePlayer(playerId: string) {
    const p = this.players.get(playerId);
    if (!p || p.eliminated) return;
    p.eliminated = true;
    for (const u of Array.from(this.units.values())) {
      if (u.ownerId === playerId) this.units.delete(u.id);
    }
    for (const b of Array.from(this.buildings.values())) {
      if (b.ownerId === playerId) this.buildings.delete(b.id);
    }
    this.territoryDirty = true;
  }

  private checkVictory() {
    if (this.phase !== 'playing') return;
    const alive = Array.from(this.players.values()).filter((p) => !p.eliminated);
    if (alive.length === 1) {
      this.phase = 'ended';
      const w = alive[0];
      this.winner = { playerId: w.id, playerName: w.name, nation: w.nation, reason: 'capital' };
      return;
    }
    for (const p of alive) {
      if (p.territoryPct >= TERRITORY_VICTORY_PCT) {
        this.phase = 'ended';
        this.winner = { playerId: p.id, playerName: p.name, nation: p.nation, reason: 'territory' };
        return;
      }
    }
  }

  private moveAlongPath(u: UnitState, fallbackTarget: Vec2, speed: number, dt: number): boolean {
    const def = UNITS[u.type];
    const isLand = !def.isNaval && !def.isFlying;
    const curTile = this.mapData.tiles[clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1) * MAP_WIDTH + clamp(Math.floor(u.x), 0, MAP_WIDTH - 1)];
    const embarked = isLand && curTile === 'water';
    u.embarked = embarked;
    const effectiveSpeed = embarked ? speed * 0.68 : speed;

    const wp = u.path && u.path.length > 0 ? u.path[0] : fallbackTarget;
    const d = dist(u.x, u.y, wp.x, wp.y);
    if (d <= effectiveSpeed * dt + 0.1) {
      u.x = wp.x;
      u.y = wp.y;
      const newTile = this.mapData.tiles[clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1) * MAP_WIDTH + clamp(Math.floor(u.x), 0, MAP_WIDTH - 1)];
      u.embarked = isLand && newTile === 'water';
      if (u.path && u.path.length > 0) u.path.shift();
      return !u.path || u.path.length === 0;
    }
    const nx = (wp.x - u.x) / d;
    const ny = (wp.y - u.y) / d;
    u.vx = nx * effectiveSpeed;
    u.vy = ny * effectiveSpeed;
    u.x = clamp(u.x + u.vx * dt, 0.35, MAP_WIDTH - 0.35);
    u.y = clamp(u.y + u.vy * dt, 0.35, MAP_HEIGHT - 0.35);
    const nextTile = this.mapData.tiles[clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1) * MAP_WIDTH + clamp(Math.floor(u.x), 0, MAP_WIDTH - 1)];
    u.embarked = isLand && nextTile === 'water';
    u.facing = Math.atan2(ny, nx);
    return false;
  }

  private findNearestEnemyUnit(owner: PlayerState, x: number, y: number, maxRange: number, sourceIsNaval: boolean, canTargetAir = false): UnitState | undefined {
    let best: UnitState | undefined;
    let bestD = maxRange;
    for (const u of this.units.values()) {
      if (u.garrisonedIn || u.ownerId === owner.id) continue;
      if (!owner.atWarWith.includes(u.ownerId)) continue;
      if (UNITS[u.type].isFlying && !canTargetAir) continue;
      if (UNITS[u.type].isNaval && !sourceIsNaval) continue;
      const d = dist(x, y, u.x, u.y);
      if (d <= bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  private findNearestEnemyBuilding(owner: PlayerState, x: number, y: number, maxRange: number): BuildingState | undefined {
    let best: BuildingState | undefined;
    let bestD = maxRange;
    for (const b of this.buildings.values()) {
      if (b.ownerId === owner.id || !owner.atWarWith.includes(b.ownerId)) continue;
      const bc = buildingCenter(b);
      const d = dist(x, y, bc.x, bc.y) - b.size * 0.4;
      if (d <= bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  // ===== Territory & Derived Economy Calculation =====
  recomputeTerritory() {
    this.territoryDirty = false;
    const bestInf = new Float32Array(MAP_WIDTH * MAP_HEIGHT);
    this.territory.fill('');

    const sources: { ownerId: string; cx: number; cy: number; radius: number }[] = [];
    for (const b of this.buildings.values()) {
      if (!b.built) continue;
      const p = this.players.get(b.ownerId);
      if (!p || p.eliminated) continue;
      const def = BUILDINGS[b.type];
      let r = def.borderPush;
      if (b.type === 'city') {
        r += AGES[p.age].borderBonus;
        const c = p.techs.civic;
        if (c >= 1) r += 1;
        if (c >= 2) r += 1;
        if (c >= 3) r += 1;
        if (c >= 4) r += 2;
        if (c >= 5) r += 2;
        if (c >= 6) r += 2;
        if (c >= 7) r += 3;
      } else if (b.type === 'temple') {
        r += NATIONS[p.nation].templeExtraBorder;
        if (p.techs.special['religion_1']) r += 2;
        if (p.techs.special['religion_2']) r += 3;
        if (p.techs.special['religion_3']) r += 4;
      }
      const bc = buildingCenter(b);
      sources.push({ ownerId: b.ownerId, cx: bc.x, cy: bc.y, radius: r });
    }

    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        const idx = y * MAP_WIDTH + x;
        if (this.mapData.tiles[idx] === 'water') continue;
        let topInf = 0;
        let topOwner = '';
        for (const s of sources) {
          const d = Math.hypot(x + 0.5 - s.cx, y + 0.5 - s.cy);
          if (d <= s.radius) {
            const inf = (s.radius - d) / s.radius + s.radius * 0.04;
            if (inf > topInf) {
              topInf = inf;
              topOwner = s.ownerId;
            }
          }
        }
        if (topOwner) {
          bestInf[idx] = topInf;
          this.territory[idx] = topOwner;
        }
      }
    }

    // Update city sizes based on nearby economic buildings
    for (const b of this.buildings.values()) {
      if (b.type !== 'city') continue;
      const bc = buildingCenter(b);
      let econ = 0;
      for (const o of this.buildings.values()) {
        if (o.ownerId === b.ownerId && o.built && BUILDINGS[o.type].economic) {
          const oc = buildingCenter(o);
          if (dist(bc.x, bc.y, oc.x, oc.y) <= 4.8) econ++;
        }
      }
      b.citySize = econ >= 6 ? 'major' : econ >= 3 ? 'large' : 'small';
    }
  }

  recomputeDerivedStats() {
    for (const p of this.players.values()) {
      p.ratesPer30s = emptyBag();
      p.pop = 0;
      p.popCap = 25 + p.techs.military * 25;
      p.caravanCount = 0;
      p.cityCount = 0;
      p.territoryTiles = 0;
      p.wonderOwner = false;
      p.totalTechsCount = p.techs.military + p.techs.civic + p.techs.commerce + p.techs.science;
      p.caravanCap = 1 + p.techs.commerce + NATIONS[p.nation].extraCaravanCap;
    }

    // Count territory tiles
    for (const ownerId of this.territory) {
      if (ownerId) {
        const p = this.players.get(ownerId);
        if (p) p.territoryTiles++;
      }
    }
    for (const p of this.players.values()) {
      p.territoryPct = this.landTileCount > 0 ? Math.round((p.territoryTiles / this.landTileCount) * 1000) / 10 : 0;
    }

    // Building passive rates & pop cap
    for (const b of this.buildings.values()) {
      if (!b.built) continue;
      const p = this.players.get(b.ownerId);
      if (!p || p.eliminated) continue;
      const mult = this.pacingMult;

      if (b.type === 'city') {
        p.cityCount++;
        let cityBonus = 1.0;
        if (p.techs.civic >= 4) cityBonus += 0.1;
        if (p.techs.civic >= 6) cityBonus += 0.15;
        p.ratesPer30s.food += 10 * cityBonus * mult;
        p.ratesPer30s.timber += 8 * cityBonus * mult;
        p.ratesPer30s.wealth += 6 * cityBonus * mult;
      } else if (b.type === 'farm') {
        p.ratesPer30s.food += 12 * this.getGatherMult(p, 'food') * mult;
      } else if (b.type === 'woodcutter') {
        p.ratesPer30s.timber += 12 * this.getGatherMult(p, 'timber') * (1 + this.getWoodcutterForestBonus(b.tx, b.ty)) * mult;
      } else if (b.type === 'mine') {
        p.ratesPer30s.metal += 11 * this.getGatherMult(p, 'metal') * mult;
      } else if (b.type === 'oil_well') {
        p.ratesPer30s.oil += 10 * this.getGatherMult(p, 'oil') * mult;
      } else if (b.type === 'market') {
        p.ratesPer30s.wealth += 10 * mult;
      } else if (b.type === 'university') {
        const baseK = 10 + b.scholarsAssigned * 6;
        p.ratesPer30s.knowledge += baseK * this.getKnowledgeMult(p) * mult;
      } else if (b.type === 'wonder') {
        p.wonderOwner = true;
      }
    }

    // Temple Taxation from territory %
    for (const p of this.players.values()) {
      if (p.eliminated) continue;
      let taxMult = 0;
      if (p.techs.special['taxation_4']) taxMult = 3.0;
      else if (p.techs.special['taxation_3']) taxMult = 2.0;
      else if (p.techs.special['taxation_2']) taxMult = 1.0;
      else if (p.techs.special['taxation_1']) taxMult = 0.5;
      if (taxMult > 0) {
        p.ratesPer30s.wealth += p.territoryPct * taxMult * 0.8 * this.pacingMult;
      }
    }

    // Unit pop & caravans
    for (const u of this.units.values()) {
      const p = this.players.get(u.ownerId);
      if (!p || p.eliminated) continue;
      p.pop += UNITS[u.type].popCost;
      if (u.type === 'caravan') {
        p.caravanCount++;
        if (u.caravan) {
          // Approximate caravan wealth per 30s for HUD rate badge
          p.ratesPer30s.wealth += u.caravan.wealthPerTick * 2.2 * this.pacingMult;
        }
      }
      if (u.type === 'citizen' && u.state === 'gather' && u.gatherResource) {
        const r = u.gatherResource;
        const base = r === 'food' ? 4.2 : r === 'timber' ? 4.0 : r === 'metal' ? 3.5 : 3.2;
        p.ratesPer30s[r] += (base / 1.2) * 30 * this.getGatherMult(p, r) * this.pacingMult * 0.25;
      }
    }

    // Scores
    for (const p of this.players.values()) {
      if (p.eliminated) {
        p.score = 0;
        continue;
      }
      p.score = Math.round(
        p.age * 250 +
          p.totalTechsCount * 85 +
          p.territoryTiles * 2 +
          p.cityCount * 150 +
          p.pop * 12 +
          (p.resources.wealth + p.resources.food + p.resources.timber + p.resources.metal + p.resources.oil + p.resources.knowledge) * 0.1,
      );
    }
  }

  getSnapshot(full = false): GameSnapshot {
    const events = this.events;
    this.events = [];
    const roadUpdates = this.pendingRoadUpdates;
    this.pendingRoadUpdates = [];

    const snap: GameSnapshot = {
      tick: this.tick,
      elapsedSec: this.elapsedSec,
      phase: this.phase,
      roomCode: this.roomCode,
      mapId: this.mapData.id,
      pacing: this.pacing,
      wonderVictory: this.wonderVictory,
      players: Array.from(this.players.values()),
      buildings: Array.from(this.buildings.values()),
      units: Array.from(this.units.values()).filter((u) => !u.garrisonedIn),
      missiles: Array.from(this.missiles.values()),
      territory: [...this.territory],
      market: {
        buyPrice: { ...this.market.buyPrice },
        sellPrice: { ...this.market.sellPrice },
      },
      events,
      winner: this.winner,
    };

    if (full) {
      snap.roads = Array.from(this.roads).map((s) => {
        const [x, y] = s.split(',').map(Number);
        return { x, y };
      });
    } else if (roadUpdates.length > 0) {
      snap.roadUpdates = roadUpdates;
    }

    return snap;
  }
}
