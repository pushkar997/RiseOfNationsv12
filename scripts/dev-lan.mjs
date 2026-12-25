import { spawn } from 'node:child_process';
import os from 'node:os';

function getLanIp() {
  const ifaces = os.networkInterfaces();
  const preferred = ['en0', 'en1', 'wlan0', 'eth0'];
  const candidates = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] ?? []) {
      if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        candidates.push({ name, address: info.address });
      }
    }
  }
  for (const pref of preferred) {
    const hit = candidates.find((c) => c.name === pref);
    if (hit) return hit.address;
  }
  return candidates[0]?.address ?? '127.0.0.1';
}

const ip = getLanIp();
const lanUrl = `http://${ip}:5173`;
const localUrl = `http://localhost:5173`;

console.log('\n==========================================================');
console.log('  Epochs of Dominion — Local Wi-Fi Multiplayer Launcher');
console.log('==========================================================');
console.log(`  Desktop URL : ${localUrl}`);
console.log(`  Tablet URL  : ${lanUrl}`);
console.log('  Server WS   : ws://0.0.0.0:3001/ws (proxied by Vite)');
console.log('==========================================================\n');

try {
  const qr = await import('qrcode-terminal');
  qr.default.generate(lanUrl, { small: true });
  console.log(`Scan QR code on Android / iOS tablet to join!\n`);
} catch {
  console.log(`(Tip: Open ${lanUrl} directly on your tablet browser on the same Wi-Fi.)\n`);
}

const server = spawn('npm', ['run', 'dev', '--workspace=server'], {
  stdio: 'inherit',
  shell: true,
});

const client = spawn('npm', ['run', 'dev', '--workspace=client'], {
  stdio: 'inherit',
  shell: true,
});

const cleanup = () => {
  server.kill('SIGTERM');
  client.kill('SIGTERM');
  process.exit(0);
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
