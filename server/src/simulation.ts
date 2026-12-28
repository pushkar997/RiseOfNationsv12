import {
  AGES,
  BASE_MARKET_PRICES,
  BUILDINGS,
  CRUISE_MISSILE_COST,
  DEV_FREE_CREATION,
  DEV_FREE_FAST_UPGRADES,
  FUTURE_TECH_COST,
  FUTURE_TECH_MAX_LEVEL,
  FUTURE_TECH_GATHER_BONUS_PER_LEVEL,
  FUTURE_TECH_COMBAT_BONUS_PER_LEVEL,
  getFutureTechCost,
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
  canAttackNaval,
  getCombatMultiplier,
  getBuildingVsUnitMultiplier,
  normalizeBotDifficulty,
  BOT_DIFFICULTIES,
  WONDER_HOLD_SECONDS,
  canAfford,
  generateMap,
  getCaravanCost,
  getDistanceMultiplier,
  getMarketCaravanHpMult,
  getMarketCaravanIncomeMult,
  getMarketCaravanSpeedMult,
  getMarketExtraCaravanCap,
  getMerchantIncomeMult,
  getPlayerMarketPrices,
  getAncientRuins,
  getMaxCitiesForPlayer,
  getRareResourceSites,
  getWaterResourceNodes,
  RARE_RESOURCE_INFO,
  getMaxBuildersForBuilding,
  getMultiBuilderFactor,
  getScaledAgeCost,
  getUnitVision,
} from '../../shared/gameData.js';
import {
  CARRIER_HANGAR_SLOTS,
  validateBuildingPlacement,
  getBuildingCaps,
  ownerAgeOf,
} from '../../shared/entityTree.js';
import type { BotDifficulty,
  AgeIndex,
  AncientRuin,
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
  RareResourceKind,
  RareResourceSite,
  MissileProjectile,
  NationId,
  PacingMode,
  PartialResourceBag,
  PlayerState,
  ResourceBag,
  ResourceId,
  RoadTileUpdate,
  TradeResourceId,
  DiplomacyProposal,
  DiplomacyProposalKind,
  DiplomacyRelation,
  TributeResourceId,
  UnitAbilityId,
  UnitState,
  UnitType,
  Vec2,
  WaterResourceNode,
  WinnerInfo,
} from '../../shared/types.js';

export interface SimInitPlayer {
  id: string;
  name: string;
  nation: NationId;
  isBot: boolean;
  connected: boolean;
  slotIndex: number;
  botDifficulty?: BotDifficulty;
}

/** Hard ceiling on population cap (base 25 + Military techs + building popBonus). */
const MAX_POP_CAP = 250;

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

function distToBuildingEdge(x: number, y: number, b: BuildingState): number {
  const dx = Math.max(0, b.tx - x, x - (b.tx + b.size));
  const dy = Math.max(0, b.ty - y, y - (b.ty + b.size));
  return Math.hypot(dx, dy);
}

