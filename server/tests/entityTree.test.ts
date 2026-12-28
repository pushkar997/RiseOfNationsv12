import assert from 'node:assert/strict';
import {
  AGES,
  BUILDINGS,
  RARE_RESOURCE_INFO,
  SPECIAL_TECHS,
  UNITS,
  FUTURE_TECH_COMBAT_BONUS_PER_LEVEL,
  FUTURE_TECH_GATHER_BONUS_PER_LEVEL,
  FUTURE_TECH_MAX_LEVEL,
  getFutureTechCost,
  getMaxBuildersForBuilding,
  getMultiBuilderFactor,
} from '../../shared/gameData.js';
import {
  CARRIER_HANGAR_SLOTS,
  classifyBuilding,
  classifyUnit,
  getBuildingCaps,
  getProducerBuilding,
  getUnitAgeName,
  getUnitCaps,
  hasForestNearby,
  ownerAgeOf,
} from '../../shared/entityTree.js';
import type { AgeIndex, BuildingType, RareResourceKind, UnitType } from '../../shared/types.js';
import { GameSimulation } from '../src/simulation.js';
import { runBotAI } from '../src/ai.js';

function createTestSim(mapId: 'river_crossing' | 'open_plains' = 'river_crossing') {
  return new GameSimulation('TREE', { mapId, pacing: 'blitz', wonderVictory: true, maxPlayers: 2 }, [
    { id: 'p1', name: 'Aurelia', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
    { id: 'p2', name: 'Kaldor', nation: 'kaldor', isBot: true, connected: true, slotIndex: 1 },
  ]);
}

function findWaterTile(sim: GameSimulation): { x: number; y: number } {
  for (let y = 2; y < sim.mapData.height - 2; y++) {
    for (let x = 2; x < sim.mapData.width - 2; x++) {
      if (sim.mapData.tiles[y * sim.mapData.width + x] === 'water') {
        return { x: x + 0.5, y: y + 0.5 };
      }
    }
  }
  throw new Error('No water tile found on map');
}

console.log('Running Entity Tree, Carrier, Economy & Production-Mode test suite...');

// 1. Every UnitType has exactly one valid producer building with building.minAge <= unit.minAge
{
  const unitTypes = Object.keys(UNITS) as UnitType[];
  for (const ut of unitTypes) {
    const producers = (Object.keys(BUILDINGS) as BuildingType[]).filter((bt) =>
      BUILDINGS[bt].trains.includes(ut),
    );
    assert.equal(producers.length, 1, `Unit ${ut} should have exactly 1 producer, found ${producers.length}`);
    const prod = producers[0];
    assert.equal(getProducerBuilding(ut), prod, `getProducerBuilding(${ut}) mismatch`);
    assert.ok(
      BUILDINGS[prod].minAge <= UNITS[ut].minAge,
      `Producer ${prod} (Age ${BUILDINGS[prod].minAge}) must unlock <= unit ${ut} (Age ${UNITS[ut].minAge})`,
    );
    const caps = getUnitCaps(ut);
    assert.equal(caps.producer, prod);
    assert.equal(caps.minAge, UNITS[ut].minAge);
  }
  console.log('  [PASS] 1. Every UnitType has exactly one valid producer building and reachable minAge');
}

// 2. Every BUILDINGS[b].specialTechs matches SPECIAL_TECHS[id].building === b & no pre-Age-5 Oil tech
{
  const listed = new Set<string>();
  for (const [bt, bDef] of Object.entries(BUILDINGS) as [BuildingType, (typeof BUILDINGS)[BuildingType]][]) {
    for (const tid of bDef.specialTechs) {
      const tDef = SPECIAL_TECHS[tid];
      assert.ok(tDef, `Unknown specialTech ${tid} on ${bt}`);
      assert.equal(tDef.building, bt, `Special tech ${tid} listed on ${bt} but belongs to ${tDef.building}`);
      assert.ok(bDef.minAge <= tDef.minAge, `Special tech ${tid} minAge < building ${bt} minAge`);
      listed.add(tid);
    }
  }
  for (const [tid, tDef] of Object.entries(SPECIAL_TECHS)) {
    assert.ok(listed.has(tid), `Special tech ${tid} is not listed on its building ${tDef.building}`);
    if (tDef.cost.oil && tDef.cost.oil > 0) {
      assert.ok(tDef.minAge >= 5, `Special tech ${tid} costs Oil at Age ${tDef.minAge} (< Age 5)`);
    }
  }
  assert.equal(BUILDINGS.library.specialTechs.length, 0, 'Library should not hold University specialTechs');
  assert.equal(BUILDINGS.university.specialTechs.length, 5, 'University should hold all 5 Knowledge specialTechs');
  console.log('  [PASS] 2. All specialTechs match their producer building & no pre-Age-5 Oil cost');
}

// 3. getUnitAgeName resolves a valid era name from minAge through Age 7
{
  for (const ut of Object.keys(UNITS) as UnitType[]) {
    const def = UNITS[ut];
    for (let a = def.minAge; a <= 7; a++) {
      const resolved = getUnitAgeName(ut, a as AgeIndex);
      assert.ok(resolved && resolved.length > 0, `Empty age name for ${ut} at Age ${a}`);
    }
  }
  assert.equal(getUnitAgeName('fishing_boat', 1), 'Fishing Boat');
  assert.equal(getUnitAgeName('fishing_boat', 3), 'Fishing Ketch');
  assert.equal(getUnitAgeName('caravan', 4), 'Trade Wagon');
  assert.equal(getUnitAgeName('supply_wagon', 4), 'Supply Wagon');
  assert.equal(getUnitAgeName('supply_wagon', 7), 'Logistics Van');
  console.log('  [PASS] 3. getUnitAgeName resolves valid era names across all Ages (including intermediate ages)');
}

// 4. Per-player Age 7 vs Age 3 isolation
{
  const sim = createTestSim();
  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  p1.age = 3;
  p2.age = 3;
  const w = findWaterTile(sim);
  const ship1 = sim.spawnUnit('p1', 'warship', w.x, w.y);
  const ship2 = sim.spawnUnit('p2', 'warship', w.x + 1, w.y);
  const p2HpBefore = ship2.maxHp;
  const p2AtkBefore = sim.getUnitMaxHp(p2, 'warship');

  // Advance p1 to Age 7
  p1.age = 7;
  sim.step();
  assert.equal(ownerAgeOf(sim, 'p1'), 7);
  assert.equal(ownerAgeOf(sim, 'p2'), 3);
  assert.equal(ship2.maxHp, p2HpBefore, 'Player 2 ship HP must not change when Player 1 reaches Age 7');
  assert.equal(sim.getUnitMaxHp(p2, 'warship'), p2AtkBefore, 'Player 2 warship maxHp lookup must stay Age 3');
  assert.ok(sim.getUnitMaxHp(p1, 'warship') > sim.getUnitMaxHp(p2, 'warship'), 'Age 7 warship should outscale Age 3');
  assert.equal(getUnitAgeName('warship', ownerAgeOf(sim, 'p2')), 'Frigate');
  assert.equal(getUnitAgeName('warship', ownerAgeOf(sim, 'p1')), 'Aegis Destroyer');
  console.log('  [PASS] 4. Per-player Age 7 vs Age 3 isolation preserved');
}

// 5. Transport destruction removes passengers with zero dangling references
{
  const sim = createTestSim();
  const w = findWaterTile(sim);
  const transport = sim.spawnUnit('p1', 'transport_ship', w.x, w.y);
  const soldier1 = sim.spawnUnit('p1', 'heavy_infantry', w.x, w.y);
  const soldier2 = sim.spawnUnit('p1', 'ranged', w.x, w.y);
  soldier1.garrisonedIn = transport.id;
  soldier2.garrisonedIn = transport.id;
  transport.passengerIds = [soldier1.id, soldier2.id];

  const classified = classifyUnit(transport);
  assert.equal(classified.role, 'naval');
  if (classified.role === 'naval' && classified.navalRole === 'transport') {
    assert.equal(classified.passengerIds.length, 2);
  } else {
    assert.fail('Transport should classify as naval/transport');
  }

  sim.handleCommand('p1', { type: 'cmd_delete', entityIds: [transport.id] });
  assert.equal(sim.units.has(transport.id), false);
  assert.equal(sim.units.has(soldier1.id), false, 'Passenger 1 should die with sunk transport');
  assert.equal(sim.units.has(soldier2.id), false, 'Passenger 2 should die with sunk transport');
  for (const u of sim.units.values()) {
    assert.notEqual(u.garrisonedIn, transport.id, 'No dangling garrisonedIn');
    assert.notEqual(u.embarkShipId, transport.id, 'No dangling embarkShipId');
  }
  console.log('  [PASS] 5. Transport destruction removes passengers with zero dangling references');
}

// 6. Aircraft Carrier lifecycle: train, dock/travel, launch, rebase, destroy & fuel-out crash
{
  const sim = createTestSim();
  const p1 = sim.players.get('p1')!;
  p1.age = 6;
  // Fund the player so training works with natural resource costs (production mode)
  Object.assign(p1.resources, { food: 5000, timber: 5000, metal: 5000, oil: 5000, wealth: 5000, knowledge: 5000 });
  const w = findWaterTile(sim);
  const carrier = sim.spawnUnit('p1', 'aircraft_carrier', w.x, w.y);

  // Train 3 fighters directly onto carrier deck
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'fighter' }), null);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'fighter' }), null);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'recon_plane' }), null);
  const overCapErr = sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'fighter' });
  assert.ok(overCapErr !== null, '4th aircraft on 3-slot carrier must be rejected');
  assert.equal(carrier.storedAircraftIds?.length, CARRIER_HANGAR_SLOTS);

  // Carrier moves and stored aircraft travel with it
  const firstPlaneId = carrier.storedAircraftIds![0];
  carrier.x += 2;
  carrier.y += 1;
  sim.step();
  const storedPlane = sim.units.get(firstPlaneId)!;
  assert.equal(storedPlane.storedOnCarrierId, carrier.id);
  assert.equal(storedPlane.x, carrier.x);
  assert.equal(storedPlane.y, carrier.y);

  // Launch all aircraft from carrier
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_launch', carrierId: carrier.id }), null);
  assert.equal(carrier.storedAircraftIds?.length ?? 0, 0, 'All stored aircraft should undock on launch');
  assert.equal(storedPlane.storedOnCarrierId, undefined);
  assert.equal(storedPlane.homeId, carrier.id);

  // Rebase one fighter back onto the carrier (within docking range -> docks immediately)
  storedPlane.x = carrier.x + 0.5;
  storedPlane.y = carrier.y + 0.5;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_rebase', unitIds: [storedPlane.id], targetId: carrier.id }), null);
  assert.equal(storedPlane.storedOnCarrierId, carrier.id, 'Rebased fighter near carrier should dock aboard');
  assert.ok(carrier.storedAircraftIds?.includes(storedPlane.id));

  // Destroy carrier -> docked plane dies with it; airborne plane with no airbase left crashes when fuel hits 0
  const airbornePlane = Array.from(sim.units.values()).find(
    (u) => u.ownerId === 'p1' && u.type === 'fighter' && u.id !== storedPlane.id,
  )!;
  airbornePlane.x = carrier.x + 8;
  airbornePlane.y = carrier.y + 8;
  airbornePlane.fuel = 0.05;

  sim.handleCommand('p1', { type: 'cmd_delete', entityIds: [carrier.id] });
  assert.equal(sim.units.has(carrier.id), false);
  assert.equal(sim.units.has(storedPlane.id), false, 'Docked fighter must be destroyed with carrier');
  assert.equal(airbornePlane.homeId, undefined, 'Airborne fighter homeId cleared when no other air home exists');

  // Step a few ticks until fuel runs out -> airborne plane crashes cleanly
  for (let i = 0; i < 15; i++) sim.step();
  assert.equal(sim.units.has(airbornePlane.id), false, 'Orphaned plane out of fuel must crash instead of flying forever');
  console.log('  [PASS] 6. Aircraft Carrier train/travel/launch/rebase/destroy & fuel-out crash verified');
}

