/**
 * Spatial index.
 *
 * Two jobs, both of them hot:
 *
 *  1. **Culling** — "which neurons are on screen?" runs every frame. Without an
 *     index it is O(n) per frame; a 20 000-note board would spend the entire
 *     frame budget on notes nobody can see.
 *  2. **Hit testing** — "what is under the cursor?" runs on every pointer move.
 *
 * Implemented as a uniform grid rather than a true quadtree. Notes are roughly
 * the same size and spread fairly evenly, which is exactly the case where a
 * hash grid beats a quadtree: no tree walk, no rebalancing, O(1) insert, and
 * the query touches only the cells the rectangle overlaps.
 *
 * `BarnesHutTree` further down *is* a real quadtree — the force simulation has
 * the opposite access pattern (recursive, centre-of-mass aware) and genuinely
 * needs one.
 */
import type { GraphNode, Point, Rect } from '@voynote/core';

/* ------------------------------------------------------------------ */
/* Uniform hash grid                                                   */
/* ------------------------------------------------------------------ */

export class SpatialIndex {
  private cells = new Map<number, string[]>();
  private bounds = new Map<string, Rect>();
  private readonly cellSize: number;

  /**
   * @param cellSize World units per cell. Roughly 2× the typical note width is
   *   the sweet spot: smaller means a note spans many cells, larger means each
   *   query returns too many candidates.
   */
  constructor(cellSize = 512) {
    this.cellSize = cellSize;
  }

  /** Cantor-style pairing of signed cell coordinates into one number key. */
  private key(cx: number, cy: number): number {
    // Offset into the positive range so negative coordinates do not collide.
    return (cx + 0x8000) * 0x10000 + (cy + 0x8000);
  }

  private forEachCell(rect: Rect, fn: (key: number) => void): void {
    const minX = Math.floor(rect.x / this.cellSize);
    const minY = Math.floor(rect.y / this.cellSize);
    const maxX = Math.floor((rect.x + rect.width) / this.cellSize);
    const maxY = Math.floor((rect.y + rect.height) / this.cellSize);

    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) fn(this.key(cx, cy));
    }
  }

  insert(id: string, rect: Rect): void {
    this.bounds.set(id, rect);
    this.forEachCell(rect, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.push(id);
      else this.cells.set(key, [id]);
    });
  }

  remove(id: string): void {
    const rect = this.bounds.get(id);
    if (!rect) return;
    this.forEachCell(rect, (key) => {
      const cell = this.cells.get(key);
      if (!cell) return;
      const at = cell.indexOf(id);
      if (at !== -1) cell.splice(at, 1);
      if (cell.length === 0) this.cells.delete(key);
    });
    this.bounds.delete(id);
  }

  update(id: string, rect: Rect): void {
    const previous = this.bounds.get(id);
    // Skip the churn when the note has not left its cells — the common case
    // while dragging, where the rect changes every frame but the cells rarely do.
    if (previous && sameCells(previous, rect, this.cellSize)) {
      this.bounds.set(id, rect);
      return;
    }
    this.remove(id);
    this.insert(id, rect);
  }

  clear(): void {
    this.cells.clear();
    this.bounds.clear();
  }

  /** Rebuild wholesale. Cheaper than N updates on the initial load. */
  rebuild(nodes: readonly GraphNode[]): void {
    this.clear();
    for (const node of nodes) {
      this.insert(node.id, { x: node.x, y: node.y, width: node.width, height: node.height });
    }
  }

  /**
   * Ids whose bounding box intersects `rect`.
   *
   * A note spanning several cells appears in each, so results are de-duplicated
   * through a Set that is reused across calls to avoid per-frame allocation.
   */
  private scratch = new Set<string>();

  query(rect: Rect): string[] {
    this.scratch.clear();
    this.forEachCell(rect, (key) => {
      const cell = this.cells.get(key);
      if (!cell) return;
      for (const id of cell) {
        if (this.scratch.has(id)) continue;
        const bounds = this.bounds.get(id);
        if (bounds && intersects(bounds, rect)) this.scratch.add(id);
      }
    });
    return [...this.scratch];
  }

  /**
   * Topmost id at a point.
   *
   * Returns the *last* match, because ids are inserted in ascending z-order and
   * the visually topmost note is the one the user means.
   */
  hit(point: Point, slop = 0): string | null {
    const rect: Rect = {
      x: point.x - slop,
      y: point.y - slop,
      width: slop * 2 || 1,
      height: slop * 2 || 1,
    };
    let found: string | null = null;
    this.forEachCell(rect, (key) => {
      const cell = this.cells.get(key);
      if (!cell) return;
      for (const id of cell) {
        const bounds = this.bounds.get(id);
        if (!bounds) continue;
        if (
          point.x >= bounds.x - slop &&
          point.x <= bounds.x + bounds.width + slop &&
          point.y >= bounds.y - slop &&
          point.y <= bounds.y + bounds.height + slop
        ) {
          found = id;
        }
      }
    });
    return found;
  }

  get size(): number {
    return this.bounds.size;
  }
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
  );
}

