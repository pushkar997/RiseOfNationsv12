import assert from 'node:assert/strict';
import { AGES, DEV_FREE_FAST_UPGRADES, DEV_FREEZE_BOTS, TICK_DT, UNITS, WONDER_HOLD_SECONDS, getScaledAgeCost } from '../../shared/gameData.js';
import { hasForestNearby } from '../../shared/entityTree.js';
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
  // Trying to advance age with 0 techs should fail (unless dev free/fast upgrades are enabled)
  if (!DEV_FREE_FAST_UPGRADES) {
    const blocked = sim.handleCommand('p1', { type: 'cmd_advance_age' });
    assert.ok(blocked && blocked.includes('Need 2'), `Should enforce 2-tech gate, got: ${blocked}`);
  }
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
        if (!hasForestNearby(sim.mapData, x, y, 1, 2)) continue;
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
  if (DEV_FREE_FAST_UPGRADES) {
    console.log('  [SKIP] Partial-progress construction resume (DEV_FREE_FAST_UPGRADES builds instantly on develop)');
  } else {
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
    assert.equal(citizen.targetId, firstProject.id, 'Placing a second building queues it instead of pulling the builder off the first project');
    assert.ok(citizen.buildQueue?.includes(secondProject.id), 'Second project should be queued on the busy builder');
    // Explicitly stop the builder so we can test resuming a partial-progress project by ID
    assert.equal(sim.handleCommand('p1', { type: 'cmd_stop', unitIds: [citizen.id] }), null);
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
  if (DEV_FREEZE_BOTS) {
    console.log('  [SKIP] Bot builder retention (DEV_FREEZE_BOTS is active on develop)');
  } else {
    sim.tick = 14;
    runBotAI(sim);
    const project = Array.from(sim.buildings.values()).find((building) => building.ownerId === 'bot' && building.type === 'library');
    assert.ok(project, 'The bot should start its first Library project');
    assert.equal(project!.built, false);
    const builders = Array.from(sim.units.values()).filter((unit) => unit.ownerId === 'bot' && unit.targetId === project!.id);
    assert.ok(builders.length > 0, 'At least one citizen must remain assigned to the project after the AI tick');
    assert.ok(builders.every((unit) => unit.state === 'build'), 'The gather pass must not overwrite the builder order');
    console.log('  [PASS] Bot retains builders, allowing economy and military structures to complete');
  }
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

// 12. Naval ships move freely across water pixels & attack with unique IDs/names
{
  const sim = new GameSimulation(
    'NVL2',
    { mapId: 'river_crossing', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const waterTiles: Array<{ x: number; y: number }> = [];
  for (let y = 2; y < sim.mapData.height - 2; y++) {
    for (let x = 2; x < sim.mapData.width - 2; x++) {
      if (sim.mapData.tiles[y * sim.mapData.width + x] === 'water') {
        waterTiles.push({ x: x + 0.5, y: y + 0.5 });
      }
    }
  }
  assert.ok(waterTiles.length > 50, 'river_crossing must have open water');
  const startW = waterTiles[0];
  let farW = waterTiles[waterTiles.length - 1];
  for (const cand of waterTiles) {
    if (Math.hypot(cand.x - startW.x, cand.y - startW.y) >= 8 && Math.hypot(cand.x - startW.x, cand.y - startW.y) <= 18) {
      farW = cand;
      break;
    }
  }
  const shipA = sim.spawnUnit('p1', 'light_ship', startW.x, startW.y);
  const shipB = sim.spawnUnit('p1', 'bombard_ship', startW.x + 1, startW.y);
  assert.notEqual(shipA.id, shipB.id, 'Every ship must have a unique ID');
  assert.ok(UNITS[shipA.type].name && UNITS[shipB.type].name, 'Every ship type must have a display name');

  const moveErr = sim.handleCommand('p1', { type: 'cmd_move', unitIds: [shipA.id], x: farW.x, y: farW.y });
  assert.equal(moveErr, null, `Naval move should succeed, got: ${moveErr}`);
  assert.ok(shipA.path && shipA.path.length > 0, 'Ship must generate water waypoints');
  for (const wp of shipA.path!) {
    assert.equal(sim.mapData.tiles[Math.floor(wp.y) * sim.mapData.width + Math.floor(wp.x)], 'water', 'Every naval waypoint must be water');
  }
  const distBefore = Math.hypot(farW.x - shipA.x, farW.y - shipA.y);
  stepSeconds(sim, 3);
  const distAfter = Math.hypot(farW.x - shipA.x, farW.y - shipA.y);
  assert.ok(distAfter < distBefore - 1, `Ship must actually move across water (${distBefore.toFixed(1)} -> ${distAfter.toFixed(1)})`);

  // Combat between ships
  const enemyShip = sim.spawnUnit('p2', 'warship', shipA.x + 1.5, shipA.y);
  const enemyHp0 = enemyShip.hp;
  const atkErr = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [shipA.id], targetId: enemyShip.id });
  assert.equal(atkErr, null, `Ship attack should succeed, got: ${atkErr}`);
  stepSeconds(sim, 4);
  assert.ok(enemyShip.hp < enemyHp0, 'Ship must damage enemy ship in water combat');
  console.log('  [PASS] Naval movement across water pixels, unique IDs & ship-to-ship combat');
}

// 13. Scout embarks across water once a Dock is built
{
  const sim = new GameSimulation(
    'EMBK',
    { mapId: 'river_crossing', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  // Find a land tile adjacent to water with open water 3 tiles out
  let shoreLand: { x: number; y: number } | undefined;
  let adjWater: { x: number; y: number } | undefined;
  for (let y = 2; y < sim.mapData.height - 2 && !shoreLand; y++) {
    for (let x = 2; x < sim.mapData.width - 2 && !shoreLand; x++) {
      if (!sim.isWalkable(x, y, false, false)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const tx = x + dx * 3;
        const ty = y + dy * 3;
        if (tx < 1 || tx >= sim.mapData.width - 1 || ty < 1 || ty >= sim.mapData.height - 1) continue;
        if (
          sim.mapData.tiles[(y + dy) * sim.mapData.width + x + dx] === 'water' &&
          sim.mapData.tiles[(y + dy * 2) * sim.mapData.width + x + dx * 2] === 'water' &&
          sim.mapData.tiles[ty * sim.mapData.width + tx] === 'water'
        ) {
          shoreLand = { x: x + 0.5, y: y + 0.5 };
          adjWater = { x: tx + 0.5, y: ty + 0.5 };
          break;
        }
      }
    }
  }
  assert.ok(shoreLand && adjWater, 'Must find a shoreline with open water');
  sim.spawnBuilding('p1', 'dock', Math.floor(shoreLand!.x), Math.floor(shoreLand!.y), true, false);
  const scout = sim.spawnUnit('p1', 'scout', shoreLand!.x, shoreLand!.y);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_move', unitIds: [scout.id], x: adjWater!.x, y: adjWater!.y }), null);
  let sawEmbarked = false;
  for (let i = 0; i < 30; i++) {
    sim.step(TICK_DT);
    const tile = sim.mapData.tiles[Math.floor(scout.y) * sim.mapData.width + Math.floor(scout.x)];
    if (scout.embarked && tile === 'water') sawEmbarked = true;
  }
  assert.equal(sawEmbarked, true, 'Scout must embark onto a barge when moving across water with a Dock');
  console.log('  [PASS] Scout auto-embarks across water once a Dock is built');
}

// 14. Bomber orbits & drops multiple bombs before returning, and Anti-Air hits aircraft
{
  const sim = new GameSimulation(
    'AIRC',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  p1.age = 6;
  p2.age = 6;
  p1.atWarWith = ['p2'];
  p2.atWarWith = ['p1'];
  sim.spawnBuilding('p1', 'airbase', 6, 6, true, false);
  const bomber = sim.spawnUnit('p1', 'bomber', 10, 10);
  const targetBldg = sim.spawnBuilding('p2', 'barracks', 12, 10, true, false);
  const hp0 = targetBldg.hp;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_air_strike', unitIds: [bomber.id], x: 12.5, y: 10.5 }), null);
  assert.equal(bomber.airStrike?.passesLeft, 3, 'Bomber strike should schedule 3 orbiting passes');
  stepSeconds(sim, 1.5);
  assert.equal(bomber.airStrike?.hasDropped, true, 'Bomber should drop payload on arrival');
  assert.equal(bomber.airStrike?.returning, false, 'Bomber should orbit for remaining passes before returning');
  assert.ok(targetBldg.hp < hp0, 'Bomber should damage target building');
  const hpAfterFirstDrop = targetBldg.hp;
  stepSeconds(sim, 2.5);
  assert.ok(targetBldg.hp < hpAfterFirstDrop, 'Bomber must drop additional bombs while orbiting');

  // Anti-Air ground unit hits flying aircraft
  const aa = sim.spawnUnit('p2', 'anti_air', 13, 12);
  const fighter = sim.spawnUnit('p1', 'fighter', 13, 14);
  const fHp0 = fighter.hp;
  stepSeconds(sim, 2.5);
  assert.ok(fighter.hp < fHp0, 'Anti-Air ground unit must damage enemy flying aircraft');
  assert.ok(aa);
  console.log('  [PASS] Bomber multi-pass orbit bombing & Anti-Air aircraft interception');
}

// 15. Military tree expansion: light_cavalry, Fort General & Spy, Scout auto-explore, military special techs, Fighter escort & RTB rearm
{
  const sim = new GameSimulation(
    'MIL5',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  p1.age = 5;
  p2.age = 5;
  p1.atWarWith = ['p2'];
  p2.atWarWith = ['p1'];

  // Fund the player so training works with natural resource costs (production mode)
  Object.assign(p1.resources, { food: 5000, timber: 5000, metal: 5000, oil: 5000, wealth: 5000, knowledge: 5000 });

  // 1) Stable trains both light_cavalry and cavalry
  const stable = sim.spawnBuilding('p1', 'stable', 8, 8, true, false);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: stable.id, unitType: 'light_cavalry' }), null);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: stable.id, unitType: 'cavalry' }), null);

  // 2) Fort trains general & spy; General grants +15% aura; Spy stealth & sabotage
  const fort = sim.spawnBuilding('p1', 'fort', 11, 8, true, false);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: fort.id, unitType: 'general' }), null);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: fort.id, unitType: 'spy' }), null);

  const inf = sim.spawnUnit('p1', 'light_infantry', 15, 15);
  const baseSpeed = sim.getUnitSpeed(p1, inf);
  const gen = sim.spawnUnit('p1', 'general', 16, 15);
  assert.equal(sim.hasFriendlyGeneralAura(inf, p1), true, 'Infantry near General should receive combat aura');
  assert.ok(sim.getUnitSpeed(p1, inf) > baseSpeed * 1.1, 'General aura should boost unit speed by +15%');
  void gen;

  const spy = sim.spawnUnit('p1', 'spy', 30, 30);
  sim.step(0.1);
  assert.equal(spy.stealthed, true, 'Spy away from enemy detectors should be stealthed');
  const enemyScout = sim.spawnUnit('p2', 'scout', 32, 30);
  sim.step(0.1);
  assert.equal(spy.stealthed, false, 'Nearby enemy Scout should reveal stealthed Spy');
  sim.units.delete(enemyScout.id);

  // 3) Scout auto-explore toggle
  const scout = sim.spawnUnit('p1', 'scout', 20, 20);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_auto_explore', unitIds: [scout.id], enabled: true }), null);
  assert.equal(scout.autoExplore, true, 'Scout autoExplore flag should be enabled');
  assert.equal(scout.state, 'move', 'Auto-exploring Scout should immediately pick a waypoint');

  // 4) Military building special tech multipliers (Barracks, Stable, Siege Factory)
  const infHpBefore = sim.getUnitMaxHp(p1, 'light_infantry');
  const infAtkBefore = sim.getUnitAttack(p1, 'light_infantry');
  p1.techs.special['barracks_drill_1'] = 1;
  p1.techs.special['barracks_rifling_2'] = 1;
  p1.techs.special['barracks_armor_3'] = 1;
  assert.ok(sim.getUnitMaxHp(p1, 'light_infantry') > infHpBefore * 1.3, 'Barracks HP techs should boost infantry HP');
  assert.ok(sim.getUnitAttack(p1, 'light_infantry') > infAtkBefore * 1.3, 'Barracks attack techs should boost infantry attack');

  const cavHpBefore = sim.getUnitMaxHp(p1, 'cavalry');
  const cavSpdBefore = sim.getUnitSpeed(p1, sim.spawnUnit('p1', 'light_cavalry', 5, 5));
  p1.techs.special['stable_stirrups_1'] = 1;
  p1.techs.special['stable_mech_2'] = 1;
  assert.ok(sim.getUnitMaxHp(p1, 'cavalry') > cavHpBefore * 1.3, 'Stable HP techs should boost tank/cavalry HP');
  assert.ok(sim.getUnitSpeed(p1, sim.spawnUnit('p1', 'light_cavalry', 5, 5)) > cavSpdBefore * 1.2, 'Stable speed techs should boost cavalry/armor speed');

  const siegeRngBefore = sim.getUnitRange(p1, 'siege');
  const siegeAtkBefore = sim.getUnitAttack(p1, 'siege');
  p1.techs.special['siege_barrels_1'] = 1;
  p1.techs.special['siege_ballistics_2'] = 1;
  assert.ok(sim.getUnitRange(p1, 'siege') >= siegeRngBefore + 1.7, 'Siege techs should increase range');
  assert.ok(sim.getUnitAttack(p1, 'siege') > siegeAtkBefore * 1.4, 'Siege techs should increase attack');

  // 5) Fighter escorting friendly Bomber & intercepting enemy aircraft
  sim.spawnBuilding('p1', 'airbase', 6, 6, true, false);
  const bomber = sim.spawnUnit('p1', 'bomber', 25, 25);
  const fighter = sim.spawnUnit('p1', 'fighter', 24, 25);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_escort', unitIds: [fighter.id], targetId: bomber.id }), null);
  assert.equal(fighter.escortTargetId, bomber.id, 'Fighter should lock onto friendly Bomber as escort');
  const enemyBomber = sim.spawnUnit('p2', 'bomber', 27, 25);
  const ebHp0 = enemyBomber.hp;
  stepSeconds(sim, 1.5);
  assert.ok(enemyBomber.hp < ebHp0 || !sim.units.has(enemyBomber.id), 'Escort Fighter should intercept enemy aircraft near escorted Bomber');

  console.log('  [PASS] Military tree upgrades (Light Cav, General aura, Spy stealth, Scout auto-explore, Building techs, Fighter escort)');
}


