import {
  AGES,
  BUILDINGS,
  DEV_FREEZE_BOTS,
  LIBRARY_TRACKS,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_SCHOLARS_PER_UNIVERSITY,
  UNITS,
  BOT_DIFFICULTIES,
  normalizeBotDifficulty,
} from '../../shared/gameData.js';
import type { BotDifficultyProfile } from '../../shared/gameData.js';
import type { UnitState } from '../../shared/types.js';
import { hasForestNearby } from '../../shared/entityTree.js';
import type { BuildingType, LibraryTrack, UnitType } from '../../shared/types.js';
import type { GameSimulation } from './simulation.js';

const lastWaveBySim = new WeakMap<GameSimulation, Map<string, number>>();

export function runBotAI(sim: GameSimulation) {
  if (DEV_FREEZE_BOTS) return;
  if (sim.phase !== 'playing') return;
  // Each bot runs on its difficulty's decision cadence (Easy 2.4s, Normal 1.2s, Hard 0.9s, Expert 0.6s).

  for (const player of sim.players.values()) {
    if (!player.isBot || player.eliminated) continue;
    const profile: BotDifficultyProfile = BOT_DIFFICULTIES[normalizeBotDifficulty(player.botDifficulty)];
    if (sim.tick % profile.decisionTicks !== 0) continue;

    const myBuildings = Array.from(sim.buildings.values()).filter((b) => b.ownerId === player.id);
    const myUnits = Array.from(sim.units.values()).filter((u) => u.ownerId === player.id);
    const myCities = myBuildings.filter((b) => b.type === 'city' && b.built);
    const cap = myCities[0];
    if (!cap) continue;

    const countB = (t: BuildingType) => myBuildings.filter((b) => b.type === t).length;
    const countU = (t: UnitType) => myUnits.filter((u) => u.type === t).length;

    const citizens = myUnits.filter((u) => u.type === 'citizen' && !u.garrisonedIn);
    const idleCitizens = citizens.filter((u) => u.state === 'idle');
    const reservedBuilderIds = new Set<string>();

    const nextBuilder = () => citizens.find((u) => u.state !== 'build' && !reservedBuilderIds.has(u.id));

    // 1. Train Citizens up to the difficulty's economy target
    if (countU('citizen') < profile.citizenTarget && cap.queue.length === 0 && player.pop < player.popCap) {
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: cap.id, unitType: 'citizen' });
    }

    // 2. Build priority order
    const buildIfMissing = (type: BuildingType, maxCount: number): boolean => {
      if (player.age < BUILDINGS[type].minAge) return false;
      const unfinished = myBuildings.find((b) => b.type === type && !b.built);
      if (!unfinished && countB(type) >= maxCount) return false;
      if (unfinished && citizens.some((c) => c.state === 'build' && c.targetId === unfinished.id)) return true;
      const builder = nextBuilder();
      if (!builder) return false;
      const pos = unfinished ? { x: unfinished.tx, y: unfinished.ty } : findBuildTile(sim, player.id, cap.tx, cap.ty, type);
      if (!pos) return false;
      const err = sim.handleCommand(player.id, {
        type: 'cmd_build',
        unitIds: [builder.id],
        buildingType: type,
        tx: pos.x,
        ty: pos.y,
      });
      if (err === null) reservedBuilderIds.add(builder.id);
      return err === null;
    };

    if (!buildIfMissing('library', 1)) {
      if (!buildIfMissing('farm', Math.min(5 * myCities.length, 6))) {
        if (!buildIfMissing('woodcutter', 2)) {
          if (!buildIfMissing('market', 1)) {
            if (!buildIfMissing('barracks', 1)) {
              if (!buildIfMissing('temple', 1)) {
                if (!buildIfMissing('tower', 2)) {
                  if (!buildIfMissing('mine', 2)) {
                    if (!buildIfMissing('university', 1)) {
                      if (!buildIfMissing('granary', 1)) {
                        if (!buildIfMissing('stable', 1)) {
                          if (!buildIfMissing('siege_factory', 1)) {
                            const secondCityProject = myBuildings.find((b) => b.type === 'city' && !b.built);
                            if (myCities.length < 2 && player.resources.timber >= 160 && player.resources.food >= 100) {
                              const pos = secondCityProject
                                ? { x: secondCityProject.tx, y: secondCityProject.ty }
                                : findSecondCityTile(sim, player.id, cap.tx, cap.ty);
                              const builder = nextBuilder();
                              const activeBuilder = secondCityProject && citizens.some((c) => c.state === 'build' && c.targetId === secondCityProject.id);
                              if (pos && builder && !activeBuilder) {
                                const err = sim.handleCommand(player.id, {
                                  type: 'cmd_build',
                                  unitIds: [builder.id],
                                  buildingType: 'city',
                                  tx: pos.x,
                                  ty: pos.y,
                                });
                                if (err === null) reservedBuilderIds.add(builder.id);
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // 3. Assign remaining idle citizens to gather
    for (const c of idleCitizens) {
      // The idle list is captured before issuing build orders; don't immediately replace
      // a new construction order with gathering on the same AI tick.
      if (reservedBuilderIds.has(c.id)) continue;
      const node = findNearestResourceNode(sim, c.x, c.y, player.age >= 1 ? 'mountain' : 'forest', player.age >= 5);
      if (node) {
        sim.handleCommand(player.id, {
          type: 'cmd_gather',
          unitIds: [c.id],
          resource: node.type === 'forest' ? 'timber' : node.type === 'mountain' ? 'metal' : 'oil',
          tx: node.x,
          ty: node.y,
        });
      }
    }

    // 4. Advance Age if ready & train Scholars at Universities so Knowledge flows in production mode
    const savingKnowledgeForAgeUp =
      !player.advancingAge &&
      player.age < 7 &&
      player.totalTechsCount >= AGES[player.age + 1].techReq;
    if (savingKnowledgeForAgeUp && sim.elapsedSec >= profile.ageUpDelaySec) {
      sim.handleCommand(player.id, { type: 'cmd_advance_age' });
    }

    const universities = myBuildings.filter((b) => b.type === 'university' && b.built);
    for (const uni of universities) {
      if (uni.scholarsAssigned + uni.queue.length < MAX_SCHOLARS_PER_UNIVERSITY && uni.queue.length < 2 && player.pop < player.popCap) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: uni.id, unitType: 'scholar' });
      } else if (!savingKnowledgeForAgeUp && uni.queue.length === 0) {
        for (const techId of BUILDINGS.university.specialTechs) {
          if (!player.techs.special[techId]) {
            if (sim.handleCommand(player.id, { type: 'cmd_research_special', buildingId: uni.id, techId }) === null) break;
          }
        }
      }
    }

    // 5. Research Library techs (pause Knowledge-spending techs while saving for an Age-up)
    const lib = myBuildings.find((b) => b.type === 'library' && b.built);
    if (lib && lib.queue.length < 2 && !savingKnowledgeForAgeUp) {
      const tracks: Exclude<LibraryTrack, 'age'>[] = ['civic', 'commerce', 'military', 'science'];
      tracks.sort((a, b) => player.techs[a] - player.techs[b]);
      for (const tr of tracks) {
        if (player.techs[tr] < LIBRARY_TRACKS[tr].levels.length) {
          if (sim.handleCommand(player.id, { type: 'cmd_research_library', track: tr }) === null) break;
        }
      }
    }

    // 6. Train Caravan if 2+ cities
    if (myCities.length >= 2 && player.caravanCount < player.caravanCap) {
      const mkt = myBuildings.find((b) => b.type === 'market' && b.built);
      if (mkt && mkt.queue.length === 0) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: mkt.id, unitType: 'caravan' });
      }
    }

    // 7. Train military
    const barracks = myBuildings.find((b) => b.type === 'barracks' && b.built);
    const landMilitary = myUnits.filter((u) => UNITS[u.type].isCombat && !UNITS[u.type].isNaval && !UNITS[u.type].isFlying && u.type !== 'scout').length;
    const underArmyCap = landMilitary < profile.armyCap;
    const enemyArmy = Array.from(sim.units.values()).filter(
      (eu) => eu.ownerId !== player.id && player.atWarWith.includes(eu.ownerId) && UNITS[eu.type].isCombat && !UNITS[eu.type].isNaval,
    );
    if (barracks && barracks.queue.length < 2 && player.pop < player.popCap - 1 && underArmyCap) {
      let choice: UnitType = Math.random() < 0.4 ? 'light_infantry' : Math.random() < 0.7 ? 'ranged' : 'heavy_infantry';
      if (profile.counterCompose && enemyArmy.length > 0) {
        const share = (types: UnitType[]) => enemyArmy.filter((e) => types.includes(e.type)).length / enemyArmy.length;
        // RoN triangle: Heavy Infantry beats Cavalry, Ranged beats Heavy Infantry, Light Infantry/Cavalry beat Ranged.
        if (share(['cavalry', 'light_cavalry']) >= 0.3) choice = 'heavy_infantry';
        else if (share(['heavy_infantry']) >= 0.35) choice = 'ranged';
        else if (share(['ranged']) >= 0.35) choice = 'light_infantry';
      }
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: barracks.id, unitType: choice });
    }
    const stable = myBuildings.find((b) => b.type === 'stable' && b.built);
    if (stable && stable.queue.length === 0 && player.pop < player.popCap - 2 && player.age >= 1 && underArmyCap) {
      const enemyRanged = enemyArmy.filter((e) => e.type === 'ranged' || e.type === 'siege').length;
      const ut: UnitType = profile.counterCompose && enemyArmy.length > 0 && enemyRanged / enemyArmy.length >= 0.3 ? 'light_cavalry' : 'cavalry';
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: stable.id, unitType: ut });
    }
    const siegeF = myBuildings.find((b) => b.type === 'siege_factory' && b.built);
    const needSupplyWagon = player.age >= 2 && countU('supply_wagon') < 1;
    const maxSiege = Math.max(2, Math.floor(profile.armyCap / 5));
    if (siegeF && siegeF.queue.length === 0 && player.pop < player.popCap - 2 && player.age >= 1 && (needSupplyWagon || (underArmyCap && countU('siege') < maxSiege))) {
      const ut: UnitType = needSupplyWagon ? 'supply_wagon' : 'siege';
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: siegeF.id, unitType: ut });
    }
    const dock = myBuildings.find((b) => b.type === 'dock' && b.built);
    if (dock && dock.queue.length === 0 && player.pop < player.popCap - 2) {
      if (countU('fishing_boat') < 1) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: dock.id, unitType: 'fishing_boat' });
      } else if (profile.navalCoordination && navalCounterChoice(sim, player.id, player.age, countU)) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: dock.id, unitType: navalCounterChoice(sim, player.id, player.age, countU)! });
      } else if (countU('light_ship') < 2) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: dock.id, unitType: 'light_ship' });
      } else if (countU('warship') < 3) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: dock.id, unitType: 'warship' });
      } else if (countU('transport_ship') < 1) {
        sim.handleCommand(player.id, { type: 'cmd_train', buildingId: dock.id, unitType: 'transport_ship' });
      }
    }
    // Naval fleet combat & active sea patrol
    const idleCombatShips = myUnits.filter((u) => UNITS[u.type].isNaval && UNITS[u.type].isCombat && u.state === 'idle' && !u.garrisonedIn);
    if (idleCombatShips.length > 0) {
      const enemyShips = Array.from(sim.units.values()).filter(
        (eu) => eu.ownerId !== player.id && player.atWarWith.includes(eu.ownerId) && UNITS[eu.type].isNaval && !eu.stealthed,
      );
      const enemyShip = profile.focusFire ? pickPriorityTarget(enemyShips) : enemyShips[0];
      const enemyDock = !enemyShip
        ? Array.from(sim.buildings.values()).find((eb) => eb.ownerId !== player.id && player.atWarWith.includes(eb.ownerId) && eb.type === 'dock')
        : undefined;
      for (const ship of idleCombatShips) {
        if (enemyShip) {
          sim.handleCommand(player.id, { type: 'cmd_attack', unitIds: [ship.id], targetId: enemyShip.id });
        } else if (enemyDock) {
          sim.handleCommand(player.id, { type: 'cmd_attack', unitIds: [ship.id], targetId: enemyDock.id });
        } else {
          const patrolTarget = findWaterPatrolTile(sim, ship.x, ship.y);
          if (patrolTarget) {
            sim.handleCommand(player.id, { type: 'cmd_attack_move', unitIds: [ship.id], x: patrolTarget.x, y: patrolTarget.y });
          }
        }
      }
    }
    const unfinishedDock = myBuildings.find((b) => b.type === 'dock' && !b.built);
    const activeDockBuilder = unfinishedDock && citizens.some((c) => c.state === 'build' && c.targetId === unfinishedDock.id);
    if (!dock && (!unfinishedDock || !activeDockBuilder) && citizens.length > 0) {
      const dPos = unfinishedDock
        ? { x: unfinishedDock.tx, y: unfinishedDock.ty }
        : countB('dock') === 0 ? findBuildTile(sim, player.id, cap.tx, cap.ty, 'dock') : null;
      const builder = nextBuilder();
      if (dPos && builder) {
        const err = sim.handleCommand(player.id, { type: 'cmd_build', unitIds: [builder.id], buildingType: 'dock', tx: dPos.x, ty: dPos.y });
        if (err === null) reservedBuilderIds.add(builder.id);
      }
    }

    // 8a. Base Defense: immediately rally land combat units against enemies threatening any friendly city
    const landArmy = myUnits.filter((u) => UNITS[u.type].isCombat && !UNITS[u.type].isNaval && u.type !== 'scout' && !u.garrisonedIn);
    let baseThreat: { id: string; x: number; y: number } | undefined;
    for (const c of myCities) {
      const cx = c.tx + c.size * 0.5;
      const cy = c.ty + c.size * 0.5;
      const threats = Array.from(sim.units.values()).filter(
        (eu) => eu.ownerId !== player.id && player.atWarWith.includes(eu.ownerId) && !eu.garrisonedIn && !eu.stealthed && !UNITS[eu.type].isNaval && Math.hypot(eu.x - cx, eu.y - cy) <= 13,
      );
      const threat = profile.focusFire ? pickPriorityTarget(threats) : threats[0];
      if (threat) {
        baseThreat = threat;
        break;
      }
    }
    if (baseThreat && landArmy.length > 0) {
      const defenders = landArmy.filter((u) => u.state === 'idle' || (u.state === 'move' && Math.hypot(u.x - baseThreat!.x, u.y - baseThreat!.y) <= 22));
      if (defenders.length > 0) {
        sim.handleCommand(player.id, {
          type: 'cmd_attack',
          unitIds: defenders.map((u) => u.id),
          targetId: baseThreat.id,
        });
      }
    } else if (landArmy.length >= profile.attackWaveSize && sim.elapsedSec >= profile.raidDelaySec) {
      // 8b. Attack wave with waveCooldownSec gaps between waves (not a constant trickle)
      let waveMap = lastWaveBySim.get(sim);
      if (!waveMap) {
        waveMap = new Map();
        lastWaveBySim.set(sim, waveMap);
      }
      const lastWave = waveMap.get(player.id) ?? -9999;
      if (sim.elapsedSec - lastWave >= profile.waveCooldownSec) {
        const enemyCity = Array.from(sim.buildings.values()).find(
          (b) => b.ownerId !== player.id && player.atWarWith.includes(b.ownerId) && b.type === 'city',
        );
        if (enemyCity) {
          const idleArmy = landArmy.filter((u) => u.state === 'idle');
          if (idleArmy.length >= Math.max(3, profile.attackWaveSize - 1)) {
            sim.handleCommand(player.id, {
              type: 'cmd_attack_move',
              unitIds: idleArmy.map((u) => u.id),
              x: enemyCity.tx + enemyCity.size * 0.5,
              y: enemyCity.ty + enemyCity.size * 0.5,
            });
            waveMap.set(player.id, sim.elapsedSec);
          }
        }
      }
    }
    // Expert/Hard naval coordination: idle combat ships not busy with enemy fleets support the land push
    // by bombarding the enemy's coastal city / dock area.
    if (profile.navalCoordination && landArmy.length >= profile.attackWaveSize) {
      const idleShips = myUnits.filter((u) => UNITS[u.type].isNaval && UNITS[u.type].isCombat && u.state === 'idle' && !u.garrisonedIn);
      const enemyCoast = Array.from(sim.buildings.values()).find(
        (b) => b.ownerId !== player.id && player.atWarWith.includes(b.ownerId) && (b.type === 'dock' || b.type === 'city'),
      );
      if (enemyCoast) {
        for (const ship of idleShips) {
          sim.handleCommand(player.id, { type: 'cmd_attack_move', unitIds: [ship.id], x: enemyCoast.tx + enemyCoast.size * 0.5, y: enemyCoast.ty + enemyCoast.size * 0.5 });
        }
      }
    }
  }
}

