import { TILE_PX } from '../../../shared/gameData';
import type { AgeIndex, BuildingState, MapData, UnitState } from '../../../shared/types';

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function buildTerrainCanvas(map: MapData): HTMLCanvasElement {
  const w = map.width * TILE_PX;
  const h = map.height * TILE_PX;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base terrain pass
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const t = map.tiles[y * map.width + x];
      const px = x * TILE_PX;
      const py = y * TILE_PX;
      const r = hash2d(x, y);

      if (t === 'water') {
        const g = ctx.createLinearGradient(px, py, px + TILE_PX, py + TILE_PX);
        g.addColorStop(0, '#1d5d8f');
        g.addColorStop(1, '#164b75');
        ctx.fillStyle = g;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        // Subtle water ripple lines
        ctx.strokeStyle = 'rgba(147, 210, 255, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px + 6 + r * 8, py + 14 + r * 10);
        ctx.quadraticCurveTo(px + 24, py + 10 + r * 8, px + 40, py + 16 + r * 10);
        ctx.stroke();
      } else if (t === 'bridge') {
        // Water beneath
        ctx.fillStyle = '#195482';
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        // Stone bridge deck
        ctx.fillStyle = '#9c9284';
        ctx.fillRect(px, py + 4, TILE_PX, TILE_PX - 8);
        // Cobble joints
        ctx.strokeStyle = 'rgba(55, 47, 38, 0.35)';
        ctx.lineWidth = 1;
        for (let bx = 8; bx < TILE_PX; bx += 12) {
          ctx.beginPath();
          ctx.moveTo(px + bx, py + 4);
          ctx.lineTo(px + bx, py + TILE_PX - 4);
          ctx.stroke();
        }
        // Parapets
        ctx.fillStyle = '#b9afa0';
        ctx.fillRect(px, py + 2, TILE_PX, 5);
        ctx.fillRect(px, py + TILE_PX - 7, TILE_PX, 5);
        ctx.fillStyle = '#6f665a';
        ctx.fillRect(px, py + 6, TILE_PX, 2);
        ctx.fillRect(px, py + TILE_PX - 8, TILE_PX, 2);
      } else if (t === 'plateau') {
        const shade = Math.round((r - 0.5) * 14);
        ctx.fillStyle = `rgb(${128 + shade}, ${148 + shade}, ${84 + shade})`;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        ctx.strokeStyle = 'rgba(218, 198, 128, 0.18)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, TILE_PX - 1, TILE_PX - 1);
      } else {
        // Lush warm rolling grass
        const shade = Math.round((r - 0.5) * 16);
        ctx.fillStyle = `rgb(${92 + shade}, ${128 + shade}, ${72 + shade})`;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
        // Tiny organic blades/specks
        if (r > 0.35) {
          ctx.fillStyle = 'rgba(130, 170, 96, 0.25)';
          ctx.beginPath();
          ctx.arc(px + 10 + r * 28, py + 12 + ((r * 7) % 1) * 24, 3 + r * 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Riverbank sandy edge
      if (t !== 'water' && t !== 'bridge') {
        const leftW = x > 0 && map.tiles[y * map.width + x - 1] === 'water';
        const rightW = x < map.width - 1 && map.tiles[y * map.width + x + 1] === 'water';
        ctx.fillStyle = 'rgba(196, 178, 132, 0.5)';
        if (leftW) ctx.fillRect(px, py, 6, TILE_PX);
        if (rightW) ctx.fillRect(px + TILE_PX - 6, py, 6, TILE_PX);
      }
    }
  }

  // Subtle cartographic grid lines
  ctx.strokeStyle = 'rgba(28, 38, 22, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= map.width; x++) {
    ctx.beginPath();
    ctx.moveTo(x * TILE_PX + 0.5, 0);
    ctx.lineTo(x * TILE_PX + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= map.height; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * TILE_PX + 0.5);
    ctx.lineTo(w, y * TILE_PX + 0.5);
    ctx.stroke();
  }

  // Resource features pass (forests, mountains, oil patches)
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const t = map.tiles[y * map.width + x];
      const cx = x * TILE_PX + TILE_PX * 0.5;
      const cy = y * TILE_PX + TILE_PX * 0.5;
      const r = hash2d(x + 17, y + 31);

      if (t === 'forest') {
        // Soft canopy shadow
        ctx.fillStyle = 'rgba(18, 32, 16, 0.34)';
        ctx.beginPath();
        ctx.ellipse(cx + 3, cy + 5, 19, 15, 0, 0, Math.PI * 2);
        ctx.fill();
        // 3 layered pine/oak canopies
        const trees = [
          { ox: -9, oy: -4, rad: 11, col: '#2d5a34' },
          { ox: 9, oy: -2, rad: 10, col: '#274f2d' },
          { ox: 0, oy: 6, rad: 12, col: '#356b3d' },
        ];
        for (const tr of trees) {
          ctx.fillStyle = '#4e3522';
          ctx.fillRect(cx + tr.ox - 2, cy + tr.oy + 4, 4, 7);
          ctx.fillStyle = tr.col;
          ctx.beginPath();
          ctx.arc(cx + tr.ox + (r - 0.5) * 3, cy + tr.oy, tr.rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(120, 185, 108, 0.28)';
          ctx.beginPath();
          ctx.arc(cx + tr.ox - 3, cy + tr.oy - 3, tr.rad * 0.52, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (t === 'mountain') {
        // Shadow base
        ctx.fillStyle = 'rgba(20, 20, 20, 0.32)';
        ctx.beginPath();
        ctx.ellipse(cx + 3, cy + 12, 21, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        // Main jagged peak
        ctx.fillStyle = '#6c7078';
        ctx.beginPath();
        ctx.moveTo(cx - 21, cy + 14);
        ctx.lineTo(cx - 4, cy - 17);
        ctx.lineTo(cx + 21, cy + 14);
        ctx.closePath();
        ctx.fill();
        // Shaded right facet
        ctx.fillStyle = '#4f545c';
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 17);
        ctx.lineTo(cx + 5, cy + 14);
        ctx.lineTo(cx + 21, cy + 14);
        ctx.closePath();
        ctx.fill();
        // Snow cap
        ctx.fillStyle = '#e6eaf0';
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 17);
        ctx.lineTo(cx - 10, cy - 6);
        ctx.lineTo(cx - 3, cy - 8);
        ctx.lineTo(cx + 2, cy - 5);
        ctx.closePath();
        ctx.fill();
        // Glinting ore vein
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(cx - 9, cy + 4, 4, 3);
        ctx.fillRect(cx + 4, cy + 7, 3, 3);
      } else if (t === 'oil_patch') {
        ctx.fillStyle = '#1b1d24';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, 16, 11, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0c0d12';
        ctx.beginPath();
        ctx.ellipse(cx - 2, cy + 1, 11, 7, 0.2, 0, Math.PI * 2);
        ctx.fill();
        // Iridescent sheen
        ctx.strokeStyle = 'rgba(94, 154, 196, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx - 4, cy - 1, 6, 0.4, 2.2);
        ctx.stroke();
      }
    }
  }

  return canvas;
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
) {
  const cx = px + pw * 0.5;
  const cy = py + ph * 0.5;

  // Ground contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
  ctx.beginPath();
  ctx.ellipse(cx + 2, py + ph - 6, pw * 0.45, ph * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  // Palette shifts across Ages
  const wallColor =
    age >= 6 ? '#cfd6e0' : age >= 5 ? '#9c9288' : age >= 3 ? '#c9b79c' : age >= 1 ? '#d8ccb4' : '#b8966b';
  const roofColor = color;
  const darkTrim = '#2d2620';

  if (!b.built) {
    // Rising scaffolding visual (0 -> 100%)
    ctx.save();
    ctx.globalAlpha = 0.5 + b.buildProgress * 0.45;
    ctx.fillStyle = '#7c6548';
    const sh = ph * 0.72 * Math.max(0.2, b.buildProgress);
    ctx.fillRect(px + 6, py + ph - 6 - sh, pw - 12, sh);
    ctx.strokeStyle = '#d4b483';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 6, py + ph - 6 - sh, pw - 12, sh);
    // Cross braces
    ctx.beginPath();
    ctx.moveTo(px + 6, py + ph - 6);
    ctx.lineTo(px + pw - 6, py + ph - 6 - sh);
    ctx.moveTo(px + pw - 6, py + ph - 6);
    ctx.lineTo(px + 6, py + ph - 6 - sh);
    ctx.stroke();
    ctx.restore();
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
      const corners = [
        [px + 5, py + 5], [px + pw - 21, py + 5],
        [px + 5, py + ph - 23], [px + pw - 21, py + ph - 23],
      ];
      for (const [bx, by] of corners) {
        ctx.fillStyle = '#57534e';
        ctx.fillRect(bx, by, 16, 16);
        ctx.fillStyle = roofColor;
        ctx.fillRect(bx + 3, by + 3, 10, 10);
      }
      ctx.fillStyle = roofColor;
      ctx.fillRect(cx - 10, cy - 10, 20, 20);
      break;
    }

    case 'airbase': {
      // Asphalt runway
      ctx.fillStyle = '#334155';
      ctx.fillRect(px + 4, py + ph - 28, pw - 8, 22);
      ctx.strokeStyle = '#fbbf24';
      ctx.setLineDash([8, 6]);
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
) {
  const isAir = u.type === 'fighter' || u.type === 'bomber';
  const r = u.type === 'siege' || u.type === 'caravan' || u.type === 'cavalry' ? 11 : u.type === 'bomber' ? 13 : 9;

  // Selection ring
  if (selected) {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 2, r + 5, r + 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Shadow (offset more for aircraft)
  ctx.fillStyle = isAir ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.ellipse(sx + (isAir ? 10 : 1), sy + (isAir ? 18 : 5), r * 0.9, r * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  const bob = u.type === 'caravan' ? Math.sin(timeSec * 8 + sx * 0.1) * 1.8 : 0;
  const lunge = u.recoil * 4;
  ctx.translate(sx + Math.cos(u.facing) * lunge, sy + Math.sin(u.facing) * lunge + bob);

  // Attrition red pulse ring
  if (u.attritionActive) {
    const a = 0.4 + Math.sin(timeSec * 10) * 0.35;
    ctx.strokeStyle = `rgba(239, 68, 68, ${a})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
    ctx.stroke();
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