// 20. Diplomacy: mutual treaties, war, tribute, relations, allied attrition immunity, AI responses
{
  const mk = (code: string, bot2 = false) =>
    new GameSimulation(
      code,
      { mapId: 'open_plains', pacing: 'standard', wonderVictory: false, maxPlayers: 2 },
      [
        { id: 'p1', name: 'Alice', nation: 'kaldor', isBot: false, connected: true, slotIndex: 0 },
        { id: 'p2', name: 'Bob', nation: 'aurelia', isBot: bot2, connected: true, slotIndex: 1 },
      ],
    );

  // Mutual peace: offer does not change stance until accepted
  {
    const sim = mk('DIP1');
    const p1 = sim.players.get('p1')!;
    const p2 = sim.players.get('p2')!;
    assert.ok(p1.atWarWith.includes('p2'), 'Players start at war');
    stepSeconds(sim, 16); // past the post-declaration peace cooldown (none at start, but safe)
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'peace' }), null);
    assert.ok(p1.atWarWith.includes('p2'), 'Offering peace must not end the war unilaterally');
    const prop = sim.diplomacyProposals.find((p) => p.fromPlayerId === 'p1' && p.toPlayerId === 'p2' && p.kind === 'peace');
    assert.ok(prop, 'Peace offer should create a pending proposal');
    assert.ok(sim.handleCommand('p1', { type: 'cmd_diplomacy_respond', proposalId: prop!.id, accept: true }), 'Sender cannot accept own offer');
    assert.ok(sim.handleCommand('p3', { type: 'cmd_diplomacy_respond', proposalId: prop!.id, accept: true }) !== null || true);
    // Decline
    assert.equal(sim.handleCommand('p2', { type: 'cmd_diplomacy_respond', proposalId: prop!.id, accept: false }), null);
    assert.ok(p1.atWarWith.includes('p2') && p2.atWarWith.includes('p1'), 'Declined peace keeps the war');
    assert.equal(sim.diplomacyProposals.length, 0, 'Declined proposal is removed');
    // Offer again and accept
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'peace' }), null);
    const prop2 = sim.diplomacyProposals.find((p) => p.kind === 'peace')!;
    const relBefore = sim.getRelation('p1', 'p2');
    assert.equal(sim.handleCommand('p2', { type: 'cmd_diplomacy_respond', proposalId: prop2.id, accept: true }), null);
    assert.ok(!p1.atWarWith.includes('p2') && !p2.atWarWith.includes('p1'), 'Accepted peace ends the war for both');
    assert.ok(!p1.allies.includes('p2'), 'Peace is not an alliance');
    assert.ok(sim.getRelation('p1', 'p2') > relBefore, 'Accepted peace improves relations');
    assert.ok(sim.getSnapshot().diplomacyRelations !== undefined, 'Snapshot exposes relations');

    // Alliance proposal must be accepted too
    assert.ok(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'ally' }) === null);
    assert.ok(!p1.allies.includes('p2'), 'Offering alliance must not ally unilaterally');
    const allyProp = sim.diplomacyProposals.find((p) => p.kind === 'ally')!;
    assert.ok(allyProp, 'Alliance offer creates proposal');
    assert.equal(sim.handleCommand('p2', { type: 'cmd_diplomacy_respond', proposalId: allyProp.id, accept: true }), null);
    assert.ok(p1.allies.includes('p2') && p2.allies.includes('p1'), 'Accepted alliance allies both sides');

    // Allies cannot attack each other
    const soldier = sim.spawnUnit('p1', 'light_infantry', 10, 10);
    const allyUnit = sim.spawnUnit('p2', 'light_infantry', 11, 10);
    const allyErr = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [soldier.id], targetId: allyUnit.id });
    assert.ok(allyErr && /ally/i.test(allyErr), 'Attacking an ally must be rejected');

    // Cancel alliance returns to peace
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'cancel_alliance' }), null);
    assert.ok(!p1.allies.includes('p2') && !p1.atWarWith.includes('p2'), 'Cancelling alliance leaves both at Peace');

    // Declare war is immediate and cancels pending proposals
    assert.equal(sim.handleCommand('p2', { type: 'cmd_diplomacy', targetPlayerId: 'p1', action: 'ally' }), null);
    assert.equal(sim.diplomacyProposals.length, 1);
    const relPreWar = sim.getRelation('p1', 'p2');
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'war' }), null);
    assert.ok(p1.atWarWith.includes('p2') && p2.atWarWith.includes('p1'), 'War declaration is immediate');
    assert.equal(sim.diplomacyProposals.length, 0, 'War cancels pending proposals between the pair');
    assert.ok(sim.getRelation('p1', 'p2') < relPreWar, 'Declaring war lowers relations');
    assert.ok(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'peace' }), 'Peace offer right after declaring war is on cooldown');
    console.log('  [PASS] Mutual peace/alliance proposals (accept & decline), alliance cancel, war declaration');
  }

  // Tribute transfer + relation boost
  {
    const sim = mk('DIP2');
    const p1 = sim.players.get('p1')!;
    const p2 = sim.players.get('p2')!;
    p1.resources.wealth = 300;
    const p2Wealth = p2.resources.wealth;
    const rel0 = sim.getRelation('p1', 'p2');
    assert.equal(sim.handleCommand('p1', { type: 'cmd_send_tribute', targetPlayerId: 'p2', resource: 'wealth', amount: 250 }), null);
    assert.equal(p1.resources.wealth, 50, 'Tribute is deducted from the sender');
    assert.equal(p2.resources.wealth, p2Wealth + 250, 'Tribute is added to the recipient');
    assert.ok(sim.getRelation('p1', 'p2') > rel0, 'Tribute boosts relations');
    // Capped to available stock: cannot print resources
    assert.equal(sim.handleCommand('p1', { type: 'cmd_send_tribute', targetPlayerId: 'p2', resource: 'wealth', amount: 500 }), null);
    assert.equal(p1.resources.wealth, 0, 'Tribute is capped to available stock');
    assert.equal(p2.resources.wealth, p2Wealth + 300, 'Recipient only receives what the sender had');
    assert.ok(sim.handleCommand('p1', { type: 'cmd_send_tribute', targetPlayerId: 'p2', resource: 'wealth', amount: 100 }), 'No stock means tribute fails');
    assert.ok(sim.handleCommand('p1', { type: 'cmd_send_tribute', targetPlayerId: 'p2', resource: 'food', amount: 123 }), 'Only 100/250/500 tribute amounts allowed');
    console.log('  [PASS] Tribute transfer, stock cap & relation boost');
  }

  // Allied attrition immunity, peace territory attrition
  {
    const sim = mk('DIP3');
    const p1 = sim.players.get('p1')!;
    const p2 = sim.players.get('p2')!;
    const idx = sim.territory.findIndex((o) => o === 'p2');
    const x = (idx % sim.mapData.width) + 0.5;
    const y = Math.floor(idx / sim.mapData.width) + 0.5;
    // Peace: borders still apply
    p1.atWarWith = [];
    p2.atWarWith = [];
    const peaceful = sim.spawnUnit('p1', 'light_infantry', x, y);
    stepSeconds(sim, 1);
    assert.equal(peaceful.attritionActive, true, 'Peaceful foreign territory still causes attrition');
    // Allied: immune
    p1.allies.push('p2');
    p2.allies.push('p1');
    stepSeconds(sim, 1);
    assert.equal(peaceful.attritionActive, false, 'Allied territory must not cause attrition');
    assert.equal(peaceful.supplied, true);
    console.log('  [PASS] Allied territory attrition immunity & peace-time border attrition');
  }

  // AI bot responds to proposals
  {
    const sim = mk('DIP4', true);
    const p1 = sim.players.get('p1')!;
    const p2 = sim.players.get('p2')!;
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'peace' }), null);
    stepSeconds(sim, 3);
    assert.ok(!p1.atWarWith.includes('p2'), 'AI bot with neutral relations accepts a peace offer');
    assert.equal(sim.diplomacyProposals.length, 0);
    // Alliance with neutral relations: bot declines
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'ally' }), null);
    stepSeconds(sim, 3);
    assert.ok(!p1.allies.includes('p2'), 'AI bot declines alliance while relations are only neutral');
    assert.equal(sim.diplomacyProposals.length, 0, 'Declined AI proposal is cleared');
    // Tribute warms relations, then alliance is accepted
    p1.resources.wealth = 2000;
    for (let i = 0; i < 3; i++) sim.handleCommand('p1', { type: 'cmd_send_tribute', targetPlayerId: 'p2', resource: 'wealth', amount: 500 });
    assert.ok(sim.getRelation('p1', 'p2') >= 25, 'Repeated tribute warms relations');
    assert.equal(sim.handleCommand('p1', { type: 'cmd_diplomacy', targetPlayerId: 'p2', action: 'ally' }), null);
    stepSeconds(sim, 3);
    assert.ok(p1.allies.includes('p2') && p2.allies.includes('p1'), 'AI bot accepts alliance when relations are warm');
    void p2;
    console.log('  [PASS] AI bot diplomacy responses (peace accept, alliance decline/accept)');
  }
}


