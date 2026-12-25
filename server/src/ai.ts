import {
  AGES,
  BUILDINGS,
  LIBRARY_TRACKS,
  MAP_HEIGHT,
  MAP_WIDTH,
  UNITS,
} from '../../shared/gameData.js';
import type { BuildingType, LibraryTrack, UnitType } from '../../shared/types.js';
import type { GameSimulation } from './simulation.js';

export function runBotAI(sim: GameSimulation) {
  if (sim.phase !== 'playing') return;
  // Run AI decisions every 1.2s (12 ticks)
  if (sim.tick % 12 !== 0) return;

  for (const player of sim.players.values()) {
    if (!player.isBot || player.eliminated) continue;

    const myBuildings = Array.from(sim.buildings.values()).filter((b) => b.ownerId === player.id);
    const myUnits = Array.from(sim.units.values()).filter((u) => u.ownerId === player.id);
    const myCities = myBuildings.filter((b) => b.type === 'city' && b.built);
    const cap = myCities[0];
    if (!cap) continue;

    const countB = (t: BuildingType) => myBuildings.filter((b) => b.type === t).length;
    const countU = (t: UnitType) => myUnits.filter((u) => u.type === t).length;

    const citizens = myUnits.filter((u) => u.type === 'citizen' && !u.garrisonedIn);
    const idleCitizens = citizens.filter((u) => u.state === 'idle');

    // 1. Train Citizens up to 7
    if (countU('citizen') < 7 && cap.queue.length === 0 && player.pop < player.popCap) {
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: cap.id, unitType: 'citizen' });
    }

    // 2. Build priority order
    const buildIfMissing = (type: BuildingType, maxCount: number): boolean => {
      if (player.age < BUILDINGS[type].minAge) return false;
      if (countB(type) >= maxCount) return false;
      const builder = idleCitizens[0] ?? citizens[0];
      if (!builder) return false;
      const pos = findBuildTile(sim, player.id, cap.tx, cap.ty, type);
      if (!pos) return false;
      const err = sim.handleCommand(player.id, {
        type: 'cmd_build',
        unitIds: [builder.id],
        buildingType: type,
        tx: pos.x,
        ty: pos.y,
      });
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
                            if (myCities.length < 2 && player.resources.timber >= 160 && player.resources.food >= 100) {
                              const pos = findSecondCityTile(sim, player.id, cap.tx, cap.ty);
                              const builder = idleCitizens[0] ?? citizens[0];
                              if (pos && builder) {
                                sim.handleCommand(player.id, {
                                  type: 'cmd_build',
                                  unitIds: [builder.id],
                                  buildingType: 'city',
                                  tx: pos.x,
                                  ty: pos.y,
                                });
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
      const node = findNearestResourceNode(sim, c.x, c.y, player.age >= 1 ? 'mountain' : 'forest');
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

    // 4. Advance Age if ready
    if (!player.advancingAge && player.age < 7) {
      const nextAge = AGES[player.age + 1];
      if (player.totalTechsCount >= nextAge.techReq) {
        sim.handleCommand(player.id, { type: 'cmd_advance_age' });
      }
    }

    // 5. Research Library techs
    const lib = myBuildings.find((b) => b.type === 'library' && b.built);
    if (lib && lib.queue.length < 2) {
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
    if (barracks && barracks.queue.length < 2 && player.pop < player.popCap - 1) {
      const choice: UnitType = Math.random() < 0.4 ? 'light_infantry' : Math.random() < 0.7 ? 'ranged' : 'heavy_infantry';
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: barracks.id, unitType: choice });
    }
    const stable = myBuildings.find((b) => b.type === 'stable' && b.built);
    if (stable && stable.queue.length === 0 && player.pop < player.popCap - 2 && player.age >= 1) {
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: stable.id, unitType: 'cavalry' });
    }
    const siegeF = myBuildings.find((b) => b.type === 'siege_factory' && b.built);
    if (siegeF && siegeF.queue.length === 0 && player.pop < player.popCap - 2 && player.age >= 1) {
      const ut: UnitType = player.age >= 2 && countU('supply_wagon') < 1 ? 'supply_wagon' : 'siege';
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: siegeF.id, unitType: ut });
    }
    const dock = myBuildings.find((b) => b.type === 'dock' && b.built);
    if (dock && dock.queue.length === 0 && player.pop < player.popCap - 2 && countU('warship') < 2) {
      sim.handleCommand(player.id, { type: 'cmd_train', buildingId: dock.id, unitType: 'warship' });
    }
    if (!dock && countB('dock') === 0 && citizens.length > 0) {
      const dPos = findBuildTile(sim, player.id, cap.tx, cap.ty, 'dock');
      if (dPos) {
        sim.handleCommand(player.id, { type: 'cmd_build', unitIds: [citizens[0].id], buildingType: 'dock', tx: dPos.x, ty: dPos.y });
      }
    }

    // 8. Attack wave when army reaches threshold
    const army = myUnits.filter((u) => UNITS[u.type].isCombat && u.type !== 'scout' && !u.garrisonedIn);
    if (army.length >= 6) {
      const enemyCity = Array.from(sim.buildings.values()).find(
        (b) => b.ownerId !== player.id && player.atWarWith.includes(b.ownerId) && b.type === 'city',
      );
      if (enemyCity) {
        const idleArmy = army.filter((u) => u.state === 'idle');
        if (idleArmy.length >= 4) {
          sim.handleCommand(player.id, {
            type: 'cmd_attack',
            unitIds: idleArmy.map((u) => u.id),
            targetId: enemyCity.id,
          });
        }
      }
    }
  }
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

function findNearestResourceNode(sim: GameSimulation, x: number, y: number, preferred: 'forest' | 'mountain' | 'oil_patch') {
  let best = null;
  let bestD = Infinity;
  for (const n of sim.mapData.nodes) {
    const d = Math.hypot(n.x - x, n.y - y) + (n.type === preferred ? 0 : 4);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}
