import type { BotDifficulty,
  AgeIndex,
  BuildingType,
  LibraryTrack,
  MapData,
  MapId,
  MapTileNode,
  NationId,
  PartialResourceBag,
  RareResourceKind,
  AncientRuin,
  RareResourceSite,
  ResourceId,
  WaterResourceKind,
  WaterResourceNode,
  TerrainType,
  TradeResourceId,
  UnitType,
  Vec2,
} from './types.js';

export const MAP_WIDTH = 92;
export const MAP_HEIGHT = 64;
export const TILE_PX = 48; // World logical tile size at zoom=1.0

const MAP_LAYOUT_WIDTH = 36;
const MAP_LAYOUT_HEIGHT = 24;
export const TICK_RATE_HZ = 10;
export const TICK_DT = 1 / TICK_RATE_HZ;
export const WONDER_HOLD_SECONDS = 120;
export const TERRITORY_VICTORY_PCT = 70;
export const RECONNECT_WINDOW_MS = 60_000;
export const MAX_FARMS_PER_CITY = 5;
export const MAX_SCHOLARS_PER_UNIVERSITY = 7;

// Develop-branch testing flags:
// - DEV_FREE_FAST_UPGRADES: free & fast builds/training/research/age-ups (human players only).
// - DEV_FREEZE_BOTS: pauses AI bots so you can test calmly without getting rushed.
// Flip both to false before merging into main for balanced LAN play.
export const DEV_FREE_FAST_UPGRADES = false;
// - DEV_FREE_CREATION: waives resource checks/deductions for ALL creation paths (training every unit,
//   buildings, research, age-ups, and Cruise/Nuclear missile launches) for every player.
//   Market buy/sell prices and UI cost labels stay normal for reference.
export const DEV_FREE_CREATION = false;
export const DEV_FREEZE_BOTS = false;

export const RESOURCE_IDS: ResourceId[] = ['food', 'timber', 'metal', 'oil', 'wealth', 'knowledge'];
export const TRADE_RESOURCES: TradeResourceId[] = ['food', 'timber', 'metal', 'oil'];

export const RESOURCE_META: Record<ResourceId, { name: string; color: string; short: string }> = {
  food: { name: 'Food', color: '#eab308', short: 'F' },
  timber: { name: 'Timber', color: '#a16207', short: 'T' },
  metal: { name: 'Metal', color: '#94a3b8', short: 'M' },
  oil: { name: 'Oil', color: '#475569', short: 'O' },
  wealth: { name: 'Wealth', color: '#f59e0b', short: 'W' },
  knowledge: { name: 'Knowledge', color: '#38bdf8', short: 'K' },
};

export interface NationDef {
  id: NationId;
  name: string;
  epithet: string;
  color: string;
  borderColor: string;
  fillRgba: string;
  timbre: 'lyre' | 'oud' | 'brass' | 'flute';
  bonuses: string[];
  cityNames: string[];
  libUniTimberMult: number;
  librarySpeedMult: number;
  startsWithMarket: boolean;
  extraCaravanCap: number;
  caravanWealthMult: number;
  caravanHpMult: number;
  templeExtraBorder: number;
  towerFortHpMult: number;
  heavyInfantryHpMult: number;
  farmTimberMult: number;
  granaryStartsUnlocked: boolean;
  gatherSpeedMult: number;
}

export const NATIONS: Record<NationId, NationDef> = {
  aurelia: {
    id: 'aurelia',
    name: 'Aurelia',
    epithet: 'Scholars of the Star',
    color: '#2563eb',
    borderColor: '#60a5fa',
    fillRgba: 'rgba(37, 99, 235, 0.22)',
    timbre: 'lyre',
    bonuses: ['Libraries & Universities -40% Timber', 'Library research +50% faster'],
    cityNames: ['Aurelium', 'Solace', 'Lyceum', 'Veritas', 'Celestia', 'Astrum'],
    libUniTimberMult: 0.6,
    librarySpeedMult: 1.5,
    startsWithMarket: false,
    extraCaravanCap: 0,
    caravanWealthMult: 1.0,
    caravanHpMult: 1.0,
    templeExtraBorder: 0,
    towerFortHpMult: 1.0,
    heavyInfantryHpMult: 1.0,
    farmTimberMult: 1.0,
    granaryStartsUnlocked: false,
    gatherSpeedMult: 1.0,
  },
  vespera: {
    id: 'vespera',
    name: 'Vespera',
    epithet: 'Merchants of Gold',
    color: '#d97706',
    borderColor: '#fbbf24',
    fillRgba: 'rgba(217, 119, 6, 0.22)',
    timbre: 'oud',
    bonuses: ['Starts with a Market', '+1 Caravan cap', 'Caravans +15% Wealth & +25% HP'],
    cityNames: ['Vesper', 'Aureus', 'Portus', 'Mercia', 'Gildhall', 'Caravane'],
    libUniTimberMult: 1.0,
    librarySpeedMult: 1.0,
    startsWithMarket: true,
    extraCaravanCap: 1,
    caravanWealthMult: 1.15,
    caravanHpMult: 1.25,
    templeExtraBorder: 0,
    towerFortHpMult: 1.0,
    heavyInfantryHpMult: 1.0,
    farmTimberMult: 1.0,
    granaryStartsUnlocked: false,
    gatherSpeedMult: 1.0,
  },
  kaldor: {
    id: 'kaldor',
    name: 'Kaldor',
    epithet: 'Iron Bastion',
    color: '#dc2626',
    borderColor: '#f87171',
    fillRgba: 'rgba(220, 38, 38, 0.22)',
    timbre: 'brass',
    bonuses: ['Temples push +1 border tile', 'Towers & Forts +20% HP', 'Heavy Infantry +10% HP'],
    cityNames: ['Kaldorim', 'Redkeep', 'Bastion', 'Ironspire', 'Citadel', 'Valor'],
    libUniTimberMult: 1.0,
    librarySpeedMult: 1.0,
    startsWithMarket: false,
    extraCaravanCap: 0,
    caravanWealthMult: 1.0,
    caravanHpMult: 1.0,
    templeExtraBorder: 1,
    towerFortHpMult: 1.2,
    heavyInfantryHpMult: 1.1,
    farmTimberMult: 1.0,
    granaryStartsUnlocked: false,
    gatherSpeedMult: 1.0,
  },
  verdant: {
    id: 'verdant',
    name: 'Verdant',
    epithet: 'Keepers of Harvest',
    color: '#059669',
    borderColor: '#34d399',
    fillRgba: 'rgba(5, 150, 105, 0.22)',
    timbre: 'flute',
    bonuses: ['Farms -30% Timber', 'Granary bonus starts unlocked', 'Citizens gather +10% faster'],
    cityNames: ['Sylvan', 'Greenvale', 'Meadow', 'Briarwood', 'Oakhaven', 'Bloom'],
    libUniTimberMult: 1.0,
    librarySpeedMult: 1.0,
    startsWithMarket: false,
    extraCaravanCap: 0,
    caravanWealthMult: 1.0,
    caravanHpMult: 1.0,
    templeExtraBorder: 0,
    towerFortHpMult: 1.0,
    heavyInfantryHpMult: 1.0,
    farmTimberMult: 0.7,
    granaryStartsUnlocked: true,
    gatherSpeedMult: 1.1,
  },
};

export const NATION_LIST: NationId[] = ['aurelia', 'vespera', 'kaldor', 'verdant'];

export interface AgeDef {
  index: AgeIndex;
  name: string;
  techReq: number;
  cost: PartialResourceBag;
  researchTime: number; // seconds at Standard pace
  borderBonus: number;
  unitScale: number; // HP/damage multiplier per age
  unlocks: string[];
  accentColor: string;
}

export const AGES: AgeDef[] = [
  {
    index: 0,
    name: 'Ancient',
    techReq: 0,
    cost: {},
    researchTime: 0,
    borderBonus: 0,
    unitScale: 1.0,
    unlocks: ['City', 'Farm', 'Camp', 'Market', 'Library', 'Temple', 'Barracks', 'Tower'],
    accentColor: '#b45309',
  },
  {
    index: 1,
    name: 'Classical',
    techReq: 2,
    cost: { food: 250 },
    researchTime: 25,
    borderBonus: 1,
    unitScale: 1.18,
    unlocks: ['Metal', 'Knowledge', 'Cavalry', 'Siege', 'University', 'Granary', 'Mine', 'Fort'],
    accentColor: '#0284c7',
  },
  {
    index: 2,
    name: 'Medieval',
    techReq: 6,
    cost: { food: 250, knowledge: 250 },
    researchTime: 30,
    borderBonus: 1,
    unitScale: 1.38,
    unlocks: ['Supply Wagon', 'Lumber Mill', 'Smelter'],
    accentColor: '#6d28d9',
  },
  {
    index: 3,
    name: 'Gunpowder',
    techReq: 10,
    cost: { food: 500, knowledge: 500 },
    researchTime: 35,
    borderBonus: 2,
    unitScale: 1.62,
    unlocks: ['Pike/Musket/Cannon visuals', 'Wonder'],
    accentColor: '#b91c1c',
  },
  {
    index: 4,
    name: 'Enlightenment',
    techReq: 14,
    cost: { food: 500, knowledge: 1000 },
    researchTime: 40,
    borderBonus: 3,
    unitScale: 1.88,
    unlocks: ['Line Infantry', 'Field Artillery', 'Expanded Borders'],
    accentColor: '#0f766e',
  },
  {
    index: 5,
    name: 'Industrial',
    techReq: 18,
    cost: { food: 750, knowledge: 1500 },
    researchTime: 45,
    borderBonus: 4,
    unitScale: 2.2,
    unlocks: ['Oil', 'Oil Well', 'Refinery', 'Auto Plant (Tanks)', 'Airbase'],
    accentColor: '#475569',
  },
  {
    index: 6,
    name: 'Modern',
    techReq: 22,
    cost: { knowledge: 2500, oil: 1000 },
    researchTime: 50,
    borderBonus: 5,
    unitScale: 2.6,
    unlocks: ['Missile Silo', 'Cruise/Nuke Strike', 'Modern Tanks'],
    accentColor: '#2563eb',
  },
  {
    index: 7,
    name: 'Information',
    techReq: 26,
    cost: { knowledge: 3750, oil: 1500 },
    researchTime: 55,
    borderBonus: 6,
    unitScale: 3.05,
    unlocks: ['Future Tech (Repeatable Buffs)'],
    accentColor: '#06b6d4',
  },
];

