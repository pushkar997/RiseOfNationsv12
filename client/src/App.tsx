import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILDINGS, UNITS } from '../../shared/gameData';
import type {
  BuildingType,
  ClientMessage,
  GameEvent,
  GameSnapshot,
  LobbyState,
  MapData,
  ServerMessage,
} from '../../shared/types';
import { audioEngine } from './audio/AudioEngine';
import { AudioSettings } from './components/AudioSettings';
import { CommandTray } from './components/CommandTray';
import { DiplomacyDrawer } from './components/DiplomacyDrawer';
import { Lobby } from './components/Lobby';
import { Minimap } from './components/Minimap';
import { TechPopover } from './components/TechPopover';
import { TopBar } from './components/TopBar';
import { InputController } from './game/InputController';
import { GameRenderer } from './game/Renderer';
import { gameSocket } from './net/socket';

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GameRenderer | null>(null);
  const inputRef = useRef<InputController | null>(null);
  const activeSiloRef = useRef<string | null>(null);
  const playerIdRef = useRef<string | null>(null);
  const mapDataRef = useRef<MapData | null>(null);

  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [activeBuildMode, setActiveBuildMode] = useState<BuildingType | null>(null);
  const [buildPreview, setBuildPreview] = useState<{ issue: string | null; hint: string | null }>({ issue: null, hint: null });
  const [targetActive, setTargetActive] = useState<string | null>(null);

  const [techOpen, setTechOpen] = useState(false);
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [handMode, setHandMode] = useState(true);
  const unfinishedProjectCycleRef = useRef(0);
  const [muted, setMuted] = useState(() => audioEngine.getSettings().muted);
  const [showFps, setShowFps] = useState(true);
  const [fps, setFps] = useState(60);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2800);
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    gameSocket.send(msg);
  }, []);

  const lastBuildHammerRef = useRef(0);

  const updateCaravanAudio = useCallback((gameSnapshot: GameSnapshot) => {
    if (gameSnapshot.phase !== 'playing') {
      audioEngine.setCaravanMovingCount(0);
      return;
    }
    let movingCaravans = 0;
    const pid = playerIdRef.current;
    const meState = pid ? gameSnapshot.players.find((p) => p.id === pid) : undefined;
    if (meState) {
      audioEngine.setNation(meState.nation);
      audioEngine.setAge(meState.age);
    }
    let isConstructing = false;
    for (const unit of gameSnapshot.units) {
      if (unit.type === 'caravan' && Math.hypot(unit.vx, unit.vy) > 0.2) movingCaravans++;
      if (pid && unit.ownerId === pid && unit.type === 'citizen' && unit.state === 'build') {
        isConstructing = true;
      }
    }
    if (!isConstructing && pid) {
      for (const b of gameSnapshot.buildings) {
        if (b.ownerId === pid && !b.built) {
          isConstructing = true;
          break;
        }
      }
    }
    audioEngine.setCaravanMovingCount(movingCaravans);
    if (isConstructing) {
      const nowMs = performance.now();
      if (nowMs - lastBuildHammerRef.current > 760) {
        lastBuildHammerRef.current = nowMs;
        audioEngine.play('build_hammer');
      }
    }
  }, []);

  const handleServerEvent = useCallback((ev: GameEvent) => {
    const pid = playerIdRef.current;
    switch (ev.kind) {
      case 'diplomacy':
        if (ev.text && (ev.ownerId === pid || ev.targetId === pid)) showToast(ev.text);
        break;
      case 'building_complete':
        if (ev.ownerId === pid) audioEngine.play('build_complete');
        break;
      case 'building_destroy':
        audioEngine.play('building_destroy');
        break;
      case 'caravan_income':
        if (ev.ownerId === pid) audioEngine.play('caravan_income');
        break;
      case 'tech_complete':
        if (ev.ownerId === pid) audioEngine.play('tech_complete');
        break;
      case 'age_up':
        if (ev.ownerId === pid) audioEngine.play('age_up');
        break;
      case 'city_alarm':
        if (ev.ownerId === pid) audioEngine.play('city_alarm');
        break;
      case 'missile_launch':
        audioEngine.play('missile_launch');
        break;
      case 'nuke_impact':
      case 'missile_impact':
      case 'cannon_boom':
        audioEngine.play('cannon_boom');
        break;
      case 'musket_shot':
        audioEngine.play('musket_shot');
        break;
      case 'arrow_shot':
        audioEngine.play('arrow_shot');
        break;
      case 'melee_hit':
        audioEngine.play('melee_hit');
        break;
    }
  }, []);

  // Connect WebSocket once
  useEffect(() => {
    gameSocket.onStatusChange = (c) => setConnected(c);
    gameSocket.connect();

    const unsub = gameSocket.onMessage((msg: ServerMessage) => {
      switch (msg.type) {
        case 'welcome':
          playerIdRef.current = msg.playerId;
          setPlayerId(msg.playerId);
          setError(null);
          break;
        case 'lobby_state':
          setLobby(msg.lobby);
          setSnapshot(null);
          setMapData(null);
          break;
        case 'game_start':
          mapDataRef.current = msg.mapData;
          setMapData(msg.mapData);
          setLobby(null);
          setSnapshot(msg.snapshot);
          updateCaravanAudio(msg.snapshot);
          audioEngine.setMood('PEACE_START');
          if (rendererRef.current) {
            rendererRef.current.setPlayerId(playerIdRef.current);
            rendererRef.current.setMap(msg.mapData);
            rendererRef.current.applySnapshot(msg.snapshot);
            const cap = msg.snapshot.buildings.find((b) => b.ownerId === playerIdRef.current && b.type === 'city');
            if (cap) rendererRef.current.centerOnTile(cap.tx + 1, cap.ty + 1, 1.0);
          }
          break;
        case 'snapshot':
          setSnapshot(msg.snapshot);
          updateCaravanAudio(msg.snapshot);
          rendererRef.current?.applySnapshot(msg.snapshot, handleServerEvent);
          if (msg.snapshot.phase === 'ended' && msg.snapshot.winner) {
            audioEngine.setMood(msg.snapshot.winner.playerId === playerIdRef.current ? 'VICTORY' : 'DEFEAT');
          }
          break;
        case 'error':
          setError(msg.message);
          showToast(msg.message);
          break;
      }
    });

    return () => {
      unsub();
    };
  }, [handleServerEvent, showToast]);

  // Initialize Canvas Renderer + InputController when entering game phase
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapData) return;

    const renderer = new GameRenderer(canvas);
    renderer.setPlayerId(playerIdRef.current);
    renderer.setMap(mapData);
    if (snapshot) {
      renderer.applySnapshot(snapshot);
      const cap = snapshot.buildings.find((b) => b.ownerId === playerIdRef.current && b.type === 'city');
      if (cap) renderer.centerOnTile(cap.tx + 1, cap.ty + 1, 1.0);
    }
    renderer.start();
    rendererRef.current = renderer;

    const input = new InputController(canvas, renderer, {
      getPlayerId: () => playerIdRef.current,
      getMapData: () => mapDataRef.current,
      send,
      onSelectionChange: (uIds, bId) => {
        setSelectedUnitIds(uIds);
        setSelectedBuildingId(bId);
      },
      onBuildPlaced: () => {
        setActiveBuildMode(null);
        setBuildPreview({ issue: null, hint: null });
      },
      onBuildPreview: (issue, hint) => setBuildPreview((current) =>
        current.issue === issue && current.hint === hint ? current : { issue, hint }),
      onTargetFired: () => { activeSiloRef.current = null; setTargetActive(null); },
      onSfx: (k) => audioEngine.play(k),
      onWarAction: () => audioEngine.setMood('WAR_ATTACK', 11),
      getActiveMissileSilo: () => activeSiloRef.current,
      onHandModeChange: (active) => setHandMode(active),
    });
    inputRef.current = input;

    const onResize = () => renderer.resize();
    window.addEventListener('resize', onResize);

    const fpsInterval = window.setInterval(() => {
      setFps(renderer.fps);
    }, 500);

    // Unlock audio on first pointer event
    const unlockOnce = () => audioEngine.unlock();
    window.addEventListener('pointerdown', unlockOnce, { once: true });

    return () => {
      window.removeEventListener('resize', onResize);
      window.clearInterval(fpsInterval);
      input.destroy();
      renderer.stop();
      rendererRef.current = null;
      inputRef.current = null;
    };
    // Only recreate renderer when map changes (game start / leave)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData]);

  // Quick tablet pills
  const selectAllArmy = () => {
    if (!snapshot || !playerId) return;
    audioEngine.unlock();
    const armyIds = snapshot.units
      .filter((u) => u.ownerId === playerId && UNITS[u.type].isCombat && u.type !== 'scout')
      .map((u) => u.id);
    if (armyIds.length === 0) {
      showToast('No combat units trained yet.');
      return;
    }
    rendererRef.current!.selectedUnitIds = new Set(armyIds);
    rendererRef.current!.selectedBuildingId = null;
    setSelectedUnitIds(armyIds);
    setSelectedBuildingId(null);
    audioEngine.play('unit_select');
  };

  const citizenCycleRef = useRef(0);

  const selectIdleCitizen = () => {
    if (!snapshot || !playerId) return;
    audioEngine.unlock();
    const allCitizens = snapshot.units.filter((u) => u.ownerId === playerId && u.type === 'citizen');
    if (allCitizens.length === 0) {
      showToast('No citizens available.');
      return;
    }
    const idle = allCitizens.filter((u) => u.state === 'idle');
    const pool = idle.length > 0 ? idle : allCitizens;
    const picked = pool[citizenCycleRef.current % pool.length];
    citizenCycleRef.current = (citizenCycleRef.current + 1) % pool.length;
    rendererRef.current!.selectedUnitIds = new Set([picked.id]);
    rendererRef.current!.selectedBuildingId = null;
    rendererRef.current!.centerOnTile(picked.x, picked.y);
    setSelectedUnitIds([picked.id]);
    setSelectedBuildingId(null);
    audioEngine.play('unit_select');
    showToast(`Citizen (${picked.state}) selected — ${allCitizens.length} total, ${idle.length} idle`);
  };

  const jumpToUnfinished = () => {
    if (!snapshot || !playerId) return;
    const unfinished = snapshot.buildings.filter((building) => building.ownerId === playerId && !building.built);
    if (unfinished.length === 0) return;
    const unbuilt = unfinished[unfinishedProjectCycleRef.current % unfinished.length];
    unfinishedProjectCycleRef.current = (unfinishedProjectCycleRef.current + 1) % unfinished.length;
    rendererRef.current!.selectedUnitIds.clear();
    rendererRef.current!.selectedBuildingId = unbuilt.id;
    rendererRef.current!.centerOnTile(unbuilt.tx + unbuilt.size * 0.5, unbuilt.ty + unbuilt.size * 0.5);
    setSelectedUnitIds([]);
    setSelectedBuildingId(unbuilt.id);
    audioEngine.play('ui_click');
    showToast(`${BUILDINGS[unbuilt.type].name} project ${unbuilt.id} · ${Math.round(unbuilt.buildProgress * 100)}% complete`);
  };

  const enterBuildMode = (type: BuildingType | null) => {
    setActiveBuildMode(type);
    setBuildPreview({ issue: null, hint: null });
    setTargetActive(null);
    if (rendererRef.current) {
      rendererRef.current.targetMode = null;
      rendererRef.current.buildMode = type ? { type, hoverTx: 0, hoverTy: 0, issue: null, hint: null } : null;
    }
  };

  const enterTargetMode = (kind: 'missile_cruise' | 'missile_nuke' | 'air_strike' | 'patrol' | 'attack_move' | 'move' | null, siloId?: string) => {
    const nextKind = kind && kind === targetActive && (siloId ?? null) === activeSiloRef.current ? null : kind;
    setTargetActive(nextKind);
    setActiveBuildMode(null);
    setBuildPreview({ issue: null, hint: null });
    activeSiloRef.current = nextKind ? (siloId ?? null) : null;
    if (rendererRef.current) {
      rendererRef.current.buildMode = null;
      rendererRef.current.targetMode = nextKind ? { kind: nextKind, hoverX: 18, hoverY: 12 } : null;
    }
  };

  const returnToLobby = () => {
    audioEngine.setCaravanMovingCount(0);
    gameSocket.clearSession();
    send({ type: 'leave_room' });
    setLobby(null);
    setSnapshot(null);
    setMapData(null);
    setSelectedUnitIds([]);
    setSelectedBuildingId(null);
    audioEngine.setMood('PEACE_START');
  };

  const me = snapshot?.players.find((p) => p.id === playerId);
  const idleCitizenCursorRef = useRef(0);
  const idleCitizens = (snapshot?.units ?? []).filter((u) => u.ownerId === playerId && u.type === 'citizen' && u.state === 'idle' && !u.garrisonedIn);
  const handleSelectIdleCitizen = () => {
    if (idleCitizens.length === 0) return;
    const idx = idleCitizenCursorRef.current % idleCitizens.length;
    idleCitizenCursorRef.current = idx + 1;
    const chosen = idleCitizens[idx];
    setSelectedBuildingId(null);
    setSelectedUnitIds([chosen.id]);
    rendererRef.current?.centerOnTile(chosen.x, chosen.y);
  };

  if (!mapData || !snapshot || !me) {
    return (
      <Lobby
        lobby={lobby}
        playerId={playerId}
        connected={connected}
        error={error}
        send={send}
        onLeave={returnToLobby}
      />
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-stone-950">
      {/* Full-bleed 60 FPS Canvas */}
      <canvas ref={canvasRef} className="block w-full h-full touch-none" />

      {/* Top HUD */}
      <TopBar
        me={me}
        snapshot={snapshot}
        fps={fps}
        showFps={showFps}
        idleCitizenCount={idleCitizens.length}
        onSelectIdleCitizen={handleSelectIdleCitizen}
        onToggleFps={() => setShowFps((v) => !v)}
        onOpenTech={() => setTechOpen(true)}
        onOpenDiplomacy={() => setDiplomacyOpen(true)}
        onOpenAudio={() => setAudioOpen(true)}
        muted={muted}
        onToggleMute={() => {
          audioEngine.unlock();
          setMuted(audioEngine.toggleMute());
        }}
        send={send}
      />

      {/* Tablet-first Left-edge Quick Pills */}
      <div className="pointer-events-auto fixed left-2.5 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-2 overflow-visible">
        <button
          onClick={selectIdleCitizen}
          className="hud-panel hud-btn px-3 py-2 rounded-xl text-[11px] font-bold text-amber-200 flex items-center gap-2 whitespace-nowrap shadow-lg shrink-0"
          title="Cycle through citizens (idle first)"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
            <circle cx="12" cy="8" r="3.6" fill="#fde68a" />
            <path d="M5.5 20C5.5 15.6 8.4 13 12 13C15.6 13 18.5 15.6 18.5 20" stroke="#fde68a" strokeWidth="2.1" strokeLinecap="round" />
          </svg>
          <span className="tabular-nums">
            <span className="hidden sm:inline">Citizen </span>
            <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px]">
              {snapshot.units.filter((u) => u.ownerId === me.id && u.type === 'citizen').length}
            </span>
          </span>
        </button>
        {snapshot.buildings.some((b) => b.ownerId === me.id && !b.built) && (
          <button
            onClick={jumpToUnfinished}
            className="hud-panel hud-btn px-3 py-2 rounded-xl text-[11px] font-bold text-amber-300 ring-1 ring-amber-400/70 flex items-center gap-2 whitespace-nowrap shadow-lg shrink-0"
            title="Cycle unfinished projects; each project keeps its building ID and progress"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
              <path d="M14 4L20 10L16 14L10 8L14 4Z" fill="#fbbf24" />
              <path d="M10.5 10.5L4 17L7 20L13.5 13.5" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="tabular-nums">
              <span className="hidden sm:inline">Unbuilt </span>
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/25 text-amber-200 text-[10px]">
                {snapshot.buildings.filter((b) => b.ownerId === me.id && !b.built).length}
              </span>
            </span>
          </button>
        )}
        <button
          onClick={selectAllArmy}
          className="hud-panel hud-btn px-3 py-2 rounded-xl text-[11px] font-bold text-red-200 flex items-center gap-2 whitespace-nowrap shadow-lg shrink-0"
          title="Select All Army"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
            <path d="M5 19L19 5M19 19L5 5" stroke="#f87171" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span className="hidden sm:inline">Army</span>
        </button>
        <button
          onClick={() => {
            const cap = snapshot.buildings.find((b) => b.ownerId === me.id && b.type === 'city');
            if (cap) rendererRef.current?.centerOnTile(cap.tx + 1, cap.ty + 1, 1.05);
          }}
          className="hud-panel hud-btn px-3 py-2 rounded-xl text-[11px] font-bold text-sky-200 flex items-center gap-2 whitespace-nowrap shadow-lg shrink-0"
          title="Jump to Capital"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
            <path d="M12 3L14.8 8.8L21 9.6L16.4 14L17.6 20.2L12 17.1L6.4 20.2L7.6 14L3 9.6L9.2 8.8L12 3Z" fill="#7dd3fc" />
          </svg>
          <span className="hidden sm:inline">Capital</span>
        </button>
      </div>

      {/* Touch friendly camera controls */}
      <div className="pointer-events-auto fixed right-2.5 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5">
        <button
          aria-label={handMode ? 'Hand pan mode (ON)' : 'Box select mode (ON)'}
          title={handMode ? 'Hand pan mode ON — drag map 360° (H to toggle, Shift+drag to box-select)' : 'Box select mode ON — click to switch to Hand pan (H)'}
          onClick={() => inputRef.current?.setHandMode(!handMode)}
          className={`hud-panel hud-btn h-11 w-11 rounded-xl text-lg font-bold transition ${
            handMode ? 'text-amber-300 ring-1 ring-amber-400/70' : 'text-stone-200'
          }`}
        >
          {handMode ? '✋' : '⬚'}
        </button>
        <button
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => rendererRef.current?.zoomBy(1.25)}
          className="hud-panel hud-btn h-11 w-11 rounded-xl text-xl font-bold text-stone-100"
        >
          +
        </button>
        <button
          aria-label="Fit entire map"
          title="Fit entire map"
          onClick={() => rendererRef.current?.fitMap()}
          className="hud-panel hud-btn h-11 w-11 rounded-xl text-base font-bold text-amber-200"
        >
          ◎
        </button>
        <button
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => rendererRef.current?.zoomBy(0.8)}
          className="hud-panel hud-btn h-11 w-11 rounded-xl text-xl font-bold text-stone-100"
        >
          −
        </button>
      </div>
      <div className="pointer-events-none fixed right-2.5 top-[calc(50%+108px)] z-20 max-w-[152px] rounded-lg border border-stone-600/70 bg-stone-950/75 px-2 py-1 text-center text-[9px] leading-tight text-stone-300 shadow-lg">
        {handMode ? 'Drag map 360° · Shift+drag box · H' : 'Drag box · Right-drag pan · H'}
      </div>

      {/* Placement / Targeting Banner */}
      {(activeBuildMode || targetActive) && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 hud-panel rounded-full px-4 py-1.5 text-xs font-bold text-amber-200 flex items-center gap-3">
          <span className={activeBuildMode && buildPreview.issue ? 'text-red-300' : 'text-amber-200'}>
            {activeBuildMode
              ? (buildPreview.issue ?? buildPreview.hint ?? `Tap map to place ${activeBuildMode.replace('_', ' ')}`)
              : `Tap target location for ${targetActive?.replace('_', ' ')}`}
          </span>
          <button
            onClick={() => {
              enterBuildMode(null);
              enterTargetMode(null);
            }}
            className="text-red-300 hover:text-red-200"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Toast Notifications */}
      {toast && (
        <div className="fixed top-16 right-3 z-30 bg-red-950/90 border border-red-500/60 rounded-xl px-3 py-2 text-xs text-red-100 shadow-xl">
          {toast}
        </div>
      )}

      {/* Bottom-Left Minimap */}
      <Minimap mapData={mapData} snapshot={snapshot} renderer={rendererRef.current} />

      {/* Bottom-Center/Right Context Command Tray */}
      <CommandTray
        me={me}
        snapshot={snapshot}
        selectedUnitIds={selectedUnitIds}
        selectedBuildingId={selectedBuildingId}
        activeBuildMode={activeBuildMode}
        targetActive={targetActive}
        onEnterBuildMode={enterBuildMode}
        onEnterTargetMode={enterTargetMode}
        onOpenTech={() => setTechOpen(true)}
        send={send}
      />

      {/* Modals */}
      {techOpen && <TechPopover me={me} snapshot={snapshot} send={send} onClose={() => setTechOpen(false)} />}
      {diplomacyOpen && <DiplomacyDrawer me={me} snapshot={snapshot} send={send} onClose={() => setDiplomacyOpen(false)} />}
      {audioOpen && <AudioSettings onClose={() => setAudioOpen(false)} />}

      {/* Victory / Defeat Overlay */}
      {snapshot.phase === 'ended' && snapshot.winner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="hud-panel rounded-2xl max-w-md w-full p-6 text-center space-y-4">
            <div className="text-xs uppercase tracking-[0.25em] text-amber-400">Match Concluded</div>
            <h2 className="text-3xl font-black text-amber-100">
              {snapshot.winner.playerId === me.id ? 'Victory!' : 'Defeat'}
            </h2>
            <p className="text-sm text-stone-300">
              <strong>{snapshot.winner.playerName}</strong> won by{' '}
              <span className="text-amber-300 font-semibold">
                {snapshot.winner.reason === 'armageddon'
                  ? '☢ Nuclear Armageddon (All Nations Defeated)'
                  : snapshot.winner.reason === 'capital'
                  ? 'Conquest (Capital Elimination)'
                  : snapshot.winner.reason === 'territory'
                  ? 'Territory Control (70%)'
                  : 'Wonder Supremacy'}
              </span>
              .
            </p>
            <button
              onClick={returnToLobby}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-sm"
            >
              Return to Lobby
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
