import type {
  AgeIndex,
  BuildingState,
  BuildingType,
  CitySize,
  GameSnapshot,
  MapData,
  PlayerState,
  UnitState,
  UnitType,
  Vec2,
} from './types.js';
import { BUILDINGS, MAX_FARMS_PER_CITY, UNITS } from './gameData.js';

export type Domain = 'land' | 'sea' | 'air';

export const CARRIER_HANGAR_SLOTS = 3;

export interface EntityCaps {
  domain: Domain;
  combat: boolean;
  canTargetAir: boolean;
  canTargetNaval: boolean;
  detectsStealth: boolean;
  producer: BuildingType | null;
  minAge: AgeIndex;
  airHome?: boolean;
  hangarSlots?: number;
}

export interface BaseEntity {
  id: string;
  ownerId: string;
  hp: number;
  maxHp: number;
  entityKind: 'unit' | 'building';
  caps: EntityCaps;
}

// ===== Unit Entity Hierarchy =====
export interface BaseUnitEntity extends BaseEntity {
  entityKind: 'unit';
  unitType: UnitType;
  state: UnitState;
}

export interface EconomicUnit extends BaseUnitEntity {
  role: 'economic';
  unitType: 'citizen' | 'caravan' | 'merchant' | 'scholar' | 'supply_wagon';
}

export interface LandMilitaryUnit extends BaseUnitEntity {
  role: 'land_military';
  unitType:
    | 'scout'
    | 'light_infantry'
    | 'heavy_infantry'
    | 'ranged'
    | 'light_cavalry'
    | 'cavalry'
    | 'siege'
    | 'anti_air'
    | 'general'
    | 'spy';
}

export interface FishingUnit extends BaseUnitEntity {
  role: 'naval';
  navalRole: 'fishing';
  unitType: 'fishing_boat';
}

export interface TransportUnit extends BaseUnitEntity {
  role: 'naval';
  navalRole: 'transport';
  unitType: 'transport_ship';
  capacity: number;
  passengerIds: string[];
}

export interface CombatShipUnit extends BaseUnitEntity {
  role: 'naval';
  navalRole: 'combat_ship';
  unitType: 'light_ship' | 'warship' | 'bombard_ship' | 'submarine';
}

export interface NavalCarrierUnit extends BaseUnitEntity {
  role: 'naval';
  navalRole: 'carrier';
  unitType: 'aircraft_carrier';
  airHome: true;
  hangarSlots: number;
  storedAircraftIds: string[];
}

export type NavalUnit = FishingUnit | TransportUnit | CombatShipUnit | NavalCarrierUnit;

export interface AirUnit extends BaseUnitEntity {
  role: 'air';
  unitType: 'fighter' | 'bomber' | 'helicopter' | 'recon_plane';
  homeId?: string;
  storedOnCarrierId?: string;
  fuel?: number;
  maxFuel?: number;
}

export type UnitEntity = EconomicUnit | LandMilitaryUnit | NavalUnit | AirUnit;

// ===== Building Entity Hierarchy =====
export interface BaseBuildingEntity extends BaseEntity {
  entityKind: 'building';
  buildingType: BuildingType;
  state: BuildingState;
  rallyPoint?: Vec2;
  trains: UnitType[];
}

export interface CityEntity extends BaseBuildingEntity {
  role: 'city';
  buildingType: 'city';
  isCapital: boolean;
  citySize: CitySize;
}

export interface AirbaseBuilding extends BaseBuildingEntity {
  role: 'airbase';
  buildingType: 'airbase';
  airHome: true;
  hangarSlots: number;
}

export interface DefensiveBuilding extends BaseBuildingEntity {
  role: 'defensive';
  buildingType: 'tower' | 'fort';
  attack: number;
  range: number;
  hitsNaval: boolean;
  hitsAir: boolean;
}

export interface ProductionBuilding extends BaseBuildingEntity {
  role: 'production';
  buildingType: 'market' | 'university' | 'barracks' | 'stable' | 'siege_factory' | 'dock';
}

export interface EconomicBuilding extends BaseBuildingEntity {
  role: 'economic';
  buildingType:
    | 'farm'
    | 'woodcutter'
    | 'mine'
    | 'oil_well'
    | 'granary'
    | 'lumber_mill'
    | 'smelter'
    | 'refinery'
    | 'temple'
    | 'library'
    | 'missile_silo'
    | 'wonder';
}

export type BuildingEntity =
  | CityEntity
  | AirbaseBuilding
  | DefensiveBuilding
  | ProductionBuilding
  | EconomicBuilding;

