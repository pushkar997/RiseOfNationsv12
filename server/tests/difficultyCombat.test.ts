import assert from 'node:assert/strict';
import {
  BOT_DIFFICULTIES,
  BOT_DIFFICULTY_ORDER,
  TICK_DT,
  UNITS,
  canAttackNaval,
  getBuildingVsUnitMultiplier,
  getCombatMultiplier,
} from '../../shared/gameData.js';
import type { BotDifficulty } from '../../shared/types.js';
import { runBotAI } from '../src/ai.js';
import { GameSimulation } from '../src/simulation.js';

console.log('Running AI difficulty & combat chemistry tests...');

function makeSim(code: string, botDifficulty?: BotDifficulty, bot = false) {
  return new GameSimulation(
    code,
    { mapId: 'river_crossing', pacing: 'standard', wonderVictory: false, maxPlayers: 2, botDifficulty },
    [
      { id: 'p1', name: 'Human', nation: 'aurelia', isBot: false, connected: true, slotIndex: 0 },
      { id: 'p2', name: 'Bot', nation: 'kaldor', isBot: bot, connected: true, slotIndex: 1 },
    ],
  );
}

function coast(sim: GameSimulation) {
  const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const w = sim.mapData.width;
  for (let y = 2; y < sim.mapData.height - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      if (sim.mapData.tiles[y * w + x] !== 'water') continue;
      // water tile with more water further out and land beside it
      for (const [dx, dy] of dirs) {
        const sx = x + dx;
        const sy = y + dy;
        const t = sim.mapData.tiles[sy * w + sx];
        const ox = x - dx;
        const oy = y - dy;
        if (t === 'grass' && sim.mapData.tiles[oy * w + ox] === 'water') {
          return { water: { x: x + 0.5, y: y + 0.5 }, shore: { x: sx + 0.5, y: sy + 0.5 }, out: { x: ox + 0.5, y: oy + 0.5 } };
        }
      }
    }
  }
  throw new Error('no coast');
}

// ---------- 1. Difficulty profiles ----------
{
  assert.deepEqual(BOT_DIFFICULTY_ORDER, ['easy', 'normal', 'hard', 'expert']);
  const [e, n, h, x] = BOT_DIFFICULTY_ORDER.map((d) => BOT_DIFFICULTIES[d]);
  assert.ok(e.economyMult < n.economyMult && n.economyMult < h.economyMult && h.economyMult < x.economyMult, 'economy scales up with difficulty');
  assert.ok(e.decisionTicks > n.decisionTicks && n.decisionTicks > h.decisionTicks && h.decisionTicks > x.decisionTicks, 'decision cadence tightens with difficulty');
  assert.ok(e.armyCap < n.armyCap && n.armyCap < h.armyCap && h.armyCap < x.armyCap, 'army cap grows with difficulty');
  assert.ok(e.raidDelaySec > 0 && e.ageUpDelaySec > 0, 'easy delays raids and age-ups');
  assert.ok(!e.counterCompose && !n.counterCompose && h.counterCompose && x.counterCompose, 'hard/expert counter-compose');
  assert.ok(x.focusFire && x.navalCoordination, 'expert focus-fires and coordinates navy');
  assert.equal(n.economyMult, 1, 'normal is the 1.0x baseline');

  // Default difficulty is normal; explicit settings propagate to bot players only
  assert.equal(makeSim('D0', undefined, true).players.get('p2')!.botDifficulty, 'normal');
  for (const d of BOT_DIFFICULTY_ORDER) {
    const sim = makeSim('D_' + d, d, true);
    assert.equal(sim.players.get('p2')!.botDifficulty, d);
    assert.equal(sim.players.get('p1')!.botDifficulty, undefined, 'humans have no bot difficulty');
    // Run the AI for 3 simulated minutes without errors
    for (let i = 0; i < 1800; i++) {
      runBotAI(sim);
      sim.step(TICK_DT);
    }
    assert.ok(sim.players.get('p2')!.pop > 0, d + ' bot must keep playing');
  }
  const bad = makeSim('DBAD', 'nightmare' as BotDifficulty, true);
  assert.equal(bad.players.get('p2')!.botDifficulty, 'normal', 'unknown difficulty falls back to normal');
  console.log('  [PASS] Easy / Normal / Hard / Expert profiles are distinct and all four bots run cleanly for 3 min');
}