function sameCells(a: Rect, b: Rect, cellSize: number): boolean {
  return (
    Math.floor(a.x / cellSize) === Math.floor(b.x / cellSize) &&
    Math.floor(a.y / cellSize) === Math.floor(b.y / cellSize) &&
    Math.floor((a.x + a.width) / cellSize) === Math.floor((b.x + b.width) / cellSize) &&
    Math.floor((a.y + a.height) / cellSize) === Math.floor((b.y + b.height) / cellSize)
  );
}

/* ------------------------------------------------------------------ */
/* Barnes-Hut quadtree                                                 */
/* ------------------------------------------------------------------ */

/**
 * Quadtree for the n-body repulsion in the force layout.
 *
 * Naive repulsion is O(n²): 5 000 notes is 25 million pair calculations per
 * tick, which is hopeless. Barnes-Hut approximates a distant cluster by its
 * centre of mass, bringing it to O(n log n) — the difference between a layout
 * that runs at 60 fps and one that freezes the tab.
 *
 * Stored in flat typed arrays rather than objects. A node-per-object tree
 * allocates tens of thousands of short-lived objects per tick, and the
 * resulting GC pauses are visible as stutter.
 */
export class BarnesHutTree {
  /** Children indices, 4 per node; -1 means empty. */
  private children: Int32Array;
  private centerX: Float64Array;
  private centerY: Float64Array;
  private mass: Float64Array;
  /** Node's own square region. */
  private boxX: Float64Array;
  private boxY: Float64Array;
  private boxSize: Float64Array;
  /** Index of the single body in a leaf, or -1. */
  private body: Int32Array;

  private count = 0;
  private capacity: number;

  /** Barnes-Hut opening angle. 0.5–0.9 trades accuracy for speed. */
  theta = 0.75;

  constructor(capacity = 4096) {
    this.capacity = capacity;
    this.children = new Int32Array(capacity * 4).fill(-1);
    this.centerX = new Float64Array(capacity);
    this.centerY = new Float64Array(capacity);
    this.mass = new Float64Array(capacity);
    this.boxX = new Float64Array(capacity);
    this.boxY = new Float64Array(capacity);
    this.boxSize = new Float64Array(capacity);
    this.body = new Int32Array(capacity).fill(-1);
  }

  private grow(): void {
    const next = this.capacity * 2;
    const children = new Int32Array(next * 4).fill(-1);
    children.set(this.children);
    this.children = children;

    this.centerX = growF64(this.centerX, next);
    this.centerY = growF64(this.centerY, next);
    this.mass = growF64(this.mass, next);
    this.boxX = growF64(this.boxX, next);
    this.boxY = growF64(this.boxY, next);
    this.boxSize = growF64(this.boxSize, next);

    const body = new Int32Array(next).fill(-1);
    body.set(this.body);
    this.body = body;

    this.capacity = next;
  }

  private allocate(x: number, y: number, size: number): number {
    if (this.count >= this.capacity) this.grow();
    const index = this.count++;
    this.boxX[index] = x;
    this.boxY[index] = y;
    this.boxSize[index] = size;
    this.mass[index] = 0;
    this.centerX[index] = 0;
    this.centerY[index] = 0;
    this.body[index] = -1;
    this.children[index * 4] = -1;
    this.children[index * 4 + 1] = -1;
    this.children[index * 4 + 2] = -1;
    this.children[index * 4 + 3] = -1;
    return index;
  }

  /**
   * Build the tree from body positions.
   *
   * `xs`/`ys`/`masses` are parallel arrays indexed by body. Rebuilt every tick;
   * incremental updates are not worth the bookkeeping when positions all move.
   */
  build(xs: Float64Array, ys: Float64Array, masses: Float64Array, n: number): void {
    this.count = 0;
    if (n === 0) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      if (xs[i]! < minX) minX = xs[i]!;
      if (ys[i]! < minY) minY = ys[i]!;
      if (xs[i]! > maxX) maxX = xs[i]!;
      if (ys[i]! > maxY) maxY = ys[i]!;
    }

