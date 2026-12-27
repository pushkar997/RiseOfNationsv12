import { AGES, DEV_FREE_CREATION, DEV_FREE_FAST_UPGRADES, MAP_HEIGHT, MAP_WIDTH, NATIONS, RARE_RESOURCE_INFO, TILE_PX, BUILDINGS, UNITS, canAfford, getUnitVision } from '../../../shared/gameData';
import { CARRIER_HANGAR_SLOTS, validateBuildingPlacement } from '../../../shared/entityTree';
import type {
  BuildingState,
  BuildingType,
  GameEvent,
  GameSnapshot,
  MapData,
  PlayerState,
  RoadTileUpdate,
  UnitState,
} from '../../../shared/types';
import { gameAssets } from './assets';
import {
  buildTerrainCanvas,
  createTerrainFeatures,
  drawBuildingSilhouette,
  drawTerrainFeature,
  drawUnitSprite,
  type TerrainFeature,
} from './textures';

const TERRITORY_DASH = [7, 4];
const ROUTE_DASH = [10, 6];

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  isRing?: boolean;
}

interface Projectile {
  active: boolean;
  kind: 'arrow' | 'musket' | 'cannon';
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
}

interface FloatingText {
  active: boolean;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface ScorchDecal {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

interface InterpUnit {
  prevX: number;
  prevY: number;
  currX: number;
  currY: number;
  x: number;
  y: number;
  state: UnitState;
  sceneItem: SceneItem;
}

interface SceneItem {
  kind: 'terrain' | 'building' | 'unit';
  sortY: number;
  feature?: TerrainFeature;
  building?: BuildingState;
  unit?: InterpUnit;
}

function compareSceneItems(a: SceneItem, b: SceneItem): number {
  return a.sortY - b.sortY;
}

export interface CameraState {
  x: number; // world px center
  y: number;
  zoom: number;
}

export class GameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private mapData: MapData | null = null;
  private terrainCanvas: HTMLCanvasElement | null = null;
  private terrainSceneItems: SceneItem[] = [];
  private sceneItems: SceneItem[] = [];
  private buildingSceneItems = new Map<string, SceneItem>();
  private playerById = new Map<string, PlayerState>();
  private roadCanvas: HTMLCanvasElement | null = null;
  private roadCtx: CanvasRenderingContext2D | null = null;
  private roadSet = new Set<string>();
  private fogExplored: Uint8Array | null = null;
  private fogVisible: Uint8Array | null = null;
  private fogCanvas: HTMLCanvasElement | null = null;
  private fogCtx: CanvasRenderingContext2D | null = null;

  private snapshot: GameSnapshot | null = null;
  private interpUnits = new Map<string, InterpUnit>();
  private lastSnapTime = 0;

  // Object pools (zero per-frame allocations)
  private particles: Particle[] = Array.from({ length: 180 }, () => ({
    active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, color: '#fff',
  }));
  private projectiles: Projectile[] = Array.from({ length: 90 }, () => ({
    active: false, kind: 'arrow', sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0.3,
  }));
  private floatingTexts: FloatingText[] = Array.from({ length: 48 }, () => ({
    active: false, x: 0, y: 0, text: '', color: '#fff', life: 0, maxLife: 1.4,
  }));
  private scorches: ScorchDecal[] = [];

  public camera: CameraState = {
    x: (MAP_WIDTH * TILE_PX) * 0.5,
    y: (MAP_HEIGHT * TILE_PX) * 0.5,
    zoom: 0.85,
  };

  public selectedUnitIds = new Set<string>();
  public selectedBuildingId: string | null = null;
  public boxSelect: { x0: number; y0: number; x1: number; y1: number } | null = null;
  public holdRing: { x: number; y: number; progress: number } | null = null;
  public buildMode: { type: BuildingType; hoverTx: number; hoverTy: number; issue?: string | null; hint?: string | null; labelWidth?: number } | null = null;
  public targetMode: { kind: 'missile_cruise' | 'missile_nuke' | 'air_strike' | 'patrol' | 'attack_move' | 'move'; hoverX: number; hoverY: number } | null = null;

  private shakeMag = 0;
  private whiteoutAlpha = 0;
  private ageGlowAlpha = 0;
  private ageGlowColor = '#fbbf24';
  private upgradeWaves: { x: number; y: number; maxR: number; life: number; maxLife: number; color: string }[] = [];
  private static readonly ROMAN_AGES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
  private rafId = 0;
  private lastFrameTs = 0;
  private fpsSamples: number[] = [];
  public fps = 60;
  private myPlayerId: string | null = null;
  private vignette: CanvasGradient | null = null;
  private vignetteWidth = 0;
  private vignetteHeight = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.camera.zoom = this.mapFitZoom();
    this.resize();
    gameAssets.load().then(() => {
      if (this.mapData) this.terrainCanvas = buildTerrainCanvas(this.mapData, gameAssets);
    });
  }

  setPlayerId(id: string | null) {
    this.myPlayerId = id;
  }

  setMap(map: MapData) {
    this.mapData = map;
    this.terrainCanvas = buildTerrainCanvas(map, gameAssets);
    this.terrainSceneItems.length = 0;
    for (const feature of createTerrainFeatures(map)) {
      this.terrainSceneItems.push({ kind: 'terrain', sortY: feature.bottomY, feature });
    }
    this.buildingSceneItems.clear();
    this.rebuildSceneItems();
    this.roadCanvas = document.createElement('canvas');
    this.roadCanvas.width = map.width * TILE_PX;
    this.roadCanvas.height = map.height * TILE_PX;
    this.roadCtx = this.roadCanvas.getContext('2d');
    this.roadSet.clear();
    this.fogExplored = new Uint8Array(map.width * map.height);
    this.fogVisible = new Uint8Array(map.width * map.height);
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = map.width;
    this.fogCanvas.height = map.height;
    this.fogCtx = this.fogCanvas.getContext('2d');
    if (this.fogCtx) {
      this.fogCtx.fillStyle = 'rgba(7, 9, 13, 0.94)';
      this.fogCtx.fillRect(0, 0, map.width, map.height);
    }
    this.scorches = [];
    this.clampCamera();
    gameAssets.load().then(() => {
      if (this.mapData === map) this.terrainCanvas = buildTerrainCanvas(map, gameAssets);
    });
  }

  centerOnTile(tx: number, ty: number, targetZoom?: number) {
    if (typeof targetZoom === 'number') {
      this.camera.zoom = targetZoom;
    }
    this.camera.x = tx * TILE_PX;
    this.camera.y = ty * TILE_PX;
    this.clampCamera();
  }

  zoomAtScreenPoint(sx: number, sy: number, factor: number) {
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    const worldBeforeX = (sx - vw * 0.5) / this.camera.zoom + this.camera.x;
    const worldBeforeY = (sy - vh * 0.5) / this.camera.zoom + this.camera.y;
    const minZoom = this.mapFitZoom() * 0.92;
    this.camera.zoom = Math.max(minZoom, Math.min(2.2, this.camera.zoom * factor));
    this.camera.x = worldBeforeX - (sx - vw * 0.5) / this.camera.zoom;
    this.camera.y = worldBeforeY - (sy - vh * 0.5) / this.camera.zoom;
    this.clampCamera();
  }

  private worldDims(): { width: number; height: number; wPx: number; hPx: number } {
    const width = this.mapData?.width ?? MAP_WIDTH;
    const height = this.mapData?.height ?? MAP_HEIGHT;
    return { width, height, wPx: width * TILE_PX, hPx: height * TILE_PX };
  }

  fitMap() {
    const { wPx, hPx } = this.worldDims();
    this.camera.zoom = this.mapFitZoom();
    this.camera.x = wPx * 0.5;
    this.camera.y = hPx * 0.5;
    this.clampCamera();
  }

  zoomBy(factor: number) {
    this.camera.zoom *= factor;
    this.clampCamera();
  }

