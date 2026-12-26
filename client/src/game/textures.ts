import { TILE_PX } from '../../../shared/gameData';
import type { AgeIndex, BuildingState, MapData, TerrainType, UnitState } from '../../../shared/types';
import type { GameAssets, LoadedSprite } from './assets';

const AIRBASE_DASH = [8, 6];

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export interface TerrainFeature {
  type: 'forest' | 'mountain' | 'oil_patch';
  tx: number;
  ty: number;
  bottomY: number;
}

export function createTerrainFeatures(map: MapData): TerrainFeature[] {
  const features: TerrainFeature[] = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const type = map.tiles[y * map.width + x];
      if (type === 'forest' || type === 'mountain' || type === 'oil_patch') {
        features.push({ type, tx: x, ty: y, bottomY: (y + 1) * TILE_PX });
      }
    }
  }
  return features;
}

export function buildTerrainCanvas(map: MapData, assets?: GameAssets): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = map.width * TILE_PX;
  canvas.height = map.height * TILE_PX;
  const ctx = canvas.getContext('2d')!;

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const type = map.tiles[y * map.width + x];
      const baseType: TerrainType = type === 'forest' || type === 'mountain' || type === 'oil_patch' ? 'grass' : type;
      const px = x * TILE_PX;
      const py = y * TILE_PX;
      const r = hash2d(x, y);
      const sprite = assets?.getTerrain(baseType);
      if (sprite) {
        ctx.drawImage(sprite.image, px, py, TILE_PX, TILE_PX);
      } else if (baseType === 'water') {
        const water = ctx.createLinearGradient(px, py, px + TILE_PX, py + TILE_PX);
        water.addColorStop(0, '#246c97');
        water.addColorStop(0.55, '#1b5a83');
        water.addColorStop(1, '#16496e');
        ctx.fillStyle = water;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        ctx.strokeStyle = 'rgba(164, 218, 245, 0.18)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px + 6 + r * 8, py + 14 + r * 10);
        ctx.quadraticCurveTo(px + 24, py + 10 + r * 8, px + 40, py + 16 + r * 10);
        ctx.stroke();
      } else if (baseType === 'bridge') {
        ctx.fillStyle = '#1b5780';
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        ctx.fillStyle = '#9c9284';
        ctx.fillRect(px, py + 4, TILE_PX, TILE_PX - 8);
        ctx.strokeStyle = 'rgba(55, 47, 38, 0.3)';
        ctx.lineWidth = 1;
        for (let bx = 8; bx < TILE_PX; bx += 12) {
          ctx.beginPath();
          ctx.moveTo(px + bx, py + 4);
          ctx.lineTo(px + bx, py + TILE_PX - 4);
          ctx.stroke();
        }
        ctx.fillStyle = '#b9afa0';
        ctx.fillRect(px, py + 2, TILE_PX, 5);
        ctx.fillRect(px, py + TILE_PX - 7, TILE_PX, 5);
      } else if (baseType === 'plateau') {
        const shade = Math.round((r - 0.5) * 14);
        ctx.fillStyle = `rgb(${128 + shade}, ${148 + shade}, ${84 + shade})`;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
      } else {
        const shade = Math.round((r - 0.5) * 16);
        ctx.fillStyle = `rgb(${92 + shade}, ${128 + shade}, ${72 + shade})`;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        if (r > 0.35) {
          ctx.fillStyle = 'rgba(130, 170, 96, 0.23)';
          ctx.beginPath();
          ctx.arc(px + 10 + r * 28, py + 12 + ((r * 7) % 1) * 24, 3 + r * 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (type !== 'water' && type !== 'bridge') {
        if (isTile(map, x - 1, y, 'water')) paintSoftEdge(ctx, px, py, TILE_PX, 'left', 'rgba(199, 183, 141, 0.42)');
        if (isTile(map, x + 1, y, 'water')) paintSoftEdge(ctx, px, py, TILE_PX, 'right', 'rgba(199, 183, 141, 0.42)');
        if (isTile(map, x, y - 1, 'water')) paintSoftEdge(ctx, px, py, TILE_PX, 'top', 'rgba(199, 183, 141, 0.38)');
        if (isTile(map, x, y + 1, 'water')) paintSoftEdge(ctx, px, py, TILE_PX, 'bottom', 'rgba(199, 183, 141, 0.38)');
        if (type !== 'forest') {
          if (isTile(map, x - 1, y, 'forest')) paintSoftEdge(ctx, px, py, TILE_PX, 'left', 'rgba(31, 65, 35, 0.22)');
          if (isTile(map, x + 1, y, 'forest')) paintSoftEdge(ctx, px, py, TILE_PX, 'right', 'rgba(31, 65, 35, 0.22)');
          if (isTile(map, x, y - 1, 'forest')) paintSoftEdge(ctx, px, py, TILE_PX, 'top', 'rgba(31, 65, 35, 0.22)');
          if (isTile(map, x, y + 1, 'forest')) paintSoftEdge(ctx, px, py, TILE_PX, 'bottom', 'rgba(31, 65, 35, 0.22)');
        }
      }
    }
  }

  // Organic multi-scale meadow patches (breaks up tile repetition so grass looks natural)
  ctx.save();
  const patchCount = Math.round((map.width * map.height) * 0.22);
  for (let i = 0; i < patchCount; i++) {
    const rx = hash2d(i * 13 + 3, i * 7 + 11) * canvas.width;
    const ry = hash2d(i * 19 + 5, i * 11 + 17) * canvas.height;
    const tx = Math.floor(rx / TILE_PX);
    const ty = Math.floor(ry / TILE_PX);
    if (tx < 0 || tx >= map.width || ty < 0 || ty >= map.height) continue;
    const t = map.tiles[ty * map.width + tx];
    if (t === 'water' || t === 'bridge') continue;
    const rad = TILE_PX * (0.9 + hash2d(i, 99) * 1.6);
    const tone = i % 3;
    const col =
      tone === 0
        ? 'rgba(84, 128, 52, 0.20)'   // lush darker meadow green
        : tone === 1
          ? 'rgba(136, 168, 76, 0.17)' // warm sunlit grass patch
          : 'rgba(118, 108, 64, 0.14)'; // subtle dry earth/moss patch
    const grad = ctx.createRadialGradient(rx, ry, rad * 0.12, rx, ry, rad);
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(rx, ry, rad, rad * 0.72, (hash2d(i, 41) - 0.5) * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  return canvas;
}

export function drawTerrainFeature(ctx: CanvasRenderingContext2D, feature: TerrainFeature, assets?: GameAssets) {
  const px = feature.tx * TILE_PX;
  const py = feature.ty * TILE_PX;
  const cx = px + TILE_PX * 0.5;
  const cy = py + TILE_PX * 0.5;
  const sprite = assets?.getTerrain(feature.type);
  if (sprite) {
    drawBottomCenteredSprite(ctx, sprite, cx, py + TILE_PX, TILE_PX * 1.65, TILE_PX * 1.55);
    return;
  }
  const r = hash2d(feature.tx + 17, feature.ty + 31);
  if (feature.type === 'forest') {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 7;
    ctx.fillStyle = 'rgba(18, 32, 16, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx + 3, cy + 6, 22, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawCanopy(ctx, cx - 9 + (r - 0.5) * 3, cy - 4, 11, '#2d5a34');
    drawCanopy(ctx, cx + 9 + (r - 0.5) * 3, cy - 2, 10, '#274f2d');
    drawCanopy(ctx, cx, cy + 6, 12, '#356b3d');
  } else if (feature.type === 'mountain') {
    ctx.fillStyle = 'rgba(20, 20, 20, 0.3)';
    ctx.beginPath();
    ctx.ellipse(cx + 3, cy + 12, 22, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6c7078';
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + 14); ctx.lineTo(cx - 4, cy - 18); ctx.lineTo(cx + 22, cy + 14);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4f545c';
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 18); ctx.lineTo(cx + 5, cy + 14); ctx.lineTo(cx + 22, cy + 14);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e6eaf0';
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 18); ctx.lineTo(cx - 10, cy - 6); ctx.lineTo(cx - 3, cy - 8); ctx.lineTo(cx + 2, cy - 5);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(cx - 9, cy + 4, 4, 3); ctx.fillRect(cx + 4, cy + 7, 3, 3);
  } else {
    ctx.fillStyle = '#1b1d24';
    ctx.beginPath(); ctx.ellipse(cx, cy + 2, 17, 11, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0c0d12';
    ctx.beginPath(); ctx.ellipse(cx - 2, cy + 1, 11, 7, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(94, 154, 196, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx - 4, cy - 1, 6, 0.4, 2.2); ctx.stroke();
  }
}

function drawCanopy(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  ctx.fillStyle = '#4e3522'; ctx.fillRect(x - 2, y + 4, 4, 7);
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(120, 185, 108, 0.25)'; ctx.beginPath(); ctx.arc(x - 3, y - 3, radius * 0.52, 0, Math.PI * 2); ctx.fill();
}

function isTile(map: MapData, x: number, y: number, type: TerrainType): boolean {
  return x >= 0 && x < map.width && y >= 0 && y < map.height && map.tiles[y * map.width + x] === type;
}

function paintSoftEdge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tileSize: number,
  edge: 'left' | 'right' | 'top' | 'bottom',
  color: string,
) {
  const spread = 13;
  let gradient: CanvasGradient;
  if (edge === 'left') {
    gradient = ctx.createLinearGradient(x, y, x + spread, y);
    gradient.addColorStop(0, color); gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient; ctx.fillRect(x, y, spread, tileSize);
  } else if (edge === 'right') {
    gradient = ctx.createLinearGradient(x + tileSize, y, x + tileSize - spread, y);
    gradient.addColorStop(0, color); gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient; ctx.fillRect(x + tileSize - spread, y, spread, tileSize);
  } else if (edge === 'top') {
    gradient = ctx.createLinearGradient(x, y, x, y + spread);
    gradient.addColorStop(0, color); gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient; ctx.fillRect(x, y, tileSize, spread);
  } else {
    gradient = ctx.createLinearGradient(x, y + tileSize, x, y + tileSize - spread);
    gradient.addColorStop(0, color); gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient; ctx.fillRect(x, y + tileSize - spread, tileSize, spread);
  }
}

export function drawBuildingSilhouette(
  ctx: CanvasRenderingContext2D,
  b: BuildingState,
  age: AgeIndex,
  color: string,
  px: number,
  py: number,
  pw: number,
  ph: number,
  timeSec: number,
  assets?: GameAssets,
) {
  const cx = px + pw * 0.5;
  const cy = py + ph * 0.5;

  const hasBuildingSprite = b.built && Boolean(assets?.getBuilding(b.type, age));
  if (!hasBuildingSprite) {
    // Ground contact shadow for procedural fallback shapes only
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.beginPath();
    ctx.ellipse(cx + 2, py + ph - 4, pw * 0.44, Math.max(4, ph * 0.11), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Palette shifts across Ages
  const wallColor =
    age >= 6 ? '#cfd6e0' : age >= 5 ? '#9c9288' : age >= 3 ? '#c9b79c' : age >= 1 ? '#d8ccb4' : '#b8966b';
  const roofColor = color;
  const darkTrim = '#2d2620';

  if (!b.built) {
    // Ground foundation plot + rising clipped sprite preview + animated scaffolding
    const pct = Math.max(0.08, Math.min(1, b.buildProgress));
    ctx.save();
    // Foundation pad
    ctx.fillStyle = 'rgba(78, 60, 40, 0.72)';
    ctx.fillRect(px + 3, py + 6, pw - 6, ph - 9);
    ctx.strokeStyle = '#a88a64';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px + 3, py + 6, pw - 6, ph - 9);

    // Rising clipped preview of actual building sprite when available
    const previewSprite = assets?.getBuilding(b.type, age);
    if (previewSprite) {
      const riseH = ph * 1.65 * pct;
      ctx.save();
      ctx.beginPath();
      ctx.rect(px - pw * 0.2, py + ph - riseH, pw * 1.4, riseH);
      ctx.clip();
      ctx.globalAlpha = 0.55 + pct * 0.4;
      drawBottomCenteredSprite(ctx, previewSprite, cx, py + ph, pw * 1.2, ph * 1.9);
      ctx.restore();
    } else {
      ctx.fillStyle = '#7c6548';
      const sh = ph * 0.72 * Math.max(0.2, pct);
      ctx.fillRect(px + 6, py + ph - 6 - sh, pw - 12, sh);
    }

    // Timber scaffolding overlay & cross braces
    const sh = Math.max(14, ph * 0.85 * (1 - pct * 0.35));
    const sy = py + ph - 6 - sh;
    ctx.strokeStyle = '#d4b483';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 5, sy, pw - 10, sh);
    ctx.beginPath();
    ctx.moveTo(px + 5, py + ph - 6);
    ctx.lineTo(px + pw - 5, sy);
    ctx.moveTo(px + pw - 5, py + ph - 6);
    ctx.lineTo(px + 5, sy);
    ctx.stroke();

    // Subtle pulsing amber construction border
    const pulse = 0.35 + Math.sin(timeSec * 6) * 0.2;
    ctx.strokeStyle = `rgba(251, 191, 36, ${pulse})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);
    ctx.restore();
    return;
  }

  const sprite = assets?.getBuilding(b.type, age);
  if (sprite) {
    drawBottomCenteredSprite(ctx, sprite, cx, py + ph, pw * 1.2, ph * 1.9);
    if (b.damageFlash && b.damageFlash > 0) {
      ctx.save();
      ctx.globalAlpha = b.damageFlash * 0.55;
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(px + 4, py + 4, pw - 8, ph - 8);
      ctx.restore();
    }
    return;
  }

  switch (b.type) {
    case 'city': {
      const tier = b.citySize === 'major' ? 3 : b.citySize === 'large' ? 2 : 1;
      // Courtyard base
      ctx.fillStyle = age >= 5 ? '#6e737b' : '#b6a488';
      ctx.fillRect(px + 6, py + 14, pw - 12, ph - 20);
      ctx.strokeStyle = darkTrim;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 6, py + 14, pw - 12, ph - 20);
      // Central keep / citadel / skyscraper depending on age
      if (age >= 6) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(cx - 16, py + 6, 32, ph - 24);
        ctx.fillStyle = roofColor;
        ctx.fillRect(cx - 12, py + 2, 24, 10);
        // Glass windows
        ctx.fillStyle = '#38bdf8';
        for (let wy = 14; wy < ph - 26; wy += 9) {
          ctx.fillRect(cx - 10, py + wy, 6, 4);
          ctx.fillRect(cx + 4, py + wy, 6, 4);
        }
      } else {
        ctx.fillStyle = wallColor;
        ctx.fillRect(cx - 20, cy - 12, 40, 32);
        // Roof
        ctx.fillStyle = roofColor;
        ctx.beginPath();
        ctx.moveTo(cx - 24, cy - 11);
        ctx.lineTo(cx, cy - 28 - tier * 3);
        ctx.lineTo(cx + 24, cy - 11);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = darkTrim;
        ctx.stroke();
      }
      // Side wings scaled by city size
      if (tier >= 2) {
        ctx.fillStyle = wallColor;
        ctx.fillRect(px + 10, cy + 2, 18, 20);
        ctx.fillStyle = roofColor;
        ctx.fillRect(px + 8, cy - 2, 22, 6);
      }
      if (tier >= 3) {
        ctx.fillStyle = wallColor;
        ctx.fillRect(px + pw - 28, cy + 2, 18, 20);
        ctx.fillStyle = roofColor;
        ctx.fillRect(px + pw - 30, cy - 2, 22, 6);
      }
      // Banner / Capital crown
      const wave = Math.sin(timeSec * 4) * 2;
      ctx.strokeStyle = '#3a2d1f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, py + 6);
      ctx.lineTo(cx, py - 10);
      ctx.stroke();
      ctx.fillStyle = b.isCapital ? '#fbbf24' : roofColor;
      ctx.beginPath();
      ctx.moveTo(cx, py - 10);
      ctx.lineTo(cx + 12, py - 6 + wave);
      ctx.lineTo(cx, py - 2);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'farm': {
      ctx.fillStyle = '#6f5130';
      ctx.fillRect(px + 4, py + 12, pw - 8, ph - 16);
      ctx.strokeStyle = '#d4a63a';
      ctx.lineWidth = 2.5;
      for (let ry = 18; ry < ph - 8; ry += 7) {
        ctx.beginPath();
        ctx.moveTo(px + 7, py + ry);
        ctx.lineTo(px + pw - 7, py + ry);
        ctx.stroke();
      }
      // Little barn corner
      ctx.fillStyle = '#993a2b';
      ctx.fillRect(px + 6, py + 6, 14, 10);
      ctx.fillStyle = '#4e261e';
      ctx.fillRect(px + 5, py + 4, 16, 4);
      break;
    }

    case 'woodcutter': {
      ctx.fillStyle = '#7c5533';
      ctx.fillRect(px + 9, py + 14, pw - 18, ph - 22);
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.moveTo(px + 6, py + 15);
      ctx.lineTo(cx, py + 4);
      ctx.lineTo(px + pw - 6, py + 15);
      ctx.closePath();
      ctx.fill();
      // Stacked logs
      ctx.fillStyle = '#5c3c20';
      ctx.fillRect(px + 8, py + ph - 12, 14, 6);
      break;
    }

    case 'mine': {
      ctx.fillStyle = '#525864';
      ctx.beginPath();
      ctx.arc(cx, cy + 4, 15, Math.PI, 0);
      ctx.lineTo(cx + 15, py + ph - 7);
      ctx.lineTo(cx - 15, py + ph - 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#181a20';
      ctx.beginPath();
      ctx.arc(cx, py + ph - 10, 8, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#d4a63a';
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 9, py + ph - 18, 18, 10);
      break;
    }

    case 'oil_well': {
      ctx.fillStyle = '#1f232c';
      ctx.fillRect(px + 8, py + ph - 12, pw - 16, 7);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 10, py + ph - 12);
      ctx.lineTo(cx, py + 6);
      ctx.lineTo(cx + 10, py + ph - 12);
      ctx.stroke();
      const bob = Math.sin(timeSec * 3.5) * 4;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - 12, py + 14 + bob);
      ctx.lineTo(cx + 12, py + 14 - bob);
      ctx.stroke();
      break;
    }

    case 'granary': {
      ctx.fillStyle = '#d6c39d';
      ctx.fillRect(px + 8, py + 18, pw - 16, ph - 24);
      ctx.fillStyle = '#e0a93f';
      ctx.beginPath();
      ctx.arc(cx, py + 18, 13, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = darkTrim;
      ctx.stroke();
      break;
    }

    case 'lumber_mill':
    case 'smelter':
    case 'refinery': {
      ctx.fillStyle = b.type === 'smelter' ? '#57534e' : b.type === 'refinery' ? '#64748b' : '#855834';
      ctx.fillRect(px + 7, py + 14, pw - 14, ph - 20);
      ctx.fillStyle = roofColor;
      ctx.fillRect(px + 5, py + 10, pw - 10, 7);
      // Chimney / tank
      ctx.fillStyle = '#334155';
      ctx.fillRect(px + pw - 16, py + 3, 7, 14);
      break;
    }

    case 'temple': {
      ctx.fillStyle = wallColor;
      ctx.fillRect(px + 8, py + 16, pw - 16, ph - 22);
      // Pillars
      ctx.fillStyle = '#f1ebe0';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(px + 10 + i * 7, py + 18, 3, ph - 26);
      }
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.moveTo(px + 5, py + 17);
      ctx.lineTo(cx, py + 4);
      ctx.lineTo(px + pw - 5, py + 17);
      ctx.closePath();
      ctx.fill();
      // Golden emblem
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx, py + 11, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'market': {
      ctx.fillStyle = '#b99364';
      ctx.fillRect(px + 6, py + 16, pw - 12, ph - 22);
      // Striped awning
      const stripes = 5;
      const sw = (pw - 8) / stripes;
      for (let i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? roofColor : '#fef3c7';
        ctx.fillRect(px + 4 + i * sw, py + 10, sw, 10);
      }
      ctx.strokeStyle = darkTrim;
      ctx.strokeRect(px + 4, py + 10, pw - 8, 10);
      break;
    }

    case 'library': {
      ctx.fillStyle = '#e5dcc5';
      ctx.fillRect(px + 6, py + 14, pw - 12, ph - 20);
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.arc(cx, py + 14, 14, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(cx - 8, py + 20, 16, 12);
      ctx.fillStyle = '#93c5fd';
      ctx.fillRect(cx - 6, py + 22, 5, 8);
      ctx.fillRect(cx + 1, py + 22, 5, 8);
      break;
    }

    case 'university': {
      ctx.fillStyle = '#ded4bc';
      ctx.fillRect(px + 5, py + 16, pw - 10, ph - 22);
      ctx.fillStyle = roofColor;
      ctx.beginPath();
      ctx.arc(cx, py + 16, 12, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(cx - 2, py + 2, 4, 8);
      break;
    }

    case 'barracks': {
      ctx.fillStyle = wallColor;
      ctx.fillRect(px + 6, py + 12, pw - 12, ph - 18);
      ctx.fillStyle = roofColor;
      ctx.fillRect(px + 4, py + 9, pw - 8, 9);
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(cx - 5, py + ph - 18, 10, 12);
      break;
    }

    case 'stable': {
      // Becomes Auto Plant in Industrial+ (age >= 5)
      if (age >= 5) {
        ctx.fillStyle = '#475569';
        ctx.fillRect(px + 5, py + 13, pw - 10, ph - 19);
        ctx.fillStyle = '#334155';
        ctx.fillRect(px + 6, py + 6, 14, 8);
        ctx.fillRect(px + 24, py + 6, 14, 8);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(px + 10, py + 22, pw - 20, 4);
      } else {
        ctx.fillStyle = '#8b5e3c';
        ctx.fillRect(px + 6, py + 14, pw - 12, ph - 20);
        ctx.fillStyle = roofColor;
        ctx.beginPath();
        ctx.moveTo(px + 4, py + 15);
        ctx.lineTo(cx, py + 6);
        ctx.lineTo(px + pw - 4, py + 15);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case 'siege_factory': {
      ctx.fillStyle = '#57534e';
      ctx.fillRect(px + 5, py + 12, pw - 10, ph - 18);
      ctx.fillStyle = roofColor;
      ctx.fillRect(px + 5, py + 10, pw - 10, 6);
      // Wheel emblem
      ctx.strokeStyle = '#d6d3d1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy + 5, 7, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'tower': {
      ctx.fillStyle = wallColor;
      ctx.fillRect(cx - 10, py + 6, 20, ph - 12);
      ctx.fillStyle = roofColor;
      ctx.fillRect(cx - 13, py + 3, 26, 7);
      // Crenellations
      ctx.fillStyle = wallColor;
      ctx.fillRect(cx - 13, py + 1, 5, 4);
      ctx.fillRect(cx - 2.5, py + 1, 5, 4);
      ctx.fillRect(cx + 8, py + 1, 5, 4);
      break;
    }

    case 'fort': {
      ctx.fillStyle = '#78716c';
      ctx.fillRect(px + 10, py + 10, pw - 20, ph - 18);
      // Corner bastions
      for (let corner = 0; corner < 4; corner++) {
        const bx = corner % 2 === 0 ? px + 5 : px + pw - 21;
        const by = corner < 2 ? py + 5 : py + ph - 23;
        ctx.fillStyle = '#57534e';
        ctx.fillRect(bx, by, 16, 16);
        ctx.fillStyle = roofColor;
        ctx.fillRect(bx + 3, by + 3, 10, 10);
      }
      ctx.fillStyle = roofColor;
      ctx.fillRect(cx - 10, cy - 10, 20, 20);
      break;
    }

    case 'dock': {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(px + 6, py + 12, pw - 12, ph - 16);
      ctx.fillStyle = roofColor;
      ctx.fillRect(px + 8, py + 6, pw - 16, 8);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(px + 6, py + ph - 8, pw - 12, 4);
      break;
    }
    case 'airbase': {
      // Asphalt runway
      ctx.fillStyle = '#334155';
      ctx.fillRect(px + 4, py + ph - 28, pw - 8, 22);
      ctx.strokeStyle = '#fbbf24';
      ctx.setLineDash(AIRBASE_DASH);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 8, py + ph - 17);
      ctx.lineTo(px + pw - 8, py + ph - 17);
      ctx.stroke();
      ctx.setLineDash([]);
      // Hangar
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(cx, py + 32, 26, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = roofColor;
      ctx.fillRect(cx - 26, py + 32, 52, 6);
      break;
    }

    case 'missile_silo': {
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 14, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'wonder': {
      const pulse = 0.7 + Math.sin(timeSec * 3) * 0.3;
      ctx.fillStyle = `rgba(251, 191, 36, ${0.22 * pulse})`;
      ctx.beginPath();
      ctx.arc(cx, cy, pw * 0.56, 0, Math.PI * 2);
      ctx.fill();
      // Stepped golden monument
      ctx.fillStyle = '#c8a961';
      ctx.fillRect(px + 8, py + ph - 24, pw - 16, 18);
      ctx.fillStyle = '#e5c166';
      ctx.fillRect(px + 18, py + ph - 44, pw - 36, 20);
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(cx - 20, py + ph - 44);
      ctx.lineTo(cx, py + 6);
      ctx.lineTo(cx + 20, py + ph - 44);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  // Damage flash overlay
  if (b.damageFlash && b.damageFlash > 0) {
    ctx.save();
    ctx.globalAlpha = b.damageFlash * 0.55;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(px + 4, py + 4, pw - 8, ph - 8);
    ctx.restore();
  }
}

export function drawUnitSprite(
  ctx: CanvasRenderingContext2D,
  u: UnitState,
  age: AgeIndex,
  color: string,
  sx: number,
  sy: number,
  timeSec: number,
  selected: boolean,
  assets?: GameAssets,
) {
  const isAir = u.type === 'fighter' || u.type === 'bomber';
  const r = u.type === 'siege' || u.type === 'caravan' || u.type === 'cavalry' ? 11 : u.type === 'bomber' ? 13 : 9;

  // Shadow (offset more for aircraft)
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 5;
  ctx.fillStyle = isAir ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(sx + (isAir ? 10 : 1), sy + (isAir ? 18 : 5), r * 1.1, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  const bob = u.type === 'caravan' ? Math.sin(timeSec * 8 + sx * 0.1) * 1.8 : 0;
  const lunge = u.recoil * 4;
  ctx.translate(sx + Math.cos(u.facing) * lunge, sy + Math.sin(u.facing) * lunge + bob);

  const sprite = assets?.getUnit(u.type, age);
  if (sprite) {
    // Stable per-unit animation phase (avoids jitter as unit x-coordinate changes)
    let phaseHash = 0;
    for (let i = 0; i < u.id.length; i++) phaseHash = ((phaseHash << 5) - phaseHash + u.id.charCodeAt(i)) | 0;
    const phase = (Math.abs(phaseHash) % 100) * 0.13;

    const speedMag = Math.hypot(u.vx, u.vy);
    const isMoving = speedMag > 0.12 || u.state === 'move' || u.state === 'trade' || u.state === 'return' || u.state === 'strike';
    const isBuilding = u.state === 'build';
    const isGathering = u.state === 'gather';
    const isAttacking = u.state === 'attack' || u.recoil > 0.05;

    let animBob = 0;
    let animTilt = 0;
    let scaleX = 1;
    let scaleY = 1;

    if (isBuilding) {
      const swing = Math.sin(timeSec * 12 + phase);
      animBob = Math.max(0, swing) * 3.5;
      animTilt = swing * 0.18;
      scaleY = 1 - Math.max(0, -swing) * 0.06;
    } else if (isGathering) {
      const swing = Math.sin(timeSec * 9.5 + phase);
      animBob = Math.abs(swing) * 2.6;
      animTilt = swing * 0.16;
    } else if (isAttacking) {
      animTilt = Math.sin(timeSec * 14 + phase) * 0.12 + (u.recoil * 0.22);
      animBob = u.recoil * 2.5;
    } else if (isMoving) {
      const stride = Math.sin(timeSec * 11 + phase);
      animBob = Math.abs(stride) * 4.2;
      animTilt = stride * 0.095;
      scaleX = 1 + (Math.abs(stride) - 0.5) * 0.04;
      scaleY = 1 - (Math.abs(stride) - 0.5) * 0.04;
    } else {
      const breath = Math.sin(timeSec * 2.6 + phase);
      scaleY = 1 + breath * 0.022;
      scaleX = 1 - breath * 0.015;
    }

    const img = sprite.image;
    const targetH = (u.type === 'caravan' ? 46 : u.type === 'cavalry' ? 44 : 38) * sprite.scale;
    const aspect = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
    const width = targetH * aspect;
    const height = targetH;
    const flipX = Math.cos(u.facing) < -0.15 ? -1 : 1;

    // Crisp nation color ring beneath unit sprite so ownership is unmistakable
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(0, 5, Math.max(10, width * 0.34), 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.92;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(0, 5 - animBob);
    ctx.rotate(animTilt * flipX);
    ctx.scale(flipX * scaleX, scaleY);
    ctx.drawImage(img, -width * 0.5, -height, width, height);
    ctx.restore();

    // Small floating action badge when building or gathering
    if (isBuilding || isGathering) {
      const badgeColor =
        isBuilding ? '#fbbf24'
          : u.gatherResource === 'timber' ? '#4ade80'
            : u.gatherResource === 'metal' ? '#cbd5e1'
              : u.gatherResource === 'food' ? '#fde047'
                : '#38bdf8';
      const by = -height - 6 - Math.abs(Math.sin(timeSec * 8 + phase)) * 3;
      ctx.save();
      ctx.fillStyle = 'rgba(15, 13, 10, 0.88)';
      ctx.beginPath();
      ctx.arc(0, by, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = badgeColor;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = badgeColor;
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        isBuilding ? '⚒' : u.gatherResource === 'timber' ? '🌲' : u.gatherResource === 'metal' ? '⛏' : u.gatherResource === 'food' ? '🌾' : '●',
        0,
        by + 0.5,
      );
      ctx.restore();
    }

    drawUnitRings(ctx, u, r, selected, timeSec);
    ctx.restore();
    if (selected || u.hp < u.maxHp) {
      const bw = 24;
      const bh = 3.5;
      const bx = sx - bw * 0.5;
      const by = sy - height - (isBuilding || isGathering ? 16 : 2);
      const pct = Math.max(0, Math.min(1, u.hp / u.maxHp));
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = pct > 0.55 ? '#22c55e' : pct > 0.28 ? '#f59e0b' : '#ef4444';
      ctx.fillRect(bx, by, bw * pct, bh);
    }
    return;
  }

  switch (u.type) {
    case 'caravan': {
      ctx.rotate(u.facing);
      ctx.fillStyle = '#7c4f24';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(-10, -6, 20, 12);
      break;
    }
    case 'supply_wagon': {
      ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(u.facing);
      ctx.fillStyle = '#5c4b37';
      ctx.fillRect(-10, -6, 20, 12);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(-3, -4, 6, 8);
      ctx.fillRect(-5, -2, 10, 4);
      break;
    }
    case 'anti_air': {
      ctx.rotate(u.facing);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-10, -7, 20, 14);
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(-1, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -2.5);
      ctx.lineTo(13, -6);
      ctx.moveTo(0, 2.5);
      ctx.lineTo(13, -1);
      ctx.stroke();
      break;
    }
    case 'cavalry': {
      if (age >= 5) {
        // Tank silhouette
        ctx.rotate(u.facing);
        ctx.fillStyle = '#334155';
        ctx.fillRect(-11, -8, 22, 16);
        ctx.fillStyle = color;
        ctx.fillRect(-8, -5, 16, 10);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, -2, 15, 4);
      } else {
        ctx.fillStyle = '#6b4226';
        ctx.beginPath();
        ctx.ellipse(0, 2, 11, 6, u.facing, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(0, -4, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'siege': {
      ctx.rotate(u.facing);
      ctx.fillStyle = '#5c4028';
      ctx.fillRect(-9, -7, 18, 14);
      ctx.fillStyle = age >= 3 ? '#1e293b' : '#9c7d56';
      ctx.fillRect(-2, -3, 16, 6);
      ctx.fillStyle = color;
      ctx.fillRect(-8, -5, 5, 10);
      break;
    }
    case 'light_ship': {
      ctx.rotate(u.facing);
      ctx.fillStyle = '#0369a1';
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(4, -5);
      ctx.lineTo(-10, -4);
      ctx.lineTo(-10, 4);
      ctx.lineTo(4, 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-3, -2.5, 7, 5);
      break;
    }
    case 'bombard_ship': {
      ctx.rotate(u.facing);
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(8, -8);
      ctx.lineTo(-15, -7);
      ctx.lineTo(-15, 7);
      ctx.lineTo(8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Heavy gun turrets
      ctx.fillStyle = '#475569';
      ctx.fillRect(-7, -4.5, 9, 9);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(2, -3, 10, 2);
      ctx.fillRect(2, 1, 10, 2);
      break;
    }
    case 'submarine': {
      ctx.rotate(u.facing);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Conning tower
      ctx.fillStyle = color;
      ctx.fillRect(-2, -2.5, 5, 5);
      break;
    }
    case 'warship':
    case 'transport_ship': {
      ctx.rotate(u.facing);
      ctx.fillStyle = u.type === 'warship' ? '#5c4028' : '#78350f';
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(6, -7);
      ctx.lineTo(-12, -6);
      ctx.lineTo(-12, 6);
      ctx.lineTo(6, 7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = u.type === 'warship' ? '#f8fafc' : '#fde68a';
      ctx.fillRect(-5, -4, 9, 8);
      break;
    }
    case 'fighter':
    case 'bomber': {
      ctx.rotate(u.facing);
      const wing = u.type === 'bomber' ? 14 : 10;
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-10, -wing);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-10, wing);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    default: {
      // Infantry / Citizen / Scholar / Scout
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, r - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#171512';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Distinct weapon/tool cue
      if (u.type === 'citizen') {
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(0, -2, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.type === 'heavy_infantry') {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(3, 5);
        ctx.lineTo(8, -10);
        ctx.stroke();
      } else if (u.type === 'ranged') {
        ctx.strokeStyle = age >= 3 ? '#334155' : '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(9, 0);
        ctx.stroke();
      } else if (u.type === 'scout') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(3, -3, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (u.type === 'light_infantry') {
        ctx.fillStyle = age >= 3 ? '#475569' : '#f1f5f9';
        ctx.fillRect(4, -5, 2.5, 10);
      }
      break;
    }
  }

  drawUnitRings(ctx, u, r, selected, timeSec);
  ctx.restore();

  // HP bar (shown when damaged or selected)
  if (selected || u.hp < u.maxHp) {
    const bw = 22;
    const bh = 3.5;
    const bx = sx - bw * 0.5;
    const by = sy - r - 8;
    const pct = Math.max(0, Math.min(1, u.hp / u.maxHp));
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = pct > 0.55 ? '#22c55e' : pct > 0.28 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(bx, by, bw * pct, bh);
  }
}

function drawUnitRings(ctx: CanvasRenderingContext2D, unit: UnitState, radius: number, selected: boolean, timeSec: number) {
  if (unit.attritionActive) {
    const alpha = 0.4 + Math.sin(timeSec * 10) * 0.35;
    ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 4, radius + 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (selected) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 5, radius + 5, radius + 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBottomCenteredSprite(
  ctx: CanvasRenderingContext2D,
  sprite: LoadedSprite,
  centerX: number,
  groundY: number,
  maxWidth: number,
  maxHeight: number,
) {
  const image = sprite.image;
  const fit = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight) * sprite.scale;
  const width = image.naturalWidth * fit;
  const height = image.naturalHeight * fit;
  ctx.drawImage(image, centerX - width * 0.5, groundY - height, width, height);
}