// 7. Deleting (cmd_delete) and capturing a garrisoned building releases its garrison
{
  const sim = createTestSim();
  const cap1 = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  const fort = sim.spawnBuilding('p1', 'fort', cap1.tx + 3, cap1.ty, true, false);
  const g1 = sim.spawnUnit('p1', 'ranged', fort.tx + 1, fort.ty + 1);
  g1.garrisonedIn = fort.id;
  fort.garrisonIds.push(g1.id);

  sim.handleCommand('p1', { type: 'cmd_delete', entityIds: [fort.id] });
  assert.equal(sim.buildings.has(fort.id), false);
  assert.equal(g1.garrisonedIn, undefined, 'cmd_delete must clear garrisonedIn on garrisoned units');

  // Non-capital city capture releases garrison
  const city2 = sim.spawnBuilding('p1', 'city', cap1.tx + 6, cap1.ty, true, false);
  const g2 = sim.spawnUnit('p1', 'heavy_infantry', city2.tx + 1, city2.ty + 1);
  g2.garrisonedIn = city2.id;
  city2.garrisonIds.push(g2.id);
  city2.hp = 1;
  // Trigger capture via p2 siege attack or direct damage
  const attacker = sim.spawnUnit('p2', 'siege', city2.tx + 3, city2.ty + 1);
  sim.players.get('p2')!.atWarWith.push('p1');
  sim.players.get('p1')!.atWarWith.push('p2');
  sim.handleCommand('p2', { type: 'cmd_attack', unitIds: [attacker.id], targetId: city2.id });
  for (let i = 0; i < 40; i++) sim.step();
  assert.equal(city2.ownerId, 'p2', 'Non-capital city should be captured by p2');
  assert.equal(g2.garrisonedIn, undefined, 'City capture must release garrisoned units');
  assert.equal(city2.garrisonIds.length, 0);
  console.log('  [PASS] 7. cmd_delete and city capture release garrisons with zero stranded units');
}

