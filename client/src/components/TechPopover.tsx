import {
  AGES,
  DEV_FREE_CREATION,
  DEV_FREE_FAST_UPGRADES,
  FUTURE_TECH_COMBAT_BONUS_PER_LEVEL,
  FUTURE_TECH_GATHER_BONUS_PER_LEVEL,
  FUTURE_TECH_MAX_LEVEL,
  LIBRARY_TRACKS,
  RESOURCE_IDS,
  canAfford,
  getFutureTechCost,
  getScaledAgeCost,
} from '../../../shared/gameData';
import type { AgeIndex, ClientMessage, GameSnapshot, LibraryTrack, PlayerState } from '../../../shared/types';
import { audioEngine } from '../audio/AudioEngine';
import { ResourceIcon } from './Icons';

interface TechPopoverProps {
  me: PlayerState;
  snapshot: GameSnapshot;
  send: (msg: ClientMessage) => void;
  onClose: () => void;
}

const TRACK_STYLE: Record<
  Exclude<LibraryTrack, 'age'>,
  {
    badge: string;
    border: string;
    bar: string;
    headerBg: string;
    titleColor: string;
    chronicle: string;
    emblem: string;
  }
> = {
  military: {
    badge: 'bg-red-500/20 text-red-200 border-red-400/40',
    border: 'border-red-500/35',
    bar: 'bg-red-400',
    headerBg: 'from-red-950/70 via-stone-900/60 to-stone-900/40',
    titleColor: 'text-red-200',
    chronicle: 'Chronicles of Arms — from bronze phalanxes to combined-arms doctrine',
    emblem: '⚔',
  },
  civic: {
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    border: 'border-emerald-500/35',
    bar: 'bg-emerald-400',
    headerBg: 'from-emerald-950/70 via-stone-900/60 to-stone-900/40',
    titleColor: 'text-emerald-200',
    chronicle: 'Annals of Statecraft — borders, charters, great cities & public order',
    emblem: '🏛',
  },
  commerce: {
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    border: 'border-amber-500/35',
    bar: 'bg-amber-400',
    headerBg: 'from-amber-950/70 via-stone-900/60 to-stone-900/40',
    titleColor: 'text-amber-200',
    chronicle: 'Ledgers of Empire — caravans, merchant guilds & global trade lanes',
    emblem: '⚖',
  },
  science: {
    badge: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
    border: 'border-sky-500/35',
    bar: 'bg-sky-400',
    headerBg: 'from-sky-950/70 via-stone-900/60 to-stone-900/40',
    titleColor: 'text-sky-200',
    chronicle: 'Codex of Inquiry — libraries, empirical science & orbital computing',
    emblem: '🔭',
  },
};

const ERA_CHRONICLES: string[] = [
  'Dawn of settlements, stone tools, and the first riverine cities.',
  'Marble forums, disciplined legions, and the birth of philosophy.',
  'Fortified keeps, heavy knights, and guild-chartered trade routes.',
  'Blackpowder cannons, caravels, and ocean-spanning discovery.',
  'Enlightened academies, line infantry, and continental commerce.',
  'Steam, rail, oil fields, dreadnoughts, and mechanized warfare.',
  'Jet aviation, aircraft carriers, radar nets, and atomic deterrence.',
  'Information supremacy, precision stealth, and frontier Future Tech.',
];