    // Square root region, padded so bodies on the boundary land inside.
    const size = Math.max(maxX - minX, maxY - minY, 1) * 1.05;
    this.allocate(minX - size * 0.025, minY - size * 0.025, size);

    for (let i = 0; i < n; i++) this.insertBody(0, i, xs, ys, masses);
  }

  private insertBody(
    node: number,
    bodyIndex: number,
    xs: Float64Array,
    ys: Float64Array,
    masses: Float64Array,
  ): void {
    // Accumulate centre of mass on the way down.
    const m = masses[bodyIndex]!;
    const totalMass = this.mass[node]! + m;
    this.centerX[node] = (this.centerX[node]! * this.mass[node]! + xs[bodyIndex]! * m) / totalMass;
    this.centerY[node] = (this.centerY[node]! * this.mass[node]! + ys[bodyIndex]! * m) / totalMass;
    this.mass[node] = totalMass;

    const existing = this.body[node]!;
    const isLeaf = this.children[node * 4] === -1;

    if (isLeaf && existing === -1) {
      this.body[node] = bodyIndex;
      return;
    }

    if (isLeaf) {
      // Split: push the resident body down, then continue with the new one.
      this.body[node] = -1;
      // Coincident bodies would recurse forever. Nudge deterministically so the
      // simulation still separates them on the next tick.
      if (xs[existing] === xs[bodyIndex] && ys[existing] === ys[bodyIndex]) {
        xs[bodyIndex] = xs[bodyIndex]! + (bodyIndex % 7) * 0.01 + 0.01;
        ys[bodyIndex] = ys[bodyIndex]! + (bodyIndex % 5) * 0.01 + 0.01;
      }
      this.pushDown(node, existing, xs, ys, masses);
    }

    this.pushDown(node, bodyIndex, xs, ys, masses);
  }

  private pushDown(
    node: number,
    bodyIndex: number,
    xs: Float64Array,
    ys: Float64Array,
    masses: Float64Array,
  ): void {
    const half = this.boxSize[node]! / 2;
    const midX = this.boxX[node]! + half;
    const midY = this.boxY[node]! + half;
    const quadrant = (xs[bodyIndex]! >= midX ? 1 : 0) + (ys[bodyIndex]! >= midY ? 2 : 0);

    let child = this.children[node * 4 + quadrant]!;
    if (child === -1) {
      child = this.allocate(
        this.boxX[node]! + (quadrant & 1 ? half : 0),
        this.boxY[node]! + (quadrant & 2 ? half : 0),
        half,
      );
      this.children[node * 4 + quadrant] = child;
    }
    this.insertBody(child, bodyIndex, xs, ys, masses);
  }

  /**
   * Accumulate the repulsive force on one body into `out`.
   *
   * Walks the tree, treating any cell whose apparent size (`s/d`) is below
   * `theta` as a single point mass.
   */
  applyRepulsion(
    bodyIndex: number,
    x: number,
    y: number,
    strength: number,
    out: { fx: number; fy: number },
  ): void {
    if (this.count === 0) return;
    this.walk(0, bodyIndex, x, y, strength, out);
  }

  private walk(
    node: number,
    bodyIndex: number,
    x: number,
    y: number,
    strength: number,
    out: { fx: number; fy: number },
  ): void {
    const mass = this.mass[node]!;
    if (mass === 0) return;
    if (this.body[node] === bodyIndex) return; // never repel yourself

    let dx = this.centerX[node]! - x;
    let dy = this.centerY[node]! - y;
    let distanceSquared = dx * dx + dy * dy;

    // Softening: prevents the force exploding when two bodies nearly coincide.
    if (distanceSquared < 1) {
      dx = dx || 0.5;
      dy = dy || 0.5;
      distanceSquared = 1;
    }

    const isLeaf = this.children[node * 4] === -1;
    const size = this.boxSize[node]!;

    if (isLeaf || (size * size) / distanceSquared < this.theta * this.theta) {
      const force = (-strength * mass) / (distanceSquared * Math.sqrt(distanceSquared));
      out.fx += dx * force;
      out.fy += dy * force;
      return;
    }

    for (let q = 0; q < 4; q++) {
      const child = this.children[node * 4 + q]!;
      if (child !== -1) this.walk(child, bodyIndex, x, y, strength, out);
    }
  }
}

function growF64(source: Float64Array, size: number): Float64Array {
  const next = new Float64Array(size);
  next.set(source);
  return next;
}