const UNIT_PRODUCER_MAP: Record<UnitType, BuildingType | null> = (() => {
  const map = {} as Record<UnitType, BuildingType | null>;
  for (const ut of Object.keys(UNITS) as UnitType[]) {
    map[ut] = null;
  }
  for (const [bType, bDef] of Object.entries(BUILDINGS) as [BuildingType, (typeof BUILDINGS)[BuildingType]][]) {
    for (const ut of bDef.trains) {
      map[ut] = bType;
    }
  }
  return map;
})();

export function getProducerBuilding(type: UnitType): BuildingType | null {
  return UNIT_PRODUCER_MAP[type] ?? null;
}

export function getUnitCaps(type: UnitType): EntityCaps {
  const def = UNITS[type];
  const domain: Domain = def.isFlying ? 'air' : def.isNaval ? 'sea' : 'land';
  const isCarrier = type === 'aircraft_carrier';
  const canTargetAir = Boolean(def.canTargetAir || type === 'fighter' || type === 'helicopter');
  const canTargetNaval = Boolean(def.isCombat);
  const detectsStealth =
    type === 'scout' ||
    type === 'spy' ||
    type === 'light_ship' ||
    type === 'aircraft_carrier' ||
    type === 'recon_plane';
  return {
    domain,
    combat: def.isCombat,
    canTargetAir,
    canTargetNaval,
    detectsStealth,
    producer: getProducerBuilding(type),
    minAge: def.minAge,
    ...(isCarrier ? { airHome: true, hangarSlots: CARRIER_HANGAR_SLOTS } : {}),
  };
}

export function getBuildingCaps(type: BuildingType, ownerAge: AgeIndex = 0): EntityCaps {
  const def = BUILDINGS[type];
  const combat = def.attack > 0;
  // Towers and Forts gain Flak/SAM air-defense capability at Age 5 (Industrial Age) and above.
  const canTargetAir = (type === 'tower' || type === 'fort') && ownerAge >= 5;
  const detectsStealth = type === 'tower' || type === 'fort';
  const isAirbase = type === 'airbase';
  return {
    domain: 'land',
    combat,
    canTargetAir,
    canTargetNaval: combat,
    detectsStealth,
    producer: null,
    minAge: def.minAge,
    ...(isAirbase ? { airHome: true, hangarSlots: def.maxGarrison } : {}),
  };
}

export function classifyUnit(u: UnitState): UnitEntity {
  const caps = getUnitCaps(u.type);
  const base = {
    id: u.id,
    ownerId: u.ownerId,
    hp: u.hp,
    maxHp: u.maxHp,
    entityKind: 'unit' as const,
    caps,
    state: u,
  };

  if (
    u.type === 'citizen' ||
    u.type === 'caravan' ||
    u.type === 'merchant' ||
    u.type === 'scholar' ||
    u.type === 'supply_wagon'
  ) {
    return { ...base, role: 'economic', unitType: u.type };
  }

  if (u.type === 'fishing_boat') {
    return { ...base, role: 'naval', navalRole: 'fishing', unitType: u.type };
  }
  if (u.type === 'transport_ship') {
    return {
      ...base,
      role: 'naval',
      navalRole: 'transport',
      unitType: u.type,
      capacity: UNITS.transport_ship.maxPassengers ?? 6,
      passengerIds: u.passengerIds ?? [],
    };
  }
  if (u.type === 'aircraft_carrier') {
    return {
      ...base,
      role: 'naval',
      navalRole: 'carrier',
      unitType: u.type,
      airHome: true,
      hangarSlots: CARRIER_HANGAR_SLOTS,
      storedAircraftIds: u.storedAircraftIds ?? [],
    };
  }
  if (
    u.type === 'light_ship' ||
    u.type === 'warship' ||
    u.type === 'bombard_ship' ||
    u.type === 'submarine'
  ) {
    return { ...base, role: 'naval', navalRole: 'combat_ship', unitType: u.type };
  }

  if (
    u.type === 'fighter' ||
    u.type === 'bomber' ||
    u.type === 'helicopter' ||
    u.type === 'recon_plane'
  ) {
    return {
      ...base,
      role: 'air',
      unitType: u.type,
      homeId: u.homeId,
      storedOnCarrierId: u.storedOnCarrierId,
      fuel: u.fuel,
      maxFuel: u.maxFuel,
    };
  }

  return { ...base, role: 'land_military', unitType: u.type };
}

