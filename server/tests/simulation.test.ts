import assert from 'node:assert/strict';
import { AGES, TICK_DT, WONDER_HOLD_SECONDS, getScaledAgeCost } from '../../shared/gameData.js';
import { runBotAI } from '../src/ai.js';
import { GameSimulation } from '../src/simulation.js';

function stepSeconds(sim: GameSimulation, sec: number) {
  const ticks = Math.round(sec / TICK_DT);
  for (let i = 0; i < ticks; i++) sim.step(TICK_DT);
}

console.log('Running Epochs of Dominion headless simulation tests...');

// 1. Setup game with 2 players (Aurelia vs Vespera) on river_crossing
{
  const sim = new GameSimulation(
    'TEST',
    { mapId: 'river_crossing', pacing: 'blitz', wonderVictory: true, maxPlayers: 2 },
    [
      { id: 'p1', name: 'Alice', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'Bob', nation: 'vespera', isBot: false, connected: true, slotIndex: 1 },
    ],
  );

  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  assert.equal(p1.nation, 'aurelia');
  assert.equal(p2.nation, 'vespera');

  // Vespera starts with a Market and +1 Caravan cap
  const p2Market = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p2' && b.type === 'market');
  assert.ok(p2Market, 'Vespera must start with a Market');
  assert.equal(p2.caravanCap, 2, 'Vespera must have +1 Caravan cap (2 total at Commerce 0)');
  assert.equal(p1.caravanCap, 1, 'Aurelia base Caravan cap should be 1');

  // Map dimensions & open ocean check (bridges removed in favor of naval crossings)
  assert.equal(sim.mapData.width, 92);
  assert.equal(sim.mapData.height, 64);
  assert.ok(!sim.mapData.tiles.includes('bridge'), 'river_crossing must be bridge-free for naval play');
  assert.ok(sim.mapData.tiles.includes('water'), 'river_crossing must have water');
  console.log('  [PASS] Nation bonuses & river_crossing map generation');

  // 2. Caravan Wealth Loop & Road Painting
  const p2Cap = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p2' && b.type === 'city')!;
  const p2City2 = sim.spawnBuilding('p2', 'city', 20, 18, true, false);
  sim.recomputeTerritory();
  const wealthBefore = p2.resources.wealth;
  const err = sim.handleCommand('p2', { type: 'cmd_train', buildingId: p2Market!.id, unitType: 'caravan' });
  assert.equal(err, null, `Caravan train should succeed, got: ${err}`);
  stepSeconds(sim, 18); // train + drive between cities
  const caravan = Array.from(sim.units.values()).find((u) => u.ownerId === 'p2' && u.type === 'caravan');
  assert.ok(caravan, 'Caravan should have spawned');
  assert.ok(caravan!.caravan, 'Caravan should have an auto-assigned route');
  assert.ok(sim.roads.size > 0, 'Caravan must paint persistent road tiles');
  assert.ok(p2.resources.wealth > wealthBefore, 'Caravan loop must generate Wealth');
  console.log(`  [PASS] Caravan wealth loop (${sim.roads.size} road tiles painted, wealth ${wealthBefore.toFixed(0)} -> ${p2.resources.wealth.toFixed(0)})`);

  // 3. Age Advancement & Tech Gate
  const p1Lib = sim.spawnBuilding('p1', 'library', 2, 4, true, false);
  assert.ok(p1Lib);
  // Trying to advance age with 0 techs should fail
  const blocked = sim.handleCommand('p1', { type: 'cmd_advance_age' });
  assert.ok(blocked && blocked.includes('Need 2'), `Should enforce 2-tech gate, got: ${blocked}`);
  // Give Aurelia 2 techs and food
  p1.techs.military = 1;
  p1.techs.civic = 1;
  p1.resources.food = 400;
  sim.recomputeDerivedStats();
  const ok = sim.handleCommand('p1', { type: 'cmd_advance_age' });
  assert.equal(ok, null, `Age-up should start, got: ${ok}`);
  assert.equal(p1.advancingAge, true);
  stepSeconds(sim, 15);
  assert.equal(p1.age, 1, 'Aurelia should have advanced to Classical Age (1)');
  console.log('  [PASS] Library tech gate & Age advancement (Ancient -> Classical)');

  // 4. Catch-up rule
  const normalCost = AGES[2].cost;
  const discountedCost = getScaledAgeCost(2, 3); // rival is 2+ ages ahead
  assert.equal(discountedCost.knowledge, Math.round((normalCost.knowledge ?? 0) * 0.6));
  assert.equal(discountedCost.food, Math.round((normalCost.food ?? 0) * 0.8));
  console.log('  [PASS] Catch-up discount rule (-40% Knowledge, -20% other)');

  // 5. Combat destruction & Capital Elimination
  const p1Soldier = sim.spawnUnit('p1', 'siege', p2Cap.tx - 1, p2Cap.ty + 1);
  p1Soldier.attackCooldown = 0;
  const p2CapBefore = p2Cap.hp;
  sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [p1Soldier.id], targetId: p2Cap.id });
  stepSeconds(sim, 5);
  assert.ok(p2Cap.hp < p2CapBefore, 'Siege should damage enemy Capital');
  // Spawn more siege to destroy capital
  for (let i = 0; i < 6; i++) {
    const s = sim.spawnUnit('p1', 'siege', p2Cap.tx - 1.5, p2Cap.ty + i * 0.5);
    sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [s.id], targetId: p2Cap.id });
  }
  stepSeconds(sim, 35);
  assert.equal(p2.eliminated, true, 'Losing Capital must eliminate player');
  assert.equal(sim.phase, 'ended', 'Last surviving player should win');
  assert.equal(sim.winner?.playerId, 'p1');
  assert.ok(p2City2);
  console.log('  [PASS] Combat destruction, Capital elimination & Victory detection');
}

