/**
 * Force-directed layout — the "living" arrangement.
 *
 * Four forces, in the order they matter:
 *
 *  - **Repulsion** (Barnes-Hut n-body) pushes every neuron away from every
 *    other, so nothing overlaps and the graph spreads out.
 *  - **Springs** pull connected neurons together, with rest length and
 *    stiffness scaled by the edge's weight — a "strong" link sits tighter.
 *  - **Gravity** pulls everything gently toward the centre so disconnected
 *    clusters cannot drift to infinity.
 *  - **Collision** resolves the residual overlap that repulsion alone leaves
 *    between large notes.
 *
 * The integrator is velocity Verlet with per-tick damping and a cooling
 * `alpha`, the same scheme d3-force uses. Crucially the simulation *converges
 * and stops*: once `alpha` falls below `alphaMin`, ticking ends and the CPU
 * goes to zero. A layout that never settles is what makes these canvases
 * notorious for draining batteries.
 *
 * All state lives in typed arrays so this can run inside a Worker and, where
 * `SharedArrayBuffer` is available, share positions with the renderer without
 * copying.
 */
import { BarnesHutTree } from './quadtree';

export interface LayoutSettings {
  /** Repulsion strength. Higher = more spread out. */
  repulsion: number;
  /** Spring stiffness, 0–1. */
  springStrength: number;
  /** Preferred edge length in world units. */
  springLength: number;
  /** Pull toward the centre, per tick. */
  gravity: number;
  /** Velocity retained each tick, 0–1. */
  damping: number;
  /** Simulation stops below this. */
  alphaMin: number;
  /** How fast alpha cools toward zero. */
  alphaDecay: number;
  /** Extra padding kept between note bounding boxes. */
  collisionPadding: number;
}

export const DEFAULT_LAYOUT: LayoutSettings = {
  repulsion: 24_000,
  springStrength: 0.08,
  springLength: 260,
  gravity: 0.012,
  damping: 0.82,
  alphaMin: 0.002,
  alphaDecay: 0.0228,
  collisionPadding: 24,
};

export interface LayoutBody {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  mass: number;
  fixed: boolean;
}

export interface LayoutLink {
  source: number;
  target: number;
  weight: number;
}

export class ForceLayout {
  private xs = new Float64Array(0);
  private ys = new Float64Array(0);
  private vxs = new Float64Array(0);
  private vys = new Float64Array(0);
  private masses = new Float64Array(0);
  private radii = new Float64Array(0);
  private fixed = new Uint8Array(0);

  private links: LayoutLink[] = [];
  private ids: string[] = [];
  private n = 0;

  private tree = new BarnesHutTree();
  private force = { fx: 0, fy: 0 };

  /** Cooling factor: 1 at the start of a run, 0 when settled. */
  alpha = 1;
  settings: LayoutSettings;

  /** Centre of gravity, usually the centroid of the graph. */
  centerX = 0;
  centerY = 0;

  constructor(settings: Partial<LayoutSettings> = {}) {
    this.settings = { ...DEFAULT_LAYOUT, ...settings };
  }

  get isSettled(): boolean {
    return this.alpha < this.settings.alphaMin;
  }

  get nodeCount(): number {
    return this.n;
  }

  /** Load a graph. Positions are taken from the bodies as the starting state. */
  setGraph(bodies: readonly LayoutBody[], links: readonly LayoutLink[]): void {
    this.n = bodies.length;
    this.ids = bodies.map((b) => b.id);
    this.links = [...links];

    if (this.xs.length < this.n) {
      this.xs = new Float64Array(this.n);
      this.ys = new Float64Array(this.n);
      this.vxs = new Float64Array(this.n);
      this.vys = new Float64Array(this.n);
      this.masses = new Float64Array(this.n);
      this.radii = new Float64Array(this.n);
      this.fixed = new Uint8Array(this.n);
    }

    let sumX = 0;
    let sumY = 0;

    for (let i = 0; i < this.n; i++) {
      const body = bodies[i]!;
      const cx = body.x + body.width / 2;
      const cy = body.y + body.height / 2;
      this.xs[i] = cx;
      this.ys[i] = cy;
      this.vxs[i] = 0;
      this.vys[i] = 0;
      this.masses[i] = body.mass;
      // Bounding-circle radius, used by the collision pass.
      this.radii[i] = Math.hypot(body.width, body.height) / 2;
      this.fixed[i] = body.fixed ? 1 : 0;
      sumX += cx;
      sumY += cy;
    }

    this.centerX = this.n > 0 ? sumX / this.n : 0;
    this.centerY = this.n > 0 ? sumY / this.n : 0;
  }