// 8. Cross-domain targeting matrix
{
  const sim = createTestSim();
  const cap1 = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  const fort = sim.spawnBuilding('p1', 'fort', cap1.tx + 3, cap1.ty, true, false);
  const tower = sim.spawnBuilding('p1', 'tower', cap1.tx + 5, cap1.ty, true, false);

  assert.equal(getBuildingCaps('city', 7).canTargetAir, false);
  assert.equal(getBuildingCaps('fort', 3).canTargetAir, false);
  assert.equal(getBuildingCaps('fort', 5).canTargetAir, true);
  assert.equal(getBuildingCaps('tower', 4).canTargetAir, false);
  assert.equal(getBuildingCaps('tower', 5).canTargetAir, true);
  assert.equal(classifyBuilding(fort, 6).role, 'defensive');
  assert.equal(classifyBuilding(tower, 6).caps.detectsStealth, true);

  assert.equal(getUnitCaps('anti_air').canTargetAir, true);
  assert.equal(getUnitCaps('fighter').canTargetAir, true);
  assert.equal(getUnitCaps('helicopter').canTargetAir, true);
  assert.equal(getUnitCaps('light_ship').canTargetAir, true);
  assert.equal(getUnitCaps('light_ship').detectsStealth, true);
  assert.equal(getUnitCaps('aircraft_carrier').canTargetAir, true);
  assert.equal(getUnitCaps('aircraft_carrier').airHome, true);
  assert.equal(getUnitCaps('aircraft_carrier').hangarSlots, CARRIER_HANGAR_SLOTS);
  assert.equal(getUnitCaps('siege').canTargetAir, false);
  assert.equal(getUnitCaps('warship').canTargetAir, true);
  assert.equal(getUnitCaps('bombard_ship').canTargetAir, true);
  assert.equal(getUnitCaps('submarine').domain, 'sea');
  console.log('  [PASS] 8. Cross-domain targeting matrix verified across buildings, ships, land, and air');
}

