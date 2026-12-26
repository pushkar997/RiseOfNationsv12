export type MapId = 'river_crossing' | 'open_plains';
export type NationId = 'aurelia' | 'vespera' | 'kaldor' | 'verdant';
export type PacingMode = 'standard' | 'blitz';
export type ResourceId = 'food' | 'timber' | 'metal' | 'oil' | 'wealth' | 'knowledge';
export type TradeResourceId = 'food' | 'timber' | 'metal' | 'oil';
export type AgeIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type CitySize = 'small' | 'large' | 'major';
export type LibraryTrack = 'age' | 'military' | 'civic' | 'commerce' | 'science';

export type TerrainType = 'grass' | 'forest' | 'mountain' | 'water' | 'bridge' | 'oil_patch' | 'plateau';

export type BuildingType =
  | 'city'
  | 'farm'
  | 'woodcutter'
  | 'mine'
  | 'oil_well'
  | 'granary'
  | 'lumber_mill'
  | 'smelter'
  | 'refinery'
  | 'temple'
  | 'market'
  | 'library'
  | 'university'
  | 'barracks'
  | 'stable'
  | 'siege_factory'
  | 'tower'
  | 'fort'
  | 'dock'
  | 'airbase'
  | 'missile_silo'
  | 'wonder';

export type UnitType =
  | 'citizen'
  | 'caravan'
  | 'scholar'
  | 'scout'
  | 'light_infantry'
  | 'heavy_infantry'
  | 'ranged'
  | 'cavalry'
  | 'siege'
  | 'supply_wagon'
  | 'anti_air'
  | 'fighter'
  | 'bomber'
  | 'light_ship'
  | 'warship'
  | 'bombard_ship'
  | 'submarine'
  | 'transport_ship';

export type ResourceBag = Record<ResourceId, number>;
export type PartialResourceBag = Partial<ResourceBag>;

export interface Vec2 {
  x: number;
  y: number;
}

export interface MapTileNode {
  x: number;
  y: number;
  type: 'forest' | 'mountain' | 'oil_patch';
  richness: number; // remaining resource yield modifier
}

export interface MapData {
  id: MapId;
  name: string;
  description: string;
  width: number;  // 36
  height: number; // 24
  tiles: TerrainType[]; // length width * height, row-major (y * width + x)
  spawns: Vec2[]; // 4 symmetric corner/side spawns (tile coords)
  nodes: MapTileNode[];
}

export interface ProductionItem {
  id: string;
  kind: 'unit' | 'tech' | 'age';
  targetId: string; // UnitType | tech id | 'age'
  progress: number;
  duration: number;
}

export interface CaravanRoute {
  fromCityId: string;
  toCityId: string;
  goingToTarget: boolean;
  wealthPerTick: number; // computed Wealth per delivery/cycle
  distanceMult: number;
  path: Vec2[];
  pathIndex: number;
}

export interface AirStrikeOrder {
  targetX: number;
  targetY: number;
  originBuildingId: string;
  returning: boolean;
  hasDropped: boolean;
  passesLeft?: number;
  orbitAngle?: number;
  dropCooldown?: number;
}

export interface UnitState {
  id: string;
  ownerId: string;
  type: UnitType;
  x: number; // tile coordinates (float)
  y: number;
  vx: number;
  vy: number;
  facing: number; // radians
  hp: number;
  maxHp: number;
  state: 'idle' | 'move' | 'gather' | 'build' | 'attack' | 'trade' | 'strike' | 'return';
  attackMove?: boolean;
  attackMoveTarget?: Vec2;
  targetId?: string;       // building/unit id
  targetPos?: Vec2;
  path?: Vec2[];
  gatherResource?: ResourceId;
  gatherTimer?: number;
  attackCooldown: number;
  garrisonedIn?: string;
  passengerIds?: string[]; // embarked land units for transport_ship
  caravan?: CaravanRoute;
  airStrike?: AirStrikeOrder;
  attritionActive: boolean;
  supplied: boolean;
  embarked?: boolean;
  recoil: number; // 0..1 visual hint
  lastHitTime?: number;
}

export interface BuildingState {
  id: string;
  ownerId: string;
  type: BuildingType;
  tx: number; // top-left tile coordinate
  ty: number;
  size: number; // footprint in tiles (e.g. 2 for City/Wonder/Fort, 1 for others)
  hp: number;
  maxHp: number;
  built: boolean;
  buildProgress: number; // 0..1
  isCapital?: boolean;
  citySize?: CitySize;
  cityName?: string;
  queue: ProductionItem[];
  attackCooldown: number;
  garrisonIds: string[];
  scholarsAssigned: number; // for university (up to 7)
  wonderTimer?: number;     // seconds held
  rallyPoint?: Vec2;
  captureProgress?: number; // 0..1 when being captured
  capturingOwnerId?: string;
  damageFlash?: number;
}

export interface PlayerTechs {
  military: number; // 0..7
  civic: number;    // 0..7
  commerce: number; // 0..7
  science: number;  // 0..7
  futureTech: number; // repeatable after Age 7
  special: Record<string, number>; // granary/temple/lumber_mill/smelter/refinery/tower upgrades
}

export interface PlayerState {
  id: string;
  name: string;
  nation: NationId;
  color: string;
  isBot: boolean;
  connected: boolean;
  disconnectedAt?: number;
  eliminated: boolean;
  age: AgeIndex;
  ageProgress: number; // 0..1 if advancing
  ageResearchDuration: number;
  advancingAge: boolean;
  resources: ResourceBag;
  ratesPer30s: ResourceBag;
  pop: number;
  popCap: number;
  caravanCount: number;
  caravanCap: number;
  caravansBuilt: number;
  territoryTiles: number;
  territoryPct: number; // 0..100
  score: number;
  techs: PlayerTechs;
  allies: string[]; // playerIds
  atWarWith: string[];
  ready: boolean;
  cityCount: number;
  totalTechsCount: number;
  wonderOwner: boolean;
}

