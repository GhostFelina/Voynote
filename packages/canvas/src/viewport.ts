/**
 * Viewport — the camera over an infinite world.
 *
 * The transform is a uniform scale plus translation (no rotation, no skew), so
 * screen↔world conversion is two multiplies and two adds. That matters because
 * it happens per pointer event, per hit test, and per visible node per frame.
 *
 * Zoom is anchored at the cursor: the world point under the pointer stays under
 * the pointer. Getting this wrong is the single most noticeable feel bug in a
 * canvas app, so it is done in one place here and nowhere else.
 */
import { CANVAS } from '@voynote/core';
import type { Point, Rect } from '@voynote/core';

export interface ViewportState {
  /** World coordinate at the top-left of the canvas. */
  x: number;
  y: number;
  zoom: number;
}

export class Viewport {
  x: number;
  y: number;
  zoom: number;

  /** Canvas size in CSS pixels. */
  width = 0;
  height = 0;

  /** Pan velocity in world units per second, for momentum after a flick. */
  private vx = 0;
  private vy = 0;

  /** Non-null while a fit/centre animation is running. */
  private animation: {
    from: ViewportState;
    to: ViewportState;
    start: number;
    duration: number;
  } | null = null;

  constructor(state: Partial<ViewportState> = {}) {
    this.x = state.x ?? 0;
    this.y = state.y ?? 0;
    this.zoom = state.zoom ?? CANVAS.DEFAULT_ZOOM;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /* ---------------------------------------------------------------- */
  /* Conversions                                                       */
  /* ---------------------------------------------------------------- */

  toWorld(screenX: number, screenY: number): Point {
    return { x: screenX / this.zoom + this.x, y: screenY / this.zoom + this.y };
  }

  toScreen(worldX: number, worldY: number): Point {
    return { x: (worldX - this.x) * this.zoom, y: (worldY - this.y) * this.zoom };
  }

  /** World-space rectangle currently visible, with optional padding in world units. */
  visibleRect(padding = 0): Rect {
    return {
      x: this.x - padding,
      y: this.y - padding,
      width: this.width / this.zoom + padding * 2,
      height: this.height / this.zoom + padding * 2,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Panning                                                           */
  /* ---------------------------------------------------------------- */

  /** Pan by a screen-space delta (e.g. a drag or a wheel scroll). */
  panBy(screenDx: number, screenDy: number): void {
    this.x -= screenDx / this.zoom;
    this.y -= screenDy / this.zoom;
    this.animation = null;
  }

  /** Record a flick so `step()` can carry the motion after release. */
  setMomentum(screenVx: number, screenVy: number): void {
    this.vx = -screenVx / this.zoom;
    this.vy = -screenVy / this.zoom;
  }

  /* ---------------------------------------------------------------- */
  /* Zooming                                                           */
  /* ---------------------------------------------------------------- */

  /**
   * Zoom about a screen anchor point.
   *
   * `factor` multiplies the current zoom, so repeated wheel ticks feel linear
   * in perceived scale — additive zoom would crawl when zoomed out and explode
   * when zoomed in.
   */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const next = clamp(this.zoom * factor, CANVAS.MIN_ZOOM, CANVAS.MAX_ZOOM);
    if (next === this.zoom) return;

    // Keep the world point under the cursor pinned.
    const before = this.toWorld(screenX, screenY);
    this.zoom = next;
    const after = this.toWorld(screenX, screenY);
    this.x += before.x - after.x;
    this.y += before.y - after.y;

    this.animation = null;
    this.vx = 0;
    this.vy = 0;
  }

  /** Zoom about the centre of the canvas — used by the +/- buttons. */
  zoomBy(factor: number): void {
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  setZoom(zoom: number): void {
    this.zoomAt(this.width / 2, this.height / 2, zoom / this.zoom);
  }

  /* ---------------------------------------------------------------- */
  /* Framing                                                           */
  /* ---------------------------------------------------------------- */

  /**
   * Animate so `bounds` fills the canvas with margin.
   *
   * Zoom is capped at 1 so "fit to screen" on a single small note frames it at
   * natural size instead of blowing it up to fill the screen, which looks
   * broken.
   */
  fit(bounds: Rect, options: { padding?: number; maxZoom?: number; animate?: boolean } = {}): void {
    const padding = options.padding ?? 80;
    const maxZoom = options.maxZoom ?? 1;

    if (bounds.width <= 0 || bounds.height <= 0 || this.width === 0) {
      return;
    }

    const zoom = clamp(
      Math.min(
        (this.width - padding * 2) / bounds.width,
        (this.height - padding * 2) / bounds.height,
      ),
      CANVAS.MIN_ZOOM,
      Math.min(maxZoom, CANVAS.MAX_ZOOM),
    );

    const target: ViewportState = {
      zoom,
      x: bounds.x + bounds.width / 2 - this.width / (2 * zoom),
      y: bounds.y + bounds.height / 2 - this.height / (2 * zoom),
    };

    if (options.animate === false) {
      this.x = target.x;
      this.y = target.y;
      this.zoom = target.zoom;
      this.animation = null;
      return;
    }

    this.animation = {
      from: { x: this.x, y: this.y, zoom: this.zoom },
      to: target,
      start: now(),
      duration: 420,
    };
    this.vx = 0;
    this.vy = 0;
  }

  /** Centre a world point without changing zoom. */
  centerOn(worldX: number, worldY: number, animate = true): void {
    const target: ViewportState = {
      zoom: this.zoom,
      x: worldX - this.width / (2 * this.zoom),
      y: worldY - this.height / (2 * this.zoom),
    };
    if (!animate) {
      this.x = target.x;
      this.y = target.y;
      return;
    }
    this.animation = {
      from: { x: this.x, y: this.y, zoom: this.zoom },
      to: target,
      start: now(),
      duration: 320,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Per-frame integration                                             */
  /* ---------------------------------------------------------------- */

  /**
   * Advance animation and momentum.
   *
   * Returns `true` while the viewport is still moving, which is what lets the
   * render loop go completely idle when nothing is happening — the difference
   * between a laptop that stays cool and one that does not.
   */
  step(deltaSeconds: number): boolean {
    let moving = false;

    if (this.animation) {
      const t = clamp((now() - this.animation.start) / this.animation.duration, 0, 1);
      const e = easeOutCubic(t);
      const { from, to } = this.animation;
      this.x = from.x + (to.x - from.x) * e;
      this.y = from.y + (to.y - from.y) * e;
      // Zoom interpolates geometrically so the motion reads as constant speed.
      this.zoom = from.zoom * (to.zoom / from.zoom) ** e;
      if (t >= 1) this.animation = null;
      moving = true;
    } else if (this.vx !== 0 || this.vy !== 0) {
      this.x += this.vx * deltaSeconds;
      this.y += this.vy * deltaSeconds;
      // Exponential decay, frame-rate independent.
      const decay = Math.exp(-6 * deltaSeconds);
      this.vx *= decay;
      this.vy *= decay;
      if (Math.abs(this.vx) < 0.5 && Math.abs(this.vy) < 0.5) {
        this.vx = 0;
        this.vy = 0;
      } else {
        moving = true;
      }
    }

    return moving;
  }

  stop(): void {
    this.animation = null;
    this.vx = 0;
    this.vy = 0;
  }

  get isAnimating(): boolean {
    return this.animation !== null || this.vx !== 0 || this.vy !== 0;
  }

  toJSON(): ViewportState {
    return { x: this.x, y: this.y, zoom: this.zoom };
  }
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Turn a wheel event into a zoom factor.
 *
 * Normalises the three `deltaMode` values (pixel/line/page) that browsers
 * disagree on, and clamps the per-event magnitude so a coarse mouse wheel does
 * not jump three zoom levels per notch.
 */
export function wheelToZoomFactor(deltaY: number, deltaMode = 0): number {
  const perLine = deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1;
  const normalized = clamp(deltaY * perLine, -240, 240);
  return Math.exp(-normalized * 0.0022);
}
