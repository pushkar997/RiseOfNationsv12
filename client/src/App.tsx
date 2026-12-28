import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILDINGS, TILE_PX, UNITS } from '../../shared/gameData';
import { getPlayerAirCapacity } from '../../shared/entityTree';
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
import { BUILD_HOTKEYS, CommandTray, TRAIN_HOTKEY_KEYS } from './components/CommandTray';
import { DiplomacyDrawer } from './components/DiplomacyDrawer';
import { HotkeyHelp } from './components/HotkeyHelp';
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
  const [navExpanded, setNavExpanded] = useState(true);
  const researchCycleRef = useRef(0);
  const militaryCycleRef = useRef(0);
  const airCycleRef = useRef(0);
  const navyCycleRef = useRef(0);
  const cityCycleRef = useRef(0);

  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [activeBuildMode, setActiveBuildMode] = useState<BuildingType | null>(null);
  const [buildPreview, setBuildPreview] = useState<{ issue: string | null; hint: string | null }>({ issue: null, hint: null });
  const [targetActive, setTargetActive] = useState<string | null>(null);

  const [techOpen, setTechOpen] = useState(false);
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [buildTab, setBuildTab] = useState<'civic' | 'military'>('civic');
  type MilSubSection = 'infantry' | 'ranged' | 'cavalry' | 'siege' | 'aircraft' | 'naval';
  const MIL_SUB_ORDER: MilSubSection[] = ['infantry', 'ranged', 'cavalry', 'siege', 'aircraft', 'naval'];
  const MIL_SUB_LABELS: Record<MilSubSection, string> = {
    infantry: 'Infantry',
    ranged: 'Ranged',
    cavalry: 'Cavalry',
    siege: 'Siege',
    aircraft: 'Aircraft',
    naval: 'Naval',
  };
  const [milSubOpen, setMilSubOpen] = useState(false);
  const [activeMilSub, setActiveMilSub] = useState<MilSubSection>('infantry');
  const [controlGroups, setControlGroups] = useState<Record<number, { unitIds: string[]; buildingId: string | null }>>({});
  const lastGroupTapRef = useRef<{ num: number; ts: number }>({ num: -1, ts: 0 });
  const idleMilitaryCursorRef = useRef(0);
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
      const initTx = Math.max(0, Math.floor(rendererRef.current.camera.x / TILE_PX));
      const initTy = Math.max(0, Math.floor(rendererRef.current.camera.y / TILE_PX));
      rendererRef.current.buildMode = type ? { type, hoverTx: initTx, hoverTy: initTy, issue: null, hint: null } : null;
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

  const selectIdleMilitary = () => {
    if (!snapshot || !playerId) return;
    const idleMil = snapshot.units.filter(
      (u) => u.ownerId === playerId && UNITS[u.type].isCombat && !UNITS[u.type].isNaval && !UNITS[u.type].isFlying && u.type !== 'scout' && u.state === 'idle' && !u.garrisonedIn,
    );
    if (idleMil.length === 0) {
      showToast('No idle military units');
      return;
    }
    const picked = idleMil[idleMilitaryCursorRef.current % idleMil.length];
    idleMilitaryCursorRef.current = (idleMilitaryCursorRef.current + 1) % idleMil.length;
    rendererRef.current!.selectedUnitIds = new Set([picked.id]);
    rendererRef.current!.selectedBuildingId = null;
    rendererRef.current!.centerOnTile(picked.x, picked.y);
    setSelectedUnitIds([picked.id]);
    setSelectedBuildingId(null);
    audioEngine.play('unit_select');
    showToast(`Idle ${UNITS[picked.type].name} (${idleMil.length} idle)`);
  };

  const jumpToCapitalOrCity = () => {
    if (!snapshot || !playerId) return;
    const cities = snapshot.buildings
      .filter((b) => b.ownerId === playerId && b.type === 'city' && b.built)
      .sort((a, b) => (b.isCapital ? 1 : 0) - (a.isCapital ? 1 : 0));
    if (cities.length === 0) return;
    const picked = cities[cityCycleRef.current % cities.length];
    cityCycleRef.current = (cityCycleRef.current + 1) % cities.length;
    rendererRef.current!.selectedUnitIds.clear();
    rendererRef.current!.selectedBuildingId = picked.id;
    rendererRef.current!.centerOnTile(picked.tx + picked.size * 0.5, picked.ty + picked.size * 0.5);
    setSelectedUnitIds([]);
    setSelectedBuildingId(picked.id);
    audioEngine.play('ui_click');
  };

  const jumpToResearch = () => {
    if (!snapshot || !playerId) return;
    audioEngine.play('ui_click');
    // 1-click access to Research & Tech popover; also center on Library if built
    const lib = snapshot.buildings.find((b) => b.ownerId === playerId && b.built && b.type === 'library');
    if (lib && rendererRef.current) {
      rendererRef.current.selectedUnitIds.clear();
      rendererRef.current.selectedBuildingId = lib.id;
      setSelectedUnitIds([]);
      setSelectedBuildingId(lib.id);
    }
    setTechOpen((v) => !v);
  };

  const focusMilitarySubSection = (sub: MilSubSection) => {
    if (!snapshot || !playerId || !rendererRef.current) return;
    setActiveMilSub(sub);
    setMilSubOpen(true);
    const myBldgs = snapshot.buildings.filter((b) => b.ownerId === playerId && b.built);
    const myUnits = snapshot.units.filter((u) => u.ownerId === playerId && !u.garrisonedIn);
    let bTypes: BuildingType[] = [];
    let uTypes: string[] = [];
    if (sub === 'infantry') {
      bTypes = ['barracks', 'fort'];
      uTypes = ['light_infantry', 'heavy_infantry'];
    } else if (sub === 'ranged') {
      bTypes = ['barracks'];
      uTypes = ['ranged'];
    } else if (sub === 'cavalry') {
      bTypes = ['stable'];
      uTypes = ['cavalry', 'light_cavalry'];
    } else if (sub === 'siege') {
      bTypes = ['siege_factory'];
      uTypes = ['siege', 'anti_air', 'supply_wagon'];
    } else if (sub === 'aircraft') {
      bTypes = ['airbase'];
      uTypes = ['fighter', 'bomber', 'helicopter', 'recon_plane', 'aircraft_carrier'];
    } else if (sub === 'naval') {
      bTypes = ['dock'];
      uTypes = ['light_ship', 'warship', 'bombard_ship', 'submarine', 'aircraft_carrier', 'transport_ship'];
    }
    const matchingUnits = myUnits.filter((u) => uTypes.includes(u.type));
    const matchingBldgs = myBldgs.filter((b) => bTypes.includes(b.type));
    if (matchingUnits.length > 0) {
      const ids = matchingUnits.map((u) => u.id);
      rendererRef.current.selectedUnitIds = new Set(ids);
      rendererRef.current.selectedBuildingId = null;
      rendererRef.current.centerOnTile(matchingUnits[0].x, matchingUnits[0].y);
      setSelectedUnitIds(ids);
      setSelectedBuildingId(null);
      audioEngine.play('unit_select');
      showToast(`Military · ${MIL_SUB_LABELS[sub]} (${matchingUnits.length})`);
    } else if (matchingBldgs.length > 0) {
      const b = matchingBldgs[0];
      rendererRef.current.selectedUnitIds.clear();
      rendererRef.current.selectedBuildingId = b.id;
      rendererRef.current.centerOnTile(b.tx + b.size * 0.5, b.ty + b.size * 0.5);
      setSelectedUnitIds([]);
      setSelectedBuildingId(b.id);
      audioEngine.play('ui_click');
      showToast(`Military · ${MIL_SUB_LABELS[sub]} (${BUILDINGS[b.type].name})`);
    } else {
      showToast(`Military · ${MIL_SUB_LABELS[sub]} (none built yet)`);
    }
  };

  const jumpToMilitary = () => {
    if (!snapshot || !playerId) return;
    // Repeated clicks cycle through Military sub-sections: Infantry -> Ranged -> Cavalry -> Siege -> Aircraft -> Naval
    const nextIdx = milSubOpen ? (MIL_SUB_ORDER.indexOf(activeMilSub) + 1) % MIL_SUB_ORDER.length : 0;
    focusMilitarySubSection(MIL_SUB_ORDER[nextIdx]);
  };

  const recallControlGroup = (num: number) => {
    if (!snapshot || !playerId || !rendererRef.current) return;
    const grp = controlGroups[num];
    if (!grp) return;
    const now = Date.now();
    const isDoubleTap = lastGroupTapRef.current.num === num && now - lastGroupTapRef.current.ts < 400;
    lastGroupTapRef.current = { num, ts: now };
    if (grp.buildingId) {
      const b = snapshot.buildings.find((x) => x.id === grp.buildingId && x.ownerId === playerId);
      if (!b) return;
      rendererRef.current.selectedUnitIds.clear();
      rendererRef.current.selectedBuildingId = b.id;
      setSelectedUnitIds([]);
      setSelectedBuildingId(b.id);
      if (isDoubleTap) rendererRef.current.centerOnTile(b.tx + b.size * 0.5, b.ty + b.size * 0.5);
      audioEngine.play('ui_click');
      return;
    }
    const alive = grp.unitIds.filter((id) => snapshot.units.some((u) => u.id === id && u.ownerId === playerId && !u.garrisonedIn));
    if (alive.length === 0) return;
    rendererRef.current.selectedUnitIds = new Set(alive);
    rendererRef.current.selectedBuildingId = null;
    setSelectedUnitIds(alive);
    setSelectedBuildingId(null);
    if (isDoubleTap) {
      const u0 = snapshot.units.find((u) => u.id === alive[0]);
      if (u0) rendererRef.current.centerOnTile(u0.x, u0.y);
    }
    audioEngine.play('unit_select');
  };

  const jumpToAirForce = () => {
    if (!snapshot || !playerId) return;
    const airHomes: Array<{ kind: 'bldg'; id: string; x: number; y: number } | { kind: 'unit'; id: string; x: number; y: number }> = [
      ...snapshot.buildings
        .filter((b) => b.ownerId === playerId && b.type === 'airbase' && b.built)
        .map((b) => ({ kind: 'bldg' as const, id: b.id, x: b.tx + b.size * 0.5, y: b.ty + b.size * 0.5 })),
      ...snapshot.units
        .filter((u) => u.ownerId === playerId && u.type === 'aircraft_carrier')
        .map((u) => ({ kind: 'unit' as const, id: u.id, x: u.x, y: u.y })),
    ];
    if (airHomes.length === 0) {
      showToast('No Airbase or Aircraft Carrier built yet');
      return;
    }
    const picked = airHomes[airCycleRef.current % airHomes.length];
    airCycleRef.current = (airCycleRef.current + 1) % airHomes.length;
    if (picked.kind === 'bldg') {
      rendererRef.current!.selectedUnitIds.clear();
      rendererRef.current!.selectedBuildingId = picked.id;
      setSelectedUnitIds([]);
      setSelectedBuildingId(picked.id);
    } else {
      rendererRef.current!.selectedUnitIds = new Set([picked.id]);
      rendererRef.current!.selectedBuildingId = null;
      setSelectedUnitIds([picked.id]);
      setSelectedBuildingId(null);
    }
    rendererRef.current!.centerOnTile(picked.x, picked.y);
    audioEngine.play('unit_select');
  };

  const jumpToNavy = () => {
    if (!snapshot || !playerId) return;
    const docks = snapshot.buildings.filter((b) => b.ownerId === playerId && b.type === 'dock' && b.built);
    const ships = snapshot.units.filter((u) => u.ownerId === playerId && UNITS[u.type].isNaval);
    const total = docks.length + (ships.length > 0 ? 1 : 0);
    if (total === 0) {
      showToast('No Dock or ships built yet');
      return;
    }
    const slot = navyCycleRef.current % total;
    navyCycleRef.current++;
    if (slot < docks.length) {
      const d = docks[slot];
      rendererRef.current!.selectedUnitIds.clear();
      rendererRef.current!.selectedBuildingId = d.id;
      rendererRef.current!.centerOnTile(d.tx + d.size * 0.5, d.ty + d.size * 0.5);
      setSelectedUnitIds([]);
      setSelectedBuildingId(d.id);
      audioEngine.play('ui_click');
    } else {
      const ids = ships.map((s) => s.id);
      rendererRef.current!.selectedUnitIds = new Set(ids);
      rendererRef.current!.selectedBuildingId = null;
      rendererRef.current!.centerOnTile(ships[0].x, ships[0].y);
      setSelectedUnitIds(ids);
      setSelectedBuildingId(null);
      audioEngine.play('unit_select');
    }
  };

  const jumpToCitiesEconomy = () => {
    if (!snapshot || !playerId) return;
    const econBldgs = snapshot.buildings.filter(
      (b) => b.ownerId === playerId && b.built && (b.type === 'city' || b.type === 'market'),
    );
    if (econBldgs.length === 0) return;
    const picked = econBldgs[cityCycleRef.current % econBldgs.length];
    cityCycleRef.current = (cityCycleRef.current + 1) % econBldgs.length;
    rendererRef.current!.selectedUnitIds.clear();
    rendererRef.current!.selectedBuildingId = picked.id;
    rendererRef.current!.centerOnTile(picked.tx + picked.size * 0.5, picked.ty + picked.size * 0.5);
    setSelectedUnitIds([]);
    setSelectedBuildingId(picked.id);
    audioEngine.play('ui_click');
  };

  // Global RoN-style keyboard shortcuts & Control Groups (capture phase so context hotkeys prevent WASD pan)
  const hotkeyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  hotkeyHandlerRef.current = (e: KeyboardEvent) => {
    if (!snapshot || !me || snapshot.phase !== 'playing') return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.metaKey || e.altKey) return;

    const key = e.key;
    const upper = key.toUpperCase();

    // Hotkey help (? or F1)
    if (key === '?' || key === 'F1') {
      e.preventDefault();
      setHelpOpen((v) => !v);
      return;
    }

    // Escape: close popovers, cancel modes, or deselect
    if (key === 'Escape') {
      if (helpOpen) { e.preventDefault(); setHelpOpen(false); return; }
      if (techOpen) { e.preventDefault(); setTechOpen(false); return; }
      if (diplomacyOpen) { e.preventDefault(); setDiplomacyOpen(false); return; }
      if (audioOpen) { e.preventDefault(); setAudioOpen(false); return; }
      if (activeBuildMode || targetActive) {
        enterBuildMode(null);
        enterTargetMode(null);
        return;
      }
      if (milSubOpen) setMilSubOpen(false);
      if (selectedUnitIds.length > 0 || selectedBuildingId) {
        rendererRef.current?.selectedUnitIds.clear();
        if (rendererRef.current) rendererRef.current.selectedBuildingId = null;
        setSelectedUnitIds([]);
        setSelectedBuildingId(null);
      }
      return;
    }

    // Control groups: Ctrl+1..9 assign, 1..9 recall (double-tap centers)
    if (/^[1-9]$/.test(key)) {
      const num = Number(key);
      e.preventDefault();
      if (e.ctrlKey) {
        if (selectedUnitIds.length > 0 || selectedBuildingId) {
          setControlGroups((prev) => ({
            ...prev,
            [num]: { unitIds: [...selectedUnitIds], buildingId: selectedBuildingId },
          }));
          showToast(`Assigned Control Group ${num}`);
          audioEngine.play('ui_click');
        }
      } else {
        recallControlGroup(num);
      }
      return;
    }
    if (e.ctrlKey) return;

    // Period (.) = Idle Citizen, Comma (,) = Idle Military, Home / Space = Capital/Cities
    if (key === '.') {
      e.preventDefault();
      selectIdleCitizen();
      return;
    }
    if (key === ',') {
      e.preventDefault();
      selectIdleMilitary();
      return;
    }
    if (key === 'Home' || key === ' ') {
      e.preventDefault();
      jumpToCapitalOrCity();
      return;
    }

    // Delete / Backspace = Disband selected units or non-capital building
    if (key === 'Delete' || key === 'Backspace') {
      if (selectedUnitIds.length > 0) {
        e.preventDefault();
        send({ type: 'cmd_delete', entityIds: selectedUnitIds });
        return;
      }
      if (selectedBuildingId) {
        const b = snapshot.buildings.find((x) => x.id === selectedBuildingId && x.ownerId === me.id);
        if (b && !b.isCapital) {
          e.preventDefault();
          send({ type: 'cmd_delete', entityIds: [b.id] });
          return;
        }
      }
    }

    const selUnits = snapshot.units.filter((u) => selectedUnitIds.includes(u.id));
    const selBuilding = selectedBuildingId ? snapshot.buildings.find((b) => b.id === selectedBuildingId && b.ownerId === me.id) : undefined;
    const hasCitizen = selUnits.some((u) => u.type === 'citizen');
    const hasCombat = selUnits.some((u) => UNITS[u.type].isCombat);

    // Context-sensitive: Citizen Build Menu hotkeys
    if (hasCitizen) {
      if (key === 'Tab') {
        e.preventDefault();
        setBuildTab((t) => (t === 'civic' ? 'military' : 'civic'));
        audioEngine.play('ui_click');
        return;
      }
      const tabHotkeys = BUILD_HOTKEYS[buildTab];
      for (const [bType, hk] of Object.entries(tabHotkeys)) {
        if (hk === upper) {
          const bt = bType as BuildingType;
          const def = BUILDINGS[bt];
          if (bt === 'wonder' && !snapshot.wonderVictory) continue;
          if (me.age < def.minAge) continue;
          e.preventDefault();
          audioEngine.play('ui_click');
          enterBuildMode(activeBuildMode === bt ? null : bt);
          return;
        }
      }
    }

    // Context-sensitive: Building Train Menu hotkeys (Q W E R F G Z)
    if (selBuilding && selBuilding.built) {
      const slotIdx = (TRAIN_HOTKEY_KEYS as readonly string[]).indexOf(upper);
      if (slotIdx >= 0 && slotIdx < BUILDINGS[selBuilding.type].trains.length) {
        const ut = BUILDINGS[selBuilding.type].trains[slotIdx];
        e.preventDefault();
        audioEngine.play('ui_click');
        send({ type: 'cmd_train', buildingId: selBuilding.id, unitType: ut });
        return;
      }
    }

    // Context-sensitive: Military unit commands (A Attack-Move, X Stop, P Patrol)
    if (selUnits.length > 0) {
      if (upper === 'X') {
        e.preventDefault();
        audioEngine.play('ui_click');
        send({ type: 'cmd_stop', unitIds: selUnits.map((u) => u.id) });
        return;
      }
      if (upper === 'A' && hasCombat) {
        e.preventDefault();
        audioEngine.play('ui_click');
        enterTargetMode('attack_move');
        return;
      }
      if (upper === 'P' && selUnits.some((u) => u.type === 'fighter' || u.type === 'recon_plane')) {
        e.preventDefault();
        audioEngine.play('ui_click');
        enterTargetMode('patrol');
        return;
      }
    }

    // Global navigation hotkeys (when not consumed by context menus above)
    if (upper === 'T') {
      e.preventDefault();
      jumpToResearch();
      return;
    }
    if (upper === 'M') {
      e.preventDefault();
      jumpToMilitary();
      return;
    }
    if (upper === 'N') {
      e.preventDefault();
      jumpToNavy();
      return;
    }
    if (upper === 'V') {
      e.preventDefault();
      jumpToAirForce();
      return;
    }
    if (upper === 'B') {
      e.preventDefault();
      jumpToUnfinished();
      return;
    }
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => hotkeyHandlerRef.current(e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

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
        onOpenTech={() => setTechOpen((v) => !v)}
        onOpenDiplomacy={() => setDiplomacyOpen(true)}
        onOpenAudio={() => setAudioOpen(true)}
        onOpenHelp={() => setHelpOpen((v) => !v)}
        muted={muted}
        onToggleMute={() => {
          audioEngine.unlock();
          setMuted(audioEngine.toggleMute());
        }}
        send={send}
      />

      {/* Expanded Collapsible Left Quick-Navigation Rail */}
      {(() => {
        const myCitizens = snapshot.units.filter((u) => u.ownerId === me.id && u.type === 'citizen');
        const unbuiltCount = snapshot.buildings.filter((b) => b.ownerId === me.id && !b.built).length;
        const researchBldgs = snapshot.buildings.filter(
          (b) => b.ownerId === me.id && b.built && (b.type === 'university' || b.type === 'library'),
        );
        const scholarsNeeded = snapshot.buildings
          .filter((b) => b.ownerId === me.id && b.built && b.type === 'university')
          .some((b) => b.scholarsAssigned < 7);
        const combatCount = snapshot.units.filter(
          (u) => u.ownerId === me.id && UNITS[u.type].isCombat && !UNITS[u.type].isNaval && !UNITS[u.type].isFlying,
        ).length;
        const airCap = getPlayerAirCapacity(snapshot, me);
        const airFull = airCap.cap > 0 && airCap.used >= airCap.cap;
        const navalCount = snapshot.units.filter((u) => u.ownerId === me.id && UNITS[u.type].isNaval).length;
        const cityCount = snapshot.buildings.filter((b) => b.ownerId === me.id && b.type === 'city' && b.built).length;

        return (
          <div className="pointer-events-auto fixed left-2.5 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5 overflow-visible">
            <button
              onClick={() => setNavExpanded((v) => !v)}
              className="hud-panel hud-btn px-2.5 py-1 rounded-lg text-[10px] font-bold text-stone-300 flex items-center justify-between gap-2 shadow"
              title={navExpanded ? 'Collapse Empire Quick-Nav' : 'Expand Empire Quick-Nav'}
            >
              <span className="uppercase tracking-wider">{navExpanded ? 'Empire' : 'Nav'}</span>
              <span>{navExpanded ? '◀' : '▶'}</span>
            </button>

            {/* 1. Idle Citizens */}
            <button
              onClick={selectIdleCitizen}
              className={`hud-panel hud-btn px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-amber-200 flex items-center justify-between gap-2 whitespace-nowrap shadow-lg ${
                idleCitizens.length > 0 ? 'ring-1 ring-amber-400/60' : ''
              }`}
              title="Cycle citizens (idle first)"
            >
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true">👷</span>
                {navExpanded && <span className="hidden sm:inline">Citizens</span>}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] tabular-nums">
                {idleCitizens.length > 0 ? `${idleCitizens.length} idle` : myCitizens.length}
              </span>
            </button>

            {/* 2. Unfinished / Unbuilt */}
            {unbuiltCount > 0 && (
              <button
                onClick={jumpToUnfinished}
                className="hud-panel hud-btn px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-amber-300 ring-1 ring-amber-400/70 flex items-center justify-between gap-2 whitespace-nowrap shadow-lg"
                title="Cycle unfinished buildings"
              >
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true">⚒</span>
                  {navExpanded && <span className="hidden sm:inline">Unbuilt</span>}
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-amber-500/25 text-amber-200 text-[10px] tabular-nums">
                  {unbuiltCount}
                </span>
              </button>
            )}

            {/* 3. Research / Knowledge (1-click open + [T] hotkey) */}
            <button
              onClick={jumpToResearch}
              className={`hud-panel hud-btn min-h-[38px] px-2.5 py-2 rounded-xl text-[11px] font-bold text-sky-200 flex items-center justify-between gap-2 whitespace-nowrap shadow-lg ${
                scholarsNeeded || techOpen ? 'ring-1 ring-sky-400/70' : ''
              }`}
              title="Open Research & Tech (1 click) [T]"
            >
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true">📜</span>
                {navExpanded && <span className="hidden sm:inline">Research</span>}
              </span>
              <span className="flex items-center gap-1">
                <span className="px-1.5 py-0.5 rounded-md bg-sky-500/20 text-sky-200 text-[10px] tabular-nums">
                  {researchBldgs.length > 0 ? `${me.totalTechsCount}/28` : 'Open'}
                </span>
                <kbd className="hidden sm:inline px-1 rounded bg-stone-900/80 border border-stone-600/70 text-[9px] font-mono text-sky-300">T</kbd>
              </span>
            </button>

            {/* 4. Military (click repeatedly to cycle Infantry / Ranged / Cavalry / Siege / Aircraft / Naval, or tap sub-tabs) */}
            <div className="relative flex flex-col gap-1">
              <button
                onClick={jumpToMilitary}
                onDoubleClick={selectAllArmy}
                className={`hud-panel hud-btn min-h-[38px] px-2.5 py-2 rounded-xl text-[11px] font-bold text-red-200 flex items-center justify-between gap-2 whitespace-nowrap shadow-lg ${
                  milSubOpen ? 'ring-1 ring-red-400/70' : ''
                }`}
                title="Tap repeatedly to cycle Infantry → Ranged → Cavalry → Siege → Aircraft → Naval [M] (double-click: All Army)"
              >
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true">⚔</span>
                  {navExpanded && (
                    <span className="hidden sm:inline">
                      {milSubOpen ? MIL_SUB_LABELS[activeMilSub] : 'Military'}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1">
                  <span className="px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-200 text-[10px] tabular-nums">
                    {combatCount}
                  </span>
                  <kbd className="hidden sm:inline px-1 rounded bg-stone-900/80 border border-stone-600/70 text-[9px] font-mono text-red-300">M</kbd>
                </span>
              </button>
              {milSubOpen && (
                <div className="hud-panel rounded-xl p-1.5 grid grid-cols-2 gap-1 shadow-xl">
                  {MIL_SUB_ORDER.map((sub) => (
                    <button
                      key={sub}
                      onClick={() => focusMilitarySubSection(sub)}
                      className={`min-h-[32px] px-2 py-1 rounded-lg text-[10px] font-bold text-left transition ${
                        activeMilSub === sub
                          ? 'bg-red-500/85 text-white'
                          : 'bg-stone-900/75 text-stone-200 hover:bg-stone-800'
                      }`}
                    >
                      {MIL_SUB_LABELS[sub]}
                    </button>
                  ))}
                  <button
                    onClick={selectAllArmy}
                    className="col-span-2 min-h-[30px] px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-500/40"
                  >
                    All Army ({combatCount})
                  </button>
                </div>
              )}
            </div>

            {/* 5. Air Force */}
            <button
              onClick={jumpToAirForce}
              className={`hud-panel hud-btn px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-between gap-2 whitespace-nowrap shadow-lg ${
                airFull ? 'text-amber-200 ring-1 ring-amber-400/70' : 'text-cyan-200'
              }`}
              title={airFull ? 'Air hangar full — build Airbase or Carrier' : 'Cycle Airbases & Aircraft Carriers'}
            >
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true">✈</span>
                {navExpanded && <span className="hidden sm:inline">Air Force</span>}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] tabular-nums ${
                  airFull ? 'bg-amber-500/25 text-amber-200' : 'bg-cyan-500/20 text-cyan-200'
                }`}
              >
                {airCap.used}/{airCap.cap}
              </span>
            </button>

            {/* 6. Navy */}
            <button
              onClick={jumpToNavy}
              className="hud-panel hud-btn px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-blue-200 flex items-center justify-between gap-2 whitespace-nowrap shadow-lg"
              title="Cycle Docks & naval fleets"
            >
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true">⚓</span>
                {navExpanded && <span className="hidden sm:inline">Navy</span>}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-blue-500/20 text-blue-200 text-[10px] tabular-nums">
                {navalCount}
              </span>
            </button>

            {/* 7. Cities / Economy */}
            <button
              onClick={jumpToCitiesEconomy}
              className="hud-panel hud-btn px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-emerald-200 flex items-center justify-between gap-2 whitespace-nowrap shadow-lg"
              title="Cycle Cities & Markets"
            >
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true">🏛</span>
                {navExpanded && <span className="hidden sm:inline">Cities</span>}
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 text-[10px] tabular-nums">
                {cityCount}
              </span>
            </button>
          </div>
        );
      })()}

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

      {/* Active Control Groups Strip */}
      {Object.keys(controlGroups).length > 0 && (
        <div className="pointer-events-auto fixed bottom-2.5 left-1/2 -translate-x-1/2 sm:left-[184px] sm:translate-x-0 sm:bottom-[104px] z-20 flex items-center gap-1">
          {Object.keys(controlGroups)
            .map(Number)
            .sort((a, b) => a - b)
            .map((num) => (
              <button
                key={num}
                onClick={() => recallControlGroup(num)}
                title={`Control Group ${num} (press ${num} to select, double-tap to center)`}
                className="hud-panel hud-btn min-w-[28px] h-7 px-1.5 rounded-lg text-[10px] font-mono font-bold text-amber-200"
              >
                {num}
              </button>
            ))}
        </div>
      )}

      {/* Bottom-Center/Right Context Command Tray */}
      <CommandTray
        me={me}
        snapshot={snapshot}
        selectedUnitIds={selectedUnitIds}
        selectedBuildingId={selectedBuildingId}
        activeBuildMode={activeBuildMode}
        buildTab={buildTab}
        onChangeBuildTab={setBuildTab}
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
      {helpOpen && <HotkeyHelp onClose={() => setHelpOpen(false)} />}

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
