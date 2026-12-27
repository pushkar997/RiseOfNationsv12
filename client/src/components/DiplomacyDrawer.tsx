import { useState } from 'react';
import { AGES, NATIONS, RESOURCE_META, WONDER_HOLD_SECONDS } from '../../../shared/gameData';
import type { ClientMessage, DiplomacyRelation, GameSnapshot, PlayerState, TributeResourceId } from '../../../shared/types';
import { audioEngine } from '../audio/AudioEngine';

interface DiplomacyDrawerProps {
  me: PlayerState;
  snapshot: GameSnapshot;
  send: (msg: ClientMessage) => void;
  onClose: () => void;
}

const TRIBUTE_RESOURCES: TributeResourceId[] = ['food', 'timber', 'wealth', 'metal', 'oil'];
const TRIBUTE_AMOUNTS = [100, 250, 500];

export function relationBetween(relations: DiplomacyRelation[] | undefined, a: string, b: string): number {
  const [x, y] = a < b ? [a, b] : [b, a];
  return relations?.find((r) => r.playerA === x && r.playerB === y)?.score ?? 0;
}

function relationLabel(score: number): { label: string; color: string } {
  if (score <= -50) return { label: 'Hostile', color: 'text-red-300' };
  if (score <= -15) return { label: 'Wary', color: 'text-orange-300' };
  if (score < 15) return { label: 'Neutral', color: 'text-stone-300' };
  if (score < 50) return { label: 'Friendly', color: 'text-sky-300' };
  return { label: 'Trusted', color: 'text-emerald-300' };
}

