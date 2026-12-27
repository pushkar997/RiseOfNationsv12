import { useEffect, useRef, useState } from 'react';
import { MAP_HEIGHT, MAP_WIDTH, RARE_RESOURCE_INFO, TILE_PX } from '../../../shared/gameData';
import type { GameSnapshot, MapData } from '../../../shared/types';
import type { GameRenderer } from '../game/Renderer';

interface MinimapProps {
  mapData: MapData | null;
  snapshot: GameSnapshot | null;
  renderer: GameRenderer | null;
}

const MW = 160;
const MH = 110;

export function Minimap({ mapData, snapshot, renderer }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mapData || !snapshot || collapsed) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mapW = mapData.width || MAP_WIDTH;
    const mapH = mapData.height || MAP_HEIGHT;
    const tw = MW / mapW;
    const th = MH / mapH;

    // Terrain
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const t = mapData.tiles[y * mapW + x];
        if (t === 'water') ctx.fillStyle = '#1d5d8f';
        else if (t === 'bridge') ctx.fillStyle = '#b9afa0';
        else if (t === 'forest') ctx.fillStyle = '#2d5a34';
        else if (t === 'mountain') ctx.fillStyle = '#787e88';
        else if (t === 'oil_patch') ctx.fillStyle = '#1b1d24';
        else if (t === 'plateau') ctx.fillStyle = '#8b9c56';
        else ctx.fillStyle = '#5c7f48';
        ctx.fillRect(x * tw, y * th, Math.ceil(tw), Math.ceil(th));
      }
    }

    // Territory tints
    const pColor = new Map(snapshot.players.map((p) => [p.id, p.color]));
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const owner = snapshot.territory[y * mapW + x];
        if (!owner) continue;
        const c = pColor.get(owner);
        if (!c) continue;
        ctx.save();
        ctx.globalAlpha = 0.36;
        ctx.fillStyle = c;
        ctx.fillRect(x * tw, y * th, Math.ceil(tw), Math.ceil(th));
        ctx.restore();
      }
    }

    const myId = renderer?.getMyPlayerId() ?? null;
    const me = myId ? snapshot.players.find((p) => p.id === myId) : undefined;
    const friendlyIds = new Set<string>(myId ? [myId, ...(me?.allies ?? [])] : []);

    // Rare Resource diamond pips
    if (snapshot.rareResources) {
      for (const site of snapshot.rareResources) {
        const rx = (site.x + 0.5) * tw;
        const ry = (site.y + 0.5) * th;
        const info = RARE_RESOURCE_INFO[site.kind];
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = info?.color ?? '#67e8f9';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 0.8;
        ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
        ctx.strokeRect(-1.8, -1.8, 3.6, 3.6);
        ctx.restore();
      }
    }

    // Water Resources (Fish/Whale = cyan, Offshore Oil = amber)
    if (snapshot.waterResources) {
      for (const wn of snapshot.waterResources) {
        const wx = (wn.x + 0.5) * tw;
        const wy = (wn.y + 0.5) * th;
        ctx.fillStyle = wn.kind === 'oil' ? '#f59e0b' : wn.kind === 'whale' ? '#7dd3fc' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(wx, wy, wn.kind === 'oil' ? 2.1 : 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Ancient Ruins (soft gold squares when unclaimed)
    if (snapshot.ancientRuins) {
      for (const ruin of snapshot.ancientRuins) {
        if (ruin.claimed) continue;
        const rx = (ruin.x + 0.5) * tw;
        const ry = (ruin.y + 0.5) * th;
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 0.7;
        ctx.fillRect(rx - 1.8, ry - 1.8, 3.6, 3.6);
        ctx.strokeRect(rx - 1.8, ry - 1.8, 3.6, 3.6);
      }
    }

    // Buildings (Cities larger squares; enemy buildings require explored fog)
    for (const b of snapshot.buildings) {
      const isFriendly = !myId || friendlyIds.has(b.ownerId);
      if (!isFriendly && renderer && !renderer.isTileExplored(b.tx + b.size * 0.5, b.ty + b.size * 0.5)) continue;
      ctx.fillStyle = pColor.get(b.ownerId) ?? '#fff';
      const sz = b.type === 'city' ? 6 : 3;
      ctx.fillRect(b.tx * tw, b.ty * th, sz, sz);
      if (b.type === 'city') {
        ctx.strokeStyle = b.isCapital ? '#fde047' : '#fff';
        ctx.lineWidth = 1;
        ctx.strokeRect(b.tx * tw, b.ty * th, sz, sz);
      }
    }

    // Unit dots (enemy units only shown inside live vision and never if stealthed)
    for (const u of snapshot.units) {
      const isFriendly = !myId || friendlyIds.has(u.ownerId);
      if (!isFriendly && (u.stealthed || (renderer && !renderer.isTileVisible(u.x, u.y)))) continue;
      ctx.fillStyle = pColor.get(u.ownerId) ?? '#fff';
      ctx.fillRect(u.x * tw - 1, u.y * th - 1, 2.2, 2.2);
    }

    // Camera viewport rect
    if (renderer) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const worldW = mapW * TILE_PX;
      const worldH = mapH * TILE_PX;
      const halfW = vw / (2 * renderer.camera.zoom);
      const halfH = vh / (2 * renderer.camera.zoom);
      const rx = ((renderer.camera.x - halfW) / worldW) * MW;
      const ry = ((renderer.camera.y - halfH) / worldH) * MH;
      const rw = ((halfW * 2) / worldW) * MW;
      const rh = ((halfH * 2) / worldH) * MH;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx, ry, rw, rh);
    }
  }, [mapData, snapshot, renderer, collapsed]);

  const jumpCamera = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !renderer || !mapData) return;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    renderer.camera.x = nx * (mapData.width || MAP_WIDTH) * TILE_PX;
    renderer.camera.y = ny * (mapData.height || MAP_HEIGHT) * TILE_PX;
    renderer.clampCamera();
  };

  return (
    <div className="pointer-events-auto fixed bottom-2.5 left-2.5 z-20 flex flex-col items-start gap-1">
      {collapsed ? (
        <button
          onClick={() => setCollapsed(false)}
          className="hud-panel rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-amber-200"
        >
          Map ▴
        </button>
      ) : (
        <div className="hud-panel rounded-xl p-1.5 flex flex-col gap-1">
          <div className="flex items-center justify-between px-1">
            <span className="text-[9px] uppercase tracking-wider text-stone-400">Minimap</span>
            <button onClick={() => setCollapsed(true)} className="text-[10px] text-stone-400 hover:text-stone-100">▾</button>
          </div>
          <canvas
            ref={canvasRef}
            width={MW}
            height={MH}
            onPointerDown={(e) => {
              draggingRef.current = true;
              jumpCamera(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) jumpCamera(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            onPointerLeave={() => {
              draggingRef.current = false;
            }}
            className="rounded-lg border border-stone-700/80 cursor-crosshair w-[140px] h-[96px] sm:w-[160px] sm:h-[110px]"
          />
        </div>
      )}
    </div>
  );
}
