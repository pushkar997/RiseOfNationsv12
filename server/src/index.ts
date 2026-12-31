import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  NATION_LIST,
  RECONNECT_WINDOW_MS,
  TICK_DT,
  TICK_RATE_HZ,
  normalizeBotDifficulty,
} from '../../shared/gameData.js';
import type {
  ClientMessage,
  LobbyPlayer,
  LobbySettings,
  LobbyState,
  NationId,
  ServerMessage,
} from '../../shared/types.js';
import { runBotAI } from './ai.js';
import { GameSimulation } from './simulation.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function getLanIps(): string[] {
  const ips: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] ?? []) {
      if (info.family === 'IPv4' && !info.internal) ips.push(info.address);
    }
  }
  return ips;
}

interface ClientSession {
  ws: WebSocket;
  playerId: string;
  roomCode: string;
  reconnectToken: string;
}

interface Room {
  code: string;
  hostId: string;
  phase: 'lobby' | 'playing' | 'ended';
  settings: LobbySettings;
  players: LobbyPlayer[];
  tokens: Map<string, string>; // reconnectToken -> playerId
  sockets: Map<string, WebSocket>; // playerId -> ws
  disconnectTimers: Map<string, NodeJS.Timeout>;
  sim: GameSimulation | null;
  tickInterval: NodeJS.Timeout | null;
}

const rooms = new Map<string, Room>();
const sessions = new WeakMap<WebSocket, ClientSession>();

function send(ws: WebSocket | undefined, msg: ServerMessage) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(msg));
}

