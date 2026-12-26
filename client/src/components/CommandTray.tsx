import { useState } from 'react';
import {
  AGES,
  BUILDINGS,
  CRUISE_MISSILE_COST,
  DEV_FREE_FAST_UPGRADES,
  NATIONS,
  NUKE_MISSILE_COST,
  RESOURCE_IDS,
  SPECIAL_TECHS,
  UNITS,
  canAfford,
  getCaravanCost,
} from '../../../shared/gameData';
import type {
  BuildingState,
  BuildingType,
  ClientMessage,
  GameSnapshot,
  PartialResourceBag,
  PlayerState,
  UnitState,
  UnitType,
} from '../../../shared/types';
import { audioEngine } from '../audio/AudioEngine';
import { BuildingIcon, ResourceIcon, UnitIcon } from './Icons';

interface CommandTrayProps {
  me: PlayerState;
  snapshot: GameSnapshot;
  selectedUnitIds: string[];
  selectedBuildingId: string | null;
  activeBuildMode: BuildingType | null;
  onEnterBuildMode: (type: BuildingType | null) => void;
  onEnterTargetMode: (kind: 'missile_cruise' | 'missile_nuke' | 'air_strike' | 'attack_move' | 'move' | null, siloId?: string) => void;
  onOpenTech: () => void;
  send: (msg: ClientMessage) => void;
}

function CostChips({ cost }: { cost: PartialResourceBag }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
      {RESOURCE_IDS.filter((r) => (cost[r] ?? 0) > 0).map((r) => (
        <span key={r} className="inline-flex items-center gap-0.5 text-stone-200 tabular-nums">
          <ResourceIcon id={r} size={12} /> {cost[r]}
        </span>
      ))}
    </div>
  );
}

const ALL_BUILD_TYPES: BuildingType[] = [
  'city', 'farm', 'woodcutter', 'mine', 'oil_well', 'granary', 'lumber_mill', 'smelter', 'refinery',
  'temple', 'market', 'library', 'university', 'wonder',
  'barracks', 'stable', 'siege_factory', 'tower', 'fort', 'dock', 'airbase', 'missile_silo',
];

