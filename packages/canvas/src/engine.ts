/**
 * Canvas engine — the loop that ties viewport, index, layout and renderer
 * together, and the only place that talks to DOM events.
 *
 * The central design decision is that **the render loop idles**. A naive
 * `requestAnimationFrame` loop that redraws unconditionally burns a full core
 * and heats the machine even when the user is reading a static board.
 *
 * A frame is therefore drawn when either of two things is true:
 *
 *  - **State changed** — a note moved, the selection changed, the camera was
 *    nudged. Tracked by the `dirty` flag, set through `invalidate()`.
 *  - **Something is animating on the clock** — the drifting nebula, rotating
 *    galaxies, scintillating neurons, signals travelling along synapses. These
 *    are time-driven, so every frame is a new frame and `dirty` cannot know
 *    about them. `hasContinuousAnimation` covers that case.
 *
 * Conflating the two is a real trap, and one this file fell into: keeping the
 * loop alive for animation while only *drawing* on `dirty` produces a board
 * that animates exclusively while you happen to be interacting with it.
 *
 * When neither condition holds, no frame is scheduled at all and CPU use
 * returns to zero.
 *
 * Everything else — culling, LOD, sprite caching — lives one layer down in the
 * renderer; this file is about *when* to draw, not *what*.
 */
import { CANVAS, buildGraph, galaxyAt, measureGalaxy, relocateToGalaxy } from '@voynote/core';
import type { Edge, Galaxy, Graph, HitTarget, Note, Point } from '@voynote/core';

import { ForceLayout, type LayoutBody, type LayoutLink } from './layout';
import { NeuralRenderer, type RenderOptions, type Surface } from './renderer';
import { SpatialIndex } from './quadtree';
import { Viewport, wheelToZoomFactor } from './viewport';

export interface EngineCallbacks {
  onSelectionChange?: (ids: string[]) => void;
  onNodeMove?: (moves: Array<{ id: string; x: number; y: number }>) => void;
  onNodeDoubleClick?: (id: string) => void;
  onCanvasDoubleClick?: (world: Point) => void;
  onEdgeCreate?: (sourceId: string, targetId: string) => void;
  onViewportChange?: (viewport: { x: number; y: number; zoom: number }) => void;
  onHoverChange?: (id: string | null) => void;
  onContextMenu?: (target: HitTarget, screen: Point) => void;
  /**
   * A note was dropped into a different galaxy.
   *
   * Reports the new membership *and* the new position, because moving between
   * galaxies usually repositions the note — the caller should persist both in
   * one write rather than as two edits the user could see happen separately.
   */
  onGalaxyChange?: (
    moves: Array<{ noteId: string; galaxyId: string | null; x: number; y: number }>,
  ) => void;
  /** A galaxy was activated — double-clicked, or clicked while zoomed out. */
  onGalaxyOpen?: (galaxyId: string) => void;
}

export interface EngineOptions extends Partial<RenderOptions> {
  physicsEnabled?: boolean;
  snapToGrid?: boolean;
  reduceMotion?: boolean;
  /** Fire signals along synapses and axons. Defaults to on. */
  neuralActivity?: boolean;
}

type PointerMode = 'idle' | 'panning' | 'dragging' | 'connecting' | 'marquee';

export class CanvasEngine {
  readonly viewport = new Viewport();
  readonly index = new SpatialIndex();
  readonly layout = new ForceLayout();

  private renderer: NeuralRenderer;
  private graph: Graph = { nodes: [], edges: [], index: new Map() };
  private galaxies: Galaxy[] = [];
  /** Galaxy currently under a dragged note, highlighted as a drop target. */
  private galaxyDropTarget: string | null = null;
  /** Galaxy pairs joined by at least one note-to-note edge. See `recomputeGalaxyLinks`. */
  private galaxyLinks: Array<{ a: string; b: string; weight: number }> = [];

  private selection = new Set<string>();
  private hovered: string | null = null;
  private focus: ReadonlySet<string> | null = null;

  private mode: PointerMode = 'idle';
  private pointerStart: Point = { x: 0, y: 0 };
  private lastPointer: Point = { x: 0, y: 0 };
  private lastPointerTime = 0;
  private dragOrigins = new Map<string, Point>();
  private connectFrom: string | null = null;
  private pendingTo: Point | null = null;