export interface BuildingDef {
  type: BuildingType;
  name: string;
  industrialName?: string;
  category: 'civic' | 'military';
  minAge: AgeIndex;
  cost: PartialResourceBag;
  maxHp: number;
  size: number;
  buildTime: number; // seconds at Standard pace
  borderPush: number;
  attack: number;
  range: number; // tiles
  attackRate: number; // seconds between shots
  vision: number;
  popBonus: number;
  trains: UnitType[];
  specialTechs: string[];
  economic: boolean; // counts toward Caravan building bonus inside city radius
  maxGarrison: number;
  description: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  city: {
    type: 'city',
    name: 'City',
    category: 'civic',
    minAge: 0,
    cost: { timber: 120, food: 60 },
    maxHp: 900,
    size: 2,
    buildTime: 24,
    borderPush: 5,
    attack: 12,
    range: 4.5,
    attackRate: 1.6,
    vision: 7,
    popBonus: 12,
    trains: ['citizen'],
    specialTechs: [],
    economic: false,
    maxGarrison: 10,
    description: 'Core settlement. Capital loss eliminates a nation. Max 5 Farms per City.',
  },
  farm: {
    type: 'farm',
    name: 'Farm',
    category: 'civic',
    minAge: 0,
    cost: { timber: 40 },
    maxHp: 220,
    size: 1,
    buildTime: 8,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 3,
    popBonus: 1,
    trains: [],
    specialTechs: [],
    economic: true,
    maxGarrison: 0,
    description: 'Generates Food passively (+boosted by Granary). Max 5 per City.',
  },
  woodcutter: {
    type: 'woodcutter',
    name: "Woodcutter's Camp",
    category: 'civic',
    minAge: 0,
    cost: { timber: 35 },
    maxHp: 240,
    size: 1,
    buildTime: 8,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 3,
    popBonus: 0,
    trains: [],
    specialTechs: [],
    economic: true,
    maxGarrison: 0,
    description: 'Generates Timber. Nearby forests boost output up to 50%.',
  },
  mine: {
    type: 'mine',
    name: 'Mine',
    category: 'civic',
    minAge: 1,
    cost: { timber: 60 },
    maxHp: 280,
    size: 1,
    buildTime: 10,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 3,
    popBonus: 0,
    trains: [],
    specialTechs: [],
    economic: true,
    maxGarrison: 0,
    description: 'Extracts Metal from mountains (Classical+).',
  },
  oil_well: {
    type: 'oil_well',
    name: 'Oil Well',
    category: 'civic',
    minAge: 5,
    cost: { timber: 90, metal: 60 },
    maxHp: 320,
    size: 1,
    buildTime: 12,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 0,
    trains: [],
    specialTechs: [],
    economic: true,
    maxGarrison: 0,
    description: 'Pumps Oil from oil patches (Industrial+).',
  },
  granary: {
    type: 'granary',
    name: 'Granary',
    category: 'civic',
    minAge: 1,
    cost: { timber: 75, food: 40 },
    maxHp: 340,
    size: 1,
    buildTime: 12,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 2,
    trains: [],
    specialTechs: ['agronomics_1', 'agronomics_2', 'agronomics_3', 'healthcare_1', 'healthcare_2', 'healthcare_3'],
    economic: true,
    maxGarrison: 0,
    description: '+20% Farm Food. Unlocks Agronomics & Healthcare.',
  },
  lumber_mill: {
    type: 'lumber_mill',
    name: 'Lumber Mill',
    category: 'civic',
    minAge: 2,
    cost: { timber: 80, metal: 40 },
    maxHp: 340,
    size: 1,
    buildTime: 12,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 3,
    popBonus: 0,
    trains: [],
    specialTechs: ['sawmill_1', 'sawmill_2', 'sawmill_3', 'construction_1', 'construction_2', 'construction_3'],
    economic: true,
    maxGarrison: 0,
    description: '+25% Timber yield. Unlocks Construction HP upgrades.',
  },
  smelter: {
    type: 'smelter',
    name: 'Smelter',
    category: 'civic',
    minAge: 2,
    cost: { timber: 85, metal: 45 },
    maxHp: 360,
    size: 1,
    buildTime: 12,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 3,
    popBonus: 0,
    trains: [],
    specialTechs: ['forging_1', 'forging_2', 'forging_3', 'supply_1', 'supply_2', 'supply_3'],
    economic: true,
    maxGarrison: 0,
    description: '+25% Metal yield. Unlocks Forging & Supply upgrades.',
  },
  refinery: {
    type: 'refinery',
    name: 'Refinery',
    category: 'civic',
    minAge: 5,
    cost: { timber: 110, metal: 90, wealth: 60 },
    maxHp: 420,
    size: 1,
    buildTime: 14,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 0,
    trains: [],
    specialTechs: ['cracking_1', 'cracking_2'],
    economic: true,
    maxGarrison: 0,
    description: '+33% Oil output (stacks per Refinery).',
  },
  temple: {
    type: 'temple',
    name: 'Temple',
    category: 'civic',
    minAge: 0,
    cost: { timber: 90, wealth: 40 },
    maxHp: 380,
    size: 1,
    buildTime: 14,
    borderPush: 2,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 5,
    popBonus: 0,
    trains: [],
    specialTechs: ['religion_1', 'religion_2', 'religion_3', 'taxation_1', 'taxation_2', 'taxation_3', 'taxation_4'],
    economic: true,
    maxGarrison: 0,
    description: '+2 border push, +25% City HP, +1 City range. Religion & Taxation.',
  },
  market: {
    type: 'market',
    name: 'Market',
    category: 'civic',
    minAge: 0,
    cost: { timber: 75 },
    maxHp: 320,
    size: 1,
    buildTime: 10,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 0,
    trains: ['caravan', 'merchant'],
    specialTechs: ['market_barter_1', 'market_coinage_2', 'market_banking_3', 'market_globalization_4'],
    economic: true,
    maxGarrison: 0,
    description: '+10 Wealth/30s. Trains Caravans & Merchants, unlocks resource trading. Market research improves trade.',
  },
  library: {
    type: 'library',
    name: 'Library',
    category: 'civic',
    minAge: 0,
    cost: { timber: 80 },
    maxHp: 360,
    size: 1,
    buildTime: 12,
    borderPush: 2,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 0,
    trains: [],
    specialTechs: [],
    economic: true,
    maxGarrison: 0,
    description: 'Researches Age-Up & 4 tech tracks (Military/Civic/Commerce/Science).',
  },
  university: {
    type: 'university',
    name: 'University',
    category: 'civic',
    minAge: 1,
    cost: { timber: 110, wealth: 50 },
    maxHp: 420,
    size: 1,
    buildTime: 14,
    borderPush: 2,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 0,
    trains: ['scholar'],
    specialTechs: ['literacy_1', 'printing_press_2', 'scientific_method_3', 'institutional_4', 'supercomputers_5'],
    economic: true,
    maxGarrison: 0,
    description: '+10 Knowledge/30s + up to 7 Scholars per University.',
  },
  barracks: {
    type: 'barracks',
    name: 'Barracks',
    category: 'military',
    minAge: 0,
    cost: { timber: 80 },
    maxHp: 420,
    size: 1,
    buildTime: 11,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 2,
    trains: ['scout', 'light_infantry', 'heavy_infantry', 'ranged'],
    specialTechs: ['barracks_drill_1', 'barracks_rifling_2', 'barracks_armor_3'],
    economic: false,
    maxGarrison: 0,
    description: 'Trains Scouts, Infantry, and Ranged units. Researches infantry upgrades.',
  },
  stable: {
    type: 'stable',
    name: 'Stable',
    industrialName: 'Auto Plant',
    category: 'military',
    minAge: 1,
    cost: { timber: 95, metal: 30 },
    maxHp: 440,
    size: 1,
    buildTime: 12,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 2,
    trains: ['light_cavalry', 'cavalry'],
    specialTechs: ['stable_stirrups_1', 'stable_mech_2', 'stable_reactive_3'],
    economic: false,
    maxGarrison: 0,
    description: 'Trains Light & Heavy Cavalry (upgrades to Armored Cars, Light Tanks & MBTs in Industrial+).',
  },
  siege_factory: {
    type: 'siege_factory',
    name: 'Siege Factory',
    category: 'military',
    minAge: 1,
    cost: { timber: 110, metal: 60 },
    maxHp: 460,
    size: 1,
    buildTime: 14,
    borderPush: 1,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 4,
    popBonus: 2,
    trains: ['siege', 'anti_air', 'supply_wagon'],
    specialTechs: ['siege_barrels_1', 'siege_ballistics_2'],
    economic: false,
    maxGarrison: 0,
    description: 'Builds Artillery/Siege, Anti-Air defenses & Supply Wagons. Researches artillery upgrades.',
  },
  tower: {
    type: 'tower',
    name: 'Tower',
    category: 'military',
    minAge: 0,
    cost: { timber: 55, wealth: 15 },
    maxHp: 480,
    size: 1,
    buildTime: 10,
    borderPush: 2,
    attack: 14,
    range: 4.5,
    attackRate: 1.35,
    vision: 6,
    popBonus: 0,
    trains: [],
    specialTechs: ['attrition_1', 'attrition_2', 'attrition_3', 'attrition_4'],
    economic: false,
    maxGarrison: 0,
    description: 'Defensive tower. Upgrades enemy territory Attrition damage.',
  },
  fort: {
    type: 'fort',
    name: 'Fort',
    category: 'military',
    minAge: 1,
    cost: { timber: 130, metal: 80 },
    maxHp: 1150,
    size: 2,
    buildTime: 18,
    borderPush: 3,
    attack: 22,
    range: 5.5,
    attackRate: 1.25,
    vision: 7,
    popBonus: 4,
    trains: ['general', 'spy'],
    specialTechs: ['fortification_1', 'bombardment_2', 'strategic_reserves_3', 'strategy_1', 'strategy_2'],
    economic: false,
    maxGarrison: 8,
    description: 'Heavy garrisonable stronghold protecting borders. Trains Generals & Spies.',
  },
  dock: {
    type: 'dock',
    name: 'Dock',
    category: 'military',
    minAge: 0,
    cost: { timber: 90, wealth: 30 },
    maxHp: 460,
    size: 1,
    buildTime: 12,
    borderPush: 2,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 6,
    popBonus: 2,
    trains: ['fishing_boat', 'light_ship', 'warship', 'bombard_ship', 'submarine', 'aircraft_carrier', 'transport_ship'],
    specialTechs: ['navigation_1', 'shipwright_2', 'armada_3'],
    economic: true,
    maxGarrison: 0,
    description: 'Coastal port adjacent to water. Trains Fishing Boats, Warships, Submarines, Aircraft Carriers & Transports.',
  },
  airbase: {
    type: 'airbase',
    name: 'Airbase',
    category: 'military',
    minAge: 5,
    cost: { timber: 140, metal: 120, oil: 80 },
    maxHp: 560,
    size: 2,
    buildTime: 18,
    borderPush: 2,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 8,
    popBonus: 2,
    trains: ['fighter', 'bomber', 'helicopter', 'recon_plane'],
    specialTechs: ['air_logistics_1', 'air_fuel_2', 'air_radar_3', 'air_composite_4'],
    economic: false,
    maxGarrison: 4,
    description: 'Hangar for 4 aircraft (+1 with Air Logistics). Builds Fighters, Bombers, Helicopters & Recon Planes.',
  },
  missile_silo: {
    type: 'missile_silo',
    name: 'Missile Silo',
    category: 'military',
    minAge: 6,
    cost: { metal: 220, oil: 180, wealth: 200 },
    maxHp: 680,
    size: 1,
    buildTime: 22,
    borderPush: 2,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 7,
    popBonus: 0,
    trains: [],
    specialTechs: [],
    economic: false,
    maxGarrison: 0,
    description: 'Launches Cruise (200W/100O) or Nuclear (400W/300O/200M) tactical strikes.',
  },
  wonder: {
    type: 'wonder',
    name: 'Grand Wonder',
    category: 'civic',
    minAge: 3,
    cost: { timber: 280, metal: 220, wealth: 260, knowledge: 180 },
    maxHp: 1600,
    size: 2,
    buildTime: 35,
    borderPush: 4,
    attack: 0,
    range: 0,
    attackRate: 0,
    vision: 7,
    popBonus: 6,
    trains: [],
    specialTechs: [],
    economic: true,
    maxGarrison: 0,
    description: 'Hold for 120s to achieve a Wonder Victory (when enabled).',
  },
};

export interface UnitDef {
  type: UnitType;
  name: string;
  ageNames?: Partial<Record<AgeIndex, string>>;
  minAge: AgeIndex;
  cost: PartialResourceBag;
  maxHp: number;
  attack: number;
  range: number; // tiles
  attackRate: number; // seconds
  speed: number; // tiles per second
  vision: number;
  trainTime: number; // seconds at Standard
  popCost: number;
  counters: Partial<Record<UnitType | 'building', number>>; // damage multipliers
  isCombat: boolean;
  isFlying?: boolean;
  isNaval?: boolean;
  canTargetAir?: boolean;
  maxPassengers?: number;
  splashRadius?: number;
  description: string;
}