export function CommandTray({
  me,
  snapshot,
  selectedUnitIds,
  selectedBuildingId,
  activeBuildMode,
  onEnterBuildMode,
  onEnterTargetMode,
  onOpenTech,
  send,
}: CommandTrayProps) {
  const [buildTab, setBuildTab] = useState<'civic' | 'military'>('civic');
  const [tooltip, setTooltip] = useState<{ title: string; desc: string; cost?: PartialResourceBag } | null>(null);

  const selUnits: UnitState[] = snapshot.units.filter((u) => selectedUnitIds.includes(u.id));
  const selBuilding: BuildingState | undefined = selectedBuildingId
    ? snapshot.buildings.find((b) => b.id === selectedBuildingId)
    : undefined;
  const selectedBuildingBuilderCount = selBuilding
    ? snapshot.units.filter((unit) => unit.type === 'citizen' && unit.state === 'build' && unit.targetId === selBuilding.id).length
    : 0;

  const hasCitizen = selUnits.some((u) => u.type === 'citizen');
  const hasCombatUnit = selUnits.some((u) => UNITS[u.type].isCombat);
  const hasAircraft = selUnits.some((u) => u.type === 'fighter' || u.type === 'bomber');
  const singleCaravan = selUnits.length === 1 && selUnits[0].type === 'caravan' ? selUnits[0] : undefined;
  const singleTransport = selUnits.length === 1 && selUnits[0].type === 'transport_ship' ? selUnits[0] : undefined;

  const queuedPop = snapshot.buildings
    .filter((b) => b.ownerId === me.id)
    .reduce((sum, b) => sum + b.queue.reduce((qs, q) => qs + (q.kind === 'unit' ? (UNITS[q.targetId as UnitType]?.popCost ?? 0) : 0), 0), 0);

  const sendQuickGather = (resource: 'food' | 'timber') => {
    const citizens = selUnits.filter((u) => u.type === 'citizen');
    if (citizens.length === 0) return;
    const cx = citizens[0].x;
    const cy = citizens[0].y;
    const targetBldg = snapshot.buildings
      .filter((b) => b.ownerId === me.id && b.built && (resource === 'food' ? b.type === 'farm' : b.type === 'woodcutter'))
      .sort((a, b) => Math.hypot(a.tx + 0.5 - cx, a.ty + 0.5 - cy) - Math.hypot(b.tx + 0.5 - cx, b.ty + 0.5 - cy))[0];
    if (targetBldg) {
      audioEngine.play('ui_click');
      send({ type: 'cmd_gather', unitIds: citizens.map((c) => c.id), resource, tx: targetBldg.tx, ty: targetBldg.ty });
    } else if (resource === 'food') {
      const cap = snapshot.buildings.find((b) => b.ownerId === me.id && b.type === 'city' && b.built);
      if (cap) {
        audioEngine.play('ui_click');
        send({ type: 'cmd_gather', unitIds: citizens.map((c) => c.id), resource: 'food', tx: cap.tx, ty: cap.ty });
      }
    }
  };

  if (selUnits.length === 0 && !selBuilding) {
    return null;
  }

  const getBuildCost = (t: BuildingType): PartialResourceBag => {
    const base = { ...BUILDINGS[t].cost };
    const n = NATIONS[me.nation];
    if ((t === 'library' || t === 'university') && base.timber) base.timber = Math.round(base.timber * n.libUniTimberMult);
    if (t === 'farm' && base.timber) base.timber = Math.round(base.timber * n.farmTimberMult);
    return base;
  };

  return (
    <div className="pointer-events-auto fixed bottom-2.5 right-2.5 left-[176px] sm:left-[184px] z-20 flex flex-col items-end gap-1.5 max-w-[680px] ml-auto">
      {/* Hover/tap tooltip */}
      {tooltip && (
        <div className="hud-panel rounded-lg px-2.5 py-1.5 text-[11px] max-w-xs space-y-0.5">
          <div className="font-bold text-amber-200">{tooltip.title}</div>
          <div className="text-stone-300 leading-tight">{tooltip.desc}</div>
          {tooltip.cost && <CostChips cost={tooltip.cost} />}
        </div>
      )}

      <div className="hud-panel rounded-2xl p-2 sm:p-2.5 w-full space-y-2">
        {/* Caravan Selected Info */}
        {singleCaravan && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
            <div className="flex items-center gap-2">
              <UnitIcon type="caravan" size={24} />
              <div>
                <div className="font-bold text-amber-200">Trade Caravan (HP {Math.round(singleCaravan.hp)}/{singleCaravan.maxHp})</div>
                {singleCaravan.caravan ? (
                  <div className="text-[11px] text-stone-300">
                    Route active • <strong className="text-amber-300">+{singleCaravan.caravan.wealthPerTick} Wealth/trip</strong> • Dist ×{singleCaravan.caravan.distanceMult.toFixed(1)} • Painting road tiles
                  </div>
                ) : (
                  <div className="text-[11px] text-stone-400">Build a second City to begin Caravan trade routes.</div>
                )}
              </div>
            </div>
            <button
              onClick={() => send({ type: 'cmd_delete', entityIds: [singleCaravan.id] })}
              className="hud-btn px-2 py-1 rounded text-[10px] text-red-300"
            >
              Disband
            </button>
          </div>
        )}

        {/* Citizen Selected -> Build Civic | Military tabs + quick Gather / Stop */}
        {hasCitizen && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    audioEngine.play('ui_click');
                    setBuildTab('civic');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    buildTab === 'civic' ? 'bg-amber-500 text-stone-950' : 'bg-stone-800/80 text-stone-300'
                  }`}
                >
                  Civic
                </button>
                <button
                  onClick={() => {
                    audioEngine.play('ui_click');
                    setBuildTab('military');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                    buildTab === 'military' ? 'bg-red-500 text-white' : 'bg-stone-800/80 text-stone-300'
                  }`}
                >
                  Military
                </button>
                <button
                  onClick={() => sendQuickGather('timber')}
                  className="hud-btn px-2 py-1 rounded-lg text-[10px] font-bold text-emerald-300"
                  title="Send selected citizens to nearest Woodcutter's Camp"
                >
                  🌲 Wood
                </button>
                <button
                  onClick={() => sendQuickGather('food')}
                  className="hud-btn px-2 py-1 rounded-lg text-[10px] font-bold text-amber-300"
                  title="Send selected citizens to nearest Farm"
                >
                  🌾 Farm
                </button>
                <button
                  onClick={() => {
                    audioEngine.play('ui_click');
                    send({ type: 'cmd_stop', unitIds: selUnits.map((u) => u.id) });
                  }}
                  className="hud-btn px-2 py-1 rounded-lg text-[10px] font-bold text-stone-200"
                  title="Stop current task"
                >
                  ⏹ Stop
                </button>
              </div>
              <span className="text-[10px] text-stone-400 flex items-center gap-1.5">
                {DEV_FREE_FAST_UPGRADES && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold text-[9px]">DEV: FREE & FAST</span>
                )}
                {activeBuildMode ? `Click map to place ${BUILDINGS[activeBuildMode].name}` : `${selUnits.length} unit(s) selected`}
              </span>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {ALL_BUILD_TYPES.filter((t) => BUILDINGS[t].category === buildTab && (t !== 'wonder' || snapshot.wonderVictory)).map((t) => {
                const def = BUILDINGS[t];
                const cost = getBuildCost(t);
                const locked = !DEV_FREE_FAST_UPGRADES && me.age < def.minAge;
                const affordable = DEV_FREE_FAST_UPGRADES || canAfford(me.resources, cost);
                const label = t === 'stable' && me.age >= 5 ? def.industrialName! : def.name;
                return (
                  <button
                    key={t}
                    disabled={locked || !affordable}
                    onMouseEnter={() =>
                      setTooltip({
                        title: `${label}${locked ? ` (${AGES[def.minAge].name})` : ''}`,
                        desc: def.description,
                        cost,
                      })
                    }
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      onEnterBuildMode(activeBuildMode === t ? null : t);
                    }}
                    className={`hud-btn shrink-0 min-w-[54px] h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1.5 ${
                      activeBuildMode === t ? 'ring-2 ring-sky-400 border-sky-400 bg-sky-950/70' : ''
                    }`}
                  >
                    <BuildingIcon type={t} size={22} />
                    <span className="text-[9px] font-semibold text-stone-200 leading-none truncate max-w-[52px]">
                      {label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasCombatUnit && !hasAircraft && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <UnitIcon type={selUnits[0].type} size={24} />
              <div className="min-w-0">
                <div className="text-xs font-bold text-amber-200 truncate">
                  {selUnits.length}× {UNITS[selUnits[0].type].ageNames?.[me.age] ?? UNITS[selUnits[0].type].name}
                </div>
                <div className="text-[10px] text-stone-300 tabular-nums">
                  HP {Math.round(selUnits[0].hp)}/{selUnits[0].maxHp} • ATK {UNITS[selUnits[0].type].attack} • RNG {UNITS[selUnits[0].type].range} • POP {UNITS[selUnits[0].type].popCost}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  audioEngine.play('ui_click');
                  onEnterTargetMode('attack_move');
                }}
                className="hud-btn px-3 py-1.5 rounded-xl text-amber-200 font-bold text-xs"
              >
                ⚔ Attack Move
              </button>
              <button
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_stop', unitIds: selUnits.map((u) => u.id) });
                }}
                className="hud-btn px-2.5 py-1.5 rounded-xl text-stone-200 font-bold text-xs"
              >
                ⏹ Stop
              </button>
              <button
                onClick={() => send({ type: 'cmd_delete', entityIds: selUnits.map((u) => u.id) })}
                className="hud-btn px-2 py-1.5 rounded-xl text-[10px] text-red-300"
              >
                Disband
              </button>
            </div>
          </div>
        )}

        {/* Aircraft Strike Button */}
        {hasAircraft && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UnitIcon type={selUnits[0].type} size={24} />
              <div>
                <div className="text-xs font-bold text-sky-200">
                  {selUnits.length}× {UNITS[selUnits[0].type].ageNames?.[me.age] ?? UNITS[selUnits[0].type].name} Ready
                </div>
                <div className="text-[10px] text-stone-300">
                  {selUnits[0].type === 'bomber'
                    ? 'Bomber: Heavy AoE vs Ships & Buildings • Returns to base'
                    : 'Fighter: Intercepts enemy aircraft & strafes ground/ships'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  audioEngine.play('ui_click');
                  onEnterTargetMode('air_strike');
                }}
                className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-stone-950 font-bold text-xs"
              >
                ✈ Air Strike
              </button>
              <button
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_stop', unitIds: selUnits.map((u) => u.id) });
                }}
                className="hud-btn px-2.5 py-2 rounded-xl text-stone-200 font-bold text-xs"
              >
                ⏹ Stop
              </button>
            </div>
          </div>
        )}

        {/* Transport Ship Embark / Disembark Panel */}
        {singleTransport && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
            <div className="flex items-center gap-2">
              <UnitIcon type="transport_ship" size={24} />
              <div>
                <div className="font-bold text-sky-200">
                  Transport Ship (HP {Math.round(singleTransport.hp)}/{singleTransport.maxHp})
                </div>
                <div className="text-[11px] text-stone-300">
                  Passengers: <strong className="text-amber-300">{singleTransport.passengerIds?.length ?? 0}/6</strong> • Right-click/tap ship with land units to embark
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  audioEngine.play('ui_click');
                  onEnterTargetMode('move');
                }}
                className="hud-btn px-3 py-1.5 rounded-lg text-[11px] font-bold text-sky-200"
              >
                Move
              </button>
              <button
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_stop', unitIds: [singleTransport.id] });
                }}
                className="hud-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-stone-200"
              >
                Stop
              </button>
              <button
                disabled={!singleTransport.passengerIds || singleTransport.passengerIds.length === 0}
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_disembark', shipId: singleTransport.id });
                }}
                className="hud-btn px-3 py-1.5 rounded-lg text-[11px] font-bold text-emerald-300 disabled:opacity-40"
              >
                Unload
              </button>
              <button
                onClick={() => send({ type: 'cmd_delete', entityIds: [singleTransport.id] })}
                className="hud-btn px-2 py-1.5 rounded-lg text-[10px] text-red-300"
              >
                Scuttle
              </button>
            </div>
          </div>
        )}

        {/* Other Non-Combat Units Quick Info */}
        {!hasCitizen && !hasCombatUnit && !singleCaravan && !singleTransport && !hasAircraft && selUnits.length > 0 && (
          <div className="flex items-center justify-between gap-2 text-xs px-1">
            <div className="flex items-center gap-2">
              <UnitIcon type={selUnits[0].type} size={24} />
              <div>
                <div className="font-bold text-stone-100">
                  {selUnits.length}× {UNITS[selUnits[0].type].ageNames?.[me.age] ?? UNITS[selUnits[0].type].name}
                </div>
                <div className="text-[10px] text-stone-400">
                  Right-click or tap ground to move
                </div>
              </div>
            </div>
            <button
              onClick={() => send({ type: 'cmd_delete', entityIds: selUnits.map((u) => u.id) })}
              className="hud-btn px-2.5 py-1.5 rounded-lg text-[10px] text-red-300"
            >
              Disband
            </button>
          </div>
        )}

        {/* Building Selected */}
        {selBuilding && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 border-b border-stone-700/60 pb-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <BuildingIcon type={selBuilding.type} size={22} />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-amber-200 truncate">
                    {selBuilding.type === 'city'
                      ? `${selBuilding.isCapital ? '★ ' : ''}${selBuilding.cityName ?? 'City'} (${selBuilding.citySize})`
                      : selBuilding.type === 'stable' && me.age >= 5
                      ? 'Auto Plant'
                      : BUILDINGS[selBuilding.type].name}
                  </div>
                  <div className="text-[10px] text-stone-400 tabular-nums">
                    HP {Math.round(selBuilding.hp)}/{selBuilding.maxHp}
                    {BUILDINGS[selBuilding.type].trains.length > 0 ? ` • Pop ${me.pop}/${me.popCap}${queuedPop > 0 ? ` (+${queuedPop}q)` : ''}` : ''}
                    {selBuilding.type === 'university' ? ` • Scholars ${selBuilding.scholarsAssigned}/7` : ''}
                    {selBuilding.type === 'market' ? ` • Caravans ${me.caravanCount}/${me.caravanCap}` : ''}
                    {selBuilding.garrisonIds.length > 0 ? ` • Garrison ${selBuilding.garrisonIds.length}` : ''}
                  </div>
                  <div className="text-[9px] text-stone-500 truncate" title={`Building ID ${selBuilding.id}`}>
                    ID {selBuilding.id}
                    {!selBuilding.built ? ` · Project ${Math.round(selBuilding.buildProgress * 100)}% · ${selectedBuildingBuilderCount} builder(s)` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {(!selBuilding.built || selBuilding.hp < selBuilding.maxHp) && selBuilding.ownerId === me.id && (
                  <button
                    onClick={() => {
                      const citizens = snapshot.units.filter((u) => u.ownerId === me.id && u.type === 'citizen');
                      if (citizens.length === 0) return;
                      const cx = selBuilding.tx + selBuilding.size * 0.5;
                      const cy = selBuilding.ty + selBuilding.size * 0.5;
                      const idle = citizens.filter((u) => u.state === 'idle');
                      const pool = idle.length > 0 ? idle : citizens;
                      pool.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
                      audioEngine.play('build_start');
                      send({ type: 'cmd_repair', unitIds: [pool[0].id], buildingId: selBuilding.id });
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-[10px] font-bold"
                    title="Send idle or nearest citizen to finish building or repair"
                  >
                    {!selBuilding.built ? '⚒ Resume Build' : '⚒ Repair'}
                  </button>
                )}
                {!selBuilding.built && selBuilding.ownerId === me.id && !selBuilding.isCapital && (
                  <button
                    onClick={() => send({ type: 'cmd_delete', entityIds: [selBuilding.id] })}
                    className="hud-btn px-2 py-1 rounded-lg text-[10px] text-red-300"
                    title="Cancel unfinished construction"
                  >
                    Cancel
                  </button>
                )}
                {selBuilding.garrisonIds.length > 0 && (
                  <button
                    onClick={() => send({ type: 'cmd_ungarrison', buildingId: selBuilding.id })}
                    className="hud-btn px-2.5 py-1 rounded-lg text-[10px] font-bold text-emerald-300"
                  >
                    Ungarrison
                  </button>
                )}
                {selBuilding.type === 'library' && (
                  <button
                    onClick={onOpenTech}
                    className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 text-[11px] font-bold"
                  >
                    Open Research
                  </button>
                )}
              </div>
            </div>

            {/* Active queue bar */}
            {selBuilding.queue.length > 0 && (
              <div className="flex items-center gap-2 bg-stone-900/80 rounded-lg px-2 py-1 text-[10px]">
                <span className="text-amber-300 font-bold truncate">
                  {selBuilding.queue[0].kind === 'unit'
                    ? `Training ${UNITS[selBuilding.queue[0].targetId as UnitType]?.name ?? selBuilding.queue[0].targetId}`
                    : `Researching…`}
                </span>
                <div className="flex-1 h-1.5 bg-stone-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${Math.min(100, (selBuilding.queue[0].progress / selBuilding.queue[0].duration) * 100)}%` }}
                  />
                </div>
                <span className="text-stone-400 tabular-nums">({selBuilding.queue.length})</span>
              </div>
            )}

            {/* Train / Research / Missile buttons */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {BUILDINGS[selBuilding.type].trains.map((ut) => {
                const uDef = UNITS[ut];
                const cost = ut === 'caravan' ? getCaravanCost(me.caravansBuilt) : uDef.cost;
                const locked = !DEV_FREE_FAST_UPGRADES && me.age < uDef.minAge;
                const capBlocked = ut === 'caravan' ? me.caravanCount >= me.caravanCap : me.pop + queuedPop + uDef.popCost > me.popCap;
                const canBuy = DEV_FREE_FAST_UPGRADES ? !capBlocked : !locked && !capBlocked && canAfford(me.resources, cost);
                const label = uDef.ageNames?.[me.age] ?? uDef.name;
                return (
                  <button
                    key={ut}
                    disabled={!selBuilding.built || !canBuy}
                    onMouseEnter={() => setTooltip({ title: `${label} (Pop ${uDef.popCost})`, desc: capBlocked ? `Population cap reached (${me.pop}/${me.popCap}${queuedPop > 0 ? `, +${queuedPop} queued` : ''})` : uDef.description, cost })}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      send({ type: 'cmd_train', buildingId: selBuilding.id, unitType: ut });
                    }}
                    className="hud-btn shrink-0 min-w-[60px] h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-2"
                  >
                    <UnitIcon type={ut} size={22} />
                    <span className="text-[9px] font-semibold text-stone-200 leading-none truncate max-w-[58px]">{label}</span>
                  </button>
                );
              })}

              {BUILDINGS[selBuilding.type].specialTechs.map((tid) => {
                const tech = SPECIAL_TECHS[tid];
                if (!tech) return null;
                const owned = Boolean(me.techs.special[tid]);
                const prereqMet = DEV_FREE_FAST_UPGRADES || !tech.requires || Boolean(me.techs.special[tech.requires]);
                const locked = !DEV_FREE_FAST_UPGRADES && (me.age < tech.minAge || !prereqMet);
                const canBuy = !owned && (DEV_FREE_FAST_UPGRADES || (!locked && canAfford(me.resources, tech.cost)));
                if (owned) return null;
                return (
                  <button
                    key={tid}
                    disabled={!selBuilding.built || !canBuy}
                    onMouseEnter={() => setTooltip({ title: tech.name, desc: tech.summary, cost: tech.cost })}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      send({ type: 'cmd_research_special', buildingId: selBuilding.id, techId: tid });
                    }}
                    className="hud-btn shrink-0 min-w-[68px] h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-2"
                  >
                    <span className="text-sky-300 text-xs font-bold">★</span>
                    <span className="text-[9px] font-semibold text-stone-200 leading-tight text-center max-w-[68px] truncate">{tech.name}</span>
                  </button>
                );
              })}

              {selBuilding.type === 'missile_silo' && (
                <>
                  <button
                    disabled={!selBuilding.built || (!DEV_FREE_FAST_UPGRADES && !canAfford(me.resources, CRUISE_MISSILE_COST))}
                    onMouseEnter={() => setTooltip({ title: 'Cruise Missile', desc: 'Precision tactical strike.', cost: CRUISE_MISSILE_COST })}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      onEnterTargetMode('missile_cruise', selBuilding.id);
                    }}
                    className="hud-btn shrink-0 px-3 h-[52px] rounded-xl text-xs font-bold text-amber-300"
                  >
                    🚀 Cruise Strike
                  </button>
                  <button
                    disabled={!selBuilding.built || (!DEV_FREE_FAST_UPGRADES && !canAfford(me.resources, NUKE_MISSILE_COST))}
                    onMouseEnter={() => setTooltip({ title: 'Nuclear Strike', desc: 'Massive AoE devastation + shockwave.', cost: NUKE_MISSILE_COST })}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      onEnterTargetMode('missile_nuke', selBuilding.id);
                    }}
                    className="hud-btn shrink-0 px-3 h-[52px] rounded-xl text-xs font-bold text-red-400 border-red-500/50"
                  >
                    ☢ Nuclear Strike
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
