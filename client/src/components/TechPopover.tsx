import {
  AGES,
  DEV_FREE_CREATION,
  DEV_FREE_FAST_UPGRADES,
  FUTURE_TECH_COST,
  LIBRARY_TRACKS,
  RESOURCE_IDS,
  canAfford,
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

  const tracks: Exclude<LibraryTrack, 'age'>[] = ['military', 'civic', 'commerce', 'science'];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3" onClick={onClose}>
      <div className="hud-panel rounded-2xl w-full max-w-2xl p-4 sm:p-5 space-y-4 max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-amber-200">Library — Ages & Research Tracks</h2>
              {DEV_FREE_FAST_UPGRADES && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold">
                  DEV: FREE & FAST
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-400">
              Current: <span className="text-stone-100 font-semibold">{AGES[me.age].name} Age</span> • Library Techs: <span className="text-sky-300 font-bold">{me.totalTechsCount}/28</span>
            </p>
          </div>
          <button onClick={onClose} className="hud-btn px-2.5 py-1 rounded-lg text-xs">✕</button>
        </div>

        {!hasLib && (
          <div className="bg-amber-950/60 border border-amber-500/40 rounded-lg px-3 py-2 text-xs text-amber-200">
            Build a <strong>Library</strong> with a Citizen to research technologies and advance Ages.
          </div>
        )}

        {/* Age-Up Card */}
        <div className="bg-stone-900/80 border border-amber-500/35 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-amber-300">
                {me.age >= 7 ? 'Information Age Reached!' : `Advance to ${nextAge.name} Age`}
              </span>
              {isCatchUp && !DEV_FREE_FAST_UPGRADES && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold">
                  Catch-Up Discount (-40% K, -20% other)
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
              <div className="text-[11px] text-sky-300">Future Tech Level: {me.techs.futureTech} (repeatable +8% combat & +10% economy)</div>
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
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 font-bold text-xs transition"
            >
              Advance Age
            </button>
          ) : (
            <button
              disabled={!lib || (!DEV_FREE_FAST_UPGRADES && !DEV_FREE_CREATION && !canAfford(me.resources, FUTURE_TECH_COST))}
              onClick={() => {
                if (lib) send({ type: 'cmd_research_special', buildingId: lib.id, techId: 'future_tech' });
              }}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-stone-950 font-bold text-xs transition"
            >
              Research Future Tech
            </button>
          )}
        </div>

        {/* 4 Library Tracks */}
        <div className="grid sm:grid-cols-2 gap-3">
          {tracks.map((tr) => {
            const def = LIBRARY_TRACKS[tr];
            const lvl = me.techs[tr];
            const maxed = lvl >= def.levels.length;
            const next = maxed ? null : def.levels[lvl];
            const queued = lib?.queue.find((q) => q.kind === 'tech' && q.targetId.startsWith(tr + ':'));
            const affordable = next ? (DEV_FREE_FAST_UPGRADES || DEV_FREE_CREATION || canAfford(me.resources, next.cost)) : false;

            return (
              <div key={tr} className="bg-stone-900/75 border border-stone-700/70 rounded-xl p-3 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-sm text-stone-100">{def.name}</span>
                    <span className="text-[11px] font-bold text-sky-300 tabular-nums">Lv {lvl}/{def.levels.length}</span>
                  </div>
                  <div className="flex gap-1 mb-2">
                    {def.levels.map((l) => (
                      <div key={l.level} className={`h-1.5 flex-1 rounded-full ${l.level <= lvl ? 'bg-sky-400' : 'bg-stone-700'}`} />
                    ))}
                  </div>
                  {next ? (
                    <>
                      <div className="text-xs font-semibold text-amber-200">{next.name}</div>
                      <div className="text-[10px] text-stone-400">{next.summary}</div>
                    </>
                  ) : (
                    <div className="text-xs text-emerald-400 font-semibold">Track Completed</div>
                  )}
                </div>

                {next && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-stone-800">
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
                      <span className="text-[10px] font-bold text-amber-300">{Math.round((queued.progress / queued.duration) * 100)}%</span>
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