// Economy multiplier actually changes bot gathering
{
  const gathered: Record<string, number> = {};
  for (const d of BOT_DIFFICULTY_ORDER) {
    const sim = makeSim('E_' + d, d, true);
    const bot = sim.players.get('p2')!;
    const before = bot.resources.food + bot.resources.timber + bot.resources.metal;
    for (let i = 0; i < 1200; i++) {
      runBotAI(sim);
      sim.step(TICK_DT);
    }
    gathered[d] = bot.resources.food + bot.resources.timber + bot.resources.metal - before + 0; // net (includes spending)
    gathered[d + '_cit'] = Array.from(sim.units.values()).filter((u) => u.ownerId === 'p2' && u.type === 'citizen').length;
  }
  console.log('  [INFO] Bot citizens after 2 min by difficulty:', BOT_DIFFICULTY_ORDER.map((d) => d + '=' + gathered[d + '_cit']).join(', '));
  assert.ok(gathered.easy_cit <= gathered.expert_cit, 'easy bot keeps fewer citizens than expert');
  console.log('  [PASS] Difficulty drives bot economy size');
}

// ---------- 2. Combat chemistry ----------
{
  // Targeting eligibility
  for (const t of ['light_infantry', 'heavy_infantry', 'cavalry', 'scout', 'spy'] as const) assert.equal(canAttackNaval(t), false, t + ' (melee) cannot attack ships');
  for (const t of ['ranged', 'light_cavalry', 'siege', 'light_ship', 'warship', 'fighter'] as const) assert.equal(canAttackNaval(t), true, t + ' can attack ships');

  // Archers vs ships: reduced
  assert.equal(getCombatMultiplier('ranged', 'light_ship'), 0.6);
  assert.equal(getCombatMultiplier('ranged', 'transport_ship'), 0.6);
  assert.equal(getCombatMultiplier('ranged', 'warship'), 0.4);
  assert.equal(getCombatMultiplier('ranged', 'bombard_ship'), 0.4);
  assert.equal(getCombatMultiplier('ranged', 'submarine'), 0.4);
  // Siege vs ships: anti-ship bonus
  assert.equal(getCombatMultiplier('siege', 'warship'), 1.6);
  assert.equal(getCombatMultiplier('siege', 'light_ship'), 1.6);
  assert.equal(UNITS.siege.counters.building, 2.8);
  // Ships vs shore units
  assert.ok(Math.abs(getCombatMultiplier('light_ship', 'ranged') - 1.2) < 1e-9);
  assert.ok(Math.abs(getCombatMultiplier('light_ship', 'heavy_infantry') - 1.2) < 1e-9);
  assert.equal(getCombatMultiplier('warship', 'ranged'), 1);
  assert.equal(UNITS.warship.counters.building, 1.6);
  assert.equal(UNITS.bombard_ship.counters.building, 2.6);
  // Towers / forts vs ships
  assert.equal(getBuildingVsUnitMultiplier('tower', 'warship'), 1.6);
  assert.equal(getBuildingVsUnitMultiplier('fort', 'light_ship'), 1.6);
  assert.equal(getBuildingVsUnitMultiplier('tower', 'ranged'), 1);

  // Land triangle
  assert.equal(getCombatMultiplier('heavy_infantry', 'cavalry'), 1.9);
  assert.equal(getCombatMultiplier('cavalry', 'ranged'), 1.7);
  assert.equal(getCombatMultiplier('cavalry', 'siege'), 1.8);
  assert.equal(getCombatMultiplier('light_cavalry', 'ranged'), 1.85);
  assert.equal(getCombatMultiplier('ranged', 'heavy_infantry'), 1.4);
  assert.equal(getCombatMultiplier('ranged', 'cavalry'), 1);
  assert.equal(getCombatMultiplier('heavy_infantry', 'ranged'), 1);

  // Naval triangle: Heavy > Light > Sub/Transport > Heavy
  assert.equal(getCombatMultiplier('warship', 'light_ship'), 1.4);
  assert.equal(getCombatMultiplier('bombard_ship', 'light_ship'), 1.4);
  assert.equal(getCombatMultiplier('light_ship', 'warship'), 1, 'light ships no longer beat heavy ships');
  assert.equal(getCombatMultiplier('light_ship', 'submarine'), 1.9);
  assert.equal(getCombatMultiplier('light_ship', 'transport_ship'), 1.6);
  assert.equal(getCombatMultiplier('submarine', 'warship'), 2.0);
  assert.equal(getCombatMultiplier('submarine', 'bombard_ship'), 2.2);
  console.log('  [PASS] Counter multipliers: archers vs ships, ships vs shore, siege/towers vs ships, land & naval triangles');
}

