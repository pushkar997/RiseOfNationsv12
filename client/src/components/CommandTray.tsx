import { useState } from 'react';
import {
  AGES,
  BUILDINGS,
  CRUISE_MISSILE_COST,
  DEV_FREE_CREATION,
  DEV_FREE_FAST_UPGRADES,
  NATIONS,
  NUKE_MISSILE_COST,
  RARE_RESOURCE_INFO,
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
import { CARRIER_HANGAR_SLOTS, getPlayerAirCapacity, getUnitAgeName } from '../../../shared/entityTree';
import { audioEngine } from '../audio/AudioEngine';
import { BuildingIcon, ResourceIcon, UnitIcon } from './Icons';

export const BUILD_HOTKEYS: Record<'civic' | 'military', Partial<Record<BuildingType, string>>> = {
  civic: {
    city: 'C', farm: 'F', woodcutter: 'W', mine: 'M', oil_well: 'O',
    granary: 'G', lumber_mill: 'L', smelter: 'S', refinery: 'R',
    temple: 'E', market: 'K', library: 'I', university: 'U', wonder: 'N',
  },
  military: {
    barracks: 'B', stable: 'S', siege_factory: 'G', tower: 'T',
    fort: 'F', dock: 'D', airbase: 'A', missile_silo: 'M',
  },
};

export const TRAIN_HOTKEY_KEYS = ['Q', 'W', 'E', 'R', 'F', 'G', 'Z'] as const;

interface CommandTrayProps {
  me: PlayerState;
  snapshot: GameSnapshot;
  selectedUnitIds: string[];
  selectedBuildingId: string | null;
  activeBuildMode: BuildingType | null;
  buildTab: 'civic' | 'military';
  onChangeBuildTab: (tab: 'civic' | 'military') => void;
  targetActive?: string | null;
  onEnterBuildMode: (type: BuildingType | null) => void;
  onEnterTargetMode: (kind: 'missile_cruise' | 'missile_nuke' | 'air_strike' | 'patrol' | 'attack_move' | 'move' | null, siloId?: string) => void;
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
  buildTab,
  onChangeBuildTab,
  targetActive,
  onEnterBuildMode,
  onEnterTargetMode,
  onOpenTech,
  send,
}: CommandTrayProps) {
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
  const hasAircraft = selUnits.some((u) => u.type === 'fighter' || u.type === 'bomber' || u.type === 'helicopter' || u.type === 'recon_plane');
  const singleCaravan = selUnits.length === 1 && selUnits[0].type === 'caravan' ? selUnits[0] : undefined;
  const singleMerchant = selUnits.length === 1 && selUnits[0].type === 'merchant' ? selUnits[0] : undefined;
  const singleTransport = selUnits.length === 1 && selUnits[0].type === 'transport_ship' ? selUnits[0] : undefined;
  const singleCarrier = selUnits.length === 1 && selUnits[0].type === 'aircraft_carrier' ? selUnits[0] : undefined;
  const airCap = getPlayerAirCapacity(snapshot, me);
  const airHangarFull = airCap.cap > 0 && airCap.used >= airCap.cap;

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
        {/* Merchant Selected Info */}
        {singleMerchant && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
            <div className="flex items-center gap-2">
              <UnitIcon type="merchant" size={24} />
              <div>
                <div className="font-bold text-violet-200">Merchant (HP {Math.round(singleMerchant.hp)}/{singleMerchant.maxHp})</div>
                {singleMerchant.merchantSite ? (
                  <div className="text-[11px] text-stone-300">
                    {(() => {
                      const site = snapshot.rareResources?.find((s) => s.x === singleMerchant.merchantSite!.x && s.y === singleMerchant.merchantSite!.y);
                      const info = site ? RARE_RESOURCE_INFO[site.kind] : undefined;
                      return singleMerchant.state === 'trade'
                        ? <>Trading {info ? info.name : 'Rare Resource'} • <strong className="text-amber-300">{info ? info.passiveSummary : 'Wealth every 6s'}</strong></>
                        : <>Travelling to {info ? info.name : 'Rare Resource'}</>;
                    })()}
                  </div>
                ) : (
                  <div className="text-[11px] text-stone-400">Right-click a Rare Resource (gem marker) to start trading it.</div>
                )}
              </div>
            </div>
            <button
              onClick={() => send({ type: 'cmd_delete', entityIds: [singleMerchant.id] })}
              className="hud-btn px-2 py-1 rounded text-[10px] text-red-300"
            >
              Disband
            </button>
          </div>
        )}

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
                    onChangeBuildTab('civic');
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
                    onChangeBuildTab('military');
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
                const affordable = DEV_FREE_CREATION || DEV_FREE_FAST_UPGRADES || canAfford(me.resources, cost);
                const label = t === 'stable' && me.age >= 5 ? def.industrialName! : def.name;
                const hk = BUILD_HOTKEYS[buildTab][t];
                return (
                  <button
                    key={t}
                    disabled={locked || !affordable}
                    title={`${label}${hk ? ` [${hk}]` : ''}${locked ? ` (${AGES[def.minAge].name})` : ''}`}
                    onMouseEnter={() =>
                      setTooltip({
                        title: `${label}${hk ? ` [${hk}]` : ''}${locked ? ` (${AGES[def.minAge].name})` : ''}`,
                        desc: def.description,
                        cost,
                      })
                    }
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      onEnterBuildMode(activeBuildMode === t ? null : t);
                    }}
                    className={`relative hud-btn shrink-0 min-w-[58px] min-h-[54px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1.5 ${
                      activeBuildMode === t ? 'ring-2 ring-sky-400 border-sky-400 bg-sky-950/70' : ''
                    }`}
                  >
                    {hk && (
                      <kbd className="absolute top-0.5 right-1 px-1 rounded bg-stone-950/85 border border-stone-600/70 text-[8px] font-mono font-bold text-amber-300 leading-tight">
                        {hk}
                      </kbd>
                    )}
                    <BuildingIcon type={t} size={22} />
                    <span className="text-[9px] font-semibold text-stone-200 leading-none truncate max-w-[54px]">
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
              {selUnits.some((u) => u.type === 'scout') && (() => {
                const scoutIds = selUnits.filter((u) => u.type === 'scout').map((u) => u.id);
                const exploring = selUnits.filter((u) => u.type === 'scout').every((u) => Boolean(u.autoExplore));
                return (
                  <button
                    onClick={() => {
                      audioEngine.play('ui_click');
                      send({ type: 'cmd_auto_explore', unitIds: scoutIds, enabled: !exploring });
                    }}
                    className={'px-2.5 py-1.5 rounded-xl font-bold text-xs border transition-colors ' + (exploring ? 'bg-emerald-500/90 text-stone-950 border-emerald-300' : 'hud-btn text-emerald-300 border-emerald-700/60')}
                    title="Toggle autonomous Scout map exploration"
                  >
                    🧭 {exploring ? 'Exploring' : 'Auto-Explore'}
                  </button>
                );
              })()}
              {(() => {
                const gen = selUnits.find((u) => u.type === 'general');
                if (!gen) return null;
                const abils: Array<{ id: 'entrench' | 'forced_march' | 'ambush' | 'decoy_army'; label: string; tip: string }> = [
                  { id: 'entrench', label: '🛡 Entrench', tip: '+35% defense to nearby infantry/siege (15s)' },
                  { id: 'forced_march', label: '⚡ Forced March', tip: '+35% move speed to nearby land units (12s)' },
                  { id: 'ambush', label: '🌿 Ambush', tip: 'Stealth nearby infantry & cavalry (12s)' },
                  { id: 'decoy_army', label: '👥 Decoy Army', tip: 'Spawn 3 illusion units to draw enemy fire (18s)' },
                ];
                return abils.map((a) => {
                  const cd = Math.ceil(gen.abilityCooldowns?.[a.id] ?? 0);
                  return (
                    <button
                      key={a.id}
                      disabled={cd > 0}
                      title={a.tip}
                      onClick={() => {
                        audioEngine.play('ui_click');
                        send({ type: 'cmd_unit_ability', unitId: gen.id, ability: a.id });
                      }}
                      className={'px-2.5 py-1.5 rounded-xl font-bold text-[11px] ' + (cd > 0 ? 'hud-btn text-stone-500 opacity-50 cursor-not-allowed' : 'hud-btn text-amber-200 hover:text-amber-100')}
                    >
                      {a.label}{cd > 0 ? ' (' + cd + 's)' : ''}
                    </button>
                  );
                });
              })()}
              {(() => {
                const spy = selUnits.find((u) => u.type === 'spy');
                if (!spy) return null;
                const abils: Array<{ id: 'bribe' | 'informer' | 'counter_intel'; label: string; tip: string }> = [
                  { id: 'bribe', label: '💰 Bribe', tip: 'Convert nearest enemy land unit within 6.5 tiles (120 Wealth)' },
                  { id: 'informer', label: '👁 Informer', tip: 'Reveal enemy area for 20s' },
                  { id: 'counter_intel', label: '🔎 Counter-Intel', tip: 'Reveal & neutralize enemy Spies within 7 tiles' },
                ];
                return abils.map((a) => {
                  const cd = Math.ceil(spy.abilityCooldowns?.[a.id] ?? 0);
                  return (
                    <button
                      key={a.id}
                      disabled={cd > 0}
                      title={a.tip}
                      onClick={() => {
                        audioEngine.play('ui_click');
                        send({ type: 'cmd_unit_ability', unitId: spy.id, ability: a.id });
                      }}
                      className={'px-2.5 py-1.5 rounded-xl font-bold text-[11px] ' + (cd > 0 ? 'hud-btn text-stone-500 opacity-50 cursor-not-allowed' : 'hud-btn text-purple-200 hover:text-purple-100')}
                    >
                      {a.label}{cd > 0 ? ' (' + cd + 's)' : ''}
                    </button>
                  );
                });
              })()}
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
                  {selUnits[0].rearmTimer && selUnits[0].rearmTimer > 0
                    ? 'Rearming at Airbase (' + selUnits[0].rearmTimer.toFixed(1) + 's)...'
                    : selUnits[0].escortTargetId
                    ? 'Escorting friendly Bomber • Auto-intercepting enemy aircraft'
                    : selUnits[0].type === 'bomber'
                    ? 'Bomber: Carpet-bomb runs vs Buildings & Formations • RTBs to rearm'
                    : 'Fighter: Dogfights enemy aircraft, escorts Bombers & strafes ground'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {selUnits.some((u) => u.type === 'fighter') && (() => {
                const fighters = selUnits.filter((u) => u.type === 'fighter');
                const fighterIds = fighters.map((u) => u.id);
                const cx = fighters.reduce((s, u) => s + u.x, 0) / Math.max(1, fighters.length);
                const cy = fighters.reduce((s, u) => s + u.y, 0) / Math.max(1, fighters.length);
                const friendlyBombers = snapshot.units
                  .filter((u) => u.type === 'bomber' && (u.ownerId === me.id || me.allies.includes(u.ownerId)))
                  .sort((a, b) => {
                    const aStrike = a.state === 'strike' ? 0 : 1;
                    const bStrike = b.state === 'strike' ? 0 : 1;
                    if (aStrike !== bStrike) return aStrike - bStrike;
                    return Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy);
                  });
                const targetBomber = friendlyBombers[0];
                const isEscorting = selUnits.some((u) => u.type === 'fighter' && Boolean(u.escortTargetId));
                return (
                  <button
                    disabled={!targetBomber}
                    title={targetBomber ? 'Assign Fighters to escort friendly Bomber & intercept threats' : 'Train a Bomber to enable Fighter escort'}
                    onClick={() => {
                      if (!targetBomber) return;
                      audioEngine.play('ui_click');
                      send({ type: 'cmd_escort', unitIds: fighterIds, targetId: targetBomber.id });
                    }}
                    className={'px-3 py-2 rounded-xl font-bold text-xs transition-colors ' + (isEscorting ? 'bg-amber-400 text-stone-950' : targetBomber ? 'hud-btn text-sky-200' : 'hud-btn text-stone-500 opacity-50 cursor-not-allowed')}
                  >
                    🛡 {isEscorting ? 'Escorting' : 'Escort Bomber'}
                  </button>
                );
              })()}
              {selUnits.some((u) => u.type === 'fighter' || u.type === 'recon_plane') && (
                <button
                  onClick={() => {
                    audioEngine.play('ui_click');
                    onEnterTargetMode('patrol');
                  }}
                  className="hud-btn px-3 py-2 rounded-xl text-sky-200 font-bold text-xs"
                  title="Orbit target area and auto-intercept enemy aircraft"
                >
                  🌀 Patrol
                </button>
              )}
              {selUnits.some((u) => u.type === 'fighter' || u.type === 'bomber') && (
                <button
                  onClick={() => {
                    audioEngine.play('ui_click');
                    onEnterTargetMode('air_strike');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-stone-950 font-bold text-xs"
                >
                  ✈ Air Strike
                </button>
              )}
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

        {/* Aircraft Carrier Deck Panel */}
        {singleCarrier && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
            <div className="flex items-center gap-2">
              <UnitIcon type="aircraft_carrier" size={24} />
              <div>
                <div className="font-bold text-sky-200">
                  {getUnitAgeName('aircraft_carrier', me.age)} (HP {Math.round(singleCarrier.hp)}/{singleCarrier.maxHp})
                </div>
                <div className="text-[11px] text-stone-300">
                  Flight Deck: <strong className={(singleCarrier.storedAircraftIds?.length ?? 0) >= CARRIER_HANGAR_SLOTS ? 'text-amber-300' : 'text-sky-300'}>✈ {singleCarrier.storedAircraftIds?.length ?? 0}/{CARRIER_HANGAR_SLOTS}</strong>
                  {' · '}Empire Air: <strong className={airHangarFull ? 'text-amber-300' : 'text-sky-200'}>✈ {airCap.used}/{airCap.cap}</strong>
                  {' · '}Auto-scrambles fighters vs enemies; right-click target to strike
                </div>
                {(airHangarFull || (singleCarrier.storedAircraftIds?.length ?? 0) >= CARRIER_HANGAR_SLOTS) && (
                  <div className="text-[10px] text-amber-300 font-semibold">
                    Hangar full — build another Airbase or Carrier, or research Air Logistics
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                disabled={(singleCarrier.storedAircraftIds?.length ?? 0) >= CARRIER_HANGAR_SLOTS}
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_carrier_train', carrierId: singleCarrier.id, unitType: 'fighter' });
                }}
                className="hud-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-sky-200 disabled:opacity-40"
              >
                + Fighter
              </button>
              <button
                disabled={(singleCarrier.storedAircraftIds?.length ?? 0) >= CARRIER_HANGAR_SLOTS}
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_carrier_train', carrierId: singleCarrier.id, unitType: 'bomber' });
                }}
                className="hud-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-amber-200 disabled:opacity-40"
                title="Deploy Bomber aboard Aircraft Carrier"
              >
                + Bomber
              </button>
              <button
                disabled={(singleCarrier.storedAircraftIds?.length ?? 0) >= CARRIER_HANGAR_SLOTS}
                onClick={() => {
                  audioEngine.play('ui_click');
                  send({ type: 'cmd_carrier_train', carrierId: singleCarrier.id, unitType: 'recon_plane' });
                }}
                className="hud-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-cyan-200 disabled:opacity-40"
              >
                + Recon
              </button>
              <button
                disabled={!singleCarrier.storedAircraftIds || singleCarrier.storedAircraftIds.length === 0}
                onClick={() => {
                  audioEngine.play('carrier_launch');
                  send({ type: 'cmd_carrier_launch', carrierId: singleCarrier.id });
                }}
                className="hud-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-amber-300 disabled:opacity-40"
              >
                Launch All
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
        {!hasCitizen && !hasCombatUnit && !singleCaravan && !singleMerchant && !singleTransport && !hasAircraft && selUnits.length > 0 && (
          <div className="flex items-center justify-between gap-2 text-xs px-1">
            <div className="flex items-center gap-2">
              <UnitIcon type={selUnits[0].type} size={24} />
              <div>
                <div className="font-bold text-stone-100">
                  {selUnits.length}× {UNITS[selUnits[0].type].ageNames?.[me.age] ?? UNITS[selUnits[0].type].name}
                </div>
                <div className="text-[10px] text-stone-400">
                  {selUnits[0].type === 'general'
                    ? 'Command Aura: +15% Attack, Defense & Speed to nearby friendly military (radius 5)'
                    : 'Right-click or tap ground to move'}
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
                    {selBuilding.type === 'airbase' ? ` • Empire Air ✈ ${airCap.used}/${airCap.cap}` : ''}
                    {selBuilding.type === 'market' ? ` • Caravans ${me.caravanCount}/${me.caravanCap} • Merchants ${snapshot.units.filter((u) => u.ownerId === me.id && u.type === 'merchant').length}` : ''}
                    {selBuilding.garrisonIds.length > 0 ? ` • Garrison ${selBuilding.garrisonIds.length}` : ''}
                  </div>
                  {selBuilding.type === 'airbase' && airHangarFull && (
                    <div className="text-[10px] text-amber-300 font-semibold">
                      Hangar full — build another Airbase or Carrier, or research Air Logistics
                    </div>
                  )}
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
                    title="Open Research & Tech [T]"
                    className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 text-[11px] font-bold inline-flex items-center gap-1.5"
                  >
                    <span>Open Research</span>
                    <kbd className="px-1 rounded bg-sky-950/30 text-[9px] font-mono">T</kbd>
                  </button>
                )}
              </div>
            </div>

            {selBuilding.type === 'city' && selBuilding.assimilationTimer && selBuilding.assimilationTimer > 0 && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/80 border border-amber-500/60 text-amber-200 text-[11px] font-semibold">
                ⏳ Assimilating captured city ({Math.ceil(selBuilding.assimilationTimer)}s remaining) — training & border expansion paused.
              </div>
            )}

            {/* Active queue bar (click any queued item to cancel & refund) */}
            {selBuilding.queue.length > 0 && (
              <div className="flex items-center gap-2 bg-stone-900/80 rounded-lg px-2 py-1 text-[10px]">
                <span className="text-amber-300 font-bold truncate">
                  {selBuilding.queue[0].kind === 'unit'
                    ? `Training ${UNITS[selBuilding.queue[0].targetId as UnitType]?.name ?? selBuilding.queue[0].targetId}`
                    : `Researching…`}
                </span>
                <div className="flex-1 h-1.5 bg-stone-700 rounded-full overflow-hidden min-w-[40px]">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${Math.min(100, (selBuilding.queue[0].progress / selBuilding.queue[0].duration) * 100)}%` }}
                  />
                </div>
                <div className="flex items-center gap-1 overflow-x-auto">
                  {selBuilding.queue.map((qItem, qIdx) => {
                    const qName =
                      qItem.kind === 'unit'
                        ? UNITS[qItem.targetId as UnitType]?.ageNames?.[me.age] ?? UNITS[qItem.targetId as UnitType]?.name ?? qItem.targetId
                        : SPECIAL_TECHS[qItem.targetId]?.name ?? qItem.targetId;
                    return (
                      <button
                        key={qItem.id}
                        title={`Cancel ${qName} (refunds cost)`}
                        onClick={() => {
                          audioEngine.play('ui_click');
                          send({ type: 'cmd_cancel_queue', buildingId: selBuilding.id, index: qIdx });
                        }}
                        className="px-1.5 py-0.5 rounded bg-stone-800 hover:bg-red-900/80 border border-stone-600/70 hover:border-red-400/70 text-[9px] text-stone-200 flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <span className="max-w-[54px] truncate">{qName}</span>
                        <span className="text-red-300 font-bold">×</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Train / Research / Missile buttons */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {BUILDINGS[selBuilding.type].trains.map((ut, trainIdx) => {
                const uDef = UNITS[ut];
                const hk = TRAIN_HOTKEY_KEYS[trainIdx];
                const cost = ut === 'caravan' ? getCaravanCost(me.caravansBuilt) : uDef.cost;
                const locked = !DEV_FREE_FAST_UPGRADES && me.age < uDef.minAge;
                const capBlocked = ut === 'caravan' ? me.caravanCount >= me.caravanCap : me.pop + queuedPop + uDef.popCost > me.popCap;
                const canBuy = DEV_FREE_FAST_UPGRADES ? !capBlocked : !locked && !capBlocked && (DEV_FREE_CREATION || canAfford(me.resources, cost));
                const label = uDef.ageNames?.[me.age] ?? uDef.name;
                return (
                  <button
                    key={ut}
                    disabled={!selBuilding.built || !canBuy}
                    title={`Train ${label}${hk ? ` [${hk}]` : ''}`}
                    onMouseEnter={() => setTooltip({ title: `${label}${hk ? ` [${hk}]` : ''} (Pop ${uDef.popCost})`, desc: capBlocked ? `Population cap reached (${me.pop}/${me.popCap}${queuedPop > 0 ? `, +${queuedPop} queued` : ''})` : uDef.description, cost })}
                    onMouseLeave={() => setTooltip(null)}
                    onClick={() => {
                      audioEngine.play('ui_click');
                      send({ type: 'cmd_train', buildingId: selBuilding.id, unitType: ut });
                    }}
                    className="relative hud-btn shrink-0 min-w-[62px] min-h-[54px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-2"
                  >
                    {hk && (
                      <kbd className="absolute top-0.5 right-1 px-1 rounded bg-stone-950/85 border border-stone-600/70 text-[8px] font-mono font-bold text-amber-300 leading-tight">
                        {hk}
                      </kbd>
                    )}
                    <UnitIcon type={ut} size={22} />
                    {capBlocked ? (
                      <span className="text-[8px] font-bold text-red-300 leading-none whitespace-nowrap rounded bg-red-950/80 px-1 py-0.5">
                        {ut === 'caravan' ? 'Cap full' : 'Pop full'}
                      </span>
                    ) : (
                      <span className="text-[9px] font-semibold text-stone-200 leading-none truncate max-w-[58px]">{label}</span>
                    )}
                  </button>
                );
              })}

              {BUILDINGS[selBuilding.type].specialTechs.map((tid) => {
                const tech = SPECIAL_TECHS[tid];
                if (!tech) return null;
                const owned = Boolean(me.techs.special[tid]);
                const prereqMet = DEV_FREE_FAST_UPGRADES || !tech.requires || Boolean(me.techs.special[tech.requires]);
                const locked = !DEV_FREE_FAST_UPGRADES && (me.age < tech.minAge || !prereqMet);
                const canBuy = !owned && (DEV_FREE_FAST_UPGRADES || (!locked && (DEV_FREE_CREATION || canAfford(me.resources, tech.cost))));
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

              {selBuilding.type === 'missile_silo' && (() => {
                const cruiseActive = targetActive === 'missile_cruise';
                const nukeActive = targetActive === 'missile_nuke';
                const cruiseAffordable = DEV_FREE_CREATION || canAfford(me.resources, CRUISE_MISSILE_COST);
                const nukeAffordable = DEV_FREE_CREATION || canAfford(me.resources, NUKE_MISSILE_COST);
                const costText = (cost: PartialResourceBag) =>
                  (['wealth', 'oil', 'metal', 'food', 'timber', 'knowledge'] as const).filter((r) => (cost[r] ?? 0) > 0)
                    .map((r) => `${cost[r]}${r === 'wealth' ? 'W' : r === 'oil' ? 'O' : r === 'metal' ? 'M' : r[0].toUpperCase()}`)
                    .join(' ');
                return (
                  <>
                    <button
                      disabled={!cruiseActive && (!selBuilding.built || !cruiseAffordable)}
                      aria-pressed={cruiseActive}
                      title={cruiseActive ? 'Cruise Strike armed — click to cancel' : cruiseAffordable ? 'Cruise Missile: precision tactical strike' : 'Not enough resources for Cruise Missile'}
                      onMouseEnter={() => setTooltip({ title: 'Cruise Missile', desc: cruiseActive ? 'Armed — click again to cancel targeting.' : 'Precision tactical strike. Click a target on the map.', cost: CRUISE_MISSILE_COST })}
                      onMouseLeave={() => setTooltip(null)}
                      onClick={() => {
                        audioEngine.play('ui_click');
                        onEnterTargetMode('missile_cruise', selBuilding.id);
                      }}
                      className={`hud-btn shrink-0 px-3 h-[52px] rounded-xl text-xs font-bold flex flex-col items-center justify-center gap-0.5 ${
                        cruiseActive ? 'text-amber-100 ring-2 ring-amber-300 bg-amber-500/30 animate-pulse' : 'text-amber-300'
                      }`}
                    >
                      <span className="leading-none">{cruiseActive ? '🚀 Cancel Strike' : '🚀 Cruise Strike'}</span>
                      <span className="text-[8px] font-semibold text-stone-300 leading-none tabular-nums">
                        {cruiseActive ? '(Click to cancel)' : cruiseAffordable ? costText(CRUISE_MISSILE_COST) : `Need ${costText(CRUISE_MISSILE_COST)}`}
                      </span>
                    </button>
                    <button
                      disabled={!nukeActive && (!selBuilding.built || !nukeAffordable)}
                      aria-pressed={nukeActive}
                      title={nukeActive ? 'Nuclear Strike armed — click to cancel' : nukeAffordable ? 'Nuclear Strike: massive AoE devastation' : 'Not enough resources for Nuclear Strike'}
                      onMouseEnter={() => setTooltip({ title: 'Nuclear Strike', desc: nukeActive ? 'Armed — click again to cancel targeting.' : 'Massive AoE devastation + shockwave. Click a target on the map.', cost: NUKE_MISSILE_COST })}
                      onMouseLeave={() => setTooltip(null)}
                      onClick={() => {
                        audioEngine.play('ui_click');
                        onEnterTargetMode('missile_nuke', selBuilding.id);
                      }}
                      className={`hud-btn shrink-0 px-3 h-[52px] rounded-xl text-xs font-bold border-red-500/50 flex flex-col items-center justify-center gap-0.5 ${
                        nukeActive ? 'text-red-100 ring-2 ring-red-400 bg-red-500/30 animate-pulse' : 'text-red-400'
                      }`}
                    >
                      <span className="leading-none">{nukeActive ? '☢ Cancel Strike' : '☢ Nuclear Strike'}</span>
                      <span className="text-[8px] font-semibold text-stone-300 leading-none tabular-nums">
                        {nukeActive ? '(Click to cancel)' : nukeAffordable ? costText(NUKE_MISSILE_COST) : `Need ${costText(NUKE_MISSILE_COST)}`}
                      </span>
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