export function TechPopover({ me, snapshot, send, onClose }: TechPopoverProps) {
  const hasLib = snapshot.buildings.some((b) => b.ownerId === me.id && b.type === 'library' && b.built);
  const lib = snapshot.buildings.find((b) => b.ownerId === me.id && b.type === 'library' && b.built);
  const maxRivalAge = snapshot.players
    .filter((p) => p.id !== me.id && !p.eliminated)
    .reduce<AgeIndex>((m, p) => (p.age > m ? p.age : m), 0);

  const nextAgeIdx = Math.min(7, me.age + 1) as AgeIndex;
  const nextAge = AGES[nextAgeIdx];
  const ageCost = me.age < 7 ? getScaledAgeCost(nextAgeIdx, maxRivalAge) : {};
  const isCatchUp = me.age < 7 && maxRivalAge - me.age >= 2;
  const canAdvance =
    hasLib && !me.advancingAge && me.age < 7 && (DEV_FREE_FAST_UPGRADES || (me.totalTechsCount >= nextAge.techReq && (DEV_FREE_CREATION || canAfford(me.resources, ageCost))));

  const futureLvl = me.techs.futureTech;
  const futureMaxed = futureLvl >= FUTURE_TECH_MAX_LEVEL;
  const futureCost = getFutureTechCost(futureLvl);
  const futureQueued = Boolean(lib?.queue.some((q) => q.targetId === 'future_tech'));
  const futureGatherPct = Math.round(futureLvl * FUTURE_TECH_GATHER_BONUS_PER_LEVEL * 100);
  const futureCombatPct = Math.round(futureLvl * FUTURE_TECH_COMBAT_BONUS_PER_LEVEL * 100);
  const canResearchFuture =
    Boolean(lib) &&
    !futureMaxed &&
    !futureQueued &&
    (DEV_FREE_FAST_UPGRADES || DEV_FREE_CREATION || canAfford(me.resources, futureCost));

  const tracks: Exclude<LibraryTrack, 'age'>[] = ['military', 'civic', 'commerce', 'science'];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-3" onClick={onClose}>
      <div className="hud-panel rounded-2xl w-full max-w-3xl p-4 sm:p-5 space-y-4 max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {/* Chronicle Header */}
        <div className="flex items-start justify-between gap-3 border-b border-amber-500/25 pb-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg" aria-hidden="true">📜</span>
              <h2 className="text-lg font-bold text-amber-200 tracking-tight">Imperial Library &amp; Chronicles</h2>
              {DEV_FREE_FAST_UPGRADES && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold">
                  DEV: FREE &amp; FAST
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-300">
              Era {me.age + 1}/8 · <span className="text-amber-200 font-semibold">{AGES[me.age].name} Age</span> · Library Techs:{' '}
              <span className="text-sky-300 font-bold tabular-nums">{me.totalTechsCount}/28</span>
            </p>
            <p className="text-[11px] italic text-stone-400">{ERA_CHRONICLES[me.age]}</p>
          </div>
          <button onClick={onClose} className="hud-btn px-2.5 py-1 rounded-lg text-xs shrink-0">✕</button>
        </div>

        {/* Era Timeline Strip */}
        <div className="grid grid-cols-8 gap-1">
          {AGES.map((a, idx) => (
            <div
              key={a.name}
              className={`rounded-md px-1 py-1 text-center text-[9px] font-semibold border transition ${
                idx < me.age
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                  : idx === me.age
                  ? 'bg-amber-400/30 border-amber-300 text-amber-100 shadow-sm'
                  : 'bg-stone-900/60 border-stone-800 text-stone-500'
              }`}
              title={a.name + ' Age'}
            >
              <div className="truncate">{a.name}</div>
            </div>
          ))}
        </div>

        {!hasLib && (
          <div className="bg-amber-950/60 border border-amber-500/40 rounded-lg px-3 py-2 text-xs text-amber-200">
            Build a <strong>Library</strong> with a Citizen to research technologies and advance Ages.
          </div>
        )}

        {/* Age-Up or Exponential Future Tech Card */}
        <div className="bg-gradient-to-r from-stone-900/90 via-amber-950/25 to-stone-900/90 border border-amber-500/35 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-sm text-amber-300">
                {me.age >= 7
                  ? futureMaxed
                    ? `Future Tech Mastered (Lv. ${futureLvl}/${FUTURE_TECH_MAX_LEVEL})`
                    : `Future Tech — Lv. ${futureLvl}/${FUTURE_TECH_MAX_LEVEL}`
                  : `Advance to ${nextAge.name} Age`}
              </span>
              {isCatchUp && !DEV_FREE_FAST_UPGRADES && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                  Catch-Up Discount (-40% K, -20% other)
                </span>
              )}
              {me.age >= 7 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200 font-semibold">
                  Exponential Endgame Tier
                </span>
              )}
            </div>

            {me.age < 7 ? (
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-300">
                <span className={DEV_FREE_FAST_UPGRADES || me.totalTechsCount >= nextAge.techReq ? 'text-emerald-400 font-semibold' : 'text-amber-400'}>
                  Tech Gate: {me.totalTechsCount}/{nextAge.techReq}{DEV_FREE_FAST_UPGRADES ? ' (bypassed)' : ''}
                </span>
                {DEV_FREE_FAST_UPGRADES ? (
                  <span className="text-emerald-300 font-semibold">FREE (develop)</span>
                ) : (
                  <div className="flex items-center gap-2">
                    {RESOURCE_IDS.filter((r) => (ageCost[r] ?? 0) > 0).map((r) => (
                      <span key={r} className="inline-flex items-center gap-0.5">
                        <ResourceIcon id={r} size={14} /> {ageCost[r]}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1 text-[11px]">
                <div className="text-sky-200">
                  Active Bonus:{' '}
                  <strong className="text-emerald-300">+{futureGatherPct}% Gather &amp; Knowledge</strong> ·{' '}
                  <strong className="text-amber-300">+{futureCombatPct}% Military HP &amp; Attack</strong>
                </div>
                {!futureMaxed ? (
                  <div className="flex flex-wrap items-center gap-2 text-stone-300">
                    <span className="text-[10px] text-stone-400">
                      Next (Lv. {futureLvl + 1}, +5% econ / +3% combat · 1.6× cost):
                    </span>
                    {RESOURCE_IDS.filter((r) => (futureCost[r] ?? 0) > 0).map((r) => (
                      <span key={r} className="inline-flex items-center gap-0.5 font-semibold tabular-nums">
                        <ResourceIcon id={r} size={13} /> {futureCost[r]}
                      </span>
                    ))}
                    {DEV_FREE_FAST_UPGRADES && (
                      <span className="text-[10px] text-emerald-300 font-semibold">(FREE in dev)</span>
                    )}
                  </div>
                ) : (
                  <div className="text-[10px] text-emerald-300 font-semibold">
                    Maximum technological mastery achieved — no further Future Tech tiers remain.
                  </div>
                )}
              </div>
            )}

            {me.age < 7 && (
              <div className="text-[10px] text-stone-400">Unlocks: {nextAge.unlocks.join(', ')}</div>
            )}
          </div>

          {me.advancingAge ? (
            <div className="w-36">
              <div className="text-[10px] text-amber-300 font-bold mb-1">Advancing… {Math.round(me.ageProgress * 100)}%</div>
              <div className="h-2 bg-stone-800 rounded-full overflow-hidden">
                <div className="h-full bg-amber-400 transition-all" style={{ width: `${me.ageProgress * 100}%` }} />
              </div>
            </div>
          ) : me.age < 7 ? (
            <button
              disabled={!canAdvance}
              onClick={() => {
                audioEngine.play('ui_click');
                send({ type: 'cmd_advance_age' });
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 font-bold text-xs transition shrink-0"
            >
              Advance Age
            </button>
          ) : futureMaxed ? (
            <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold text-xs shrink-0">
              ★ MAXED
            </span>
          ) : (
            <button
              disabled={!canResearchFuture}
              onClick={() => {
                audioEngine.play('ui_click');
                if (lib) send({ type: 'cmd_research_special', buildingId: lib.id, techId: 'future_tech' });
              }}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-stone-950 font-bold text-xs transition shrink-0"
            >
              {futureQueued ? 'Researching…' : `Research Lv. ${futureLvl + 1}`}
            </button>
          )}
        </div>

        {/* 4 Thematic Research Tracks */}
        <div className="grid sm:grid-cols-2 gap-3">
          {tracks.map((tr) => {
            const def = LIBRARY_TRACKS[tr];
            const style = TRACK_STYLE[tr];
            const lvl = me.techs[tr];
            const maxed = lvl >= def.levels.length;
            const next = maxed ? null : def.levels[lvl];
            const queued = lib?.queue.find((q) => q.kind === 'tech' && q.targetId.startsWith(tr + ':'));
            const affordable = next ? (DEV_FREE_FAST_UPGRADES || DEV_FREE_CREATION || canAfford(me.resources, next.cost)) : false;

            return (
              <div
                key={tr}
                className={`bg-gradient-to-br ${style.headerBg} border ${style.border} rounded-xl p-3 flex flex-col justify-between gap-2.5`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-base leading-none" aria-hidden="true">{style.emblem}</span>
                      <span className={`font-bold text-sm ${style.titleColor}`}>{def.name}</span>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border tabular-nums ${style.badge}`}>
                      Tier {lvl}/{def.levels.length}
                    </span>
                  </div>
                  <div className="text-[10px] italic text-stone-400 mb-2 leading-snug">{style.chronicle}</div>
                  <div className="flex gap-1 mb-2">
                    {def.levels.map((l) => (
                      <div
                        key={l.level}
                        title={`Lv ${l.level}: ${l.name}`}
                        className={`h-1.5 flex-1 rounded-full ${l.level <= lvl ? style.bar : 'bg-stone-800'}`}
                      />
                    ))}
                  </div>
                  {next ? (
                    <div className="bg-stone-950/55 border border-stone-800/80 rounded-lg px-2.5 py-1.5">
                      <div className="text-xs font-semibold text-amber-200">{next.name}</div>
                      <div className="text-[10px] text-stone-300 leading-snug">{next.summary}</div>
                    </div>
                  ) : (
                    <div className="text-xs text-emerald-400 font-semibold">★ Track Mastered</div>
                  )}
                </div>

                {next && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-stone-800/80">
                    {DEV_FREE_FAST_UPGRADES ? (
                      <span className="text-[10px] font-bold text-emerald-300">FREE (dev)</span>
                    ) : (
                      <div className="flex items-center gap-2 text-[10px] text-stone-300">
                        {RESOURCE_IDS.filter((r) => (next.cost[r] ?? 0) > 0).map((r) => (
                          <span key={r} className="inline-flex items-center gap-0.5">
                            <ResourceIcon id={r} size={13} /> {next.cost[r]}
                          </span>
                        ))}
                      </div>
                    )}
                    {queued ? (
                      <span className="text-[10px] font-bold text-amber-300 tabular-nums">
                        {Math.round((queued.progress / queued.duration) * 100)}%
                      </span>
                    ) : (
                      <button
                        disabled={!hasLib || !affordable}
                        onClick={() => {
                          audioEngine.play('ui_click');
                          send({ type: 'cmd_research_library', track: tr });
                        }}
                        className="hud-btn px-3 py-1.5 rounded-lg text-[11px] font-bold text-sky-200"
                      >
                        Research
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