  private dirty = true;
  private running = false;
  private frameHandle: number | null = null;
  private lastFrameTime = 0;
  private startTime = now();

  private options: EngineOptions = {};
  private callbacks: EngineCallbacks = {};

  /** True while the pointer is driving the camera — renderer drops quality. */
  private interacting = false;
  /** True when anything on screen advances with the clock. See `frame`. */
  private hasContinuousAnimation = false;
  /** Last viewport handed to `onViewportChange`, so it is not spammed. */
  private reportedViewport = { x: 0, y: 0, zoom: 0 };

  /**
   * Recently created nodes and galaxies, with the time they appeared.
   *
   * A note that simply *exists* on the next frame is disorienting — on a board
   * of a hundred points you cannot tell which one is yours. Announcing the
   * birth with a brief expanding ring answers "where did it go?" without
   * needing a toast, and the answer is in the place the answer belongs.
   *
   * Entries expire on their own, so this never grows.
   */
  private births = new Map<string, number>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    createSurface: (size: number) => Surface,
    callbacks: EngineCallbacks = {},
  ) {
    this.renderer = new NeuralRenderer(canvas, createSurface);
    this.callbacks = callbacks;
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameTime = now();
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.frameHandle !== null) {
      cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
  }

  dispose(): void {
    this.stop();
    this.renderer.dispose();
    this.index.clear();
  }

  resize(cssWidth: number, cssHeight: number, dpr = 1): void {
    this.viewport.resize(cssWidth, cssHeight);
    this.renderer.resize(cssWidth, cssHeight, dpr);
    this.invalidate();
  }

  /**
   * Announce that something was just created, so it arrives visibly.
   *
   * Called by the UI right after it adds a note or a galaxy. The renderer
   * plays a short expanding ring at that position; after `BIRTH_MS` the entry
   * is dropped and the object draws normally.
   */
  announceBirth(id: string): void {
    this.births.set(id, now());
    this.invalidate();
  }

  /** Ask for one more frame. Cheap and idempotent. */
  invalidate(): void {
    this.dirty = true;
    if (this.running && this.frameHandle === null) this.schedule();
  }

  private schedule(): void {
    this.frameHandle = requestAnimationFrame(this.frame);
  }

  private frame = (): void => {
    this.frameHandle = null;
    if (!this.running) return;

    const timestamp = now();
    const delta = Math.min((timestamp - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = timestamp;

    const viewportMoving = this.viewport.step(delta);
    if (viewportMoving) this.dirty = true;

    // Report the viewport whenever it differs from what was last reported,
    // rather than only while it is animating. A programmatic `fit` changes it
    // instantly and outside the animation path, which left the toolbar's zoom
    // readout stuck at whatever it happened to say before.
    const current = this.viewport.toJSON();
    if (
      current.zoom !== this.reportedViewport.zoom ||
      current.x !== this.reportedViewport.x ||
      current.y !== this.reportedViewport.y
    ) {
      this.reportedViewport = current;
      this.callbacks.onViewportChange?.(current);
    }

    let physicsRunning = false;
    if (this.options.physicsEnabled) {
      physicsRunning = this.layout.tick();
      if (physicsRunning) {
        this.syncLayoutToGraph();
        this.dirty = true;
      }
    }

    /**
     * Time-driven animation makes every frame a new frame.
     *
     * `dirty` tracks changes to *state* — a note moved, the selection changed,
     * the camera was nudged. It does not know about anything that varies with
     * the clock: the drifting nebula, rotating galaxies, scintillating
     * neurons, signals travelling along synapses.
     *
     * Without this line the loop kept scheduling frames (because
     * `hasContinuousAnimation` said something was animating) but never redrew
     * any of them (because nothing had marked the frame dirty). The visible
     * symptom was that the board only animated while you were zooming — the
     * one time something called `invalidate()`.
     */
    const animating = this.hasContinuousAnimation && !this.options.reduceMotion;
    if (animating) this.dirty = true;

    // Retire finished birth animations, and keep drawing while any is running.
    if (this.births.size > 0) {
      for (const [id, at] of this.births) {
        if (timestamp - at > BIRTH_MS) this.births.delete(id);
      }
      this.dirty = true;
    }

    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.graph, this.viewport, {
        ...this.options,
        galaxies: this.galaxies,
        galaxyDropTarget: this.galaxyDropTarget,
        galaxyLinks: this.galaxyLinks,
        neuralActivity: this.options.neuralActivity !== false,
        theme: this.options.theme ?? 'oled',
        births: this.births,
        now: timestamp,
        selection: this.selection,
        hovered: this.hovered,
        focus: this.focus,
        interacting: this.interacting,
        pendingEdge: this.buildPendingEdge(),
        time: (timestamp - this.startTime) / 1000,
      });
    }

    // Only keep the loop alive if something genuinely wants the next frame.
    // When nothing does, this returns false, no frame is scheduled, and CPU
    // use goes to zero until the next input.
    if (viewportMoving || physicsRunning || this.dirty || animating) this.schedule();
  };

  /* ---------------------------------------------------------------- */
  /* Data                                                              */
  /* ---------------------------------------------------------------- */

  setData(notes: Note[], edges: Edge[]): void {
    this.graph = buildGraph(notes, edges);
    this.index.rebuild(this.graph.nodes);

    this.hasContinuousAnimation = this.wantsContinuousFrames();

    if (this.options.physicsEnabled) this.resetLayout();

    // Drop selections for notes that no longer exist.
    let changed = false;
    for (const id of this.selection) {
      if (!this.graph.index.has(id)) {
        this.selection.delete(id);
        changed = true;
      }
    }
    if (changed) this.callbacks.onSelectionChange?.([...this.selection]);

    // Galaxy geometry is derived from membership, so it has to be recomputed
    // whenever the notes change.
    if (this.galaxies.length > 0) this.setGalaxies(this.galaxies);
    this.recomputeGalaxyLinks();

    this.invalidate();
  }

  /**
   * Replace the galaxy set.
   *
   * Each galaxy's centre and radius are recomputed from its actual members, so
   * a galaxy always encloses its notes even after they have been dragged
   * around. The stored values are treated as a cache of the measurement, not
   * as the source of truth — which means a galaxy can never drift away from
   * the notes it contains.
   */
  setGalaxies(galaxies: readonly Galaxy[]): void {
    this.galaxies = galaxies.map((galaxy) => {
      const members = this.graph.nodes.filter((node) => node.galaxyId === galaxy.id);
      const stats = measureGalaxy(galaxy, members);
      return {
        ...galaxy,
        x: members.length > 0 ? stats.centroid.x : galaxy.x,
        y: members.length > 0 ? stats.centroid.y : galaxy.y,
        radius: stats.radius,
      };
    });
    this.recomputeGalaxyLinks();
    this.hasContinuousAnimation = this.wantsContinuousFrames();
    this.invalidate();
  }

  getGalaxies(): readonly Galaxy[] {
    return this.galaxies;
  }

  setOptions(options: EngineOptions): void {
    const wasPhysics = this.options.physicsEnabled;
    this.options = { ...this.options, ...options };

    this.hasContinuousAnimation = this.wantsContinuousFrames();

    if (this.options.physicsEnabled && !wasPhysics) this.resetLayout();
    this.invalidate();
  }

  /**
   * Does anything on screen animate on its own?
   *
   * This is the switch that decides whether the render loop keeps scheduling
   * frames or goes fully idle. Getting it wrong in one direction means a frozen
   * animation; in the other, a laptop fan that never stops.
   */
  private wantsContinuousFrames(): boolean {
    if (this.options.reduceMotion) return false;
    // The nebula drifts and galaxies rotate, so any board with either keeps
    // animating regardless of its contents.
    if (this.options.background === 'nebula') return true;
    if (this.galaxies.length > 0) return true;
    // Firing synapses and scintillating neurons are time-driven as well.
    if (this.options.neuralActivity !== false && this.graph.edges.length > 0) return true;
    return this.graph.edges.some((edge) => edge.animated);
  }

  /**
   * Collapse note-to-note edges into galaxy-to-galaxy axons with weights.
   *
   * Derived once per data change rather than per frame: at galaxy zoom this is
   * what the axon layer draws, and walking every edge sixty times a second on a
   * 6 000-note board would cost more than everything else combined.
   */
  private recomputeGalaxyLinks(): void {
    if (this.galaxies.length === 0) {
      this.galaxyLinks = [];
      return;
    }

    const counts = new Map<string, { a: string; b: string; weight: number }>();

    for (const edge of this.graph.edges) {
      const sourceIndex = this.graph.index.get(edge.source);
      const targetIndex = this.graph.index.get(edge.target);
      if (sourceIndex === undefined || targetIndex === undefined) continue;

      const a = this.graph.nodes[sourceIndex]!.galaxyId;
      const b = this.graph.nodes[targetIndex]!.galaxyId;
      if (!a || !b || a === b) continue;

      // Order the pair so A→B and B→A accumulate into a single axon.
      const [first, second] = a < b ? [a, b] : [b, a];
      const key = `${first}|${second}`;
      const existing = counts.get(key);
      if (existing) existing.weight += 1;
      else counts.set(key, { a: first, b: second, weight: 1 });
    }

    this.galaxyLinks = [...counts.values()];
  }

  private resetLayout(): void {
    const bodies: LayoutBody[] = this.graph.nodes.map((node) => ({
      id: node.id,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      mass: node.mass,
      fixed: node.fixed,
    }));

    const links: LayoutLink[] = [];
    for (const edge of this.graph.edges) {
      const source = this.graph.index.get(edge.source);
      const target = this.graph.index.get(edge.target);
      if (source !== undefined && target !== undefined) {
        links.push({ source, target, weight: edge.weight });
      }
    }

    this.layout.setGraph(bodies, links);
    this.layout.reheat(1);
  }

  /** Copy simulated positions back onto the render graph and spatial index. */
  private syncLayoutToGraph(): void {
    const xs = this.layout.x;
    const ys = this.layout.y;
    for (let i = 0; i < this.graph.nodes.length; i++) {
      const node = this.graph.nodes[i]!;
      node.x = xs[i]! - node.width / 2;
      node.y = ys[i]! - node.height / 2;
      this.index.update(node.id, {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Hit testing                                                       */
  /* ---------------------------------------------------------------- */

  hitTest(screen: Point): HitTarget {
    const world = this.viewport.toWorld(screen.x, screen.y);
    const nodeId = this.index.hit(world);
    if (nodeId) return { type: 'node', id: nodeId };

    const edgeId = this.hitEdge(world);
    if (edgeId) return { type: 'edge', id: edgeId };

    return { type: 'canvas' };
  }

  /**
   * Find an edge near a world point.
   *
   * Bezier distance has no closed form, so the curve is sampled at a handful of
   * points and the nearest sample wins. Twelve samples is enough at any zoom we
   * allow, and keeps this comfortably inside a pointermove budget.
   */
  private hitEdge(world: Point): string | null {
    const slop = CANVAS.EDGE_HIT_SLOP / this.viewport.zoom;
    const slopSquared = slop * slop;

    for (const edge of this.graph.edges) {
      const sourceIndex = this.graph.index.get(edge.source);
      const targetIndex = this.graph.index.get(edge.target);
      if (sourceIndex === undefined || targetIndex === undefined) continue;

      const source = this.graph.nodes[sourceIndex]!;
      const target = this.graph.nodes[targetIndex]!;

      // Cheap reject on the bounding box before sampling.
      const minX = Math.min(source.x, target.x) - slop;
      const maxX = Math.max(source.x + source.width, target.x + target.width) + slop;
      const minY = Math.min(source.y, target.y) - slop;
      const maxY = Math.max(source.y + source.height, target.y + target.height) + slop;
      if (world.x < minX || world.x > maxX || world.y < minY || world.y > maxY) continue;

      const from = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
      const to = { x: target.x + target.width / 2, y: target.y + target.height / 2 };

      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const px = from.x + (to.x - from.x) * t;
        const py = from.y + (to.y - from.y) * t;
        const dx = px - world.x;
        const dy = py - world.y;
        if (dx * dx + dy * dy <= slopSquared) return edge.id;
      }
    }

    return null;
  }

  /* ---------------------------------------------------------------- */
  /* Pointer input                                                     */
  /* ---------------------------------------------------------------- */

  onPointerDown(screen: Point, modifiers: { shift?: boolean; meta?: boolean; button?: number }): void {
    this.pointerStart = screen;
    this.lastPointer = screen;
    this.lastPointerTime = now();
    this.viewport.stop();

    // Middle button or space-pan always pans, regardless of the active tool.
    if (modifiers.button === 1) {
      this.mode = 'panning';
      this.interacting = true;
      return;
    }

    const target = this.hitTest(screen);

    if (target.type === 'node') {
      const edgeHandle = this.isOnConnectHandle(screen, target.id);
      if (edgeHandle) {
        this.mode = 'connecting';
        this.connectFrom = target.id;
        this.pendingTo = this.viewport.toWorld(screen.x, screen.y);
        this.invalidate();
        return;
      }

      if (!this.selection.has(target.id)) {
        if (!modifiers.shift) this.selection.clear();
        this.selection.add(target.id);
        this.callbacks.onSelectionChange?.([...this.selection]);
      } else if (modifiers.shift) {
        this.selection.delete(target.id);
        this.callbacks.onSelectionChange?.([...this.selection]);
      }

      this.mode = 'dragging';
      this.dragOrigins.clear();
      for (const id of this.selection) {
        const node = this.graph.nodes[this.graph.index.get(id) ?? -1];
        if (node) this.dragOrigins.set(id, { x: node.x, y: node.y });
      }
      this.interacting = true;
      this.invalidate();
      return;
    }

    if (!modifiers.shift && this.selection.size > 0) {
      this.selection.clear();
      this.callbacks.onSelectionChange?.([]);
    }
    this.mode = 'panning';
    this.interacting = true;
    this.invalidate();
  }

  onPointerMove(screen: Point): void {
    const dx = screen.x - this.lastPointer.x;
    const dy = screen.y - this.lastPointer.y;
    const elapsed = Math.max(1, now() - this.lastPointerTime);

    switch (this.mode) {
      case 'panning':
        this.viewport.panBy(dx, dy);
        this.callbacks.onViewportChange?.(this.viewport.toJSON());
        this.invalidate();
        break;

      case 'dragging': {
        this.dragSelection(screen);

        // Live drop-target feedback: highlight the galaxy the note would land
        // in if released now.
        const world = this.viewport.toWorld(screen.x, screen.y);
        const target = galaxyAt(world, this.galaxies)?.id ?? null;
        if (target !== this.galaxyDropTarget) {
          this.galaxyDropTarget = target;
          this.invalidate();
        }
        break;
      }

      case 'connecting':
        this.pendingTo = this.viewport.toWorld(screen.x, screen.y);
        this.invalidate();
        break;

      case 'idle': {
        const target = this.hitTest(screen);
        const next = target.type === 'node' ? target.id : null;
        if (next !== this.hovered) {
          this.hovered = next;
          this.callbacks.onHoverChange?.(next);
          this.invalidate();
        }
        break;
      }

      default:
        break;
    }

    // Track velocity for the momentum flick on release.
    if (this.mode === 'panning') {
      this.viewport.setMomentum((dx / elapsed) * 1000, (dy / elapsed) * 1000);
    }

    this.lastPointer = screen;
    this.lastPointerTime = now();
  }

  onPointerUp(screen: Point): void {
    if (this.mode === 'connecting' && this.connectFrom) {
      const target = this.hitTest(screen);
      if (target.type === 'node' && target.id !== this.connectFrom) {
        this.callbacks.onEdgeCreate?.(this.connectFrom, target.id);
      }
      this.connectFrom = null;
      this.pendingTo = null;
    }

    if (this.mode === 'dragging' && this.dragOrigins.size > 0) {
      const world = this.viewport.toWorld(screen.x, screen.y);
      const target = galaxyAt(world, this.galaxies);

      const moves: Array<{ id: string; x: number; y: number }> = [];
      const galaxyMoves: Array<{
        noteId: string;
        galaxyId: string | null;
        x: number;
        y: number;
      }> = [];

      for (const id of this.dragOrigins.keys()) {
        const node = this.graph.nodes[this.graph.index.get(id) ?? -1];
        if (!node) continue;

        const nextGalaxy = target?.id ?? null;

        if (nextGalaxy !== node.galaxyId) {
          // Re-place the note inside its new galaxy. Dropping on the rim would
          // otherwise leave it visually outside the thing it now belongs to.
          const memberCount = target
            ? this.graph.nodes.filter((n) => n.galaxyId === target.id).length
            : 0;
          const position = target
            ? relocateToGalaxy(
                { x: node.x + node.width / 2, y: node.y + node.height / 2 },
                node,
                target,
                memberCount,
              )
            : { x: node.x, y: node.y };

          node.x = position.x;
          node.y = position.y;
          node.galaxyId = nextGalaxy;
          this.index.update(id, {
            x: node.x,
            y: node.y,
            width: node.width,
            height: node.height,
          });

          galaxyMoves.push({ noteId: id, galaxyId: nextGalaxy, x: node.x, y: node.y });
        }

        moves.push({ id, x: node.x, y: node.y });
      }

      if (galaxyMoves.length > 0) {
        this.callbacks.onGalaxyChange?.(galaxyMoves);
        this.setGalaxies(this.galaxies); // membership changed — re-measure
      }
      if (moves.length > 0) this.callbacks.onNodeMove?.(moves);

      this.dragOrigins.clear();
      this.galaxyDropTarget = null;
      if (this.options.physicsEnabled) this.layout.reheat(0.35);
    }

    // A flick keeps the camera moving; a slow release does not.
    if (this.mode !== 'panning') this.viewport.setMomentum(0, 0);

    this.mode = 'idle';
    this.interacting = false;
    this.invalidate();
  }

  onDoubleClick(screen: Point): void {
    const target = this.hitTest(screen);
    if (target.type === 'node') {
      this.callbacks.onNodeDoubleClick?.(target.id);
      return;
    }

    const world = this.viewport.toWorld(screen.x, screen.y);

    // Double-clicking empty space *inside* a galaxy zooms into it rather than
    // creating a note — at that zoom the individual notes are not visible, so
    // "create a note here" would put one somewhere the user cannot see.
    if (this.viewport.zoom < CANVAS.LOD_LABEL_THRESHOLD) {
      const galaxy = galaxyAt(world, this.galaxies);
      if (galaxy) {
        this.zoomToGalaxy(galaxy.id);
        this.callbacks.onGalaxyOpen?.(galaxy.id);
        return;
      }
    }

    this.callbacks.onCanvasDoubleClick?.(world);
  }

  /** Frame a single galaxy, close enough that its notes become readable. */
  zoomToGalaxy(galaxyId: string, animate = true): void {
    const galaxy = this.galaxies.find((candidate) => candidate.id === galaxyId);
    if (!galaxy) return;

    this.viewport.fit(
      {
        x: galaxy.x - galaxy.radius,
        y: galaxy.y - galaxy.radius * 0.82,
        width: galaxy.radius * 2,
        height: galaxy.radius * 1.64,
      },
      { padding: 80, maxZoom: 1, animate },
    );
    this.invalidate();
  }

  /**
   * The opening view: everything at once, from far enough out that the board
   * reads as a set of galaxies rather than a wall of notes.
   *
   * `maxZoom` is capped well below 1 deliberately. On a board with only a
   * handful of notes, an uncapped fit would zoom right in and the user would
   * never see the galaxy presentation the product is built around.
   */
  fitToGalaxies(animate = false): void {
    if (this.galaxies.length === 0) {
      this.fitToContent(animate);
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const galaxy of this.galaxies) {
      if (galaxy.deletedAt) continue;
      minX = Math.min(minX, galaxy.x - galaxy.radius);
      maxX = Math.max(maxX, galaxy.x + galaxy.radius);
      minY = Math.min(minY, galaxy.y - galaxy.radius * 0.82);
      maxY = Math.max(maxY, galaxy.y + galaxy.radius * 0.82);
    }

    if (!Number.isFinite(minX)) {
      this.fitToContent(animate);
      return;
    }

    // The cap must sit *below* `LOD_CLUSTER_THRESHOLD`, not above it. Capping
    // higher meant a small board framed at a zoom where notes still rendered
    // as full boxes — so the "farthest view" was not the galaxy view at all,
    // which is the whole point of this method.
    this.viewport.fit(
      { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      { padding: 140, maxZoom: CANVAS.LOD_CLUSTER_THRESHOLD * 0.8, animate },
    );
    this.invalidate();
  }

  onWheel(screen: Point, deltaX: number, deltaY: number, deltaMode: number, ctrlKey: boolean): void {
    // Trackpad pinch arrives as wheel + ctrlKey; a plain two-finger scroll
    // should pan, which is what users of every other canvas app expect.
    if (ctrlKey || deltaX === 0) {
      this.viewport.zoomAt(screen.x, screen.y, wheelToZoomFactor(deltaY, deltaMode));
    } else {
      this.viewport.panBy(-deltaX, -deltaY);
    }
    this.callbacks.onViewportChange?.(this.viewport.toJSON());
    this.invalidate();
  }

  private dragSelection(screen: Point): void {
    const start = this.viewport.toWorld(this.pointerStart.x, this.pointerStart.y);
    const current = this.viewport.toWorld(screen.x, screen.y);
    const dx = current.x - start.x;
    const dy = current.y - start.y;
    const grid = this.options.snapToGrid ? CANVAS.GRID_SIZE : 0;

    for (const [id, origin] of this.dragOrigins) {
      const index = this.graph.index.get(id);
      if (index === undefined) continue;
      const node = this.graph.nodes[index]!;

      let x = origin.x + dx;
      let y = origin.y + dy;
      if (grid > 0) {
        x = Math.round(x / grid) * grid;
        y = Math.round(y / grid) * grid;
      }

      node.x = x;
      node.y = y;
      this.index.update(id, { x, y, width: node.width, height: node.height });

      if (this.options.physicsEnabled) {
        this.layout.setPosition(index, x + node.width / 2, y + node.height / 2, true);
      }
    }

    this.invalidate();
  }

  /**
   * Is the pointer within the connect handle ring around a node's edge?
   *
   * Dragging from the border creates a link; dragging from the middle moves the
   * note. The ring is measured in *screen* pixels so it stays grabbable at any
   * zoom level.
   */
  private isOnConnectHandle(screen: Point, nodeId: string): boolean {
    const index = this.graph.index.get(nodeId);
    if (index === undefined) return false;
    const node = this.graph.nodes[index]!;

    const topLeft = this.viewport.toScreen(node.x, node.y);
    const bottomRight = this.viewport.toScreen(node.x + node.width, node.y + node.height);
    const band = 10;

    const nearLeft = Math.abs(screen.x - topLeft.x) < band;
    const nearRight = Math.abs(screen.x - bottomRight.x) < band;
    const nearTop = Math.abs(screen.y - topLeft.y) < band;
    const nearBottom = Math.abs(screen.y - bottomRight.y) < band;

    return nearLeft || nearRight || nearTop || nearBottom;
  }

  private buildPendingEdge(): RenderOptions['pendingEdge'] {
    if (!this.connectFrom || !this.pendingTo) return null;
    const index = this.graph.index.get(this.connectFrom);
    if (index === undefined) return null;
    const node = this.graph.nodes[index]!;
    return {
      from: { x: node.x + node.width / 2, y: node.y + node.height / 2 },
      to: this.pendingTo,
      valid: true,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Selection & framing                                               */
  /* ---------------------------------------------------------------- */

  setSelection(ids: readonly string[]): void {
    this.selection = new Set(ids);
    this.callbacks.onSelectionChange?.([...this.selection]);
    this.invalidate();
  }

  getSelection(): string[] {
    return [...this.selection];
  }

  /** Dim everything except a node and its neighbourhood. */
  setFocus(ids: ReadonlySet<string> | null): void {
    this.focus = ids;
    this.invalidate();
  }

  fitToContent(animate = true): void {
    const nodes = this.graph.nodes.filter((n) => !n.hidden);
    if (nodes.length === 0) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
      if (node.x < minX) minX = node.x;
      if (node.y < minY) minY = node.y;
      if (node.x + node.width > maxX) maxX = node.x + node.width;
      if (node.y + node.height > maxY) maxY = node.y + node.height;
    }

    this.viewport.fit(
      { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      { animate },
    );
    this.invalidate();
  }

  focusNode(id: string, animate = true): void {
    const index = this.graph.index.get(id);
    if (index === undefined) return;
    const node = this.graph.nodes[index]!;
    this.viewport.centerOn(node.x + node.width / 2, node.y + node.height / 2, animate);
    this.invalidate();
  }

  get renderStats() {
    return this.renderer.stats;
  }
}

/** How long a birth animation runs, in milliseconds. */
const BIRTH_MS = 900;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