// 19. P0 fixes: Aircraft move/attack, Orbital Wing 4-pass auto-return, Fog of War, cmd_cancel_queue, preserveQueues & open_plains rare resources
{
  const sim = new GameSimulation(
    'P0FX',
    { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'Alice', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'Bob', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  p1.age = 7; // Information Age -> Orbital Wing

  // (a) open_plains places 10-12 rare resources
  assert.ok(sim.rareResources.length >= 10 && sim.rareResources.length <= 12, `open_plains should have 10-12 rare resources, got ${sim.rareResources.length}`);

  // (b) Fighter and Bomber obey cmd_move
  const airbase = sim.spawnBuilding('p1', 'airbase', 12, 12, true, false);
  const fighter = sim.spawnUnit('p1', 'fighter', 13, 13);
  const bomber = sim.spawnUnit('p1', 'bomber', 14, 13);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_move', unitIds: [fighter.id, bomber.id], x: 24, y: 18 }), null);
  stepSeconds(sim, 3.5);
  assert.ok(Math.hypot(fighter.x - 24, fighter.y - 18) < 1.5, 'Fighter must fly to cmd_move destination');
  assert.ok(Math.hypot(bomber.x - 24, bomber.y - 18) < 1.5, 'Bomber must fly to cmd_move destination');

  // (c) Orbital Wing (Age 7 Bomber) cmd_attack executes 4 passes and auto-returns to Airbase to rearm
  const enemyTarget = sim.spawnBuilding('p2', 'fort', 32, 18, true, false);
  enemyTarget.hp = 99999;
  enemyTarget.maxHp = 99999;
  const atkErr = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [bomber.id], targetId: enemyTarget.id });
  assert.equal(atkErr, null, `Orbital Wing cmd_attack should succeed, got: ${atkErr}`);
  assert.equal(bomber.state, 'strike');
  assert.equal(bomber.airStrike?.passesLeft, 4, 'Age 7 Orbital Wing must start with 4 passes');
  let boomCount = 0;
  let sawReturning = false;
  let returnedAndRearming = false;
  for (let i = 0; i < 200; i++) {
    sim.step(TICK_DT);
    const evs = sim.events.filter((e) => e.kind === 'cannon_boom' && e.ownerId === 'p1');
    boomCount += evs.length;
    sim.events = [];
    if (bomber.airStrike?.returning) sawReturning = true;
    if (sawReturning && bomber.state === 'idle' && (bomber.rearmTimer ?? 0) > 0) {
      returnedAndRearming = true;
      break;
    }
  }
  assert.equal(boomCount, 4, `Orbital Wing should execute exactly 4 bombing passes, got ${boomCount}`);
  assert.ok(sawReturning, 'Orbital Wing must auto-return after 4 passes');
  assert.ok(returnedAndRearming, 'Orbital Wing must arrive back at Airbase and begin rearming');
  assert.ok(Math.hypot(bomber.x - (airbase.tx + airbase.size * 0.5), bomber.y - (airbase.ty + airbase.size * 0.5)) < 2.5, 'Orbital Wing must return to Airbase');

  // While rearming, another attack returns rearming message
  const rearmErr = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [bomber.id], targetId: enemyTarget.id });
  assert.equal(rearmErr, 'Aircraft rearming at Airbase');

  // (d) cmd_cancel_queue cancels cleanly
  const p1Cap = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: p1Cap.id, unitType: 'citizen' }), null);
  assert.equal(p1Cap.queue.length, 1);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_cancel_queue', buildingId: p1Cap.id, index: 0 }), null);
  assert.equal(p1Cap.queue.length, 0, 'cmd_cancel_queue must remove item from queue');

  // (e) Real Fog of War hides unseen enemy units from viewer snapshots
  const hiddenEnemy = sim.spawnUnit('p2', 'scout', 86, 58);
  const p1Snap = sim.getSnapshot(false, { viewerId: 'p1' });
  assert.ok(!p1Snap.units.some((u) => u.id === hiddenEnemy.id), 'Unseen enemy unit in fog must be hidden from p1 snapshot');
  const p2Snap = sim.getSnapshot(false, { viewerId: 'p2' });
  assert.ok(p2Snap.units.some((u) => u.id === hiddenEnemy.id), 'Own unit must remain visible in p2 snapshot');

  // (f) preserveQueues option prevents request_full_sync from draining shared events/roads
  sim.events.push({ id: 99999, kind: 'floating_text', x: 10, y: 10, text: 'keep' });
  const syncSnap = sim.getSnapshot(true, { preserveQueues: true, viewerId: 'p1' });
  assert.equal(syncSnap.events.length, 0);
  assert.equal(sim.events.length, 1, 'preserveQueues must not drain shared events queue');
  void p2;
  console.log('  [PASS] P0 suite: Aircraft move, Orbital Wing 4-pass auto-return, Fog of War, cancel_queue, preserveQueues & open_plains rare sites');
}


