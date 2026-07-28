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
import {
  CANVAS,
  bodyOf,
  buildGraph,
  galaxyAt,
  measureGalaxy,
  relocateToGalaxy,
  separateGalaxies,
  stellarForAge,
} from '@voynote/core';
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
  /** A galaxy itself was dragged to a new centre. */
  onGalaxyMove?: (galaxyId: string, x: number, y: number) => void;
  /** Notes were dropped into Gargantua and should be destroyed. */
  onNotesDestroyed?: (ids: string[]) => void;
  /** A galaxy was dropped into Gargantua, along with everything in it. */
  onGalaxyDestroyed?: (galaxyId: string) => void;
  /** The pointer moved onto or off the hole, so the cursor can say so. */
  onGargantuaHover?: (over: boolean) => void;
  /** A star was clicked; the UI opens a card for exactly this one. */
  onNodeActivate?: (id: string | null) => void;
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

  /**
   * Where the wastebasket sits, in world space.
   *
   * Recomputed with the galaxies so it always sits *outside* the board rather
   * than at a fixed coordinate that a growing board would eventually swallow.
   */
  private gargantua: { x: number; y: number; radius: number } | null = null;
  /**
   * Where the user dragged it, if they ever did.
   *
   * `placeGargantua` derives a sensible spot from the board's extent, which is
   * right until somebody deliberately moves the hole — after which recomputing
   * would drag it back on the next edit. Once this is set, the derivation only
   * supplies the radius.
   */
  private gargantuaPlacement: { x: number; y: number } | null = null;
  /** True while a drag is hovering over Gargantua. */
  private trashArmed = false;
  /** Grab offset while the hole itself is being dragged. */
  private gargantuaDrag: { dx: number; dy: number } | null = null;
  /** Last reported hover state for the hole, so the callback is not spammed. */
  private hoveringGargantua = false;

  /** The reticle the panel raises to point at a row's counterpart. */
  private locator: { id: string; at: number } | null = null;
  /** The single note whose card is open on the canvas. */
  private openCardId: string | null = null;

  /** Galaxy being dragged, with the offset from its centre to the grab point. */
  private galaxyDrag: { id: string; dx: number; dy: number } | null = null;

  /**
   * The inputs `setData` last saw.
   *
   * Kept so a call can ask "did anything the renderer cares about actually
   * change?" — see `setData`.
   */
  private lastNotes: Note[] | null = null;
  private lastEdges: Edge[] | null = null;

  /** Timestamp of the last ambient (clock-driven) frame. See `frame`. */
  private lastAmbientFrame = 0;

  /**
   * Camera velocity while a drag is pushed against the edge of the canvas.
   *
   * Without this, dragging is limited to what is already on screen — and the
   * one place you most need to drag *to*, the wastebasket, deliberately sits
   * outside the board. You could see the star or the hole but never both, so
   * the gesture existed and was impossible to perform. Pushing at the edge now
   * scrolls the world under the pointer, which is how every canvas app has
   * solved this.
   */
  private edgePan: Point | null = null;
  /** Last pointer position, kept so edge panning can re-drag between moves. */
  private edgePanPointer: Point = { x: 0, y: 0 };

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
    createSurface: (width: number, height?: number) => Surface,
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

    const edgePanning = this.stepEdgePan(delta);
    if (edgePanning) this.dirty = true;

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
    /*
     * Ambient animation runs at half rate.
     *
     * The nebula drifts, galaxies turn at 0.012 rad/s and neurons scintillate —
     * all real, all continuous, and none of it fast enough for anyone to tell
     * 30fps from 60. Redrawing the whole board sixty times a second so that a
     * galaxy can rotate by four thousandths of a degree is how a notes app ends
     * up spinning a laptop fan while the user reads.
     *
     * Anything the user is *driving* — a pan, a drag, a zoom — sets `dirty` and
     * bypasses this entirely, so interaction stays at the full frame rate where
     * the difference is genuinely visible.
     */
    const animating = this.hasContinuousAnimation && !this.options.reduceMotion;
    if (animating && timestamp - this.lastAmbientFrame >= AMBIENT_FRAME_MS) {
      this.lastAmbientFrame = timestamp;
      this.dirty = true;
    }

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
        gargantua: this.gargantua,
        trashArmed: this.trashArmed,
        locator: this.locator,
        openCardId: this.openCardId,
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
    if (viewportMoving || physicsRunning || edgePanning || this.dirty || animating) this.schedule();
  };

  /* ---------------------------------------------------------------- */
  /* Data                                                              */
  /* ---------------------------------------------------------------- */

  /**
   * Replace the board contents.
   *
   * ### Why this bothers to diff
   *
   * The UI holds notes in React state, so *any* edit produces a new array and
   * this method is called again. Typing a single character in the editor was
   * therefore rebuilding the entire graph, rebuilding the spatial index,
   * re-measuring every galaxy from its members and recomputing the axon list —
   * twice, because the caller then re-applied the galaxies as well. Measured on
   * a 109-note board that was ~7ms *per keystroke*; on a board of a thousand it
   * would be seventy, which is not a text editor any more.
   *
   * The fix is to notice that almost every edit changes only what a note
   * *says*. Titles, body text, colours and intensities are per-node fields the
   * renderer reads directly — they can be patched onto the existing nodes in
   * one pass. Nothing downstream depends on them: not the quadtree, which
   * indexes geometry; not the galaxy measurements, which are positional; not
   * the axon weights, which are topological.
   *
   * So the expensive path runs only when the *structure* changed — a note
   * added, removed, moved, resized, or re-homed to another galaxy — and the
   * common case is a linear patch with no allocation at all.
   */
  setData(notes: Note[], edges: Edge[]): void {
    if (this.lastNotes && this.lastEdges && this.canPatchInPlace(notes, edges)) {
      this.patchInPlace(notes);
      this.lastNotes = notes;
      this.lastEdges = edges;
      this.invalidate();
      return;
    }

    this.lastNotes = notes;
    this.lastEdges = edges;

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
   * Is the difference between these arrays and the last ones purely textual?
   *
   * Deliberately conservative: anything it is not certain about falls through
   * to the full rebuild, so the worst case of being wrong here is the old
   * behaviour rather than a stale canvas.
   */
  private canPatchInPlace(notes: Note[], edges: Edge[]): boolean {
    const previous = this.lastNotes!;
    if (notes === previous) return true;
    if (notes.length !== previous.length) return false;

    // Edges are compared by identity only. They are rewritten far less often
    // than notes, and a changed edge list means topology, which is a rebuild.
    if (edges !== this.lastEdges) return false;

    for (let i = 0; i < notes.length; i++) {
      const next = notes[i]!;
      const last = previous[i]!;
      if (next === last) continue;

      if (
        next.id !== last.id ||
        next.x !== last.x ||
        next.y !== last.y ||
        next.width !== last.width ||
        next.height !== last.height ||
        next.galaxyId !== last.galaxyId ||
        next.isHidden !== last.isHidden ||
        next.isPinned !== last.isPinned ||
        next.isLocked !== last.isLocked ||
        // A soft delete removes the node from the graph entirely.
        Boolean(next.deletedAt) !== Boolean(last.deletedAt) ||
        next.style.shape !== last.style.shape
      ) {
        return false;
      }
    }

    return true;
  }

  /** Copy the cheap per-node fields across without touching any index. */
  private patchInPlace(notes: Note[]): void {
    for (const note of notes) {
      const index = this.graph.index.get(note.id);
      if (index === undefined) continue;
      const node = this.graph.nodes[index]!;

      node.label = note.title;
      node.body = (note.contentText ?? '').slice(0, 240);
      node.color = note.style.color;
      node.intensity = note.style.intensity;
      // Changing which world a note is drawn as is appearance, not structure:
      // nothing indexed by geometry or topology moves, so it patches like a
      // colour rather than forcing a rebuild. The sprite cache keys on
      // `kind|seed`, so the new body is simply a different cache entry.
      node.kind = bodyOf(note.style, note.id);

      // Ageing is derived from `updatedAt`, and editing a note resets it — so
      // a note visibly burns white again the moment you touch it.
      const age = stellarForAge(note.updatedAt);
      node.glow = age.color;
      node.decay = age.decay;
      node.swell = age.swell;
    }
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
    // One pass to bucket members by galaxy, rather than a `filter` per galaxy.
    // The old version was O(galaxies × notes) and ran on every data change.
    const members = new Map<string, typeof this.graph.nodes>();
    for (const node of this.graph.nodes) {
      if (!node.galaxyId) continue;
      const bucket = members.get(node.galaxyId);
      if (bucket) bucket.push(node);
      else members.set(node.galaxyId, [node]);
    }

    const measured = galaxies.map((galaxy) => {
      const own = members.get(galaxy.id) ?? [];
      const stats = measureGalaxy(galaxy, own);

      // Push the region's brightness down onto its members. Denormalising it
      // here — where we are already walking the membership — keeps the star
      // pass free of a per-node map lookup sixty times a second.
      const glow = galaxy.glow ?? 1;
      for (const node of own) node.glowScale = glow;

      return {
        ...galaxy,
        // A galaxy the user has placed by hand keeps its centre; one that has
        // never been moved follows its notes. Without this, dragging a galaxy
        // was undone by the next measurement.
        x: galaxy.isPinned ? galaxy.x : own.length > 0 ? stats.centroid.x : galaxy.x,
        y: galaxy.isPinned ? galaxy.y : own.length > 0 ? stats.centroid.y : galaxy.y,
        radius: stats.radius,
      };
    });

    // Discs must never intersect: two overlapping galaxies read as one smear
    // with two names in it, and the whole galaxy view stops meaning anything.
    this.galaxies = separateGalaxies(measured);

    this.placeGargantua();
    this.recomputeGalaxyLinks();
    this.hasContinuousAnimation = this.wantsContinuousFrames();
    this.invalidate();
  }

  /**
   * Park the wastebasket outside the board.
   *
   * Derived from the current extent rather than fixed, so it is always well
   * clear of the outermost galaxy however far the board grows — you should
   * have to travel to throw something away, and you should never hit it by
   * accident while arranging notes.
   */
  private placeGargantua(): void {
    if (this.galaxies.length === 0) {
      this.gargantua = null;
      return;
    }

    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let reach = 0;

    for (const galaxy of this.galaxies) {
      if (galaxy.deletedAt) continue;
      maxX = Math.max(maxX, galaxy.x + galaxy.radius);
      minY = Math.min(minY, galaxy.y - galaxy.radius);
      maxY = Math.max(maxY, galaxy.y + galaxy.radius);
      reach = Math.max(reach, galaxy.radius);
    }

    if (!Number.isFinite(maxX)) {
      this.gargantua = null;
      return;
    }

    const radius = Math.max(260, reach * 0.7);

    /*
     * Derived once, then held.
     *
     * The position used to be recomputed from the board's extent on every call
     * — and this is called whenever the galaxies are re-measured, which is
     * whenever any note moves. So the hole drifted: dragging a note near the
     * right-hand edge of the board pushed `maxX` out, and the wastebasket
     * slid away from under the cursor mid-gesture. A fixed point in space that
     * moves when you reach for it is the one thing it must not be.
     *
     * The derivation still runs the first time, because where it goes genuinely
     * depends on where the galaxies are. After that only the radius tracks the
     * board, which is safe: growing the hole in place does not move it.
     */
    this.gargantuaAnchor ??= { x: maxX + radius * 3.4, y: (minY + maxY) / 2 };

    this.gargantua = {
      x: this.gargantuaPlacement?.x ?? this.gargantuaAnchor.x,
      y: this.gargantuaPlacement?.y ?? this.gargantuaAnchor.y,
      radius,
    };
  }

  /**
   * Where the derivation first put the hole.
   *
   * Distinct from `gargantuaPlacement`, which records a *user* decision and
   * survives a reset. This is only the memory of the first derivation, so that
   * repeating it cannot produce a different answer.
   */
  private gargantuaAnchor: { x: number; y: number } | null = null;

  /**
   * Put Gargantua somewhere by hand.
   *
   * Pins it: from here on the derived position is ignored and only the radius
   * keeps tracking the size of the board.
   */
  setGargantuaPosition(x: number, y: number): void {
    this.gargantuaPlacement = { x, y };
    if (this.gargantua) this.gargantua = { ...this.gargantua, x, y };
    this.invalidate();
  }

  /** Hand it back to the automatic placement. */
  resetGargantuaPosition(): void {
    // Drop the remembered derivation as well, so a reset genuinely re-derives
    // from the board as it is now rather than restoring where it once was.
    this.gargantuaAnchor = null;
    this.gargantuaPlacement = null;
    this.placeGargantua();
    this.invalidate();
  }

  /**
   * Is this world point on the hole itself?
   *
   * Tighter than `overGargantua`, which is the *capture* radius used when
   * releasing a note. Grabbing has to mean the visible body, or panning near
   * the hole would pick it up instead.
   */
  private onGargantua(world: Point): boolean {
    const g = this.gargantua;
    if (!g) return false;
    /*
     * Match what is actually on screen.
     *
     * `g.radius` is the *shadow*, but the object you see is the disc, which
     * reaches several times further. Testing against 1.5x the shadow meant the
     * grab zone was a small circle in the middle of a large bright thing:
     * clicking anywhere on the disc — which is to say, clicking on the black
     * hole — panned the board instead of picking it up.
     *
     * 4x sits comfortably inside the visible disc without reaching so far that
     * an ordinary pan near the hole gets captured.
     */
    return Math.hypot(world.x - g.x, world.y - g.y) < g.radius * 5.5;
  }

  /**
   * Is the pointer over the hole right now?
   *
   * Exposed so the canvas can change the cursor. A draggable object that gives
   * no sign of being draggable is, for most people, not draggable — which is
   * most of why this gesture went unfound.
   */
  isOverGargantua(screen: Point): boolean {
    return this.onGargantua(this.viewport.toWorld(screen.x, screen.y));
  }

  getGargantua(): { x: number; y: number; radius: number } | null {
    return this.gargantua;
  }

  /** True while a drag is hovering over the wastebasket. Drives its flare. */
  isTrashArmed(): boolean {
    return this.trashArmed;
  }

  /** Is a world point inside Gargantua's capture radius? */
  private overGargantua(world: Point): boolean {
    const g = this.gargantua;
    if (!g) return false;
    // Generous: the disc reads as much bigger than the shadow, so anything
    // released inside the visible disc should be swallowed.
    return Math.hypot(world.x - g.x, world.y - g.y) < g.radius * 2.6;
  }

  /* ---------------------------------------------------------------- */
  /* Panel coordination                                                */
  /* ---------------------------------------------------------------- */

  /**
   * Point the camera and a reticle at something the panel selected.
   *
   * The two halves of the workspace have to agree on what is being discussed;
   * this is the canvas half of that contract.
   */
  setLocator(id: string | null, animate = true): void {
    if (!id) {
      this.locator = null;
      this.invalidate();
      return;
    }

    this.locator = { id, at: now() };

    if (this.graph.index.has(id)) this.focusNode(id, animate);
    else if (this.galaxies.some((galaxy) => galaxy.id === id)) this.zoomToGalaxy(id, animate);

    this.invalidate();
  }

  /**
   * Light a star because the pointer is over its row in the panel.
   *
   * The inverse of `onHoverChange`, and the other half of keeping the two views
   * agreed. Does not fire the callback: the panel already knows what it is
   * hovering, and echoing it back would be a loop.
   */
  setHovered(id: string | null): void {
    if (this.hovered === id) return;
    this.hovered = id;
    this.invalidate();
  }

  /** Open the card for exactly one note, or close it. */
  setOpenCard(id: string | null): void {
    this.openCardId = id;
    this.invalidate();
  }

  getOpenCard(): string | null {
    return this.openCardId;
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

    const grabWorld = this.viewport.toWorld(screen.x, screen.y);

    // The hole itself is draggable, so it can be parked wherever suits the
    // board. Tested before galaxies because it lives outside all of them.
    if (this.onGargantua(grabWorld)) {
      const g = this.gargantua!;
      this.gargantuaDrag = { dx: grabWorld.x - g.x, dy: grabWorld.y - g.y };
      this.mode = 'dragging';
      this.interacting = true;
      this.invalidate();
      return;
    }

    // Empty space *inside* a galaxy drags the galaxy itself, but only once you
    // are far enough out that the galaxy is the thing you are looking at.
    // Closer in, the same gesture has to stay a pan, or arranging notes becomes
    // impossible.
    if (this.viewport.zoom < CANVAS.LOD_LABEL_THRESHOLD) {
      const galaxy = galaxyAt(grabWorld, this.galaxies);
      if (galaxy) {
        this.galaxyDrag = { id: galaxy.id, dx: grabWorld.x - galaxy.x, dy: grabWorld.y - galaxy.y };
        this.mode = 'dragging';
        this.interacting = true;
        this.invalidate();
        return;
      }
    }

    if (!modifiers.shift && this.selection.size > 0) {
      this.selection.clear();
      this.callbacks.onSelectionChange?.([]);
    }
    // Clicking empty space dismisses the open card, the same way clicking away
    // from a popover closes it anywhere else.
    if (this.openCardId) {
      this.openCardId = null;
      this.callbacks.onNodeActivate?.(null);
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
        this.updateEdgePan(screen);
        const world = this.viewport.toWorld(screen.x, screen.y);

        if (this.gargantuaDrag) {
          this.setGargantuaPosition(
            world.x - this.gargantuaDrag.dx,
            world.y - this.gargantuaDrag.dy,
          );
          break;
        }

        // Moving a whole galaxy, rather than the notes inside one.
        if (this.galaxyDrag) {
          // A galaxy can be thrown away the same way a note can. Arming here as
          // well as in the note branch is what makes the wastebasket a place
          // rather than a special case for one kind of object.
          const armed = this.overGargantua(world);
          if (armed !== this.trashArmed) this.trashArmed = armed;

          const dragged = this.galaxyDrag;
          const index = this.galaxies.findIndex((galaxy) => galaxy.id === dragged.id);
          if (index >= 0) {
            const galaxy = this.galaxies[index]!;
            const nextX = world.x - dragged.dx;
            const nextY = world.y - dragged.dy;
            // Carry the members with it, so a galaxy stays made of its notes.
            const shiftX = nextX - galaxy.x;
            const shiftY = nextY - galaxy.y;
            for (const node of this.graph.nodes) {
              if (node.galaxyId !== galaxy.id) continue;
              node.x += shiftX;
              node.y += shiftY;
              this.index.update(node.id, {
                x: node.x,
                y: node.y,
                width: node.width,
                height: node.height,
              });
            }
            this.galaxies[index] = { ...galaxy, x: nextX, y: nextY, isPinned: true };
            this.invalidate();
          }
          break;
        }

        this.dragSelection(screen);

        // Live drop-target feedback: highlight the galaxy the note would land
        // in if released now, or arm the wastebasket.
        const armed = this.overGargantua(world);
        if (armed !== this.trashArmed) {
          this.trashArmed = armed;
          this.invalidate();
        }

        const target = armed ? null : (galaxyAt(world, this.galaxies)?.id ?? null);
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

        const overHole = !next && this.onGargantua(this.viewport.toWorld(screen.x, screen.y));
        if (overHole !== this.hoveringGargantua) {
          this.hoveringGargantua = overHole;
          this.callbacks.onGargantuaHover?.(overHole);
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
    this.edgePan = null;

    /*
     * A click on a star, as opposed to a drag of one.
     *
     * Pressing on a node always enters `dragging`, because we cannot know yet
     * which gesture this is. If the pointer never really moved, it was a click,
     * and a click on a star opens the card for that one star — the only box the
     * canvas ever draws.
     */
    if (this.mode === 'dragging' && !this.galaxyDrag) {
      const travelled = Math.hypot(
        screen.x - this.pointerStart.x,
        screen.y - this.pointerStart.y,
      );
      if (travelled < 4) {
        const target = this.hitTest(screen);
        if (target.type === 'node') {
          const next = this.openCardId === target.id ? null : target.id;
          this.openCardId = next;
          this.callbacks.onNodeActivate?.(next);
        }
      }
    }

    if (this.mode === 'connecting' && this.connectFrom) {
      const target = this.hitTest(screen);
      if (target.type === 'node' && target.id !== this.connectFrom) {
        this.callbacks.onEdgeCreate?.(this.connectFrom, target.id);
      }
      this.connectFrom = null;
      this.pendingTo = null;
    }

    if (this.mode === 'dragging' && this.gargantuaDrag) {
      this.gargantuaDrag = null;
      this.mode = 'idle';
      this.interacting = false;
      this.invalidate();
      return;
    }

    // A galaxy was moved as a whole. Its members moved with it, so both the
    // galaxy centre and every member position have to be persisted.
    if (this.mode === 'dragging' && this.galaxyDrag) {
      const dropped = this.viewport.toWorld(screen.x, screen.y);

      if (this.overGargantua(dropped)) {
        const doomed = this.galaxyDrag.id;
        this.galaxyDrag = null;
        this.trashArmed = false;
        this.mode = 'idle';
        this.interacting = false;
        this.callbacks.onGalaxyDestroyed?.(doomed);
        this.invalidate();
        return;
      }

      const moved = this.galaxies.find((galaxy) => galaxy.id === this.galaxyDrag!.id);
      if (moved) {
        this.callbacks.onGalaxyMove?.(moved.id, moved.x, moved.y);
        const moves: Array<{ id: string; x: number; y: number }> = [];
        for (const node of this.graph.nodes) {
          if (node.galaxyId === moved.id) moves.push({ id: node.id, x: node.x, y: node.y });
        }
        if (moves.length > 0) this.callbacks.onNodeMove?.(moves);
      }
      this.galaxyDrag = null;
      this.mode = 'idle';
      this.interacting = false;
      this.invalidate();
      return;
    }

    if (this.mode === 'dragging' && this.dragOrigins.size > 0) {
      const world = this.viewport.toWorld(screen.x, screen.y);

      // Released over the wastebasket: the drag was a deletion, so none of the
      // ordinary move/re-home bookkeeping applies.
      if (this.overGargantua(world)) {
        const destroyed = [...this.dragOrigins.keys()];
        this.dragOrigins.clear();
        this.trashArmed = false;
        this.galaxyDropTarget = null;
        this.selection.clear();
        this.mode = 'idle';
        this.interacting = false;
        this.callbacks.onNotesDestroyed?.(destroyed);
        this.callbacks.onSelectionChange?.([]);
        this.invalidate();
        return;
      }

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

  /**
   * Resolve a right click to whatever is under it.
   *
   * Most specific first: a star, then the galaxy whose disc contains the point,
   * then the canvas. A menu that offered galaxy actions because the pointer
   * happened to be inside a disc while sitting on a note would be worse than no
   * menu at all.
   */
  onContextMenu(screen: Point): void {
    const target = this.hitTest(screen);
    if (target.type === 'node') {
      this.callbacks.onContextMenu?.(target, screen);
      return;
    }

    const world = this.viewport.toWorld(screen.x, screen.y);
    const galaxy = galaxyAt(world, this.galaxies);
    this.callbacks.onContextMenu?.(
      galaxy ? { type: 'galaxy', id: galaxy.id } : { type: 'canvas' },
      screen,
    );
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

  /**
   * The opening view: the whole universe, from as far out as it goes.
   *
   * Distinct from {@link fitToGalaxies} in two ways that both matter.
   *
   * It includes **Gargantua**. The hole sits deliberately outside the board, so
   * a fit that only considers galaxies frames a view the wastebasket is not in
   * — and the first thing a new user should understand about this canvas is
   * that there is something out there. Framing everything except the one object
   * that explains the space is a strange way to introduce it.
   *
   * And it goes **further out**. `fitToGalaxies` caps at the zoom where notes
   * stop being individually drawn, which is the right cap for a button labelled
   * "galaxy view" — you press it to get back to the regions. The opening frame
   * wants the step beyond that: everything at once, small, with space around it,
   * so the first impression is the scale of the thing rather than its contents.
   *
   * Nothing is animated by default. An opening camera move looks like a title
   * sequence the first time and like latency every time after, and this runs on
   * every load.
   */
  fitToUniverse(animate = false): void {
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

    // The hole, and the influence around it — its lensing reaches well past the
    // shadow, and cropping that is what makes it look pasted on rather than
    // present.
    if (this.gargantua) {
      const reach = this.gargantua.radius * GARGANTUA_FRAME_REACH;
      minX = Math.min(minX, this.gargantua.x - reach);
      maxX = Math.max(maxX, this.gargantua.x + reach);
      minY = Math.min(minY, this.gargantua.y - reach);
      maxY = Math.max(maxY, this.gargantua.y + reach);
    }

    if (!Number.isFinite(minX)) {
      this.fitToContent(animate);
      return;
    }

    this.viewport.fit(
      { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      {
        // Generous, because the point of this frame is the emptiness as much as
        // the contents. A universe cropped tight to its own objects is a
        // diagram of them.
        padding: 220,
        maxZoom: CANVAS.LOD_CLUSTER_THRESHOLD * 0.55,
        animate,
      },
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

  /**
   * How hard the camera should scroll, given where the pointer is.
   *
   * A band inside each edge, with the speed ramping from nothing at the inner
   * lip to full at the very edge. A hard on/off would make the board lurch the
   * instant you crossed a line; the ramp lets you creep.
   */
  private updateEdgePan(screen: Point): void {
    const BAND = 64;
    const MAX = 900; // world units per second at the very edge

    /*
     * Never while placing Gargantua.
     *
     * Edge scrolling exists so a note can be dragged somewhere off screen — the
     * wastebasket, most of all. Moving the *hole* is the opposite job: you are
     * putting it where you can see it, and the pointer has to reach the top of
     * the canvas to put it near the top. Scrolling there instead pins the hole
     * under the cursor and slides the entire board past it, which reads exactly
     * as "it will not go up".
     */
    if (this.gargantuaDrag) {
      this.edgePan = null;
      return;
    }

    const { width, height } = this.viewport;
    if (width === 0 || height === 0) {
      this.edgePan = null;
      return;
    }

    let dx = 0;
    let dy = 0;

    if (screen.x < BAND) dx = -(1 - screen.x / BAND);
    else if (screen.x > width - BAND) dx = 1 - (width - screen.x) / BAND;

    if (screen.y < BAND) dy = -(1 - screen.y / BAND);
    else if (screen.y > height - BAND) dy = 1 - (height - screen.y) / BAND;

    this.edgePanPointer = screen;
    this.edgePan =
      dx === 0 && dy === 0
        ? null
        : { x: Math.max(-1, Math.min(1, dx)) * MAX, y: Math.max(-1, Math.min(1, dy)) * MAX };
  }

  /** Advance the edge scroll and re-apply the drag at the new camera position. */
  private stepEdgePan(delta: number): boolean {
    const pan = this.edgePan;
    if (!pan || this.mode !== 'dragging') return false;

    this.viewport.x += (pan.x * delta) / this.viewport.zoom;
    this.viewport.y += (pan.y * delta) / this.viewport.zoom;

    // The pointer has not moved, but the world under it has — so whatever is
    // being dragged has to be re-placed against the new camera.
    if (this.galaxyDrag || this.gargantuaDrag) this.onPointerMove(this.edgePanPointer);
    else this.dragSelection(this.edgePanPointer);

    return true;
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
/**
 * How long a formation animation runs.
 *
 * Two and a bit seconds, where it used to be nine hundred milliseconds. The
 * short version was long enough to *notice* a new note and far too short to
 * watch one form — and watching it form is the point: the disc has to sweep in,
 * collapse, and ignite, and each of those needs to be a distinct beat rather
 * than a blur. Nobody creates notes fast enough for this to be in the way.
 */
const BIRTH_MS = 2200;

/**
 * Minimum gap between clock-driven frames, in milliseconds.
 *
 * Was 33 — 30fps — on the reasoning that everything ambient moves slowly enough
 * that the halving is invisible. It is not invisible, and the way it failed is
 * instructive: on load a burst of state changes (data, galaxies, the opening
 * fit, the first resize) marks the board dirty every frame, so it runs at the
 * full rate and looks superb. A few seconds later it settles, the only frames
 * left are ambient, and the whole canvas *drops to half rate in one step* —
 * which reads as the app getting worse the longer you look at it. Reported
 * exactly that way: "beautiful when it opens, then the motion falls off".
 *
 * A steady 60 costs more than a steady 30, but the measured frame is 16.7ms
 * median with zero frames over 33, so the budget is there. And the loop still
 * idles completely when nothing is animating, which is where the real saving
 * always was — not in halving the rate of frames that had to be drawn anyway.
 */
const AMBIENT_FRAME_MS = 16;

/**
 * How much of Gargantua's surroundings the opening frame includes, as a
 * multiple of its radius.
 *
 * The shadow is only the middle of the object. Its lensed sky and accretion
 * disc reach roughly two and a half radii out, and a frame cropped to the
 * shadow alone cuts the disc in half — which reads as a rendering error rather
 * than as a composition.
 */
const GARGANTUA_FRAME_REACH = 2.6;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