export const UNITS: Record<UnitType, UnitDef> = {
  citizen: {
    type: 'citizen',
    name: 'Citizen',
    minAge: 0,
    cost: { food: 35 },
    maxHp: 55,
    attack: 3,
    range: 0.7,
    attackRate: 1.5,
    speed: 1.85,
    vision: 4,
    trainTime: 6,
    popCost: 1,
    counters: {},
    isCombat: false,
    description: 'Gathers resources, constructs & repairs buildings.',
  },
  caravan: {
    type: 'caravan',
    name: 'Caravan',
    ageNames: { 0: 'Caravan', 3: 'Trade Wagon', 5: 'Cargo Truck', 6: 'Freight Convoy', 7: 'Logistics Hauler' },
    minAge: 0,
    cost: { food: 10, timber: 30 }, // base, ramps +10F/+5T per built caravan
    maxHp: 90,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 1.65,
    vision: 3.5,
    trainTime: 8,
    popCost: 1,
    counters: {},
    isCombat: false,
    description: 'Loops between cities generating Wealth & painting roads. Plunder: 50W.',
  },
  merchant: {
    type: 'merchant',
    name: 'Merchant',
    minAge: 0,
    cost: { wealth: 50, food: 20 },
    maxHp: 60,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 1.55,
    vision: 4,
    trainTime: 9,
    popCost: 1,
    counters: {},
    isCombat: false,
    description: 'Send to a Rare Resource to trade it for Wealth plus a bonus of that resource. Right-click a Rare Resource to assign.',
  },
  scholar: {
    type: 'scholar',
    name: 'Scholar',
    minAge: 1,
    cost: { food: 40, wealth: 30 },
    maxHp: 45,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 1.5,
    vision: 4,
    trainTime: 9,
    popCost: 1,
    counters: {},
    isCombat: false,
    description: 'Boosts University Knowledge generation (up to 7 per University).',
  },
  scout: {
    type: 'scout',
    name: 'Scout',
    ageNames: { 0: 'Scout', 1: 'Scout', 2: 'Explorer', 3: 'Explorer', 4: 'Ranger', 5: 'Commando', 6: 'Special Forces', 7: 'Recon Drone' },
    minAge: 0,
    cost: { food: 25, timber: 10 },
    maxHp: 65,
    attack: 5,
    range: 0.8,
    attackRate: 1.15,
    speed: 3.0,
    vision: 8,
    trainTime: 5,
    popCost: 1,
    counters: { spy: 2.0 },
    isCombat: true,
    description: 'Fast explorer with scaling sight range across ages. Detects Spies & supports Auto-Explore.',
  },
  light_infantry: {
    type: 'light_infantry',
    name: 'Light Infantry',
    ageNames: { 0: 'Slinger/Club', 1: 'Hoplite', 2: 'Swordsman', 3: 'Musketeer', 4: 'Line Infantry', 5: 'Rifleman', 6: 'Infantry', 7: 'Cyber Guard' },
    minAge: 0,
    cost: { food: 45, timber: 20 },
    maxHp: 110,
    attack: 12,
    range: 0.85,
    attackRate: 1.1,
    speed: 2.05,
    vision: 5,
    trainTime: 7,
    popCost: 1,
    counters: { heavy_infantry: 1.4, ranged: 1.25 },
    isCombat: true,
    description: 'Versatile frontline. Beats Heavy Infantry & Ranged early.',
  },
  heavy_infantry: {
    type: 'heavy_infantry',
    name: 'Heavy Infantry',
    ageNames: { 0: 'Spearman', 1: 'Phalanx', 2: 'Halberdier', 3: 'Pikeman', 4: 'Guard Pike', 5: 'AT Trooper', 6: 'Missile Squad', 7: 'Rail Trooper' },
    minAge: 0,
    cost: { food: 50, metal: 20, timber: 15 },
    maxHp: 145,
    attack: 13,
    range: 0.9,
    attackRate: 1.2,
    speed: 1.78,
    vision: 4.5,
    trainTime: 8,
    popCost: 1,
    counters: { cavalry: 1.9, light_cavalry: 1.6 },
    isCombat: true,
    description: 'Armored anti-Cavalry & anti-Tank specialist.',
  },
  ranged: {
    type: 'ranged',
    name: 'Ranged Foot',
    ageNames: { 0: 'Archer', 1: 'Composite Bow', 2: 'Crossbow', 3: 'Arquebus', 4: 'Sharpshooter', 5: 'Machine Gun', 6: 'Spec Ops', 7: 'Pulse Rifle' },
    minAge: 0,
    cost: { food: 35, timber: 35 },
    maxHp: 82,
    attack: 13,
    range: 4.1,
    attackRate: 1.25,
    speed: 1.95,
    vision: 6,
    trainTime: 7,
    popCost: 1,
    counters: { light_infantry: 1.35, heavy_infantry: 1.4 },
    isCombat: true,
    description: 'Ranged skirmisher. Strong against infantry in formation.',
  },
  light_cavalry: {
    type: 'light_cavalry',
    name: 'Light Cavalry',
    ageNames: { 0: 'Raider', 1: 'Horse Archer', 2: 'Hussar', 3: 'Dragoon', 4: 'Carbineer', 5: 'Armored Car', 6: 'Light Tank', 7: 'Recon Mech' },
    minAge: 1,
    cost: { food: 50, timber: 25, metal: 20 },
    maxHp: 135,
    attack: 14,
    range: 2.8,
    attackRate: 1.05,
    speed: 3.25,
    vision: 6.5,
    trainTime: 8,
    popCost: 1,
    counters: { ranged: 1.85, siege: 1.9, caravan: 2.0, scout: 1.5 },
    isCombat: true,
    description: 'Fast mobile flanker & skirmisher; upgrades to Armored Car, Light Tank & Recon Mech.',
  },
  cavalry: {
    type: 'cavalry',
    name: 'Heavy Cavalry',
    ageNames: { 0: 'Heavy Cavalry', 1: 'Heavy Cavalry', 2: 'Knight', 3: 'Cuirassier', 4: 'Lancer', 5: 'Tank', 6: 'Main Battle Tank', 7: 'Hover Tank' },
    minAge: 1,
    cost: { food: 65, metal: 45 },
    maxHp: 195,
    attack: 19,
    range: 1.1,
    attackRate: 1.15,
    speed: 2.7,
    vision: 5.5,
    trainTime: 10,
    popCost: 2,
    counters: { ranged: 1.7, siege: 1.8, caravan: 1.8, light_infantry: 1.25 },
    isCombat: true,
    description: 'Armored shock unit; becomes Tank, Main Battle Tank & Hover Tank in Industrial+.',
  },
  siege: {
    type: 'siege',
    name: 'Artillery',
    ageNames: { 1: 'Catapult', 2: 'Trebuchet', 3: 'Cannon', 4: 'Field Gun', 5: 'Howitzer', 6: 'Rocket Art.', 7: 'Ion Cannon' },
    minAge: 1,
    cost: { timber: 75, metal: 65 },
    maxHp: 120,
    attack: 34,
    range: 5.6,
    attackRate: 2.5,
    speed: 1.25,
    vision: 6.5,
    trainTime: 13,
    popCost: 2,
    counters: { building: 2.8, light_ship: 1.6, warship: 1.6, bombard_ship: 1.6, submarine: 1.6, transport_ship: 1.6, fishing_boat: 1.6, aircraft_carrier: 1.6 },
    isCombat: true,
    splashRadius: 1.1,
    description: 'Long-range building & fortification breaker.',
  },
  supply_wagon: {
    type: 'supply_wagon',
    name: 'Supply Wagon',
    ageNames: { 2: 'Supply Wagon', 5: 'Supply Truck', 6: 'Logistics Van' },
    minAge: 2,
    cost: { timber: 65, food: 40 },
    maxHp: 130,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 1.7,
    vision: 5,
    trainTime: 10,
    popCost: 1,
    counters: {},
    isCombat: false,
    description: 'Negates enemy territory attrition within a 4.5-tile radius.',
  },
  general: {
    type: 'general',
    name: 'General',
    ageNames: { 0: 'General', 1: 'General', 2: 'General', 3: 'Field Marshal', 4: 'Brigadier', 5: 'Commander', 6: 'General', 7: 'Tactical AI' },
    minAge: 2,
    cost: { food: 70, wealth: 90, knowledge: 30 },
    maxHp: 210,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 2.35,
    vision: 7.5,
    trainTime: 12,
    popCost: 1,
    counters: {},
    isCombat: false,
    description: 'Command officer. Grants +15% attack, defense & speed aura to friendly military units within 5 tiles.',
  },
  spy: {
    type: 'spy',
    name: 'Spy',
    ageNames: { 0: 'Spy', 1: 'Spy', 2: 'Spy', 3: 'Informer', 4: 'Secret Agent', 5: 'Saboteur', 6: 'Operative', 7: 'Cyber Ghost' },
    minAge: 2,
    cost: { food: 45, wealth: 85, knowledge: 25 },
    maxHp: 95,
    attack: 22,
    range: 1.2,
    attackRate: 1.4,
    speed: 2.95,
    vision: 10,
    trainTime: 10,
    popCost: 1,
    counters: { general: 2.5, spy: 2.2, siege: 1.8, building: 2.4 },
    isCombat: true,
    description: 'Stealth infiltrator with wide sight range. Invisible until close; sabotages buildings & eliminates Spies/Generals.',
  },
  anti_air: {
    type: 'anti_air',
    name: 'Anti-Air',
    ageNames: { 5: 'Flak Gun', 6: 'AA Gun', 7: 'SAM Launcher' },
    minAge: 5,
    cost: { metal: 75, oil: 35, wealth: 30 },
    maxHp: 135,
    attack: 28,
    range: 6.2,
    attackRate: 0.9,
    speed: 1.65,
    vision: 8.5,
    trainTime: 10,
    popCost: 2,
    counters: { fighter: 2.2, bomber: 2.6, helicopter: 2.2, recon_plane: 2.0 },
    isCombat: true,
    canTargetAir: true,
    description: 'Mobile ground-to-air defense that intercepts Fighters, Bombers & Helicopters.',
  },
  fighter: {
    type: 'fighter',
    name: 'Fighter',
    ageNames: { 5: 'Biplane', 6: 'Jet Fighter', 7: 'Stealth Jet' },
    minAge: 5,
    cost: { metal: 90, oil: 70 },
    maxHp: 150,
    attack: 38,
    range: 2.5,
    attackRate: 1.0,
    speed: 5.2,
    vision: 9,
    trainTime: 12,
    popCost: 2,
    counters: { fighter: 1.9, bomber: 2.4, helicopter: 1.8, recon_plane: 2.2 },
    isCombat: true,
    isFlying: true,
    canTargetAir: true,
    description: 'Air superiority interceptor. Dogfights enemy aircraft, escorts friendly Bombers & strafes ground.',
  },
  bomber: {
    type: 'bomber',
    name: 'Bomber',
    ageNames: { 5: 'Bomber', 6: 'Heavy Bomber', 7: 'Orbital Wing' },
    minAge: 5,
    cost: { metal: 120, oil: 100 },
    maxHp: 185,
    attack: 72,
    range: 1.8,
    attackRate: 1.0,
    speed: 3.9,
    vision: 8,
    trainTime: 15,
    popCost: 2,
    counters: { building: 2.2, siege: 1.6, heavy_infantry: 1.4, light_infantry: 1.4 },
    isCombat: true,
    isFlying: true,
    splashRadius: 2.0,
    description: 'Heavy strategic bomber. Flies carpet-bombing runs vs buildings & formations, then RTBs to rearm.',
  },
  helicopter: {
    type: 'helicopter',
    name: 'Attack Helicopter',
    ageNames: { 6: 'Attack Helicopter', 7: 'Stealth Gunship' },
    minAge: 6,
    cost: { metal: 95, oil: 75, wealth: 50 },
    maxHp: 210,
    attack: 30,
    range: 5.0,
    attackRate: 1.0,
    speed: 3.9,
    vision: 8.5,
    trainTime: 11,
    popCost: 2,
    counters: { cavalry: 1.9, light_cavalry: 1.7, heavy_infantry: 1.5, light_infantry: 1.4, siege: 1.8 },
    isCombat: true,
    isFlying: true,
    canTargetAir: true,
    description: 'Hovering gunship — no runway or fuel return needed. Shreds armor & infantry.',
  },
  recon_plane: {
    type: 'recon_plane',
    name: 'Recon Plane',
    ageNames: { 5: 'Recon Biplane', 6: 'Spy Plane', 7: 'Recon Drone' },
    minAge: 5,
    cost: { metal: 55, oil: 45, wealth: 35 },
    maxHp: 130,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 5.6,
    vision: 13,
    trainTime: 8,
    popCost: 1,
    counters: {},
    isCombat: false,
    isFlying: true,
    description: 'Unarmed long-range reconnaissance aircraft. Huge sight radius & detects stealthed units/subs.',
  },
  fishing_boat: {
    type: 'fishing_boat',
    name: 'Fishing Boat',
    ageNames: { 0: 'Fishing Boat', 2: 'Fishing Ketch', 4: 'Trawler', 6: 'Factory Trawler' },
    minAge: 0,
    cost: { timber: 55 },
    maxHp: 90,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 2.1,
    vision: 6,
    trainTime: 8,
    popCost: 1,
    counters: {},
    isCombat: false,
    isNaval: true,
    description: 'Gathers Food from Fish schools and Food + Wealth from Whales.',
  },
  light_ship: {
    type: 'light_ship',
    name: 'Light Ship',
    ageNames: { 0: 'Bark', 1: 'Dromon', 2: 'Caravel', 3: 'Corvette', 4: 'Sloop', 5: 'Destroyer', 6: 'Cruiser', 7: 'Missile Cruiser' },
    minAge: 0,
    cost: { timber: 65, wealth: 20 },
    maxHp: 175,
    attack: 18,
    range: 4.6,
    attackRate: 1.15,
    speed: 2.75,
    vision: 8.5,
    trainTime: 9,
    popCost: 1,
    counters: { submarine: 1.9, transport_ship: 1.6, fishing_boat: 1.5, light_ship: 1.2, fighter: 1.35, bomber: 1.5, helicopter: 1.4, recon_plane: 1.5 },
    isCombat: true,
    isNaval: true,
    canTargetAir: true,
    description: 'Fast coastal raider, anti-air escort & submarine hunter.',
  },
  warship: {
    type: 'warship',
    name: 'Heavy Ship',
    ageNames: { 0: 'Galley', 1: 'Trireme', 2: 'Carrack', 3: 'Frigate', 4: 'Man-of-War', 5: 'Ironclad', 6: 'Heavy Cruiser', 7: 'Aegis Destroyer' },
    minAge: 0,
    cost: { timber: 85, metal: 35, wealth: 30 },
    maxHp: 280,
    attack: 28,
    range: 5.2,
    attackRate: 1.55,
    speed: 2.15,
    vision: 7,
    trainTime: 12,
    popCost: 2,
    counters: { light_ship: 1.4, building: 1.6, transport_ship: 1.5, fighter: 1.15, bomber: 1.25, helicopter: 1.2 },
    isCombat: true,
    isNaval: true,
    canTargetAir: true,
    splashRadius: 0.7,
    description: 'Armored ocean warship with heavy broadsides & fleet anti-air defense.',
  },
  bombard_ship: {
    type: 'bombard_ship',
    name: 'Battleship',
    ageNames: { 2: 'Bomb Vessel', 3: 'Bomb Ketch', 4: 'Mortar Ship', 5: 'Dreadnought', 6: 'Battleship', 7: 'Adv. Battleship' },
    minAge: 2,
    cost: { timber: 110, metal: 85, wealth: 55 },
    maxHp: 380,
    attack: 48,
    range: 7.5,
    attackRate: 2.35,
    speed: 1.65,
    vision: 8,
    trainTime: 15,
    popCost: 3,
    counters: { building: 2.6, warship: 1.35, light_ship: 1.4, fighter: 1.25, bomber: 1.4, helicopter: 1.3 },
    isCombat: true,
    isNaval: true,
    canTargetAir: true,
    splashRadius: 1.3,
    description: 'Long-range siege vessel with heavy AA batteries. Devastates coastal forts, cities & fleets.',
  },
  submarine: {
    type: 'submarine',
    name: 'Submarine',
    ageNames: { 5: 'Submarine', 6: 'Attack Sub', 7: 'Nuclear Sub' },
    minAge: 5,
    cost: { metal: 115, oil: 75, wealth: 45 },
    maxHp: 195,
    attack: 48,
    range: 4.8,
    attackRate: 1.9,
    speed: 2.35,
    vision: 7.5,
    trainTime: 13,
    popCost: 2,
    counters: { warship: 2.0, bombard_ship: 2.2, aircraft_carrier: 2.0, transport_ship: 2.0 },
    isCombat: true,
    isNaval: true,
    description: 'Stealthed torpedo specialist. Heavy damage against Warships, Battleships, Carriers & Transports; revealed by Light Ships, Aircraft & Towers.',
  },
  aircraft_carrier: {
    type: 'aircraft_carrier',
    name: 'Aircraft Carrier',
    ageNames: { 6: 'Aircraft Carrier', 7: 'Supercarrier' },
    minAge: 6,
    cost: { metal: 180, oil: 140, wealth: 120 },
    maxHp: 680,
    attack: 16,
    range: 5.5,
    attackRate: 1.5,
    speed: 1.8,
    vision: 9.5,
    trainTime: 18,
    popCost: 3,
    counters: { fighter: 1.6, bomber: 1.8, helicopter: 1.5, recon_plane: 1.6 },
    isCombat: true,
    isNaval: true,
    canTargetAir: true,
    description: 'Mobile sea Airbase (+3 hangar slots). Deploys Fighters, Bombers & Recon, and rearms/repairs aircraft at sea.',
  },
  transport_ship: {
    type: 'transport_ship',
    name: 'Transport Ship',
    ageNames: { 0: 'Raft', 1: 'Barge', 2: 'Cog', 3: 'Galleon', 4: 'Clipper', 5: 'Steamship', 6: 'Landing Craft', 7: 'Amphib Carrier' },
    minAge: 0,
    cost: { timber: 70, wealth: 20 },
    maxHp: 210,
    attack: 0,
    range: 0,
    attackRate: 0,
    speed: 2.0,
    vision: 6,
    trainTime: 10,
    popCost: 1,
    counters: {},
    isCombat: false,
    isNaval: true,
    maxPassengers: 6,
    description: 'Carries up to 6 land units across ocean straits. Unload near any shore.',
  },
};