// Damage actually applied in simulation: archer shooting a ship
function firstHit(attacker: 'ranged' | 'siege', target: 'light_ship' | 'warship' | 'heavy_infantry') {
  const sim = makeSim('HIT');
  const c = coast(sim);
  const a = sim.spawnUnit('p1', attacker, c.shore.x, c.shore.y);
  const onWater = target !== 'heavy_infantry';
  const t = onWater ? sim.spawnUnit('p2', target, c.water.x, c.water.y) : sim.spawnUnit('p2', target, c.shore.x + 0.2, c.shore.y);
  const hp0 = t.hp;
  const err = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [a.id], targetId: t.id });
  assert.equal(err, null, attacker + ' attack order on ' + target + ' should be accepted, got ' + err);
  for (let i = 0; i < 200 && t.hp === hp0 && sim.units.has(t.id); i++) sim.step(TICK_DT);
  return { dmg: hp0 - t.hp, base: sim.getUnitAttack(sim.players.get('p1')!, attacker) };
}
{
  const vsLight = firstHit('ranged', 'light_ship');
  const vsHeavy = firstHit('ranged', 'warship');
  const vsInf = firstHit('ranged', 'heavy_infantry');
  assert.ok(vsLight.dmg > 0, 'archer must damage a nearby light ship');
  assert.ok(Math.abs(vsLight.dmg - vsLight.base * 0.6) < 0.01, 'archer vs light ship = 0.6x, got ' + vsLight.dmg / vsLight.base);
  assert.ok(Math.abs(vsHeavy.dmg - vsHeavy.base * 0.4) < 0.01, 'archer vs heavy ship = 0.4x, got ' + vsHeavy.dmg / vsHeavy.base);
  assert.ok(Math.abs(vsInf.dmg - vsInf.base * 1.4) < 0.01, 'archer vs heavy infantry = 1.4x, got ' + vsInf.dmg / vsInf.base);
  console.log('  [PASS] In-sim archer damage: light ship 0.6x, heavy ship 0.4x, heavy infantry 1.4x');
}

// Melee cannot attack ships on water
{
  const sim = makeSim('MELEE');
  const c = coast(sim);
  for (const type of ['heavy_infantry', 'light_infantry', 'cavalry'] as const) {
    const m = sim.spawnUnit('p1', type, c.shore.x, c.shore.y);
    const ship = sim.spawnUnit('p2', 'light_ship', c.water.x, c.water.y);
    const err = sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [m.id], targetId: ship.id });
    assert.ok(err && /cannot attack ships/.test(err), type + ' attack order on a ship must be rejected, got ' + err);
    const hp0 = ship.hp;
    for (let i = 0; i < 100; i++) sim.step(TICK_DT);
    assert.equal(ship.hp, hp0, type + ' must not damage the ship');
    const tile = sim.mapData.tiles[Math.floor(m.y) * sim.mapData.width + Math.floor(m.x)];
    assert.notEqual(tile, 'water', type + ' must not walk into water after the ship');
    sim.units.delete(m.id);
    sim.units.delete(ship.id);
  }
  // Ranged can be ordered to attack the ship
  const archer = sim.spawnUnit('p1', 'ranged', c.shore.x, c.shore.y);
  const ship = sim.spawnUnit('p2', 'light_ship', c.water.x, c.water.y);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_attack', unitIds: [archer.id], targetId: ship.id }), null);
  console.log('  [PASS] Melee land units cannot attack or chase ships on water; archers can');
}