// Construction projects keep their IDs and can be resumed after workers change orders.
{
  const sim = new GameSimulation(
    'BUILD',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const p1 = sim.players.get('p1')!;
  p1.resources.timber = 1000;
  const citizen = Array.from(sim.units.values()).find((unit) => unit.ownerId === 'p1' && unit.type === 'citizen')!;
  const city = Array.from(sim.buildings.values()).find((building) => building.ownerId === 'p1' && building.type === 'city')!;

  const findWoodcutterSite = () => {
    let best: { x: number; y: number; distance: number } | undefined;
    for (let y = 0; y < sim.mapData.height; y++) {
      for (let x = 0; x < sim.mapData.width; x++) {
        const terrain = sim.mapData.tiles[y * sim.mapData.width + x];
        if (terrain === 'water' || terrain === 'bridge' || terrain === 'mountain') continue;
        if (sim.territory[y * sim.mapData.width + x] !== 'p1') continue;
        let occupied = false;
        for (const building of sim.buildings.values()) {
          if (x < building.tx + building.size && x + 1 > building.tx && y < building.ty + building.size && y + 1 > building.ty) {
            occupied = true;
            break;
          }
        }
        if (occupied) continue;
        const distance = Math.hypot(x + 0.5 - citizen.x, y + 0.5 - citizen.y);
        if (!best || distance < best.distance) best = { x, y, distance };
      }
    }
    return best;
  };

  const firstSite = findWoodcutterSite();
  assert.ok(firstSite, 'A citizen should have a valid Woodcutter site in owned territory');
  const noBuilderError = sim.handleCommand('p1', {
    type: 'cmd_build', unitIds: [], buildingType: 'woodcutter', tx: firstSite!.x, ty: firstSite!.y,
  });
  assert.ok(noBuilderError?.includes('Citizen'), 'A new project should require a valid citizen assignment');
  assert.equal(sim.handleCommand('p1', {
    type: 'cmd_build', unitIds: [citizen.id], buildingType: 'woodcutter', tx: firstSite!.x, ty: firstSite!.y,
  }), null);
  const firstProject = Array.from(sim.buildings.values()).find((building) =>
    building.ownerId === 'p1' && building.type === 'woodcutter' && building.tx === firstSite!.x && building.ty === firstSite!.y,
  )!;
  stepSeconds(sim, 3);
  const savedProgress = firstProject.buildProgress;
  assert.ok(savedProgress > 0 && savedProgress < 1, `First project should have partial progress, got ${savedProgress}`);

  const secondSite = findWoodcutterSite();
  assert.ok(secondSite, 'A second valid Woodcutter site should be available');
  assert.equal(sim.handleCommand('p1', {
    type: 'cmd_build', unitIds: [citizen.id], buildingType: 'woodcutter', tx: secondSite!.x, ty: secondSite!.y,
  }), null);
  const secondProject = Array.from(sim.buildings.values()).find((building) =>
    building.ownerId === 'p1' && building.type === 'woodcutter' && building.id !== firstProject.id &&
    building.tx === secondSite!.x && building.ty === secondSite!.y,
  )!;
  assert.equal(citizen.targetId, secondProject.id, 'Builder assignment should point to the second project ID');
  assert.equal(firstProject.buildProgress, savedProgress, 'Leaving a site should preserve its partial progress');

  const timberBeforeResume = p1.resources.timber;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_repair', unitIds: [citizen.id], buildingId: firstProject.id }), null);
  assert.equal(citizen.targetId, firstProject.id, 'Resume Build should assign the citizen to the original project ID');
  assert.equal(firstProject.buildProgress, savedProgress, 'Resume should preserve existing construction progress');
  assert.equal(p1.resources.timber, timberBeforeResume, 'Resuming a project should not charge its build cost again');

  assert.equal(sim.handleCommand('p1', {
    type: 'cmd_build', unitIds: [citizen.id], buildingType: 'woodcutter', tx: firstSite!.x, ty: firstSite!.y,
  }), null);
  assert.equal(citizen.targetId, firstProject.id, 'A build order on an unfinished footprint should resume by project ID');
  stepSeconds(sim, 20);
  assert.equal(firstProject.built, true, 'A resumed project should finish normally');

  p1.atWarWith = [];
  sim.players.get('p2')!.atWarWith = [];
  const p2City = Array.from(sim.buildings.values()).find((building) => building.ownerId === 'p2' && building.type === 'city')!;
  const attackError = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [citizen.id], targetId: p2City.id });
  assert.ok(attackError?.includes('combat unit'), 'Civilian workers must not receive military attack orders');
  assert.equal(p1.atWarWith.includes('p2'), false, 'A civilian-only attack order must not declare war');
  console.log(`  [PASS] Project resume by building ID (${firstProject.id}, ${Math.round(firstProject.buildProgress * 100)}%) and civilian/military order rules`);
}