export interface LibraryTechDef {
  track: Exclude<LibraryTrack, 'age'>;
  name: string;
  description: string;
  levels: {
    level: number;
    name: string;
    cost: PartialResourceBag;
    duration: number;
    summary: string;
  }[];
}

export const LIBRARY_TRACKS: Record<Exclude<LibraryTrack, 'age'>, LibraryTechDef> = {
  military: {
    track: 'military',
    name: 'Military',
    description: 'Increases pop cap, combat damage & unit armor.',
    levels: [
      { level: 1, name: 'Tactics', cost: { food: 60, timber: 40 }, duration: 12, summary: 'Pop cap 50, +8% attack' },
      { level: 2, name: 'Drills', cost: { food: 90, metal: 50 }, duration: 15, summary: 'Pop cap 75, +10% attack' },
      { level: 3, name: 'Conscription', cost: { food: 130, metal: 80 }, duration: 18, summary: 'Pop cap 100, +10% HP' },
      { level: 4, name: 'Standing Army', cost: { food: 180, knowledge: 100 }, duration: 20, summary: 'Pop cap 125, +12% attack' },
      { level: 5, name: 'Total War', cost: { metal: 180, knowledge: 180 }, duration: 24, summary: 'Pop cap 150, +12% HP' },
      { level: 6, name: 'Blitz Doctrine', cost: { oil: 160, knowledge: 260 }, duration: 28, summary: 'Pop cap 175, +15% attack' },
      { level: 7, name: 'Global Command', cost: { oil: 260, knowledge: 380 }, duration: 32, summary: 'Pop cap 200, +15% HP & atk' },
    ],
  },
  civic: {
    track: 'civic',
    name: 'Civic',
    description: 'Expands borders, city cap, and building durability.',
    levels: [
      { level: 1, name: 'City State', cost: { food: 50, timber: 50 }, duration: 12, summary: '+1 Border push, +10% bldg HP' },
      { level: 2, name: 'Empire', cost: { food: 80, timber: 90 }, duration: 15, summary: '+1 Border push, +10% bldg HP' },
      { level: 3, name: 'Feudalism', cost: { timber: 120, knowledge: 90 }, duration: 18, summary: '+1 Border push, +15% bldg HP' },
      { level: 4, name: 'Nationhood', cost: { timber: 160, knowledge: 150 }, duration: 20, summary: '+2 Border push, +10% city rate' },
      { level: 5, name: 'Constitution', cost: { wealth: 200, knowledge: 200 }, duration: 24, summary: '+2 Border push, +15% bldg HP' },
      { level: 6, name: 'Federalism', cost: { wealth: 300, knowledge: 280 }, duration: 28, summary: '+2 Border push, +15% city rate' },
      { level: 7, name: 'Utopia', cost: { wealth: 400, knowledge: 400 }, duration: 32, summary: '+3 Border push, +20% bldg HP' },
    ],
  },
  commerce: {
    track: 'commerce',
    name: 'Commerce',
    description: 'Increases Caravan cap, trade income, and gather speed.',
    levels: [
      { level: 1, name: 'Barter', cost: { food: 50, wealth: 30 }, duration: 12, summary: '+1 Caravan cap, +10% gather' },
      { level: 2, name: 'Coinage', cost: { timber: 80, wealth: 60 }, duration: 15, summary: '+1 Caravan cap, +15% trade' },
      { level: 3, name: 'Trade Routes', cost: { wealth: 110, knowledge: 80 }, duration: 18, summary: '+1 Caravan cap, allied routes' },
      { level: 4, name: 'Mercantilism', cost: { wealth: 160, knowledge: 140 }, duration: 20, summary: '+1 Caravan cap, +15% gather' },
      { level: 5, name: 'Banking', cost: { wealth: 230, knowledge: 200 }, duration: 24, summary: '+1 Caravan cap, +20% trade' },
      { level: 6, name: 'Global Trade', cost: { wealth: 320, knowledge: 290 }, duration: 28, summary: '+1 Caravan cap, +20% gather' },
      { level: 7, name: 'Free Markets', cost: { wealth: 450, knowledge: 420 }, duration: 32, summary: '+1 Caravan cap, +25% trade' },
    ],
  },
  science: {
    track: 'science',
    name: 'Science',
    description: 'Accelerates research, Knowledge gain, and vision.',
    levels: [
      { level: 1, name: 'Writing', cost: { food: 60, timber: 40 }, duration: 12, summary: '+15% Knowledge, +10% research' },
      { level: 2, name: 'Mathematics', cost: { food: 90, knowledge: 70 }, duration: 15, summary: '+15% Knowledge, +1 LOS' },
      { level: 3, name: 'Chemistry', cost: { metal: 100, knowledge: 120 }, duration: 18, summary: '+20% Knowledge, +10% research' },
      { level: 4, name: 'Physics', cost: { metal: 140, knowledge: 180 }, duration: 20, summary: '+20% Knowledge, +10% range' },
      { level: 5, name: 'Electricity', cost: { oil: 120, knowledge: 240 }, duration: 24, summary: '+25% Knowledge, +15% research' },
      { level: 6, name: 'Computing', cost: { oil: 200, knowledge: 340 }, duration: 28, summary: '+25% Knowledge, +15% research' },
      { level: 7, name: 'Quantum Net', cost: { oil: 300, knowledge: 460 }, duration: 32, summary: '+35% Knowledge, +20% research' },
    ],
  },
};

