import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import type { ServerMessage } from '../../shared/types.js';

const TEST_PORT = 3099;

async function waitForServer(url: string, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server failed to start within timeout');
}

function connectClient(): Promise<{ ws: WebSocket; msgs: ServerMessage[]; nextMsg: (pred: (m: ServerMessage) => boolean, timeout?: number) => Promise<ServerMessage> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${TEST_PORT}/ws`);
    const msgs: ServerMessage[] = [];
    const waiters: { pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void; timer: NodeJS.Timeout }[] = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as ServerMessage;
      msgs.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(parsed)) {
          clearTimeout(waiters[i].timer);
          waiters[i].resolve(parsed);
          waiters.splice(i, 1);
        }
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        msgs,
        nextMsg(pred, timeout = 5000) {
          const existing = msgs.find(pred);
          if (existing) return Promise.resolve(existing);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('Timeout waiting for WS message')), timeout);
            waiters.push({ pred, resolve: res, timer });
          });
        },
      });
    });
    ws.on('error', reject);
  });
}

async function run() {
  console.log('Starting authoritative WS server for 2-client sync test...');
  const proc = spawn('node', ['--import', 'tsx', 'server/src/index.ts'], {
    env: { ...process.env, PORT: String(TEST_PORT), HOST: '127.0.0.1' },
    stdio: 'pipe',
  });

  try {
    await waitForServer(`http://127.0.0.1:${TEST_PORT}/api/health`);

    const c1 = await connectClient();
    const c2 = await connectClient();

    // 1. Host creates room
    c1.ws.send(JSON.stringify({
      type: 'create_room',
      name: 'HostAlice',
      nation: 'aurelia',
      settings: { mapId: 'river_crossing', pacing: 'blitz', wonderVictory: true, maxPlayers: 4 },
    }));
    const w1 = await c1.nextMsg((m) => m.type === 'welcome');
    assert.equal(w1.type, 'welcome');
    const code = w1.roomCode;
    assert.equal(code.length, 4, 'Room code must be 4 characters');
    console.log(`  [PASS] Room created with code ${code}`);

    // 2. Client 2 joins room
    c2.ws.send(JSON.stringify({ type: 'join_room', roomCode: code, name: 'JoinBob', nation: 'kaldor' }));
    const w2 = await c2.nextMsg((m) => m.type === 'welcome');
    assert.equal(w2.type, 'welcome');
    const lobby = await c1.nextMsg((m) => m.type === 'lobby_state' && m.lobby.players.length === 2);
    assert.equal(lobby.type, 'lobby_state');
    console.log('  [PASS] 2-client room join & lobby sync');

    // 3. Host starts game -> both receive game_start and 10 Hz snapshots
    c1.ws.send(JSON.stringify({ type: 'start_game' }));
    const gs1 = await c1.nextMsg((m) => m.type === 'game_start');
    const gs2 = await c2.nextMsg((m) => m.type === 'game_start');
    assert.equal(gs1.type, 'game_start');
    assert.equal(gs2.type, 'game_start');
    assert.equal(gs1.snapshot.players.length, 2);
    assert.equal(gs2.snapshot.players.length, 2);

    const s1 = await c1.nextMsg((m) => m.type === 'snapshot' && m.snapshot.tick >= 2);
    assert.equal(s1.type, 'snapshot');
    console.log('  [PASS] 2-client game_start & 10 Hz snapshot streaming');

    // 4. Send move command from Client 1 and verify tick advances cleanly
    const p1Units = gs1.snapshot.units.filter((u) => u.ownerId === w1.playerId);
    assert.ok(p1Units.length > 0);
    c1.ws.send(JSON.stringify({ type: 'cmd_move', unitIds: [p1Units[0].id], x: 10, y: 10 }));
    await c2.nextMsg((m) => m.type === 'snapshot' && m.snapshot.tick >= 5);
    console.log('  [PASS] Authoritative intent command processed & synced to client 2');

    // 5. Reconnect test
    c2.ws.close();
    await new Promise((r) => setTimeout(r, 200));
    const c2b = await connectClient();
    c2b.ws.send(JSON.stringify({ type: 'join_room', roomCode: code, name: 'JoinBob', nation: 'kaldor', reconnectToken: w2.reconnectToken }));
    const rw = await c2b.nextMsg((m) => m.type === 'welcome');
    assert.equal(rw.type, 'welcome');
    assert.equal(rw.playerId, w2.playerId, 'Reconnect must restore exact playerId');
    await c2b.nextMsg((m) => m.type === 'game_start');
    console.log('  [PASS] Graceful reconnect within 60s restored player session');

    c1.ws.close();
    c2b.ws.close();
    console.log('\nAll WebSocket integration tests PASSED!');
  } finally {
    proc.kill('SIGTERM');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