function broadcast(room: Room, msg: ServerMessage) {
  const payload = JSON.stringify(msg);
  for (const ws of room.sockets.values()) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

function getLobbyState(room: Room): LobbyState {
  return {
    roomCode: room.code,
    phase: room.phase,
    settings: room.settings,
    players: room.players,
    hostId: room.hostId,
  };
}

function uniqueCode(): string {
  let c = generateRoomCode();
  while (rooms.has(c)) c = generateRoomCode();
  return c;
}

function pickFreeNation(room: Room, preferred?: NationId, excludePlayerId?: string): NationId {
  const used = new Set(
    room.players.filter((p) => p.id !== excludePlayerId).map((p) => p.nation),
  );
  if (preferred && NATION_LIST.includes(preferred) && !used.has(preferred)) {
    return preferred;
  }
  const free = NATION_LIST.filter((n) => !used.has(n));
  if (free.length > 0) {
    return free[Math.floor(Math.random() * free.length)];
  }
  return NATION_LIST[0];
}

function nextSlotIndex(room: Room): number {
  const used = new Set(room.players.map((p) => p.slotIndex));
  for (let i = 0; i < 4; i++) {
    if (!used.has(i)) return i;
  }
  return room.players.length;
}

function cleanupRoomIfEmpty(room: Room) {
  const hasConnectedHuman = room.players.some((p) => !p.isBot && p.connected);
  if (!hasConnectedHuman) {
    // Keep alive during reconnect window if playing
    if (room.phase === 'playing') {
      setTimeout(() => {
        const stillEmpty = !room.players.some((p) => !p.isBot && p.connected);
        if (stillEmpty) destroyRoom(room.code);
      }, RECONNECT_WINDOW_MS + 5000);
    } else {
      destroyRoom(room.code);
    }
  }
}

function destroyRoom(code: string) {
  const room = rooms.get(code);
  if (!room) return;
  if (room.tickInterval) clearInterval(room.tickInterval);
  for (const t of room.disconnectTimers.values()) clearTimeout(t);
  rooms.delete(code);
}

function startGameInRoom(room: Room) {
  if (room.phase !== 'lobby') return;
  // Need at least 2 players (auto-add 1 AI bot if host is solo!)
  if (room.players.length < 2) {
    const botId = `bot_${crypto.randomBytes(3).toString('hex')}`;
    const used = new Set(room.players.map((p) => p.nation));
    const nation = NATION_LIST.find((n) => !used.has(n)) ?? 'kaldor';
    room.players.push({
      id: botId,
      name: `AI ${nation.charAt(0).toUpperCase() + nation.slice(1)}`,
      nation,
      isBot: true,
      isHost: false,
      ready: true,
      connected: true,
      slotIndex: nextSlotIndex(room),
    });
  }

  room.phase = 'playing';
  room.sim = new GameSimulation(
    room.code,
    room.settings,
    room.players.map((p) => ({
      id: p.id,
      name: p.name,
      nation: p.nation,
      isBot: p.isBot,
      connected: p.connected,
      slotIndex: p.slotIndex,
      botDifficulty: p.isBot ? normalizeBotDifficulty(room.settings.botDifficulty) : undefined,
    })),
  );

  const fullSnap = room.sim.getSnapshot(true);
  for (const [pid, ws] of room.sockets.entries()) {
    send(ws, {
      type: 'game_start',
      mapData: room.sim.mapData,
      snapshot: room.sim.filterSnapshotForPlayer(fullSnap, pid),
    });
  }

  room.tickInterval = setInterval(() => {
    if (!room.sim) return;
    runBotAI(room.sim);
    room.sim.step(TICK_DT);
    const snap = room.sim.getSnapshot(false);
    if (snap.phase === 'ended' && room.phase === 'playing') {
      room.phase = 'ended';
    }
    for (const [pid, ws] of room.sockets.entries()) {
      send(ws, { type: 'snapshot', snapshot: room.sim.filterSnapshotForPlayer(snap, pid) });
    }
    if (room.phase === 'ended' && room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
    }
  }, 1000 / TICK_RATE_HZ);
}

function handleMessage(ws: WebSocket, raw: string) {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(raw) as ClientMessage;
  } catch {
    return;
  }

  if (msg.type === 'ping') {
    send(ws, { type: 'pong', ts: msg.ts });
    return;
  }

  if (msg.type === 'create_room') {
    const code = uniqueCode();
    const playerId = `p_${crypto.randomBytes(4).toString('hex')}`;
    const reconnectToken = crypto.randomBytes(12).toString('hex');
    const settings: LobbySettings = {
      mapId: msg.settings?.mapId ?? 'river_crossing',
      pacing: msg.settings?.pacing ?? 'standard',
      wonderVictory: msg.settings?.wonderVictory ?? true,
      maxPlayers: msg.settings?.maxPlayers ?? 4,
      botDifficulty: normalizeBotDifficulty(msg.settings?.botDifficulty),
    };
    const host: LobbyPlayer = {
      id: playerId,
      name: (msg.name || 'Player 1').slice(0, 18),
      nation: NATION_LIST.includes(msg.nation) ? msg.nation : 'aurelia',
      isBot: false,
      isHost: true,
      ready: true,
      connected: true,
      slotIndex: 0,
    };
    const room: Room = {
      code,
      hostId: playerId,
      phase: 'lobby',
      settings,
      players: [host],
      tokens: new Map([[reconnectToken, playerId]]),
      sockets: new Map([[playerId, ws]]),
      disconnectTimers: new Map(),
      sim: null,
      tickInterval: null,
    };
    rooms.set(code, room);
    sessions.set(ws, { ws, playerId, roomCode: code, reconnectToken });
    send(ws, { type: 'welcome', playerId, reconnectToken, roomCode: code });
    send(ws, { type: 'lobby_state', lobby: getLobbyState(room) });
    return;
  }

  if (msg.type === 'join_room') {
    const code = (msg.roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      send(ws, { type: 'error', message: `Room "${code}" not found` });
      return;
    }

    // Attempt reconnect
    if (msg.reconnectToken && room.tokens.has(msg.reconnectToken)) {
      const playerId = room.tokens.get(msg.reconnectToken)!;
      const lp = room.players.find((p) => p.id === playerId);
      if (lp) {
        const timer = room.disconnectTimers.get(playerId);
        if (timer) {
          clearTimeout(timer);
          room.disconnectTimers.delete(playerId);
        }
        lp.connected = true;
        room.sockets.set(playerId, ws);
        if (room.sim) {
          const sp = room.sim.players.get(playerId);
          if (sp) {
            sp.connected = true;
            sp.disconnectedAt = undefined;
          }
        }
        sessions.set(ws, { ws, playerId, roomCode: code, reconnectToken: msg.reconnectToken });
        send(ws, { type: 'welcome', playerId, reconnectToken: msg.reconnectToken, roomCode: code });
        if (room.phase === 'lobby') {
          broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
        } else if (room.sim) {
          send(ws, { type: 'game_start', mapData: room.sim.mapData, snapshot: room.sim.getSnapshot(true, { preserveQueues: true, viewerId: playerId }) });
        }
        return;
      }
    }

    if (room.phase !== 'lobby') {
      send(ws, { type: 'error', message: 'Game already in progress' });
      return;
    }
    if (room.players.length >= room.settings.maxPlayers) {
      send(ws, { type: 'error', message: 'Room is full' });
      return;
    }

    const playerId = `p_${crypto.randomBytes(4).toString('hex')}`;
    const reconnectToken = crypto.randomBytes(12).toString('hex');
    const player: LobbyPlayer = {
      id: playerId,
      name: (msg.name || `Player ${room.players.length + 1}`).slice(0, 18),
      nation: pickFreeNation(room, msg.nation),
      isBot: false,
      isHost: false,
      ready: true,
      connected: true,
      slotIndex: nextSlotIndex(room),
    };
    room.players.push(player);
    room.tokens.set(reconnectToken, playerId);
    room.sockets.set(playerId, ws);
    sessions.set(ws, { ws, playerId, roomCode: code, reconnectToken });
    send(ws, { type: 'welcome', playerId, reconnectToken, roomCode: code });
    broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
    return;
  }

  const sess = sessions.get(ws);
  if (!sess) return;
  const room = rooms.get(sess.roomCode);
  if (!room) return;

  if (msg.type === 'leave_room') {
    handleDisconnect(ws, true);
    return;
  }

  if (msg.type === 'lobby_update_player' && room.phase === 'lobby') {
    const lp = room.players.find((p) => p.id === sess.playerId);
    if (!lp) return;
    if (msg.nation && NATION_LIST.includes(msg.nation)) {
      lp.nation = pickFreeNation(room, msg.nation, lp.id);
    }
    if (typeof msg.ready === 'boolean') lp.ready = msg.ready;
    if (msg.name) lp.name = msg.name.slice(0, 18);
    broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
    return;
  }

  if (msg.type === 'lobby_update_settings' && room.phase === 'lobby' && sess.playerId === room.hostId) {
    if (msg.settings.mapId === 'river_crossing' || msg.settings.mapId === 'open_plains') {
      room.settings.mapId = msg.settings.mapId;
    }
    if (msg.settings.pacing === 'standard' || msg.settings.pacing === 'blitz') {
      room.settings.pacing = msg.settings.pacing;
    }
    if (typeof msg.settings.wonderVictory === 'boolean') {
      room.settings.wonderVictory = msg.settings.wonderVictory;
    }
    if (msg.settings.maxPlayers && [2, 3, 4].includes(msg.settings.maxPlayers)) {
      room.settings.maxPlayers = msg.settings.maxPlayers;
    }
    if (msg.settings.botDifficulty !== undefined) {
      room.settings.botDifficulty = normalizeBotDifficulty(msg.settings.botDifficulty);
    }
    broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
    return;
  }

  if (msg.type === 'lobby_add_bot' && room.phase === 'lobby' && sess.playerId === room.hostId) {
    if (room.players.length >= room.settings.maxPlayers) return;
    const nation = pickFreeNation(room);
    const botId = `bot_${crypto.randomBytes(3).toString('hex')}`;
    room.players.push({
      id: botId,
      name: `AI ${nation.charAt(0).toUpperCase() + nation.slice(1)}`,
      nation,
      isBot: true,
      isHost: false,
      ready: true,
      connected: true,
      slotIndex: nextSlotIndex(room),
    });
    broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
    return;
  }

  if (msg.type === 'lobby_remove_bot' && room.phase === 'lobby' && sess.playerId === room.hostId) {
    room.players = room.players.filter((p) => !(p.id === msg.botId && p.isBot));
    broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
    return;
  }

  if (msg.type === 'start_game' && room.phase === 'lobby' && sess.playerId === room.hostId) {
    startGameInRoom(room);
    return;
  }

  if (msg.type === 'request_full_sync' && room.sim) {
    send(ws, { type: 'snapshot', snapshot: room.sim.getSnapshot(true, { preserveQueues: true, viewerId: sess.playerId }), full: true });
    return;
  }

  // Forward gameplay intent to authoritative simulation
  if (room.sim && msg.type.startsWith('cmd_')) {
    const err = room.sim.handleCommand(sess.playerId, msg);
    if (err) send(ws, { type: 'error', message: err });
  }
}