// 6. Wonder Victory
{
  const sim = new GameSimulation(
    'WOND',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: true, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'verdant', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const w = sim.spawnBuilding('p1', 'wonder', 8, 8, true, false);
  assert.ok(w);
  stepSeconds(sim, WONDER_HOLD_SECONDS + 2);
  assert.equal(sim.phase, 'ended');
  assert.equal(sim.winner?.reason, 'wonder');
  console.log('  [PASS] Wonder Victory countdown');
}

// 7. Attrition & Supply Wagon negation
{
  const sim = new GameSimulation(
    'ATTR',
    { mapId: 'open_plains', pacing: 'standard', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'kaldor', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'aurelia', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const enemyTileIndex = sim.territory.findIndex((ownerId) => ownerId === 'p2');
  assert.ok(enemyTileIndex >= 0, 'The second player should own territory on the map');
  const enemyTileX = enemyTileIndex % sim.mapData.width;
  const enemyTileY = Math.floor(enemyTileIndex / sim.mapData.width);
  const intruder = sim.spawnUnit('p1', 'light_infantry', enemyTileX + 0.5, enemyTileY + 0.5);
  const hp0 = intruder.hp;
  stepSeconds(sim, 3);
  assert.equal(intruder.attritionActive, true, 'Unsupplied unit in enemy territory must suffer attrition');
  assert.ok(intruder.hp < hp0, 'Unit HP must decrease under attrition');
  const wagon = sim.spawnUnit('p1', 'supply_wagon', intruder.x + 1, intruder.y);
  stepSeconds(sim, 1);
  assert.equal(intruder.supplied, true, 'Supply Wagon must negate attrition');
  assert.equal(intruder.attritionActive, false);
  assert.ok(wagon);
  console.log('  [PASS] Enemy territory attrition & Supply Wagon negation');
}

// 8. Naval move orders stay on water, even when the player clicks land.
{
  const sim = new GameSimulation(
    'NAVY',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const coastDirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let water: { x: number; y: number } | undefined;
  let shore: { x: number; y: number } | undefined;
  for (let y = 1; y < sim.mapData.height - 1 && !water; y++) {
    for (let x = 1; x < sim.mapData.width - 1 && !water; x++) {
      if (sim.mapData.tiles[y * sim.mapData.width + x] !== 'water') continue;
      for (const [dx, dy] of coastDirs) {
        const tile = sim.mapData.tiles[(y + dy) * sim.mapData.width + x + dx];
        if (tile !== 'water' && tile !== 'mountain') {
          water = { x: x + 0.5, y: y + 0.5 };
          shore = { x: x + dx + 0.5, y: y + dy + 0.5 };
          break;
        }
      }
    }
  }
  assert.ok(water && shore, 'A navigable coast should exist on the archipelago map');
  const ship = sim.spawnUnit('p1', 'warship', water!.x, water!.y);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_move', unitIds: [ship.id], x: shore!.x, y: shore!.y }), null);
  assert.ok(ship.targetPos, 'A land click should resolve to a water destination');
  assert.equal(sim.mapData.tiles[Math.floor(ship.targetPos!.y) * sim.mapData.width + Math.floor(ship.targetPos!.x)], 'water');
  for (const waypoint of ship.path ?? []) {
    assert.equal(sim.mapData.tiles[Math.floor(waypoint.y) * sim.mapData.width + Math.floor(waypoint.x)], 'water');
  }
  stepSeconds(sim, 2);
  assert.equal(sim.mapData.tiles[Math.floor(ship.y) * sim.mapData.width + Math.floor(ship.x)], 'water', 'Ships must never follow a land fallback target');
  console.log('  [PASS] Naval routing to shore resolves to water-only waypoints');
}

// 9. The bot keeps construction assignments instead of replacing them with gathering.
{
  const sim = new GameSimulation(
    'BOT',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'bot', name: 'Bot', nation: 'aurelia', isBot: true, connected: true, slotIndex: 0 },
      { id: 'human', name: 'Human', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  sim.tick = 12;
  runBotAI(sim);
  const project = Array.from(sim.buildings.values()).find((building) => building.ownerId === 'bot' && building.type === 'library');
  assert.ok(project, 'The bot should start its first Library project');
  assert.equal(project!.built, false);
  const builders = Array.from(sim.units.values()).filter((unit) => unit.ownerId === 'bot' && unit.targetId === project!.id);
  assert.ok(builders.length > 0, 'At least one citizen must remain assigned to the project after the AI tick');
  assert.ok(builders.every((unit) => unit.state === 'build'), 'The gather pass must not overwrite the builder order');
  console.log('  [PASS] Bot retains builders, allowing economy and military structures to complete');
}

// 10. Completed military research upgrades units already in the field.
{
  const sim = new GameSimulation(
    'UPGR',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const player = sim.players.get('p1')!;
  player.techs.military = 2;
  player.resources = { food: 10000, timber: 10000, metal: 10000, oil: 10000, wealth: 10000, knowledge: 10000 };
  sim.recomputeDerivedStats();
  const library = sim.spawnBuilding('p1', 'library', 6, 6, true, false);
  assert.ok(library);
  const soldier = sim.spawnUnit('p1', 'heavy_infantry', 7, 7);
  const oldMaxHp = soldier.maxHp;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_research_library', track: 'military' }), null);
  stepSeconds(sim, 30);
  assert.equal(player.techs.military, 3);
  assert.ok(soldier.maxHp > oldMaxHp, 'Military research should raise existing combat units HP');
  console.log('  [PASS] Military HP upgrades apply to units already on the map');
}

// 11. Market trade & Knowledge protection
{
  const sim = new GameSimulation(
    'MKTT',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'vespera', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'verdant', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const p1 = sim.players.get('p1')!;
  const oldPrice = sim.market.buyPrice.food;
  const err = sim.handleCommand('p1', { type: 'cmd_market', action: 'buy', resource: 'food', amount: 100 });
  assert.equal(err, null);
  assert.ok(sim.market.buyPrice.food > oldPrice, 'Buying must dynamically increase Market price');
  const kErr = sim.handleCommand('p1', { type: 'cmd_market', action: 'buy', resource: 'knowledge' as never, amount: 100 });
  assert.ok(kErr, 'Knowledge MUST NOT be buyable on Market');
  assert.ok(p1.resources.food > 250);
  console.log('  [PASS] Dynamic Market pricing & Knowledge non-tradeable guard');
}

console.log('\nAll 12 simulation smoke test suites PASSED!');