// 9. Rally points route newly trained units to the set rally point
{
  const sim = createTestSim();
  const cap1 = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  // Fund the player so training works with natural resource costs (production mode)
  Object.assign(sim.players.get('p1')!.resources, { food: 5000, timber: 5000, metal: 5000, oil: 5000, wealth: 5000, knowledge: 5000 });
  const barracks = sim.spawnBuilding('p1', 'barracks', cap1.tx + 3, cap1.ty, true, false);
  const rallyX = Math.min(sim.mapData.width - 3, barracks.tx + 5.5);
  const rallyY = barracks.ty + 0.5;
  assert.equal(
    sim.handleCommand('p1', { type: 'cmd_set_rally', buildingId: barracks.id, x: rallyX, y: rallyY }),
    null,
  );
  assert.ok(barracks.rallyPoint);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: barracks.id, unitType: 'light_infantry' }), null);
  const beforeIds = new Set(sim.units.keys());
  // Wait until the unit finishes training (natural train time in production mode, fast in dev mode)
  let trained: ReturnType<typeof sim.units.get>;
  for (let i = 0; i < 200 && !trained; i++) {
    sim.step();
    trained = Array.from(sim.units.values()).find((u) => !beforeIds.has(u.id) && u.type === 'light_infantry');
  }
  assert.ok(trained, 'Barracks should finish training light_infantry');
  assert.equal(trained!.state, 'move', 'Newly trained unit should move toward rallyPoint');
  assert.ok(trained!.targetPos && Math.hypot(trained!.targetPos.x - rallyX, trained!.targetPos.y - rallyY) < 0.5);
  console.log('  [PASS] 9. Rally points route newly trained units to target coordinates');
}