export function classifyBuilding(b: BuildingState, ownerAge: AgeIndex = 0): BuildingEntity {
  const def = BUILDINGS[b.type];
  const caps = getBuildingCaps(b.type, ownerAge);
  const base = {
    id: b.id,
    ownerId: b.ownerId,
    hp: b.hp,
    maxHp: b.maxHp,
    entityKind: 'building' as const,
    caps,
    state: b,
    rallyPoint: b.rallyPoint,
    trains: def.trains,
  };

  if (b.type === 'city') {
    return {
      ...base,
      role: 'city',
      buildingType: 'city',
      isCapital: Boolean(b.isCapital),
      citySize: b.citySize ?? 'small',
    };
  }
  if (b.type === 'airbase') {
    return {
      ...base,
      role: 'airbase',
      buildingType: 'airbase',
      airHome: true,
      hangarSlots: def.maxGarrison,
    };
  }
  if (b.type === 'tower' || b.type === 'fort') {
    return {
      ...base,
      role: 'defensive',
      buildingType: b.type,
      attack: def.attack,
      range: def.range,
      hitsNaval: caps.canTargetNaval,
      hitsAir: caps.canTargetAir,
    };
  }
  if (
    b.type === 'market' ||
    b.type === 'university' ||
    b.type === 'barracks' ||
    b.type === 'stable' ||
    b.type === 'siege_factory' ||
    b.type === 'dock'
  ) {
    return { ...base, role: 'production', buildingType: b.type };
  }
  return { ...base, role: 'economic', buildingType: b.type };
}

/** Canonical per-player Age lookup (ensures Player A's Age never affects Player B's entities). */
export function ownerAgeOf(
  source: Pick<GameSnapshot, 'players'> | { players: Map<string, PlayerState> | PlayerState[] },
  ownerId: string,
): AgeIndex {
  const players = source.players;
  if (players instanceof Map) {
    return players.get(ownerId)?.age ?? 0;
  }
  const found = players.find((p) => p.id === ownerId);
  return found?.age ?? 0;
}

/**
 * Resolves the era-specific display name for a unit at the given Age.
 * Falls back to the latest defined ageNames entry <= age (fixing gaps on fishing_boat,
 * caravan, and supply_wagon) before falling back to UNITS[type].name.
 */
export function getUnitAgeName(type: UnitType, age: AgeIndex): string {
  const def = UNITS[type];
  if (!def) return type;
  if (def.ageNames) {
    if (def.ageNames[age]) return def.ageNames[age]!;
    for (let a = age - 1; a >= 0; a--) {
      const candidate = def.ageNames[a as AgeIndex];
      if (candidate) return candidate;
    }
    for (let a = age + 1; a <= 7; a++) {
      const candidate = def.ageNames[a as AgeIndex];
      if (candidate) return candidate;
    }
  }
  return def.name;
}

export interface PlacementValidationResult {
  ok: boolean;
  reason?: string;
}

/** True when at least one forest/tree tile sits within `radius` tiles of the footprint. */
export function hasForestNearby(
  mapData: Pick<MapData, 'width' | 'height' | 'tiles'>,
  tx: number,
  ty: number,
  size: number,
  radius = 2,
): boolean {
  const minY = Math.max(0, ty - radius);
  const maxY = Math.min(mapData.height - 1, ty + size - 1 + radius);
  const minX = Math.max(0, tx - radius);
  const maxX = Math.min(mapData.width - 1, tx + size - 1 + radius);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mapData.tiles[y * mapData.width + x] === 'forest') return true;
    }
  }
  return false;
}

/** True when at least one water tile is immediately adjacent to the building footprint. */
export function hasWaterAdjacent(
  mapData: Pick<MapData, 'width' | 'height' | 'tiles'>,
  tx: number,
  ty: number,
  size: number,
): boolean {
  for (let dy = -1; dy <= size; dy++) {
    for (let dx = -1; dx <= size; dx++) {
      if (dx >= 0 && dx < size && dy >= 0 && dy < size) continue;
      const nx = tx + dx;
      const ny = ty + dy;
      if (nx >= 0 && nx < mapData.width && ny >= 0 && ny < mapData.height) {
        if (mapData.tiles[ny * mapData.width + nx] === 'water') return true;
      }
    }
  }
  return false;
}

/**
 * Shared client + server building placement validator.
 * Checks bounds, terrain, Mine mountain proximity, Oil Well deposit, Dock shore adjacency,
 * Woodcutter forest proximity (within 2 tiles), building overlap, Farm city radius/cap, and territory.
 */