  /** Kick the simulation back to life, e.g. after a node is dragged. */
  reheat(alpha = 0.6): void {
    this.alpha = Math.max(this.alpha, alpha);
  }

  /** Pin a body to a position while the user drags it. */
  setPosition(index: number, x: number, y: number, pin = true): void {
    if (index < 0 || index >= this.n) return;
    this.xs[index] = x;
    this.ys[index] = y;
    this.vxs[index] = 0;
    this.vys[index] = 0;
    if (pin) this.fixed[index] = 1;
  }

  release(index: number): void {
    if (index >= 0 && index < this.n) this.fixed[index] = 0;
  }

  /**
   * Advance one tick.
   *
   * Returns `false` once the layout has settled, which the caller uses to stop
   * scheduling work entirely.
   */
  tick(): boolean {
    if (this.n === 0 || this.isSettled) return false;

    const s = this.settings;
    const alpha = this.alpha;

    // --- repulsion -------------------------------------------------
    this.tree.build(this.xs, this.ys, this.masses, this.n);

    for (let i = 0; i < this.n; i++) {
      if (this.fixed[i]) continue;
      this.force.fx = 0;
      this.force.fy = 0;
      this.tree.applyRepulsion(i, this.xs[i]!, this.ys[i]!, s.repulsion * alpha, this.force);
      this.vxs[i] = this.vxs[i]! + this.force.fx;
      this.vys[i] = this.vys[i]! + this.force.fy;
    }

    // --- springs ---------------------------------------------------
    for (const link of this.links) {
      const a = link.source;
      const b = link.target;
      if (a >= this.n || b >= this.n) continue;

      const dx = this.xs[b]! - this.xs[a]!;
      const dy = this.ys[b]! - this.ys[a]!;
      const distance = Math.hypot(dx, dy) || 0.001;

      // Heavier links sit closer and pull harder.
      const rest = s.springLength / (1 + Math.log2(1 + link.weight));
      const stiffness = s.springStrength * Math.min(link.weight, 4) * alpha;
      const displacement = (distance - rest) * stiffness;

      const ux = (dx / distance) * displacement;
      const uy = (dy / distance) * displacement;

      // Share the correction by inverse mass so hubs move less than leaves.
      const massA = this.masses[a]!;
      const massB = this.masses[b]!;
      const total = massA + massB;

      if (!this.fixed[a]) {
        this.vxs[a] = this.vxs[a]! + (ux * massB) / total;
        this.vys[a] = this.vys[a]! + (uy * massB) / total;
      }
      if (!this.fixed[b]) {
        this.vxs[b] = this.vxs[b]! - (ux * massA) / total;
        this.vys[b] = this.vys[b]! - (uy * massA) / total;
      }
    }

    // --- gravity + integration ------------------------------------
    let maxSpeedSquared = 0;

    for (let i = 0; i < this.n; i++) {
      if (this.fixed[i]) continue;

      this.vxs[i] = this.vxs[i]! + (this.centerX - this.xs[i]!) * s.gravity * alpha;
      this.vys[i] = this.vys[i]! + (this.centerY - this.ys[i]!) * s.gravity * alpha;

      this.vxs[i] = this.vxs[i]! * s.damping;
      this.vys[i] = this.vys[i]! * s.damping;

      this.xs[i] = this.xs[i]! + this.vxs[i]!;
      this.ys[i] = this.ys[i]! + this.vys[i]!;

      const speedSquared = this.vxs[i]! * this.vxs[i]! + this.vys[i]! * this.vys[i]!;
      if (speedSquared > maxSpeedSquared) maxSpeedSquared = speedSquared;
    }

    this.resolveCollisions();

    // --- cooling ---------------------------------------------------
    this.alpha += (0 - this.alpha) * s.alphaDecay;
    // Settle early when nothing is actually moving any more; waiting for alpha
    // alone wastes dozens of ticks on a graph that already stopped.
    if (maxSpeedSquared < 0.02) this.alpha = 0;

    return !this.isSettled;
  }

