import { AGES, NATIONS, WONDER_HOLD_SECONDS } from '../../../shared/gameData';
import type { ClientMessage, GameSnapshot, PlayerState } from '../../../shared/types';
import { audioEngine } from '../audio/AudioEngine';

interface DiplomacyDrawerProps {
  me: PlayerState;
  snapshot: GameSnapshot;
  send: (msg: ClientMessage) => void;
  onClose: () => void;
}

export function DiplomacyDrawer({ me, snapshot, send, onClose }: DiplomacyDrawerProps) {
  const wonders = snapshot.buildings.filter((b) => b.type === 'wonder' && b.built);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3" onClick={onClose}>
      <div className="hud-panel rounded-2xl w-full max-w-lg p-4 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-2.5">
          <h2 className="text-base font-bold text-amber-200">Diplomacy & Standings</h2>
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
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-2 bg-stone-900/80 border border-stone-700/70 rounded-xl px-3 py-2.5 ${p.eliminated ? 'opacity-45' : ''}`}
                style={{ borderLeft: `4px solid ${p.color}` }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-stone-100 truncate">{p.name}</span>
                    {isSelf && <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">YOU</span>}
                    {p.eliminated && <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-900/70 text-red-200">ELIMINATED</span>}
                  </div>
                  <div className="text-[11px] text-stone-400">
                    {nat.name} • {AGES[p.age].name} • {p.territoryPct}% land • Score {p.score}
                  </div>
                </div>

                {!isSelf && !p.eliminated && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        audioEngine.play('ui_click');
                        send({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'ally' });
                      }}
                      className={`hud-btn px-2 py-1 rounded text-[10px] font-bold ${isAlly ? 'border-emerald-400 text-emerald-300' : 'text-stone-300'}`}
                    >
                      Ally
                    </button>
                    <button
                      onClick={() => {
                        audioEngine.play('ui_click');
                        send({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'peace' });
                      }}
                      className={`hud-btn px-2 py-1 rounded text-[10px] font-bold ${!atWar && !isAlly ? 'border-sky-400 text-sky-300' : 'text-stone-300'}`}
                    >
                      Peace
                    </button>
                    <button
                      onClick={() => {
                        audioEngine.play('attack_order');
                        send({ type: 'cmd_diplomacy', targetPlayerId: p.id, action: 'war' });
                      }}
                      className={`hud-btn px-2 py-1 rounded text-[10px] font-bold ${atWar ? 'border-red-400 text-red-300' : 'text-stone-300'}`}
                    >
                      War
                    </button>
                  </div>
                )}
              </div>
            );
          })}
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