export interface SpecialTechDef {
  id: string;
  building: BuildingType;
  name: string;
  cost: PartialResourceBag;
  duration: number;
  requires?: string;
  minAge: AgeIndex;
  summary: string;
}

export const SPECIAL_TECHS: Record<string, SpecialTechDef> = {
  // Granary
  agronomics_1: { id: 'agronomics_1', building: 'granary', name: 'Crop Rotation', cost: { food: 60, timber: 40 }, duration: 12, minAge: 1, summary: '+25% Farm Food' },
  agronomics_2: { id: 'agronomics_2', building: 'granary', name: 'Irrigation', cost: { food: 110, wealth: 60 }, duration: 15, requires: 'agronomics_1', minAge: 2, summary: '+35% Farm Food' },
  agronomics_3: { id: 'agronomics_3', building: 'granary', name: 'Agri-Science', cost: { knowledge: 160, oil: 80 }, duration: 18, requires: 'agronomics_2', minAge: 5, summary: '+50% Farm Food' },
  healthcare_1: { id: 'healthcare_1', building: 'granary', name: 'Herbalism', cost: { food: 60, wealth: 40 }, duration: 12, minAge: 1, summary: '+15% train, +1 LOS, faster heal' },
  healthcare_2: { id: 'healthcare_2', building: 'granary', name: 'Medicine', cost: { knowledge: 120, wealth: 80 }, duration: 16, requires: 'healthcare_1', minAge: 3, summary: '+20% train, +1 LOS, faster heal' },
  healthcare_3: { id: 'healthcare_3', building: 'granary', name: 'Antibiotics', cost: { knowledge: 220, oil: 100 }, duration: 20, requires: 'healthcare_2', minAge: 5, summary: '+25% train, +2 LOS, rapid heal' },
  // Temple
  religion_1: { id: 'religion_1', building: 'temple', name: 'Monotheism', cost: { wealth: 70, food: 50 }, duration: 14, minAge: 0, summary: '+2 border, +1 City range, +40% City HP' },
  religion_2: { id: 'religion_2', building: 'temple', name: 'Reformation', cost: { wealth: 140, knowledge: 110 }, duration: 18, requires: 'religion_1', minAge: 2, summary: '+3 border, +1 City range, +40% City HP' },
  religion_3: { id: 'religion_3', building: 'temple', name: 'World Faith', cost: { wealth: 240, knowledge: 200 }, duration: 22, requires: 'religion_2', minAge: 4, summary: '+4 border, +2 City range, +45% City HP' },
  taxation_1: { id: 'taxation_1', building: 'temple', name: 'Tithes (50%)', cost: { timber: 50, food: 40 }, duration: 10, minAge: 0, summary: '50% Wealth from territory %' },
  taxation_2: { id: 'taxation_2', building: 'temple', name: 'Taxation (100%)', cost: { wealth: 90, knowledge: 60 }, duration: 14, requires: 'taxation_1', minAge: 1, summary: '100% Wealth from territory %' },
  taxation_3: { id: 'taxation_3', building: 'temple', name: 'Imperial Tax (200%)', cost: { wealth: 180, knowledge: 140 }, duration: 18, requires: 'taxation_2', minAge: 3, summary: '200% Wealth from territory %' },
  taxation_4: { id: 'taxation_4', building: 'temple', name: 'Global Treasury (300%)', cost: { wealth: 320, knowledge: 260 }, duration: 22, requires: 'taxation_3', minAge: 5, summary: '300% Wealth from territory %' },
  // Lumber Mill
  sawmill_1: { id: 'sawmill_1', building: 'lumber_mill', name: 'Water Saw', cost: { timber: 80, metal: 40 }, duration: 12, minAge: 2, summary: '+25% Timber income' },
  sawmill_2: { id: 'sawmill_2', building: 'lumber_mill', name: 'Steam Mill', cost: { metal: 120, oil: 60 }, duration: 16, requires: 'sawmill_1', minAge: 5, summary: '+35% Timber income' },
  sawmill_3: { id: 'sawmill_3', building: 'lumber_mill', name: 'Papermill', cost: { metal: 180, oil: 110, knowledge: 140 }, duration: 18, requires: 'sawmill_2', minAge: 6, summary: '+50% Timber income' },
  construction_1: { id: 'construction_1', building: 'lumber_mill', name: 'Masonry', cost: { timber: 90, metal: 50 }, duration: 14, minAge: 2, summary: '+25% Building HP' },
  construction_2: { id: 'construction_2', building: 'lumber_mill', name: 'Reinforced Steel', cost: { metal: 160, oil: 80 }, duration: 18, requires: 'construction_1', minAge: 5, summary: '+35% Building HP' },
  construction_3: { id: 'construction_3', building: 'lumber_mill', name: 'Engineering', cost: { metal: 220, oil: 140, knowledge: 160 }, duration: 20, requires: 'construction_2', minAge: 6, summary: '+45% Building HP' },
  // Smelter
  forging_1: { id: 'forging_1', building: 'smelter', name: 'Blast Furnace', cost: { timber: 80, metal: 60 }, duration: 12, minAge: 2, summary: '+25% Metal income' },
  forging_2: { id: 'forging_2', building: 'smelter', name: 'Bessemer Process', cost: { metal: 140, oil: 80 }, duration: 16, requires: 'forging_1', minAge: 5, summary: '+35% Metal income' },
  forging_3: { id: 'forging_3', building: 'smelter', name: 'Steel', cost: { metal: 200, oil: 120, knowledge: 150 }, duration: 18, requires: 'forging_2', minAge: 6, summary: '+50% Metal income' },
  supply_1: { id: 'supply_1', building: 'smelter', name: 'Field Rations', cost: { food: 100, metal: 60 }, duration: 14, minAge: 2, summary: '+35% Supply Wagon radius' },
  supply_2: { id: 'supply_2', building: 'smelter', name: 'Air Logistics', cost: { oil: 120, knowledge: 140 }, duration: 18, requires: 'supply_1', minAge: 5, summary: '-50% attrition taken' },
  supply_3: { id: 'supply_3', building: 'smelter', name: 'Logistics', cost: { oil: 180, knowledge: 220 }, duration: 20, requires: 'supply_2', minAge: 6, summary: '-75% attrition taken' },
  // Refinery
  cracking_1: { id: 'cracking_1', building: 'refinery', name: 'Thermal Cracking', cost: { metal: 130, oil: 100 }, duration: 15, minAge: 5, summary: '+30% Oil output' },
  cracking_2: { id: 'cracking_2', building: 'refinery', name: 'Catalytic Flow', cost: { oil: 180, knowledge: 180 }, duration: 18, requires: 'cracking_1', minAge: 6, summary: '+40% Oil output' },
  // University (classic Rise of Nations Knowledge track)
  literacy_1: { id: 'literacy_1', building: 'university', name: 'Literacy', cost: { food: 80, wealth: 60 }, duration: 12, minAge: 1, summary: '+25% Knowledge output' },
  printing_press_2: { id: 'printing_press_2', building: 'university', name: 'Printing Press', cost: { timber: 120, wealth: 100 }, duration: 15, requires: 'literacy_1', minAge: 2, summary: '+30% Knowledge output' },
  scientific_method_3: { id: 'scientific_method_3', building: 'university', name: 'Scientific Method', cost: { wealth: 160, knowledge: 140 }, duration: 18, requires: 'printing_press_2', minAge: 4, summary: '+35% Knowledge output' },
  institutional_4: { id: 'institutional_4', building: 'university', name: 'Institutional Research', cost: { oil: 120, knowledge: 220 }, duration: 20, requires: 'scientific_method_3', minAge: 5, summary: '+45% Knowledge output' },
  supercomputers_5: { id: 'supercomputers_5', building: 'university', name: 'Supercomputers', cost: { oil: 220, knowledge: 340 }, duration: 22, requires: 'institutional_4', minAge: 7, summary: '+60% Knowledge output' },
  // Tower (Attrition / Patriotism)
  attrition_1: { id: 'attrition_1', building: 'tower', name: 'Scorched Earth', cost: { timber: 70, wealth: 50 }, duration: 12, minAge: 0, summary: '+50% enemy attrition dmg' },
  attrition_2: { id: 'attrition_2', building: 'tower', name: 'Total Defense', cost: { metal: 120, knowledge: 120 }, duration: 16, requires: 'attrition_1', minAge: 3, summary: '+100% enemy attrition dmg' },
  attrition_3: { id: 'attrition_3', building: 'tower', name: 'Patriotism', cost: { wealth: 160, knowledge: 160 }, duration: 18, requires: 'attrition_2', minAge: 4, summary: '+150% enemy attrition dmg' },
  attrition_4: { id: 'attrition_4', building: 'tower', name: 'Nationalism', cost: { oil: 140, knowledge: 240 }, duration: 20, requires: 'attrition_3', minAge: 6, summary: '+220% enemy attrition dmg' },
  // Fort (Fortification & Strategy)
  fortification_1: { id: 'fortification_1', building: 'fort', name: 'Fortification', cost: { timber: 100, metal: 80 }, duration: 14, minAge: 1, summary: '+35% Fort & Tower HP' },
  bombardment_2: { id: 'bombardment_2', building: 'fort', name: 'Bombardment', cost: { metal: 150, wealth: 110 }, duration: 16, requires: 'fortification_1', minAge: 3, summary: '+30% Fort attack dmg' },
  strategic_reserves_3: { id: 'strategic_reserves_3', building: 'fort', name: 'Strategic Reserves', cost: { oil: 130, metal: 180 }, duration: 18, requires: 'bombardment_2', minAge: 5, summary: '+45% Fort & Tower HP' },
  strategy_1: { id: 'strategy_1', building: 'fort', name: 'Tactics', cost: { wealth: 110, knowledge: 90 }, duration: 14, minAge: 2, summary: '+1 Fort & Tower range' },
  strategy_2: { id: 'strategy_2', building: 'fort', name: 'Operations', cost: { oil: 110, knowledge: 180 }, duration: 18, requires: 'strategy_1', minAge: 5, summary: '+1 Fort & Tower range' },
  // Dock (Naval upgrades)
  navigation_1: { id: 'navigation_1', building: 'dock', name: 'Compass', cost: { timber: 80, wealth: 60 }, duration: 12, minAge: 1, summary: '+20% Ship HP & speed' },
  shipwright_2: { id: 'shipwright_2', building: 'dock', name: 'Drydock', cost: { timber: 140, metal: 100 }, duration: 15, requires: 'navigation_1', minAge: 3, summary: '+30% Ship HP & attack' },
  armada_3: { id: 'armada_3', building: 'dock', name: 'Steam Turbines', cost: { metal: 180, oil: 120 }, duration: 18, requires: 'shipwright_2', minAge: 5, summary: '+35% Ship HP, speed & atk' },
  // Barracks (Infantry & Ranged upgrades)
  barracks_drill_1: { id: 'barracks_drill_1', building: 'barracks', name: 'Infantry Drill', cost: { food: 90, timber: 70 }, duration: 12, minAge: 1, summary: '+15% Infantry & Ranged HP & attack' },
  barracks_rifling_2: { id: 'barracks_rifling_2', building: 'barracks', name: 'Rifling', cost: { metal: 130, wealth: 100 }, duration: 15, requires: 'barracks_drill_1', minAge: 3, summary: '+20% Infantry & Ranged attack' },
  barracks_armor_3: { id: 'barracks_armor_3', building: 'barracks', name: 'Body Armor', cost: { metal: 180, oil: 110 }, duration: 18, requires: 'barracks_rifling_2', minAge: 5, summary: '+25% Infantry & Ranged HP' },
  // Stable / Auto Plant (Cavalry & Armor upgrades)
  stable_stirrups_1: { id: 'stable_stirrups_1', building: 'stable', name: 'Stirrups', cost: { food: 95, metal: 65 }, duration: 12, minAge: 1, summary: '+15% Cavalry/Tank HP & +12% speed' },
  stable_mech_2: { id: 'stable_mech_2', building: 'stable', name: 'Mechanized Armor', cost: { metal: 150, oil: 80 }, duration: 16, requires: 'stable_stirrups_1', minAge: 5, summary: '+20% Cavalry/Tank HP & atk, +10% speed' },
  stable_reactive_3: { id: 'stable_reactive_3', building: 'stable', name: 'Reactive Plating', cost: { metal: 210, oil: 140 }, duration: 18, requires: 'stable_mech_2', minAge: 6, summary: '+25% Cavalry/Tank HP & +15% attack' },
  // Market (classic Rise of Nations trade track)
  market_barter_1: { id: 'market_barter_1', building: 'market', name: 'Barter', cost: { food: 60, wealth: 40 }, duration: 12, minAge: 1, summary: '+25% Caravan income, +15% Caravan speed' },
  market_coinage_2: { id: 'market_coinage_2', building: 'market', name: 'Coinage', cost: { timber: 90, wealth: 70 }, duration: 15, requires: 'market_barter_1', minAge: 2, summary: '15% tighter Market spread, +1 Caravan cap, +25% Merchant income' },
  market_banking_3: { id: 'market_banking_3', building: 'market', name: 'Banking', cost: { wealth: 170, knowledge: 130 }, duration: 18, requires: 'market_coinage_2', minAge: 4, summary: '+35% Caravan income, +50% Caravan HP, faster price recovery' },
  market_globalization_4: { id: 'market_globalization_4', building: 'market', name: 'Globalization', cost: { wealth: 280, knowledge: 240, oil: 100 }, duration: 22, requires: 'market_banking_3', minAge: 5, summary: '+50% Caravan income, +25% Caravan speed, 30% tighter Market spread' },
  // Siege Factory (Artillery & Anti-Air upgrades)
  siege_barrels_1: { id: 'siege_barrels_1', building: 'siege_factory', name: 'Rifled Barrels', cost: { timber: 110, metal: 110 }, duration: 14, minAge: 2, summary: '+20% Siege & AA damage, +0.8 range' },
  siege_ballistics_2: { id: 'siege_ballistics_2', building: 'siege_factory', name: 'Ballistics', cost: { metal: 170, oil: 110, knowledge: 100 }, duration: 18, requires: 'siege_barrels_1', minAge: 5, summary: '+25% Siege & AA damage, +1.0 range' },
  // Airbase
  air_logistics_1: { id: 'air_logistics_1', building: 'airbase', name: 'Air Logistics', cost: { metal: 100, oil: 80, wealth: 80 }, duration: 14, minAge: 5, summary: '-30% rearm time, +1 Hangar slot per Airbase' },
  air_fuel_2: { id: 'air_fuel_2', building: 'airbase', name: 'Drop Tanks', cost: { oil: 140, wealth: 100 }, duration: 16, requires: 'air_logistics_1', minAge: 5, summary: '+40% sortie fuel, +15% aircraft speed' },
  air_radar_3: { id: 'air_radar_3', building: 'airbase', name: 'Airborne Radar', cost: { knowledge: 180, metal: 120, oil: 100 }, duration: 18, requires: 'air_fuel_2', minAge: 6, summary: '+3 Airbase & aircraft sight, stealth detection' },
  air_composite_4: { id: 'air_composite_4', building: 'airbase', name: 'Composite Airframes', cost: { metal: 220, oil: 160, knowledge: 200 }, duration: 20, requires: 'air_radar_3', minAge: 7, summary: '+25% aircraft HP, +15% aircraft attack' },
};