  private mapFitZoom(): number {
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    const { wPx, hPx } = this.worldDims();
    // Reserve HUD-safe margins so the full map border and city flags stay inside the screen
    const safeW = Math.max(240, vw - 48);
    const safeH = Math.max(200, vh - 170);
    return Math.min(safeW / wPx, safeH / hPx);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.cacheVignette(w, h);
    }
    if (!this.vignette) this.cacheVignette(w, h);
    this.clampCamera();
  }

  private cacheVignette(width: number, height: number) {
    if (this.vignette && width === this.vignetteWidth && height === this.vignetteHeight) return;
    this.vignetteWidth = width;
    this.vignetteHeight = height;
    const radius = Math.hypot(width, height) * 0.68;
    this.vignette = this.ctx.createRadialGradient(width * 0.5, height * 0.5, radius * 0.28, width * 0.5, height * 0.5, radius);
    this.vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    this.vignette.addColorStop(0.65, 'rgba(0, 0, 0, 0.02)');
    this.vignette.addColorStop(1, 'rgba(8, 13, 18, 0.25)');
  }

  clampCamera() {
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    const { wPx: worldW, hPx: worldH } = this.worldDims();
    const minZoom = this.mapFitZoom() * 0.92;
    this.camera.zoom = Math.max(minZoom, Math.min(2.2, this.camera.zoom));

    // Reserve breathing room for top bar, bottom command tray, and side pills when panning to edges
    const padX = 28 / this.camera.zoom;
    const padTop = 64 / this.camera.zoom;
    const padBottom = 96 / this.camera.zoom;
    const halfW = vw / (2 * this.camera.zoom);
    const halfH = vh / (2 * this.camera.zoom);
    if (worldW + padX * 2 <= halfW * 2) {
      this.camera.x = worldW * 0.5;
    } else {
      this.camera.x = Math.max(halfW - padX, Math.min(worldW - halfW + padX, this.camera.x));
    }
    if (worldH + padTop + padBottom <= halfH * 2) {
      this.camera.y = worldH * 0.5 + (padBottom - padTop) * 0.5;
    } else {
      this.camera.y = Math.max(halfH - padTop, Math.min(worldH - halfH + padBottom, this.camera.y));
    }
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number; tx: number; ty: number } {
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    const wx = (sx - vw * 0.5) / this.camera.zoom + this.camera.x;
    const wy = (sy - vh * 0.5) / this.camera.zoom + this.camera.y;
    return { x: wx, y: wy, tx: wx / TILE_PX, ty: wy / TILE_PX };
  }

  getSnapshot(): GameSnapshot | null {
    return this.snapshot;
  }

  getResumableBuildProject(type: BuildingType, tx: number, ty: number): BuildingState | undefined {
    const playerId = this.myPlayerId;
    if (!playerId || !this.snapshot) return undefined;
    return this.snapshot.buildings.find((building) =>
      building.ownerId === playerId && !building.built && building.type === type &&
      tx >= building.tx && tx < building.tx + building.size &&
      ty >= building.ty && ty < building.ty + building.size,
    );
  }

  getBuildPlacementIssue(type: BuildingType, tx: number, ty: number): string | null {
    const map = this.mapData;
    const snapshot = this.snapshot;
    const player = snapshot?.players.find((candidate) => candidate.id === this.myPlayerId);
    if (!map || !snapshot || !player) return 'Waiting for game state';
    const def = BUILDINGS[type];
    if (this.getResumableBuildProject(type, tx, ty)) return null;
    if (!DEV_FREE_FAST_UPGRADES && player.age < def.minAge) return `Requires ${AGES[def.minAge].name} Age`;
    if (type === 'wonder' && !snapshot.wonderVictory) return 'Wonder victory is disabled';
    const placement = validateBuildingPlacement({
      mapData: map,
      buildings: snapshot.buildings,
      territory: snapshot.territory,
      tx,
      ty,
      size: def.size,
      type,
      ownerId: player.id,
    });
    if (!placement.ok) return placement.reason ?? 'Invalid placement';
    const cost = { ...def.cost };
    const nation = NATIONS[player.nation];
    if ((type === 'library' || type === 'university') && cost.timber) cost.timber = Math.round(cost.timber * nation.libUniTimberMult);
    if (type === 'farm' && cost.timber) cost.timber = Math.round(cost.timber * nation.farmTimberMult);
    if (!DEV_FREE_FAST_UPGRADES && !DEV_FREE_CREATION && !canAfford(player.resources, cost)) return 'Not enough resources';
    return null;
  }

  getWoodcutterForestBonusPercent(tx: number, ty: number): number {
    const map = this.mapData;
    if (!map) return 0;
    let forestTiles = 0;
    for (let y = Math.max(0, ty - 2); y <= Math.min(map.height - 1, ty + 2); y++) {
      for (let x = Math.max(0, tx - 2); x <= Math.min(map.width - 1, tx + 2); x++) {
        if (map.tiles[y * map.width + x] === 'forest') forestTiles++;
      }
    }
    return Math.min(50, forestTiles * 5);
  }

  getBuildPreviewLabelWidth(text: string): number {
    return this.ctx.measureText(text).width + 16;
  }

  getInterpolatedUnits(): InterpUnit[] {
    return Array.from(this.interpUnits.values());
  }

  applySnapshot(snap: GameSnapshot, onEvent?: (ev: GameEvent) => void) {
    this.snapshot = snap;
    this.lastSnapTime = performance.now();
    this.playerById.clear();
    for (const player of snap.players) this.playerById.set(player.id, player);

    // Roads delta / full
    if (snap.roads) {
      this.roadSet.clear();
      this.roadCtx?.clearRect(0, 0, this.roadCanvas!.width, this.roadCanvas!.height);
      for (const r of snap.roads) this.paintRoadTile(r);
    } else if (snap.roadUpdates) {
      for (const r of snap.roadUpdates) this.paintRoadTile(r);
    }

    // Update interpolated unit map
    const seen = new Set<string>();
    for (const u of snap.units) {
      seen.add(u.id);
      const ex = this.interpUnits.get(u.id);
      if (ex) {
        ex.prevX = ex.x;
        ex.prevY = ex.y;
        ex.currX = u.x;
        ex.currY = u.y;
        ex.state = u;
        ex.sceneItem.unit = ex;
      } else {
        const created: InterpUnit = {
          prevX: u.x,
          prevY: u.y,
          currX: u.x,
          currY: u.y,
          x: u.x,
          y: u.y,
          state: u,
          sceneItem: { kind: 'unit', sortY: u.y * TILE_PX + 5 },
        };
        created.sceneItem.unit = created;
        this.interpUnits.set(u.id, created);
      }
    }
    for (const id of this.interpUnits.keys()) {
      if (!seen.has(id)) {
        this.interpUnits.delete(id);
        this.selectedUnitIds.delete(id);
      }
    }

    // Validate selected building still exists
    if (this.selectedBuildingId && !snap.buildings.some((b) => b.id === this.selectedBuildingId)) {
      this.selectedBuildingId = null;
    }

    this.rebuildSceneItems();

    this.updateFogOfWar(snap);

    // Trigger VFX from authoritative events
    for (const ev of snap.events) {
      this.handleVisualEvent(ev);
      onEvent?.(ev);
    }
  }

  getMyPlayerId(): string | null {
    return this.myPlayerId;
  }

  isTileVisible(tx: number, ty: number): boolean {
    if (!this.fogVisible || !this.mapData) return true;
    const mapW = this.mapData.width || MAP_WIDTH;
    const mapH = this.mapData.height || MAP_HEIGHT;
    const x = Math.max(0, Math.min(mapW - 1, Math.floor(tx)));
    const y = Math.max(0, Math.min(mapH - 1, Math.floor(ty)));
    return this.fogVisible[y * mapW + x] === 1;
  }

  isTileExplored(tx: number, ty: number): boolean {
    if (!this.fogExplored || !this.mapData) return true;
    const mapW = this.mapData.width || MAP_WIDTH;
    const mapH = this.mapData.height || MAP_HEIGHT;
    const x = Math.max(0, Math.min(mapW - 1, Math.floor(tx)));
    const y = Math.max(0, Math.min(mapH - 1, Math.floor(ty)));
    return this.fogExplored[y * mapW + x] === 1;
  }

  private updateFogOfWar(snap: GameSnapshot) {
    const fogExplored = this.fogExplored;
    if (!this.mapData || !this.fogCtx || !fogExplored || !this.myPlayerId) return;
    const mapW = this.mapData.width || MAP_WIDTH;
    const mapH = this.mapData.height || MAP_HEIGHT;
    if (!this.fogVisible || this.fogVisible.length !== mapW * mapH) {
      this.fogVisible = new Uint8Array(mapW * mapH);
    }
    const visible = this.fogVisible;
    visible.fill(0);
    const pid = this.myPlayerId;
    const me = snap.players.find((p) => p.id === pid);
    const friendlyIds = new Set<string>([pid, ...(me?.allies ?? [])]);

    const revealCircle = (cx: number, cy: number, radius: number) => {
      const r2 = radius * radius;
      const x0 = Math.max(0, Math.floor(cx - radius));
      const x1 = Math.min(mapW - 1, Math.ceil(cx + radius));
      const y0 = Math.max(0, Math.floor(cy - radius));
      const y1 = Math.min(mapH - 1, Math.ceil(cy + radius));
      for (let y = y0; y <= y1; y++) {
        const dy = y + 0.5 - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx;
          if (dx * dx + dy * dy <= r2) {
            const i = y * mapW + x;
            visible[i] = 1;
            fogExplored[i] = 1;
          }
        }
      }
    };

    // Owned & allied territory is always visible
    for (let i = 0; i < snap.territory.length && i < visible.length; i++) {
      if (friendlyIds.has(snap.territory[i])) {
        visible[i] = 1;
        fogExplored[i] = 1;
      }
    }

    // Owned & allied buildings grant vision
    for (const b of snap.buildings) {
      if (!friendlyIds.has(b.ownerId)) continue;
      const v = BUILDINGS[b.type]?.vision ?? 5;
      revealCircle(b.tx + b.size * 0.5, b.ty + b.size * 0.5, v);
    }

    // Owned & allied units grant vision (Scout LOS scales with age)
    for (const u of snap.units) {
      if (!friendlyIds.has(u.ownerId)) continue;
      const uAge = snap.players.find((p) => p.id === u.ownerId)?.age ?? 0;
      const v = getUnitVision(u.type, uAge);
      revealCircle(u.x, u.y, v);
    }

    // Paint tiny mapW x mapH fog canvas (fast even on 8 GB M1 & tablets)
    const img = this.fogCtx.createImageData(mapW, mapH);
    const data = img.data;
    for (let i = 0; i < visible.length; i++) {
      const p = i * 4;
      if (visible[i]) {
        data[p + 3] = 0; // clear live vision
      } else if (fogExplored[i]) {
        data[p] = 10;
        data[p + 1] = 14;
        data[p + 2] = 20;
        data[p + 3] = 28; // clean explored fog (stays bright like classic RoN)
      } else {
        data[p] = 8;
        data[p + 1] = 10;
        data[p + 2] = 15;
        data[p + 3] = 224; // unexplored shroud
      }
    }
    this.fogCtx.putImageData(img, 0, 0);
  }

  private rebuildSceneItems() {
    this.sceneItems.length = 0;
    for (const item of this.terrainSceneItems) this.sceneItems.push(item);
    if (this.snapshot) {
      for (const building of this.snapshot.buildings) {
        let item = this.buildingSceneItems.get(building.id);
        if (!item) {
          item = { kind: 'building', sortY: 0 };
          this.buildingSceneItems.set(building.id, item);
        }
        item.building = building;
        this.sceneItems.push(item);
      }
      for (const id of this.buildingSceneItems.keys()) {
        if (!this.snapshot.buildings.some((building) => building.id === id)) this.buildingSceneItems.delete(id);
      }
    }
    for (const unit of this.interpUnits.values()) this.sceneItems.push(unit.sceneItem);
  }

  private paintRoadTile(r: RoadTileUpdate) {
    if (!this.roadCtx) return;
    const key = `${r.x},${r.y}`;
    if (this.roadSet.has(key)) return;
    this.roadSet.add(key);

    const ctx = this.roadCtx;
    const cx = r.x * TILE_PX + TILE_PX * 0.5;
    const cy = r.y * TILE_PX + TILE_PX * 0.5;

    ctx.fillStyle = 'rgba(182, 152, 108, 0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
    // Connect nicely to neighboring road tiles (cardinal + diagonal)
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    ctx.strokeStyle = 'rgba(182, 152, 108, 0.78)';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    for (const [dx, dy] of dirs) {
      if (this.roadSet.has(`${r.x + dx},${r.y + dy}`)) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx * TILE_PX, cy + dy * TILE_PX);
        ctx.stroke();
      }
    }
    // Cobblestone specks
    ctx.fillStyle = 'rgba(120, 96, 66, 0.48)';
    ctx.fillRect(cx - 4, cy - 2, 3, 2);
    ctx.fillRect(cx + 2, cy + 2, 3, 2);
  }

  private spawnParticle(x: number, y: number, vx: number, vy: number, maxLife: number, size: number, color: string, isRing = false) {
    const p = this.particles.find((it) => !it.active);
    if (!p) return;
    p.active = true;
    p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = maxLife; p.maxLife = maxLife; p.size = size; p.color = color; p.isRing = isRing;
  }

  private spawnProjectile(kind: 'arrow' | 'musket' | 'cannon', sx: number, sy: number, tx: number, ty: number) {
    const p = this.projectiles.find((it) => !it.active);
    if (!p) return;
    p.active = true;
    p.kind = kind; p.sx = sx; p.sy = sy; p.tx = tx; p.ty = ty;
    p.t = 0; p.dur = kind === 'cannon' ? 0.55 : kind === 'arrow' ? 0.35 : 0.14;
  }

  private spawnText(x: number, y: number, text: string, color: string) {
    const ft = this.floatingTexts.find((it) => !it.active);
    if (!ft) return;
    ft.active = true;
    ft.x = x; ft.y = y; ft.text = text; ft.color = color; ft.life = 1.6; ft.maxLife = 1.6;
  }

  private handleVisualEvent(ev: GameEvent) {
    const px = ev.x * TILE_PX;
    const py = ev.y * TILE_PX;
    const tpx = (ev.tx ?? ev.x) * TILE_PX;
    const tpy = (ev.ty ?? ev.y) * TILE_PX;

    switch (ev.kind) {
      case 'arrow_shot':
        this.spawnProjectile('arrow', px, py, tpx, tpy);
        break;
      case 'musket_shot':
        this.spawnProjectile('musket', px, py, tpx, tpy);
        // Muzzle flash smoke puff
        this.spawnParticle(px, py - 4, (Math.random() - 0.5) * 16, -18, 0.45, 7, 'rgba(226,232,240,0.75)');
        break;
      case 'cannon_boom':
        this.spawnProjectile('cannon', px, py, tpx, tpy);
        this.shakeMag = Math.max(this.shakeMag, 3.2);
        this.spawnParticle(tpx, tpy, 0, 0, 0.55, 10, '#fdba74', true);
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 25 + Math.random() * 55;
          this.spawnParticle(tpx, tpy, Math.cos(a) * spd, Math.sin(a) * spd, 0.6, 10, i % 3 === 0 ? '#fef08a' : '#f97316');
        }
        break;
      case 'building_complete':
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          this.spawnParticle(px, py, Math.cos(a) * 32, Math.sin(a) * 24 - 10, 0.65, 8, '#d6c3a5');
        }
        if (ev.text) this.spawnText(px, py - 18, `${ev.text} Ready`, '#fef08a');
        break;
      case 'building_destroy':
        this.shakeMag = Math.max(this.shakeMag, 5.5);
        this.spawnParticle(px, py, 0, 0, 0.85, 16, '#fb923c', true);
        for (let i = 0; i < 20; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 22 + Math.random() * 80;
          this.spawnParticle(px, py, Math.cos(a) * spd, Math.sin(a) * spd - 16, 1.0, 12, i % 3 === 0 ? '#57534e' : i % 2 === 0 ? '#ef4444' : '#fb923c');
        }
        break;
      case 'unit_death':
        for (let i = 0; i < 5; i++) {
          this.spawnParticle(px, py, (Math.random() - 0.5) * 36, (Math.random() - 0.5) * 36, 0.45, 4, '#ef4444');
        }
        break;
      case 'floating_text':
        if (ev.text && (!ev.ownerId || ev.ownerId === this.myPlayerId)) {
          this.spawnText(px, py - 10, ev.text, ev.color ?? '#fbbf24');
        }
        break;
      case 'tech_complete':
        if (ev.ownerId === this.myPlayerId && ev.text) {
          this.spawnText(px, py - 24, `★ ${ev.text}`, '#38bdf8');
          if (this.upgradeWaves.length < 8) {
            this.upgradeWaves.push({ x: px, y: py, maxR: 165, life: 1.0, maxLife: 1.0, color: '#38bdf8' });
          }
        }
        break;
      case 'age_up':
        if (ev.ownerId === this.myPlayerId) {
          this.ageGlowAlpha = 0.6;
          this.ageGlowColor = ev.color ?? '#fbbf24';
          this.spawnText(px, py - 32, ev.text ?? 'New Age!', '#fde047');
          if (this.snapshot) {
            for (const b of this.snapshot.buildings) {
              if (b.ownerId === this.myPlayerId && b.type === 'city' && this.upgradeWaves.length < 8) {
                this.upgradeWaves.push({
                  x: (b.tx + b.size * 0.5) * TILE_PX,
                  y: (b.ty + b.size * 0.5) * TILE_PX,
                  maxR: 260,
                  life: 1.4,
                  maxLife: 1.4,
                  color: ev.color ?? '#fde047',
                });
              }
            }
          }
        }
        this.spawnParticle(px, py, 0, 0, 1.3, 18, ev.color ?? '#fde047', true);
        break;
      case 'missile_impact':
        this.shakeMag = Math.max(this.shakeMag, 8.5);
        this.spawnParticle(px, py, 0, 0, 1.05, 18, '#fb923c', true);
        this.spawnParticle(px, py, 0, 0, 0.7, 10, '#fef08a', true);
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 30 + Math.random() * 110;
          this.spawnParticle(px, py, Math.cos(a) * spd, Math.sin(a) * spd - 12, 0.95, 13, i % 3 === 0 ? '#78716c' : '#f97316');
        }
        break;
      case 'nuke_impact':
        this.shakeMag = Math.max(this.shakeMag, 14);
        this.whiteoutAlpha = 0.94;
        // Double expanding shockwave rings
        this.spawnParticle(px, py, 0, 0, 2.0, 38, '#fef08a', true);
        this.spawnParticle(px, py, 0, 0, 1.4, 24, '#f97316', true);
        // Fireball + rising mushroom cloud stem/cap
        for (let i = 0; i < 28; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 40 + Math.random() * 160;
          this.spawnParticle(px, py, Math.cos(a) * spd, Math.sin(a) * spd, 1.35, 18, i % 3 === 0 ? '#fde047' : '#ef4444');
        }
        for (let i = 0; i < 14; i++) {
          this.spawnParticle(px + (Math.random() - 0.5) * 18, py, (Math.random() - 0.5) * 16, -45 - Math.random() * 55, 2.2, 22, 'rgba(120, 113, 108, 0.78)');
        }
        this.spawnText(px, py - 42, '☢ NUCLEAR DETONATION', '#fef08a');
        break;
      case 'scorch':
        this.scorches.push({ x: px, y: py, radius: 18 + Math.random() * 10, alpha: 0.48 });
        if (this.scorches.length > 35) this.scorches.shift();
        break;
    }
  }

  start() {
    if (this.rafId) return;
    this.lastFrameTs = performance.now();
    const loop = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
      this.lastFrameTs = ts;
      this.fpsSamples.push(1 / dt);
      if (this.fpsSamples.length > 25) this.fpsSamples.shift();
      this.fps = Math.round(this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length);

      this.update(dt, ts);
      this.render(ts / 1000);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private update(dt: number, now: number) {
    // Interpolate units smoothly between 10 Hz ticks (100 ms interval)
    const alpha = Math.min(1, (now - this.lastSnapTime) / 105);
    for (const iu of this.interpUnits.values()) {
      iu.x = iu.prevX + (iu.currX - iu.prevX) * alpha;
      iu.y = iu.prevY + (iu.currY - iu.prevY) * alpha;
      const speedMag = Math.hypot(iu.state.vx, iu.state.vy);
      // Dust speck behind moving units & caravans
      if (speedMag > 0.2 && iu.state.type !== 'fighter' && iu.state.type !== 'bomber') {
        const rate = iu.state.type === 'caravan' ? 6 : 3.2;
        if (Math.random() < dt * rate) {
          this.spawnParticle(
            iu.x * TILE_PX,
            iu.y * TILE_PX + 6,
            (Math.random() - 0.5) * 12,
            -5 - Math.random() * 5,
            0.45,
            iu.state.type === 'caravan' ? 3.2 : 2.3,
            'rgba(214,195,160,0.52)',
          );
        }
      }
      // Build hammering sparks
      if (iu.state.state === 'build' && Math.random() < dt * 7) {
        this.spawnParticle(
          iu.x * TILE_PX + (Math.random() - 0.5) * 10,
          iu.y * TILE_PX - 8,
          (Math.random() - 0.5) * 28,
          -18 - Math.random() * 14,
          0.35,
          2.6,
          Math.random() < 0.5 ? '#fbbf24' : '#d6b48c',
        );
      }
      // Gathering resource chips
      if (iu.state.state === 'gather' && Math.random() < dt * 5.5) {
        const chipColor =
          iu.state.gatherResource === 'timber' ? '#4ade80'
            : iu.state.gatherResource === 'metal' ? '#cbd5e1'
              : iu.state.gatherResource === 'food' ? '#fde047'
                : '#38bdf8';
        this.spawnParticle(
          iu.x * TILE_PX + (Math.random() - 0.5) * 8,
          iu.y * TILE_PX - 6,
          (Math.random() - 0.5) * 24,
          -16 - Math.random() * 12,
          0.42,
          2.5,
          chipColor,
        );
      }
    }

    // Subtle ambient smoke rising from active working buildings
    if (this.snapshot) {
      for (const b of this.snapshot.buildings) {
        if (!b.built) continue;
        if ((b.type === 'woodcutter' || b.type === 'smelter' || b.type === 'refinery' || b.type === 'city') && Math.random() < dt * 1.4) {
          this.spawnParticle(
            (b.tx + b.size * 0.65) * TILE_PX,
            b.ty * TILE_PX + 2,
            (Math.random() - 0.3) * 8,
            -14 - Math.random() * 8,
            1.1,
            4.5,
            'rgba(226, 232, 240, 0.28)',
          );
        }
      }
    }

    // Update particles
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      if (p.isRing) {
        p.size += dt * 165;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
    }

    // Update projectiles
    for (const pr of this.projectiles) {
      if (!pr.active) continue;
      pr.t += dt / pr.dur;
      if (pr.t >= 1) pr.active = false;
    }

    // Update floating texts
    for (const ft of this.floatingTexts) {
      if (!ft.active) continue;
      ft.life -= dt;
      ft.y -= dt * 26;
      if (ft.life <= 0) ft.active = false;
    }

    if (this.shakeMag > 0) this.shakeMag = Math.max(0, this.shakeMag - dt * 16);
    if (this.whiteoutAlpha > 0) this.whiteoutAlpha = Math.max(0, this.whiteoutAlpha - dt * 1.1);
    if (this.ageGlowAlpha > 0) this.ageGlowAlpha = Math.max(0, this.ageGlowAlpha - dt * 0.45);
    for (let i = this.upgradeWaves.length - 1; i >= 0; i--) {
      this.upgradeWaves[i].life -= dt;
      if (this.upgradeWaves[i].life <= 0) this.upgradeWaves.splice(i, 1);
    }
  }

  private render(timeSec: number) {
    const ctx = this.ctx;
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    let placementLabel: string | null = null;
    let placementLabelX = 0;
    let placementLabelY = 0;
    let placementLabelValid = true;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, vw, vh);

    if (!this.mapData || !this.terrainCanvas) return;

    const shakeX = this.shakeMag > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const shakeY = this.shakeMag > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;

    ctx.save();
    ctx.translate(vw * 0.5 + shakeX, vh * 0.5 + shakeY);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    const { width: mapW, height: mapH, wPx: worldW, hPx: worldH } = this.worldDims();

    // 1. Static cached terrain canvas
    ctx.drawImage(this.terrainCanvas, 0, 0);

    // Subtle framed map border so world boundaries read clearly against the viewport backdrop
    ctx.strokeStyle = 'rgba(212, 180, 120, 0.58)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-2, -2, worldW + 4, worldH + 4);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, worldW, worldH);

    // 2. Dynamic Caravan road overlay
    if (this.roadCanvas) {
      ctx.drawImage(this.roadCanvas, 0, 0);
    }

    // 3. Scorch decals
    for (const sc of this.scorches) {
      ctx.fillStyle = `rgba(20, 18, 16, ${sc.alpha})`;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, sc.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    const snap = this.snapshot;
    if (snap) {
      // Compute visible tile bounds for culling
      const minX = Math.max(0, Math.floor((this.camera.x - vw / (2 * this.camera.zoom)) / TILE_PX) - 1);
      const maxX = Math.min(mapW - 1, Math.ceil((this.camera.x + vw / (2 * this.camera.zoom)) / TILE_PX) + 1);
      const minY = Math.max(0, Math.floor((this.camera.y - vh / (2 * this.camera.zoom)) / TILE_PX) - 1);
      const maxY = Math.min(mapH - 1, Math.ceil((this.camera.y + vh / (2 * this.camera.zoom)) / TILE_PX) + 1);

      // Lightweight animated water wave crests & sunlight glints (visible water tiles only)
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.24)';
      ctx.lineWidth = 1.4;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          if (this.mapData.tiles[y * mapW + x] !== 'water') continue;
          const phase = timeSec * 1.6 + x * 0.85 + y * 0.6;
          const drift = Math.sin(phase) * 5;
          const px = x * TILE_PX + 10 + drift;
          const py = y * TILE_PX + 16 + Math.cos(phase * 0.7) * 3;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + 9, py - 2.6, px + 18, py);
          ctx.stroke();
          if (((x * 7 + y * 13) & 3) === 0) {
            const gx = x * TILE_PX + 28 - drift * 0.7;
            const gy = y * TILE_PX + 34;
            ctx.beginPath();
            ctx.moveTo(gx, gy);
            ctx.lineTo(gx + 10, gy);
            ctx.stroke();
          }
        }
      }

      // Territory color and borders stay underneath depth-sorted world objects.
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const ownerId = snap.territory[y * mapW + x];
          if (!ownerId) continue;
          const player = this.playerById.get(ownerId);
          if (!player) continue;
          const px = x * TILE_PX;
          const py = y * TILE_PX;
          ctx.fillStyle = NATIONS[player.nation].fillRgba;
          ctx.fillRect(px, py, TILE_PX, TILE_PX);
          ctx.strokeStyle = NATIONS[player.nation].borderColor;
          ctx.lineWidth = 2.6;
          ctx.setLineDash(TERRITORY_DASH);
          if (y === 0 || snap.territory[(y - 1) * mapW + x] !== ownerId) {
            ctx.beginPath(); ctx.moveTo(px, py + 1); ctx.lineTo(px + TILE_PX, py + 1); ctx.stroke();
          }
          if (y === mapH - 1 || snap.territory[(y + 1) * mapW + x] !== ownerId) {
            ctx.beginPath(); ctx.moveTo(px, py + TILE_PX - 1); ctx.lineTo(px + TILE_PX, py + TILE_PX - 1); ctx.stroke();
          }
          if (x === 0 || snap.territory[y * mapW + x - 1] !== ownerId) {
            ctx.beginPath(); ctx.moveTo(px + 1, py); ctx.lineTo(px + 1, py + TILE_PX); ctx.stroke();
          }
          if (x === mapW - 1 || snap.territory[y * mapW + x + 1] !== ownerId) {
            ctx.beginPath(); ctx.moveTo(px + TILE_PX - 1, py); ctx.lineTo(px + TILE_PX - 1, py + TILE_PX); ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);

      // Rare Resource sites (gleaming gem/resource markers for Merchants)
      if (snap.rareResources && snap.rareResources.length > 0) {
        const claimedSites = new Set<string>();
        for (const u of snap.units) {
          if (u.type === 'merchant' && u.merchantSite) {
            claimedSites.add(u.merchantSite.x + ',' + u.merchantSite.y);
          }
        }
        const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.0);
        for (const site of snap.rareResources) {
          if (site.x < minX - 1 || site.x > maxX + 1 || site.y < minY - 1 || site.y > maxY + 1) continue;
          const info = RARE_RESOURCE_INFO[site.kind];
          if (!info) continue;
          const cx = (site.x + 0.5) * TILE_PX;
          const cy = (site.y + 0.5) * TILE_PX;
          const claimed = claimedSites.has(site.x + ',' + site.y);

          // Soft pulsing halo
          ctx.save();
          ctx.globalAlpha = 0.22 + pulse * 0.14;
          ctx.fillStyle = info.color;
          ctx.beginPath();
          ctx.arc(cx, cy, 13 + pulse * 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Claimed golden ring + Rise of Nations oasis trading stall when a Merchant is working this site
          if (claimed) {
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, 15, 0, Math.PI * 2);
            ctx.stroke();

            // Lightweight bazaar trading tent / oasis shop beside the rare resource
            const stallSprite = gameAssets.getResource('merchant_oasis_stall');
            if (stallSprite) {
              // Manifest sprite (merchant_oasis_stall.webp); the striped bazaar tent below is the fallback.
              const stallImg = stallSprite.image;
              const stallW = 32 * stallSprite.scale;
              const stallH = stallW * (stallImg.naturalHeight > 0 ? stallImg.naturalHeight / stallImg.naturalWidth : 0.78);
              ctx.drawImage(stallImg, cx + 18 - stallW * 0.5, cy + 8 - stallH, stallW, stallH);
            } else {
            const sx = cx + 16;
            const sy = cy - 4;
            ctx.save();
            ctx.translate(sx, sy);
            // Woven rug & shadow base
            ctx.fillStyle = 'rgba(120, 53, 15, 0.72)';
            ctx.fillRect(-10, 2, 20, 8);
            // Wooden stall posts & counter
            ctx.fillStyle = '#78350f';
            ctx.fillRect(-9, -4, 2, 11);
            ctx.fillRect(7, -4, 2, 11);
            ctx.fillStyle = '#92400e';
            ctx.fillRect(-8, 1, 16, 5);
            // Striped red & cream bazaar awning
            ctx.fillStyle = '#dc2626';
            ctx.beginPath();
            ctx.moveTo(-11, -3);
            ctx.lineTo(0, -11);
            ctx.lineTo(11, -3);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#fef3c7';
            ctx.beginPath();
            ctx.moveTo(-5, -3);
            ctx.lineTo(0, -11);
            ctx.lineTo(5, -3);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = '#451a03';
            ctx.lineWidth = 1.1;
            ctx.stroke();
            // Warm glowing trading lantern & spice/goods crate
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.arc(0, -1, 2.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = info.color;
            ctx.fillRect(-5, 2, 4, 3);
            ctx.fillRect(1, 2, 4, 3);
            ctx.restore();
            }
          }

          // Distinct themed Rise of Nations Rare Resource icon per kind
          // Manifest sprite (rare_<kind>.webp) when loaded; otherwise the procedural canvas icon below.
          const rareSprite = gameAssets.getResource('rare_' + site.kind);
          if (rareSprite) {
            const rareImg = rareSprite.image;
            const rareW = 30 * rareSprite.scale;
            const rareH = rareW * (rareImg.naturalHeight > 0 ? rareImg.naturalHeight / rareImg.naturalWidth : 0.76);
            ctx.drawImage(rareImg, cx - rareW * 0.5, cy + 9 - rareH, rareW, rareH);
          } else {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.6;
          if (site.kind === 'spices') {
            ctx.fillStyle = '#b45309';
            ctx.beginPath(); ctx.ellipse(-4, 2, 5.5, 6.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#d97706';
            ctx.beginPath(); ctx.ellipse(4.5, 3, 5, 5.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#facc15';
            ctx.beginPath(); ctx.arc(-4, -3, 3.5, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ef4444';
            ctx.beginPath(); ctx.arc(4.5, -1.5, 3, 0, Math.PI * 2); ctx.fill();
          } else if (site.kind === 'dyes') {
            ctx.fillStyle = '#78350f';
            ctx.beginPath(); ctx.ellipse(-4.5, 3, 5.2, 3.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.ellipse(4.5, 3, 5.2, 3.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#d946ef';
            ctx.beginPath(); ctx.ellipse(-4.5, 1.5, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath(); ctx.ellipse(4.5, 1.5, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
          } else if (site.kind === 'silk') {
            ctx.fillStyle = '#e11d48';
            ctx.fillRect(-9, -4, 18, 6); ctx.strokeRect(-9, -4, 18, 6);
            ctx.fillStyle = '#fb7185';
            ctx.fillRect(-7, 1, 16, 5.5); ctx.strokeRect(-7, 1, 16, 5.5);
            ctx.fillStyle = '#fde047';
            ctx.fillRect(-2, -4, 3.5, 10.5);
          } else if (site.kind === 'furs') {
            ctx.fillStyle = '#92400e';
            ctx.beginPath(); ctx.ellipse(0, 1, 9, 6.5, -0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.fillStyle = '#d97706';
            ctx.beginPath(); ctx.ellipse(0, -1, 6.5, 4.2, -0.2, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#fef3c7'; ctx.lineWidth = 1.4;
            ctx.beginPath(); ctx.moveTo(-3, -5); ctx.lineTo(3, 6); ctx.stroke();
          } else if (site.kind === 'salt') {
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(-8, -1, 8, 7); ctx.strokeRect(-8, -1, 8, 7);
            ctx.fillStyle = '#e2e8f0';
            ctx.fillRect(0, -1, 8, 7); ctx.strokeRect(0, -1, 8, 7);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(-4, -7, 8, 6.5); ctx.strokeRect(-4, -7, 8, 6.5);
          } else {
            ctx.fillStyle = info.color;
            ctx.beginPath();
            ctx.moveTo(0, -10); ctx.lineTo(9, 0); ctx.lineTo(0, 10); ctx.lineTo(-9, 0); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
            ctx.beginPath();
            ctx.moveTo(0, -6.5); ctx.lineTo(4.5, -1); ctx.lineTo(0, 1.5); ctx.lineTo(-4.5, -1); ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
          }

          // Compact label when zoomed in or claimed
          if (claimed || this.camera.zoom >= 0.72) {
            ctx.save();
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'center';
            const label = info.name;
            const lw = ctx.measureText(label).width + 8;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
            ctx.fillRect(cx - lw * 0.5, cy + 12, lw, 12);
            ctx.fillStyle = info.color;
            ctx.fillText(label, cx, cy + 21);
            ctx.restore();
          }
        }
      }

      // 5b. Ocean Fish, Whale & Offshore Oil sites (lightweight canvas icons)
      if (snap.waterResources && snap.waterResources.length > 0) {
        const wPulse = Math.sin(timeSec * 2.6);
        for (const wn of snap.waterResources) {
          if (wn.x < minX - 1 || wn.x > maxX + 1 || wn.y < minY - 1 || wn.y > maxY + 1) continue;
          const cx = (wn.x + 0.5) * TILE_PX;
          const cy = (wn.y + 0.5) * TILE_PX;
          ctx.save();
          ctx.translate(cx, cy);
          if (wn.kind === 'fish') {
            const seed = (wn.x * 13 + wn.y * 7) * 0.37;
            // Expanding concentric water ripple rings (lightweight, no shadowBlur)
            for (let rIdx = 0; rIdx < 2; rIdx++) {
              const p = (timeSec * 0.45 + rIdx * 0.5 + seed * 0.1) % 1;
              const rx = 8 + p * 14;
              const ry = 5 + p * 8.5;
              ctx.strokeStyle = `rgba(186, 230, 253, ${(0.55 * (1 - p)).toFixed(2)})`;
              ctx.lineWidth = 1.3;
              ctx.beginPath();
              ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
              ctx.stroke();
            }
            // 3 shimmering fish silhouettes swimming smoothly in a gentle circle
            for (let f = 0; f < 3; f++) {
              const a = timeSec * 1.35 + seed + f * ((Math.PI * 2) / 3);
              const orbitX = 9.5;
              const orbitY = 5.6;
              const fx = Math.cos(a) * orbitX;
              const fy = Math.sin(a) * orbitY;
              const heading = Math.atan2(Math.cos(a) * orbitY, -Math.sin(a) * orbitX);
              ctx.save();
              ctx.translate(fx, fy);
              ctx.rotate(heading);
              ctx.fillStyle = f === 0 ? '#f0f9ff' : '#bae6fd';
              ctx.beginPath();
              ctx.ellipse(0, 0, 4.4, 1.75, 0, 0, Math.PI * 2);
              ctx.fill();
              // Tiny tail fin
              ctx.beginPath();
              ctx.moveTo(-3.8, 0);
              ctx.lineTo(-6.6, -2.1);
              ctx.lineTo(-6.6, 2.1);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          } else if (wn.kind === 'whale') {
            ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
            ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.ellipse(0, 2, 16 + wPulse * 2, 10 + wPulse, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = '#1e3a8a';
            ctx.strokeStyle = '#93c5fd';
            ctx.lineWidth = 1.1;
            ctx.beginPath(); ctx.ellipse(-1, 2, 10, 5, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(8, 1); ctx.lineTo(14, -5); ctx.lineTo(13, 3); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
            ctx.beginPath(); ctx.moveTo(-4, -3); ctx.quadraticCurveTo(-8, -11, -11, -8); ctx.moveTo(-4, -3); ctx.quadraticCurveTo(-1, -11, 2, -8); ctx.stroke();
          } else {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
            ctx.beginPath(); ctx.ellipse(0, 4, 15, 9, 0.2, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
            ctx.lineWidth = 1.3;
            ctx.stroke();
            ctx.fillStyle = '#475569';
            ctx.strokeStyle = '#cbd5e1';
            ctx.fillRect(-8, -2, 16, 7); ctx.strokeRect(-8, -2, 16, 7);
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.moveTo(-4, -2); ctx.lineTo(0, -13); ctx.lineTo(4, -2); ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 5c. Ancient Ruins (weathered stone columns with golden shimmer when unclaimed)
      if (snap.ancientRuins && snap.ancientRuins.length > 0) {
        const rPulse = 0.5 + 0.5 * Math.sin(timeSec * 3.2);
        for (const ruin of snap.ancientRuins) {
          if (ruin.claimed) continue;
          if (ruin.x < minX - 1 || ruin.x > maxX + 1 || ruin.y < minY - 1 || ruin.y > maxY + 1) continue;
          const cx = (ruin.x + 0.5) * TILE_PX;
          const cy = (ruin.y + 0.5) * TILE_PX;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.fillStyle = 'rgba(253, 224, 71, ' + (0.16 + rPulse * 0.14).toFixed(2) + ')';
          ctx.beginPath(); ctx.arc(0, 0, 15 + rPulse * 2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#d6d3d1';
          ctx.strokeStyle = '#44403c';
          ctx.lineWidth = 1.4;
          ctx.fillRect(-10, -4, 4.5, 11); ctx.strokeRect(-10, -4, 4.5, 11);
          ctx.fillRect(-2.2, -8, 4.5, 15); ctx.strokeRect(-2.2, -8, 4.5, 15);
          ctx.fillRect(5.5, -2, 4.5, 9); ctx.strokeRect(5.5, -2, 4.5, 9);
          ctx.fillStyle = '#a8a29e';
          ctx.fillRect(-11, -9, 14, 3.5); ctx.strokeRect(-11, -9, 14, 3.5);
          ctx.restore();
        }
      }

      // Selected caravan route highlight.
      for (const uid of this.selectedUnitIds) {
        const iu = this.interpUnits.get(uid);
        if (iu?.state.type === 'caravan' && iu.state.caravan) {
          const c1 = snap.buildings.find((b) => b.id === iu.state.caravan!.fromCityId);
          const c2 = snap.buildings.find((b) => b.id === iu.state.caravan!.toCityId);
          if (c1 && c2) {
            const x1 = (c1.tx + c1.size * 0.5) * TILE_PX;
            const y1 = (c1.ty + c1.size * 0.5) * TILE_PX;
            const x2 = (c2.tx + c2.size * 0.5) * TILE_PX;
            const y2 = (c2.ty + c2.size * 0.5) * TILE_PX;
            ctx.save();
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 6]);
            ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
            ctx.save();
            ctx.globalAlpha = 0.85;
            ctx.fillStyle = '#0f172a';
            ctx.fillRect((x1 + x2) * 0.5 - 36, (y1 + y2) * 0.5 - 10, 72, 19);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1;
            ctx.strokeRect((x1 + x2) * 0.5 - 36, (y1 + y2) * 0.5 - 10, 72, 19);
            ctx.fillStyle = '#fde047';
            ctx.font = 'bold 10px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`+${iu.state.caravan.wealthPerTick}W / trip`, (x1 + x2) * 0.5, (y1 + y2) * 0.5 + 3);
            ctx.restore();
          }
        }
      }

      // Selected production building rally point indicator (subtle dashed line + flag).
      if (this.selectedBuildingId) {
        const selB = snap.buildings.find((b) => b.id === this.selectedBuildingId);
        if (selB && selB.ownerId === this.myPlayerId && selB.rallyPoint) {
          const bx = (selB.tx + selB.size * 0.5) * TILE_PX;
          const by = (selB.ty + selB.size * 0.5) * TILE_PX;
          const rx = selB.rallyPoint.x * TILE_PX;
          const ry = selB.rallyPoint.y * TILE_PX;
          ctx.save();
          ctx.globalAlpha = 0.6;
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 5]);
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(rx, ry); ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = '#e0f2fe';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, ry - 16); ctx.stroke();
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath(); ctx.moveTo(rx, ry - 16); ctx.lineTo(rx + 11, ry - 12); ctx.lineTo(rx, ry - 8); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      }

      // Painter's algorithm: trees, mountains, buildings, and ground units share one Y-sorted pass.
      for (let i = 0; i < this.sceneItems.length; i++) {
        const item = this.sceneItems[i];
        if (item.kind === 'terrain') {
          item.sortY = item.feature!.bottomY;
        } else if (item.kind === 'building') {
          const building = item.building!;
          item.sortY = (building.ty + building.size) * TILE_PX;
        } else {
          item.sortY = item.unit!.y * TILE_PX + 5;
        }
      }
      this.sceneItems.sort(compareSceneItems);

      // Single O(units) pre-pass for economy worker counts (replaces O(buildings * units) nested scan for M1 8GB perf)
      const econWorkerCounts = new Map<string, number>();
      for (const iuCheck of this.interpUnits.values()) {
        const su = iuCheck.state;
        if (su.type !== 'citizen' || su.state !== 'gather') continue;
        if (su.targetId) {
          econWorkerCounts.set(su.targetId, (econWorkerCounts.get(su.targetId) ?? 0) + 1);
        }
      }

      for (let i = 0; i < this.sceneItems.length; i++) {
        const item = this.sceneItems[i];
        if (item.kind === 'terrain') {
          const feature = item.feature!;
          if (feature.tx < minX - 1 || feature.tx > maxX + 1 || feature.ty < minY - 1 || feature.ty > maxY + 1) continue;
          drawTerrainFeature(ctx, feature, gameAssets);
          continue;
        }
        if (item.kind === 'building') {
          const b = item.building!;
          if (b.tx + b.size < minX || b.tx > maxX || b.ty + b.size < minY || b.ty > maxY) continue;
          const player = this.playerById.get(b.ownerId);
          if (!player) continue;
          const px = b.tx * TILE_PX;
          const py = b.ty * TILE_PX;
          const pw = b.size * TILE_PX;
          const ph = b.size * TILE_PX;
          if (b.id === this.selectedBuildingId) {
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = 3;
            ctx.strokeRect(px - 2, py - 2, pw + 4, ph + 4);
          }
          drawBuildingSilhouette(ctx, b, player.age, player.color, px, py, pw, ph, timeSec, gameAssets);
          // Lightweight active work-site props for Lumber Mills / Woodcutters, Mines & Farms
          if (b.built && (b.type === 'woodcutter' || b.type === 'lumber_mill' || b.type === 'mine' || b.type === 'farm')) {
            ctx.save();
            const propX = px + pw - 9;
            const propY = py + ph - 7;
            if (b.type === 'woodcutter' || b.type === 'lumber_mill') {
              // Stacked timber logs & lumber crates
              ctx.fillStyle = '#78350f';
              ctx.strokeStyle = '#291507';
              ctx.lineWidth = 0.9;
              for (const [lx, ly] of [[-5, 1], [-1, 1], [3, 1], [-3, -2.5], [1, -2.5]]) {
                ctx.fillRect(propX + lx - 3, propY + ly - 1.5, 6, 3);
                ctx.strokeRect(propX + lx - 3, propY + ly - 1.5, 6, 3);
              }
            } else if (b.type === 'mine') {
              // Mini ore cart & metallic ore heap
              ctx.fillStyle = '#475569';
              ctx.strokeStyle = '#0f172a';
              ctx.lineWidth = 1;
              ctx.fillRect(propX - 7, propY - 3, 11, 6);
              ctx.strokeRect(propX - 7, propY - 3, 11, 6);
              ctx.fillStyle = '#cbd5e1';
              ctx.beginPath();
              ctx.arc(propX - 2, propY - 3, 3.5, Math.PI, 0);
              ctx.fill();
            } else if (b.type === 'farm') {
              // Golden hay bales & grain sacks
              ctx.fillStyle = '#eab308';
              ctx.strokeStyle = '#713f12';
              ctx.lineWidth = 0.9;
              ctx.fillRect(propX - 7, propY - 2, 6, 4.5);
              ctx.strokeRect(propX - 7, propY - 2, 6, 4.5);
              ctx.fillStyle = '#facc15';
              ctx.fillRect(propX - 1, propY - 3, 5.5, 5);
              ctx.strokeRect(propX - 1, propY - 3, 5.5, 5);
            }
            ctx.restore();
          }
          // Airbase hangar capacity badge (✈ X/4 or X/5)
          if (b.built && b.type === 'airbase' && b.ownerId === this.myPlayerId) {
            const slots = player.techs.special['air_logistics_1'] ? 5 : 4;
            const assignedAir = snap.units.filter((u) => u.ownerId === b.ownerId && UNITS[u.type]?.isFlying && u.homeId === b.id).length;
            const isFull = assignedAir >= slots;
            const abx = px + 2;
            const aby = py + 2;
            ctx.fillStyle = 'rgba(12, 18, 30, 0.88)';
            ctx.fillRect(abx, aby, 36, 13);
            ctx.strokeStyle = isFull ? '#f59e0b' : '#38bdf8';
            ctx.lineWidth = 1.1;
            ctx.strokeRect(abx, aby, 36, 13);
            ctx.fillStyle = isFull ? '#fde68a' : '#e0f2fe';
            ctx.font = 'bold 9px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`✈ ${assignedAir}/${slots}`, abx + 18, aby + 9.5);
          }
          // Lightweight Age/Era tier badge (Roman numeral I..VIII) so buildings clearly show upgrade level
          if (b.built) {
            const ageLabel = GameRenderer.ROMAN_AGES[player.age] ?? String(player.age + 1);
            const badgeColor = AGES[player.age]?.accentColor ?? player.color;
            const bx = px + pw - 16;
            const by = py + 2;
            ctx.fillStyle = 'rgba(12, 16, 23, 0.88)';
            ctx.fillRect(bx, by, 14, 13);
            ctx.strokeStyle = badgeColor;
            ctx.lineWidth = 1.2;
            ctx.strokeRect(bx, by, 14, 13);
            ctx.fillStyle = '#fef3c7';
            ctx.font = 'bold 8px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(ageLabel, bx + 7, by + 9.5);
          }
          if (b.type === 'city' && b.built) {
            // Animated waving nation flag banner above every city
            const fx = px + pw * 0.5;
            const fy = py - 24;
            const wave = Math.sin(timeSec * 4.5 + b.tx) * 2.5;
            ctx.strokeStyle = '#2c2218';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(fx, py + 2);
            ctx.lineTo(fx, fy);
            ctx.stroke();
            ctx.fillStyle = player.color;
            ctx.strokeStyle = b.isCapital ? '#fde047' : '#ffffff';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(fx, fy);
            ctx.quadraticCurveTo(fx + 10, fy - 2 + wave, fx + 20, fy + 3 + wave * 0.7);
            ctx.lineTo(fx + 16, fy + 8 + wave * 0.5);
            ctx.lineTo(fx + 20, fy + 13 + wave * 0.7);
            ctx.quadraticCurveTo(fx + 10, fy + 11 + wave, fx, fy + 13);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // City nameplate with nation color swatch
            const label = `${b.isCapital ? '★ ' : ''}${b.cityName ?? 'City'}`;
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            const tw = ctx.measureText(label).width + 22;
            const lx = px + pw * 0.5 - tw * 0.5;
            ctx.fillStyle = 'rgba(15, 13, 10, 0.84)';
            ctx.fillRect(lx, py + ph - 2, tw, 17);
            ctx.fillStyle = player.color;
            ctx.fillRect(lx, py + ph - 2, 6, 17);
            ctx.strokeStyle = b.isCapital ? '#fde047' : player.color;
            ctx.lineWidth = 1;
            ctx.strokeRect(lx, py + ph - 2, tw, 17);
            ctx.fillStyle = b.isCapital ? '#fde047' : '#f5f0e6';
            ctx.fillText(label, px + pw * 0.5 + 3, py + ph + 10);

            if (b.assimilationTimer && b.assimilationTimer > 0) {
              const pct = Math.max(0, Math.min(1, 1 - b.assimilationTimer / 25));
              const abw = pw - 4;
              ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
              ctx.fillRect(px + 2, py - 14, abw, 11);
              ctx.fillStyle = '#f59e0b';
              ctx.fillRect(px + 3, py - 13, (abw - 2) * pct, 9);
              ctx.fillStyle = '#ffffff';
              ctx.font = 'bold 8px sans-serif';
              ctx.fillText('Assimilating ' + Math.ceil(b.assimilationTimer) + 's', px + pw * 0.5, py - 6);
            }
          }
          if (!b.built || b.hp < b.maxHp || b.id === this.selectedBuildingId) {
            const bw = pw - 10;
            const pct = b.built ? Math.max(0, b.hp / b.maxHp) : b.buildProgress;
            ctx.fillStyle = 'rgba(0,0,0,0.78)';
            ctx.fillRect(px + 5, py - 9, bw, 6);
            ctx.fillStyle = b.built ? (pct > 0.5 ? '#22c55e' : '#ef4444') : '#f59e0b';
            ctx.fillRect(px + 5, py - 9, bw * pct, 6);
            if (!b.built) {
              ctx.font = 'bold 9px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillStyle = '#fef08a';
              ctx.fillText(`⚒ ${Math.round(pct * 100)}%`, px + pw * 0.5, py - 12);
            }
          }
          if (b.built && (b.type === 'farm' || b.type === 'woodcutter' || b.type === 'mine' || b.type === 'oil_well')) {
            const maxW = (b.type === 'woodcutter' || b.type === 'mine') ? 5 : 1;
            const workers = econWorkerCounts.get(b.id) ?? 0;
            if (workers > 0 || b.ownerId === this.myPlayerId) {
              const full = workers >= maxW;
              ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
              ctx.fillRect(px + 2, py + 2, 32, 13);
              ctx.strokeStyle = full ? '#4ade80' : '#fbbf24';
              ctx.lineWidth = 1;
              ctx.strokeRect(px + 2, py + 2, 32, 13);
              ctx.fillStyle = full ? '#bbf7d0' : '#fef3c7';
              ctx.font = 'bold 8.5px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(`👷${workers}/${maxW}`, px + 18, py + 11.5);
            }
          }
          if (b.built && b.queue.length > 0) {
            const itemProd = b.queue[0];
            const prodPct = Math.max(0, Math.min(1, itemProd.progress / Math.max(0.01, itemProd.duration)));
            const bw = pw - 12;
            const barY = b.type === 'city' ? py + ph + 17 : py + ph + 3;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
            ctx.fillRect(px + 6, barY, bw, 4.5);
            ctx.fillStyle = '#38bdf8';
            ctx.fillRect(px + 6, barY, bw * prodPct, 4.5);
          }
          continue;
        }

        const iu = item.unit!;
        if (UNITS[iu.state.type]?.isFlying) continue;
        const mePlayer = this.myPlayerId ? this.playerById.get(this.myPlayerId) : undefined;
        const isFriendlyUnit = iu.state.ownerId === this.myPlayerId || Boolean(mePlayer?.allies.includes(iu.state.ownerId));
        if (!isFriendlyUnit && (iu.state.stealthed || !this.isTileVisible(iu.x, iu.y))) continue;
        if (iu.x < minX - 1 || iu.x > maxX + 1 || iu.y < minY - 1 || iu.y > maxY + 1) continue;
        const player = this.playerById.get(iu.state.ownerId);
        if (!player) continue;
        const isNaval = Boolean(UNITS[iu.state.type]?.isNaval);
        const isEmbarked = Boolean(iu.state.embarked);
        const ux = iu.x * TILE_PX;
        let uy = iu.y * TILE_PX;
        if (isNaval || isEmbarked) {
          const speed = Math.hypot(iu.state.vx, iu.state.vy);
          uy += Math.sin(timeSec * 3.2 + iu.x * 0.9) * 1.6;
          if (speed > 0.15) {
            const ang = iu.state.facing || Math.atan2(iu.state.vy, iu.state.vx);
            ctx.save();
            ctx.translate(ux, uy + 4);
            ctx.rotate(ang);
            ctx.strokeStyle = 'rgba(224, 242, 254, 0.58)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-6, 0);
            ctx.lineTo(-24 - Math.sin(timeSec * 8) * 3, -9);
            ctx.moveTo(-6, 0);
            ctx.lineTo(-24 - Math.cos(timeSec * 8) * 3, 9);
            ctx.stroke();
            ctx.restore();
          }
          if (isEmbarked) {
            ctx.save();
            ctx.translate(ux, uy + 6);
            ctx.rotate(iu.state.facing || 0);
            ctx.fillStyle = '#78350f';
            ctx.strokeStyle = '#fde68a';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(-14, -6);
            ctx.lineTo(10, -6);
            ctx.lineTo(16, 0);
            ctx.lineTo(10, 6);
            ctx.lineTo(-14, 6);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
        drawUnitSprite(
          ctx, iu.state, player.age, player.color,
          ux, uy,
          timeSec, this.selectedUnitIds.has(iu.state.id), gameAssets,
        );
        // Job-specific lightweight Citizen work animations & Idle indicator
        if (iu.state.type === 'citizen') {
          const swing = Math.sin(timeSec * 8.5 + iu.x * 2.1);
          if (iu.state.state === 'gather') {
            ctx.save();
            ctx.translate(ux + 7, uy - 5);
            ctx.rotate(-0.4 + swing * 0.75);
            if (iu.state.gatherResource === 'timber') {
              // Axe chopping swing + wood-chip fleck
              ctx.strokeStyle = '#92400e';
              ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -8); ctx.stroke();
              ctx.fillStyle = '#cbd5e1';
              ctx.fillRect(0, -9, 5, 4);
              if (swing > 0.7) {
                ctx.fillStyle = '#fde68a';
                ctx.fillRect(5, -6, 2.5, 2.5);
              }
            } else if (iu.state.gatherResource === 'metal') {
              // Pickaxe strike + stone/iron spark
              ctx.strokeStyle = '#78350f';
              ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -8); ctx.stroke();
              ctx.strokeStyle = '#e2e8f0';
              ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(-4, -7); ctx.lineTo(5, -7); ctx.stroke();
              if (swing > 0.72) {
                ctx.fillStyle = '#fef08a';
                ctx.beginPath(); ctx.arc(5, -6, 2.2, 0, Math.PI * 2); ctx.fill();
              }
            } else if (iu.state.gatherResource === 'food') {
              // Farm hoe/scythe reaping motion + golden grain fleck
              ctx.strokeStyle = '#a16207';
              ctx.lineWidth = 1.8;
              ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, -7); ctx.stroke();
              ctx.strokeStyle = '#fef08a';
              ctx.lineWidth = 1.6;
              ctx.beginPath(); ctx.arc(2, -6, 4, -Math.PI * 0.5, Math.PI * 0.3); ctx.stroke();
            }
            ctx.restore();
          } else if (iu.state.state === 'build') {
            // Hammering construction/repair animation
            ctx.save();
            ctx.translate(ux + 7, uy - 6);
            ctx.rotate(-0.3 + swing * 0.8);
            ctx.strokeStyle = '#78350f';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -7); ctx.stroke();
            ctx.fillStyle = '#94a3b8';
            ctx.fillRect(-3, -9, 6, 3.5);
            ctx.restore();
          } else if (iu.state.state === 'idle' && iu.state.ownerId === this.myPlayerId) {
            // Subtle pulsing idle indicator so idle citizens are immediately spotted & clickable
            const pulse = 0.55 + 0.45 * Math.sin(timeSec * 4.5);
            ctx.fillStyle = `rgba(251, 191, 36, ${pulse.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(ux, uy - 21, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
        // Lightweight Aircraft Carrier deck count badge (always visible on friendly carriers, amber when full)
        if (iu.state.type === 'aircraft_carrier' && isFriendlyUnit) {
          const storedCount = iu.state.storedAircraftIds?.length ?? 0;
          const isFull = storedCount >= CARRIER_HANGAR_SLOTS;
          const bx = ux - 19;
          const by = uy - 34;
          ctx.fillStyle = 'rgba(12, 18, 30, 0.88)';
          ctx.fillRect(bx, by, 38, 13);
          ctx.strokeStyle = isFull ? '#f59e0b' : storedCount > 0 ? '#38bdf8' : '#64748b';
          ctx.lineWidth = 1.1;
          ctx.strokeRect(bx, by, 38, 13);
          ctx.fillStyle = isFull ? '#fde68a' : '#e0f2fe';
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`✈ ${storedCount}/${CARRIER_HANGAR_SLOTS}`, ux, by + 9.5);
        }
      }

      // Air units remain above ground silhouettes and use the existing screen-space altitude cue.
      const meAirPlayer = this.myPlayerId ? this.playerById.get(this.myPlayerId) : undefined;
      for (const iu of this.interpUnits.values()) {
        if (!UNITS[iu.state.type]?.isFlying) continue;
        if (iu.state.storedOnCarrierId) continue;
        const isFriendlyAir = iu.state.ownerId === this.myPlayerId || Boolean(meAirPlayer?.allies.includes(iu.state.ownerId));
        if (!isFriendlyAir && !this.isTileVisible(iu.x, iu.y)) continue;
        if (iu.x < minX - 1 || iu.x > maxX + 1 || iu.y < minY - 1 || iu.y > maxY + 1) continue;
        const player = this.playerById.get(iu.state.ownerId);
        if (!player) continue;
        const ax = iu.x * TILE_PX;
        const ay = iu.y * TILE_PX;
        if (iu.state.patrolCenter && this.selectedUnitIds.has(iu.state.id)) {
          ctx.save();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.arc(iu.state.patrolCenter.x * TILE_PX, iu.state.patrolCenter.y * TILE_PX, 2.6 * TILE_PX, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        drawUnitSprite(
          ctx, iu.state, player.age, player.color,
          ax, ay,
          timeSec, this.selectedUnitIds.has(iu.state.id), gameAssets,
        );
        if (iu.state.fuel !== undefined && iu.state.maxFuel && iu.state.fuel < iu.state.maxFuel * 0.96) {
          const fp = Math.max(0, Math.min(1, iu.state.fuel / iu.state.maxFuel));
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fillRect(ax - 12, ay + 14, 24, 3.5);
          ctx.fillStyle = fp <= 0.2 ? '#ef4444' : fp <= 0.45 ? '#f59e0b' : '#38bdf8';
          ctx.fillRect(ax - 12, ay + 14, 24 * fp, 3.5);
        }
      }

      // 8. Missiles in flight
      for (const m of snap.missiles) {
        const mx = m.x * TILE_PX;
        const my = m.y * TILE_PX - Math.sin(m.progress * Math.PI) * 90;
        ctx.fillStyle = m.kind === 'nuke' ? '#ef4444' : '#f59e0b';
        ctx.beginPath();
        ctx.arc(mx, my, m.kind === 'nuke' ? 7 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.startX * TILE_PX, m.startY * TILE_PX);
        ctx.lineTo(mx, my);
        ctx.stroke();
      }
    }

    // 8b. Lightweight Rise of Nations Upgrade Wave shimmer rings
    for (const w of this.upgradeWaves) {
      const prog = 1 - w.life / w.maxLife;
      const radius = 14 + prog * w.maxR;
      const alpha = Math.max(0, (1 - prog) * 0.72);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = w.color;
      ctx.lineWidth = 4 * (1 - prog * 0.65);
      ctx.beginPath();
      ctx.arc(w.x, w.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(w.x, w.y, Math.max(4, radius * 0.78), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Viewport pixel bounds for projectile & particle culling (M1 8GB perf)
    const cullMinPxX = this.camera.x - vw / (2 * this.camera.zoom) - 72;
    const cullMaxPxX = this.camera.x + vw / (2 * this.camera.zoom) + 72;
    const cullMinPxY = this.camera.y - vh / (2 * this.camera.zoom) - 72;
    const cullMaxPxY = this.camera.y + vh / (2 * this.camera.zoom) + 72;

    // 9. Projectiles (parabolic arrow arcs, musket tracers, cannon shells)
    for (const pr of this.projectiles) {
      if (!pr.active) continue;
      const x = pr.sx + (pr.tx - pr.sx) * pr.t;
      const y = pr.sy + (pr.ty - pr.sy) * pr.t;
      if (x < cullMinPxX || x > cullMaxPxX || y < cullMinPxY || y > cullMaxPxY) continue;
      if (pr.kind === 'arrow') {
        const arc = Math.sin(pr.t * Math.PI) * 18;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x - (pr.tx - pr.sx) * 0.08, y - arc + 2);
        ctx.lineTo(x, y - arc);
        ctx.stroke();
      } else if (pr.kind === 'musket') {
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pr.sx, pr.sy);
        ctx.lineTo(x, y);
        ctx.stroke();
      } else {
        const arc = Math.sin(pr.t * Math.PI) * 34;
        const prevT = Math.max(0, pr.t - 0.14);
        const px0 = pr.sx + (pr.tx - pr.sx) * prevT;
        const py0 = pr.sy + (pr.ty - pr.sy) * prevT - Math.sin(prevT * Math.PI) * 34;
        // Bright smoke & fiery tracer so naval broadsides & artillery shells are clearly visible over dark water
        ctx.strokeStyle = 'rgba(253, 186, 116, 0.78)';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(px0, py0);
        ctx.lineTo(x, y - arc);
        ctx.stroke();
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(x, y - arc, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.arc(x, y - arc, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 10. Pooled particles & shockwave rings
    for (const p of this.particles) {
      if (!p.active) continue;
      if (p.x < cullMinPxX || p.x > cullMaxPxX || p.y < cullMinPxY || p.y > cullMaxPxY) continue;
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      if (p.isRing) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 5 * a;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 10b. Fog of War shroud (unexplored dark areas outside your mainland & vision)
    if (this.fogCanvas) {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.fogCanvas, 0, 0, worldW, worldH);
      ctx.restore();
    }

    // 11. Build placement ghost (with clear green/red footprint, corner brackets, forest/shore cue, and label below)
    if (this.buildMode) {
      const def = BUILDINGS[this.buildMode.type];
      const btx = this.buildMode.hoverTx;
      const bty = this.buildMode.hoverTy;
      const px = btx * TILE_PX;
      const py = bty * TILE_PX;
      const pw = def.size * TILE_PX;
      const valid = !this.buildMode.issue;

      // Contextual nearby resource highlight for Woodcutter (forest within 2 tiles)
      if (this.mapData && this.buildMode.type === 'woodcutter') {
        const minY = Math.max(0, bty - 2);
        const maxY = Math.min(this.mapData.height - 1, bty + def.size + 1);
        const minX = Math.max(0, btx - 2);
        const maxX = Math.min(this.mapData.width - 1, btx + def.size + 1);
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
        ctx.lineWidth = 1.5;
        for (let fy = minY; fy <= maxY; fy++) {
          for (let fx = minX; fx <= maxX; fx++) {
            if (this.mapData.tiles[fy * this.mapData.width + fx] === 'forest') {
              ctx.strokeRect(fx * TILE_PX + 2, fy * TILE_PX + 2, TILE_PX - 4, TILE_PX - 4);
            }
          }
        }
      }

      ctx.fillStyle = valid ? 'rgba(16, 185, 129, 0.28)' : 'rgba(239, 68, 68, 0.30)';
      ctx.strokeStyle = valid ? '#34d399' : '#f87171';
      ctx.lineWidth = 2.6;
      ctx.fillRect(px, py, pw, pw);
      ctx.strokeRect(px, py, pw, pw);

      // Inner dashed border for crisp touch/desktop feedback
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = valid ? 'rgba(167, 243, 208, 0.85)' : 'rgba(254, 202, 202, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px + 4, py + 4, pw - 8, pw - 8);
      ctx.restore();

      placementLabel = this.buildMode.issue ?? this.buildMode.hint ?? 'Valid placement';
      placementLabelX = ((px + pw * 0.5 - this.camera.x) * this.camera.zoom) + vw * 0.5;
      // Place short reason/hint cleanly right beneath the ghost footprint
      placementLabelY = ((py + pw - this.camera.y) * this.camera.zoom) + vh * 0.5 + 22;
      placementLabelValid = valid;
    }

    // 12. Target reticle for Missile / Air strike
    if (this.targetMode) {
      const px = this.targetMode.hoverX * TILE_PX;
      const py = this.targetMode.hoverY * TILE_PX;
      const rad = this.targetMode.kind === 'missile_nuke' ? 4.8 * TILE_PX : this.targetMode.kind === 'patrol' ? 2.6 * TILE_PX : this.targetMode.kind === 'attack_move' ? 1.2 * TILE_PX : 2.2 * TILE_PX;
      const isPatrol = this.targetMode.kind === 'patrol';
      const attackMove = this.targetMode.kind === 'attack_move';
      ctx.strokeStyle = isPatrol ? '#38bdf8' : attackMove ? '#f59e0b' : '#ef4444';
      ctx.fillStyle = isPatrol ? 'rgba(56, 189, 248, 0.16)' : attackMove ? 'rgba(245, 158, 11, 0.16)' : 'rgba(239, 68, 68, 0.16)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // 13. Floating text popups
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      if (!ft.active) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = '#000';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();

    // Screen-space overlays: box select marquee, touch hold ring, age-up glow, nuke whiteout
    if (this.vignette) {
      ctx.fillStyle = this.vignette;
      ctx.fillRect(0, 0, vw, vh);
    }

    if (placementLabel) {
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      const labelWidth = this.buildMode?.labelWidth ?? 120;
      const labelX = Math.max(labelWidth * 0.5 + 8, Math.min(vw - labelWidth * 0.5 - 8, placementLabelX));
      const labelY = Math.max(20, placementLabelY);
      ctx.fillStyle = 'rgba(12, 16, 19, 0.88)';
      ctx.fillRect(labelX - labelWidth * 0.5, labelY - 15, labelWidth, 20);
      ctx.fillStyle = placementLabelValid ? '#a7f3d0' : '#fecaca';
      ctx.fillText(placementLabel, labelX, labelY);
    }

    if (this.boxSelect) {
      const { x0, y0, x1, y1 } = this.boxSelect;
      ctx.fillStyle = 'rgba(253, 224, 71, 0.14)';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }

    if (this.holdRing) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.holdRing.x, this.holdRing.y, 24, -Math.PI / 2, -Math.PI / 2 + this.holdRing.progress * Math.PI * 2);
      ctx.stroke();
    }

    if (this.ageGlowAlpha > 0) {
      ctx.save();
      ctx.strokeStyle = this.ageGlowColor;
      ctx.lineWidth = 18;
      ctx.globalAlpha = this.ageGlowAlpha;
      ctx.strokeRect(0, 0, vw, vh);
      ctx.restore();
    }

    if (this.whiteoutAlpha > 0) {
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = this.whiteoutAlpha;
      ctx.fillRect(0, 0, vw, vh);
      ctx.restore();
    }
  }
}