// Ship firing on a shore archer
{
  const sim = makeSim('SHIP');
  const c = coast(sim);
  const ship = sim.spawnUnit('p2', 'light_ship', c.water.x, c.water.y);
  const archer = sim.spawnUnit('p1', 'ranged', c.shore.x, c.shore.y);
  archer.attackCooldown = 999; // isolate the ship's shot
  const hp0 = archer.hp;
  assert.equal(sim.handleCommand('p2', { type: 'cmd_attack', unitIds: [ship.id], targetId: archer.id }), null, 'ship can target shore units');
  for (let i = 0; i < 200 && archer.hp === hp0; i++) sim.step(TICK_DT);
  const base = sim.getUnitAttack(sim.players.get('p2')!, 'light_ship');
  assert.ok(archer.hp < hp0, 'light ship must damage shore archer');
  assert.ok(Math.abs(hp0 - archer.hp - base * 1.2) < 0.01, 'light ship vs shore foot = 1.2x, got ' + (hp0 - archer.hp) / base);
  console.log('  [PASS] Light ship fires on shore archers at 1.2x');
}

// 6. Retuned difficulty profile bounds (humanly beatable Expert + wave cooldowns)
{
  const [e, n, h, x] = BOT_DIFFICULTY_ORDER.map((d) => BOT_DIFFICULTIES[d]);
  assert.ok(x.decisionTicks >= 10, 'expert decision cadence must be >= 1.0s (10 ticks)');
  assert.ok(x.economyMult <= 1.2, 'expert economy multiplier must be <= 1.2x');
  assert.ok(h.economyMult <= 1.12, 'hard economy multiplier must be <= 1.12x');
  assert.ok(e.raidDelaySec > n.raidDelaySec && n.raidDelaySec > h.raidDelaySec && h.raidDelaySec > x.raidDelaySec && x.raidDelaySec >= 120, 'grace period scales by difficulty (>=2m)');
  assert.ok(e.waveCooldownSec > n.waveCooldownSec && n.waveCooldownSec > h.waveCooldownSec && h.waveCooldownSec > x.waveCooldownSec && x.waveCooldownSec >= 30, 'wave cooldown scales by difficulty');
  console.log('  [PASS] Retuned difficulty bounds & wave cooldowns verified');
}

// 7. Naval/Air counter fixes: Warship/Battleship AA, Sub vs Carrier, Carrier Bomber deployment & auto-scramble
{
  assert.equal(UNITS.warship.canTargetAir, true, 'warship has fleet AA');
  assert.equal(UNITS.bombard_ship.canTargetAir, true, 'battleship has fleet AA');
  assert.ok((UNITS.submarine.counters.aircraft_carrier ?? 1) >= 2.0, 'submarine counters aircraft_carrier');
  assert.ok((UNITS.anti_air.counters.helicopter ?? 1) >= 2.0, 'anti_air counters helicopter');
  const sim = makeSim('CARRIER');
  const p1 = sim.players.get('p1')!;
  p1.age = 6;
  p1.resources.metal = 1000;
  p1.resources.oil = 1000;
  p1.resources.wealth = 1000;
  const c = coast(sim);
  const carrier = sim.spawnUnit('p1', 'aircraft_carrier', c.water.x, c.water.y);
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'bomber' }), null, 'carrier can deploy bomber');
  assert.equal(sim.handleCommand('p1', { type: 'cmd_carrier_train', carrierId: carrier.id, unitType: 'fighter' }), null, 'carrier can deploy fighter');
  assert.equal(carrier.storedAircraftIds?.length, 2, 'carrier holds 2 docked aircraft');
  // Enemy attacks carrier -> auto-scrambles docked fighter
  const enemyShip = sim.spawnUnit('p2', 'light_ship', c.out.x, c.out.y);
  sim.handleCommand('p2', { type: 'cmd_attack', unitIds: [enemyShip.id], targetId: carrier.id });
  for (let i = 0; i < 60 && (carrier.storedAircraftIds?.length ?? 0) === 2; i++) sim.step(TICK_DT);
  assert.ok((carrier.storedAircraftIds?.length ?? 0) < 2, 'carrier auto-scrambles docked fighter when attacked');
  console.log('  [PASS] Naval/Air AA, Sub vs Carrier, Carrier Bombers & auto-scramble verified');
}