export function getBuildingMaxWorkers(type: BuildingType): number {
  if (type === 'woodcutter' || type === 'mine') return 5;
  if (type === 'farm' || type === 'oil_well') return 1;
  return 0;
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
  rareResources: RareResourceSite[] = [];
  /** Test/runtime switch to enforce full production-mode rules even while develop flags are enabled. */
  productionModeOverride = false;
  waterResources: WaterResourceNode[] = [];
  ancientRuins: AncientRuin[] = [];
  armageddonCount = 10;
  private exploredMaps = new Map<string, Uint8Array>();
  private informerReveals: Array<{ ownerId: string; x: number; y: number; radius: number; expiresAt: number }> = [];
  market: MarketState;

  private events: GameEvent[] = [];
  private nextEventId = 1;
  private nextEntityId = 1;
  private territoryDirty = true;
  private marketDecayTimer = 0;
  private alarmCooldowns = new Map<string, number>(); // playerId -> last alarm elapsedSec
  private caravanSoundCooldown = new Map<string, number>();
  private carrierScrambleCooldowns = new Map<string, number>(); // carrierId -> next scramble elapsedSec
  private landTileCount = 0;

  // ===== Diplomacy (mutual treaties, relations, tribute) =====
  diplomacyProposals: DiplomacyProposal[] = [];
  private diplomacyRelations = new Map<string, number>();
  private peaceOfferCooldownUntil = new Map<string, number>();
  private nextProposalId = 1;
  private static readonly PROPOSAL_LIFETIME_SEC = 90;
  private static readonly BOT_RESPONSE_DELAY_SEC = 2;
  private static readonly WAR_PEACE_COOLDOWN_SEC = 15;
  private static readonly TRIBUTE_AMOUNTS = [100, 250, 500];
  private static readonly TRIBUTE_RESOURCES: TributeResourceId[] = ['food', 'timber', 'wealth', 'metal', 'oil'];

  private pairKey(a: string, b: string): string {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }

  getRelation(a: string, b: string): number {
    return this.diplomacyRelations.get(this.pairKey(a, b)) ?? 0;
  }

  private adjustRelation(a: string, b: string, delta: number) {
    const key = this.pairKey(a, b);
    const next = Math.max(-100, Math.min(100, (this.diplomacyRelations.get(key) ?? 0) + delta));
    this.diplomacyRelations.set(key, Math.round(next));
  }

  private diplomacyEvent(text: string, a: PlayerState, b?: PlayerState) {
    const cap = Array.from(this.buildings.values()).find((x) => x.ownerId === a.id && x.type === 'city');
    this.pushEvent({
      kind: 'diplomacy',
      x: cap ? cap.tx + 1 : 0,
      y: cap ? cap.ty + 1 : 0,
      ownerId: a.id,
      targetId: b?.id,
      text,
    });
  }

  private cancelProposalsBetween(aId: string, bId: string) {
    this.diplomacyProposals = this.diplomacyProposals.filter(
      (p) => !((p.fromPlayerId === aId && p.toPlayerId === bId) || (p.fromPlayerId === bId && p.toPlayerId === aId)),
    );
  }

  private handleDiplomacyCommand(player: PlayerState, msg: Extract<ClientMessage, { type: 'cmd_diplomacy' }>): string | null {
    const other = this.players.get(msg.targetPlayerId);
    if (!other || other.id === player.id || other.eliminated) return 'Invalid diplomacy target';
    const atWar = player.atWarWith.includes(other.id);
    const allied = player.allies.includes(other.id);

    if (msg.action === 'war') {
      if (atWar) return 'Already at war';
      this.declareWar(player.id, other.id);
      return null;
    }

    if (msg.action === 'cancel_alliance') {
      if (!allied) return 'You are not allied';
      player.allies = player.allies.filter((id) => id !== other.id);
      other.allies = other.allies.filter((id) => id !== player.id);
      this.cancelProposalsBetween(player.id, other.id);
      this.adjustRelation(player.id, other.id, -25);
      this.diplomacyEvent(`${player.name} cancelled the alliance with ${other.name}. Both nations are now at Peace.`, player, other);
      return null;
    }

    if (msg.action === 'withdraw') {
      const before = this.diplomacyProposals.length;
      this.diplomacyProposals = this.diplomacyProposals.filter((p) => !(p.fromPlayerId === player.id && p.toPlayerId === other.id));
      if (this.diplomacyProposals.length === before) return 'No pending offer to withdraw';
      this.diplomacyEvent(`${player.name} withdrew a diplomatic offer to ${other.name}.`, player, other);
      return null;
    }

    if (msg.action === 'peace') {
      if (!atWar) return 'You are not at war';
      const until = this.peaceOfferCooldownUntil.get(this.pairKey(player.id, other.id)) ?? 0;
      if (this.elapsedSec < until) return `Peace cannot be offered for ${Math.ceil(until - this.elapsedSec)}s after a war declaration`;
      return this.createProposal(player, other, 'peace');
    }

    if (msg.action === 'ally') {
      if (allied) return 'Already allied';
      if (atWar) return 'Offer peace before proposing an alliance';
      return this.createProposal(player, other, 'ally');
    }
    return null;
  }

  private createProposal(from: PlayerState, to: PlayerState, kind: DiplomacyProposalKind): string | null {
    // If the other side already offered the same treaty, offering it back counts as acceptance.
    const reverse = this.diplomacyProposals.find((p) => p.fromPlayerId === to.id && p.toPlayerId === from.id && p.kind === kind);
    if (reverse) return this.respondToProposal(from, reverse.id, true);
    if (this.diplomacyProposals.some((p) => p.fromPlayerId === from.id && p.toPlayerId === to.id && p.kind === kind)) {
      return 'Offer already sent';
    }
    // A newer offer of a different kind replaces our previous offer to the same player.
    this.diplomacyProposals = this.diplomacyProposals.filter((p) => !(p.fromPlayerId === from.id && p.toPlayerId === to.id));
    this.diplomacyProposals.push({
      id: `dp_${this.nextProposalId++}`,
      fromPlayerId: from.id,
      toPlayerId: to.id,
      kind,
      createdAt: this.elapsedSec,
      expiresAt: this.elapsedSec + GameSimulation.PROPOSAL_LIFETIME_SEC,
    });
    const label = kind === 'peace' ? 'Peace' : 'an Alliance';
    this.diplomacyEvent(`${from.name} offered ${label} to ${to.name}.`, from, to);
    return null;
  }

  private respondToProposal(responder: PlayerState, proposalId: string, accept: boolean): string | null {
    const prop = this.diplomacyProposals.find((p) => p.id === proposalId);
    if (!prop) return 'That offer is no longer available';
    const isTarget = prop.toPlayerId === responder.id;
    const isSender = prop.fromPlayerId === responder.id;
    if (!isTarget && !isSender) return 'That offer is not addressed to you';
    if (isSender && accept) return 'You cannot accept your own offer';
    const from = this.players.get(prop.fromPlayerId);
    const to = this.players.get(prop.toPlayerId);
    this.diplomacyProposals = this.diplomacyProposals.filter((p) => p.id !== prop.id);
    if (!from || !to || from.eliminated || to.eliminated) return 'That offer is no longer valid';
    const label = prop.kind === 'peace' ? 'Peace' : 'Alliance';

    if (!accept) {
      if (isSender) {
        this.diplomacyEvent(`${from.name} withdrew the ${label} offer to ${to.name}.`, from, to);
      } else {
        this.adjustRelation(from.id, to.id, -5);
        this.diplomacyEvent(`${to.name} declined ${from.name}'s ${label} offer.`, to, from);
      }
      return null;
    }

    if (prop.kind === 'peace') {
      from.atWarWith = from.atWarWith.filter((id) => id !== to.id);
      to.atWarWith = to.atWarWith.filter((id) => id !== from.id);
      this.adjustRelation(from.id, to.id, 15);
      this.disengageBetween(from.id, to.id);
    } else {
      if (from.atWarWith.includes(to.id)) return 'Cannot ally while at war';
      if (!from.allies.includes(to.id)) from.allies.push(to.id);
      if (!to.allies.includes(from.id)) to.allies.push(from.id);
      this.adjustRelation(from.id, to.id, 20);
    }
    this.cancelProposalsBetween(from.id, to.id);
    this.diplomacyEvent(`${to.name} accepted ${from.name}'s ${label} offer. ${from.name} and ${to.name} are now ${prop.kind === 'peace' ? 'at Peace' : 'Allied'}.`, to, from);
    return null;
  }

  /** Drop attack orders aimed at a player we are no longer at war with. */
  private disengageBetween(aId: string, bId: string) {
    const ownerOf = (id?: string) => (id ? this.units.get(id)?.ownerId ?? this.buildings.get(id)?.ownerId : undefined);
    for (const u of this.units.values()) {
      const foe = u.ownerId === aId ? bId : u.ownerId === bId ? aId : undefined;
      if (!foe) continue;
      const t = ownerOf(u.targetId);
      if (t === foe) {
        u.targetId = undefined;
        if (u.state === 'attack') u.state = 'idle';
        u.path = undefined;
      }
    }
  }

  private sendTribute(player: PlayerState, msg: Extract<ClientMessage, { type: 'cmd_send_tribute' }>): string | null {
    const other = this.players.get(msg.targetPlayerId);
    if (!other || other.id === player.id || other.eliminated) return 'Invalid tribute target';
    if (!GameSimulation.TRIBUTE_RESOURCES.includes(msg.resource)) return 'Invalid tribute resource';
    const requested = Math.floor(Number(msg.amount));
    if (!GameSimulation.TRIBUTE_AMOUNTS.includes(requested)) return 'Tribute must be 100, 250 or 500';
    // Tribute is a real transfer: always deducted from stock (even with DEV_FREE_CREATION) and capped to what is available.
    const available = Math.floor(player.resources[msg.resource]);
    const sent = Math.min(requested, available);
    if (sent <= 0) return `Not enough ${msg.resource} to send tribute`;
    player.resources[msg.resource] -= sent;
    other.resources[msg.resource] += sent;
    const boost = sent >= 500 ? 30 : sent >= 250 ? 18 : sent >= 100 ? 10 : Math.max(1, Math.round(sent / 10));
    this.adjustRelation(player.id, other.id, boost);
    this.diplomacyEvent(`${player.name} sent ${sent} ${msg.resource} as tribute to ${other.name}.`, player, other);
    return null;
  }

  private updateDiplomacy() {
    // Expire old proposals
    const expired = this.diplomacyProposals.filter((p) => this.elapsedSec >= p.expiresAt);
    if (expired.length > 0) {
      this.diplomacyProposals = this.diplomacyProposals.filter((p) => this.elapsedSec < p.expiresAt);
      for (const p of expired) {
        const from = this.players.get(p.fromPlayerId);
        const to = this.players.get(p.toPlayerId);
        if (from && to) this.diplomacyEvent(`${from.name}'s ${p.kind === 'peace' ? 'Peace' : 'Alliance'} offer to ${to.name} expired.`, from, to);
      }
    }
    // Drop proposals involving eliminated players
    this.diplomacyProposals = this.diplomacyProposals.filter(
      (p) => !this.players.get(p.fromPlayerId)?.eliminated && !this.players.get(p.toPlayerId)?.eliminated,
    );

    // Smart AI bot responses after a brief delay
    for (const prop of [...this.diplomacyProposals]) {
      const bot = this.players.get(prop.toPlayerId);
      if (!bot || !bot.isBot) continue;
      if (this.elapsedSec < prop.createdAt + GameSimulation.BOT_RESPONSE_DELAY_SEC) continue;
      const from = this.players.get(prop.fromPlayerId);
      if (!from) continue;
      this.respondToProposal(bot, prop.id, this.evaluateBotProposal(bot, from, prop.kind));
    }
  }

  private militaryStrength(p: PlayerState): number {
    let s = 0;
    for (const u of this.units.values()) {
      if (u.ownerId !== p.id) continue;
      const def = UNITS[u.type];
      if (def.isCombat) s += (def.cost ? Object.values(def.cost).reduce((a, b) => a + (b ?? 0), 0) : 50) * (u.hp / Math.max(1, u.maxHp));
    }
    return s;
  }

  evaluateBotProposal(bot: PlayerState, from: PlayerState, kind: DiplomacyProposalKind): boolean {
    const rel = this.getRelation(bot.id, from.id);
    const botPower = this.militaryStrength(bot) + bot.score * 0.5;
    const theirPower = this.militaryStrength(from) + from.score * 0.5;
    const losing = botPower < theirPower * 0.75 || bot.cityCount < from.cityCount;
    if (kind === 'peace') {
      // Accept when relations are neutral/positive, or when losing the war.
      return rel >= -10 || losing;
    }
    // Alliance: needs warm relations (tribute / peace history), unless the bot is badly outmatched and not hostile.
    return rel >= 25 || (losing && rel >= 0);
  }

  constructor(roomCode: string, settings: LobbySettings, initPlayers: SimInitPlayer[]) {
    this.roomCode = roomCode;
    this.mapData = generateMap(settings.mapId);
    this.rareResources = getRareResourceSites(this.mapData);
    this.pacing = settings.pacing;
    this.pacingMult = settings.pacing === 'blitz' ? 1.5 : 0.75;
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
        botDifficulty: ip.isBot ? normalizeBotDifficulty(ip.botDifficulty ?? settings.botDifficulty) : undefined,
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
        // Auto-assign starting citizens: bots assign all 4, humans assign 2 to timber and keep 2 idle ready to build
        const autoGatherCount = player.isBot ? 4 : 2;
        if (nearestForests.length > 0 && i < autoGatherCount) {
          const ft = nearestForests[i % nearestForests.length];
          citizen.state = 'gather';
          citizen.gatherResource = 'timber';
          citizen.targetPos = { x: ft.x + 0.5, y: ft.y + 0.5 };
          citizen.path = this.findPath(citizen.x, citizen.y, ft.x + 0.5, ft.y + 0.5, false);
        } else {
          citizen.state = 'idle';
        }
      }
      this.spawnUnit(player.id, 'scout', spawn.x + 3.2, spawn.y + 1.0);

      // Vespera starts with a Market
      if (n.startsWithMarket) {
        const mPos = this.findFreeTileNear(spawn.x - 1, spawn.y + 2, 1, 4);
        if (mPos) this.spawnBuilding(player.id, 'market', mPos.x, mPos.y, true, false);
      }
    }

    this.waterResources = getWaterResourceNodes(this.mapData);
    this.ancientRuins = getAncientRuins(this.mapData);
    for (const p of this.players.values()) {
      this.exploredMaps.set(p.id, new Uint8Array(MAP_WIDTH * MAP_HEIGHT));
    }
    this.recomputeTerritory();
    this.recomputeDerivedStats();
    this.updateExploredMaps();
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

  private validatePlacement(
    tx: number,
    ty: number,
    size: number,
    type: BuildingType,
    ownerId: string | null,
    ignoreTerritory = false,
  ) {
    return validateBuildingPlacement({
      mapData: this.mapData,
      buildings: this.buildings.values(),
      territory: this.territory,
      tx,
      ty,
      size,
      type,
      ownerId,
      ignoreTerritory,
    });
  }

  private canPlaceBuilding(
    tx: number,
    ty: number,
    size: number,
    type: BuildingType,
    ownerId: string | null,
    ignoreTerritory = false,
  ): boolean {
    return this.validatePlacement(tx, ty, size, type, ownerId, ignoreTerritory).ok;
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
    if (type === 'caravan') mult *= nation.caravanHpMult * getMarketCaravanHpMult(player.techs);
    if (type === 'heavy_infantry') mult *= nation.heavyInfantryHpMult;
    if (def.isCombat) {
      if (player.techs.military >= 3) mult *= 1.1;
      if (player.techs.military >= 5) mult *= 1.12;
      if (player.techs.military >= 7) mult *= 1.15;
      mult *= 1 + player.techs.futureTech * FUTURE_TECH_COMBAT_BONUS_PER_LEVEL;
    }
    if (type === 'light_infantry' || type === 'heavy_infantry' || type === 'ranged') {
      if (player.techs.special['barracks_drill_1']) mult *= 1.15;
      if (player.techs.special['barracks_armor_3']) mult *= 1.25;
    }
    if (type === 'cavalry' || type === 'light_cavalry') {
      if (player.techs.special['stable_stirrups_1']) mult *= 1.15;
      if (player.techs.special['stable_mech_2']) mult *= 1.2;
      if (player.techs.special['stable_reactive_3']) mult *= 1.25;
    }
    if (def.isNaval) {
      if (player.techs.special['navigation_1']) mult *= 1.2;
      if (player.techs.special['shipwright_2']) mult *= 1.3;
      if (player.techs.special['armada_3']) mult *= 1.35;
    }
    if (def.isFlying && player.techs.special['air_composite_4']) {
      mult *= 1.25;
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
      mult *= 1 + player.techs.futureTech * FUTURE_TECH_COMBAT_BONUS_PER_LEVEL;
    }
    if (type === 'light_infantry' || type === 'heavy_infantry' || type === 'ranged') {
      if (player.techs.special['barracks_drill_1']) mult *= 1.15;
      if (player.techs.special['barracks_rifling_2']) mult *= 1.2;
    }
    if (type === 'cavalry' || type === 'light_cavalry') {
      if (player.techs.special['stable_mech_2']) mult *= 1.2;
      if (player.techs.special['stable_reactive_3']) mult *= 1.15;
    }
    if (type === 'siege' || type === 'anti_air') {
      if (player.techs.special['siege_barrels_1']) mult *= 1.2;
      if (player.techs.special['siege_ballistics_2']) mult *= 1.25;
    }
    if (def.isNaval) {
      if (player.techs.special['shipwright_2']) mult *= 1.3;
      if (player.techs.special['armada_3']) mult *= 1.35;
    }
    if (def.isFlying && player.techs.special['air_composite_4']) {
      mult *= 1.15;
    }
    return def.attack * mult;
  }

  getUnitRange(player: PlayerState, type: UnitType): number {
    let range = UNITS[type].range;
    if (type === 'siege' || type === 'anti_air') {
      if (player.techs.special['siege_barrels_1']) range += 0.8;
      if (player.techs.special['siege_ballistics_2']) range += 1.0;
    }
    return range;
  }

  hasFriendlyGeneralAura(u: UnitState, owner: PlayerState): boolean {
    if (!UNITS[u.type].isCombat) return false;
    for (const o of this.units.values()) {
      if (o.type === 'general' && !o.garrisonedIn && (o.ownerId === owner.id || owner.allies.includes(o.ownerId))) {
        if (dist(u.x, u.y, o.x, o.y) <= 5.0) return true;
      }
    }
    return false;
  }

  getUnitSpeed(player: PlayerState, u: UnitState): number {
    const def = UNITS[u.type];
    let speed = def.speed;
    if (u.type === 'scout') {
      speed *= 1 + player.age * 0.05;
    }
    if (u.type === 'cavalry' || u.type === 'light_cavalry') {
      if (player.techs.special['stable_stirrups_1']) speed *= 1.12;
      if (player.techs.special['stable_mech_2']) speed *= 1.1;
    }
    if (def.isNaval) {
      if (player.techs.special['navigation_1']) speed *= 1.2;
      if (player.techs.special['armada_3']) speed *= 1.35;
    }
    if (def.isFlying && player.techs.special['air_fuel_2']) {
      speed *= 1.15;
    }
    if (this.hasFriendlyGeneralAura(u, player)) {
      speed *= 1.15;
    }
    if (u.forcedMarchUntil && this.elapsedSec < u.forcedMarchUntil) {
      speed *= 1.35;
    }
    return speed;
  }

  getAircraftMaxFuel(player: PlayerState): number {
    return player.techs.special['air_fuel_2'] ? 63 : 45;
  }

  getAirRearmTime(player: PlayerState, type: UnitType): number {
    const base = type === 'bomber' ? 3.5 : 2.0;
    return player.techs.special['air_logistics_1'] ? +(base * 0.7).toFixed(2) : base;
  }

  getAirHangarCapacity(playerId: string): { used: number; cap: number } {
    const p = this.players.get(playerId);
    const slotsPerBase = p?.techs.special['air_logistics_1'] ? 5 : 4;
    let builtAirbases = 0;
    let queuedAir = 0;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== playerId) continue;
      if (b.type === 'airbase' && b.built) builtAirbases++;
      for (const item of b.queue) {
        if (item.kind === 'unit' && UNITS[item.targetId as UnitType]?.isFlying) queuedAir++;
      }
    }
    let carriers = 0;
    let existingAir = 0;
    for (const u of this.units.values()) {
      if (u.ownerId !== playerId) continue;
      if (u.type === 'aircraft_carrier') carriers++;
      if (UNITS[u.type]?.isFlying && !u.isDecoy) existingAir++;
    }
    return { used: existingAir + queuedAir, cap: builtAirbases * slotsPerBase + carriers * 3 };
  }

  private findNearestFriendlyAirHome(ownerId: string, x: number, y: number): { id: string; x: number; y: number; kind: 'airbase' | 'aircraft_carrier' } | null {
    let best: { id: string; x: number; y: number; kind: 'airbase' | 'aircraft_carrier' } | null = null;
    let bestD = Infinity;
    for (const b of this.buildings.values()) {
      if (b.ownerId === ownerId && b.type === 'airbase' && b.built) {
        const bc = buildingCenter(b);
        const d = dist(x, y, bc.x, bc.y);
        if (d < bestD) { bestD = d; best = { id: b.id, x: bc.x, y: bc.y, kind: 'airbase' }; }
      }
    }
    for (const u of this.units.values()) {
      if (u.ownerId === ownerId && u.type === 'aircraft_carrier') {
        const d = dist(x, y, u.x, u.y);
        if (d < bestD) { bestD = d; best = { id: u.id, x: u.x, y: u.y, kind: 'aircraft_carrier' }; }
      }
    }
    return best;
  }

  private getAirHomeCapacity(owner: PlayerState, homeId: string): number {
    const b = this.buildings.get(homeId);
    if (b && b.type === 'airbase' && b.built && b.ownerId === owner.id) {
      return owner.techs.special['air_logistics_1'] ? 5 : 4;
    }
    const u = this.units.get(homeId);
    if (u && u.type === 'aircraft_carrier' && u.ownerId === owner.id) {
      return CARRIER_HANGAR_SLOTS;
    }
    return 0;
  }

  private countAircraftAssignedToHome(ownerId: string, homeId: string, excludeUnitId?: string): number {
    let count = 0;
    for (const u of this.units.values()) {
      if (u.id === excludeUnitId || u.ownerId !== ownerId || u.isDecoy) continue;
      if (!UNITS[u.type]?.isFlying) continue;
      if (u.homeId === homeId || u.storedOnCarrierId === homeId) count++;
    }
    return count;
  }

  private resolveAirHomePos(ownerId: string, homeId?: string): { id: string; x: number; y: number; kind: 'airbase' | 'aircraft_carrier' } | null {
    if (homeId) {
      const b = this.buildings.get(homeId);
      if (b && b.ownerId === ownerId && b.type === 'airbase' && b.built) {
        const bc = buildingCenter(b);
        return { id: b.id, x: bc.x, y: bc.y, kind: 'airbase' };
      }
      const cu = this.units.get(homeId);
      if (cu && cu.ownerId === ownerId && cu.type === 'aircraft_carrier') {
        return { id: cu.id, x: cu.x, y: cu.y, kind: 'aircraft_carrier' };
      }
    }
    return null;
  }

  private findNearestFriendlyAirHomeWithCapacity(
    ownerId: string,
    x: number,
    y: number,
    excludeHomeId?: string,
    excludeUnitId?: string,
  ): { id: string; x: number; y: number; kind: 'airbase' | 'aircraft_carrier' } | null {
    const owner = this.players.get(ownerId);
    if (!owner) return null;
    let best: { id: string; x: number; y: number; kind: 'airbase' | 'aircraft_carrier' } | null = null;
    let bestD = Infinity;
    for (const b of this.buildings.values()) {
      if (b.id === excludeHomeId || b.ownerId !== ownerId || b.type !== 'airbase' || !b.built) continue;
      const cap = this.getAirHomeCapacity(owner, b.id);
      if (this.countAircraftAssignedToHome(ownerId, b.id, excludeUnitId) >= cap) continue;
      const bc = buildingCenter(b);
      const d = dist(x, y, bc.x, bc.y);
      if (d < bestD) { bestD = d; best = { id: b.id, x: bc.x, y: bc.y, kind: 'airbase' }; }
    }
    for (const u of this.units.values()) {
      if (u.id === excludeHomeId || u.ownerId !== ownerId || u.type !== 'aircraft_carrier') continue;
      const cap = this.getAirHomeCapacity(owner, u.id);
      if (this.countAircraftAssignedToHome(ownerId, u.id, excludeUnitId) >= cap) continue;
      const d = dist(x, y, u.x, u.y);
      if (d < bestD) { bestD = d; best = { id: u.id, x: u.x, y: u.y, kind: 'aircraft_carrier' }; }
    }
    return best;
  }

  private dockOnCarrier(u: UnitState, carrier: UnitState): boolean {
    if (carrier.type !== 'aircraft_carrier' || carrier.ownerId !== u.ownerId) return false;
    if (!carrier.storedAircraftIds) carrier.storedAircraftIds = [];
    if (!carrier.storedAircraftIds.includes(u.id)) {
      if (carrier.storedAircraftIds.length >= CARRIER_HANGAR_SLOTS) return false;
      carrier.storedAircraftIds.push(u.id);
    }
    u.storedOnCarrierId = carrier.id;
    u.homeId = carrier.id;
    u.state = 'idle';
    u.airStrike = undefined;
    u.patrolCenter = undefined;
    u.targetId = undefined;
    u.targetPos = undefined;
    u.path = undefined;
    u.attackMove = false;
    u.attackMoveTarget = undefined;
    u.x = carrier.x;
    u.y = carrier.y;
    u.vx = 0;
    u.vy = 0;
    return true;
  }

  private undockFromCarrier(u: UnitState) {
    if (!u.storedOnCarrierId) return;
    const carrier = this.units.get(u.storedOnCarrierId);
    if (carrier) {
      if (carrier.storedAircraftIds) {
        carrier.storedAircraftIds = carrier.storedAircraftIds.filter((id) => id !== u.id);
      }
      u.x = clamp(carrier.x + (Math.random() - 0.5) * 0.4, 0.5, MAP_WIDTH - 0.5);
      u.y = clamp(carrier.y + (Math.random() - 0.5) * 0.4, 0.5, MAP_HEIGHT - 0.5);
    }
    u.storedOnCarrierId = undefined;
  }

  private handleAirHomeDestroyed(homeId: string, ownerId: string, homePos?: Vec2) {
    for (const au of Array.from(this.units.values())) {
      if (au.ownerId !== ownerId || !UNITS[au.type]?.isFlying) continue;
      if (au.storedOnCarrierId === homeId) {
        au.storedOnCarrierId = undefined;
        this.pushEvent({ kind: 'unit_death', x: au.x, y: au.y, ownerId: au.ownerId });
        this.removeUnit(au);
        continue;
      }
      const linked = au.homeId === homeId || au.airStrike?.originBuildingId === homeId;
      if (!linked) continue;
      const alt = this.findNearestFriendlyAirHomeWithCapacity(ownerId, au.x, au.y, homeId, au.id);
      if (alt) {
        au.homeId = alt.id;
        if (au.airStrike && au.airStrike.originBuildingId === homeId) {
          au.airStrike.originBuildingId = alt.id;
        }
        if (au.state === 'idle' || au.state === 'return') {
          au.state = 'return';
          au.targetPos = { x: alt.x, y: alt.y };
        }
      } else {
        au.homeId = undefined;
        if (au.airStrike && au.airStrike.originBuildingId === homeId) {
          au.airStrike.originBuildingId = '';
        }
        if (homePos && au.state === 'idle' && dist(au.x, au.y, homePos.x, homePos.y) <= 2.6) {
          this.pushEvent({ kind: 'unit_death', x: au.x, y: au.y, ownerId: au.ownerId });
          this.removeUnit(au);
        }
      }
    }
  }

  private releaseGarrison(b: BuildingState) {
    if (!b.garrisonIds || b.garrisonIds.length === 0) return;
    const bc = buildingCenter(b);
    let idx = 0;
    for (const uid of b.garrisonIds) {
      const gu = this.units.get(uid);
      if (gu) {
        gu.garrisonedIn = undefined;
        const angle = (idx++ / Math.max(1, b.garrisonIds.length)) * Math.PI * 2;
        gu.x = clamp(bc.x + Math.cos(angle) * (b.size * 0.65 + 0.5), 0.5, MAP_WIDTH - 0.5);
        gu.y = clamp(bc.y + Math.sin(angle) * (b.size * 0.65 + 0.5), 0.5, MAP_HEIGHT - 0.5);
        gu.state = 'idle';
        gu.targetId = undefined;
        gu.targetPos = undefined;
        gu.path = undefined;
      }
    }
    b.garrisonIds = [];
  }

  getActiveRareResourceKinds(playerId: string): Set<RareResourceKind> {
    const active = new Set<RareResourceKind>();
    for (const u of this.units.values()) {
      if (u.ownerId !== playerId || u.type !== 'merchant' || u.state !== 'trade' || !u.merchantSite) continue;
      const site = this.rareResources.find((rs) => rs.x === u.merchantSite!.x && rs.y === u.merchantSite!.y);
      if (site) active.add(site.kind);
    }
    return active;
  }

  private isSubmarineRevealed(sub: UnitState, owner: PlayerState): boolean {
    if (sub.revealUntil && this.elapsedSec < sub.revealUntil) return true;
    for (const o of this.units.values()) {
      if (o.garrisonedIn || o.ownerId === owner.id || owner.allies.includes(o.ownerId)) continue;
      const oOwner = this.players.get(o.ownerId);
      const isDetector =
        o.type === 'light_ship' ||
        o.type === 'aircraft_carrier' ||
        o.type === 'recon_plane' ||
        Boolean(UNITS[o.type]?.isFlying);
      if (!isDetector) continue;
      let detectR = o.type === 'recon_plane' ? 9.5 : 7.0;
      if (UNITS[o.type]?.isFlying && oOwner?.techs.special['air_radar_3']) detectR += 3.0;
      if (dist(sub.x, sub.y, o.x, o.y) <= detectR) return true;
    }
    for (const b of this.buildings.values()) {
      if (!b.built || b.ownerId === owner.id || owner.allies.includes(b.ownerId)) continue;
      if (b.type === 'tower') {
        const bc = buildingCenter(b);
        if (dist(sub.x, sub.y, bc.x, bc.y) <= 7.0) return true;
      }
    }
    return false;
  }

  private isSpyRevealed(spy: UnitState, owner: PlayerState): boolean {
    if (spy.attackCooldown > 0) return true;
    for (const o of this.units.values()) {
      if (o.garrisonedIn || o.ownerId === owner.id || owner.allies.includes(o.ownerId)) continue;
      const oOwner = this.players.get(o.ownerId);
      let revealR = o.type === 'recon_plane' ? 9.0 : o.type === 'scout' || o.type === 'spy' ? 4.5 : 2.2;
      if (UNITS[o.type]?.isFlying && oOwner?.techs.special['air_radar_3']) revealR = Math.max(revealR, 7.5);
      if (dist(spy.x, spy.y, o.x, o.y) <= revealR) return true;
    }
    for (const b of this.buildings.values()) {
      if (!b.built || b.ownerId === owner.id || owner.allies.includes(b.ownerId)) continue;
      if (b.type === 'tower' || b.type === 'fort') {
        const bc = buildingCenter(b);
        if (dist(spy.x, spy.y, bc.x, bc.y) <= 4.5) return true;
      }
    }
    return false;
  }

  private refreshCombatUnitStats(player: PlayerState) {
    for (const unit of this.units.values()) {
      if (unit.ownerId !== player.id || unit.isDecoy) continue;
      const oldMax = unit.maxHp;
      unit.maxHp = this.getUnitMaxHp(player, unit.type);
      unit.hp = Math.min(unit.maxHp, Math.max(1, unit.hp + (unit.maxHp - oldMax)));
    }
  }

  getBuildingCost(player: PlayerState, type: BuildingType): PartialResourceBag {
    const base = { ...BUILDINGS[type].cost };
    const nation = NATIONS[player.nation];
    if (type === 'city') {
      const ownedCities = Array.from(this.buildings.values()).filter((b) => b.ownerId === player.id && b.type === 'city').length;
      const scale = 1 + ownedCities * 0.5;
      for (const k of RESOURCE_IDS) {
        if (base[k]) base[k] = Math.round(base[k]! * scale);
      }
    }
    if ((type === 'library' || type === 'university') && base.timber) {
      base.timber = Math.round(base.timber * nation.libUniTimberMult);
    }
    if (type === 'farm' && base.timber) {
      base.timber = Math.round(base.timber * nation.farmTimberMult);
    }
    return base;
  }

  private isDevFast(player: PlayerState): boolean {
    return !this.productionModeOverride && DEV_FREE_FAST_UPGRADES && !player.isBot;
  }

  /** Single dev-mode check: free creation waives resource checks and deductions on every production path. */
  private isFreeCreation(): boolean {
    return !this.productionModeOverride && DEV_FREE_CREATION;
  }

  private spend(player: PlayerState, cost: PartialResourceBag, devFastApplies = true): boolean {
    if (this.isFreeCreation() || (devFastApplies && this.isDevFast(player))) return true;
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
    if (type === 'fighter' || type === 'bomber' || type === 'recon_plane') {
      const mf = this.getAircraftMaxFuel(player);
      u.maxFuel = mf;
      u.fuel = mf;
    }
    if (type === 'submarine') {
      u.stealthed = true;
    }
    this.units.set(id, u);
    return u;
  }

  private assignBuilders(ownerId: string, unitIds: string[], building: BuildingState, forceImmediate = false) {
    const target = buildingCenter(building);
    let assignedImmediately = 0;
    const selectedSet = new Set(unitIds);
    for (const unitId of unitIds) {
      const unit = this.units.get(unitId);
      if (!unit || unit.ownerId !== ownerId || unit.type !== 'citizen' || unit.garrisonedIn) continue;
      const curB = unit.state === 'build' && unit.targetId ? this.buildings.get(unit.targetId) : undefined;
      if (!forceImmediate && curB && !curB.built && curB.id !== building.id) {
        if (!unit.buildQueue) unit.buildQueue = [];
        if (!unit.buildQueue.includes(building.id)) {
          unit.buildQueue.push(building.id);
        }
        continue;
      }
      unit.state = 'build';
      unit.targetId = building.id;
      unit.targetPos = { x: target.x, y: target.y };
      unit.gatherResource = undefined;
      unit.gatherTimer = 0;
      unit.path = this.findPath(unit.x, unit.y, target.x, target.y, false);
      if (unit.buildQueue) {
        unit.buildQueue = unit.buildQueue.filter((id) => id !== building.id);
        if (unit.buildQueue.length === 0) unit.buildQueue = undefined;
      }
      assignedImmediately++;
    }
    // If every selected citizen was already busy finishing another building, dispatch a nearby idle citizen
    // so the new foundation starts right away while remaining queued as backup on the busy builder(s).
    if (assignedImmediately === 0 && !building.built) {
      let bestIdle: UnitState | undefined;
      let bestD = 18;
      for (const other of this.units.values()) {
        if (other.ownerId !== ownerId || other.type !== 'citizen' || other.garrisonedIn) continue;
        if (other.state !== 'idle' || selectedSet.has(other.id)) continue;
        const d = dist(other.x, other.y, target.x, target.y);
        if (d < bestD) {
          bestD = d;
          bestIdle = other;
        }
      }
      if (bestIdle) {
        bestIdle.state = 'build';
        bestIdle.targetId = building.id;
        bestIdle.targetPos = { x: target.x, y: target.y };
        bestIdle.gatherResource = undefined;
        bestIdle.gatherTimer = 0;
        bestIdle.path = this.findPath(bestIdle.x, bestIdle.y, target.x, target.y, false);
      }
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
        const goalIsWater = isGoal && this.mapData.tiles[nk] === 'water';
        const allowBlockedGoal = isGoal && !isNaval && !(goalIsWater && !canEmbark);
        if (!canStep(nx, ny) && !allowBlockedGoal) continue;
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
    if (!route) return null;
    const curDist = dist(unit.x, unit.y, target.x, target.y);
    const endDist = dist(route.target.x, route.target.y, target.x, target.y);
    // Allow multi-leg sea voyages when A* hits its expansion cap as long as we make real progress toward target.
    if (endDist <= UNITS[unit.type].range + extraRange + 0.65 || endDist < curDist - 0.5) {
      return route;
    }
    return null;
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
          if (u.storedOnCarrierId) this.undockFromCarrier(u);
          if (u.type === 'caravan') continue; // caravans stay on routes
          if (u.type === 'merchant') {
            const nearRare = this.rareResources.find((s) => dist(s.x + 0.5, s.y + 0.5, clamp(msg.x, 0.5, MAP_WIDTH - 0.5), clamp(msg.y, 0.5, MAP_HEIGHT - 0.5)) <= 2.5);
            u.merchantSite = nearRare ? { x: nearRare.x, y: nearRare.y } : undefined;
          }
          u.patrolCenter = undefined;
          const def = UNITS[u.type];
          const tx = clamp(msg.x, 0.5, MAP_WIDTH - 0.5);
          const ty = clamp(msg.y, 0.5, MAP_HEIGHT - 0.5);
          if (u.type === 'fishing_boat') {
            const nearNode = this.waterResources.find((wn) => dist(wn.x + 0.5, wn.y + 0.5, tx, ty) <= 2.2);
            if (nearNode) {
              u.state = 'gather';
              u.waterNodeId = nearNode.id;
              u.gatherResource = 'food';
              u.gatherTimer = 0;
              const route = this.findNavalRoute(u.x, u.y, nearNode.x + 0.5, nearNode.y + 0.5);
              u.targetPos = route ? route.target : { x: nearNode.x + 0.5, y: nearNode.y + 0.5 };
              u.path = route?.path ?? [{ x: nearNode.x + 0.5, y: nearNode.y + 0.5 }];
              movedCount++;
              continue;
            }
            u.waterNodeId = undefined;
          }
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
            u.autoExplore = false;
            u.escortTargetId = undefined;
            u.airStrike = undefined;
            u.targetPos = { x: tx, y: ty };
            u.path = def.isFlying ? [{ x: tx, y: ty }] : this.findPath(u.x, u.y, tx, ty, false, false, this.hasBuiltDock(playerId));
          }
          u.buildQueue = undefined;
          u.defending = false;
          if (def.isCombat) u.guardPos = { x: tx, y: ty };
          movedCount++;
        }
        if (movedCount === 0 && rejectedNavalCount > 0) return 'No navigable water route to that destination';
        return null;
      }

      case 'cmd_stop': {
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn || u.type === 'caravan') continue;
          if (u.storedOnCarrierId) this.undockFromCarrier(u);
          if (u.type === 'merchant') u.merchantSite = undefined;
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
          u.autoExplore = false;
          u.escortTargetId = undefined;
          u.buildQueue = undefined;
          u.defending = false;
          if (UNITS[u.type].isCombat) u.guardPos = { x: u.x, y: u.y };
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
            u.escortTargetId = undefined;
            u.airStrike = undefined;
            u.targetPos = { x: tx, y: ty };
            u.path = def.isFlying ? [{ x: tx, y: ty }] : this.findPath(u.x, u.y, tx, ty, false, false, this.hasBuiltDock(playerId));
          }
          u.defending = false;
          u.guardPos = { x: tx, y: ty };
          movedCount++;
        }
        if (movedCount === 0 && rejectedNavalCount > 0) return 'No navigable water route to that destination';
        return null;
      }

      case 'cmd_attack': {
        const targetUnit = this.units.get(msg.targetId);
        const targetBldg = this.buildings.get(msg.targetId);
        if (!targetUnit && !targetBldg) return 'Target not found';
        for (const uid of msg.unitIds) {
          const su = this.units.get(uid);
          if (su && su.ownerId === playerId && su.storedOnCarrierId) this.undockFromCarrier(su);
        }
        const targetOwner = targetUnit?.ownerId ?? targetBldg?.ownerId;
        if (!targetOwner || targetOwner === playerId) return 'Cannot attack own units';
        if (player.allies.includes(targetOwner)) return 'Cannot attack an ally';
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
        let blockedNavalCount = 0;
        let rearmingCount = 0;
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.garrisonedIn) continue;
          const def = UNITS[u.type];
          const canHitNaval = canAttackNaval(u.type);
          const canAttackAir = Boolean(def.isFlying || def.canTargetAir);
          if (!def.isCombat) continue;
          if (targetUnit && UNITS[targetUnit.type].isNaval && !canHitNaval) {
            blockedNavalCount++;
            continue;
          }
          if (targetUnit && UNITS[targetUnit.type].isFlying && !canAttackAir) continue;
          if (u.type === 'bomber') {
            if (u.rearmTimer && u.rearmTimer > 0) {
              rearmingCount++;
              continue;
            }
            this.launchAirStrike(u, player, goal.x, goal.y);
            orderedCount++;
            continue;
          }
          if (u.type === 'aircraft_carrier' && u.storedAircraftIds && u.storedAircraftIds.length > 0) {
            const launched = this.scrambleCarrierFighters(u, player, goal.x, goal.y, CARRIER_HANGAR_SLOTS);
            if (launched > 0) {
              orderedCount++;
              continue;
            }
          }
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
          u.escortTargetId = undefined;
          u.airStrike = undefined;
          u.targetPos = route?.target ?? goal;
          u.path = route?.path ?? (def.isNaval ? undefined : def.isFlying ? [goal] : this.findPath(u.x, u.y, goal.x, goal.y, false, false, this.hasBuiltDock(playerId)));
          orderedCount++;
        }
        if (orderedCount === 0 && rearmingCount > 0) return 'Aircraft rearming at Airbase';
        if (orderedCount === 0 && rejectedNavalCount > 0) return 'No navigable firing position for selected ships';
        if (orderedCount === 0 && blockedNavalCount > 0) return 'Melee units cannot attack ships on water — use ranged units, siege, aircraft or ships';
        if (orderedCount === 0) return 'Selected units cannot reach that target';
        // Auto-declare war only after at least one valid combat order was accepted.
        if (!player.atWarWith.includes(targetOwner)) this.declareWar(playerId, targetOwner);
        return null;
      }

      case 'cmd_gather': {
        const tx = Math.floor(msg.tx);
        const ty = Math.floor(msg.ty);
        if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) return 'Choose a resource on the map';
        const nearWaterNode = this.waterResources.find((wn) => dist(wn.x + 0.5, wn.y + 0.5, tx + 0.5, ty + 0.5) <= 2.5);
        if (nearWaterNode) {
          if (nearWaterNode.kind === 'oil' && !this.isDevFast(player) && player.age < 5) {
            return 'Offshore Oil requires Industrial Age (Age 5)';
          }
          let assignedBoat = false;
          for (const uid of msg.unitIds) {
            const u = this.units.get(uid);
            if (!u || u.ownerId !== playerId || u.type !== 'fishing_boat' || u.garrisonedIn) continue;
            u.state = 'gather';
            u.waterNodeId = nearWaterNode.id;
            u.gatherResource = 'food';
            u.gatherTimer = 0;
            const route = this.findNavalRoute(u.x, u.y, nearWaterNode.x + 0.5, nearWaterNode.y + 0.5);
            u.targetPos = route ? route.target : { x: nearWaterNode.x + 0.5, y: nearWaterNode.y + 0.5 };
            u.path = route?.path ?? [{ x: nearWaterNode.x + 0.5, y: nearWaterNode.y + 0.5 }];
            assignedBoat = true;
          }
          if (assignedBoat) return null;
        }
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
        if (msg.resource === 'oil' && terrain === 'oil_patch' && !this.isDevFast(player) && player.age < 5) {
          return 'Gathering Oil requires Industrial Age (Age 5)';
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

        if (msg.buildingType === 'city') {
          const ownedCities = Array.from(this.buildings.values()).filter((b) => b.ownerId === playerId && b.type === 'city').length;
          const cap = getMaxCitiesForPlayer(player.techs.civic);
          if (ownedCities >= cap) {
            return 'City cap reached — research Civic tech at Library';
          }
        }
        const placementCheck = this.validatePlacement(msg.tx, msg.ty, def.size, msg.buildingType, playerId);
        if (!placementCheck.ok) {
          return placementCheck.reason ?? 'Invalid building placement';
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
        this.assignBuilders(playerId, msg.unitIds, b, true);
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
          if (!u || u.ownerId !== playerId || u.garrisonedIn || u.type === 'caravan' || UNITS[u.type].isFlying || UNITS[u.type].isNaval) continue;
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
            u.embarkShipId = undefined;
            ship.passengerIds.push(u.id);
          } else {
            u.embarkShipId = ship.id;
            u.state = 'move';
            u.targetId = undefined;
            u.attackMove = false;
            u.gatherResource = undefined;
            const shore = this.findNearestLandTile(ship.x, ship.y, 6) ?? { x: u.x, y: u.y };
            u.targetPos = { x: shore.x, y: shore.y };
            u.path = this.findPath(u.x, u.y, shore.x, shore.y, false, false, this.hasBuiltDock(playerId));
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
        if (b.type === 'city' && b.assimilationTimer && b.assimilationTimer > 0) {
          return 'City is assimilating — cannot train yet';
        }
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
          const trainTime = this.isDevFast(player) ? 1.5 : uDef.trainTime / (this.pacingMult * this.getTrainSpeedMult(player, 'caravan'));
          b.queue.push({ id: this.genId('q'), kind: 'unit', targetId: 'caravan', progress: 0, duration: trainTime });
          return null;
        }

        if (msg.unitType === 'scholar') {
          if (b.scholarsAssigned + b.queue.length >= MAX_SCHOLARS_PER_UNIVERSITY) {
            return `Max ${MAX_SCHOLARS_PER_UNIVERSITY} Scholars per University`;
          }
        }

        if (uDef.isFlying) {
          const hangar = this.getAirHangarCapacity(playerId);
          if (hangar.used >= hangar.cap) {
            return `Air hangar full (${hangar.used}/${hangar.cap}) — build an Airbase or Aircraft Carrier`;
          }
        }

        this.recomputeDerivedStats();
        const queuedPop = this.getQueuedPop(playerId);
        if (player.pop + queuedPop + uDef.popCost > player.popCap) {
          return `Population cap reached (${player.pop}/${player.popCap}, +${queuedPop} queued). Research Military!`;
        }
        if (!this.spend(player, uDef.cost)) return 'Insufficient resources';
        const trainTime = this.isDevFast(player) ? 1.5 : uDef.trainTime / (this.pacingMult * this.getTrainSpeedMult(player, msg.unitType));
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
          if (player.techs.futureTech >= FUTURE_TECH_MAX_LEVEL) return `Future Tech maxed (Lv ${FUTURE_TECH_MAX_LEVEL})`;
          if (b.queue.some((q) => q.targetId === 'future_tech')) return 'Already researching';
          const futureCost = getFutureTechCost(player.techs.futureTech);
          if (!this.spend(player, futureCost)) return 'Insufficient resources';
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
        // Market research (Coinage / Globalization) tightens this player's buy/sell spread.
        const eff = getPlayerMarketPrices(this.market, player.techs);
        const impactMult = player.techs.special['market_banking_3'] ? 0.65 : 1;
        if (msg.action === 'buy') {
          const costW = Math.round(eff.buyPrice[r] * factor);
          if (player.resources.wealth < costW) return 'Not enough Wealth';
          player.resources.wealth -= costW;
          player.resources[r] += amount;
          // Push market prices up
          this.market.buyPrice[r] = Math.min(340, Math.round(this.market.buyPrice[r] + 8 * factor * impactMult));
          this.market.sellPrice[r] = Math.min(Math.round(this.market.buyPrice[r] * 0.72), Math.round(this.market.sellPrice[r] + 5 * factor * impactMult));
        } else {
          if (player.resources[r] < amount) return `Not enough ${r}`;
          const gainW = Math.round(eff.sellPrice[r] * factor);
          player.resources[r] -= amount;
          player.resources.wealth += gainW;
          // Push market prices down
          this.market.sellPrice[r] = Math.max(25, Math.round(this.market.sellPrice[r] - 7 * factor * impactMult));
          this.market.buyPrice[r] = Math.max(Math.round(this.market.sellPrice[r] * 1.25), Math.round(this.market.buyPrice[r] - 6 * factor * impactMult));
        }
        return null;
      }

      case 'cmd_launch_missile': {
        const silo = this.buildings.get(msg.siloId);
        if (!silo || silo.ownerId !== playerId || silo.type !== 'missile_silo' || !silo.built) {
          return 'Invalid Missile Silo';
        }
        const cost = msg.kind === 'nuke' ? NUKE_MISSILE_COST : CRUISE_MISSILE_COST;
        // Missile launches go through the same spend() helper, so DEV_FREE_CREATION waives their cost too.
        // Market trades (cmd_market) intentionally keep normal prices.
        // devFastApplies=false keeps the old rule that DEV_FREE_FAST_UPGRADES alone does not make missiles free.
        if (!this.spend(player, cost, false)) return 'Not enough resources for missile';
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
        let launched = 0;
        let rearmingCount = 0;
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || !UNITS[u.type].isFlying) continue;
          if (u.rearmTimer && u.rearmTimer > 0) {
            rearmingCount++;
            continue;
          }
          if (u.storedOnCarrierId) this.undockFromCarrier(u);
          this.launchAirStrike(u, player, tx, ty);
          launched++;
        }
        if (launched === 0 && rearmingCount > 0) return 'Aircraft rearming at Airbase';
        return null;
      }

      case 'cmd_set_rally': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId) return 'Invalid building';
        if (BUILDINGS[b.type].trains.length === 0) return 'Building cannot set a rally point';
        b.rallyPoint = {
          x: clamp(msg.x, 0.5, MAP_WIDTH - 0.5),
          y: clamp(msg.y, 0.5, MAP_HEIGHT - 0.5),
        };
        return null;
      }

      case 'cmd_rebase': {
        const targetBldg = this.buildings.get(msg.targetId);
        const targetUnit = this.units.get(msg.targetId);
        const isAirbase = targetBldg && targetBldg.ownerId === playerId && targetBldg.type === 'airbase' && targetBldg.built;
        const isCarrier = targetUnit && targetUnit.ownerId === playerId && targetUnit.type === 'aircraft_carrier';
        if (!isAirbase && !isCarrier) return 'Rebase target must be a friendly Airbase or Aircraft Carrier';
        const cap = this.getAirHomeCapacity(player, msg.targetId);
        const dest = isAirbase ? buildingCenter(targetBldg!) : { x: targetUnit!.x, y: targetUnit!.y };
        let rebased = 0;
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || !UNITS[u.type].isFlying) continue;
          if (this.countAircraftAssignedToHome(playerId, msg.targetId, u.id) >= cap) {
            if (rebased === 0) return 'Target hangar full';
            break;
          }
          if (u.storedOnCarrierId && u.storedOnCarrierId !== msg.targetId) {
            this.undockFromCarrier(u);
          }
          u.homeId = msg.targetId;
          u.airStrike = undefined;
          u.patrolCenter = undefined;
          u.targetId = undefined;
          u.escortTargetId = undefined;
          u.attackMove = false;
          u.attackMoveTarget = undefined;
          if (isCarrier && dist(u.x, u.y, dest.x, dest.y) <= 2.2) {
            this.dockOnCarrier(u, targetUnit!);
          } else {
            u.state = 'return';
            u.targetPos = { x: dest.x, y: dest.y };
            u.path = [{ x: dest.x, y: dest.y }];
          }
          rebased++;
        }
        return rebased > 0 ? null : 'Select aircraft to rebase';
      }

      case 'cmd_carrier_train': {
        const carrier = this.units.get(msg.carrierId);
        if (!carrier || carrier.ownerId !== playerId || carrier.type !== 'aircraft_carrier') {
          return 'Select a friendly Aircraft Carrier';
        }
        if (msg.unitType !== 'fighter' && msg.unitType !== 'bomber' && msg.unitType !== 'recon_plane') {
          return 'Aircraft Carriers can deploy Fighters, Bombers and Recon Planes';
        }
        const uDef = UNITS[msg.unitType];
        if (!this.isDevFast(player) && player.age < uDef.minAge) {
          return 'Requires ' + AGES[uDef.minAge].name + ' Age';
        }
        const assignedToCarrier = this.countAircraftAssignedToHome(playerId, carrier.id);
        if (assignedToCarrier >= CARRIER_HANGAR_SLOTS) {
          return 'Carrier deck full (' + assignedToCarrier + '/' + CARRIER_HANGAR_SLOTS + ')';
        }
        const hangar = this.getAirHangarCapacity(playerId);
        if (hangar.used >= hangar.cap) {
          return 'Air hangar full (' + hangar.used + '/' + hangar.cap + ')';
        }
        this.recomputeDerivedStats();
        const queuedPop = this.getQueuedPop(playerId);
        if (player.pop + queuedPop + uDef.popCost > player.popCap) {
          return 'Population cap reached (' + player.pop + '/' + player.popCap + ')';
        }
        if (!this.spend(player, uDef.cost)) return 'Insufficient resources';
        const plane = this.spawnUnit(playerId, msg.unitType, carrier.x, carrier.y);
        plane.homeId = carrier.id;
        this.dockOnCarrier(plane, carrier);
        this.pushEvent({
          kind: 'floating_text',
          x: carrier.x,
          y: carrier.y - 0.7,
          ownerId: playerId,
          text: '+' + uDef.name + ' Aboard',
          color: '#38bdf8',
        });
        return null;
      }

      case 'cmd_carrier_launch': {
        const carrier = this.units.get(msg.carrierId);
        if (!carrier || carrier.ownerId !== playerId || carrier.type !== 'aircraft_carrier') {
          return 'Select a friendly Aircraft Carrier';
        }
        const stored = [...(carrier.storedAircraftIds ?? [])];
        if (stored.length === 0) return 'No aircraft aboard Carrier';
        let idx = 0;
        for (const aid of stored) {
          const au = this.units.get(aid);
          if (!au || au.ownerId !== playerId) continue;
          this.undockFromCarrier(au);
          au.homeId = carrier.id;
          if (msg.x !== undefined && msg.y !== undefined) {
            const tx = clamp(msg.x, 0.5, MAP_WIDTH - 0.5);
            const ty = clamp(msg.y, 0.5, MAP_HEIGHT - 0.5);
            if (au.type === 'fighter' || au.type === 'bomber') {
              this.launchAirStrike(au, player, tx, ty);
            } else {
              au.patrolCenter = { x: tx, y: ty };
              au.state = 'move';
              au.targetPos = { x: tx, y: ty };
            }
          } else {
            const angle = (idx++ / Math.max(1, stored.length)) * Math.PI * 2;
            const px = clamp(carrier.x + Math.cos(angle) * 2.2, 0.5, MAP_WIDTH - 0.5);
            const py = clamp(carrier.y + Math.sin(angle) * 2.2, 0.5, MAP_HEIGHT - 0.5);
            au.patrolCenter = { x: carrier.x, y: carrier.y };
            au.state = 'move';
            au.targetPos = { x: px, y: py };
          }
        }
        return null;
      }

      case 'cmd_patrol': {
        const tx = clamp(msg.x, 1, MAP_WIDTH - 1);
        const ty = clamp(msg.y, 1, MAP_HEIGHT - 1);
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId) continue;
          if (u.type !== 'fighter' && u.type !== 'recon_plane') continue;
          if (u.storedOnCarrierId) this.undockFromCarrier(u);
          u.patrolCenter = { x: tx, y: ty };
          u.patrolAngle = 0;
          u.airStrike = undefined;
          u.targetId = undefined;
          u.escortTargetId = undefined;
          u.state = 'move';
          u.targetPos = { x: tx, y: ty };
          u.path = [{ x: tx, y: ty }];
        }
        return null;
      }

      case 'cmd_unit_ability': {
        return this.handleUnitAbility(player, msg);
      }

      case 'cmd_escort': {
        const targetBomber = this.units.get(msg.targetId);
        if (!targetBomber || targetBomber.type !== 'bomber') return 'Escort target must be a friendly Bomber';
        if (targetBomber.ownerId !== playerId && !player.allies.includes(targetBomber.ownerId)) return 'Cannot escort enemy aircraft';
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.type !== 'fighter') continue;
          u.escortTargetId = targetBomber.id;
          u.airStrike = undefined;
          u.state = 'idle';
          u.targetId = undefined;
          u.targetPos = undefined;
        }
        return null;
      }

      case 'cmd_auto_explore': {
        for (const uid of msg.unitIds) {
          const u = this.units.get(uid);
          if (!u || u.ownerId !== playerId || u.type !== 'scout' || u.garrisonedIn) continue;
          const nextVal = msg.enabled !== undefined ? msg.enabled : !u.autoExplore;
          u.autoExplore = nextVal;
          if (nextVal && u.state === 'idle') {
            this.assignScoutExploreTarget(u, player);
          } else if (!nextVal && u.state === 'move' && !u.attackMove) {
            u.state = 'idle';
            u.targetPos = undefined;
            u.path = undefined;
          }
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

      case 'cmd_diplomacy':
        return this.handleDiplomacyCommand(player, msg);

      case 'cmd_diplomacy_respond':
        return this.respondToProposal(player, msg.proposalId, Boolean(msg.accept));

      case 'cmd_send_tribute':
        return this.sendTribute(player, msg);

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
            this.releaseGarrison(b);
            const bc = buildingCenter(b);
            this.buildings.delete(eid);
            if (b.type === 'airbase') {
              this.handleAirHomeDestroyed(b.id, b.ownerId, bc);
            }
            this.territoryDirty = true;
          }
        }
        return null;
      }

      case 'cmd_cancel_queue': {
        const b = this.buildings.get(msg.buildingId);
        if (!b || b.ownerId !== playerId) return 'Invalid building';
        if (!Number.isInteger(msg.index) || msg.index < 0 || msg.index >= b.queue.length) return 'Invalid queue index';
        const [item] = b.queue.splice(msg.index, 1);
        if (!DEV_FREE_CREATION && !this.isDevFast(player)) {
          let refund: Partial<Record<ResourceId, number>> | undefined;
          if (item.kind === 'unit') {
            if (item.targetId === 'caravan') {
              refund = getCaravanCost(player.caravansBuilt + this.countQueuedUnits(playerId, 'caravan'));
            } else {
              refund = UNITS[item.targetId as UnitType]?.cost;
            }
          } else if (item.kind === 'tech') {
            if (item.targetId === 'future_tech') {
              refund = getFutureTechCost(player.techs.futureTech);
            } else if (item.targetId.includes(':')) {
              const [track, lvlStr] = item.targetId.split(':');
              const trackDef = LIBRARY_TRACKS[track as keyof typeof LIBRARY_TRACKS];
              const lvlIdx = Number(lvlStr) - 1;
              refund = trackDef?.levels[lvlIdx]?.cost;
            } else {
              refund = SPECIAL_TECHS[item.targetId]?.cost;
            }
          }
          if (refund) {
            for (const [k, v] of Object.entries(refund)) {
              if (v) player.resources[k as ResourceId] += v;
            }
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
    this.declareWar(aId, bId, true);
  }

  /** War is unilateral and immediate (as in Rise of Nations). Cancels pending treaties between the pair. */
  private declareWar(aId: string, bId: string, silent = false) {
    const a = this.players.get(aId);
    const b = this.players.get(bId);
    if (!a || !b) return;
    const wasAllied = a.allies.includes(bId);
    const wasAtWar = a.atWarWith.includes(bId);
    a.allies = a.allies.filter((id) => id !== bId);
    b.allies = b.allies.filter((id) => id !== aId);
    this.cancelProposalsBetween(aId, bId);
    if (!wasAtWar) {
      this.adjustRelation(aId, bId, wasAllied ? -60 : -40);
      this.peaceOfferCooldownUntil.set(this.pairKey(aId, bId), this.elapsedSec + GameSimulation.WAR_PEACE_COOLDOWN_SEC);
      if (!silent) {
        this.diplomacyEvent(
          wasAllied
            ? `${a.name} broke the alliance and declared WAR on ${b.name}!`
            : `${a.name} declared WAR on ${b.name}!`,
          a,
          b,
        );
      }
    }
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
    if (this.getActiveRareResourceKinds(p.id).has('gems')) {
      m += RARE_RESOURCE_INFO.gems.researchSpeedBonus ?? 0.1;
    }
    return m;
  }

  private getTrainSpeedMult(p: PlayerState, unitType?: UnitType): number {
    let m = 1.0;
    if (p.techs.special['healthcare_1']) m += 0.15;
    if (p.techs.special['healthcare_2']) m += 0.2;
    if (p.techs.special['healthcare_3']) m += 0.25;
    if (
      unitType &&
      (unitType === 'citizen' || unitType === 'caravan' || unitType === 'merchant' || unitType === 'scholar' || unitType === 'fishing_boat' || unitType === 'supply_wagon') &&
      this.getActiveRareResourceKinds(p.id).has('spices')
    ) {
      m += RARE_RESOURCE_INFO.spices.econTrainSpeedBonus ?? 0.15;
    }
    return m;
  }

  private getGatherMult(p: PlayerState, res: ResourceId): number {
    let m = NATIONS[p.nation].gatherSpeedMult;
    if (p.isBot) m *= BOT_DIFFICULTIES[normalizeBotDifficulty(p.botDifficulty)].economyMult;
    if (p.techs.commerce >= 1) m += 0.1;
    if (p.techs.commerce >= 4) m += 0.15;
    if (p.techs.commerce >= 6) m += 0.2;
    m += p.techs.futureTech * FUTURE_TECH_GATHER_BONUS_PER_LEVEL;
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
    m += p.techs.futureTech * FUTURE_TECH_GATHER_BONUS_PER_LEVEL;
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
    mult *= getMarketCaravanIncomeMult(p.techs);
    if (this.getActiveRareResourceKinds(p.id).has('silk')) {
      mult *= 1 + (RARE_RESOURCE_INFO.silk.caravanIncomeBonus ?? 0.2);
    }
    const wealthPerTick = Math.max(2, Math.round(base * mult));
    return { wealthPerTick, distanceMult };
  }

  private buildVariedCaravanPath(c1: Vec2, c2: Vec2, pairSeed?: string): Vec2[] {
    const dx = c2.x - c1.x;
    const dy = c2.y - c1.y;
    const d = Math.hypot(dx, dy);
    if (d >= 6) {
      const aKey = c1.x.toFixed(1) + ',' + c1.y.toFixed(1);
      const bKey = c2.x.toFixed(1) + ',' + c2.y.toFixed(1);
      const seed = pairSeed ?? (aKey < bKey ? aKey + '|' + bKey : bKey + '|' + aKey);
      let h = 2166136261;
      for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const r1 = ((h >>> 0) % 1000) / 1000;
      const r2 = (((h * 2654435761) >>> 0) % 1000) / 1000;
      const px = -dy / d;
      const py = dx / d;
      const side = (h & 1) === 0 ? -1 : 1;
      const offset = (2.5 + r1 * 4.0) * side;
      const t = 0.36 + r2 * 0.28;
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
    const pairSeed = fromCity.id < toCity.id ? fromCity.id + '|' + toCity.id : toCity.id + '|' + fromCity.id;
    const path = this.buildVariedCaravanPath(c1, c2, pairSeed);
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
    if (u.storedOnCarrierId) {
      const carrier = this.units.get(u.storedOnCarrierId);
      if (carrier?.storedAircraftIds) {
        carrier.storedAircraftIds = carrier.storedAircraftIds.filter((id) => id !== u.id);
      }
      u.storedOnCarrierId = undefined;
    }
    if (u.passengerIds && u.passengerIds.length > 0) {
      for (const pid of u.passengerIds) {
        this.units.delete(pid);
      }
      u.passengerIds = [];
    }
    this.units.delete(u.id);
    if (u.type === 'aircraft_carrier') {
      this.handleAirHomeDestroyed(u.id, u.ownerId, { x: u.x, y: u.y });
    }
  }

  // ===== Main 10 Hz Fixed Step =====
  step(rawDt = TICK_DT) {
    if (this.phase !== 'playing') return;
    const dt = this.pacing === 'standard' ? rawDt * 0.75 : rawDt;
    this.tick++;
    this.elapsedSec += dt;
    this.updateDiplomacy();

    // 1. Decay market prices gently toward baseline
    this.marketDecayTimer += dt;
    if (this.marketDecayTimer >= 10) {
      this.marketDecayTimer = 0;
      for (const r of TRADE_RESOURCES) {
        const bp = BASE_MARKET_PRICES[r].buy;
        const sp = BASE_MARKET_PRICES[r].sell;
        // Baseline global recovery (Banking's price stabilization is applied per-player in getPlayerMarketPrices & cmd_market).
        const recover = 0.12;
        this.market.buyPrice[r] = Math.round(this.market.buyPrice[r] + (bp - this.market.buyPrice[r]) * recover);
        this.market.sellPrice[r] = Math.round(this.market.sellPrice[r] + (sp - this.market.sellPrice[r]) * recover);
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

      if (b.assimilationTimer && b.assimilationTimer > 0) {
        b.assimilationTimer = Math.max(0, b.assimilationTimer - dt);
        if (b.assimilationTimer <= 0) {
          b.assimilationTimer = undefined;
          this.territoryDirty = true;
          const bc = buildingCenter(b);
          this.pushEvent({ kind: 'floating_text', x: bc.x, y: bc.y - 0.6, ownerId: owner.id, text: 'City Assimilated!', color: '#4ade80' });
        }
      }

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
            const saltHealMult = this.getActiveRareResourceKinds(owner.id).has('salt') ? 1 + (RARE_RESOURCE_INFO.salt.healBonus ?? 0.25) : 1;
            gu.hp = Math.min(gu.maxHp, gu.hp + healPerSec * saltHealMult * dt);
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
          const bCaps = getBuildingCaps(b.type, ownerAgeOf(this, owner.id));
          const target = this.findNearestEnemyUnit(owner, bc.x, bc.y, range, true, bCaps.canTargetAir, bCaps.detectsStealth);
          if (target) {
            let dmg = bDef.attack * (1 + owner.age * 0.22) + b.garrisonIds.length * 4;
            if (b.type === 'fort' && owner.techs.special['bombardment_2']) dmg *= 1.3;
            this.damageUnit(target, dmg * getBuildingVsUnitMultiplier(b.type, target.type), owner.id, 'building');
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
      if (u.storedOnCarrierId) {
        const carrier = this.units.get(u.storedOnCarrierId);
        const uOwner = this.players.get(u.ownerId);
        if (!carrier || carrier.type !== 'aircraft_carrier' || carrier.ownerId !== u.ownerId || !uOwner || uOwner.eliminated) {
          u.storedOnCarrierId = undefined;
        } else {
          u.x = carrier.x;
          u.y = carrier.y;
          u.vx = 0;
          u.vy = 0;
          u.facing = carrier.facing;
          if (u.rearmTimer && u.rearmTimer > 0) u.rearmTimer = Math.max(0, u.rearmTimer - dt);
          const maxFuel = this.getAircraftMaxFuel(uOwner);
          u.maxFuel = maxFuel;
          u.fuel = Math.min(maxFuel, (u.fuel ?? maxFuel) + maxFuel * 0.3 * dt);
          if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.12 * dt);
          continue;
        }
      }
      if (u.embarkShipId) {
        const ship = this.units.get(u.embarkShipId);
        if (!ship || ship.type !== 'transport_ship' || ship.ownerId !== u.ownerId) {
          u.embarkShipId = undefined;
        } else if (dist(u.x, u.y, ship.x, ship.y) <= 3.8) {
          if (!ship.passengerIds) ship.passengerIds = [];
          const maxP = UNITS.transport_ship.maxPassengers ?? 6;
          if (ship.passengerIds.length < maxP) {
            u.garrisonedIn = ship.id;
            u.state = 'idle';
            u.path = undefined;
            u.targetPos = undefined;
            u.embarkShipId = undefined;
            ship.passengerIds.push(u.id);
            continue;
          }
          u.embarkShipId = undefined;
        } else {
          const shore = this.findNearestLandTile(ship.x, ship.y, 6);
          if (shore) {
            u.state = 'move';
            u.targetPos = { x: shore.x, y: shore.y };
            if (!u.path || u.path.length === 0) {
              u.path = this.findPath(u.x, u.y, shore.x, shore.y, false, false, this.hasBuiltDock(u.ownerId));
            }
          }
        }
      }
      const owner = this.players.get(u.ownerId);
      if (!owner || owner.eliminated) continue;
      u.vx = 0;
      u.vy = 0;
      u.attackCooldown = Math.max(0, u.attackCooldown - dt);
      if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dt * 5);
      if (u.rearmTimer && u.rearmTimer > 0) {
        u.rearmTimer = Math.max(0, u.rearmTimer - dt);
      }
      u.generalBuffed = UNITS[u.type].isCombat ? this.hasFriendlyGeneralAura(u, owner) : false;
      if (u.isDecoy && u.decoyExpiresAt && this.elapsedSec >= u.decoyExpiresAt) {
        this.removeUnit(u);
        continue;
      }
      if (u.abilityCooldowns) {
        for (const k of Object.keys(u.abilityCooldowns) as UnitAbilityId[]) {
          const rem = u.abilityCooldowns[k];
          if (rem !== undefined && rem > 0) {
            u.abilityCooldowns[k] = Math.max(0, rem - dt);
            if (u.abilityCooldowns[k]! <= 0) delete u.abilityCooldowns[k];
          }
        }
      }
      if (u.type === 'spy') {
        u.stealthed = !this.isSpyRevealed(u, owner);
      } else if (u.type === 'submarine') {
        u.stealthed = !this.isSubmarineRevealed(u, owner);
      } else if (u.ambushUntil !== undefined) {
        if (this.elapsedSec >= u.ambushUntil) {
          u.ambushUntil = undefined;
          u.stealthed = false;
        } else {
          u.stealthed = true;
        }
      }

      this.updateUnitAttrition(u, owner, dt);
      if (!this.units.has(u.id)) continue; // died to attrition

      if (u.type === 'caravan') {
        this.updateCaravan(u, owner, dt);
      } else if (u.type === 'merchant') {
        this.updateMerchant(u, owner, dt);
      } else if (u.type === 'fishing_boat') {
        this.updateFishingBoat(u, owner, dt);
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

    // 7b. Claim Ancient Ruins when any friendly land unit passes within 1.8 tiles
    this.updateAncientRuins();

    // 7c. Auto-defense (every 0.5s) & orphaned foundation pickup (every 1.0s)
    if (this.tick % 5 === 0) {
      this.updateAutoDefense();
    }
    if (this.tick % 10 === 0) {
      this.assignOrphanedFoundations();
    }

    // 7d. Prune expired informer reveals & refresh explored fog maps every 10 ticks
    if (this.informerReveals.length > 0) {
      this.informerReveals = this.informerReveals.filter((r) => this.elapsedSec < r.expiresAt);
    }
    if (this.tick % 10 === 0) {
      this.updateExploredMaps();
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
        const wt = this.findNearestWaterTile(bc.x, bc.y, 4) ?? this.findNearestWaterTile(bc.x, bc.y, 12);
        if (!wt) return;
        sx = wt.x;
        sy = wt.y;
      } else {
        const spawnAngle = Math.random() * Math.PI * 2;
        sx = clamp(bc.x + Math.cos(spawnAngle) * (b.size * 0.65 + 0.5), 0.5, MAP_WIDTH - 0.5);
        sy = clamp(bc.y + Math.sin(spawnAngle) * (b.size * 0.65 + 0.5), 0.5, MAP_HEIGHT - 0.5);
      }
      const u = this.spawnUnit(owner.id, uType, sx, sy);
      if (UNITS[uType].isFlying && b.type === 'airbase') {
        u.homeId = b.id;
      }
      if (uType === 'caravan') {
        owner.caravansBuilt++;
        this.assignBestCaravanRoute(u);
      } else if (uType === 'merchant') {
        this.assignNearestRareResource(u);
      } else if (uType === 'fishing_boat') {
        this.assignNearestWaterNode(u);
      } else if (b.rallyPoint) {
        const rp = b.rallyPoint;
        if (UNITS[uType].isCombat) u.guardPos = { x: rp.x, y: rp.y };
        if (UNITS[uType].isFlying) {
          u.state = 'move';
          u.targetPos = { x: rp.x, y: rp.y };
          u.path = [{ x: rp.x, y: rp.y }];
        } else if (UNITS[uType].isNaval) {
          const route = this.findNavalRoute(u.x, u.y, rp.x, rp.y);
          if (route) {
            u.state = 'move';
            u.targetPos = route.target;
            u.path = route.path;
          }
        } else {
          const path = this.findPath(u.x, u.y, rp.x, rp.y, false);
          if (path.length > 0) {
            u.state = 'move';
            u.targetPos = { x: rp.x, y: rp.y };
            u.path = path;
          }
        }
      } else {
        if (UNITS[uType].isCombat) u.guardPos = { x: u.x, y: u.y };
        if (uType === 'citizen') {
          const otherIdleCount = Array.from(this.units.values()).filter(
            (o) => o.id !== u.id && o.ownerId === owner.id && o.type === 'citizen' && o.state === 'idle' && !o.garrisonedIn,
          ).length;
          if (owner.isBot || otherIdleCount >= 1) {
            this.assignCitizenToOpenEconomyBuilding(u, owner);
          }
        }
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
        this.refreshCombatUnitStats(owner);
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
    // Non-allied foreign territory causes attrition at Peace as well as War (national borders apply).
    if (!enemy || enemy.eliminated) {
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
      if (this.getActiveRareResourceKinds(owner.id).has('salt')) {
        dps *= 1 - (RARE_RESOURCE_INFO.salt.attritionReduction ?? 0.3);
      }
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
        this.moveAlongPath(u, u.targetPos, UNITS.caravan.speed * 0.85 * getMarketCaravanSpeedMult(owner.techs), dt);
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
    const speed = UNITS.caravan.speed * getMarketCaravanSpeedMult(owner.techs);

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

  private updateMerchant(u: UnitState, owner: PlayerState, dt: number) {
    if (!u.merchantSite && u.targetPos && (u.state === 'move' || u.state === 'idle')) {
      const tx = u.targetPos.x;
      const ty = u.targetPos.y;
      const site = this.rareResources.find((s) => dist(tx, ty, s.x + 0.5, s.y + 0.5) <= 1.6);
      if (site) u.merchantSite = { x: site.x, y: site.y };
    }
    if (!u.merchantSite) {
      if (u.state === 'move' && u.targetPos) {
        if (this.moveAlongPath(u, u.targetPos, this.getUnitSpeed(owner, u), dt)) {
          u.state = 'idle';
          u.targetPos = undefined;
          u.path = undefined;
        }
      }
      return;
    }
    const site = this.rareResources.find((s) => s.x === u.merchantSite!.x && s.y === u.merchantSite!.y);
    if (!site) {
      u.merchantSite = undefined;
      return;
    }
    const cx = site.x + 0.5;
    const cy = site.y + 0.5;
    if (dist(u.x, u.y, cx, cy) > 1.3) {
      if (!u.targetPos || u.state !== 'move') {
        u.targetPos = { x: cx, y: cy };
        u.path = this.findPath(u.x, u.y, cx, cy, false);
        u.state = 'move';
      }
      if (this.moveAlongPath(u, { x: cx, y: cy }, this.getUnitSpeed(owner, u), dt)) {
        u.state = 'trade';
      }
      return;
    }
    u.state = 'trade';
    // Visibly circle/work around the rare resource site like real Rise of Nations
    const orbitAngle = (this.elapsedSec * 0.9 + (u.id.charCodeAt(u.id.length - 1) || 0)) % (Math.PI * 2);
    const ox = clamp(cx + Math.cos(orbitAngle) * 0.85, 0.5, MAP_WIDTH - 0.5);
    const oy = clamp(cy + Math.sin(orbitAngle) * 0.85, 0.5, MAP_HEIGHT - 0.5);
    u.vx = (ox - u.x) / Math.max(dt, 0.05);
    u.vy = (oy - u.y) / Math.max(dt, 0.05);
    u.x = ox;
    u.y = oy;
    u.facing = orbitAngle + Math.PI * 0.5;
    u.merchantTimer = (u.merchantTimer ?? 0) + dt * this.pacingMult;
    if (u.merchantTimer >= 6) {
      u.merchantTimer -= 6;
      const traders = Array.from(this.units.values()).filter(
        (o) => o.type === 'merchant' && o.ownerId === owner.id && o.merchantSite && o.merchantSite.x === site.x && o.merchantSite.y === site.y && dist(o.x, o.y, cx, cy) <= 1.3,
      ).length;
      const crowd = traders > 1 ? 1 / Math.sqrt(traders) : 1;
      const info = RARE_RESOURCE_INFO[site.kind];
      const wealth = Math.max(1, Math.round(info.wealthPerTick * getMerchantIncomeMult(owner.techs) * crowd));
      owner.resources.wealth += wealth;
      const bonus = info.bonus;
      const bonusAmt = Math.max(1, Math.round(info.bonusPerTick * crowd));
      owner.resources[bonus] += bonusAmt;
      let secText = '';
      if (info.secondaryBonus && info.secondaryPerTick) {
        const secAmt = Math.max(1, Math.round(info.secondaryPerTick * crowd));
        owner.resources[info.secondaryBonus] += secAmt;
        secText = ' +' + secAmt + ' ' + info.secondaryBonus;
      }
      const text = bonus === 'wealth' ? '+' + (wealth + bonusAmt) + 'W' + secText : '+' + wealth + 'W +' + bonusAmt + ' ' + bonus + secText;
      this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.8, ownerId: owner.id, text, color: '#fde047' });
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
        if (this.startNextQueuedBuild(u, owner)) return;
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
        let activeBuilders = 0;
        for (const o of this.units.values()) {
          if (
            o.ownerId === owner.id &&
            o.type === 'citizen' &&
            o.state === 'build' &&
            o.targetId === b.id &&
            !o.garrisonedIn &&
            dist(o.x, o.y, bc.x, bc.y) <= b.size * 0.75 + 0.9
          ) {
            activeBuilders++;
          }
        }
        const maxBuilders = getMaxBuildersForBuilding(b.type);
        const perWorkerShare = getMultiBuilderFactor(activeBuilders, maxBuilders) / Math.max(1, activeBuilders);
        const dyesMult = this.getActiveRareResourceKinds(owner.id).has('dyes') ? 1 + (RARE_RESOURCE_INFO.dyes.buildSpeedBonus ?? 0.15) : 1;
        const inc = this.isDevFast(owner)
          ? (dt / 1.5) * perWorkerShare
          : ((dt * this.pacingMult * dyesMult) / bDef.buildTime) * perWorkerShare;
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
          // If this citizen has more buildings queued, immediately move on to the next one
          if (this.startNextQueuedBuild(u, owner)) {
            return;
          }
          const autoRes: ResourceId | null =
            b.type === 'farm' ? 'food' :
            b.type === 'woodcutter' ? 'timber' :
            b.type === 'mine' ? 'metal' :
            b.type === 'oil_well' ? 'oil' : null;
          if (autoRes) {
            u.state = 'gather';
            u.gatherResource = autoRes;
            u.targetId = b.id;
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
      // Auto-fill open slots in built economy buildings (Farm/Woodcutter/Mine/Oil Well),
      // but NEVER auto-hijack idle citizens onto raw map tiles so idle workers remain available.
      this.assignCitizenToOpenEconomyBuilding(u, owner);
    }
  }

  private startNextQueuedBuild(u: UnitState, owner: PlayerState): boolean {
    if (!u.buildQueue || u.buildQueue.length === 0) return false;
    while (u.buildQueue.length > 0) {
      const nextId = u.buildQueue.shift()!;
      const nextB = this.buildings.get(nextId);
      if (!nextB || nextB.ownerId !== owner.id || nextB.built) continue;
      const nbc = buildingCenter(nextB);
      u.state = 'build';
      u.targetId = nextB.id;
      u.targetPos = { x: nbc.x, y: nbc.y };
      u.gatherResource = undefined;
      u.gatherTimer = 0;
      u.path = this.findPath(u.x, u.y, nbc.x, nbc.y, false);
      if (u.buildQueue.length === 0) u.buildQueue = undefined;
      return true;
    }
    u.buildQueue = undefined;
    return false;
  }

  private assignOrphanedFoundations() {
    for (const b of this.buildings.values()) {
      if (b.built) continue;
      let hasBuilder = false;
      for (const u of this.units.values()) {
        if (u.ownerId !== b.ownerId || u.type !== 'citizen' || u.garrisonedIn) continue;
        if ((u.state === 'build' && u.targetId === b.id) || u.buildQueue?.includes(b.id)) {
          hasBuilder = true;
          break;
        }
      }
      if (hasBuilder) continue;
      const bc = buildingCenter(b);
      let bestIdle: UnitState | undefined;
      let bestD = Infinity;
      for (const u of this.units.values()) {
        if (u.ownerId !== b.ownerId || u.type !== 'citizen' || u.garrisonedIn || u.state !== 'idle') continue;
        const d = dist(u.x, u.y, bc.x, bc.y);
        if (d < bestD) {
          bestD = d;
          bestIdle = u;
        }
      }
      if (bestIdle) {
        bestIdle.state = 'build';
        bestIdle.targetId = b.id;
        bestIdle.targetPos = { x: bc.x, y: bc.y };
        bestIdle.gatherResource = undefined;
        bestIdle.gatherTimer = 0;
        bestIdle.path = this.findPath(bestIdle.x, bestIdle.y, bc.x, bc.y, false);
      }
    }
  }

  private assignCitizenToOpenEconomyBuilding(u: UnitState, owner: PlayerState) {
    const workerCounts = new Map<string, number>();
    for (const other of this.units.values()) {
      if (other.id === u.id || other.ownerId !== owner.id || other.type !== 'citizen' || other.state !== 'gather') continue;
      if (other.targetId && this.buildings.has(other.targetId)) {
        workerCounts.set(other.targetId, (workerCounts.get(other.targetId) ?? 0) + 1);
      } else if (other.targetPos) {
        for (const b of this.buildings.values()) {
          if (b.ownerId !== owner.id || !b.built) continue;
          const bc = buildingCenter(b);
          if (dist(other.targetPos.x, other.targetPos.y, bc.x, bc.y) <= 1.6) {
            workerCounts.set(b.id, (workerCounts.get(b.id) ?? 0) + 1);
            break;
          }
        }
      }
    }
    let bestGather: { x: number; y: number; resource: ResourceId; d: number; buildingId: string } | undefined;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== owner.id || !b.built) continue;
      const maxW = getBuildingMaxWorkers(b.type);
      if (maxW <= 0) continue;
      const curW = workerCounts.get(b.id) ?? 0;
      if (curW >= maxW) continue;
      const resource: ResourceId | null =
        b.type === 'farm' ? 'food' :
        b.type === 'woodcutter' ? 'timber' :
        b.type === 'mine' ? 'metal' :
        b.type === 'oil_well' ? 'oil' : null;
      if (!resource) continue;
      const bc = buildingCenter(b);
      const d = dist(u.x, u.y, bc.x, bc.y);
      if (d <= 14 && (!bestGather || d < bestGather.d)) {
        bestGather = { x: bc.x, y: bc.y, resource, d, buildingId: b.id };
      }
    }
    if (!bestGather) return;
    u.state = 'gather';
    u.gatherResource = bestGather.resource;
    u.targetId = bestGather.buildingId;
    u.targetPos = { x: bestGather.x, y: bestGather.y };
    u.gatherTimer = 0;
    u.path = this.findPath(u.x, u.y, bestGather.x, bestGather.y, false);
  }

  private updateAutoDefense() {
    for (const player of this.players.values()) {
      if (player.eliminated) continue;
      // Collect friendly cities, buildings & citizens to check proximity threats
      const friendlyCities: BuildingState[] = [];
      const friendlyBldgs: BuildingState[] = [];
      for (const b of this.buildings.values()) {
        if (b.ownerId !== player.id) continue;
        friendlyBldgs.push(b);
        if (b.type === 'city') friendlyCities.push(b);
      }
      const friendlyCitizens: UnitState[] = [];
      const idleDefenders: UnitState[] = [];
      const returningDefenders: UnitState[] = [];
      for (const u of this.units.values()) {
        if (u.ownerId !== player.id || u.garrisonedIn) continue;
        if (u.type === 'citizen') {
          friendlyCitizens.push(u);
        } else if (UNITS[u.type].isCombat && !UNITS[u.type].isFlying && u.type !== 'scout') {
          if (u.state === 'idle') {
            idleDefenders.push(u);
            if (u.defending && u.guardPos) returningDefenders.push(u);
          } else if (u.defending && u.state === 'attack' && u.guardPos) {
            // Recall defenders that were lured too far from their post
            if (dist(u.x, u.y, u.guardPos.x, u.guardPos.y) > 19) {
              u.state = 'move';
              u.targetId = undefined;
              u.targetPos = { x: u.guardPos.x, y: u.guardPos.y };
              u.path = UNITS[u.type].isNaval
                ? (this.findNavalRoute(u.x, u.y, u.guardPos.x, u.guardPos.y)?.path ?? undefined)
                : this.findPath(u.x, u.y, u.guardPos.x, u.guardPos.y, false, false, this.hasBuiltDock(player.id));
              u.defending = false;
            }
          }
        }
      }
      if (idleDefenders.length === 0) continue;

      // Find enemies threatening territory, cities, buildings, or citizens
      const threats: UnitState[] = [];
      for (const eu of this.units.values()) {
        if (eu.ownerId === player.id || eu.garrisonedIn || eu.stealthed) continue;
        if (!player.atWarWith.includes(eu.ownerId)) continue;
        const tx = clamp(Math.floor(eu.x), 0, MAP_WIDTH - 1);
        const ty = clamp(Math.floor(eu.y), 0, MAP_HEIGHT - 1);
        let isThreat = this.territory[ty * MAP_WIDTH + tx] === player.id;
        if (!isThreat) {
          for (const c of friendlyCities) {
            const cc = buildingCenter(c);
            if (dist(eu.x, eu.y, cc.x, cc.y) <= 11) { isThreat = true; break; }
          }
        }
        if (!isThreat) {
          for (const b of friendlyBldgs) {
            const bc = buildingCenter(b);
            if (dist(eu.x, eu.y, bc.x, bc.y) <= 7.5) { isThreat = true; break; }
          }
        }
        if (!isThreat) {
          for (const cit of friendlyCitizens) {
            if (dist(eu.x, eu.y, cit.x, cit.y) <= 6.5) { isThreat = true; break; }
          }
        }
        if (isThreat) threats.push(eu);
      }

      if (threats.length === 0) {
        // Return idle defenders back to their guard post / rally point
        for (const u of returningDefenders) {
          const gp = u.guardPos!;
          if (dist(u.x, u.y, gp.x, gp.y) > 2.0) {
            if (UNITS[u.type].isNaval) {
              const route = this.findNavalRoute(u.x, u.y, gp.x, gp.y);
              if (route) {
                u.state = 'move';
                u.targetPos = route.target;
                u.path = route.path;
              }
            } else {
              const path = this.findPath(u.x, u.y, gp.x, gp.y, false, false, this.hasBuiltDock(player.id));
              if (path.length > 0) {
                u.state = 'move';
                u.targetPos = { x: gp.x, y: gp.y };
                u.path = path;
              }
            }
          }
          u.defending = false;
        }
        continue;
      }

      for (const u of idleDefenders) {
        const def = UNITS[u.type];
        const maxScan = def.isNaval ? 15 : 16;
        let bestThreat: UnitState | undefined;
        let bestD = maxScan;
        for (const th of threats) {
          const tDef = UNITS[th.type];
          if (tDef.isNaval && !def.isNaval && !canAttackNaval(u.type)) continue;
          if (tDef.isFlying && !def.canTargetAir) continue;
          const d = dist(u.x, u.y, th.x, th.y);
          if (d < bestD) {
            bestD = d;
            bestThreat = th;
          }
        }
        if (!bestThreat) continue;
        if (!u.guardPos) u.guardPos = { x: u.x, y: u.y };
        u.defending = true;
        if (def.isNaval) {
          const route = this.findNavalFiringRoute(u, bestThreat, 0.35);
          if (!route) continue;
          u.state = 'attack';
          u.targetId = bestThreat.id;
          u.targetPos = route.target;
          u.path = route.path;
        } else {
          u.state = 'attack';
          u.targetId = bestThreat.id;
          u.path = this.findPath(u.x, u.y, bestThreat.x, bestThreat.y, false, false, this.hasBuiltDock(player.id));
        }
      }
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

    // Count active friendly gatherers per economy building so citizens fill every site up to full RoN capacity
    const workerCounts = new Map<string, number>();
    for (const other of this.units.values()) {
      if (other.id === u.id || other.ownerId !== owner.id || other.type !== 'citizen' || other.state !== 'gather') continue;
      if (other.targetId && this.buildings.has(other.targetId)) {
        workerCounts.set(other.targetId, (workerCounts.get(other.targetId) ?? 0) + 1);
      } else if (other.targetPos) {
        for (const b of this.buildings.values()) {
          if (b.ownerId !== owner.id || !b.built) continue;
          const bc = buildingCenter(b);
          if (dist(other.targetPos.x, other.targetPos.y, bc.x, bc.y) <= 1.6) {
            workerCounts.set(b.id, (workerCounts.get(b.id) ?? 0) + 1);
            break;
          }
        }
      }
    }

    let bestGather: { x: number; y: number; resource: ResourceId; d: number; buildingId?: string } | undefined;
    for (const b of this.buildings.values()) {
      if (b.ownerId !== owner.id || !b.built) continue;
      const maxW = getBuildingMaxWorkers(b.type);
      if (maxW <= 0) continue;
      const curW = workerCounts.get(b.id) ?? 0;
      if (curW >= maxW) continue;
      const resource: ResourceId | null =
        b.type === 'farm' ? 'food' :
        b.type === 'woodcutter' ? 'timber' :
        b.type === 'mine' ? 'metal' :
        b.type === 'oil_well' ? 'oil' : null;
      if (!resource) continue;
      const bc = buildingCenter(b);
      const d = dist(u.x, u.y, bc.x, bc.y);
      if (d <= 36 && (!bestGather || d < bestGather.d)) {
        bestGather = { x: bc.x, y: bc.y, resource, d, buildingId: b.id };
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
            tile === 'oil_patch' && (owner.age >= 5 || this.isDevFast(owner)) ? 'oil' : null;
          if (!resource) continue;
          const d = dist(u.x, u.y, x + 0.5, y + 0.5);
          if (!bestGather || d < bestGather.d) bestGather = { x: x + 0.5, y: y + 0.5, resource, d };
        }
      }
    }
    if (!bestGather) return;
    u.state = 'gather';
    u.gatherResource = bestGather.resource;
    u.targetId = bestGather.buildingId;
    u.targetPos = { x: bestGather.x, y: bestGather.y };
    u.gatherTimer = 0;
    u.path = this.findPath(u.x, u.y, bestGather.x, bestGather.y, false);
  }

  private findNearestEnemyAircraft(owner: PlayerState, x: number, y: number, maxRange: number): UnitState | undefined {
    let bestBomber: UnitState | undefined;
    let bestBomberD = maxRange;
    let bestFighter: UnitState | undefined;
    let bestFighterD = maxRange;
    for (const o of this.units.values()) {
      if (o.garrisonedIn || o.ownerId === owner.id || !owner.atWarWith.includes(o.ownerId)) continue;
      if (!UNITS[o.type].isFlying) continue;
      const d = dist(x, y, o.x, o.y);
      if (o.type === 'bomber' && d <= bestBomberD) {
        bestBomberD = d;
        bestBomber = o;
      } else if (d <= bestFighterD) {
        bestFighterD = d;
        bestFighter = o;
      }
    }
    return bestBomber ?? bestFighter;
  }

  private engageAirTarget(u: UnitState, owner: PlayerState, target: UnitState, dt: number) {
    const def = UNITS[u.type];
    const td = dist(u.x, u.y, target.x, target.y);
    if (td <= def.range + 0.6) {
      if (u.attackCooldown <= 0) {
        const mult = getCombatMultiplier(u.type, target.type);
        this.damageUnit(target, this.getUnitAttack(owner, u.type) * mult, owner.id, u.type);
        this.pushEvent({ kind: 'musket_shot', x: target.x, y: target.y, ownerId: owner.id });
        if (!owner.isBot) {
          const isDogfight = UNITS[target.type].isFlying;
          this.pushEvent({
            kind: 'floating_text',
            x: target.x,
            y: target.y - 0.35,
            ownerId: owner.id,
            text: isDogfight ? 'Intercept!' : 'Strafing!',
            color: isDogfight ? '#38bdf8' : '#facc15',
          });
        }
        u.attackCooldown = def.attackRate;
      }
      u.vx = 0;
      u.vy = 0;
      u.facing = Math.atan2(target.y - u.y, target.x - u.x);
    } else {
      const nx = (target.x - u.x) / td;
      const ny = (target.y - u.y) / td;
      u.vx = nx * def.speed;
      u.vy = ny * def.speed;
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      u.facing = Math.atan2(ny, nx);
    }
  }

  private launchAirStrike(u: UnitState, owner: PlayerState, tx: number, ty: number) {
    if (u.storedOnCarrierId) this.undockFromCarrier(u);
    const home = this.resolveAirHomePos(owner.id, u.homeId) ?? this.findNearestFriendlyAirHome(owner.id, u.x, u.y);
    const originId = home?.id ?? '';
    if (originId && !u.homeId) u.homeId = originId;
    u.patrolCenter = undefined;
    // Age 7 Orbital Wing performs 4 attack passes; earlier Bombers perform 3 passes; Fighters perform 1 strafe pass.
    const passesLeft = u.type === 'bomber' ? (owner.age >= 7 ? 4 : 3) : 1;
    u.escortTargetId = undefined;
    u.targetId = undefined;
    u.attackMove = false;
    u.attackMoveTarget = undefined;
    u.state = 'strike';
    u.airStrike = {
      targetX: tx,
      targetY: ty,
      originBuildingId: originId,
      returning: false,
      hasDropped: false,
      passesLeft,
      orbitAngle: 0,
      dropCooldown: 0,
    };
    u.targetPos = { x: tx, y: ty };
    u.path = [{ x: tx, y: ty }];
  }

  private updateAircraft(u: UnitState, owner: PlayerState, dt: number) {
    const def = UNITS[u.type];
    const speed = this.getUnitSpeed(owner, u);
    const usesFuel = u.type === 'fighter' || u.type === 'bomber' || u.type === 'recon_plane';
    const home = this.resolveAirHomePos(owner.id, u.homeId) ?? this.findNearestFriendlyAirHome(owner.id, u.x, u.y);
    const nearHome = home ? dist(u.x, u.y, home.x, home.y) <= 2.6 : false;

    if (usesFuel) {
      const maxFuel = this.getAircraftMaxFuel(owner);
      u.maxFuel = maxFuel;
      if (u.fuel === undefined) u.fuel = maxFuel;
      if (nearHome && (!u.airStrike || u.airStrike.returning) && u.state !== 'move') {
        u.fuel = Math.min(maxFuel, u.fuel + maxFuel * 0.25 * dt);
        if (u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.12 * dt);
      } else if (!nearHome) {
        u.fuel = Math.max(0, u.fuel - dt);
        if (u.fuel <= 0 && (!home || dist(u.x, u.y, home.x, home.y) > 3.5)) {
          this.pushEvent({ kind: 'unit_death', x: u.x, y: u.y, ownerId: u.ownerId, text: 'Out of Fuel!' });
          this.removeUnit(u);
          return;
        }
        if (u.fuel <= maxFuel * 0.15 && home) {
          if (u.airStrike) {
            u.airStrike.returning = true;
          } else if (u.state !== 'return') {
            u.state = 'return';
            u.patrolCenter = undefined;
            u.targetId = undefined;
            u.attackMove = false;
            u.attackMoveTarget = undefined;
            u.targetPos = { x: home.x, y: home.y };
          }
        }
      }
    } else if (u.type === 'helicopter' && nearHome && u.hp < u.maxHp) {
      u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.12 * dt);
    }

    // Returning to assigned or nearest Airbase / Aircraft Carrier to refuel, repair, or dock
    if (u.state === 'return') {
      if (!home) {
        u.state = 'idle';
        return;
      }
      const dHome = dist(u.x, u.y, home.x, home.y);
      if (dHome <= 2.0) {
        if (home.kind === 'aircraft_carrier') {
          const carrier = this.units.get(home.id);
          if (carrier && this.dockOnCarrier(u, carrier)) return;
        }
        u.state = 'idle';
        u.targetPos = undefined;
        u.path = undefined;
        u.vx = 0;
        u.vy = 0;
      } else {
        const nx = (home.x - u.x) / dHome;
        const ny = (home.y - u.y) / dHome;
        u.vx = nx * speed;
        u.vy = ny * speed;
        u.x += u.vx * dt;
        u.y += u.vy * dt;
        u.facing = Math.atan2(ny, nx);
      }
      return;
    }

    // Fighter / Recon Plane Patrol (CAP)
    if (u.patrolCenter && u.state !== 'strike') {
      if (u.type === 'fighter') {
        const airThreat =
          this.findNearestEnemyAircraft(owner, u.patrolCenter.x, u.patrolCenter.y, 10.0) ??
          this.findNearestEnemyAircraft(owner, u.x, u.y, 10.0);
        if (airThreat) {
          this.engageAirTarget(u, owner, airThreat, dt);
          return;
        }
      }
      const dCenter = dist(u.x, u.y, u.patrolCenter.x, u.patrolCenter.y);
      if (dCenter > 3.4) {
        const nx = (u.patrolCenter.x - u.x) / dCenter;
        const ny = (u.patrolCenter.y - u.y) / dCenter;
        u.vx = nx * speed;
        u.vy = ny * speed;
        u.x += u.vx * dt;
        u.y += u.vy * dt;
        u.facing = Math.atan2(ny, nx);
      } else {
        const orbitR = 2.6;
        u.patrolAngle = (u.patrolAngle ?? Math.atan2(u.y - u.patrolCenter.y, u.x - u.patrolCenter.x)) + (speed / orbitR) * 0.55 * dt;
        const ox = clamp(u.patrolCenter.x + Math.cos(u.patrolAngle) * orbitR, 0.5, MAP_WIDTH - 0.5);
        const oy = clamp(u.patrolCenter.y + Math.sin(u.patrolAngle) * orbitR, 0.5, MAP_HEIGHT - 0.5);
        u.vx = (ox - u.x) / dt;
        u.vy = (oy - u.y) / dt;
        u.x = ox;
        u.y = oy;
        u.facing = u.patrolAngle + Math.PI * 0.5;
      }
      return;
    }

    if (u.state !== 'strike' || !u.airStrike) {
      // Explicit Attack order (Fighter chasing/engaging enemy unit or building)
      if (u.state === 'attack' && u.targetId) {
        const tu = this.units.get(u.targetId);
        const tb = this.buildings.get(u.targetId);
        if ((!tu || tu.garrisonedIn) && !tb) {
          u.targetId = undefined;
          if (u.attackMove && u.attackMoveTarget) {
            u.state = 'move';
            u.targetPos = u.attackMoveTarget;
          } else {
            u.state = 'idle';
            u.vx = 0;
            u.vy = 0;
          }
          return;
        }
        if (tu) {
          this.engageAirTarget(u, owner, tu, dt);
          return;
        }
        if (tb) {
          const bc = buildingCenter(tb);
          const td = dist(u.x, u.y, bc.x, bc.y);
          if (td <= def.range + tb.size * 0.5 + 0.6) {
            if (u.attackCooldown <= 0) {
              const mult = def.counters.building ?? 1;
              this.damageBuilding(tb, this.getUnitAttack(owner, u.type) * mult, owner.id);
              this.pushEvent({ kind: 'musket_shot', x: bc.x, y: bc.y, ownerId: owner.id });
              u.attackCooldown = def.attackRate;
            }
            u.vx = 0;
            u.vy = 0;
            u.facing = Math.atan2(bc.y - u.y, bc.x - u.x);
          } else {
            const nx = (bc.x - u.x) / td;
            const ny = (bc.y - u.y) / td;
            u.vx = nx * def.speed;
            u.vy = ny * def.speed;
            u.x += u.vx * dt;
            u.y += u.vy * dt;
            u.facing = Math.atan2(ny, nx);
          }
          return;
        }
      }

      // Move / Attack-Move flight order
      if (u.state === 'move' && u.targetPos) {
        if (u.attackMove) {
          if (u.type === 'fighter' || u.type === 'helicopter') {
            const airThreat = this.findNearestEnemyAircraft(owner, u.x, u.y, 8.5);
            if (airThreat) {
              this.engageAirTarget(u, owner, airThreat, dt);
              return;
            }
            const groundThreat = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(def.range + 2.5, 6.5), true, true);
            if (groundThreat) {
              this.engageAirTarget(u, owner, groundThreat, dt);
              return;
            }
          } else if (u.type === 'bomber' && !(u.rearmTimer && u.rearmTimer > 0)) {
            const enemyUnit = this.findNearestEnemyUnit(owner, u.x, u.y, 7.5, true, false);
            if (enemyUnit) {
              this.launchAirStrike(u, owner, enemyUnit.x, enemyUnit.y);
              return;
            }
            let bestBldg: BuildingState | undefined;
            let bestD = 7.5;
            for (const eb of this.buildings.values()) {
              if (eb.ownerId !== owner.id && owner.atWarWith.includes(eb.ownerId)) {
                const bc = buildingCenter(eb);
                const d = dist(u.x, u.y, bc.x, bc.y);
                if (d <= bestD) { bestD = d; bestBldg = eb; }
              }
            }
            if (bestBldg) {
              const bc = buildingCenter(bestBldg);
              this.launchAirStrike(u, owner, bc.x, bc.y);
              return;
            }
          }
        }
        const md = dist(u.x, u.y, u.targetPos.x, u.targetPos.y);
        if (md <= def.speed * dt + 0.25) {
          u.x = u.targetPos.x;
          u.y = u.targetPos.y;
          u.vx = 0;
          u.vy = 0;
          u.state = 'idle';
          u.targetPos = undefined;
          u.path = undefined;
          u.attackMove = false;
          u.attackMoveTarget = undefined;
        } else {
          const nx = (u.targetPos.x - u.x) / md;
          const ny = (u.targetPos.y - u.y) / md;
          u.vx = nx * def.speed;
          u.vy = ny * def.speed;
          u.x += u.vx * dt;
          u.y += u.vy * dt;
          u.facing = Math.atan2(ny, nx);
        }
        return;
      }

      // Passive repair when idle near a friendly Airbase
      if (u.hp < u.maxHp) {
        for (const b of this.buildings.values()) {
          if (b.ownerId === owner.id && b.type === 'airbase' && b.built) {
            const bc = buildingCenter(b);
            if (dist(u.x, u.y, bc.x, bc.y) <= 3.5) {
              u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.08 * dt);
              break;
            }
          }
        }
      }

      // Fighter escorting a friendly Bomber
      if (u.type === 'fighter' && u.escortTargetId) {
        const bomber = this.units.get(u.escortTargetId);
        if (!bomber || (bomber.ownerId !== owner.id && !owner.allies.includes(bomber.ownerId))) {
          u.escortTargetId = undefined;
          return;
        }
        // Priority 1: intercept enemy aircraft threatening the Bomber
        const airThreat = this.findNearestEnemyAircraft(owner, bomber.x, bomber.y, 8.5);
        if (airThreat) {
          this.engageAirTarget(u, owner, airThreat, dt);
          return;
        }
        // Priority 2: engage enemy Anti-Air near the Bomber
        let aaThreat: UnitState | undefined;
        let aaBest = 5.5;
        for (const o of this.units.values()) {
          if (o.type === 'anti_air' && !o.garrisonedIn && owner.atWarWith.includes(o.ownerId)) {
            const d = dist(bomber.x, bomber.y, o.x, o.y);
            if (d <= aaBest) { aaBest = d; aaThreat = o; }
          }
        }
        if (aaThreat) {
          this.engageAirTarget(u, owner, aaThreat, dt);
          return;
        }
        // Otherwise fly in wingman formation alongside the Bomber
        const formX = clamp(bomber.x + Math.cos(bomber.facing + 0.85) * 1.4, 0.5, MAP_WIDTH - 0.5);
        const formY = clamp(bomber.y + Math.sin(bomber.facing + 0.85) * 1.4, 0.5, MAP_HEIGHT - 0.5);
        const fd = dist(u.x, u.y, formX, formY);
        if (fd > 0.25) {
          const stepSpeed = Math.min(def.speed, fd / Math.max(dt, 0.05));
          const nx = (formX - u.x) / fd;
          const ny = (formY - u.y) / fd;
          u.vx = nx * stepSpeed;
          u.vy = ny * stepSpeed;
          u.x += u.vx * dt;
          u.y += u.vy * dt;
          u.facing = Math.atan2(ny, nx);
        } else {
          u.facing = bomber.facing;
        }
        return;
      }

      // Idle Fighter & Helicopter air-superiority patrol: prioritize enemy aircraft first, then ground/naval
      if (u.type === 'fighter' || u.type === 'helicopter') {
        const airTarget = this.findNearestEnemyAircraft(owner, u.x, u.y, 8.5);
        if (airTarget) {
          this.engageAirTarget(u, owner, airTarget, dt);
          return;
        }
        const patrolTarget = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(def.range + 2.5, 6.5), true, true);
        if (patrolTarget) {
          this.engageAirTarget(u, owner, patrolTarget, dt);
        }
      }
      return;
    }

    // Fighter on strike still prioritizes intercepting enemy aircraft along its flight path
    if (u.type === 'fighter' && !u.airStrike.returning) {
      const airThreat = this.findNearestEnemyAircraft(owner, u.x, u.y, 5.0);
      if (airThreat) {
        this.engageAirTarget(u, owner, airThreat, dt);
        return;
      }
    }

    const target = u.airStrike.returning
      ? (() => {
          const ab = this.buildings.get(u.airStrike!.originBuildingId);
          if (ab) return buildingCenter(ab);
          const cu = this.units.get(u.airStrike!.originBuildingId);
          if (cu && cu.type === 'aircraft_carrier') return { x: cu.x, y: cu.y };
          const fallback = this.findNearestFriendlyAirHome(owner.id, u.x, u.y);
          return fallback ? { x: fallback.x, y: fallback.y } : { x: u.x, y: u.y };
        })()
      : { x: u.airStrike.targetX, y: u.airStrike.targetY };

    const dropPayload = () => {
      const dmg = this.getUnitAttack(owner, u.type);
      const splash = def.splashRadius ?? 1.2;
      for (const eu of Array.from(this.units.values())) {
        if (eu.ownerId !== owner.id && owner.atWarWith.includes(eu.ownerId) && dist(eu.x, eu.y, u.airStrike!.targetX, u.airStrike!.targetY) <= splash) {
          const mult = getCombatMultiplier(u.type, eu.type);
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
        const originCarrier = u.airStrike?.originBuildingId ? this.units.get(u.airStrike.originBuildingId) : undefined;
        u.state = 'idle';
        u.airStrike = undefined;
        u.rearmTimer = this.getAirRearmTime(owner, u.type);
        u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.25));
        if (u.maxFuel) u.fuel = u.maxFuel;
        if (originCarrier && originCarrier.type === 'aircraft_carrier' && originCarrier.ownerId === owner.id) {
          this.dockOnCarrier(u, originCarrier);
        }
        if (!owner.isBot) {
          this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.5, ownerId: owner.id, text: 'Rearming', color: '#38bdf8' });
        }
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

  private scrambleCarrierFighters(
    carrier: UnitState,
    owner: PlayerState,
    targetX: number,
    targetY: number,
    maxCount = 1,
  ): number {
    const stored = [...(carrier.storedAircraftIds ?? [])];
    if (stored.length === 0) return 0;
    let launched = 0;
    for (const aid of stored) {
      if (launched >= maxCount) break;
      const au = this.units.get(aid);
      if (!au || au.ownerId !== owner.id || au.type !== 'fighter') continue;
      if (au.rearmTimer && au.rearmTimer > 0) continue;
      this.undockFromCarrier(au);
      au.homeId = carrier.id;
      this.launchAirStrike(au, owner, targetX, targetY);
      launched++;
    }
    if (launched > 0) {
      this.carrierScrambleCooldowns.set(carrier.id, this.elapsedSec + 2.5);
      if (!owner.isBot) {
        this.pushEvent({
          kind: 'floating_text',
          x: carrier.x,
          y: carrier.y - 0.8,
          ownerId: owner.id,
          text: launched > 1 ? `✈ Launching ${launched} Fighters!` : '✈ Scrambling Fighter!',
          color: '#38bdf8',
        });
      }
    }
    return launched;
  }

  private updateCombatOrMoveUnit(u: UnitState, owner: PlayerState, dt: number) {
    const def = UNITS[u.type];

    // Aircraft Carrier auto-scramble: launch docked fighters when an enemy enters strike range (11.5 tiles)
    if (u.type === 'aircraft_carrier' && u.storedAircraftIds && u.storedAircraftIds.length > 0) {
      const nextReady = this.carrierScrambleCooldowns.get(u.id) ?? 0;
      if (this.elapsedSec >= nextReady) {
        const strikeRange = 11.5;
        const enemyUnit = this.findNearestEnemyUnit(owner, u.x, u.y, strikeRange, true, true, true);
        if (enemyUnit) {
          this.scrambleCarrierFighters(u, owner, enemyUnit.x, enemyUnit.y, 1);
        } else {
          const enemyBldg = this.findNearestEnemyBuilding(owner, u.x, u.y, strikeRange);
          if (enemyBldg) {
            const bc = buildingCenter(enemyBldg);
            this.scrambleCarrierFighters(u, owner, bc.x, bc.y, 1);
          }
        }
      }
    }

    // If explicitly attacking a target
    if (u.state === 'attack' && u.targetId) {
      const tu = this.units.get(u.targetId);
      const tb = this.buildings.get(u.targetId);
      const targetFriendly =
        (tu && (tu.ownerId === owner.id || owner.allies.includes(tu.ownerId))) ||
        (tb && (tb.ownerId === owner.id || owner.allies.includes(tb.ownerId)));
      if ((!tu && !tb) || targetFriendly) {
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
            u.path = this.findPath(u.x, u.y, u.targetPos.x, u.targetPos.y, Boolean(def.isFlying), false, this.hasBuiltDock(owner.id));
          }
        } else {
          u.state = 'idle';
          u.targetPos = undefined;
          u.path = undefined;
        }
        return;
      }
      if (tu && UNITS[tu.type].isNaval && !canAttackNaval(u.type)) {
        u.state = 'idle';
        u.targetId = undefined;
        u.targetPos = undefined;
        u.path = undefined;
        u.attackMove = false;
        return;
      }
      const pos = tu ? { x: tu.x, y: tu.y } : buildingCenter(tb!);
      const extraDist = tb ? tb.size * 0.5 + 0.35 : 0.3;
      const uRange = this.getUnitRange(owner, u.type);
      const d = tu ? dist(u.x, u.y, pos.x, pos.y) : distToBuildingEdge(u.x, u.y, tb!);
      const inRange = tu ? d <= uRange + 0.35 : d <= uRange + 0.55;
      if (inRange) {
        u.facing = Math.atan2(pos.y - u.y, pos.x - u.x);
        if (u.attackCooldown <= 0) {
          this.performUnitAttack(u, owner, tu, tb);
          u.attackCooldown = def.attackRate;
        } else if (tu && uRange >= 3 && !def.isNaval && !def.isFlying && UNITS[tu.type].range < 2 && d < 1.9 && d > 0.01) {
          // Ranged units kite back slightly instead of standing toe-to-toe with melee
          const awayX = (u.x - tu.x) / d;
          const awayY = (u.y - tu.y) / d;
          const stepDist = this.getUnitSpeed(owner, u) * dt * 0.75;
          const nx = clamp(u.x + awayX * stepDist, 0.5, MAP_WIDTH - 0.5);
          const ny = clamp(u.y + awayY * stepDist, 0.5, MAP_HEIGHT - 0.5);
          if (this.isWalkable(Math.floor(nx), Math.floor(ny), false, false)) {
            u.x = nx;
            u.y = ny;
          }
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
          u.path = this.findPath(u.x, u.y, pos.x, pos.y, false, false, this.hasBuiltDock(owner.id));
        }
        this.moveAlongPath(u, movementTarget, this.getUnitSpeed(owner, u), dt);
      }
      return;
    }

    // Attack-move units engage nearby enemies while following their destination.
    if (u.state === 'move' && u.targetPos) {
      if (u.attackMove && def.isCombat && u.attackCooldown <= 0) {
        const enemyUnit = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(def.range + 1.5, 3.8), Boolean(def.isNaval) || canAttackNaval(u.type), Boolean(def.canTargetAir));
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
                u.path = this.findPath(u.x, u.y, enemyUnit.x, enemyUnit.y, Boolean(def.isFlying), false, this.hasBuiltDock(owner.id));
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
                  u.path = this.findPath(u.x, u.y, bc.x, bc.y, Boolean(def.isFlying), false, this.hasBuiltDock(owner.id));
                }
                return;
              }
            }
          }
        }
      }
      // Opportunistic naval broadsides: combat ships fire at enemies within weapon range even on normal move orders
      if (def.isNaval && def.isCombat && !u.attackMove && u.attackCooldown <= 0) {
        const uRange = this.getUnitRange(owner, u.type);
        const canDetect = u.type === 'light_ship' || u.type === 'aircraft_carrier';
        const nearShipOrShore = this.findNearestEnemyUnit(owner, u.x, u.y, uRange + 0.35, true, Boolean(def.canTargetAir), canDetect);
        if (nearShipOrShore) {
          this.performUnitAttack(u, owner, nearShipOrShore, undefined);
          u.attackCooldown = def.attackRate;
        } else {
          const nearBldg = this.findNearestEnemyBuilding(owner, u.x, u.y, uRange + 0.55);
          if (nearBldg && distToBuildingEdge(u.x, u.y, nearBldg) <= uRange + 0.55) {
            this.performUnitAttack(u, owner, undefined, nearBldg);
            u.attackCooldown = def.attackRate;
          }
        }
      }
      const moveSpeed = this.getUnitSpeed(owner, u);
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
      const uRange = this.getUnitRange(owner, u.type);
      const canDetect = u.type === 'scout' || u.type === 'spy' || u.type === 'light_ship' || u.type === 'aircraft_carrier';
      const enemyUnit = this.findNearestEnemyUnit(owner, u.x, u.y, Math.max(uRange + 1.5, 3.8), Boolean(def.isNaval) || canAttackNaval(u.type), Boolean(def.canTargetAir), canDetect);
      if (enemyUnit) {
        const d = dist(u.x, u.y, enemyUnit.x, enemyUnit.y);
        if (d <= uRange + 0.3) {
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
            u.path = this.findPath(u.x, u.y, enemyUnit.x, enemyUnit.y, false, false, this.hasBuiltDock(owner.id));
          }
        }
        return;
      }
      const enemyBldg = this.findNearestEnemyBuilding(owner, u.x, u.y, uRange + 1.8);
      if (enemyBldg) {
        const bc = buildingCenter(enemyBldg);
        if (distToBuildingEdge(u.x, u.y, enemyBldg) <= uRange + 0.55) {
          u.facing = Math.atan2(bc.y - u.y, bc.x - u.x);
          this.performUnitAttack(u, owner, undefined, enemyBldg);
          u.attackCooldown = def.attackRate;
        } else if (def.isNaval) {
          const extraDist = enemyBldg.size * 0.5 + 0.35;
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

    // Autonomous exploration for Scouts when autoExplore is enabled
    if (u.type === 'scout' && u.state === 'idle' && u.autoExplore) {
      if (Math.random() < 0.35) {
        this.assignScoutExploreTarget(u, owner);
      }
    }
  }

  private updateExploredMaps() {
    for (const p of this.players.values()) {
      if (p.eliminated) continue;
      let exp = this.exploredMaps.get(p.id);
      if (!exp) {
        exp = new Uint8Array(MAP_WIDTH * MAP_HEIGHT);
        this.exploredMaps.set(p.id, exp);
      }
      const vis = this.getVisibilityMask(p.id);
      for (let i = 0; i < vis.length; i++) {
        if (vis[i]) exp[i] = 1;
      }
    }
  }

  private updateAncientRuins() {
    const rewards: Array<{ res: ResourceId; amt: number; label: string; color: string }> = [
      { res: 'food', amt: 150, label: '+150 Food', color: '#4ade80' },
      { res: 'timber', amt: 150, label: '+150 Timber', color: '#a3e635' },
      { res: 'metal', amt: 150, label: '+150 Metal', color: '#94a3b8' },
      { res: 'wealth', amt: 150, label: '+150 Wealth', color: '#facc15' },
      { res: 'knowledge', amt: 100, label: '+100 Knowledge', color: '#38bdf8' },
    ];
    for (let i = 0; i < this.ancientRuins.length; i++) {
      const ruin = this.ancientRuins[i];
      if (ruin.claimed) continue;
      const rx = ruin.x + 0.5;
      const ry = ruin.y + 0.5;
      for (const u of this.units.values()) {
        if (u.garrisonedIn || u.isDecoy) continue;
        const def = UNITS[u.type];
        if (def.isFlying || def.isNaval) continue;
        if (dist(u.x, u.y, rx, ry) <= 1.8) {
          const owner = this.players.get(u.ownerId);
          if (!owner || owner.eliminated) continue;
          ruin.claimed = true;
          const rew = rewards[i % rewards.length];
          owner.resources[rew.res] += rew.amt;
          this.pushEvent({
            kind: 'floating_text',
            x: rx,
            y: ry - 0.5,
            ownerId: owner.id,
            text: `Ancient Ruins: ${rew.label}!`,
            color: rew.color,
          });
          break;
        }
      }
    }
  }

  private assignNearestRareResource(u: UnitState) {
    if (this.rareResources.length === 0) return;
    const claimed = new Set<string>();
    for (const o of this.units.values()) {
      if (o.ownerId === u.ownerId && o.type === 'merchant' && o.merchantSite) {
        claimed.add(o.merchantSite.x + ',' + o.merchantSite.y);
      }
    }
    const pool = this.rareResources.filter((s) => !claimed.has(s.x + ',' + s.y));
    const list = pool.length > 0 ? pool : this.rareResources;
    let best = list[0];
    let bestD = Infinity;
    for (const s of list) {
      const d = dist(u.x, u.y, s.x + 0.5, s.y + 0.5);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (!best) return;
    u.merchantSite = { x: best.x, y: best.y };
    u.targetPos = { x: best.x + 0.5, y: best.y + 0.5 };
    u.path = this.findPath(u.x, u.y, best.x + 0.5, best.y + 0.5, false);
    u.state = 'move';
  }

  private assignNearestWaterNode(u: UnitState) {
    if (this.waterResources.length === 0) return;
    const owner = this.players.get(u.ownerId);
    const allowOil = !owner || owner.age >= 5 || this.isDevFast(owner);
    let best: WaterResourceNode | undefined;
    let bestD = Infinity;
    for (const wn of this.waterResources) {
      if (wn.kind === 'oil' && !allowOil) continue;
      const d = dist(u.x, u.y, wn.x + 0.5, wn.y + 0.5);
      if (d < bestD) { bestD = d; best = wn; }
    }
    if (!best) return;
    u.state = 'gather';
    u.waterNodeId = best.id;
    u.gatherResource = 'food';
    u.gatherTimer = 0;
    const route = this.findNavalRoute(u.x, u.y, best.x + 0.5, best.y + 0.5);
    u.targetPos = route ? route.target : { x: best.x + 0.5, y: best.y + 0.5 };
    u.path = route?.path ?? [{ x: best.x + 0.5, y: best.y + 0.5 }];
  }

  private updateFishingBoat(u: UnitState, owner: PlayerState, dt: number) {
    const speed = this.getUnitSpeed(owner, u);
    if (u.state === 'move' && u.targetPos) {
      if (this.moveAlongPath(u, u.targetPos, speed, dt)) {
        u.state = 'idle';
        u.targetPos = undefined;
      }
      return;
    }
    if (u.state === 'idle') {
      if (!u.waterNodeId) this.assignNearestWaterNode(u);
      return;
    }
    if (u.state === 'gather') {
      let node = this.waterResources.find((wn) => wn.id === u.waterNodeId);
      if (!node || (node.kind === 'oil' && owner.age < 5 && !this.isDevFast(owner))) {
        u.waterNodeId = undefined;
        this.assignNearestWaterNode(u);
        node = this.waterResources.find((wn) => wn.id === u.waterNodeId);
        if (!node) { u.state = 'idle'; return; }
      }
      const nx = node.x + 0.5;
      const ny = node.y + 0.5;
      if (dist(u.x, u.y, nx, ny) > 1.65) {
        if (!u.path || u.path.length === 0) {
          const route = this.findNavalRoute(u.x, u.y, nx, ny);
          u.path = route?.path ?? [{ x: nx, y: ny }];
        }
        this.moveAlongPath(u, { x: nx, y: ny }, speed, dt);
        return;
      }
      u.gatherTimer = (u.gatherTimer ?? 0) + dt;
      if (u.gatherTimer >= 2.0) {
        u.gatherTimer = 0;
        if (node.kind === 'oil') {
          const oilAmt = Math.round(12 * this.getGatherMult(owner, 'oil') * this.pacingMult);
          owner.resources.oil += oilAmt;
          if (!owner.isBot) {
            this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.5, ownerId: owner.id, text: `+${oilAmt} Oil`, color: '#94a3b8' });
          }
        } else {
          const foodAmt = Math.round((node.kind === 'whale' ? 12 : 14) * this.getGatherMult(owner, 'food') * this.pacingMult);
          owner.resources.food += foodAmt;
          if (node.kind === 'whale') {
            const wealthAmt = Math.round(10 * this.getGatherMult(owner, 'wealth') * this.pacingMult);
            owner.resources.wealth += wealthAmt;
            if (!owner.isBot) {
              this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.5, ownerId: owner.id, text: `+${foodAmt}F +${wealthAmt}W`, color: '#38bdf8' });
            }
          }
        }
      }
    }
  }

  private handleUnitAbility(
    player: PlayerState,
    msg: Extract<ClientMessage, { type: 'cmd_unit_ability' }>,
  ): string | null {
    const u = this.units.get(msg.unitId);
    if (!u || u.ownerId !== player.id || u.garrisonedIn) return 'Invalid unit';
    const remCd = u.abilityCooldowns?.[msg.ability] ?? 0;
    if (remCd > 0) return `Ability on cooldown (${Math.ceil(remCd)}s)`;
    if (!u.abilityCooldowns) u.abilityCooldowns = {};

    const setCd = (sec: number) => {
      u.abilityCooldowns![msg.ability] = sec;
    };

    if (u.type === 'general') {
      const r = 6.5;
      if (msg.ability === 'entrench') {
        let affected = 0;
        for (const f of this.units.values()) {
          if (f.garrisonedIn || (f.ownerId !== player.id && !player.allies.includes(f.ownerId))) continue;
          if (f.type === 'light_infantry' || f.type === 'heavy_infantry' || f.type === 'ranged' || f.type === 'siege' || f.type === 'anti_air') {
            if (dist(u.x, u.y, f.x, f.y) <= r) {
              f.entrenchedUntil = this.elapsedSec + 15;
              affected++;
            }
          }
        }
        setCd(25);
        this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.6, ownerId: player.id, text: `Entrench! (${affected})`, color: '#93c5fd' });
        return null;
      }
      if (msg.ability === 'forced_march') {
        let affected = 0;
        for (const f of this.units.values()) {
          if (f.garrisonedIn || (f.ownerId !== player.id && !player.allies.includes(f.ownerId))) continue;
          const def = UNITS[f.type];
          if (!def.isFlying && !def.isNaval && dist(u.x, u.y, f.x, f.y) <= r) {
            f.forcedMarchUntil = this.elapsedSec + 12;
            affected++;
          }
        }
        setCd(25);
        this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.6, ownerId: player.id, text: `Forced March! (${affected})`, color: '#facc15' });
        return null;
      }
      if (msg.ability === 'ambush') {
        let affected = 0;
        for (const f of this.units.values()) {
          if (f.garrisonedIn || (f.ownerId !== player.id && !player.allies.includes(f.ownerId))) continue;
          if (f.type === 'light_infantry' || f.type === 'heavy_infantry' || f.type === 'ranged' || f.type === 'light_cavalry' || f.type === 'cavalry') {
            if (dist(u.x, u.y, f.x, f.y) <= r) {
              f.ambushUntil = this.elapsedSec + 12;
              f.stealthed = true;
              affected++;
            }
          }
        }
        setCd(35);
        this.pushEvent({ kind: 'floating_text', x: u.x, y: u.y - 0.6, ownerId: player.id, text: `Ambush! (${affected})`, color: '#a78bfa' });
        return null;
      }
      if (msg.ability === 'decoy_army') {
        const cx = msg.x !== undefined ? clamp(msg.x, 1, MAP_WIDTH - 1) : u.x;
        const cy = msg.y !== undefined ? clamp(msg.y, 1, MAP_HEIGHT - 1) : u.y;
        const baseX = dist(u.x, u.y, cx, cy) <= 7 ? cx : u.x;
        const baseY = dist(u.x, u.y, cx, cy) <= 7 ? cy : u.y;
        for (let i = 0; i < 3; i++) {
          const ang = (i / 3) * Math.PI * 2;
          const d = this.spawnUnit(player.id, 'heavy_infantry', baseX + Math.cos(ang) * 1.1, baseY + Math.sin(ang) * 1.1);
          d.hp = 1;
          d.maxHp = 1;
          d.isDecoy = true;
          d.decoyExpiresAt = this.elapsedSec + 18;
        }
        setCd(40);
        this.pushEvent({ kind: 'floating_text', x: baseX, y: baseY - 0.6, ownerId: player.id, text: 'Decoy Army!', color: '#c084fc' });
        return null;
      }
      return 'General cannot use that ability';
    }

    if (u.type === 'spy') {
      if (msg.ability === 'bribe') {
        let target: UnitState | undefined = msg.targetId ? this.units.get(msg.targetId) : undefined;
        if (!target) {
          let bestD = 6.5;
          for (const o of this.units.values()) {
            if (o.garrisonedIn || o.ownerId === player.id || player.allies.includes(o.ownerId)) continue;
            const oDef = UNITS[o.type];
            if (o.type === 'general' || o.type === 'spy' || oDef.isNaval || oDef.isFlying || o.isDecoy) continue;
            const d = dist(u.x, u.y, o.x, o.y);
            if (d <= bestD) { bestD = d; target = o; }
          }
        }
        if (!target || target.ownerId === player.id || player.allies.includes(target.ownerId)) return 'No enemy land unit in range to bribe (6.5 tiles)';
        const tDef = UNITS[target.type];
        if (target.type === 'general' || target.type === 'spy' || tDef.isNaval || tDef.isFlying || target.isDecoy) return 'Cannot bribe that unit';
        if (dist(u.x, u.y, target.x, target.y) > 6.5) return 'Target out of Bribe range';
        if (!this.spend(player, { wealth: 120 })) return 'Need 120 Wealth to Bribe';
        target.ownerId = player.id;
        target.state = 'idle';
        target.targetId = undefined;
        target.attackMove = false;
        target.path = undefined;
        setCd(30);
        this.pushEvent({ kind: 'floating_text', x: target.x, y: target.y - 0.6, ownerId: player.id, text: 'Bribed!', color: '#facc15' });
        return null;
      }
      if (msg.ability === 'informer') {
        let rx = msg.x ?? u.x;
        let ry = msg.y ?? u.y;
        if (msg.targetId) {
          const tu = this.units.get(msg.targetId);
          const tb = this.buildings.get(msg.targetId);
          if (tu) { rx = tu.x; ry = tu.y; }
          else if (tb) { const bc = buildingCenter(tb); rx = bc.x; ry = bc.y; }
        } else if (msg.x === undefined) {
          const nearB = this.findNearestEnemyBuilding(player, u.x, u.y, 12);
          const nearU = this.findNearestEnemyUnit(player, u.x, u.y, 12, true, true, true);
          if (nearB) { const bc = buildingCenter(nearB); rx = bc.x; ry = bc.y; }
          else if (nearU) { rx = nearU.x; ry = nearU.y; }
        }
        this.informerReveals.push({ ownerId: player.id, x: rx, y: ry, radius: 9.0, expiresAt: this.elapsedSec + 20 });
        setCd(25);
        this.pushEvent({ kind: 'floating_text', x: rx, y: ry - 0.6, ownerId: player.id, text: 'Informer Planted (20s)!', color: '#38bdf8' });
        return null;
      }
      if (msg.ability === 'counter_intel') {
        let eliminated = 0;
        for (const o of Array.from(this.units.values())) {
          if (o.garrisonedIn || o.ownerId === player.id || player.allies.includes(o.ownerId)) continue;
          if (o.type === 'spy' && dist(u.x, u.y, o.x, o.y) <= 7.0) {
            o.stealthed = false;
            this.pushEvent({ kind: 'unit_death', x: o.x, y: o.y, ownerId: o.ownerId });
            this.removeUnit(o);
            eliminated++;
          }
        }
        setCd(25);
        this.pushEvent({
          kind: 'floating_text',
          x: u.x,
          y: u.y - 0.6,
          ownerId: player.id,
          text: eliminated > 0 ? `Counter-Intel: ${eliminated} Spy neutralized!` : 'Counter-Intel Sweep',
          color: '#c084fc',
        });
        return null;
      }
      return 'Spy cannot use that ability';
    }
    return 'Unit has no active abilities';
  }

  private assignScoutExploreTarget(u: UnitState, owner: PlayerState) {
    const canEmbark = this.hasBuiltDock(owner.id);

    // 1. Prioritize nearest unclaimed Ancient Ruin
    const unclaimed = this.ancientRuins
      .filter((r) => !r.claimed)
      .sort((a, b) => dist(u.x, u.y, a.x + 0.5, a.y + 0.5) - dist(u.x, u.y, b.x + 0.5, b.y + 0.5));
    for (const ruin of unclaimed) {
      const path = this.findPath(u.x, u.y, ruin.x + 0.5, ruin.y + 0.5, false, false, canEmbark);
      if (path.length > 0) {
        u.state = 'move';
        u.targetPos = { x: ruin.x + 0.5, y: ruin.y + 0.5 };
        u.path = path;
        return;
      }
    }

    // 2. Seek nearest unexplored fog tile on a coarse 3-tile grid
    const explored = this.exploredMaps.get(owner.id);
    if (explored) {
      const frontier: Array<{ x: number; y: number; d: number }> = [];
      for (let y = 2; y < MAP_HEIGHT - 2; y += 3) {
        for (let x = 2; x < MAP_WIDTH - 2; x += 3) {
          if (explored[y * MAP_WIDTH + x]) continue;
          if (!this.isWalkable(x, y, false, false) && !(canEmbark && this.mapData.tiles[y * MAP_WIDTH + x] === 'water')) continue;
          const d = dist(u.x, u.y, x + 0.5, y + 0.5);
          if (d >= 3) frontier.push({ x, y, d });
        }
      }
      frontier.sort((a, b) => a.d - b.d);
      for (let i = 0; i < Math.min(12, frontier.length); i++) {
        const f = frontier[i];
        const path = this.findPath(u.x, u.y, f.x + 0.5, f.y + 0.5, false, false, canEmbark);
        if (path.length > 0) {
          u.state = 'move';
          u.targetPos = { x: f.x + 0.5, y: f.y + 0.5 };
          u.path = path;
          return;
        }
      }
    }

    // 3. Fallback if map is completely explored
    for (let attempt = 0; attempt < 20; attempt++) {
      const rx = Math.floor(Math.random() * MAP_WIDTH);
      const ry = Math.floor(Math.random() * MAP_HEIGHT);
      if (!this.isWalkable(rx, ry, false, false) && !(canEmbark && this.mapData.tiles[ry * MAP_WIDTH + rx] === 'water')) continue;
      const d = dist(u.x, u.y, rx + 0.5, ry + 0.5);
      if (d < 10) continue;
      const path = this.findPath(u.x, u.y, rx + 0.5, ry + 0.5, false, false, canEmbark);
      if (path.length > 0) {
        u.state = 'move';
        u.targetPos = { x: rx + 0.5, y: ry + 0.5 };
        u.path = path;
        break;
      }
    }
  }

  private performUnitAttack(u: UnitState, owner: PlayerState, tu?: UnitState, tb?: BuildingState) {
    if (u.ambushUntil !== undefined) {
      u.ambushUntil = undefined;
      u.stealthed = false;
    }
    if (u.type === 'submarine') {
      u.revealUntil = this.elapsedSec + 2.5;
      u.stealthed = false;
    }
    const def = UNITS[u.type];
    const auraMult = this.hasFriendlyGeneralAura(u, owner) ? 1.15 : 1.0;
    const baseDmg = u.isDecoy ? 0 : this.getUnitAttack(owner, u.type) * auraMult;
    u.recoil = 1.0;

    if (tu) {
      const mult = getCombatMultiplier(u.type, tu.type);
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
      if (u.type === 'spy') {
        if (tb.queue.length > 0) {
          tb.queue[0].progress = Math.max(0, tb.queue[0].progress - 0.35);
        }
        this.pushEvent({ kind: 'floating_text', x: bc.x, y: bc.y - 0.5, ownerId: owner.id, text: 'Sabotaged!', color: '#c084fc' });
      }
      const evKind = u.type === 'siege' || Boolean(UNITS[u.type].isNaval) ? 'cannon_boom' : u.type === 'ranged' ? (owner.age >= 3 ? 'musket_shot' : 'arrow_shot') : 'melee_hit';
      this.pushEvent({ kind: evKind, x: u.x, y: u.y, tx: bc.x, ty: bc.y, ownerId: owner.id });
    }
  }

  private damageUnit(u: UnitState, dmg: number, attackerId: string, _sourceType: string) {
    const defenderOwner = this.players.get(u.ownerId);
    let finalDmg = defenderOwner && this.hasFriendlyGeneralAura(u, defenderOwner) ? dmg / 1.15 : dmg;
    if (u.entrenchedUntil && this.elapsedSec < u.entrenchedUntil) {
      finalDmg /= 1.35;
    }
    u.hp -= finalDmg;
    u.lastHitTime = this.elapsedSec;
    // Aircraft Carrier auto-scrambles docked Fighters for air cover when attacked
    if (u.hp > 0 && u.type === 'aircraft_carrier' && defenderOwner && u.storedAircraftIds && u.storedAircraftIds.length > 0) {
      const dockedFighterId = u.storedAircraftIds.find((aid) => this.units.get(aid)?.type === 'fighter');
      if (dockedFighterId) {
        const fighter = this.units.get(dockedFighterId)!;
        this.undockFromCarrier(fighter);
        fighter.homeId = u.id;
        fighter.patrolCenter = { x: u.x, y: u.y };
        fighter.state = 'move';
        fighter.targetPos = { x: clamp(u.x + 1.8, 0.5, MAP_WIDTH - 0.5), y: clamp(u.y + 1.8, 0.5, MAP_HEIGHT - 0.5) };
      }
    }
    // Idle combat units immediately retaliate against nearby attackers
    if (u.hp > 0 && u.state === 'idle' && defenderOwner && UNITS[u.type]?.isCombat && !UNITS[u.type]?.isFlying) {
      const def = UNITS[u.type];
      const canDetect = u.type === 'scout' || u.type === 'spy' || u.type === 'light_ship' || u.type === 'aircraft_carrier';
      const threat = this.findNearestEnemyUnit(defenderOwner, u.x, u.y, Math.max(def.range + 4.5, 8.5), Boolean(def.isNaval) || canAttackNaval(u.type), Boolean(def.canTargetAir), canDetect);
      if (threat) {
        const route = def.isNaval ? this.findNavalFiringRoute(u, threat, 0.35) : undefined;
        if (!def.isNaval || route) {
          u.state = 'attack';
          u.targetId = threat.id;
          if (route) {
            u.targetPos = route.target;
            u.path = route.path;
          }
        }
      }
    }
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
          this.releaseGarrison(b);
          b.ownerId = attackerId;
          b.hp = Math.round(b.maxHp * 0.45);
          b.queue = [];
          b.assimilationTimer = 25;
          this.territoryDirty = true;
          this.pushEvent({ kind: 'city_captured', x: bc.x, y: bc.y, ownerId: attackerId, text: `Captured ${b.cityName ?? 'City'}! Assimilating (25s)` });
          this.checkIfNoCities(oldOwner);
        }
      } else {
        this.releaseGarrison(b);
        this.buildings.delete(b.id);
        if (b.type === 'airbase') {
          this.handleAirHomeDestroyed(b.id, b.ownerId, bc);
        }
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
    if (isNuke) {
      this.armageddonCount = Math.max(0, this.armageddonCount - 1);
      this.pushEvent({
        kind: 'floating_text',
        x: m.targetX,
        y: m.targetY - 1.0,
        ownerId: m.ownerId,
        text: `ARMAGEDDON COUNTER: ${this.armageddonCount}`,
        color: '#ef4444',
      });
      if (this.armageddonCount <= 0) {
        this.phase = 'ended';
        this.winner = {
          playerId: '',
          playerName: 'Armageddon — All Nations Defeated',
          nation: 'aurelia',
          reason: 'armageddon',
        };
      }
    }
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

  private findNearestEnemyUnit(owner: PlayerState, x: number, y: number, maxRange: number, sourceIsNaval: boolean, canTargetAir = false, canDetectStealth = false): UnitState | undefined {
    let best: UnitState | undefined;
    let bestD = maxRange;
    for (const u of this.units.values()) {
      if (u.garrisonedIn || u.ownerId === owner.id) continue;
      if (!owner.atWarWith.includes(u.ownerId)) continue;
      if (u.stealthed && !canDetectStealth) continue;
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
      if (b.type === 'city' && b.assimilationTimer && b.assimilationTimer > 0) continue;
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
      p.cityCap = getMaxCitiesForPlayer(p.techs.civic);
      p.territoryTiles = 0;
      p.wonderOwner = false;
      p.totalTechsCount = p.techs.military + p.techs.civic + p.techs.commerce + p.techs.science;
      p.caravanCap = 1 + p.techs.commerce + NATIONS[p.nation].extraCaravanCap + getMarketExtraCaravanCap(p.techs);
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
      // Built buildings raise the population cap (City +12, Farm +1, military buildings +2, Fort +4, Wonder +6)
      p.popCap += BUILDINGS[b.type].popBonus ?? 0;
    }
    for (const p of this.players.values()) {
      p.popCap = Math.min(MAX_POP_CAP, p.popCap);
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
      if (!u.isDecoy) p.pop += UNITS[u.type].popCost;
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

  /** Compute live vision mask (MAP_WIDTH * MAP_HEIGHT) for a player and their allies. */
  getVisibilityMask(playerId: string): Uint8Array {
    const vis = new Uint8Array(MAP_WIDTH * MAP_HEIGHT);
    const viewer = this.players.get(playerId);
    if (!viewer) return vis;
    const friendlyIds = new Set<string>([playerId, ...viewer.allies]);

    for (let i = 0; i < this.territory.length && i < vis.length; i++) {
      if (friendlyIds.has(this.territory[i])) vis[i] = 1;
    }

    const reveal = (cx: number, cy: number, radius: number) => {
      const r2 = radius * radius;
      const x0 = Math.max(0, Math.floor(cx - radius));
      const x1 = Math.min(MAP_WIDTH - 1, Math.ceil(cx + radius));
      const y0 = Math.max(0, Math.floor(cy - radius));
      const y1 = Math.min(MAP_HEIGHT - 1, Math.ceil(cy + radius));
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          if (dx * dx + dy * dy <= r2) vis[y * MAP_WIDTH + x] = 1;
        }
      }
    };

    for (const b of this.buildings.values()) {
      if (!friendlyIds.has(b.ownerId)) continue;
      const bOwner = this.players.get(b.ownerId);
      let visR = BUILDINGS[b.type]?.vision ?? 5;
      if (b.type === 'airbase' && bOwner?.techs.special['air_radar_3']) visR += 3;
      reveal(b.tx + b.size * 0.5, b.ty + b.size * 0.5, visR);
    }

    for (const u of this.units.values()) {
      if (u.garrisonedIn || !friendlyIds.has(u.ownerId)) continue;
      const uOwner = this.players.get(u.ownerId);
      let visR = getUnitVision(u.type, uOwner?.age ?? 0);
      if (UNITS[u.type]?.isFlying && uOwner?.techs.special['air_radar_3']) visR += 3;
      reveal(u.x, u.y, visR);
    }

    for (const inf of this.informerReveals) {
      if (friendlyIds.has(inf.ownerId) && this.elapsedSec < inf.expiresAt) {
        reveal(inf.x, inf.y, inf.radius);
      }
    }

    return vis;
  }

  /** Whether unit u is visible to viewerId under live Fog of War & stealth rules. */
  isUnitVisibleTo(u: UnitState, viewerId: string, visMask?: Uint8Array): boolean {
    if (this.phase === 'ended') return true;
    const viewer = this.players.get(viewerId);
    if (!viewer || viewer.eliminated) return true;
    if (u.ownerId === viewerId || viewer.allies.includes(u.ownerId)) return true;
    if (u.stealthed) return false;
    const mask = visMask ?? this.getVisibilityMask(viewerId);
    const tx = clamp(Math.floor(u.x), 0, MAP_WIDTH - 1);
    const ty = clamp(Math.floor(u.y), 0, MAP_HEIGHT - 1);
    return mask[ty * MAP_WIDTH + tx] === 1;
  }

  /** Return a shallow-filtered view of a snapshot with enemy units outside viewerId's live sight removed. */
  filterSnapshotForPlayer(snap: GameSnapshot, viewerId: string): GameSnapshot {
    if (this.phase === 'ended') return snap;
    const viewer = this.players.get(viewerId);
    if (!viewer || viewer.eliminated) return snap;
    const mask = this.getVisibilityMask(viewerId);
    return {
      ...snap,
      units: snap.units.filter((u) => this.isUnitVisibleTo(u, viewerId, mask)),
    };
  }

  getSnapshot(full = false, options?: { preserveQueues?: boolean; viewerId?: string }): GameSnapshot {
    const preserve = Boolean(options?.preserveQueues);
    const events = preserve ? [] : this.events;
    if (!preserve) this.events = [];
    const roadUpdates = preserve ? [] : this.pendingRoadUpdates;
    if (!preserve) this.pendingRoadUpdates = [];

    const allUnits = Array.from(this.units.values()).filter((u) => !u.garrisonedIn);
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
      units: allUnits,
      missiles: Array.from(this.missiles.values()),
      territory: [...this.territory],
      rareResources: this.rareResources.map((s) => ({ ...s })),
      waterResources: this.waterResources.map((w) => ({ ...w })),
      ancientRuins: this.ancientRuins.map((r) => ({ ...r })),
      armageddonCount: this.armageddonCount,
      market: {
        buyPrice: { ...this.market.buyPrice },
        sellPrice: { ...this.market.sellPrice },
      },
      events,
      winner: this.winner,
      diplomacyProposals: this.diplomacyProposals.map((p) => ({ ...p })),
      diplomacyRelations: Array.from(this.diplomacyRelations.entries()).map(([key, score]) => {
        const [playerA, playerB] = key.split('|');
        return { playerA, playerB, score } as DiplomacyRelation;
      }),
    };

    if (full) {
      snap.roads = Array.from(this.roads).map((s) => {
        const [x, y] = s.split(',').map(Number);
        return { x, y };
      });
    } else if (roadUpdates.length > 0) {
      snap.roadUpdates = roadUpdates;
    }

    return options?.viewerId ? this.filterSnapshotForPlayer(snap, options.viewerId) : snap;
  }
}