export function validateBuildingPlacement(opts: {
  mapData: Pick<MapData, 'width' | 'height' | 'tiles'>;
  buildings: Iterable<Pick<BuildingState, 'ownerId' | 'type' | 'tx' | 'ty' | 'size'>>;
  territory: (string | null)[];
  tx: number;
  ty: number;
  size: number;
  type: BuildingType;
  ownerId: string | null;
  ignoreTerritory?: boolean;
}): PlacementValidationResult {
  const { mapData, buildings, territory, tx, ty, size, type, ownerId, ignoreTerritory = false } = opts;
  const { width, height, tiles } = mapData;
  if (tx < 0 || ty < 0 || tx + size > width || ty + size > height) {
    return { ok: false, reason: 'Outside the map' };
  }

  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) {
      const t = tiles[(ty + dy) * width + (tx + dx)];
      if (t === 'water' || t === 'bridge') return { ok: false, reason: 'Choose solid land' };
      if (type === 'oil_well') {
        if (t !== 'oil_patch') return { ok: false, reason: 'Needs oil deposit' };
      } else if (t === 'mountain' && type !== 'mine') {
        return { ok: false, reason: 'Blocked by mountain' };
      }
    }
  }

  if (type === 'mine') {
    let nearMtn = false;
    for (let dy = -1; dy <= 1 && !nearMtn; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && tiles[ny * width + nx] === 'mountain') {
          nearMtn = true;
          break;
        }
      }
    }
    if (!nearMtn) return { ok: false, reason: 'Needs mountain nearby' };
  }

  if (type === 'dock' && !hasWaterAdjacent(mapData, tx, ty, size)) {
    return { ok: false, reason: 'Needs shore/water' };
  }

  if (type === 'woodcutter' && !hasForestNearby(mapData, tx, ty, size, 2)) {
    return { ok: false, reason: 'Needs trees nearby' };
  }

  const buildingList = Array.isArray(buildings) ? buildings : Array.from(buildings);
  for (const b of buildingList) {
    const overlap =
      tx < b.tx + b.size &&
      tx + size > b.tx &&
      ty < b.ty + b.size &&
      ty + size > b.ty;
    if (overlap) return { ok: false, reason: 'Blocked by building' };
  }

  if (ownerId && type === 'farm') {
    let nearestCity: Pick<BuildingState, 'tx' | 'ty' | 'size'> | undefined;
    let nearestDist = Infinity;
    for (const b of buildingList) {
      if (b.ownerId === ownerId && b.type === 'city') {
        const cx = b.tx + b.size * 0.5;
        const cy = b.ty + b.size * 0.5;
        const d = Math.hypot(cx - (tx + 0.5), cy - (ty + 0.5));
        if (d < nearestDist) {
          nearestDist = d;
          nearestCity = b;
        }
      }
    }
    if (!nearestCity || nearestDist > 6.5) {
      return { ok: false, reason: 'Farms need a city within 6.5 tiles' };
    }
    const ncX = nearestCity.tx + nearestCity.size * 0.5;
    const ncY = nearestCity.ty + nearestCity.size * 0.5;
    let farmCount = 0;
    for (const b of buildingList) {
      if (b.ownerId === ownerId && b.type === 'farm') {
        const bx = b.tx + b.size * 0.5;
        const by = b.ty + b.size * 0.5;
        if (Math.hypot(bx - ncX, by - ncY) <= 6.5) farmCount++;
      }
    }
    if (farmCount >= MAX_FARMS_PER_CITY) {
      return { ok: false, reason: `City already has ${MAX_FARMS_PER_CITY} farms` };
    }
  }

  if (!ignoreTerritory && ownerId && type !== 'city' && type !== 'mine' && type !== 'oil_well' && type !== 'dock') {
    const tOwner = territory[ty * width + tx];
    if (tOwner !== ownerId) return { ok: false, reason: 'Outside territory' };
  }

  return { ok: true };
}

/** Computes total empire air hangar usage and capacity (matching server simulation). */
export function getPlayerAirCapacity(
  snapshot: Pick<GameSnapshot, 'buildings' | 'units'>,
  player: Pick<PlayerState, 'id' | 'techs'>,
): { used: number; cap: number; slotsPerAirbase: number } {
  const slotsPerAirbase = player.techs.special['air_logistics_1'] ? 5 : 4;
  let builtAirbases = 0;
  let queuedAir = 0;
  for (const b of snapshot.buildings) {
    if (b.ownerId !== player.id) continue;
    if (b.type === 'airbase' && b.built) builtAirbases++;
    for (const item of b.queue) {
      if (item.kind === 'unit' && UNITS[item.targetId as UnitType]?.isFlying) queuedAir++;
    }
  }
  let carriers = 0;
  let existingAir = 0;
  for (const u of snapshot.units) {
    if (u.ownerId !== player.id) continue;
    if (u.type === 'aircraft_carrier') carriers++;
    if (UNITS[u.type]?.isFlying && !u.isDecoy) existingAir++;
  }
  return {
    used: existingAir + queuedAir,
    cap: builtAirbases * slotsPerAirbase + carriers * CARRIER_HANGAR_SLOTS,
    slotsPerAirbase,
  };
}

