import { useState } from 'react';
import { BOT_DIFFICULTIES, DEFAULT_BOT_DIFFICULTY, AGES, NATIONS, RESOURCE_IDS, RESOURCE_META, SPECIAL_TECHS, TRADE_RESOURCES, getMarketCaravanIncomeMult, getMarketSpreadTightening, getPlayerMarketPrices } from '../../../shared/gameData';
import type { ClientMessage, GameSnapshot, PlayerState, TradeResourceId } from '../../../shared/types';
import { audioEngine } from '../audio/AudioEngine';
import { ResourceIcon } from './Icons';

interface TopBarProps {
  me: PlayerState;
  snapshot: GameSnapshot;
  fps: number;
  showFps: boolean;
  onToggleFps: () => void;
  onOpenTech: () => void;
  onOpenDiplomacy: () => void;
  idleCitizenCount: number;
  onSelectIdleCitizen: () => void;
  onOpenAudio: () => void;
  onOpenHelp: () => void;
  muted: boolean;
  onToggleMute: () => void;
  send: (msg: ClientMessage) => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TopBar({
  me,
  snapshot,
  fps,
  showFps,
  onToggleFps,
  onOpenTech,
  onOpenDiplomacy,
  idleCitizenCount,
  onSelectIdleCitizen,
  onOpenAudio,
  onOpenHelp,
  muted,
  onToggleMute,
  send,
}: TopBarProps) {
  const [marketOpen, setMarketOpen] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(false);
  const hasMarket = snapshot.buildings.some((b) => b.ownerId === me.id && b.type === 'market' && b.built);
  const [tradeAmount, setTradeAmount] = useState<100 | 500>(100);
  const effPrices = getPlayerMarketPrices(snapshot.market, me.techs);
  const spreadTight = getMarketSpreadTightening(me.techs);
  const caravanIncomeMult = getMarketCaravanIncomeMult(me.techs);
  const marketTechs = ['market_barter_1', 'market_coinage_2', 'market_banking_3', 'market_globalization_4'].filter((id) => me.techs.special[id]);
  const nation = NATIONS[me.nation];
  const ageDef = AGES[me.age];

  const sortedPlayers = [...snapshot.players].sort((a, b) => b.score - a.score);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-2 sm:p-2.5">
      {/* Top-Left: 6 Resource counters + rate/30s + Market drawer */}
      <div className="pointer-events-auto relative flex flex-col gap-1.5">
        <div className="hud-panel flex flex-wrap items-center gap-1 sm:gap-2 rounded-xl px-2 py-1">
          {RESOURCE_IDS.map((rid) => {
            const val = Math.floor(me.resources[rid]);
            const rate = Math.round(me.ratesPer30s[rid]);
            const locked = (rid === 'metal' || rid === 'knowledge') && me.age < 1 ? false : rid === 'oil' && me.age < 5 ? false : true;
            return (
              <div
                key={rid}
                title={`${RESOURCE_META[rid].name}: ${val} (+${rate}/30s)${rid === 'knowledge' ? ' (Cannot be traded)' : ''}`}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-lg ${locked ? '' : 'opacity-45'}`}
              >
                <ResourceIcon id={rid} size={18} />
                <div className="leading-none">
                  <div className="text-[12px] sm:text-[13px] font-bold text-stone-100 tabular-nums">{val}</div>
                  <div className="text-[9px] font-semibold text-emerald-400 tabular-nums">+{rate}</div>
                </div>
              </div>
            );
          })}
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              setMarketOpen((v) => !v);
            }}
            title="Market Buy / Sell"
            className={`hud-btn ml-0.5 px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
              marketOpen ? 'border-amber-400 text-amber-300' : 'text-amber-200'
            }`}
          >
            <span>⇅</span>
            <span className="hidden md:inline">Market</span>
          </button>
        </div>

        {/* Expandable Market Buy/Sell drawer */}
        {marketOpen && (
          <div className="hud-panel rounded-xl p-2.5 w-72 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-stone-700/70 pb-1.5">
              <span className="font-bold text-amber-200">Market Exchange</span>
              <div className="flex items-center gap-1 ml-auto mr-2">
                {([100, 500] as const).map((amt) => (
                  <button
                    key={amt}
                    onClick={() => setTradeAmount(amt)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${tradeAmount === amt ? 'border-amber-400 text-amber-200 bg-amber-500/20' : 'border-stone-600 text-stone-400'}`}
                  >
                    {amt}
                  </button>
                ))}
              </div>
              <button onClick={() => setMarketOpen(false)} className="text-stone-400 hover:text-stone-100">✕</button>
            </div>
            {!hasMarket && (
              <div className="text-[11px] text-amber-400/90 bg-amber-950/50 border border-amber-600/40 rounded px-2 py-1">
                Build a Market to trade resources.
              </div>
            )}
            <div className="text-[10px] text-stone-300 bg-stone-900/60 rounded px-2 py-1 leading-snug">
              <span className="font-semibold text-sky-200">Market research:</span>{' '}
              {marketTechs.length > 0 ? marketTechs.map((id) => SPECIAL_TECHS[id]?.name ?? id).join(', ') : 'none yet (research at the Market)'}
              <div className="text-stone-400">
                Spread {spreadTight > 0 ? `-${Math.round(spreadTight * 100)}%` : 'normal'} • Caravan income {caravanIncomeMult > 1 ? `+${Math.round((caravanIncomeMult - 1) * 100)}%` : 'normal'}
                {me.techs.special['market_banking_3'] ? ' • faster price recovery' : ''}
              </div>
            </div>
            <div className="space-y-1.5">
              {TRADE_RESOURCES.map((r: TradeResourceId) => {
                const f = tradeAmount / 100;
                const buyCost = Math.round(effPrices.buyPrice[r] * f);
                const sellGain = Math.round(effPrices.sellPrice[r] * f);
                return (
                <div key={r} className="flex items-center justify-between gap-2 bg-stone-900/70 rounded-lg px-2 py-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ResourceIcon id={r} size={16} />
                    <span className="font-semibold capitalize text-stone-200">{r}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      disabled={!hasMarket || me.resources.wealth < buyCost}
                      title={`Buy ${tradeAmount} ${r} for ${buyCost} Wealth`}
                      onClick={() => {
                        audioEngine.play('caravan_income');
                        send({ type: 'cmd_market', action: 'buy', resource: r, amount: tradeAmount });
                      }}
                      className="hud-btn px-2 py-1 rounded text-[10px] font-bold text-emerald-300 tabular-nums"
                    >
                      Buy {buyCost}W
                    </button>
                    <button
                      disabled={!hasMarket || me.resources[r] < tradeAmount}
                      title={`Sell ${tradeAmount} ${r} for ${sellGain} Wealth`}
                      onClick={() => {
                        audioEngine.play('caravan_income');
                        send({ type: 'cmd_market', action: 'sell', resource: r, amount: tradeAmount });
                      }}
                      className="hud-btn px-2 py-1 rounded text-[10px] font-bold text-amber-300 tabular-nums"
                    >
                      Sell {sellGain}W
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
            <div className="text-[10px] text-stone-400 text-center">
              Knowledge cannot be bought, sold, or traded.
            </div>
          </div>
        )}
      </div>

      {/* Top-Center: Compact Age Banner (click for tech progress modal) */}
      <button
        onClick={() => {
          audioEngine.play('ui_click');
          onOpenTech();
        }}
        className="pointer-events-auto hud-panel hidden sm:flex items-center gap-2.5 rounded-xl px-3 py-1.5 hover:border-amber-300/70 transition cursor-pointer"
      >
        <span className="w-3 h-3 rounded-full ring-2 ring-white/30" style={{ background: nation.color }} />
        <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-stone-100 whitespace-nowrap">
          <span>{ageDef.name} Age</span>
          <span className="text-stone-500">•</span>
          <span className="tabular-nums text-amber-200">Pop {me.pop}/{me.popCap}</span>
          <span className="text-stone-500">•</span>
          <span className="tabular-nums text-stone-300">{formatTime(snapshot.elapsedSec)}</span>
        </div>
        {/* Tech progress ring */}
        <svg width="20" height="20" viewBox="0 0 24 24" className="shrink-0">
          <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="3" />
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke={me.advancingAge ? '#fde047' : '#38bdf8'}
            strokeWidth="3"
            strokeDasharray={`${(me.advancingAge ? me.ageProgress : Math.min(1, me.totalTechsCount / 26)) * 56.5} 56.5`}
            transform="rotate(-90 12 12)"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {/* Top-Right: Scores + Diplomacy + Mute + Audio + FPS toggle */}
      <div className="pointer-events-auto relative flex flex-col items-end gap-1.5">
        <div className="hud-panel flex items-center gap-1 rounded-xl px-1.5 py-1">
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              onOpenTech();
            }}
            className="hud-btn sm:hidden px-2 py-1 rounded-lg text-[11px] font-bold text-sky-300"
            title="Ages & Tech"
          >
            {ageDef.name.slice(0, 4)}
          </button>
          {snapshot.armageddonCount !== undefined && snapshot.armageddonCount < 10 && (
            <div
              className="px-2 py-1 rounded-lg bg-red-600/90 border border-red-300 text-white text-[11px] font-black tracking-wide animate-pulse tabular-nums"
              title="Nuclear Armageddon Countdown — at 0, all nations are defeated!"
            >
              ☢ ARMAGEDDON: {snapshot.armageddonCount}
            </div>
          )}
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              onSelectIdleCitizen();
            }}
            disabled={idleCitizenCount === 0}
            className={`hud-btn px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${idleCitizenCount > 0 ? 'text-amber-200 border-amber-400/80 ring-1 ring-amber-400/60 bg-amber-950/50' : 'text-stone-500 opacity-60'}`}
            title={idleCitizenCount > 0 ? `Select & jump to Idle Citizen (${idleCitizenCount} idle) [.]` : 'All Citizens are working [.]'}
          >
            <span>👷 {idleCitizenCount}</span>
            <kbd className="hidden sm:inline px-1 rounded bg-stone-900/80 border border-stone-600/70 text-[9px] font-mono text-amber-300">.</kbd>
          </button>
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              setScoresOpen((v) => !v);
            }}
            className="hud-btn px-2 py-1 rounded-lg text-[11px] font-bold text-stone-200"
            title="Scores"
          >
            ★ {me.score}
          </button>
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              onOpenDiplomacy();
            }}
            className="hud-btn px-2 py-1 rounded-lg text-[11px] font-bold text-amber-200"
            title="Diplomacy & Standings"
          >
            ⚔
            {(() => {
              const incoming = (snapshot.diplomacyProposals ?? []).filter((pr) => pr.toPlayerId === me.id).length;
              return incoming > 0 ? (
                <span className="ml-1 inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-stone-950 text-[9px] font-black animate-pulse">
                  {incoming}
                </span>
              ) : null;
            })()}
          </button>
          <button
            onClick={onToggleMute}
            className="hud-btn px-2 py-1 rounded-lg text-[11px] font-bold text-stone-200"
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              onOpenAudio();
            }}
            className="hud-btn px-1.5 py-1 rounded-lg text-[11px] text-stone-300 hidden sm:inline-flex"
            title="Audio Mixer"
          >
            ♪
          </button>
          <button
            onClick={() => {
              audioEngine.play('ui_click');
              onOpenHelp();
            }}
            className="hud-btn px-2 py-1 rounded-lg text-[11px] font-bold text-amber-200"
            title="Keyboard Shortcuts (? or F1)"
          >
            ?
          </button>
          <button
            onClick={onToggleFps}
            className={`hud-btn px-2 py-1 rounded-lg text-[10px] font-mono font-bold tabular-nums ${
              showFps ? 'text-emerald-300 border-emerald-400/60' : 'text-stone-400'
            }`}
            title="Toggle FPS Counter"
          >
            {showFps ? `${fps} FPS` : 'FPS'}
          </button>
          {snapshot.players.some((p) => p.isBot) && (() => {
            const bot = snapshot.players.find((p) => p.isBot)!;
            const prof = BOT_DIFFICULTIES[bot.botDifficulty ?? DEFAULT_BOT_DIFFICULTY];
            return (
              <span
                className="px-2 py-1 rounded-lg text-[10px] font-bold text-sky-300 whitespace-nowrap"
                title={"AI Bot difficulty — " + prof.description}
              >
                AI: {prof.label}
              </span>
            );
          })()}
        </div>

        {scoresOpen && (
          <div className="hud-panel rounded-xl p-2.5 w-56 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-stone-400 border-b border-stone-700/60 pb-1">
              <span>Nation</span>
              <span>Terr / Score</span>
            </div>
            {sortedPlayers.map((p) => (
              <div key={p.id} className={`flex items-center justify-between ${p.eliminated ? 'opacity-40 line-through' : ''}`}>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: p.color }} />
                  <span className="truncate font-semibold text-stone-200">{p.name}</span>
                </div>
                <div className="tabular-nums text-[11px] text-stone-300 whitespace-nowrap">
                  <span className="text-amber-300 mr-1.5">{p.territoryPct}%</span>
                  <span>{p.score}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