export interface MarketState {
  // buyPrice = cost in Wealth to buy 100 of resource
  // sellPrice = Wealth gained selling 100 of resource
  buyPrice: Record<TradeResourceId, number>;
  sellPrice: Record<TradeResourceId, number>;
}

export type GameEventKind =
  | 'melee_hit'
  | 'arrow_shot'
  | 'musket_shot'
  | 'cannon_boom'
  | 'building_complete'
  | 'building_destroy'
  | 'unit_death'
  | 'caravan_income'
  | 'tech_complete'
  | 'age_up'
  | 'city_alarm'
  | 'city_captured'
  | 'missile_launch'
  | 'missile_impact'
  | 'nuke_impact'
  | 'floating_text'
  | 'scorch';

export interface GameEvent {
  id: number;
  kind: GameEventKind;
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  ownerId?: string;
  text?: string;
  color?: string;
  amount?: number;
}

export interface MissileProjectile {
  id: string;
  ownerId: string;
  kind: 'cruise' | 'nuke';
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number; // 0..1
  duration: number;
}

export interface LobbySettings {
  mapId: MapId;
  pacing: PacingMode;
  wonderVictory: boolean;
  maxPlayers: 2 | 3 | 4;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  nation: NationId;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  slotIndex: number;
}

export interface LobbyState {
  roomCode: string;
  phase: 'lobby' | 'playing' | 'ended';
  settings: LobbySettings;
  players: LobbyPlayer[];
  hostId: string;
}

export interface WinnerInfo {
  playerId: string;
  playerName: string;
  nation: NationId;
  reason: 'capital' | 'territory' | 'wonder' | 'surrender';
}

export interface RoadTileUpdate {
  x: number;
  y: number;
}

export interface GameSnapshot {
  tick: number;
  elapsedSec: number;
  phase: 'lobby' | 'playing' | 'ended';
  roomCode: string;
  mapId: MapId;
  pacing: PacingMode;
  wonderVictory: boolean;
  players: PlayerState[];
  buildings: BuildingState[];
  units: UnitState[];
  missiles: MissileProjectile[];
  // territory owner index map encoded as array of playerId | '' (length 36*24)
  territory: string[];
  // road bitmask or list of tiles that have roads; sent in full on sync, delta on ticks
  roads?: RoadTileUpdate[];
  roadUpdates?: RoadTileUpdate[];
  market: MarketState;
  events: GameEvent[];
  winner?: WinnerInfo;
}

// ===== Client -> Server Commands (Intent Only!) =====
export type ClientMessage =
  | { type: 'create_room'; name: string; nation: NationId; settings?: Partial<LobbySettings> }
  | { type: 'join_room'; roomCode: string; name: string; nation: NationId; reconnectToken?: string }
  | { type: 'leave_room' }
  | { type: 'lobby_update_player'; nation?: NationId; ready?: boolean; name?: string }
  | { type: 'lobby_update_settings'; settings: Partial<LobbySettings> }
  | { type: 'lobby_add_bot' }
  | { type: 'lobby_remove_bot'; botId: string }
  | { type: 'start_game' }
  | { type: 'request_full_sync' }
  | { type: 'cmd_move'; unitIds: string[]; x: number; y: number }
  | { type: 'cmd_stop'; unitIds: string[] }
  | { type: 'cmd_attack'; unitIds: string[]; targetId: string }
  | { type: 'cmd_attack_move'; unitIds: string[]; x: number; y: number }
  | { type: 'cmd_gather'; unitIds: string[]; resource: ResourceId; tx: number; ty: number }
  | { type: 'cmd_build'; unitIds: string[]; buildingType: BuildingType; tx: number; ty: number }
  | { type: 'cmd_repair'; unitIds: string[]; buildingId: string }
  | { type: 'cmd_garrison'; unitIds: string[]; buildingId: string }
  | { type: 'cmd_ungarrison'; buildingId: string }
  | { type: 'cmd_embark'; unitIds: string[]; shipId: string }
  | { type: 'cmd_disembark'; shipId: string }
  | { type: 'cmd_train'; buildingId: string; unitType: UnitType }
  | { type: 'cmd_research_library'; track: Exclude<LibraryTrack, 'age'> }
  | { type: 'cmd_research_special'; buildingId: string; techId: string }
  | { type: 'cmd_advance_age' }
  | { type: 'cmd_market'; action: 'buy' | 'sell'; resource: TradeResourceId; amount: number }
  | { type: 'cmd_launch_missile'; siloId: string; kind: 'cruise' | 'nuke'; x: number; y: number }
  | { type: 'cmd_air_strike'; unitIds: string[]; x: number; y: number }
  | { type: 'cmd_set_caravan_route'; unitId: string; fromCityId: string; toCityId: string }
  | { type: 'cmd_diplomacy'; targetPlayerId: string; action: 'ally' | 'peace' | 'war' }
  | { type: 'cmd_delete'; entityIds: string[] }
  | { type: 'cmd_surrender' }
  | { type: 'ping'; ts: number };

// ===== Server -> Client Messages =====
export type ServerMessage =
  | { type: 'welcome'; playerId: string; reconnectToken: string; roomCode: string }
  | { type: 'lobby_state'; lobby: LobbyState }
  | { type: 'game_start'; mapData: MapData; snapshot: GameSnapshot }
  | { type: 'snapshot'; snapshot: GameSnapshot; full?: boolean }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };
