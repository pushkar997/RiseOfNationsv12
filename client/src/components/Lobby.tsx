import { useState } from 'react';
import { BOT_DIFFICULTIES, BOT_DIFFICULTY_ORDER, DEFAULT_BOT_DIFFICULTY, MAP_LIST, NATIONS, NATION_LIST } from '../../../shared/gameData';
import type { ClientMessage, LobbyState, MapId, NationId, PacingMode } from '../../../shared/types';
import { audioEngine } from '../audio/AudioEngine';

interface LobbyProps {
  lobby: LobbyState | null;
  playerId: string | null;
  connected: boolean;
  error: string | null;
  send: (msg: ClientMessage) => void;
  onLeave: () => void;
}

export function Lobby({ lobby, playerId, connected, error, send, onLeave }: LobbyProps) {
  const [name, setName] = useState(() => localStorage.getItem('eod_name') || 'Commander');
  const [nation, setNation] = useState<NationId>(() => (localStorage.getItem('eod_nation') as NationId) || 'aurelia');
  const [joinCode, setJoinCode] = useState('');
  const [mapId, setMapId] = useState<MapId>('river_crossing');
  const [pacing, setPacing] = useState<PacingMode>('standard');
  const [wonderVictory, setWonderVictory] = useState(true);

  const savePrefs = (n: string, nat: NationId) => {
    try {
      localStorage.setItem('eod_name', n);
      localStorage.setItem('eod_nation', nat);
      sessionStorage.setItem('eod_playerName', n);
      sessionStorage.setItem('eod_nation', nat);
    } catch {
      // ignore
    }
  };

  const handleCreate = () => {
    audioEngine.unlock();
    audioEngine.play('ui_click');
    audioEngine.setNation(nation);
    savePrefs(name, nation);
    send({
      type: 'create_room',
      name: name.trim() || 'Commander',
      nation,
      settings: { mapId, pacing, wonderVictory, maxPlayers: 4 },
    });
  };

  const handleJoin = () => {
    if (joinCode.trim().length < 4) return;
    audioEngine.unlock();
    audioEngine.play('ui_click');
    audioEngine.setNation(nation);
    savePrefs(name, nation);
    send({
      type: 'join_room',
      roomCode: joinCode.trim().toUpperCase(),
      name: name.trim() || 'Player',
      nation,
    });
  };

  if (lobby) {
    const isHost = lobby.hostId === playerId;
    return (
      <div className="mobile-scroll fixed inset-0 h-[100dvh] w-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,#2a2117,#0d0b09)] px-3 sm:px-6 flex justify-center items-start sm:items-center">
        <div className="hud-panel rounded-2xl w-full max-w-3xl p-4 sm:p-7 space-y-4 sm:space-y-5 my-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/20 pb-3 sm:pb-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-wide text-amber-200">Epochs of Dominion</h1>
              <p className="text-xs text-stone-400">Room Lobby • Up to 4 Players (Humans or AI Bots)</p>
            </div>
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="bg-amber-500/15 border border-amber-400/50 rounded-xl px-3.5 py-1.5 text-center">
                <div className="text-[10px] uppercase tracking-widest text-amber-300/80">Join Code</div>
                <div className="text-xl sm:text-2xl font-black tracking-[0.22em] text-amber-300 tabular-nums">{lobby.roomCode}</div>
              </div>
              <button onClick={onLeave} className="hud-btn px-3 py-2.5 rounded-lg text-xs text-stone-300">Leave</button>
            </div>
          </div>

          {error && (
            <div className="bg-red-950/70 border border-red-500/50 rounded-lg px-3 py-2 text-xs text-red-200">{error}</div>
          )}

          {/* Settings */}
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="bg-stone-900/70 border border-stone-700/60 rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wider text-stone-400 mb-2">Map</div>
              <div className="space-y-1.5">
                {MAP_LIST.map((m) => (
                  <button
                    key={m.id}
                    disabled={!isHost}
                    onClick={() => send({ type: 'lobby_update_settings', settings: { mapId: m.id } })}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs border transition ${
                      lobby.settings.mapId === m.id
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-stone-800/60 border-stone-700 text-stone-300'
                    }`}
                  >
                    <div className="font-semibold">{m.name}</div>
                    <div className="text-[10px] text-stone-400 leading-tight">{m.description}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-stone-900/70 border border-stone-700/60 rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wider text-stone-400 mb-2">Match Pacing</div>
              <div className="space-y-1.5">
                {(['standard', 'blitz'] as PacingMode[]).map((p) => (
                  <button
                    key={p}
                    disabled={!isHost}
                    onClick={() => send({ type: 'lobby_update_settings', settings: { pacing: p } })}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs border transition ${
                      lobby.settings.pacing === p
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-stone-800/60 border-stone-700 text-stone-300'
                    }`}
                  >
                    <div className="font-semibold">{p === 'blitz' ? 'Blitz (1.5x Speed)' : 'Standard (Calm)'}</div>
                    <div className="text-[10px] text-stone-400">{p === 'blitz' ? 'Faster economy & action' : 'Classic strategic RTS pace'}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-stone-900/70 border border-stone-700/60 rounded-xl p-3 flex flex-col justify-between">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-stone-400 mb-2">Victory Rules</div>
                <label className="flex items-center gap-2 text-xs text-stone-200 cursor-pointer py-1">
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={lobby.settings.wonderVictory}
                    onChange={(e) => send({ type: 'lobby_update_settings', settings: { wonderVictory: e.target.checked } })}
                    className="accent-amber-500 w-4 h-4"
                  />
                  Wonder Victory (120s)
                </label>
                <div className="text-[10px] text-stone-400 mt-1">Plus Capital Elimination & 70% Territory Control.</div>
              </div>
              <div className="mt-3">
                <div className="text-[11px] uppercase tracking-wider text-stone-400 mb-1.5">AI Bot Difficulty</div>
                <div className="grid grid-cols-4 gap-1">
                  {BOT_DIFFICULTY_ORDER.map((d) => {
                    const prof = BOT_DIFFICULTIES[d];
                    const active = (lobby.settings.botDifficulty ?? DEFAULT_BOT_DIFFICULTY) === d;
                    return (
                      <button
                        key={d}
                        disabled={!isHost}
                        title={prof.description}
                        onClick={() => {
                          audioEngine.play('ui_click');
                          send({ type: 'lobby_update_settings', settings: { botDifficulty: d } });
                        }}
                        className={"px-1.5 py-1.5 rounded-lg text-[11px] font-semibold border transition " + (
                          active
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-stone-800/60 border-stone-700 text-stone-300'
                        ) + (!isHost ? ' cursor-default' : '')}
                      >
                        {prof.label}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-stone-400 mt-1">
                  {BOT_DIFFICULTIES[lobby.settings.botDifficulty ?? DEFAULT_BOT_DIFFICULTY].description}
                </div>
              </div>
              {isHost && lobby.players.length < lobby.settings.maxPlayers && (
                <button
                  onClick={() => {
                    audioEngine.play('ui_click');
                    send({ type: 'lobby_add_bot' });
                  }}
                  className="hud-btn w-full py-2.5 rounded-lg text-xs font-semibold text-amber-200 mt-3"
                >
                  + Add AI Bot Seat
                </button>
              )}
            </div>
          </div>

          {/* Players */}
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-stone-400">
              Players ({lobby.players.length}/{lobby.settings.maxPlayers})
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {lobby.players.map((p) => {
                const nat = NATIONS[p.nation];
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 bg-stone-900/80 border border-stone-700/70 rounded-xl px-3 py-2.5"
                    style={{ borderLeft: `4px solid ${nat.color}` }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm truncate text-stone-100">{p.name}</span>
                        {p.isHost && <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 uppercase">Host</span>}
                        {p.isBot && (
                          <span
                            className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 uppercase"
                            title={BOT_DIFFICULTIES[lobby.settings.botDifficulty ?? DEFAULT_BOT_DIFFICULTY].description}
                          >
                            Bot · {BOT_DIFFICULTIES[lobby.settings.botDifficulty ?? DEFAULT_BOT_DIFFICULTY].label}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-400">{nat.name} — {nat.epithet}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.id === playerId && (
                        <select
                          value={p.nation}
                          onChange={(e) => {
                            const nextN = e.target.value as NationId;
                            audioEngine.setNation(nextN);
                            send({ type: 'lobby_update_player', nation: nextN });
                          }}
                          className="bg-stone-800 border border-stone-600 rounded px-2 py-1.5 text-sm sm:text-xs text-stone-100"
                        >
                          {NATION_LIST.map((nid) => {
                            const takenByOther = lobby.players.some((other) => other.id !== p.id && other.nation === nid);
                            return (
                              <option key={nid} value={nid} disabled={takenByOther}>
                                {NATIONS[nid].name}{takenByOther ? ' (Taken)' : ''}
                              </option>
                            );
                          })}
                        </select>
                      )}
                      {isHost && p.isBot && (
                        <button
                          onClick={() => send({ type: 'lobby_remove_bot', botId: p.id })}
                          className="text-xs text-red-400 hover:text-red-300 px-2 py-1"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="text-xs text-stone-400">
              {lobby.players.length < 2 ? 'Solo launch automatically adds 1 AI opponent.' : 'Ready to launch match!'}
            </span>
            {isHost ? (
              <button
                onClick={() => {
                  audioEngine.unlock();
                  audioEngine.play('age_up');
                  send({ type: 'start_game' });
                }}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-sm shadow-lg transition active:scale-95"
              >
                Start Match
              </button>
            ) : (
              <span className="text-xs text-amber-300">Waiting for host to start…</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mobile-scroll fixed inset-0 h-[100dvh] w-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,#2a2117,#0d0b09)] px-3 sm:px-6 flex justify-center items-start sm:items-center">
      <div className="hud-panel rounded-2xl w-full max-w-3xl p-4 sm:p-7 space-y-4 sm:space-y-5 my-auto">
        <div className="text-center space-y-1">
          <div className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] uppercase tracking-[0.22em] text-amber-400/90">
            <span>8 Ages</span> • <span>4 Nations</span> • <span>Multiplayer RTS</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-amber-100">Epochs of Dominion</h1>
          <p className="text-xs text-stone-400 max-w-lg mx-auto">
            Play over local Wi-Fi or online on desktop, tablet, or phone.
          </p>
          <div className="text-[11px] text-stone-400">
            Server:{' '}
            <span className={connected ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
              {connected ? 'Connected' : 'Connecting…'}
            </span>
          </div>
        </div>

        {error && (
          <div className="bg-red-950/70 border border-red-500/50 rounded-lg px-3 py-2 text-xs text-red-200 text-center">{error}</div>
        )}

        {/* Quick Join & Host placed high so phones can join immediately without scrolling far */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="bg-stone-900/80 border border-sky-500/35 rounded-xl p-3.5 sm:p-4 flex flex-col justify-between space-y-2.5">
            <div>
              <div className="font-bold text-sm text-sky-200">Join with 4-Char Code</div>
              <p className="text-[11px] text-stone-400 mt-0.5 mb-2">
                Enter the host's room code to jump straight in.
              </p>
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 4))}
                placeholder="ABCD"
                autoCapitalize="characters"
                autoCorrect="off"
                enterKeyHint="go"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && joinCode.length >= 4 && connected) handleJoin();
                }}
                className="w-full bg-stone-800 border border-stone-600 rounded-xl px-4 py-2 text-center text-xl font-black tracking-[0.28em] text-amber-200 focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              disabled={!connected || joinCode.length < 4}
              onClick={handleJoin}
              className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-stone-950 font-bold text-sm transition active:scale-95"
            >
              Join Match
            </button>
          </div>

          <div className="bg-stone-900/80 border border-amber-500/30 rounded-xl p-3.5 sm:p-4 space-y-2.5">
            <div className="font-bold text-sm text-amber-200">Create New Match</div>
            <div className="flex gap-2">
              <select
                value={mapId}
                onChange={(e) => setMapId(e.target.value as MapId)}
                className="flex-1 bg-stone-800 border border-stone-700 rounded-lg px-2 py-2 text-sm sm:text-xs text-stone-100"
              >
                {MAP_LIST.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
              <select
                value={pacing}
                onChange={(e) => setPacing(e.target.value as PacingMode)}
                className="bg-stone-800 border border-stone-700 rounded-lg px-2 py-2 text-sm sm:text-xs text-stone-100"
              >
                <option value="standard">Standard</option>
                <option value="blitz">Blitz (1.5x)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer py-0.5">
              <input
                type="checkbox"
                checked={wonderVictory}
                onChange={(e) => setWonderVictory(e.target.checked)}
                className="accent-amber-500 w-4 h-4"
              />
              Enable Wonder Victory (120s)
            </label>
            <button
              disabled={!connected}
              onClick={handleCreate}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-stone-950 font-bold text-sm transition active:scale-95"
            >
              Host Game
            </button>
          </div>
        </div>

        {/* Name & Nation */}
        <div className="space-y-3">
          <div>
            <label className="text-[11px] uppercase tracking-wider text-stone-400 block mb-1">Commander Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={18}
              className="w-full bg-stone-900/90 border border-stone-700 rounded-xl px-3.5 py-2 text-base sm:text-sm text-stone-100 focus:outline-none focus:border-amber-400"
              placeholder="Your name"
            />
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-wider text-stone-400 mb-1.5">Choose Nation</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {NATION_LIST.map((nid) => {
                const n = NATIONS[nid];
                const active = nation === nid;
                return (
                  <button
                    key={nid}
                    onClick={() => {
                      audioEngine.unlock();
                      audioEngine.play('ui_click');
                      setNation(nid);
                    }}
                    className={`text-left rounded-xl p-2.5 border transition ${
                      active ? 'bg-stone-800/95 ring-2 ring-amber-400/80 border-amber-400' : 'bg-stone-900/70 border-stone-700/70 hover:border-stone-500'
                    }`}
                    style={{ borderTop: `3px solid ${n.color}` }}
                  >
                    <div className="font-bold text-sm text-stone-100">{n.name}</div>
                    <div className="text-[10px] text-amber-300/90 mb-1">{n.epithet}</div>
                    <ul className="text-[10px] text-stone-400 space-y-0.5 leading-tight">
                      {n.bonuses.map((b) => (
                        <li key={b}>• {b}</li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