export function getUnitVision(type: UnitType, age: AgeIndex): number {
  const base = UNITS[type]?.vision ?? 4;
  if (type === 'scout') return base + age * 0.75;
  return base;
}

export const FUTURE_TECH_COST: PartialResourceBag = { knowledge: 600, oil: 250, wealth: 300 };
export const FUTURE_TECH_MAX_LEVEL = 10;
export const FUTURE_TECH_COST_EXP = 1.6;
export const FUTURE_TECH_GATHER_BONUS_PER_LEVEL = 0.05; // +5% all resource gather & knowledge rate per level
export const FUTURE_TECH_COMBAT_BONUS_PER_LEVEL = 0.03; // +3% military unit HP & attack per level

export function getFutureTechCost(currentLevel: number): PartialResourceBag {
  const lvl = Math.max(0, Math.floor(currentLevel));
  const mult = Math.pow(FUTURE_TECH_COST_EXP, lvl);
  const out: PartialResourceBag = {};
  for (const [k, v] of Object.entries(FUTURE_TECH_COST)) {
    if (v && v > 0) out[k as ResourceId] = Math.round(v * mult);
  }
  return out;
}
export const CRUISE_MISSILE_COST: PartialResourceBag = { wealth: 200, oil: 100, metal: 80 };
export const NUKE_MISSILE_COST: PartialResourceBag = { wealth: 400, oil: 300, metal: 200 };

export const BASE_MARKET_PRICES: Record<TradeResourceId, { buy: number; sell: number }> = {
  food: { buy: 100, sell: 65 },
  timber: { buy: 105, sell: 68 },
  metal: { buy: 135, sell: 88 },
  oil: { buy: 175, sell: 115 },
};

export const STARTING_RESOURCES: Record<ResourceId, number> = {
  food: 180,
  timber: 180,
  metal: 50,
  oil: 0,
  wealth: 100,
  knowledge: 40,
};

export function getCaravanCost(caravansBuilt: number): PartialResourceBag {
  return {
    food: 10 + caravansBuilt * 10,
    timber: 30 + caravansBuilt * 5,
  };
}

export function getDistanceMultiplier(distTiles: number): number {
  if (distTiles < 8) return 1.0;
  if (distTiles < 14) return 1.3;
  if (distTiles < 20) return 1.6;
  if (distTiles < 26) return 1.8;
  return 2.0;
}

// ===== Deterministic maps, authored on a 36x24 layout and scaled to world size =====
function idx(x: number, y: number): number {
  return y * MAP_WIDTH + x;
}

function mapLayoutPoint(x: number, y: number): Vec2 {
  return {
    x: Math.round(x * (MAP_WIDTH - 1) / (MAP_LAYOUT_WIDTH - 1)),
    y: Math.round(y * (MAP_HEIGHT - 1) / (MAP_LAYOUT_HEIGHT - 1)),
  };
}

function setActualTile(tiles: TerrainType[], x: number, y: number, t: TerrainType) {
  if (x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT) {
    tiles[idx(x, y)] = t;
  }
}

function setTile(tiles: TerrainType[], x: number, y: number, t: TerrainType) {
  const point = mapLayoutPoint(x, y);
  setActualTile(tiles, point.x, point.y, t);
}

function fillLayoutRect(tiles: TerrainType[], x0: number, y0: number, x1: number, y1: number, type: TerrainType) {
  const topLeft = mapLayoutPoint(x0, y0);
  const bottomRight = mapLayoutPoint(x1, y1);
  for (let y = topLeft.y; y <= bottomRight.y; y++) {
    for (let x = topLeft.x; x <= bottomRight.x; x++) setActualTile(tiles, x, y, type);
  }
}

export function generateMap(mapId: MapId): MapData {
  const tiles: TerrainType[] = new Array(MAP_WIDTH * MAP_HEIGHT).fill('grass');
  const nodes: MapTileNode[] = [];

  const placeNodeActual = (tx: number, ty: number, type: 'forest' | 'mountain' | 'oil_patch', richness = 1200) => {
    if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) return;
    if (tiles[idx(tx, ty)] === 'water' || tiles[idx(tx, ty)] === 'bridge') return;
    tiles[idx(tx, ty)] = type;
    nodes.push({ x: tx, y: ty, type, richness });
  };

  const cx = Math.floor(MAP_WIDTH * 0.5);
  const cy = Math.floor(MAP_HEIGHT * 0.5);

  const carveOceanBorder = (baseDepth: number, freq: number) => {
    for (let x = 0; x < MAP_WIDTH; x++) {
      const top = baseDepth + Math.round(Math.sin(x * freq) * 1.4 + Math.cos(x * freq * 0.45) * 1.3);
      const bot = baseDepth + Math.round(Math.cos(x * freq) * 1.4 + Math.sin(x * freq * 0.45) * 1.3);
      for (let y = 0; y < top; y++) setActualTile(tiles, x, y, 'water');
      for (let y = MAP_HEIGHT - bot; y < MAP_HEIGHT; y++) setActualTile(tiles, x, y, 'water');
    }
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const left = baseDepth + Math.round(Math.max(0, Math.sin(y * freq)) * 2.2);
      const right = baseDepth + Math.round(Math.max(0, Math.cos(y * freq)) * 2.2);
      for (let x = 0; x < left; x++) setActualTile(tiles, x, y, 'water');
      for (let x = MAP_WIDTH - right; x < MAP_WIDTH; x++) setActualTile(tiles, x, y, 'water');
    }
  };

  const addFourContinentResources = (spawns: Vec2[]) => {
    for (let i = 0; i < spawns.length; i++) {
      const sx = spawns[i].x;
      const sy = spawns[i].y;
      const dirX = sx < cx ? 1 : -1;
      const dirY = sy < cy ? 1 : -1;

      const fOffsets = [
        [dirX * 7, dirY * 1], [dirX * 8, dirY * 1], [dirX * 7, dirY * 2],
        [dirX * 1, dirY * 7], [dirX * 2, dirY * 7], [dirX * 2, dirY * 8],
        [-dirX * 6, -dirY * 4], [-dirX * 5, -dirY * 5], [dirX * 11, dirY * 5], [dirX * 12, dirY * 5],
      ];
      for (const [ox, oy] of fOffsets) {
        placeNodeActual(sx + ox, sy + oy, 'forest', 1400);
      }

      const mOffsets = [
        [-dirX * 5, dirY * 5], [dirX * 5, -dirY * 5], [dirX * 10, -dirY * 2],
        [dirX * 13, dirY * 9],
      ];
      for (const [ox, oy] of mOffsets) {
        placeNodeActual(sx + ox, sy + oy, 'mountain', 1600);
      }

      const oOffsets = [
        [dirX * 9, dirY * 7], [-dirX * 3, -dirY * 6],
      ];
      for (const [ox, oy] of oOffsets) {
        placeNodeActual(sx + ox, sy + oy, 'oil_patch', 1800);
      }
    }
  };

  if (mapId === 'river_crossing') {
    // 92x64 Four Continents Strait: 4 huge landmasses separated by wide navigable ocean channels + central island
    carveOceanBorder(2, 0.14);

    // Wide north-south central sea strait
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const waveX = Math.round(Math.sin(y * 0.14) * 1.8);
      const halfW = Math.abs(y - cy) < 10 ? 7 : 5;
      for (let dx = -halfW; dx <= halfW; dx++) {
        setActualTile(tiles, cx + waveX + dx, y, 'water');
      }
    }

    // Wide east-west central sea strait
    for (let x = 0; x < MAP_WIDTH; x++) {
      const waveY = Math.round(Math.cos(x * 0.11) * 1.4);
      const halfH = Math.abs(x - cx) < 13 ? 6 : 4;
      for (let dy = -halfH; dy <= halfH; dy++) {
        setActualTile(tiles, x, cy + waveY + dy, 'water');
      }
    }

    // Central inland sea basin (wider circle for naval battles)
    for (let y = 0; y < MAP_HEIGHT; y++) {
      for (let x = 0; x < MAP_WIDTH; x++) {
        if (Math.hypot((x - cx) / 1.25, y - cy) <= 13.5) {
          setActualTile(tiles, x, y, 'water');
        }
      }
    }

    // Central capturable strategic island inside the sea basin
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        if (Math.hypot(dx / 1.35, dy) <= 4.8) {
          setActualTile(tiles, cx + dx, cy + dy, 'plateau');
        }
      }
    }
    placeNodeActual(cx - 2, cy - 1, 'mountain', 2800);
    placeNodeActual(cx + 2, cy + 1, 'mountain', 2800);
    placeNodeActual(cx + 1, cy - 2, 'oil_patch', 2600);
    placeNodeActual(cx - 1, cy + 2, 'oil_patch', 2600);
    placeNodeActual(cx, cy, 'forest', 2200);

    // No bridges: open navigable ocean straits require naval strategy, warships & transports!

    // Ensure 4 major continent spawns sit cleanly on solid grass with plenty of building space
    const spawns: Vec2[] = [
      { x: 14, y: 12 },
      { x: MAP_WIDTH - 16, y: MAP_HEIGHT - 14 },
      { x: 14, y: MAP_HEIGHT - 14 },
      { x: MAP_WIDTH - 16, y: 12 },
    ];
    for (const s of spawns) {
      for (let dy = -3; dy <= 4; dy++) {
        for (let dx = -3; dx <= 4; dx++) {
          setActualTile(tiles, s.x + dx, s.y + dy, 'grass');
        }
      }
    }
    addFourContinentResources(spawns);

    return {
      id: 'river_crossing',
      name: 'Four Continents',
      description: '92×64 ocean world with 4 major continents, wide sea straits & central island (no bridges).',
      width: MAP_WIDTH,
      height: MAP_HEIGHT,
      tiles,
      spawns,
      nodes,
    };
  }

  // open_plains -> Archipelago Sea (92x64 with wide outer oceans, 4 large landmasses, central ring sea & resource islands)
  carveOceanBorder(3, 0.12);

  // Broad curved cross sea separating 4 large continents
  for (let y = 0; y < MAP_HEIGHT; y++) {
    const curve = Math.round(Math.sin(y * 0.12) * 3.0);
    for (let dx = -6; dx <= 6; dx++) {
      setActualTile(tiles, cx + curve + dx, y, 'water');
    }
  }
  for (let x = 0; x < MAP_WIDTH; x++) {
    const curve = Math.round(Math.cos(x * 0.09) * 2.5);
    for (let dy = -5; dy <= 5; dy++) {
      setActualTile(tiles, x, cy + curve + dy, 'water');
    }
  }

  // Wide central sea ring surrounding a rich central island
  for (let y = 0; y < MAP_HEIGHT; y++) {
    for (let x = 0; x < MAP_WIDTH; x++) {
      const d = Math.hypot((x - cx) / 1.32, y - cy);
      if (d >= 6.8 && d <= 14.2) {
        setActualTile(tiles, x, y, 'water');
      } else if (d < 6.8) {
        setActualTile(tiles, x, y, 'plateau');
      }
    }
  }

  // No causeway bridges: central island is surrounded by open water for naval control

  // Central island high-yield resources
  placeNodeActual(cx - 3, cy - 1, 'mountain', 2800);
  placeNodeActual(cx + 3, cy + 1, 'mountain', 2800);
  placeNodeActual(cx - 1, cy + 3, 'oil_patch', 2600);
  placeNodeActual(cx + 1, cy - 3, 'oil_patch', 2600);
  placeNodeActual(cx, cy, 'forest', 2200);

  // Small outer resource islets in the 4 outer sea bays
  for (const [ix, iy] of [[cx, 7], [cx, MAP_HEIGHT - 8], [10, cy], [MAP_WIDTH - 11, cy]]) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.hypot(dx, dy) <= 2.2) setActualTile(tiles, ix + dx, iy + dy, 'grass');
      }
    }
    placeNodeActual(ix, iy, 'oil_patch', 2000);
  }

  // 4 large continent capitals
  const spawns: Vec2[] = [
    { x: 15, y: 13 },
    { x: MAP_WIDTH - 17, y: MAP_HEIGHT - 15 },
    { x: MAP_WIDTH - 17, y: 13 },
    { x: 15, y: MAP_HEIGHT - 15 },
  ];
  for (const s of spawns) {
    for (let dy = -3; dy <= 4; dy++) {
      for (let dx = -3; dx <= 4; dx++) {
        setActualTile(tiles, s.x + dx, s.y + dy, 'grass');
      }
    }
  }
  addFourContinentResources(spawns);

  return {
    id: 'open_plains',
    name: 'Archipelago Sea',
    description: '92×64 ocean archipelago with 4 large landmasses, resource islets & central island (no bridges).',
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    tiles,
    spawns,
    nodes,
  };
}