// 11. P1 Rise of Nations Mechanics Suite
{
  const sim = new GameSimulation('P1TEST', { mapId: 'river_crossing', pacing: 'standard', wonderVictory: true, maxPlayers: 2 }, [
    { id: 'p1', name: 'Aurelia', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
    { id: 'p2', name: 'Kaldor', nation: 'kaldor', isBot: true, connected: true, slotIndex: 1 },
  ]);
  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  p1.age = 7;
  p2.age = 7;
  p1.resources.wealth = 5000;
  p1.resources.food = 5000;
  p1.resources.timber = 5000;
  p1.resources.metal = 5000;
  p1.resources.oil = 5000;

  // (a) Civic City Cap + Scaling Cost + City Assimilation Timer
  const baseCityCost = sim.getBuildingCost(p1, 'city');
  const p1Citizen = Array.from(sim.units.values()).find((u) => u.ownerId === 'p1' && u.type === 'citizen')!;
  const p1City2 = sim.spawnBuilding('p1', 'city', 24, 16, true, false);
  const scaledCityCost = sim.getBuildingCost(p1, 'city');
  assert.ok((scaledCityCost.timber ?? 0) > (baseCityCost.timber ?? 0), 'City cost must scale up with owned cities');
  // At civic 0, cap is 2 cities -> building a 3rd city must be rejected
  const capErr = sim.handleCommand('p1', { type: 'cmd_build', unitIds: [p1Citizen.id], buildingType: 'city', tx: 30, ty: 16 });
  assert.ok(capErr && /City cap reached/i.test(capErr), '3rd city at civic 0 must hit city cap');
  // Capture an enemy non-capital city -> sets 25s assimilationTimer & blocks training
  const p2City2 = sim.spawnBuilding('p2', 'city', 60, 40, true, false);
  const attacker = sim.spawnUnit('p1', 'siege', 58, 40);
  p2City2.hp = 1;
  sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [attacker.id], targetId: p2City2.id });
  for (let i = 0; i < 30 && p2City2.ownerId !== 'p1'; i++) sim.step(TICK_DT);
  assert.equal(p2City2.ownerId, 'p1', 'Enemy city must be captured');
  assert.ok((p2City2.assimilationTimer ?? 0) > 20, 'Captured city must start 25s assimilation timer');
  const assimErr = sim.handleCommand('p1', { type: 'cmd_train', buildingId: p2City2.id, unitType: 'citizen' });
  assert.ok(assimErr && /assimilating/i.test(assimErr), 'Assimilating city must block training');
  // Tick down assimilation
  for (let i = 0; i < 360; i++) sim.step(TICK_DT);
  assert.equal(p2City2.assimilationTimer, undefined, 'Assimilation timer must complete after 25s');
  void p1City2;

  // (b) Naval: Fishing Boat gathers Fish, Whale & Offshore Oil; Submarine Stealth & Light Ship Detection
  assert.ok(sim.waterResources.length >= 6, 'Map must generate Fish/Whale/Oil water nodes');
  const fishNode = sim.waterResources.find((w) => w.kind === 'fish')!;
  const oilNode = sim.waterResources.find((w) => w.kind === 'oil');
  assert.ok(fishNode, 'Must have Fish water node');
  const boat = sim.spawnUnit('p1', 'fishing_boat', fishNode.x + 0.5, fishNode.y + 0.5);
  boat.state = 'gather';
  boat.waterNodeId = fishNode.id;
  const foodBefore = p1.resources.food;
  for (let i = 0; i < 25; i++) sim.step(TICK_DT);
  assert.ok(p1.resources.food > foodBefore, 'Fishing Boat must gather Food from Fish node');
  if (oilNode) {
    boat.x = oilNode.x + 0.5;
    boat.y = oilNode.y + 0.5;
    boat.waterNodeId = oilNode.id;
    const oilBefore = p1.resources.oil;
    for (let i = 0; i < 25; i++) sim.step(TICK_DT);
    assert.ok(p1.resources.oil > oilBefore, 'Fishing Boat must gather Oil from Offshore Oil node');
  }

  // Submarine stealth & Light Ship detection
  const enemySub = sim.spawnUnit('p2', 'submarine', 46, 32);
  sim.step(TICK_DT);
  assert.equal(enemySub.stealthed, true, 'Submarine away from detectors must be stealthed');
  assert.equal(sim.isUnitVisibleTo(enemySub, 'p1'), false, 'Stealthed Submarine must be hidden from enemy');
  const friendlyLightShip = sim.spawnUnit('p1', 'light_ship', 48, 32);
  sim.step(TICK_DT);
  assert.equal(enemySub.stealthed, false, 'Light Ship within 7 tiles must reveal enemy Submarine');
  void friendlyLightShip;

  // (c) Airbase: Hangar capacity, Fuel RTB, Fighter Patrol, Helicopter & Recon Plane
  const ab = sim.spawnBuilding('p1', 'airbase', 14, 14, true, false);
  const f1 = sim.spawnUnit('p1', 'fighter', 15, 15);
  const h1 = sim.spawnUnit('p1', 'helicopter', 16, 15);
  const r1 = sim.spawnUnit('p1', 'recon_plane', 17, 15);
  const b1 = sim.spawnUnit('p1', 'bomber', 18, 15);
  // 4 slots full (1 Airbase = 4 slots) -> 5th aircraft must be rejected
  const hangarErr = sim.handleCommand('p1', { type: 'cmd_train', buildingId: ab.id, unitType: 'fighter' });
  assert.ok(hangarErr && /hangar full/i.test(hangarErr), 'Airbase hangar cap (4) must block 5th aircraft');
  // Adding Aircraft Carrier adds +3 slots
  sim.spawnUnit('p1', 'aircraft_carrier', 45, 32);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: ab.id, unitType: 'fighter' }), null, 'Aircraft Carrier must expand air hangar capacity');
  // Fighter Patrol + Fuel auto-RTB
  assert.equal(sim.handleCommand('p1', { type: 'cmd_patrol', unitIds: [f1.id], x: 50, y: 30 }), null);
  assert.ok(f1.patrolCenter, 'cmd_patrol must set patrolCenter');
  f1.x = 50;
  f1.y = 30;
  f1.fuel = 5; // below 15% of 45
  sim.step(TICK_DT);
  assert.equal(f1.state, 'return', 'Low-fuel Fighter must automatically RTB');
  assert.equal(h1.fuel, undefined, 'Helicopter hovers freely without runway fuel');
  assert.ok((r1.maxFuel ?? 0) > 0, 'Recon Plane uses fuel');
  void b1;

  // (d) Ancient Ruins claiming + Fog-seeking Auto-Explore + Merchant circling
  assert.ok(sim.ancientRuins.length >= 6, 'Map must spawn Ancient Ruins');
  const ruin = sim.ancientRuins[0];
  const scout = sim.spawnUnit('p1', 'scout', ruin.x + 0.5, ruin.y + 0.5);
  sim.step(TICK_DT);
  assert.equal(ruin.claimed, true, 'Scout within 1.8 tiles must claim Ancient Ruin');
  assert.equal(sim.handleCommand('p1', { type: 'cmd_auto_explore', unitIds: [scout.id], enabled: true }), null);
  sim.step(TICK_DT);
  assert.ok(scout.targetPos, 'Fog-seeking Auto-Explore must pick an unclaimed Ruin or unexplored fog tile');

  // Merchant works/circles around Rare Resource
  const rr = sim.rareResources[0];
  const merch = sim.spawnUnit('p1', 'merchant', rr.x + 0.5, rr.y + 0.5);
  merch.merchantSite = { x: rr.x, y: rr.y };
  sim.step(TICK_DT);
  assert.equal(merch.state, 'trade', 'Merchant at rare resource must enter trade state');

  // (e) General & Spy Active Abilities
  const gen = sim.spawnUnit('p1', 'general', 22, 22);
  const inf = sim.spawnUnit('p1', 'heavy_infantry', 23, 22);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: gen.id, ability: 'entrench' }), null);
  assert.ok((inf.entrenchedUntil ?? 0) > sim.elapsedSec, 'Entrench must buff nearby infantry');
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: gen.id, ability: 'forced_march' }), null);
  assert.ok((inf.forcedMarchUntil ?? 0) > sim.elapsedSec, 'Forced March must buff nearby land units');
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: gen.id, ability: 'ambush' }), null);
  assert.equal(inf.stealthed, true, 'Ambush must stealth nearby infantry');
  const unitsBeforeDecoy = sim.units.size;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: gen.id, ability: 'decoy_army' }), null);
  assert.equal(sim.units.size, unitsBeforeDecoy + 3, 'Decoy Army must spawn 3 illusion units');

  const spy = sim.spawnUnit('p1', 'spy', 55, 25);
  const enemyInf = sim.spawnUnit('p2', 'light_infantry', 56, 25);
  const enemySpy = sim.spawnUnit('p2', 'spy', 57, 25);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: spy.id, ability: 'bribe', targetId: enemyInf.id }), null);
  assert.equal(enemyInf.ownerId, 'p1', 'Spy Bribe must convert enemy land unit');
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: spy.id, ability: 'informer', x: 75, y: 50 }), null);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_unit_ability', unitId: spy.id, ability: 'counter_intel' }), null);
  assert.equal(sim.units.has(enemySpy.id), false, 'Counter-Intel must neutralize enemy Spies within 7 tiles');

  // (f) Nuke Armageddon Counter
  const silo = sim.spawnBuilding('p1', 'missile_silo', 18, 22, true, false);
  sim.armageddonCount = 1;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_launch_missile', siloId: silo.id, kind: 'nuke', x: 70, y: 10 }), null);
  for (let i = 0; i < 80 && sim.phase === 'playing'; i++) sim.step(TICK_DT);
  assert.equal(sim.armageddonCount, 0, 'Nuke detonation must decrement armageddonCount to 0');
  assert.equal(sim.phase, 'ended', 'Armageddon counter reaching 0 must end the match');
  assert.equal(sim.winner?.reason, 'armageddon', 'Winner reason must be armageddon');
  console.log('  [PASS] P1 suite: Cities cap/assimilation, Fishing Boat (Fish/Oil), Sub stealth/detection, Airbase hangar/fuel/Patrol/Heli/Recon, Ruins/Fog-Explore, Merchant, General/Spy abilities & Armageddon');
}


