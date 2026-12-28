export type MapId = 'river_crossing' | 'open_plains';
export type NationId = 'aurelia' | 'vespera' | 'kaldor' | 'verdant';
export type PacingMode = 'standard' | 'blitz';
export type BotDifficulty = 'easy' | 'normal' | 'hard' | 'expert';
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
  | 'merchant'
  | 'scholar'
  | 'scout'
  | 'light_infantry'
  | 'heavy_infantry'
  | 'ranged'
  | 'light_cavalry'
  | 'cavalry'
  | 'siege'
  | 'supply_wagon'
  | 'general'
  | 'spy'
  | 'anti_air'
  | 'fighter'
  | 'bomber'
  | 'helicopter'
  | 'recon_plane'
  | 'fishing_boat'
  | 'light_ship'
  | 'warship'
  | 'bombard_ship'
  | 'submarine'
  | 'aircraft_carrier'
  | 'transport_ship';

export type UnitAbilityId =
  | 'entrench'
  | 'forced_march'
  | 'ambush'
  | 'decoy_army'
  | 'bribe'
  | 'informer'
  | 'counter_intel';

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
  embarkShipId?: string; // transport this land unit is walking to
  recoil: number; // 0..1 visual hint
  lastHitTime?: number;
  autoExplore?: boolean;
  generalBuffed?: boolean;
  stealthed?: boolean;
  escortTargetId?: string;
  rearmTimer?: number;
  /** Merchant: rare-resource site it is trading at / travelling to (tile coords). */
  merchantSite?: Vec2;
  merchantTimer?: number;
  /** Fishing Boat: assigned water resource node id. */
  waterNodeId?: string;
  /** Submarine: elapsedSec until post-firing stealth reveal expires. */
  revealUntil?: number;
  /** Assigned friendly Airbase or Aircraft Carrier ID for aircraft. */
  homeId?: string;
  /** Aircraft Carrier unit ID when this aircraft is docked/stored aboard a carrier. */
  storedOnCarrierId?: string;
  /** Aircraft IDs currently docked/stored aboard this Aircraft Carrier (up to 3). */
  storedAircraftIds?: string[];
    /** Aircraft fuel (seconds of sortie remaining) and capacity. */
  fuel?: number;
  maxFuel?: number;
  /** Fighter/Recon Patrol center & orbit angle. */
  patrolCenter?: Vec2;
  patrolAngle?: number;
  /** Special unit active ability cooldowns (seconds remaining). */
  abilityCooldowns?: Partial<Record<UnitAbilityId, number>>;
  /** General buff expiry timestamps (elapsedSec). */
  entrenchedUntil?: number;
  forcedMarchUntil?: number;
  ambushUntil?: number;
  /** Decoy Army illusion flags. */
  isDecoy?: boolean;
  decoyExpiresAt?: number;
  /** Citizen build queue: building IDs queued after the current targetId. */
  buildQueue?: string[];
  /** Military post/rally position to return to after auto-defending. */
  guardPos?: Vec2;
  /** True while a military unit is auto-defending friendly territory/base. */
  defending?: boolean;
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
  /** Seconds remaining after city capture before it can train units or push borders. */
  assimilationTimer?: number;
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
  /** AI difficulty for bot players (undefined for humans). */
  botDifficulty?: BotDifficulty;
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
  cityCap?: number;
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
  | 'scorch'
  | 'diplomacy';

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
  targetId?: string; // secondary player involved (e.g. diplomacy recipient)
}

export type DiplomacyProposalKind = 'peace' | 'ally';

/** A pending mutual treaty offer. Peace/Alliance only take effect once the target accepts. */
export interface DiplomacyProposal {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  kind: DiplomacyProposalKind;
  createdAt: number; // elapsedSec
  expiresAt: number; // elapsedSec
}

/** Symmetric trust score (-100..+100) between a pair of players (playerA < playerB). */
export interface DiplomacyRelation {
  playerA: string;
  playerB: string;
  score: number;
}

export type TributeResourceId = 'food' | 'timber' | 'wealth' | 'metal' | 'oil';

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
  /** Difficulty applied to every AI bot seat in the match. */
  botDifficulty?: BotDifficulty;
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
  reason: 'capital' | 'territory' | 'wonder' | 'surrender' | 'armageddon';
}

export type WaterResourceKind = 'fish' | 'whale' | 'oil';

export interface WaterResourceNode {
  id: string;
  x: number;
  y: number;
  kind: WaterResourceKind;
}

export interface AncientRuin {
  id: string;
  x: number;
  y: number;
  claimed: boolean;
}

export type RareResourceKind = 'gems' | 'spices' | 'silk' | 'furs' | 'salt' | 'dyes';

export interface RareResourceSite {
  x: number; // tile coordinate
  y: number;
  kind: RareResourceKind;
  bonus: ResourceId;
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
  rareResources?: RareResourceSite[];
  waterResources?: WaterResourceNode[];
  ancientRuins?: AncientRuin[];
  armageddonCount?: number;
  events: GameEvent[];
  winner?: WinnerInfo;
  diplomacyProposals?: DiplomacyProposal[];
  diplomacyRelations?: DiplomacyRelation[];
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
  | { type: 'cmd_set_rally'; buildingId: string; x: number; y: number }
  | { type: 'cmd_rebase'; unitIds: string[]; targetId: string }
  | { type: 'cmd_carrier_train'; carrierId: string; unitType: 'fighter' | 'bomber' | 'recon_plane' }
  | { type: 'cmd_carrier_launch'; carrierId: string; x?: number; y?: number }
  | { type: 'cmd_patrol'; unitIds: string[]; x: number; y: number }
  | { type: 'cmd_escort'; unitIds: string[]; targetId: string }
  | { type: 'cmd_unit_ability'; unitId: string; ability: UnitAbilityId; targetId?: string; x?: number; y?: number }
  | { type: 'cmd_auto_explore'; unitIds: string[]; enabled?: boolean }
  | { type: 'cmd_set_caravan_route'; unitId: string; fromCityId: string; toCityId: string }
  | { type: 'cmd_diplomacy'; targetPlayerId: string; action: 'ally' | 'peace' | 'war' | 'cancel_alliance' | 'withdraw' }
  | { type: 'cmd_diplomacy_respond'; proposalId: string; accept: boolean }
  | { type: 'cmd_send_tribute'; targetPlayerId: string; resource: TributeResourceId; amount: number }
  | { type: 'cmd_delete'; entityIds: string[] }
  | { type: 'cmd_cancel_queue'; buildingId: string; index: number }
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