// 10. Rare resources, multi-worker construction, Oil Age-5+ gate, and production-mode AI progression
{
  // 10a. Rare resource definitions & multi-worker diminishing returns
  const rareKinds: RareResourceKind[] = ['spices', 'silk', 'gems', 'dyes', 'furs', 'salt'];
  for (const rk of rareKinds) {
    const info = RARE_RESOURCE_INFO[rk];
    assert.ok(info.wealthPerTick >= 7, `${rk} wealthPerTick should be realistic`);
    assert.ok(info.bonusPerTick >= 4, `${rk} bonusPerTick should be realistic`);
    assert.ok(info.passiveSummary.length > 5, `${rk} must expose passiveSummary`);
  }
  assert.equal(getMaxBuildersForBuilding('city'), 6);
  assert.equal(getMaxBuildersForBuilding('wonder'), 10);
  assert.equal(getMultiBuilderFactor(1), 1);
  assert.equal(getMultiBuilderFactor(2), 1.5);
  assert.ok(getMultiBuilderFactor(4) > getMultiBuilderFactor(2) && getMultiBuilderFactor(4) < 3);

  // 10b. Oil Age-5+ gating in production mode
  const sim = createTestSim();
  sim.productionModeOverride = true;
  const p1 = sim.players.get('p1')!;
  p1.age = 2;
  const oilNode = sim.mapData.nodes.find((n) => n.type === 'oil_patch');
  const cit = Array.from(sim.units.values()).find((u) => u.ownerId === 'p1' && u.type === 'citizen')!;
  if (oilNode) {
    const err = sim.handleCommand('p1', {
      type: 'cmd_gather',
      unitIds: [cit.id],
      resource: 'oil',
      tx: oilNode.x,
      ty: oilNode.y,
    });
    assert.ok(err !== null && err.includes('Age 5'), 'Citizens must not gather oil_patch before Age 5 in production mode');
  }
  const offshoreOil = sim.waterResources.find((wn) => wn.kind === 'oil');
  if (offshoreOil) {
    const boat = sim.spawnUnit('p1', 'fishing_boat', offshoreOil.x + 0.5, offshoreOil.y + 0.5);
    const err = sim.handleCommand('p1', {
      type: 'cmd_gather',
      unitIds: [boat.id],
      resource: 'oil',
      tx: offshoreOil.x,
      ty: offshoreOil.y,
    });
    assert.ok(err !== null && err.includes('Age 5'), 'Fishing boats must not gather offshore oil before Age 5 in production mode');
  }

  // 10c. Production-mode AI bot trains Scholars & advances past Age 1 with zero dangling refs
  const aiSim = new GameSimulation('PROD', { mapId: 'open_plains', pacing: 'blitz', wonderVictory: false, maxPlayers: 2 }, [
    { id: 'b1', name: 'BotA', nation: 'aurelia', isBot: true, connected: true, slotIndex: 0 },
    { id: 'b2', name: 'BotB', nation: 'vespera', isBot: true, connected: true, slotIndex: 1 },
  ]);
  aiSim.productionModeOverride = true;
  const b1 = aiSim.players.get('b1')!;
  // Give realistic early-mid economy trickle so headless test runs fast (~3000 ticks = 5 min blitz)
  b1.resources.food = 600;
  b1.resources.timber = 600;
  b1.resources.metal = 400;
  b1.resources.wealth = 400;
  for (let i = 0; i < 3600; i++) {
    runBotAI(aiSim);
    aiSim.step();
    if (b1.age >= 2) break;
  }
  const b1Uni = Array.from(aiSim.buildings.values()).find((b) => b.ownerId === 'b1' && b.type === 'university' && b.built);
  assert.ok(b1Uni && b1Uni.scholarsAssigned > 0, `Production-mode AI must build University and train Scholars (got ${b1Uni?.scholarsAssigned ?? 0})`);
  assert.ok(b1.age >= 2, `Production-mode AI must advance past Age 1 (reached Age ${b1.age})`);
  for (const u of aiSim.units.values()) {
    if (u.garrisonedIn) {
      assert.ok(
        aiSim.buildings.has(u.garrisonedIn) || aiSim.units.has(u.garrisonedIn),
        'No dangling garrisonedIn references in production-mode sim',
      );
    }
  }
  console.log(`  [PASS] 10. Rare resources, multi-worker scaling, Oil Age-5+ gate & production-mode AI (Scholars=${b1Uni.scholarsAssigned}, Age=${AGES[b1.age].name})`);
}