export function DiplomacyDrawer({ me, snapshot, send, onClose }: DiplomacyDrawerProps) {
  const wonders = snapshot.buildings.filter((b) => b.type === 'wonder' && b.built);
  const proposals = snapshot.diplomacyProposals ?? [];
  const [tributeRes, setTributeRes] = useState<Record<string, TributeResourceId>>({});
  const [tributeAmt, setTributeAmt] = useState<Record<string, number>>({});
  const incomingCount = proposals.filter((p) => p.toPlayerId === me.id).length;

  const click = (msg: ClientMessage, sound = 'ui_click') => {
    audioEngine.play(sound as Parameters<typeof audioEngine.play>[0]);
    send(msg);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3" onClick={onClose}>
      <div className="hud-panel rounded-2xl w-full max-w-2xl p-4 space-y-4 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-2.5">
          <h2 className="text-base font-bold text-amber-200">
            Diplomacy & Standings
            {incomingCount > 0 && (
              <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400 text-stone-950 align-middle">
                {incomingCount} offer{incomingCount > 1 ? 's' : ''}
              </span>
            )}
          </h2>
          <button onClick={onClose} className="hud-btn px-2 py-1 rounded-lg text-xs">✕</button>
        </div>

        {wonders.length > 0 && (
          <div className="bg-amber-950/60 border border-amber-400/50 rounded-xl px-3 py-2 text-xs text-amber-200">
            {wonders.map((w) => {
              const owner = snapshot.players.find((p) => p.id === w.ownerId);
              const left = Math.max(0, Math.round(WONDER_HOLD_SECONDS - (w.wonderTimer ?? 0)));
              return (
                <div key={w.id} className="flex items-center justify-between">
                  <span>Wonder held by <strong>{owner?.name}</strong></span>
                  <span className="font-bold tabular-nums">{left}s left</span>
                </div>
              );
            })}
          </div>
        )}

        <div className="space-y-2">
          {snapshot.players.map((p) => {
            const nat = NATIONS[p.nation];
            const isSelf = p.id === me.id;
            const isAlly = me.allies.includes(p.id);
            const atWar = me.atWarWith.includes(p.id);
            const stance = atWar ? 'War' : isAlly ? 'Allied' : 'Peace';
            const stanceClass = atWar
              ? 'bg-red-900/70 text-red-200 border-red-500/50'
              : isAlly
                ? 'bg-emerald-900/70 text-emerald-200 border-emerald-500/50'
                : 'bg-sky-900/70 text-sky-200 border-sky-500/50';
            const incoming = proposals.filter((pr) => pr.toPlayerId === me.id && pr.fromPlayerId === p.id);
            const outgoing = proposals.filter((pr) => pr.fromPlayerId === me.id && pr.toPlayerId === p.id);
            const rel = relationBetween(snapshot.diplomacyRelations, me.id, p.id);
            const relInfo = relationLabel(rel);
            const res = tributeRes[p.id] ?? 'wealth';
            const amt = tributeAmt[p.id] ?? 100;
            const canTribute = Math.floor(me.resources[res]) > 0;
            const alliesOfP = snapshot.players.filter((o) => o.id !== p.id && p.allies.includes(o.id) && !o.eliminated);

            return (
              <div
                key={p.id}
                className={'bg-stone-900/80 border border-stone-700/70 rounded-xl px-3 py-2.5 space-y-2 ' + (p.eliminated ? 'opacity-45' : '')}
                style={{ borderLeft: '4px solid ' + p.color }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-stone-100 truncate">{p.name}</span>
                      {p.isBot && <span className="text-[9px] px-1.5 py-0.5 rounded bg-stone-700 text-stone-300">AI</span>}
                      {isSelf && <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">YOU</span>}
                      {p.eliminated && <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-900/70 text-red-200">ELIMINATED</span>}
                      {!isSelf && !p.eliminated && (
                        <span className={'text-[9px] px-1.5 py-0.5 rounded border font-bold uppercase ' + stanceClass}>{stance}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-stone-400">
                      {nat.name} • {AGES[p.age].name} • {p.territoryPct}% land • Score {p.score}
                    </div>
                    {!p.eliminated && alliesOfP.length > 0 && (
                      <div className="text-[10px] text-emerald-300/90">Allied with: {alliesOfP.map((o) => o.name).join(', ')}</div>
                    )}
                    {!isSelf && !p.eliminated && (
                      <div className="text-[10px] text-stone-400">
                        Relations: <span className={'font-bold ' + relInfo.color}>{relInfo.label} ({rel > 0 ? '+' : ''}{rel})</span>
                      </div>
                    )}
                  </div>
                </div>

                {!isSelf && !p.eliminated && (
                  <>
                    {incoming.map((pr) => (
                      <div key={pr.id} className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/60 bg-amber-950/50 px-2 py-1.5 text-[11px] text-amber-100">
                        <span>
                          <strong>{p.name}</strong> offers <strong>{pr.kind === 'peace' ? 'Peace' : 'an Alliance'}</strong>
                          <span className="text-amber-300/70"> • expires in {Math.max(0, Math.ceil(pr.expiresAt - snapshot.elapsedSec))}s</span>
                        </span>
                        <div className="flex gap-1">
                          <button onClick={() => click({ type: 'cmd_diplomacy_respond', proposalId: pr.id, accept: true })} className="hud-btn px-2 py-0.5 rounded text-[10px] font-bold border-emerald-400 text-emerald-300">Accept</button>
                          <button onClick={() => click({ type: 'cmd_diplomacy_respond', proposalId: pr.id, accept: false })} className="hud-btn px-2 py-0.5 rounded text-[10px] font-bold border-red-400 text-red-300">Decline</button>
                        </div>
                      </div>
                    ))}
                    {outgoing.map((pr) => (
                      <div key={pr.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-600 bg-stone-800/60 px-2 py-1.5 text-[11px] text-stone-300">
                        <span>Offer Sent: {pr.kind === 'peace' ? 'Peace' : 'Alliance'} — awaiting {p.name}{p.isBot ? ' (AI)' : ''}</span>
                        <button onClick={() => click({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'withdraw' })} className="hud-btn px-2 py-0.5 rounded text-[10px] font-bold text-stone-300">Withdraw</button>
                      </div>
                    ))}

                    <div className="flex flex-wrap items-center gap-1">
                      {atWar && (
                        <button
                          onClick={() => click({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'peace' })}
                          disabled={outgoing.some((pr) => pr.kind === 'peace')}
                          className="hud-btn px-2 py-1 rounded text-[10px] font-bold text-sky-300 disabled:opacity-40"
                        >
                          {incoming.some((pr) => pr.kind === 'peace') ? 'Accept Peace' : 'Offer Peace'}
                        </button>
                      )}
                      {!atWar && !isAlly && (
                        <button
                          onClick={() => click({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'ally' })}
                          disabled={outgoing.some((pr) => pr.kind === 'ally')}
                          className="hud-btn px-2 py-1 rounded text-[10px] font-bold text-emerald-300 disabled:opacity-40"
                        >
                          {incoming.some((pr) => pr.kind === 'ally') ? 'Accept Alliance' : 'Offer Alliance'}
                        </button>
                      )}
                      {isAlly && (
                        <button onClick={() => click({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'cancel_alliance' })} className="hud-btn px-2 py-1 rounded text-[10px] font-bold text-amber-300">
                          Cancel Alliance
                        </button>
                      )}
                      {!atWar && (
                        <button onClick={() => click({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'war' }, 'attack_order')} className="hud-btn px-2 py-1 rounded text-[10px] font-bold text-red-300">
                          Declare War
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-stone-400">
                      <span className="font-bold text-stone-300">Send Tribute:</span>
                      <select
                        value={res}
                        onChange={(e) => setTributeRes((m) => ({ ...m, [p.id]: e.target.value as TributeResourceId }))}
                        className="bg-stone-950 border border-stone-700 rounded px-1 py-0.5 text-[10px] text-stone-200"
                      >
                        {TRIBUTE_RESOURCES.map((r) => (
                          <option key={r} value={r}>{RESOURCE_META[r].name} ({Math.floor(me.resources[r])})</option>
                        ))}
                      </select>
                      {TRIBUTE_AMOUNTS.map((a) => (
                        <button
                          key={a}
                          onClick={() => setTributeAmt((m) => ({ ...m, [p.id]: a }))}
                          className={'hud-btn px-1.5 py-0.5 rounded text-[10px] font-bold ' + (amt === a ? 'border-amber-400 text-amber-200' : 'text-stone-400')}
                        >
                          {a}
                        </button>
                      ))}
                      <button
                        onClick={() => click({ type: 'cmd_send_tribute', targetPlayerId: p.id, resource: res, amount: amt })}
                        disabled={!canTribute}
                        className="hud-btn px-2 py-0.5 rounded text-[10px] font-bold text-amber-200 disabled:opacity-40"
                        title="Tribute is deducted from your stockpile and improves relations"
                      >
                        Send
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="text-[10px] text-stone-500">
          Peace and Alliances are treaties: the other nation must accept. War can be declared at any time. Allied territory is safe from attrition; other nations' territory is not.
        </div>

        <div className="flex justify-between items-center pt-2 border-t border-stone-800">
          <span className="text-[11px] text-stone-400">Room Code: <strong className="text-amber-300">{snapshot.roomCode}</strong></span>
          <button
            onClick={() => {
              if (window.confirm('Surrender this match?')) {
                send({ type: 'cmd_surrender' });
                onClose();
              }
            }}
            className="hud-btn px-3 py-1.5 rounded-lg text-xs text-red-300 border-red-500/40"
          >
            Surrender
          </button>
        </div>
      </div>
    </div>
  );
}
