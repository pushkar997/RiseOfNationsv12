import assert from 'node:assert/strict';
import { AGES, TICK_DT, WONDER_HOLD_SECONDS, getScaledAgeCost } from '../../shared/gameData.js';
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
  const p2Cap = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p2' && b.type === 'city')!;
  const intruder = sim.spawnUnit('p1', 'light_infantry', p2Cap.tx - 2, p2Cap.ty - 2);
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

// 8. Market trade & Knowledge protection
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

console.log('\nAll 8 simulation smoke test suites PASSED!');
