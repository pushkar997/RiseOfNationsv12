import { BUILDINGS, UNITS } from '../../../shared/gameData';
import { MAP_HEIGHT, MAP_WIDTH, TILE_PX } from '../../../shared/gameData';
import type { BuildingState, BuildingType, ClientMessage, MapData, ResourceId } from '../../../shared/types';
import type { GameRenderer } from './Renderer';

export interface InputCallbacks {
  getPlayerId: () => string | null;
  getMapData: () => MapData | null;
  send: (msg: ClientMessage) => void;
  onSelectionChange: (unitIds: string[], buildingId: string | null) => void;
  onBuildPlaced: () => void;
  onBuildPreview: (issue: string | null, hint: string | null) => void;
  onTargetFired: () => void;
  onSfx: (
    kind:
      | 'unit_select'
      | 'move_order'
      | 'attack_order'
      | 'escort_order'
      | 'rally_order'
      | 'carrier_launch'
      | 'start_rotor'
      | 'start_engine'
      | 'start_sail'
      | 'build_start',
  ) => void;
  onWarAction: () => void;
  getActiveMissileSilo: () => string | null;
  onHandModeChange?: (active: boolean) => void;
}

export class InputController {
  private canvas: HTMLCanvasElement;
  private renderer: GameRenderer;
  private cb: InputCallbacks;

  private activePointers = new Map<number, { x: number; y: number }>();
  private consumedPointers = new Set<number>();
  private pointerDownPos = { x: 0, y: 0 };
  private isDraggingBox = false;
  private isDraggingBuildGhost = false;
  private buildGhostPointerId: number | null = null;
  private isPanning = false;
  private handMode = true;
  private lastPanPos = { x: 0, y: 0 };
  private lastPinchDist = 0;
  private lastPinchCenter = { x: 0, y: 0 };
  private holdTimer: number | null = null;
  private holdStart = 0;
  private holdRaf = 0;
  private lastTap = { ts: 0, x: 0, y: 0, unitType: '' };
  private keys = new Set<string>();
  private keyPanRaf = 0;
  private lastBuildIssue: string | null = null;
  private lastBuildHint: string | null = null;