// 11. Woodcutter Camp tree-only placement rule
{
  const sim = createTestSim('open_plains');
  const p1 = sim.players.get('p1')!;
  p1.resources.timber = 500;
  const citizen = Array.from(sim.units.values()).find((u) => u.ownerId === 'p1' && u.type === 'citizen')!;

  // Find a grass tile in p1 territory with NO forest within 2 tiles
  let openSite: { x: number; y: number } | null = null;
  let forestSite: { x: number; y: number } | null = null;
  for (let y = 1; y < sim.mapData.height - 1; y++) {
    for (let x = 1; x < sim.mapData.width - 1; x++) {
      if (sim.territory[y * sim.mapData.width + x] !== 'p1') continue;
      const t = sim.mapData.tiles[y * sim.mapData.width + x];
      if (t !== 'grass' && t !== 'forest') continue;
      const occupied = Array.from(sim.buildings.values()).some(
        (b) => x < b.tx + b.size && x + 1 > b.tx && y < b.ty + b.size && y + 1 > b.ty,
      );
      if (occupied) continue;
      const nearForest = hasForestNearby(sim.mapData, x, y, 1, 2);
      if (!nearForest && !openSite) openSite = { x, y };
      if (nearForest && !forestSite) forestSite = { x, y };
    }
  }
  assert.ok(openSite, 'Test map should have open grass inside p1 territory far from trees');
  assert.ok(forestSite, 'Test map should have a valid tile near forest inside p1 territory');

  const rejectErr = sim.handleCommand('p1', {
    type: 'cmd_build',
    unitIds: [citizen.id],
    buildingType: 'woodcutter',
    tx: openSite!.x,
    ty: openSite!.y,
  });
  assert.equal(rejectErr, 'Needs trees nearby', 'Woodcutter far from trees must be rejected');

  const acceptErr = sim.handleCommand('p1', {
    type: 'cmd_build',
    unitIds: [citizen.id],
    buildingType: 'woodcutter',
    tx: forestSite!.x,
    ty: forestSite!.y,
  });
  assert.equal(acceptErr, null, 'Woodcutter next to forest must be accepted');
  console.log('  [PASS] 11. Woodcutter Camp tree-only placement enforced on server & shared validator');
}