/** Expert focus fire: prefer siege & ranged threats, then the most damaged enemy. */
function pickPriorityTarget(candidates: UnitState[]): UnitState | undefined {
  if (candidates.length === 0) return undefined;
  const score = (u: UnitState) => {
    let s = 0;
    if (u.type === 'siege' || u.type === 'bombard_ship') s += 3;
    if (u.type === 'ranged' || u.type === 'light_cavalry') s += 2;
    s += 1 - u.hp / Math.max(1, u.maxHp);
    return s;
  };
  return [...candidates].sort((a, b) => score(b) - score(a))[0];
}

/** Naval triangle counters: Heavy > Light, Light > Sub/Transport, Sub > Heavy. Returns undefined to use the default build order. */
function navalCounterChoice(sim: GameSimulation, botId: string, age: number, countU: (t: UnitType) => number): UnitType | undefined {
  const bot = sim.players.get(botId)!;
  const enemy = Array.from(sim.units.values()).filter((eu) => eu.ownerId !== botId && bot.atWarWith.includes(eu.ownerId) && UNITS[eu.type].isNaval);
  if (enemy.length === 0) return undefined;
  const n = (types: UnitType[]) => enemy.filter((e) => types.includes(e.type)).length;
  if (n(['warship', 'bombard_ship', 'aircraft_carrier']) > n(['light_ship']) && age >= 5 && countU('submarine') < 3) return 'submarine';
  if (n(['submarine', 'transport_ship', 'fishing_boat']) > 0 && countU('light_ship') < 4) return 'light_ship';
  if (n(['light_ship']) > 0 && countU('warship') < 4) return 'warship';
  return undefined;
}