export const MAP_LIST: { id: MapId; name: string; description: string }[] = [
  {
    id: 'river_crossing',
    name: 'Four Continents',
    description: '92×64 sea world with 4 major continents, wide straits & central island (no bridges).',
  },
  {
    id: 'open_plains',
    name: 'Archipelago Sea',
    description: '92×64 coastal ocean map with 4 landmasses, resource islets & central island (no bridges).',
  },
];

export function canAfford(bag: Record<ResourceId, number>, cost: PartialResourceBag): boolean {
  for (const k of RESOURCE_IDS) {
    const need = cost[k] ?? 0;
    if ((bag[k] ?? 0) < need) return false;
  }
  return true;
}

export function getScaledAgeCost(
  targetAge: AgeIndex,
  maxRivalAge: AgeIndex,
): PartialResourceBag {
  const base = AGES[targetAge].cost;
  const currentAge = targetAge - 1;
  const catchUp = maxRivalAge - currentAge >= 2;
  if (!catchUp) return { ...base };
  const result: PartialResourceBag = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    const key = k as ResourceId;
    result[key] = Math.round(v * (key === 'knowledge' ? 0.6 : 0.8));
  }
  return result;
}

// ===== Market research helpers (shared by server pricing and Market UI) =====
type MarketTechBag = { special: Record<string, number> };

/** 0..1 fraction by which Market research tightens the buy/sell spread for this player. */
export function getMarketSpreadTightening(techs: MarketTechBag): number {
  if (techs.special['market_globalization_4']) return 0.3;
  if (techs.special['market_coinage_2']) return 0.15;
  return 0;
}

/** Effective per-100-unit Market prices for a player after Market research. */
export function getPlayerMarketPrices(
  market: { buyPrice: Record<TradeResourceId, number>; sellPrice: Record<TradeResourceId, number> },
  techs: MarketTechBag,
): { buyPrice: Record<TradeResourceId, number>; sellPrice: Record<TradeResourceId, number> } {
  const t = getMarketSpreadTightening(techs);
  const hasBanking = Boolean(techs.special['market_banking_3']);
  const buyPrice = {} as Record<TradeResourceId, number>;
  const sellPrice = {} as Record<TradeResourceId, number>;
  for (const r of TRADE_RESOURCES) {
    let buy = market.buyPrice[r];
    let sell = market.sellPrice[r];
    // Per-player Banking: stabilize prices 25% closer to baseline without affecting other players.
    if (hasBanking) {
      buy = buy + (BASE_MARKET_PRICES[r].buy - buy) * 0.25;
      sell = sell + (BASE_MARKET_PRICES[r].sell - sell) * 0.25;
    }
    const mid = (buy + sell) / 2;
    const half = Math.max(0, (buy - sell) / 2) * (1 - t);
    buyPrice[r] = Math.round(mid + half);
    sellPrice[r] = Math.min(Math.round(mid + half) - 1, Math.round(mid - half));
  }
  return { buyPrice, sellPrice };
}

export function getMarketCaravanIncomeMult(techs: MarketTechBag): number {
  let m = 1;
  if (techs.special['market_barter_1']) m *= 1.25;
  if (techs.special['market_banking_3']) m *= 1.35;
  if (techs.special['market_globalization_4']) m *= 1.5;
  return m;
}

export function getMarketCaravanSpeedMult(techs: MarketTechBag): number {
  let m = 1;
  if (techs.special['market_barter_1']) m *= 1.15;
  if (techs.special['market_globalization_4']) m *= 1.25;
  return m;
}

export function getMarketCaravanHpMult(techs: MarketTechBag): number {
  return techs.special['market_banking_3'] ? 1.5 : 1;
}

export function getMarketExtraCaravanCap(techs: MarketTechBag): number {
  return techs.special['market_coinage_2'] ? 1 : 0;
}

export function getMerchantIncomeMult(techs: MarketTechBag): number {
  return techs.special['market_coinage_2'] ? 1.25 : 1;
}

// ===== Multi-Worker Building Construction Rules (Rise of Nations diminishing returns) =====
export function getMaxBuildersForBuilding(type: BuildingType): number {
  if (type === 'wonder') return 10;
  if (type === 'city' || type === 'fort') return 6;
  if (
    type === 'airbase' ||
    type === 'dock' ||
    type === 'university' ||
    type === 'library' ||
    type === 'barracks' ||
    type === 'stable' ||
    type === 'siege_factory' ||
    type === 'temple' ||
    type === 'market' ||
    type === 'missile_silo'
  ) {
    return 4;
  }
  return 3;
}

/** Combined build-speed multiplier for N concurrent Citizens (harmonic diminishing returns: 1->1.00x, 2->1.50x, 3->1.83x, 4->2.08x, 6->2.45x). */
export function getMultiBuilderFactor(activeBuilders: number, maxBuilders = 6): number {
  const n = Math.max(1, Math.min(Math.floor(activeBuilders), maxBuilders));
  let total = 1;
  for (let k = 2; k <= n; k++) total += 1 / k;
  return total;
}

// ===== Rare Resources (Merchant trade sites) =====
export interface RareResourceDef {
  name: string;
  bonus: ResourceId;
  color: string;
  wealthPerTick: number;
  bonusPerTick: number;
  secondaryBonus?: ResourceId;
  secondaryPerTick?: number;
  passiveSummary: string;
  econTrainSpeedBonus?: number;
  caravanIncomeBonus?: number;
  researchSpeedBonus?: number;
  buildSpeedBonus?: number;
  attritionReduction?: number;
  healBonus?: number;
}

export const RARE_RESOURCE_INFO: Record<RareResourceKind, RareResourceDef> = {
  spices: {
    name: 'Spices',
    bonus: 'food',
    color: '#fb923c',
    wealthPerTick: 8,
    bonusPerTick: 6,
    passiveSummary: '+8W & +6 Food/6s, +15% Citizen & economic train speed',
    econTrainSpeedBonus: 0.15,
  },
  silk: {
    name: 'Silk',
    bonus: 'wealth',
    color: '#f9a8d4',
    wealthPerTick: 10,
    bonusPerTick: 5,
    passiveSummary: '+15W/6s, +20% Caravan trade income',
    caravanIncomeBonus: 0.2,
  },
  gems: {
    name: 'Gems',
    bonus: 'knowledge',
    color: '#67e8f9',
    wealthPerTick: 9,
    bonusPerTick: 5,
    passiveSummary: '+9W & +5 Knowledge/6s, +10% Research speed',
    researchSpeedBonus: 0.1,
  },
  dyes: {
    name: 'Dyes',
    bonus: 'wealth',
    color: '#c4b5fd',
    wealthPerTick: 8,
    bonusPerTick: 4,
    passiveSummary: '+12W/6s, +15% Building construction speed',
    buildSpeedBonus: 0.15,
  },
  furs: {
    name: 'Furs',
    bonus: 'timber',
    color: '#d6b48a',
    wealthPerTick: 7,
    bonusPerTick: 6,
    secondaryBonus: 'food',
    secondaryPerTick: 4,
    passiveSummary: '+7W, +6 Timber & +4 Food/6s',
  },
  salt: {
    name: 'Salt',
    bonus: 'food',
    color: '#f1f5f9',
    wealthPerTick: 7,
    bonusPerTick: 6,
    passiveSummary: '+7W & +6 Food/6s, -30% Enemy attrition & +25% Garrison heal',
    attritionReduction: 0.3,
    healBonus: 0.25,
  },
};