// 8. Idle citizens exist at start and after training
{
  const sim = makeSim('IDLE_CIT');
  const p1 = sim.players.get('p1')!;
  const startIdle = Array.from(sim.units.values()).filter((u) => u.ownerId === 'p1' && u.type === 'citizen' && u.state === 'idle');
  assert.ok(startIdle.length >= 1, 'human player starts with at least 1 idle citizen');
  // Run for 3 seconds: idle citizens must remain idle (not hijacked into raw forest gathering)
  for (let i = 0; i < 30; i++) sim.step(TICK_DT);
  const stillIdle = Array.from(sim.units.values()).filter((u) => u.ownerId === 'p1' && u.type === 'citizen' && u.state === 'idle');
  assert.ok(stillIdle.length >= 1, 'idle citizens remain idle instead of auto-hijacking into raw trees');

  // Put all current citizens to work, then train a new citizen -> newly trained citizen must stay idle
  for (const u of stillIdle) {
    u.state = 'gather';
    u.gatherResource = 'timber';
    u.targetPos = { x: u.x, y: u.y };
  }
  const city = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  p1.resources.food = 500;
  assert.equal(sim.handleCommand('p1', { type: 'cmd_train', buildingId: city.id, unitType: 'citizen' }), null);
  for (let i = 0; i < 200; i++) sim.step(TICK_DT);
  const postTrainIdle = Array.from(sim.units.values()).filter((u) => u.ownerId === 'p1' && u.type === 'citizen' && u.state === 'idle');
  assert.ok(postTrainIdle.length >= 1, 'newly trained citizen stays idle when no other idle citizen exists');
  console.log('  [PASS] Idle citizens exist at start and after training');
}

// 9. Citizen build queue (finishing A, then B)
{
  const sim = makeSim('BQUEUE');
  const p1 = sim.players.get('p1')!;
  p1.resources.timber = 1000;
  p1.resources.food = 1000;
  p1.resources.metal = 1000;
  const city = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  // Keep only 1 citizen so we strictly test sequential queue on the same citizen
  const cits = Array.from(sim.units.values()).filter((u) => u.ownerId === 'p1' && u.type === 'citizen');
  const builder = cits[0];
  builder.state = 'idle';
  builder.x = city.tx + 2.5;
  builder.y = city.ty + 2.5;
  for (let i = 1; i < cits.length; i++) sim.units.delete(cits[i].id);

  // Find two valid grass build tiles near the capital inside territory
  const tiles: Array<{ x: number; y: number }> = [];
  for (let dy = -4; dy <= 4 && tiles.length < 2; dy++) {
    for (let dx = -4; dx <= 4 && tiles.length < 2; dx++) {
      const tx = city.tx + dx;
      const ty = city.ty + dy;
      if (tx < 1 || ty < 1 || tx >= sim.mapData.width - 1 || ty >= sim.mapData.height - 1) continue;
      if (sim.territory[ty * sim.mapData.width + tx] !== 'p1') continue;
      if (sim.mapData.tiles[ty * sim.mapData.width + tx] !== 'grass') continue;
      const occ = Array.from(sim.buildings.values()).some((b) => tx >= b.tx && tx < b.tx + b.size && ty >= b.ty && ty < b.ty + b.size);
      if (occ) continue;
      if (tiles.some((t) => Math.abs(t.x - tx) <= 1 && Math.abs(t.y - ty) <= 1)) continue;
      tiles.push({ x: tx, y: ty });
    }
  }
  assert.equal(tiles.length, 2, 'found 2 build tiles near capital');

  assert.equal(sim.handleCommand('p1', { type: 'cmd_build', unitIds: [builder.id], buildingType: 'barracks', tx: tiles[0].x, ty: tiles[0].y }), null);
  const bA = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'barracks')!;
  assert.equal(builder.targetId, bA.id, 'builder starts on building A');

  assert.equal(sim.handleCommand('p1', { type: 'cmd_build', unitIds: [builder.id], buildingType: 'library', tx: tiles[1].x, ty: tiles[1].y }), null);
  const bB = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'library')!;
  assert.equal(builder.targetId, bA.id, 'builder stays on A instead of switching to B');
  assert.ok(builder.buildQueue?.includes(bB.id), 'building B is queued on builder');

  // Step until both A and B are built
  for (let i = 0; i < 600 && (!bA.built || !bB.built); i++) sim.step(TICK_DT);
  assert.equal(bA.built, true, 'building A finished');
  assert.equal(bB.built, true, 'building B finished after A via build queue');
  console.log('  [PASS] Citizen build queue finishes A then automatically builds B');
}