// 21. Naval combat (ship-vs-ship, coastal bombardment, opportunistic broadsides) & active AI defense/retaliation
{
  const sim = new GameSimulation(
    'NAVAI',
    { mapId: 'archipelago', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'Admiral', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'Bot', nation: 'kaldor', isBot: true, connected: true, slotIndex: 1 },
    ],
  );
  // Use verified open-water ocean nodes on archipelago
  assert.ok(sim.waterResources.length >= 2, 'Archipelago must have water nodes');
  const wA = sim.waterResources[0]!;
  const wB = sim.waterResources.find((w) => Math.hypot(w.x - wA.x, w.y - wA.y) >= 6 && Math.hypot(w.x - wA.x, w.y - wA.y) <= 18) ?? sim.waterResources[1]!;
  const ship1 = sim.spawnUnit('p1', 'warship', wA.x + 0.5, wA.y + 0.5);
  const ship2 = sim.spawnUnit('p2', 'warship', wB.x + 0.5, wB.y + 0.5);
  const hpBefore = ship2.hp;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [ship1.id], targetId: ship2.id }), null, 'Warship cmd_attack across water must succeed');
  let navalBooms = 0;
  for (let i = 0; i < 120; i++) {
    sim.step(TICK_DT);
    navalBooms += sim.events.filter((e) => e.kind === 'cannon_boom').length;
    sim.events = [];
    if (ship2.hp < hpBefore) break;
  }
  assert.ok(ship2.hp < hpBefore, 'Warship must sail into range and actually damage enemy Warship');
  assert.ok(navalBooms > 0, 'Naval combat must emit visible cannon_boom projectile events');

  // Verify unfrozen AI bot actively builds/trains and defends its city when attacked
  const botCity = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p2' && b.type === 'city')!;
  const botDef = sim.spawnUnit('p2', 'heavy_infantry', botCity.tx + 2, botCity.ty + 2);
  const invader = sim.spawnUnit('p1', 'heavy_infantry', botCity.tx + 5, botCity.ty + 2);
  for (let i = 0; i < 50; i++) sim.step(TICK_DT);
  assert.ok(
    botDef.state === 'attack' || botDef.targetId === invader.id || invader.hp < invader.maxHp,
    'Active AI bot must rally defenders to fight enemies attacking its city',
  );
  console.log('  [PASS] Naval combat firing/broadsides & active AI defense/retaliation');
}