function handleDisconnect(ws: WebSocket, permanent = false) {
  const sess = sessions.get(ws);
  if (!sess) return;
  const room = rooms.get(sess.roomCode);
  if (!room) return;
  room.sockets.delete(sess.playerId);
  const lp = room.players.find((p) => p.id === sess.playerId);
  if (!lp) return;

  if (room.phase === 'lobby' || permanent) {
    room.players = room.players.filter((p) => p.id !== sess.playerId);
    if (room.hostId === sess.playerId) {
      const nextHost = room.players.find((p) => !p.isBot);
      if (nextHost) {
        room.hostId = nextHost.id;
        nextHost.isHost = true;
      }
    }
    if (room.phase === 'lobby') {
      broadcast(room, { type: 'lobby_state', lobby: getLobbyState(room) });
    }
    cleanupRoomIfEmpty(room);
    return;
  }

  // Graceful 60s reconnect window
  lp.connected = false;
  if (room.sim) {
    const sp = room.sim.players.get(sess.playerId);
    if (sp) {
      sp.connected = false;
      sp.disconnectedAt = Date.now();
    }
  }
  const t = setTimeout(() => {
    room.disconnectTimers.delete(sess.playerId);
    if (!lp.connected) {
      cleanupRoomIfEmpty(room);
    }
  }, RECONNECT_WINDOW_MS);
  room.disconnectTimers.set(sess.playerId, t);
}