  constructor(canvas: HTMLCanvasElement, renderer: GameRenderer, cb: InputCallbacks) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.cb = cb;
    this.bind();
    this.startKeyLoop();
    this.updateCursor();
  }

  getHandMode() {
    return this.handMode;
  }

  setHandMode(active: boolean) {
    this.handMode = active;
    this.updateCursor();
    this.cb.onHandModeChange?.(active);
  }

  private updateCursor() {
    if (this.isPanning) {
      this.canvas.style.cursor = 'grabbing';
    } else if (this.renderer.buildMode || this.renderer.targetMode) {
      this.canvas.style.cursor = 'crosshair';
    } else if (this.handMode) {
      this.canvas.style.cursor = 'grab';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  private bind() {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    if (this.holdTimer) window.clearTimeout(this.holdTimer);
    if (this.holdRaf) cancelAnimationFrame(this.holdRaf);
    if (this.keyPanRaf) cancelAnimationFrame(this.keyPanRaf);
  }

  private startKeyLoop() {
    const step = () => {
      let dx = 0;
      let dy = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dy -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dy += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;
      if (dx !== 0 || dy !== 0) {
        const spd = 12 / this.renderer.camera.zoom;
        this.renderer.camera.x += dx * spd;
        this.renderer.camera.y += dy * spd;
        this.renderer.clampCamera();
      }
      this.keyPanRaf = requestAnimationFrame(step);
    };
    this.keyPanRaf = requestAnimationFrame(step);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.defaultPrevented) return;
    if (e.code === 'Space') e.preventDefault();
    this.keys.add(e.code);
    if (e.code === 'Escape') {
      this.renderer.buildMode = null;
      this.renderer.targetMode = null;
      this.cb.onBuildPlaced();
      this.cb.onTargetFired();
      this.updateCursor();
    } else if (e.code === 'KeyH') {
      this.setHandMode(!this.handMode);
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const pos = this.getCanvasPos(e);
    // Trackpad pinch-to-zoom sets ctrlKey/metaKey; Alt+wheel also zooms
    if (e.ctrlKey || e.metaKey || e.altKey) {
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      this.renderer.zoomAtScreenPoint(pos.x, pos.y, factor);
      return;
    }
    // Regular two-finger trackpad scroll / swipe pans smoothly left, right, up, down
    const panScale = 1 / this.renderer.camera.zoom;
    this.renderer.camera.x += e.deltaX * panScale;
    this.renderer.camera.y += e.deltaY * panScale;
    this.renderer.clampCamera();
  };

  private getCanvasPos(e: PointerEvent | MouseEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown = (e: PointerEvent) => {
    const pos = this.getCanvasPos(e);
    this.activePointers.set(e.pointerId, pos);

    // 2 fingers on tablet -> pinch zoom + pan
    if (this.activePointers.size === 2) {
      this.cancelHold();
      this.isDraggingBox = false;
      this.renderer.boxSelect = null;
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.lastPinchCenter = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      return;
    }

    // Middle mouse, or Space + left mouse, pans the map immediately.
    if (e.button === 1 || (e.button === 0 && this.keys.has('Space'))) {
      this.isPanning = true;
      this.lastPanPos = pos;
      return;
    }

    // Right click on desktop -> prepare pan if dragged, otherwise context order on release
    if (e.button === 2) {
      if (this.renderer.buildMode || this.renderer.targetMode) {
        this.renderer.buildMode = null;
        this.renderer.targetMode = null;
        this.cb.onBuildPlaced();
        this.cb.onTargetFired();
        return;
      }
      this.pointerDownPos = pos;
      this.lastPanPos = pos;
      this.isPanning = false;
      return;
    }

    this.pointerDownPos = pos;

    // Build mode placement: drag-to-position on touch (and mouse drag), commit on release if valid
    if (this.renderer.buildMode) {
      this.isDraggingBuildGhost = true;
      this.buildGhostPointerId = e.pointerId;
      this.updateBuildGhostAt(pos.x, pos.y, e.pointerType === 'touch', true);
      return;
    }

    // Missile / Air strike target mode
    if (this.renderer.targetMode) {
      this.consumedPointers.add(e.pointerId);
      const w = this.renderer.screenToWorld(pos.x, pos.y);
      if (this.renderer.targetMode.kind === 'attack_move') {
        this.cb.send({
          type: 'cmd_attack_move',
          unitIds: Array.from(this.renderer.selectedUnitIds),
          x: w.tx,
          y: w.ty,
        });
        this.cb.onWarAction();
        this.cb.onSfx('attack_order');
      } else if (this.renderer.targetMode.kind === 'move') {
        this.cb.send({
          type: 'cmd_move',
          unitIds: Array.from(this.renderer.selectedUnitIds),
          x: w.tx,
          y: w.ty,
        });
        this.cb.onSfx('move_order');
      } else if (this.renderer.targetMode.kind === 'air_strike') {
        this.cb.send({
          type: 'cmd_air_strike',
          unitIds: Array.from(this.renderer.selectedUnitIds),
          x: w.tx,
          y: w.ty,
        });
        this.cb.onWarAction();
        this.cb.onSfx('attack_order');
      } else if (this.renderer.targetMode.kind === 'patrol') {
        this.cb.send({
          type: 'cmd_patrol',
          unitIds: Array.from(this.renderer.selectedUnitIds),
          x: w.tx,
          y: w.ty,
        });
        this.cb.onSfx('escort_order');
      } else {
        const siloId = this.cb.getActiveMissileSilo();
        const activeSilo = siloId ? this.renderer.getSnapshot()?.buildings.find((b) => b.id === siloId) : undefined;
        if (
          activeSilo &&
          w.tx >= activeSilo.tx &&
          w.tx <= activeSilo.tx + activeSilo.size &&
          w.ty >= activeSilo.ty &&
          w.ty <= activeSilo.ty + activeSilo.size
        ) {
          this.renderer.targetMode = null;
          this.cb.onTargetFired();
          return;
        }
        if (this.shouldCancelMissileTarget(w.tx, w.ty)) {
          this.renderer.targetMode = null;
          this.cb.onTargetFired();
          return;
        }
        if (siloId) {
          this.cb.send({
            type: 'cmd_launch_missile',
            siloId,
            kind: this.renderer.targetMode.kind === 'missile_nuke' ? 'nuke' : 'cruise',
            x: w.tx,
            y: w.ty,
          });
        }
        this.cb.onWarAction();
        this.cb.onSfx('attack_order');
      }
      this.renderer.targetMode = null;
      this.cb.onTargetFired();
      return;
    }

    // On touch: start hold-to-drag-box timer with subtle radial ring
    if (e.pointerType === 'touch') {
      this.holdStart = performance.now();
      const tickRing = () => {
        if (!this.holdTimer) return;
        const p = Math.min(1, (performance.now() - this.holdStart) / 260);
        this.renderer.holdRing = { x: pos.x, y: pos.y, progress: p };
        if (p < 1) this.holdRaf = requestAnimationFrame(tickRing);
      };
      this.holdRaf = requestAnimationFrame(tickRing);
      this.holdTimer = window.setTimeout(() => {
        this.holdTimer = null;
        this.renderer.holdRing = null;
        this.isDraggingBox = true;
        this.renderer.boxSelect = { x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y };
      }, 260);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const pos = this.getCanvasPos(e);

    if (this.renderer.buildMode) {
      this.updateBuildGhostAt(pos.x, pos.y, e.pointerType === 'touch', false);
      if (this.isDraggingBuildGhost && this.buildGhostPointerId === e.pointerId) {
        return;
      }
    }
    if (this.renderer.targetMode) {
      const w = this.renderer.screenToWorld(pos.x, pos.y);
      this.renderer.targetMode.hoverX = w.tx;
      this.renderer.targetMode.hoverY = w.ty;
    }

    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, pos);

    // Pinch zoom + pan
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const center = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      if (this.lastPinchDist > 10) {
        this.renderer.camera.zoom *= d / this.lastPinchDist;
      }
      this.renderer.camera.x -= (center.x - this.lastPinchCenter.x) / this.renderer.camera.zoom;
      this.renderer.camera.y -= (center.y - this.lastPinchCenter.y) / this.renderer.camera.zoom;
      this.lastPinchDist = d;
      this.lastPinchCenter = center;
      this.renderer.clampCamera();
      return;
    }

    if (this.isPanning) {
      this.renderer.camera.x -= (pos.x - this.lastPanPos.x) / this.renderer.camera.zoom;
      this.renderer.camera.y -= (pos.y - this.lastPanPos.y) / this.renderer.camera.zoom;
      this.lastPanPos = pos;
      this.renderer.clampCamera();
      this.updateCursor();
      return;
    }

    const moveDist = Math.hypot(pos.x - this.pointerDownPos.x, pos.y - this.pointerDownPos.y);
    // Right mouse drag pans the camera smoothly on desktop/mouse
    if ((e.buttons & 2) === 2 && !this.isPanning && moveDist > 10 && this.activePointers.size === 1) {
      this.isPanning = true;
      this.lastPanPos = pos;
      this.updateCursor();
      return;
    }
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 1 && !this.isDraggingBox && this.activePointers.size === 1) {
      if (this.handMode && !e.shiftKey) {
        if (moveDist > 5) {
          this.isPanning = true;
          this.lastPanPos = pos;
          this.updateCursor();
          return;
        }
      } else if (moveDist > 8) {
        this.isDraggingBox = true;
        this.renderer.boxSelect = { x0: this.pointerDownPos.x, y0: this.pointerDownPos.y, x1: pos.x, y1: pos.y };
      }
    }

    if (e.pointerType === 'touch' && !this.isDraggingBox && moveDist > 14) {
      // Touch drag pans smoothly when not box-selecting
      this.cancelHold();
      this.isPanning = true;
      this.lastPanPos = pos;
      return;
    }

    if (this.isDraggingBox && this.renderer.boxSelect) {
      this.renderer.boxSelect.x1 = pos.x;
      this.renderer.boxSelect.y1 = pos.y;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const pos = this.getCanvasPos(e);
    this.activePointers.delete(e.pointerId);
    this.cancelHold();

    if (this.consumedPointers.delete(e.pointerId)) return;

    if (this.isDraggingBuildGhost && this.buildGhostPointerId === e.pointerId) {
      this.isDraggingBuildGhost = false;
      this.buildGhostPointerId = null;
      if (this.renderer.buildMode) {
        this.commitBuildPlacementAt(pos.x, pos.y, e.pointerType === 'touch');
      }
      return;
    }

    if (this.isPanning) {
      this.isPanning = false;
      this.updateCursor();
      return;
    }

    if (e.button === 2) {
      const moveDist = Math.hypot(pos.x - this.pointerDownPos.x, pos.y - this.pointerDownPos.y);
      if (moveDist <= 10) {
        this.issueContextOrder(pos.x, pos.y);
      }
      return;
    }

    if (this.isDraggingBox && this.renderer.boxSelect) {
      const { x0, y0, x1, y1 } = this.renderer.boxSelect;
      this.selectInBox(Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
      this.isDraggingBox = false;
      this.renderer.boxSelect = null;
      return;
    }

    if (e.button === 0 || e.pointerType === 'touch') {
      const moveDist = Math.hypot(pos.x - this.pointerDownPos.x, pos.y - this.pointerDownPos.y);
      if (moveDist <= 12) {
        this.handleTap(pos.x, pos.y, e.pointerType === 'touch');
      }
    }
  };

  private cancelHold() {
    if (this.holdTimer) {
      window.clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
    if (this.holdRaf) {
      cancelAnimationFrame(this.holdRaf);
      this.holdRaf = 0;
    }
    this.renderer.holdRing = null;
  }

  private updateBuildGhostAt(sx: number, sy: number, isTouch: boolean, forcePreview: boolean) {
    if (!this.renderer.buildMode) return;
    // Slight upward offset on touch so the user's finger doesn't hide the building footprint
    const w = this.renderer.screenToWorld(sx, isTouch ? sy - 34 : sy);
    const tx = Math.floor(w.tx);
    const ty = Math.floor(w.ty);
    const buildType = this.renderer.buildMode.type;
    const project = this.renderer.getResumableBuildProject(buildType, tx, ty);
    this.renderer.buildMode.hoverTx = project?.tx ?? tx;
    this.renderer.buildMode.hoverTy = project?.ty ?? ty;
    const issue = this.renderer.getBuildPlacementIssue(buildType, tx, ty);
    const hint = this.getBuildHint(buildType, tx, ty);
    this.renderer.buildMode.issue = issue;
    this.renderer.buildMode.hint = hint;
    this.renderer.buildMode.labelWidth = this.renderer.getBuildPreviewLabelWidth(issue ?? hint ?? 'Valid placement');
    this.updateBuildPreview(issue, hint, forcePreview);
  }

  private commitBuildPlacementAt(sx: number, sy: number, isTouch: boolean) {
    if (!this.renderer.buildMode) return;
    this.updateBuildGhostAt(sx, sy, isTouch, true);
    const { type: buildType, hoverTx: tx, hoverTy: ty, issue } = this.renderer.buildMode;
    if (issue) return; // Stay in build mode with red reason label so user can drag to a valid tile
    const project = this.renderer.getResumableBuildProject(buildType, tx, ty);
    const unitIds = Array.from(this.renderer.selectedUnitIds);
    if (project) {
      this.cb.send({ type: 'cmd_repair', unitIds, buildingId: project.id });
    } else {
      this.cb.send({ type: 'cmd_build', unitIds, buildingType: buildType, tx, ty });
    }
    this.cb.onSfx('build_start');
    this.renderer.buildMode = null;
    this.cb.onBuildPlaced();
    this.updateCursor();
  }

  private playIdleStartupCue(unitIds: string[]) {
    const snap = this.renderer.getSnapshot();
    if (!snap) return;
    const pid = this.cb.getPlayerId();
    const age = snap.players.find((p) => p.id === pid)?.age ?? 0;
    const idleUnits = snap.units.filter((u) => unitIds.includes(u.id) && u.state === 'idle');
    if (idleUnits.length === 0) return;
    if (idleUnits.some((u) => u.type === 'helicopter')) {
      this.cb.onSfx('start_rotor');
    } else if (
      idleUnits.some(
        (u) =>
          u.type === 'fighter' ||
          u.type === 'bomber' ||
          u.type === 'recon_plane' ||
          u.type === 'siege' ||
          u.type === 'anti_air' ||
          (age >= 5 && (u.type === 'cavalry' || u.type === 'light_cavalry')),
      )
    ) {
      this.cb.onSfx('start_engine');
    } else if (idleUnits.some((u) => UNITS[u.type]?.isNaval)) {
      this.cb.onSfx('start_sail');
    }
  }

  private getBuildHint(type: BuildingType, tx: number, ty: number): string | null {
    const project = this.renderer.getResumableBuildProject(type, tx, ty);
    if (project) return `Resume ${project.id} · ${Math.round(project.buildProgress * 100)}%`;
    if (type === 'woodcutter') {
      const bonus = this.renderer.getWoodcutterForestBonusPercent(tx, ty);
      return bonus > 0 ? `Forest bonus +${bonus}% timber` : 'Move closer to forest for a timber bonus';
    }
    if (type === 'mine') return 'Mountain nearby: metal production';
    if (type === 'oil_well') return 'Oil deposit: oil production';
    if (type === 'farm') return 'City radius: food production';
    if (type === 'dock') return 'Coastline: builds Warships & Transports';
    return 'Valid placement';
  }

  private updateBuildPreview(issue: string | null, hint: string | null, force = false) {
    if (!force && issue === this.lastBuildIssue && hint === this.lastBuildHint) return;
    this.lastBuildIssue = issue;
    this.lastBuildHint = hint;
    this.cb.onBuildPreview(issue, hint);
  }

  private selectInBox(sx0: number, sy0: number, sx1: number, sy1: number) {
    const pid = this.cb.getPlayerId();
    if (!pid) return;
    const w0 = this.renderer.screenToWorld(sx0, sy0);
    const w1 = this.renderer.screenToWorld(sx1, sy1);
    const hits: string[] = [];
    for (const iu of this.renderer.getInterpolatedUnits()) {
      if (iu.state.ownerId !== pid) continue;
      if (iu.x >= w0.tx && iu.x <= w1.tx && iu.y >= w0.ty && iu.y <= w1.ty) {
        hits.push(iu.state.id);
      }
    }
    this.renderer.selectedUnitIds = new Set(hits);
    this.renderer.selectedBuildingId = null;
    if (hits.length > 0) this.cb.onSfx('unit_select');
    this.cb.onSelectionChange(hits, null);
  }

  private handleTap(sx: number, sy: number, isTouch: boolean) {
    const pid = this.cb.getPlayerId();
    const snap = this.renderer.getSnapshot();
    if (!pid || !snap) return;
    const w = this.renderer.screenToWorld(sx, sy);

    // Check own units hit
    const hitOwnUnit = this.renderer.getInterpolatedUnits().find(
      (iu) => iu.state.ownerId === pid && Math.hypot(iu.x - w.tx, iu.y - w.ty) <= (isTouch ? 0.8 : 0.55),
    );
    if (hitOwnUnit) {
      const now = performance.now();
      // Double-tap selects all units of same type visible on screen
      if (
        now - this.lastTap.ts < 360 &&
        this.lastTap.unitType === hitOwnUnit.state.type &&
        Math.hypot(sx - this.lastTap.x, sy - this.lastTap.y) < 36
      ) {
        const allSame = this.renderer
          .getInterpolatedUnits()
          .filter((iu) => iu.state.ownerId === pid && iu.state.type === hitOwnUnit.state.type)
          .map((iu) => iu.state.id);
        this.renderer.selectedUnitIds = new Set(allSame);
        this.renderer.selectedBuildingId = null;
        this.cb.onSfx('unit_select');
        this.cb.onSelectionChange(allSame, null);
        return;
      }
      this.lastTap = { ts: now, x: sx, y: sy, unitType: hitOwnUnit.state.type };
      this.renderer.selectedUnitIds = new Set([hitOwnUnit.state.id]);
      this.renderer.selectedBuildingId = null;
      this.cb.onSfx('unit_select');
      this.cb.onSelectionChange([hitOwnUnit.state.id], null);
      return;
    }

    // Check own building hit
    const hitOwnBldg = snap.buildings.find(
      (b) => b.ownerId === pid && w.tx >= b.tx && w.tx < b.tx + b.size && w.ty >= b.ty && w.ty < b.ty + b.size,
    );
    if (hitOwnBldg) {
      // If selected citizens tapped a damaged/unbuilt building -> repair/build!
      if (isTouch && this.renderer.selectedUnitIds.size > 0 && (!hitOwnBldg.built || hitOwnBldg.hp < hitOwnBldg.maxHp)) {
        this.cb.send({ type: 'cmd_repair', unitIds: Array.from(this.renderer.selectedUnitIds), buildingId: hitOwnBldg.id });
        this.cb.onSfx('build_start');
        return;
      }
      this.renderer.selectedUnitIds.clear();
      this.renderer.selectedBuildingId = hitOwnBldg.id;
      this.cb.onSfx('unit_select');
      this.cb.onSelectionChange([], hitOwnBldg.id);
      return;
    }

    // On touch: if units are selected and user taps enemy or ground -> issue order directly!
    if (isTouch && this.renderer.selectedUnitIds.size > 0) {
      this.issueContextOrder(sx, sy);
      return;
    }

    // On desktop: clear selection on empty click
    this.renderer.selectedUnitIds.clear();
    this.renderer.selectedBuildingId = null;
    this.cb.onSelectionChange([], null);
  }

  private issueContextOrder(sx: number, sy: number) {
    const pid = this.cb.getPlayerId();
    const snap = this.renderer.getSnapshot();
    const map = this.cb.getMapData();
    if (!pid || !snap || !map) return;
    const w = this.renderer.screenToWorld(sx, sy);
    const unitIds = Array.from(this.renderer.selectedUnitIds);
    if (unitIds.length === 0) {
      if (this.renderer.selectedBuildingId) {
        const selB = snap.buildings.find((b) => b.id === this.renderer.selectedBuildingId && b.ownerId === pid);
        if (selB && BUILDINGS[selB.type].trains.length > 0) {
          this.cb.send({ type: 'cmd_set_rally', buildingId: selB.id, x: w.tx, y: w.ty });
          this.cb.onSfx('rally_order');
        }
      }
      return;
    }

    // 1. Enemy unit hit -> attack (only visible, non-stealthed enemy units)
    const enemyUnit = this.renderer.getInterpolatedUnits().find(
      (iu) =>
        iu.state.ownerId !== pid &&
        !iu.state.stealthed &&
        this.renderer.isTileVisible(iu.x, iu.y) &&
        Math.hypot(iu.x - w.tx, iu.y - w.ty) <= 0.75,
    );
    if (enemyUnit) {
      const launchingCarrier = snap.units.some(
        (u) => unitIds.includes(u.id) && u.type === 'aircraft_carrier' && (u.storedAircraftIds?.length ?? 0) > 0,
      );
      this.cb.send({ type: 'cmd_attack', unitIds, targetId: enemyUnit.state.id });
      this.cb.onSfx(launchingCarrier ? 'carrier_launch' : 'attack_order');
      this.playIdleStartupCue(unitIds);
      this.cb.onWarAction();
      return;
    }

    // 2. Enemy building hit -> attack
    const enemyBldg: BuildingState | undefined = snap.buildings.find(
      (b) => b.ownerId !== pid && w.tx >= b.tx && w.tx < b.tx + b.size && w.ty >= b.ty && w.ty < b.ty + b.size,
    );
    if (enemyBldg) {
      const launchingCarrier = snap.units.some(
        (u) => unitIds.includes(u.id) && u.type === 'aircraft_carrier' && (u.storedAircraftIds?.length ?? 0) > 0,
      );
      this.cb.send({ type: 'cmd_attack', unitIds, targetId: enemyBldg.id });
      this.cb.onSfx(launchingCarrier ? 'carrier_launch' : 'attack_order');
      this.playIdleStartupCue(unitIds);
      this.cb.onWarAction();
      return;
    }

    // 2b. Own Aircraft Carrier hit with selected aircraft -> rebase/dock onto carrier
    const selectedAirIds = this.renderer
      .getInterpolatedUnits()
      .filter((iu) => unitIds.includes(iu.state.id) && UNITS[iu.state.type]?.isFlying)
      .map((iu) => iu.state.id);
    if (selectedAirIds.length > 0) {
      const ownCarrier = this.renderer.getInterpolatedUnits().find(
        (iu) => iu.state.ownerId === pid && iu.state.type === 'aircraft_carrier' && Math.hypot(iu.x - w.tx, iu.y - w.ty) <= 1.1,
      );
      if (ownCarrier) {
        this.cb.send({ type: 'cmd_rebase', unitIds: selectedAirIds, targetId: ownCarrier.state.id });
        this.cb.onSfx('rally_order');
        return;
      }
      const ownAirbase = snap.buildings.find(
        (b) => b.ownerId === pid && b.type === 'airbase' && b.built && w.tx >= b.tx && w.tx < b.tx + b.size && w.ty >= b.ty && w.ty < b.ty + b.size,
      );
      if (ownAirbase) {
        this.cb.send({ type: 'cmd_rebase', unitIds: selectedAirIds, targetId: ownAirbase.id });
        this.cb.onSfx('rally_order');
        return;
      }
    }

    // 2c. Own Transport Ship hit -> embark selected land units
    const ownTransport = this.renderer.getInterpolatedUnits().find(
      (iu) => iu.state.ownerId === pid && iu.state.type === 'transport_ship' && Math.hypot(iu.x - w.tx, iu.y - w.ty) <= 0.9,
    );
    if (ownTransport && !unitIds.includes(ownTransport.state.id)) {
      this.cb.send({ type: 'cmd_embark', unitIds, shipId: ownTransport.state.id });
      this.cb.onSfx('move_order');
      return;
    }

    // 3. Own building hit -> repair, staff resource building, or garrison; healthy other buildings fall through to move
    const ownBldg = snap.buildings.find(
      (b) => b.ownerId === pid && w.tx >= b.tx && w.tx < b.tx + b.size && w.ty >= b.ty && w.ty < b.ty + b.size,
    );
    if (ownBldg) {
      const hasCitizenSelected = this.renderer.getInterpolatedUnits().some(
        (iu) => unitIds.includes(iu.state.id) && iu.state.type === 'citizen',
      );
      if (!ownBldg.built || ownBldg.hp < ownBldg.maxHp) {
        this.cb.send({ type: 'cmd_repair', unitIds, buildingId: ownBldg.id });
        this.cb.onSfx('build_start');
        return;
      } else if (
        hasCitizenSelected &&
        (ownBldg.type === 'farm' || ownBldg.type === 'woodcutter' || ownBldg.type === 'mine' || ownBldg.type === 'oil_well')
      ) {
        const res: ResourceId =
          ownBldg.type === 'farm' ? 'food' : ownBldg.type === 'woodcutter' ? 'timber' : ownBldg.type === 'mine' ? 'metal' : 'oil';
        this.cb.send({
          type: 'cmd_gather',
          unitIds,
          resource: res,
          tx: Math.floor(ownBldg.tx + ownBldg.size * 0.5),
          ty: Math.floor(ownBldg.ty + ownBldg.size * 0.5),
        });
        this.cb.onSfx('move_order');
        return;
      } else if (ownBldg.type === 'city' || ownBldg.type === 'fort') {
        this.cb.send({ type: 'cmd_garrison', unitIds, buildingId: ownBldg.id });
        this.cb.onSfx('move_order');
        return;
      }
      // Healthy non-worksite, non-garrisonable own buildings fall through to step 5 (cmd_move).
    }

    // 4. Resource node hit -> gather (if citizen selected)
    const tx = Math.floor(w.tx);
    const ty = Math.floor(w.ty);
    if (tx >= 0 && tx < map.width && ty >= 0 && ty < map.height) {
      const tile = map.tiles[ty * map.width + tx];
      const hasCitizen = this.renderer.getInterpolatedUnits().some(
        (iu) => unitIds.includes(iu.state.id) && iu.state.type === 'citizen',
      );
      if (hasCitizen && (tile === 'forest' || tile === 'mountain' || tile === 'oil_patch')) {
        const res: ResourceId = tile === 'forest' ? 'timber' : tile === 'mountain' ? 'metal' : 'oil';
        this.cb.send({ type: 'cmd_gather', unitIds, resource: res, tx, ty });
        this.cb.onSfx('move_order');
        return;
      }
    }

    // 4b. Water resource node hit -> Fishing Boat gather (Fish / Whale / Offshore Oil)
    const hasFishingBoat = this.renderer.getInterpolatedUnits().some(
      (iu) => unitIds.includes(iu.state.id) && iu.state.type === 'fishing_boat',
    );
    if (hasFishingBoat && snap.waterResources) {
      const wn = snap.waterResources.find((n) => Math.hypot(n.x + 0.5 - w.tx, n.y + 0.5 - w.ty) <= 2.0);
      if (wn) {
        this.cb.send({ type: 'cmd_gather', unitIds, resource: wn.kind === 'oil' ? 'oil' : 'food', tx: wn.x, ty: wn.y });
        this.cb.onSfx('move_order');
        return;
      }
    }

    // 5. Move order
    this.cb.send({ type: 'cmd_move', unitIds, x: Math.max(0.5, Math.min(map.width - 0.5, w.tx)), y: Math.max(0.5, Math.min(map.height - 0.5, w.ty)) });
    this.cb.onSfx('move_order');
    this.playIdleStartupCue(unitIds);
  }

  // Helper used by renderer if needed
  getTilePx() {
    return TILE_PX;
  }

  /**
   * Missile targeting safety: cancel (instead of firing on ourselves) when the click/tap lands on one of
   * our own buildings, or inside our own territory with no enemy unit/building within 3 tiles.
   * Enemy units/buildings, enemy territory and neutral ground still launch normally.
   */
  private shouldCancelMissileTarget(tx: number, ty: number): boolean {
    const pid = this.cb.getPlayerId();
    const snap = this.renderer.getSnapshot();
    if (!pid || !snap) return false;
    const me = snap.players.find((p) => p.id === pid);
    const allies = me?.allies ?? [];
    const isEnemy = (ownerId: string) => ownerId !== pid && !allies.includes(ownerId);

    const onOwnBuilding = snap.buildings.some(
      (b) => b.ownerId === pid && tx >= b.tx && tx < b.tx + b.size && ty >= b.ty && ty < b.ty + b.size,
    );
    if (onOwnBuilding) return true;

    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    if (ix < 0 || iy < 0 || ix >= MAP_WIDTH || iy >= MAP_HEIGHT) return false;
    const inOwnTerritory = snap.territory[iy * MAP_WIDTH + ix] === pid;
    if (!inOwnTerritory) return false;

    const enemyUnitNear = snap.units.some(
      (u) => isEnemy(u.ownerId) && !u.garrisonedIn && Math.hypot(u.x - tx, u.y - ty) <= 3,
    );
    if (enemyUnitNear) return false;
    const enemyBuildingNear = snap.buildings.some((b) => {
      if (!isEnemy(b.ownerId)) return false;
      const dx = Math.max(b.tx - tx, 0, tx - (b.tx + b.size));
      const dy = Math.max(b.ty - ty, 0, ty - (b.ty + b.size));
      return Math.hypot(dx, dy) <= 3;
    });
    return !enemyBuildingNear;
  }
}