function findBuildTile(sim: GameSimulation, ownerId: string, cx: number, cy: number, type: BuildingType) {
  if (type === 'mine') {
    for (const node of sim.mapData.nodes) {
      if (node.type !== 'mountain') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const tx = node.x + dx;
        const ty = node.y + dy;
        if (tx >= 0 && tx < MAP_WIDTH && ty >= 0 && ty < MAP_HEIGHT) {
          if (sim.mapData.tiles[ty * MAP_WIDTH + tx] === 'grass' && Math.hypot(tx - cx, ty - cy) < 10) {
            return { x: tx, y: ty };
          }
        }
      }
    }
    return null;
  }
  if (type === 'oil_well') {
    for (const node of sim.mapData.nodes) {
      if (node.type === 'oil_patch' && Math.hypot(node.x - cx, node.y - cy) < 12) {
        return { x: node.x, y: node.y };
      }
    }
    return null;
  }
  if (type === 'woodcutter') {
    for (let r = 2; r <= 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (tx < 1 || ty < 1 || tx >= MAP_WIDTH - 1 || ty >= MAP_HEIGHT - 1) continue;
          if (sim.territory[ty * MAP_WIDTH + tx] !== ownerId) continue;
          const tile = sim.mapData.tiles[ty * MAP_WIDTH + tx];
          if (tile !== 'grass' && tile !== 'forest' && tile !== 'plateau') continue;
          if (!hasForestNearby(sim.mapData, tx, ty, 1, 2)) continue;
          let occupied = false;
          for (const b of sim.buildings.values()) {
            if (tx < b.tx + b.size && tx + 1 > b.tx && ty < b.ty + b.size && ty + 1 > b.ty) {
              occupied = true;
              break;
            }
          }
          if (!occupied) return { x: tx, y: ty };
        }
      }
    }
    return null;
  }
  if (type === 'dock') {
    for (let r = 3; r <= 18; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (tx < 1 || ty < 1 || tx >= MAP_WIDTH - 1 || ty >= MAP_HEIGHT - 1) continue;
          if (sim.mapData.tiles[ty * MAP_WIDTH + tx] === 'water' || sim.mapData.tiles[ty * MAP_WIDTH + tx] === 'mountain') continue;
          if (sim.isWaterAdjacent(tx, ty, 1)) return { x: tx, y: ty };
        }
      }
    }
    return null;
  }
  const size = BUILDINGS[type].size;
  for (let r = 2; r <= 7; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 1 || ty < 1 || tx + size >= MAP_WIDTH - 1 || ty + size >= MAP_HEIGHT - 1) continue;
        if (sim.territory[ty * MAP_WIDTH + tx] !== ownerId) continue;
        if (sim.mapData.tiles[ty * MAP_WIDTH + tx] !== 'grass') continue;
        let occupied = false;
        for (const b of sim.buildings.values()) {
          if (tx < b.tx + b.size && tx + size > b.tx && ty < b.ty + b.size && ty + size > b.ty) {
            occupied = true;
            break;
          }
        }
        if (!occupied) return { x: tx, y: ty };
      }
    }
  }
  return null;
}