// ===== HTTP Server (Health + Static Client Prod Build) =====
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistCandidates = [
  path.resolve(__dirname, '../../../client/dist'),
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
];
const clientDist = clientDistCandidates.find((d) => fs.existsSync(d)) ?? null;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

const httpServer = http.createServer((req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0];
  if (urlPath === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) }));
    return;
  }
  if (urlPath === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ lanIps: getLanIps(), port: PORT, tickRateHz: TICK_RATE_HZ }));
    return;
  }

  if (clientDist) {
    let filePath = path.join(clientDist, urlPath === '/' ? 'index.html' : urlPath);
    if (!filePath.startsWith(clientDist) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(clientDist, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const cacheControl =
      ext === '.html'
        ? 'no-cache'
        : ['.webp', '.ogg', '.mp3', '.wav', '.png', '.jpg', '.jpeg', '.svg', '.woff2', '.ico'].includes(ext)
          ? 'public, max-age=604800'
          : 'public, max-age=86400';
    res.writeHead(200, {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': cacheControl,
    });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Epochs of Dominion Authoritative Server running. Connect via WebSocket /ws');
});

const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    handleMessage(ws, data.toString());
  });
  ws.on('close', () => {
    handleDisconnect(ws, false);
  });
  ws.on('error', () => {
    handleDisconnect(ws, false);
  });
});

httpServer.listen(PORT, HOST, () => {
  const ips = getLanIps();
  console.log(`\n[Epochs of Dominion Server] Listening on http://${HOST}:${PORT} (WS: /ws, ${TICK_RATE_HZ} Hz)`);
  if (ips.length > 0) {
    console.log(`  LAN endpoint: http://${ips[0]}:${PORT}`);
  }
});

export { httpServer, wss };