/** Deterministic Rare Resource placement derived from the generated map (same on server & client). */
export function getRareResourceSites(map: MapData): RareResourceSite[] {
  const sites: RareResourceSite[] = [];
  const kinds = Object.keys(RARE_RESOURCE_INFO) as RareResourceKind[];
  const W = map.width;
  const H = map.height;
  const at = (x: number, y: number) => map.tiles[y * W + x];
  const candidates: Array<{ x: number; y: number; h: number }> = [];
  for (let y = 3; y < H - 3; y++) {
    for (let x = 3; x < W - 3; x++) {
      if (at(x, y) !== 'grass') continue;
      let nearFeature = false;
      let nearWater = false;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const t = at(x + dx, y + dy);
          if (t === 'water') nearWater = true;
          if ((t === 'forest' || t === 'mountain') && Math.abs(dx) + Math.abs(dy) <= 2) nearFeature = true;
        }
      }
      if (nearWater || !nearFeature) continue;
      if (map.spawns.some((s) => Math.hypot(s.x - x, s.y - y) < 9)) continue;
      const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      candidates.push({ x, y, h });
    }
  }
  candidates.sort((a, b) => a.h - b.h || a.y - b.y || a.x - b.x);
  const target = 12;
  for (const c of candidates) {
    if (sites.length >= target) break;
    if (sites.some((s) => Math.hypot(s.x - c.x, s.y - c.y) < 11)) continue;
    const kind = kinds[sites.length % kinds.length];
    sites.push({ x: c.x, y: c.y, kind, bonus: RARE_RESOURCE_INFO[kind].bonus });
  }
  // Fallback pass for open maps (e.g. open_plains) with fewer forest/mountain edges:
  // place remaining sites on open grass tiles away from spawns and water.
  if (sites.length < target) {
    const openCandidates: Array<{ x: number; y: number; h: number }> = [];
    for (let y = 4; y < H - 4; y++) {
      for (let x = 4; x < W - 4; x++) {
        if (at(x, y) !== 'grass') continue;
        let nearWater = false;
        for (let dy = -2; dy <= 2 && !nearWater; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (at(x + dx, y + dy) === 'water') { nearWater = true; break; }
          }
        }
        if (nearWater) continue;
        if (map.spawns.some((s) => Math.hypot(s.x - x, s.y - y) < 9)) continue;
        const h = ((x * 73856093) ^ (y * 19349663) ^ 0x9e3779b9) >>> 0;
        openCandidates.push({ x, y, h });
      }
    }
    openCandidates.sort((a, b) => a.h - b.h || a.y - b.y || a.x - b.x);
    for (const c of openCandidates) {
      if (sites.length >= target) break;
      if (sites.some((s) => Math.hypot(s.x - c.x, s.y - c.y) < 9.5)) continue;
      const kind = kinds[sites.length % kinds.length];
      sites.push({ x: c.x, y: c.y, kind, bonus: RARE_RESOURCE_INFO[kind].bonus });
    }
  }
  return sites;
}


/** Maximum number of Cities a player can own based on Civic Library research level. */
export function getMaxCitiesForPlayer(civicLevel: number): number {
  return Math.min(8, 2 + Math.max(0, Math.floor(civicLevel)));
}

/** Deterministic Fish & Whale water resource nodes on water tiles. */
export function getWaterResourceNodes(map: MapData): WaterResourceNode[] {
  const nodes: WaterResourceNode[] = [];
  const W = map.width;
  const H = map.height;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 'grass' : map.tiles[y * W + x]);
  const candidates: Array<{ x: number; y: number; h: number }> = [];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      if (at(x, y) !== 'water') continue;
      let waterNeighbors = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (at(x + dx, y + dy) === 'water') waterNeighbors++;
      }
      if (waterNeighbors < 2) continue;
      const h = ((x * 83492791) ^ (y * 2971215073)) >>> 0;
      candidates.push({ x, y, h });
    }
  }
  candidates.sort((a, b) => a.h - b.h || a.y - b.y || a.x - b.x);
  const target = 15;
  for (const c of candidates) {
    if (nodes.length >= target) break;
    if (nodes.some((n) => Math.hypot(n.x - c.x, n.y - c.y) < 5.0)) continue;
    const mod = nodes.length % 5;
    const kind: WaterResourceKind = mod === 4 ? 'oil' : mod === 2 ? 'whale' : 'fish';
    nodes.push({ id: `wr_${nodes.length + 1}`, x: c.x, y: c.y, kind });
  }
  return nodes;
}

/** Deterministic Ancient Ruins placed on walkable land away from starting spawns. */
export function getAncientRuins(map: MapData): AncientRuin[] {
  const ruins: AncientRuin[] = [];
  const W = map.width;
  const H = map.height;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 'water' : map.tiles[y * W + x]);
  const candidates: Array<{ x: number; y: number; h: number }> = [];
  for (let y = 4; y < H - 4; y++) {
    for (let x = 4; x < W - 4; x++) {
      const t = at(x, y);
      if (t !== 'grass' && t !== 'plateau') continue;
      if (map.spawns.some((s) => Math.hypot(s.x - x, s.y - y) < 11)) continue;
      const h = ((x * 48611) ^ (y * 97213) ^ 0x517cc1b7) >>> 0;
      candidates.push({ x, y, h });
    }
  }
  candidates.sort((a, b) => a.h - b.h || a.y - b.y || a.x - b.x);
  const target = 8;
  for (const c of candidates) {
    if (ruins.length >= target) break;
    if (ruins.some((r) => Math.hypot(r.x - c.x, r.y - c.y) < 10.5)) continue;
    ruins.push({ id: `ruin_${ruins.length + 1}`, x: c.x, y: c.y, claimed: false });
  }
  return ruins;
}

// ===== Bot Difficulty (Rise of Nations style Easy / Normal / Hard / Expert) =====
export interface BotDifficultyProfile {
  id: BotDifficulty;
  label: string;
  description: string;
  /** AI decision cadence in simulation ticks (10 ticks = 1s). */
  decisionTicks: number;
  /** Multiplier on resources gathered by this bot's citizens. */
  economyMult: number;
  citizenTarget: number;
  /** Max land military units the bot keeps training toward. */
  armyCap: number;
  /** Land army size needed before launching an attack wave. */
  attackWaveSize: number;
  /** Earliest match time (seconds) the bot launches offensive waves. */
  raidDelaySec: number;
  /** Earliest match time (seconds) the bot starts an age-up. */
  ageUpDelaySec: number;
  /** Train units that counter the enemy army composition. */
  counterCompose: boolean;
  /** Focus attacks on siege, ranged and damaged enemies. */
  focusFire: boolean;
  /** Coordinate fleet with land pushes and pick naval counters. */
  navalCoordination: boolean;
  /** Minimum seconds between offensive attack waves so attacks come in distinct waves. */
  waveCooldownSec: number;
}

export const BOT_DIFFICULTY_ORDER: BotDifficulty[] = ['easy', 'normal', 'hard', 'expert'];
export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'normal';

export const BOT_DIFFICULTIES: Record<BotDifficulty, BotDifficultyProfile> = {
  easy: {
    id: 'easy', label: 'Easy',
    description: 'Relaxed pace: 0.7x economy, small army, 6 min grace period and slow age-ups.',
    decisionTicks: 24, economyMult: 0.7, citizenTarget: 5, armyCap: 8, attackWaveSize: 8,
    raidDelaySec: 360, ageUpDelaySec: 240, waveCooldownSec: 90, counterCompose: false, focusFire: false, navalCoordination: false,
  },
  normal: {
    id: 'normal', label: 'Normal',
    description: 'Fair skirmish (1.0x economy), 3.5 min grace period, moderate waves and steady ages.',
    decisionTicks: 14, economyMult: 1.0, citizenTarget: 7, armyCap: 14, attackWaveSize: 5,
    raidDelaySec: 210, ageUpDelaySec: 60, waveCooldownSec: 65, counterCompose: false, focusFire: false, navalCoordination: false,
  },
  hard: {
    id: 'hard', label: 'Hard',
    description: 'Strong opponent (1.08x economy), 2.5 min grace period, builds counter-units and naval support.',
    decisionTicks: 11, economyMult: 1.08, citizenTarget: 8, armyCap: 19, attackWaveSize: 6,
    raidDelaySec: 150, ageUpDelaySec: 30, waveCooldownSec: 50, counterCompose: true, focusFire: false, navalCoordination: true,
  },
  expert: {
    id: 'expert', label: 'Expert',
    description: 'Beatable challenge (1.18x economy), 1.0s cadence, 2 min grace period, smart counters & focus fire.',
    decisionTicks: 10, economyMult: 1.18, citizenTarget: 9, armyCap: 24, attackWaveSize: 6,
    raidDelaySec: 120, ageUpDelaySec: 0, waveCooldownSec: 40, counterCompose: true, focusFire: true, navalCoordination: true,
  },
};

export function normalizeBotDifficulty(value: unknown): BotDifficulty {
  return value === 'easy' || value === 'normal' || value === 'hard' || value === 'expert' ? value : DEFAULT_BOT_DIFFICULTY;
}

// ===== Land / Naval Combat Chemistry (Rise of Nations rules) =====
export const NAVAL_SHIP_TYPES: UnitType[] = ['fishing_boat', 'light_ship', 'warship', 'bombard_ship', 'submarine', 'aircraft_carrier', 'transport_ship'];
/** Light / wooden hulls: arrows and musket fire hurt these more than armored warships. */
const LIGHT_HULLS: UnitType[] = ['light_ship', 'fishing_boat', 'transport_ship'];
const FOOT_AND_RANGED: UnitType[] = ['light_infantry', 'heavy_infantry', 'ranged', 'scout'];

export const RANGED_VS_LIGHT_SHIP_MULT = 0.6;
export const RANGED_VS_HEAVY_SHIP_MULT = 0.4;
export const LIGHT_SHIP_VS_FOOT_MULT = 1.2;
export const TOWER_FORT_VS_SHIP_MULT = 1.6;

export function isNavalUnit(type: UnitType): boolean {
  return Boolean(UNITS[type]?.isNaval);
}

/**
 * Can this unit attack ships sitting on water?
 * Ships and aircraft can; siege/artillery can; ranged land units (range >= 2 tiles, e.g. Archers,
 * Light Cavalry / horse archers, Anti-Air) can. Melee land units (Infantry, Spearmen, Cavalry, Scouts) cannot.
 */
export function canAttackNaval(type: UnitType): boolean {
  const def = UNITS[type];
  if (!def || !def.isCombat || def.attack <= 0) return false;
  if (def.isNaval || def.isFlying) return true;
  if (type === 'siege') return true;
  return def.range >= 2;
}

/** Damage multiplier of attacker vs target unit, combining the counter table with naval-vs-land rules. */
export function getCombatMultiplier(attacker: UnitType, target: UnitType): number {
  const a = UNITS[attacker];
  const t = UNITS[target];
  let mult = a.counters[target] ?? 1;
  if (t.isNaval && !a.isNaval && !a.isFlying) {
    // Ranged land fire vs ships is reduced; siege keeps its anti-ship bonus from the counter table.
    if (attacker !== 'siege') mult *= LIGHT_HULLS.includes(target) ? RANGED_VS_LIGHT_SHIP_MULT : RANGED_VS_HEAVY_SHIP_MULT;
  }
  if (a.isNaval && !t.isNaval && !t.isFlying && attacker === 'light_ship' && FOOT_AND_RANGED.includes(target)) {
    mult *= LIGHT_SHIP_VS_FOOT_MULT;
  }
  return mult;
}

/** Multiplier for defensive buildings (Towers, Forts, Cities) firing at a unit. */
export function getBuildingVsUnitMultiplier(building: BuildingType, target: UnitType): number {
  if (!UNITS[target]?.isNaval) return 1;
  if (building === 'tower' || building === 'fort') return TOWER_FORT_VS_SHIP_MULT;
  if (building === 'city') return 1.25;
  return 1;
}