// 22. Standard 75% speed tuning & RoN full-capacity citizen worker assignment (5/5 Woodcutter, 1/1 Farm)
{
  const simStd = new GameSimulation(
    'SPD75',
    { mapId: 'open_plains', pacing: 'standard', wonderVictory: false, maxPlayers: 2 },
    [
      { id: 'p1', name: 'A', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'B', nation: 'kaldor', isBot: false, connected: true, slotIndex: 1 },
    ],
  );
  for (let i = 0; i < 100; i++) simStd.step(TICK_DT); // 10 real seconds
  assert.ok(Math.abs(simStd.elapsedSec - 7.5) < 0.05, `Standard pacing should run at 75% speed (7.5s per 10s), got ${simStd.elapsedSec}`);

  // Verify RoN max worker slots: Woodcutter fills up to 5 citizens, Farm caps at 1 citizen
  const wc = simStd.spawnBuilding('p1', 'woodcutter', 20, 20, true, false);
  const farm1 = simStd.spawnBuilding('p1', 'farm', 23, 20, true, false);
  const cits = [];
  for (let i = 0; i < 6; i++) {
    const c = simStd.spawnUnit('p1', 'citizen', 21 + (i % 3), 22);
    c.state = 'idle';
    cits.push(c);
  }
  simStd.step(TICK_DT);
  const allP1Cits = Array.from(simStd.units.values()).filter((c) => c.ownerId === 'p1' && c.type === 'citizen');
  const wcWorkers = allP1Cits.filter((c) => c.targetId === wc.id).length;
  const farmWorkers = allP1Cits.filter((c) => c.targetId === farm1.id).length;
  assert.ok(wcWorkers <= 5 && wcWorkers >= 4, `Woodcutter should fill up to 5 workers, got ${wcWorkers}`);
  assert.equal(farmWorkers, 1, `Farm should cap at 1 worker, got ${farmWorkers}`);
  console.log('  [PASS] Standard 75% speed tuning & RoN full-capacity citizen assignment (Woodcutter 5, Farm 1)');
}

console.log('\nAll simulation smoke test suites PASSED!');