// 12. Future Tech exponential cost scaling & cumulative gather/combat bonus
{
  const c0 = getFutureTechCost(0);
  const c1 = getFutureTechCost(1);
  const c2 = getFutureTechCost(2);
  assert.equal(c0.knowledge, 600);
  assert.equal(c1.knowledge, Math.round(600 * 1.6));
  assert.equal(c2.knowledge, Math.round(600 * 1.6 * 1.6));
  assert.ok((c2.oil ?? 0) > (c1.oil ?? 0) && (c1.oil ?? 0) > (c0.oil ?? 0), 'Future Tech oil cost must grow exponentially');

  const sim = createTestSim('open_plains');
  sim.productionModeOverride = true;
  const p1 = sim.players.get('p1')!;
  p1.age = 7;
  p1.resources = { food: 100000, timber: 100000, metal: 100000, oil: 100000, wealth: 100000, knowledge: 100000 };
  const lib = sim.spawnBuilding('p1', 'library', 3, 3, true, false);

  const hpBefore = sim.getUnitMaxHp(p1, 'heavy_infantry');
  const atkBefore = sim.getUnitAttack(p1, 'heavy_infantry');
  const kBefore = p1.resources.knowledge;

  assert.equal(sim.handleCommand('p1', { type: 'cmd_research_special', buildingId: lib.id, techId: 'future_tech' }), null);
  assert.equal(kBefore - p1.resources.knowledge, c0.knowledge, 'Lv 1 Future Tech must deduct base cost');
  for (let i = 0; i < 400; i++) sim.step();
  assert.equal(p1.techs.futureTech, 1, 'Future Tech should increment to Lv 1');

  const hpAfter = sim.getUnitMaxHp(p1, 'heavy_infantry');
  const atkAfter = sim.getUnitAttack(p1, 'heavy_infantry');
  assert.ok(hpAfter > hpBefore, `Future Tech Lv 1 must increase military HP (${hpBefore} -> ${hpAfter})`);
  assert.ok(atkAfter > atkBefore, `Future Tech Lv 1 must increase military attack (${atkBefore} -> ${atkAfter})`);
  assert.equal(FUTURE_TECH_COMBAT_BONUS_PER_LEVEL, 0.03);
  assert.equal(FUTURE_TECH_GATHER_BONUS_PER_LEVEL, 0.05);

  const kBeforeLv2 = p1.resources.knowledge;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_research_special', buildingId: lib.id, techId: 'future_tech' }), null);
  assert.equal(kBeforeLv2 - p1.resources.knowledge, c1.knowledge, 'Lv 2 Future Tech must deduct 1.6x exponential cost');

  p1.techs.futureTech = FUTURE_TECH_MAX_LEVEL;
  lib.queue = [];
  const capErr = sim.handleCommand('p1', { type: 'cmd_research_special', buildingId: lib.id, techId: 'future_tech' });
  assert.ok(capErr !== null && capErr.includes('maxed'), 'Future Tech must stop cleanly at max level');
  console.log('  [PASS] 12. Future Tech exponential cost (1.6x) & cumulative gather/combat bonuses verified');
}

// 13. Aircraft Carrier auto-scramble when enemy enters strike range
{
  const sim = createTestSim('river_crossing');
  const p1 = sim.players.get('p1')!;
  const p2 = sim.players.get('p2')!;
  p1.age = 7;
  p2.age = 7;
  // Fund the player so training works with natural resource costs (production mode)
  Object.assign(p1.resources, { food: 5000, timber: 5000, metal: 5000, oil: 5000, wealth: 5000, knowledge: 5000 });
  p1.atWarWith = ['p2'];
  p2.atWarWith = ['p1'];

  // Find a water tile for the carrier
  let waterX = 18;
  let waterY = 12;
  outer: for (let y = 4; y < sim.mapData.height - 4; y++) {
    for (let x = 4; x < sim.mapData.width - 4; x++) {
      if (sim.mapData.tiles[y * sim.mapData.width + x] === 'water') {
        waterX = x + 0.5;
        waterY = y + 0.5;
        break outer;
      }
    }
  }
  const carrier = sim.spawnUnit('p1', 'aircraft_carrier', waterX, waterY);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'fighter' }), null);
  assert.equal(carrier.storedAircraftIds?.length, 1, 'Carrier should start with 1 docked fighter');
  const fighterId = carrier.storedAircraftIds![0];

  // Spawn an enemy ship within strike range (7 tiles away)
  const enemyShip = sim.spawnUnit('p2', 'warship', Math.min(sim.mapData.width - 1.5, waterX + 6), waterY);
  const enemyHpStart = enemyShip.hp;

  // Step a few seconds so carrier auto-scrambles fighter, fighter strikes, and returns to dock
  let scrambled = false;
  let returnedToDeck = false;
  for (let i = 0; i < 320; i++) {
    sim.step();
    const f = sim.units.get(fighterId);
    if (f && !f.storedOnCarrierId && f.state === 'strike') scrambled = true;
    if (scrambled && f && f.storedOnCarrierId === carrier.id) {
      returnedToDeck = true;
      break;
    }
  }
  assert.ok(scrambled, 'Carrier must auto-scramble docked fighter when enemy enters strike range');
  assert.ok(enemyShip.hp < enemyHpStart || !sim.units.has(enemyShip.id), 'Scrambled fighter must damage enemy target');
  assert.ok(returnedToDeck, 'Scrambled fighter must return and re-dock on its carrier after sortie');
  console.log('  [PASS] 13. Aircraft Carrier auto-scramble, strike & return-to-deck verified');
}

console.log('\nAll Entity Tree & Production-Mode tests PASSED!');