  /**
   * Push apart bodies whose bounding circles overlap.
   *
   * One relaxation pass per tick is enough — the simulation runs many ticks, so
   * remaining overlap resolves over the next few frames rather than needing an
   * expensive inner loop here.
   */
  private resolveCollisions(): void {
    const padding = this.settings.collisionPadding;

    // Only neighbours matter, so reuse the tree's spatial subdivision by
    // walking pairs through a coarse grid keyed on the largest radius.
    let maxRadius = 0;
    for (let i = 0; i < this.n; i++) if (this.radii[i]! > maxRadius) maxRadius = this.radii[i]!;
    const cell = Math.max(1, (maxRadius + padding) * 2);

    const buckets = new Map<number, number[]>();
    for (let i = 0; i < this.n; i++) {
      const cx = Math.floor(this.xs[i]! / cell);
      const cy = Math.floor(this.ys[i]! / cell);
      const key = (cx + 0x8000) * 0x10000 + (cy + 0x8000);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(i);
      else buckets.set(key, [i]);
    }

    for (const [key, bucket] of buckets) {
      const cx = Math.floor(key / 0x10000) - 0x8000;
      const cy = (key % 0x10000) - 0x8000;

      for (let ox = 0; ox <= 1; ox++) {
        for (let oy = ox === 0 ? 0 : -1; oy <= 1; oy++) {
          const other = buckets.get((cx + ox + 0x8000) * 0x10000 + (cy + oy + 0x8000));
          if (!other) continue;
          const sameBucket = ox === 0 && oy === 0;

          for (let ai = 0; ai < bucket.length; ai++) {
            const a = bucket[ai]!;
            for (let bi = sameBucket ? ai + 1 : 0; bi < other.length; bi++) {
              const b = other[bi]!;
              if (a === b) continue;

              const dx = this.xs[b]! - this.xs[a]!;
              const dy = this.ys[b]! - this.ys[a]!;
              const minDistance = this.radii[a]! + this.radii[b]! + padding;
              const distanceSquared = dx * dx + dy * dy;
              if (distanceSquared >= minDistance * minDistance || distanceSquared === 0) continue;

              const distance = Math.sqrt(distanceSquared);
              const overlap = (minDistance - distance) / distance / 2;
              const px = dx * overlap;
              const py = dy * overlap;

              if (!this.fixed[a]) {
                this.xs[a] = this.xs[a]! - px;
                this.ys[a] = this.ys[a]! - py;
              }
              if (!this.fixed[b]) {
                this.xs[b] = this.xs[b]! + px;
                this.ys[b] = this.ys[b]! + py;
              }
            }
          }
        }
      }
    }
  }

  /** Run to convergence without rendering — used by "auto-arrange". */
  run(maxTicks = 400): void {
    this.alpha = 1;
    for (let i = 0; i < maxTicks; i++) {
      if (!this.tick()) break;
    }
  }

  /** Snapshot positions as top-left coordinates, ready to persist. */
  positions(sizes: ReadonlyArray<{ width: number; height: number }>): Array<{
    id: string;
    x: number;
    y: number;
  }> {
    const out: Array<{ id: string; x: number; y: number }> = [];
    for (let i = 0; i < this.n; i++) {
      const size = sizes[i];
      out.push({
        id: this.ids[i]!,
        x: this.xs[i]! - (size?.width ?? 0) / 2,
        y: this.ys[i]! - (size?.height ?? 0) / 2,
      });
    }
    return out;
  }

  /** Raw centre positions, for the renderer to read each frame. */
  get x(): Float64Array {
    return this.xs;
  }

  get y(): Float64Array {
    return this.ys;
  }
}