function findSecondCityTile(sim: GameSimulation, ownerId: string, cx: number, cy: number) {
  for (let r = 7; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 2 || ty < 2 || tx + 2 >= MAP_WIDTH - 2 || ty + 2 >= MAP_HEIGHT - 2) continue;
        const t = sim.mapData.tiles[ty * MAP_WIDTH + tx];
        if (t !== 'grass' && t !== 'plateau') continue;
        const nearOtherCity = Array.from(sim.buildings.values()).some(
          (b) => b.type === 'city' && Math.hypot(b.tx - tx, b.ty - ty) < 6,
        );
        if (nearOtherCity) continue;
        if (sim.territory[ty * MAP_WIDTH + tx] && sim.territory[ty * MAP_WIDTH + tx] !== ownerId) continue;
        return { x: tx, y: ty };
      }
    }
  }
  return null;
}

function findNearestResourceNode(sim: GameSimulation, x: number, y: number, preferred: 'forest' | 'mountain' | 'oil_patch', allowOil = false) {
  let best = null;
  let bestD = Infinity;
  for (const n of sim.mapData.nodes) {
    if (n.type === 'oil_patch' && !allowOil) continue;
    const d = Math.hypot(n.x - x, n.y - y) + (n.type === preferred ? 0 : 4);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

function findWaterPatrolTile(sim: GameSimulation, x: number, y: number) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 6 + Math.random() * 14;
    const tx = Math.floor(x + Math.cos(angle) * dist);
    const ty = Math.floor(y + Math.sin(angle) * dist);
    if (tx < 1 || ty < 1 || tx >= MAP_WIDTH - 1 || ty >= MAP_HEIGHT - 1) continue;
    if (sim.mapData.tiles[ty * MAP_WIDTH + tx] === 'water') {
      return { x: tx + 0.5, y: ty + 0.5 };
    }
  }
  return null;
}