// 10. Auto-pickup of orphaned foundations without a builder
{
  const sim = makeSim('ORPHAN');
  const city = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  const idleCit = Array.from(sim.units.values()).find((u) => u.ownerId === 'p1' && u.type === 'citizen' && u.state === 'idle')!;
  // Spawn an unfinished foundation with no builder assigned
  let fx = city.tx + 3;
  let fy = city.ty + 1;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const tx = city.tx + dx;
      const ty = city.ty + dy;
      if (tx >= 1 && ty >= 1 && tx < sim.mapData.width - 1 && ty < sim.mapData.height - 1 && sim.mapData.tiles[ty * sim.mapData.width + tx] === 'grass') {
        const occ = Array.from(sim.buildings.values()).some((b) => tx >= b.tx && tx < b.tx + b.size && ty >= b.ty && ty < b.ty + b.size);
        if (!occ) { fx = tx; fy = ty; break; }
      }
    }
  }
  const orphan = sim.spawnBuilding('p1', 'tower', fx, fy, false, false);
  for (let i = 0; i < 30; i++) sim.step(TICK_DT);
  assert.equal(idleCit.state, 'build', 'idle citizen auto-picked up orphaned foundation');
  assert.equal(idleCit.targetId, orphan.id, 'idle citizen targeted the orphaned foundation');
  console.log('  [PASS] Orphaned foundations without a builder are auto-picked up by an idle citizen');
}

// 11. Military auto-defense engages attackers threatening city/territory
{
  const sim = makeSim('AUTODEF');
  const city = Array.from(sim.buildings.values()).find((b) => b.ownerId === 'p1' && b.type === 'city')!;
  // Place idle defender 8 tiles away from the city (well beyond the old 3.8-tile short aggro scan)
  const findLand = (cx: number, cy: number, minD: number, maxD: number) => {
    for (let y = 1; y < sim.mapData.height - 1; y++) {
      for (let x = 1; x < sim.mapData.width - 1; x++) {
        const t = sim.mapData.tiles[y * sim.mapData.width + x];
        if (t !== 'grass' && t !== 'plateau') continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d >= minD && d <= maxD) return { x: x + 0.5, y: y + 0.5 };
      }
    }
    return { x: cx + 2, y: cy + 2 };
  };
  const defPos = findLand(city.tx + 1, city.ty + 1, 6.5, 9.5);
  const enemyPos = findLand(city.tx + 1, city.ty + 1, 2.2, 4.0);
  const defender = sim.spawnUnit('p1', 'heavy_infantry', defPos.x, defPos.y);
  defender.guardPos = { x: defPos.x, y: defPos.y };
  const raider = sim.spawnUnit('p2', 'light_infantry', enemyPos.x, enemyPos.y);
  assert.equal(defender.state, 'idle');
  for (let i = 0; i < 15; i++) sim.step(TICK_DT);
  assert.equal(defender.state, 'attack', 'idle military auto-defends against enemy threatening city');
  assert.equal(defender.targetId, raider.id, 'defender targets the raiding enemy');
  assert.equal(defender.defending, true, 'defender marked as defending');
  console.log('  [PASS] Military auto-defense engages attackers threatening city/territory');
}

console.log('\nAll AI difficulty & combat chemistry tests PASSED!');

