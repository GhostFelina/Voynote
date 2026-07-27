/**
 * Canvas2D renderer for the neural view.
 *
 * Draw order is fixed and matters: background → edges → edge glow → node glow →
 * node bodies → labels → overlays. Glow passes use additive compositing, so
 * they have to happen *before* the opaque bodies, otherwise the halo washes out
 * the note contents.
 *
 * The performance strategy, in order of impact:
 *
 *  1. **Cull first.** Only nodes whose bounds intersect the padded viewport are
 *     considered. Everything below operates on that subset.
 *  2. **Level of detail.** Below `LOD_LABEL_THRESHOLD` text is skipped entirely
 *     (text layout dominates otherwise); below `LOD_CLUSTER_THRESHOLD` nodes
 *     collapse to glowing dots.
 *  3. **Cached glow sprites** instead of `shadowBlur` (see `glow.ts`).
 *  4. **Batching.** Edges are grouped by colour so one `stroke()` covers many
 *     of them; state changes on a 2D context are expensive.
 *  5. **Interaction downgrade.** While panning or zooming, the quality drops
 *     one notch. Nobody can read text that is moving, and the frame budget is
 *     better spent staying at 60 fps.
 */
import { CANVAS, anchorPoint, bezierPoint, coreOf, edgeCurve } from '@voynote/core';
import type { Galaxy, GalaxyCore, Graph, GraphEdge, GraphNode, Point } from '@voynote/core';

import { GlowCache, StarCache, parseColor, rgba } from './glow';
import type { Viewport } from './viewport';

export type Surface = HTMLCanvasElement | OffscreenCanvas;

export interface RenderOptions {
  background: 'void' | 'grid' | 'dots' | 'nebula';
  accentColor: string;
  /**
   * Which theme to paint in.
   *
   * Not a colour swap. The dark themes build the image out of **additive**
   * light — glow sprites composited with `lighter`, which is how a star field
   * works and is physically the right model for something emitting light on
   * black. On white, additive compositing does nothing at all: adding light to
   * a white pixel leaves it white. The light theme therefore uses a different
   * model entirely — solid ink with soft shadows, subtractive rather than
   * additive — and the two are branched wherever it matters.
   */
  theme: 'oled' | 'dark' | 'light';
  /** Galaxies on this board. Drawn beneath everything else. */
  galaxies: readonly Galaxy[];
  /** Galaxy the pointer is currently over — highlighted as a drop target. */
  galaxyDropTarget: string | null;
  /**
   * Axons between galaxies: pairs that have at least one note-to-note edge
   * crossing between them, with the crossing count as weight. Computed by the
   * engine when data changes rather than per frame.
   */
  galaxyLinks: ReadonlyArray<{ a: string; b: string; weight: number }>;
  /** Fire signals along synapses. Off under reduced motion. */
  neuralActivity: boolean;
  /**
   * How loudly connections are drawn, 0–1.
   *
   * User-facing: some people read the graph through its links and want them
   * bright, others find anything but the neurons a distraction. At 0 the
   * synapses disappear entirely and the board is a pure star field.
   */
  linkStrength: number;
  /** Multiplier on every neuron's halo, so the field can be dimmed or blown out. */
  glowStrength: number;
  /**
   * Density of the deep-sky background, 0–2. At 0 the board is empty black.
   *
   * Independent of everything else on purpose. The star field used to exist
   * only inside Gargantua's shader, which meant the sky was a bright patch
   * around one object and nothing anywhere else — the board read as a hole
   * cut in space rather than as space. A backdrop has to be everywhere or it
   * is not a backdrop.
   */
  skyDensity: number;
  /**
   * One colour for every connection, or `null` to keep each edge's own.
   *
   * Per-edge colour is inherited from whichever note the link started at, which
   * makes the board a tangle of nine hues at reading distance. Being able to
   * force the whole web to a single colour — white in particular — turns the
   * synapses back into structure instead of decoration.
   */
  linkColor: string | null;
  /**
   * How loudly the beams between galaxies are drawn, 0–1. At 0 they are off.
   *
   * Separate from `linkStrength` because they answer different questions: a
   * synapse says two notes are related, an axon says two *regions* are. Some
   * boards want the second and not the first.
   */
  axonStrength: number;
  /**
   * Gargantua is being painted by the WebGL layer, so the 2D fallback should
   * stand down. Two of them drawn at once is a bright mess.
   */
  gargantuaExternal: boolean;
  /** Ids currently selected. */
  selection: ReadonlySet<string>;
  /** Id under the cursor, if any. */
  hovered: string | null;
  /** When set, dim everything not in this set — powers focus mode. */
  focus: ReadonlySet<string> | null;
  /** In-progress connection being dragged out. */
  pendingEdge: { from: Point; to: Point; valid: boolean } | null;
  /** Drop the expensive passes while the camera is moving. */
  interacting: boolean;
  /** Honour `prefers-reduced-motion`: no drifting nebula, no flow particles. */
  reduceMotion: boolean;
  /** Monotonic seconds, drives animation phase. */
  time: number;
  /** Ids created recently, mapped to the timestamp they appeared. */
  births: ReadonlyMap<string, number>;
  /** Current timestamp in the same clock as `births`. */
  now: number;
  /**
   * The supermassive black hole that doubles as the wastebasket.
   *
   * Positioned in world space far out past the galaxies. `null` hides it
   * entirely, which is what the marketing hero wants.
   */
  gargantua: { x: number; y: number; radius: number } | null;
  /** A note is being dragged over Gargantua and would be destroyed on release. */
  trashArmed: boolean;
  /**
   * What the panel just selected, and when.
   *
   * Drives the reticle that answers "which one of these hundred points is the
   * row I clicked". Expires on its own.
   */
  locator: { id: string; at: number } | null;
  /** The single note whose card is open. Clicking a star sets this. */
  openCardId: string | null;
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  background: 'void',
  accentColor: '#7C5CFF',
  theme: 'oled',
  galaxies: [],
  galaxyDropTarget: null,
  galaxyLinks: [],
  neuralActivity: true,
  linkStrength: 1,
  glowStrength: 1,
  linkColor: null,
  axonStrength: 1,
  skyDensity: 1,
  gargantuaExternal: false,
  selection: new Set(),
  hovered: null,
  focus: null,
  pendingEdge: null,
  interacting: false,
  reduceMotion: false,
  time: 0,
  births: new Map(),
  now: 0,
  gargantua: null,
  trashArmed: false,
  locator: null,
  openCardId: null,
};

/**
 * Canvas colours per theme.
 *
 * Kept here rather than read from CSS custom properties: the renderer runs
 * inside a Worker on some paths and against an `OffscreenCanvas` on others,
 * neither of which can see the document's computed styles.
 */
interface CanvasPalette {
  /**
   * How the image is constructed.
   *
   * `emissive` — objects emit light onto black. Glow sprites composited
   * additively, bloom, scintillation, a night sky.
   *
   * `ink` — objects are marks on paper. Solid fills, thin strokes, soft
   * shadows, no bloom at all.
   *
   * These are **not** the same drawing scaled differently. Scaling the
   * emissive model down for white is what produced the first light theme:
   * saturated smudges scattered over a page, because a glow whose whole
   * premise is "add light to darkness" has nothing to do on white. A light
   * theme has to be drawn, not dimmed.
   */
  model: 'emissive' | 'ink';
  /** Page behind everything. */
  surface: string;
  /** Note body fill, top and bottom of its gradient. */
  bodyTop: string;
  bodyBottom: string;
  /** Note border at rest and on hover. */
  border: string;
  borderHover: string;
  /** Note title. */
  ink: string;
  /** Grid and dot backgrounds. */
  guide: string;
  /** Star cores and signal heads. */
  spark: string;
  /** Label text, and the shadow that keeps it readable. */
  labelInk: string;
  labelShadow: string;
  /** How light is combined. Additive on dark, ordinary alpha on light. */
  additive: GlobalCompositeOperation;
  /** Global multiplier on every glow, so light mode is not a blown-out mess. */
  glowScale: number;
  /** Multiplier on edge opacity. */
  edgeScale: number;
}

const PALETTES: Record<RenderOptions['theme'], CanvasPalette> = {
  oled: {
    model: 'emissive',
    surface: '#000000',
    bodyTop: 'rgba(24,24,32,0.97)',
    bodyBottom: 'rgba(13,13,19,0.99)',
    border: 'rgba(255,255,255,0.14)',
    borderHover: 'rgba(255,255,255,0.32)',
    ink: '#F4F4F7',
    guide: '#8A8AA8',
    spark: '#FFFFFF',
    labelInk: 'rgba(255,255,255,0.92)',
    labelShadow: 'rgba(0,0,0,0.9)',
    additive: 'lighter',
    glowScale: 1,
    edgeScale: 1,
  },
  dark: {
    model: 'emissive',
    surface: '#0A0A0E',
    bodyTop: 'rgba(30,30,40,0.97)',
    bodyBottom: 'rgba(19,19,27,0.99)',
    border: 'rgba(255,255,255,0.14)',
    borderHover: 'rgba(255,255,255,0.32)',
    ink: '#F4F4F7',
    guide: '#8A8AA8',
    spark: '#FFFFFF',
    labelInk: 'rgba(255,255,255,0.92)',
    labelShadow: 'rgba(0,0,0,0.9)',
    additive: 'lighter',
    glowScale: 1,
    edgeScale: 1,
  },
  light: {
    model: 'ink',
    surface: '#FBFBFD',
    bodyTop: '#FFFFFF',
    bodyBottom: '#FAFAFC',
    border: 'rgba(20,20,27,0.13)',
    borderHover: 'rgba(20,20,27,0.34)',
    ink: '#14141B',
    guide: '#8A8AA0',
    // On paper the "spark" is ink. A white core on white is invisible, and
    // this single substitution is what the whole light theme turns on.
    spark: '#14141B',
    labelInk: 'rgba(20,20,27,0.55)',
    labelShadow: 'rgba(255,255,255,0.95)',
    additive: 'source-over',
    glowScale: 0,
    edgeScale: 1.6,
  },
};

/** Frame statistics, surfaced to the dev overlay and perf tests. */
export interface RenderStats {
  visibleNodes: number;
  visibleEdges: number;
  culledNodes: number;
  drawCalls: number;
  lastFrameMs: number;
}

export class NeuralRenderer {
  private ctx: CanvasRenderingContext2D;
  private glow: GlowCache;
  /** Spiked star sprites, used for neurons at galaxy zoom. */
  private stars: StarCache;

  /** Device pixel ratio, capped — see `resize`. */
  private dpr = 1;
  private cssWidth = 0;
  private cssHeight = 0;

  readonly stats: RenderStats = {
    visibleNodes: 0,
    visibleEdges: 0,
    culledNodes: 0,
    drawCalls: 0,
    lastFrameMs: 0,
  };

  /** Reused across frames so a frame allocates essentially nothing. */
  private visible: GraphNode[] = [];
  private edgeBatches = new Map<string, GraphEdge[]>();

  /**
   * Pre-rendered galaxies.
   *
   * A spiral galaxy is ~320 scattered points across two arms. Drawing those
   * with `arc()` every frame, for nine galaxies, is nearly three thousand path
   * operations per frame — which on its own is enough to miss the frame budget
   * on a large board. The arms only change when the galaxy does, so each one is
   * rendered once into a fixed-resolution sprite and blitted thereafter.
   *
   * Keyed by identity *and* appearance, so a recolour or a resize invalidates
   * the entry rather than showing a stale one.
   */
  private galaxyCache = new Map<string, Surface>();

  /**
   * Blob sprites for the nebula background.
   *
   * The obvious implementation builds six radial gradients and fills the whole
   * canvas six times per frame. At 2× DPR on a wide screen that is over twenty
   * million pixels of overdraw every frame, and it is by far the most
   * expensive thing the renderer can do. Two pre-rendered blobs, blitted at
   * moving positions, cost a fraction of that and look identical.
   */
  private nebulaSprites: Surface[] = [];

  /**
   * Pre-rendered galactic cores, keyed by kind, colour and bucketed size.
   *
   * Each core used to build two or three `createRadialGradient` objects per
   * galaxy per frame — eighteen throwaway gradients a frame on a nine-galaxy
   * board, before anything was actually drawn. They only change when the
   * galaxy does, so they are sprites like everything else.
   */
  private coreCache = new Map<string, Surface>();

  /**
   * Letterspaced label layouts, keyed by text.
   *
   * `drawGalaxyLabel` measures every character to place it by hand, and it did
   * so twice per character per galaxy per frame — roughly two hundred
   * `measureText` calls a frame purely to re-derive a constant. The advance
   * widths depend only on the string and the font, so they are measured once.
   */
  private labelLayouts = new Map<string, { offsets: number[]; width: number }>();

  /** Kept so caches can be rebuilt on demand. */
  private readonly createSurface: (size: number) => Surface;

  /** Resolved at the top of every frame from `options.theme`. */
  private palette: CanvasPalette = PALETTES.oled;

  constructor(
    private readonly canvas: Surface,
    createSurface: (size: number) => Surface,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('Canvas2D context unavailable');
    this.ctx = ctx;
    this.createSurface = createSurface;
    this.glow = new GlowCache(createSurface);
    this.stars = new StarCache(createSurface);
  }

  /**
   * Size the backing store.
   *
   * DPR is capped at 2. Phones report 3 and even 4, which triples the number of
   * pixels shaded for a difference nobody can see at arm's length — and it is
   * the single biggest cause of thermal throttling in canvas apps on mobile.
   */
  resize(cssWidth: number, cssHeight: number, devicePixelRatio = 1): void {
    this.dpr = Math.min(devicePixelRatio, 2);
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.canvas.width = Math.max(1, Math.round(cssWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * this.dpr));
  }

  render(graph: Graph, viewport: Viewport, options: Partial<RenderOptions> = {}): RenderStats {
    const started = now();
    const opts = { ...DEFAULT_RENDER_OPTIONS, ...options };
    const ctx = this.ctx;

    // Resolved once per frame. Every pass reads from here rather than testing
    // the theme itself, so adding a theme is one entry in `PALETTES` instead of
    // a branch in a dozen methods.
    this.palette = PALETTES[opts.theme] ?? PALETTES.oled;

    this.stats.drawCalls = 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.drawBackground(ctx, viewport, opts);

    // --- cull ------------------------------------------------------
    const view = viewport.visibleRect(200);
    this.visible.length = 0;
    for (const node of graph.nodes) {
      if (node.hidden) continue;
      if (
        node.x < view.x + view.width &&
        node.x + node.width > view.x &&
        node.y < view.y + view.height &&
        node.y + node.height > view.y
      ) {
        this.visible.push(node);
      }
    }
    this.stats.visibleNodes = this.visible.length;
    this.stats.culledNodes = graph.nodes.length - this.visible.length;

    const zoom = viewport.zoom;
    const clustered = zoom < CANVAS.LOD_CLUSTER_THRESHOLD;

    // World-space transform for everything that follows.
    ctx.translate(-viewport.x * zoom, -viewport.y * zoom);
    ctx.scale(zoom, zoom);

    this.drawGalaxies(ctx, viewport, opts, clustered);

    if (!clustered) {
      this.drawEdges(ctx, graph, viewport, opts);
      this.drawNeuralActivity(ctx, graph, viewport, opts);
    } else {
      this.drawGalaxyAxons(ctx, opts, viewport);
      this.drawClusteredActivity(ctx, graph, viewport, opts);
    }

    // Gargantua sits out past the galaxies, so it is drawn with them rather
    // than with the interface — it is part of the world, not an overlay.
    this.drawGargantua(ctx, viewport, opts);

    /*
     * Neurons. There is deliberately no "node body" pass any more.
     *
     * A note is a star at every zoom. The old renderer switched to drawing
     * rounded boxes with wrapped titles once you passed the LOD threshold,
     * which meant zooming in turned a night sky into a wall of cards — and the
     * text layout for those cards was most of what was left in the frame
     * budget. What a note *says* belongs in the panel; what the canvas answers
     * is where it sits and what it touches.
     */
    this.drawStars(ctx, viewport, opts);

    // Galactic cores and labels go last.
    //
    // A black hole has to occlude, and every pass above it is additive — drawn
    // earlier, the neuron glow simply painted over the event horizon and it
    // vanished. Labels go last for the ordinary reason: nothing should cover
    // the name of the region you are looking at.
    this.drawGalaxyOverlay(ctx, viewport, opts, clustered);

    if (opts.births.size > 0) this.drawBirths(ctx, graph, viewport, opts);

    if (opts.pendingEdge) this.drawPendingEdge(ctx, opts.pendingEdge, zoom, opts.accentColor);

    // --- interface layer, all in screen space ------------------------
    // Locator first so it sits under the text it is pointing at.
    this.drawLocator(ctx, graph, viewport, opts);
    this.drawHoverLabel(ctx, graph, viewport, opts);
    this.drawOpenCard(ctx, graph, viewport, opts);

    ctx.restore();

    this.stats.lastFrameMs = now() - started;
    return this.stats;
  }

  /* ---------------------------------------------------------------- */
  /* Background                                                        */
  /* ---------------------------------------------------------------- */

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    // On OLED this is true #000 and the pixels are switched off, which is both
    // the look and a real power saving on phones. The light theme substitutes
    // paper.
    ctx.fillStyle = this.palette.surface;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    this.stats.drawCalls++;

    if (opts.background === 'void') return;

    if (opts.background === 'nebula') {
      // Nebula is emitted light. On paper it would be a grey smudge, so the
      // light theme falls through to the plain surface instead.
      if (opts.theme !== 'light') {
        this.drawNebula(ctx, viewport, opts);
        this.drawStarfield(ctx, viewport, opts);
      }
      return;
    }

    // Grid and dots share the same spacing logic: the step doubles as you zoom
    // out so the pattern never becomes a solid wash of lines.
    const zoom = viewport.zoom;
    let step = CANVAS.GRID_SIZE * 4;
    while (step * zoom < 24) step *= 2;
    while (step * zoom > 160) step /= 2;

    const screenStep = step * zoom;
    if (screenStep < 6) return; // too dense to be anything but noise

    const offsetX = -((viewport.x * zoom) % screenStep);
    const offsetY = -((viewport.y * zoom) % screenStep);
    const alpha = Math.min(0.14, 0.04 + zoom * 0.05);

    ctx.save();
    if (opts.background === 'dots') {
      ctx.fillStyle = rgba(this.palette.guide, alpha);
      const radius = Math.max(0.6, Math.min(1.6, zoom));
      for (let x = offsetX; x < this.cssWidth + screenStep; x += screenStep) {
        for (let y = offsetY; y < this.cssHeight + screenStep; y += screenStep) {
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      ctx.strokeStyle = rgba(this.palette.guide, alpha * 0.7);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = offsetX; x < this.cssWidth + screenStep; x += screenStep) {
        ctx.moveTo(Math.round(x) + 0.5, 0);
        ctx.lineTo(Math.round(x) + 0.5, this.cssHeight);
      }
      for (let y = offsetY; y < this.cssHeight + screenStep; y += screenStep) {
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(this.cssWidth, Math.round(y) + 0.5);
      }
      ctx.stroke();
    }
    ctx.restore();
    this.stats.drawCalls++;
  }

  /**
   * Slow volumetric drift behind everything.
   *
   * Six large soft blobs on out-of-phase paths. Crucially they are **blitted
   * from two pre-rendered sprites**, not built as gradients each frame: six
   * `createRadialGradient` calls followed by six full-canvas fills is over
   * twenty million shaded pixels per frame at 2× DPR, and it was single
   * -handedly responsible for dropped frames on wide screens.
   *
   * Frozen entirely under reduced motion.
   */
  private drawNebula(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    this.ensureNebulaSprites(opts.accentColor);
    if (this.nebulaSprites.length < 2) return;

    // The whole composition is cached into a half-resolution buffer and
    // re-composed only eight times a second. It drifts at 0.03 rad/s, so a
    // 125ms-stale frame is not perceptible — and this turns seven full-canvas
    // passes per frame into one blit, which is the difference between a hero
    // that holds 60fps and one that does not.
    const REFRESH_MS = 125;
    const stale = opts.time * 1000 - this.nebulaBufferTime > REFRESH_MS;

    if (this.nebulaBuffer && !stale) {
      ctx.drawImage(
        this.nebulaBuffer as CanvasImageSource,
        0,
        0,
        this.cssWidth,
        this.cssHeight,
      );
      this.stats.drawCalls++;
      return;
    }

    this.composeNebula(opts);
    if (this.nebulaBuffer) {
      this.nebulaBufferTime = opts.time * 1000;
      ctx.drawImage(
        this.nebulaBuffer as CanvasImageSource,
        0,
        0,
        this.cssWidth,
        this.cssHeight,
      );
      this.stats.drawCalls++;
    }

    void viewport;
  }

  /**
   * Tiles of deep sky, one per parallax layer.
   *
   * A star field is the classic case for tiling: the sky is statistically
   * uniform, so one seamless tile blitted across the viewport is
   * indistinguishable from generating every star, and it turns thousands of
   * `arc()` calls a frame into a handful of `drawImage`s. Two layers at
   * different parallax rates give the depth that a single flat sheet cannot.
   */
  private skyTiles: Surface[] = [];

  /** Backing buffer for the composed nebula, at half resolution. */
  private nebulaBuffer: Surface | null = null;
  private nebulaBufferTime = -Infinity;
  private nebulaBufferSize = { width: 0, height: 0 };

  /**
   * The deep sky behind everything.
   *
   * Drawn in screen space with a **parallax** offset rather than in world
   * space, and that is the whole design. Real stars are effectively at
   * infinity: they should barely shift as you pan across a board, and they
   * should not grow when you zoom into a galaxy. Painting them in world units
   * would do both and turn the sky into confetti glued to the canvas.
   *
   * Two layers at different rates — 4% and 11% of the camera — because a single
   * sheet of stars reads as wallpaper. With two, the near layer visibly leads
   * the far one as you pan, and the board acquires depth for the cost of one
   * extra blit per tile.
   *
   * Cost is flat: the tiles are built once and the number of blits depends only
   * on the size of the viewport, never on the size of the board.
   */
  private drawStarfield(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    if (opts.skyDensity <= 0) return;
    this.ensureSkyTiles();
    if (this.skyTiles.length === 0) return;

    const TILE = 512;
    // Far layer first, so the near one composites over it.
    const parallax = [0.04, 0.11];

    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;

    for (let layer = 0; layer < this.skyTiles.length; layer++) {
      const tile = this.skyTiles[layer]!;
      const rate = parallax[layer] ?? 0.08;

      // The camera drags the sky by a fraction of its own motion. Modulo keeps
      // the offset inside one tile however far the board has been panned, which
      // is what stops the arithmetic drifting into float noise on a large one.
      const offsetX = -(((viewport.x * viewport.zoom * rate) % TILE) + TILE) % TILE;
      const offsetY = -(((viewport.y * viewport.zoom * rate) % TILE) + TILE) % TILE;

      ctx.globalAlpha = Math.min(1, (layer === 0 ? 0.75 : 1) * opts.skyDensity);

      for (let x = offsetX; x < this.cssWidth; x += TILE) {
        for (let y = offsetY; y < this.cssHeight; y += TILE) {
          ctx.drawImage(tile as CanvasImageSource, x, y);
          this.stats.drawCalls++;
        }
      }
    }

    ctx.restore();
  }

  /**
   * Build the two sky tiles.
   *
   * Seamless by construction: every star is drawn a second time wrapped across
   * whichever edge it overlaps, so the tile can abut itself without a visible
   * seam. Brightness follows a cubic distribution — a great many faint stars
   * and very few bright ones — which is what a real magnitude distribution
   * looks like and is most of why an evenly-bright field reads as fake.
   */
  private ensureSkyTiles(): void {
    if (this.skyTiles.length === 2) return;

    const TILE = 512;

    this.skyTiles = [0, 1].map((layer) => {
      const surface = this.createSurface(TILE);
      surface.width = TILE;
      surface.height = TILE;
      const sctx = surface.getContext('2d') as CanvasRenderingContext2D | null;
      if (!sctx) return surface;

      const random = mulberry32(0x5eed + layer * 7919);
      // The far layer is denser and fainter; the near one sparser and brighter.
      const count = layer === 0 ? 260 : 120;

      for (let i = 0; i < count; i++) {
        const x = random() * TILE;
        const y = random() * TILE;

        const magnitude = random() ** 3;
        const radius = (layer === 0 ? 0.45 : 0.7) + magnitude * (layer === 0 ? 0.7 : 1.5);
        const alpha = 0.16 + magnitude * (layer === 0 ? 0.5 : 0.84);

        // Stellar classes: mostly white, a cool blue minority, a warm one.
        const temperature = random();
        const tint =
          temperature < 0.14
            ? '#BFD4FF'
            : temperature > 0.9
              ? '#FFD3A8'
              : '#FFFFFF';

        sctx.fillStyle = rgba(tint, alpha);

        // Drawn up to four times so a star straddling an edge appears on the
        // opposite one too. Without this the tiling shows as a visible grid of
        // star-free gutters.
        for (const dx of [0, x < radius ? TILE : x > TILE - radius ? -TILE : 0]) {
          for (const dy of [0, y < radius ? TILE : y > TILE - radius ? -TILE : 0]) {
            if ((dx !== 0 || dy !== 0) && dx === 0 && dy === 0) continue;
            sctx.beginPath();
            sctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
            sctx.fill();
          }
        }
      }

      return surface;
    });
  }

  /** Re-compose the nebula into its buffer. */
  private composeNebula(opts: RenderOptions): void {
    // Half resolution. It is an out-of-focus cloud; nobody can tell, and it
    // quarters the pixels shaded.
    const bw = Math.max(1, Math.round(this.cssWidth / 2));
    const bh = Math.max(1, Math.round(this.cssHeight / 2));

    if (!this.nebulaBuffer || this.nebulaBufferSize.width !== bw || this.nebulaBufferSize.height !== bh) {
      this.nebulaBuffer = this.createSurface(1);
      this.nebulaBuffer.width = bw;
      this.nebulaBuffer.height = bh;
      this.nebulaBufferSize = { width: bw, height: bh };
    }

    const ctx = this.nebulaBuffer.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return;

    const t = opts.reduceMotion ? 0 : opts.time * 0.03;
    const w = bw;
    const h = bh;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;

    for (let i = 0; i < 6; i++) {
      const phase = i * 1.37;
      const cx = w * (0.5 + 0.4 * Math.sin(t * (0.5 + i * 0.11) + phase));
      const cy = h * (0.5 + 0.36 * Math.cos(t * (0.4 + i * 0.09) + phase * 1.6));
      const radius = Math.max(w, h) * (0.3 + 0.09 * Math.sin(t * 0.6 + phase));

      // Alternate the two tints so the field has hue variation rather than
      // reading as one flat wash.
      const sprite = this.nebulaSprites[i % 2]!;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(sprite as CanvasImageSource, cx - radius, cy - radius, radius * 2, radius * 2);
    }

    ctx.globalAlpha = 1;

    // Vignette pulls the eye to the centre and hides the blob edges. Composed
    // into the buffer, so it costs nothing on a cached frame.
    ctx.globalCompositeOperation = 'source-over';
    const vignette = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.35,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.75,
    );
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
  }

  /** Build the two nebula blobs once, or again if the accent changed. */
  private nebulaAccent = '';

  private ensureNebulaSprites(accent: string): void {
    if (this.nebulaSprites.length === 2 && this.nebulaAccent === accent) return;

    this.nebulaAccent = accent;
    const { r, g, b } = parseColor(accent);
    // One in the accent hue, one cool blue.
    const tints: Array<[number, number, number]> = [
      [r, g, b],
      [60, 90, 200],
    ];

    this.nebulaSprites = tints.map(([tr, tg, tb]) => {
      const size = 256;
      const surface = this.createSurface(size);
      const sctx = surface.getContext('2d') as CanvasRenderingContext2D | null;
      if (!sctx) return surface;

      const half = size / 2;
      const gradient = sctx.createRadialGradient(half, half, 0, half, half, half);
      gradient.addColorStop(0, `rgba(${tr},${tg},${tb},0.115)`);
      gradient.addColorStop(0.45, `rgba(${tr},${tg},${tb},0.045)`);
      gradient.addColorStop(1, `rgba(${tr},${tg},${tb},0)`);
      sctx.fillStyle = gradient;
      sctx.fillRect(0, 0, size, size);
      return surface;
    });
  }

  /* ---------------------------------------------------------------- */
  /* Galaxies                                                          */
  /* ---------------------------------------------------------------- */

  /**
   * Draw the galaxy layer beneath everything else.
   *
   * Three presentations, blended by zoom rather than switched, so there is no
   * visible pop as you scroll:
   *
   *  - **Far out** (`clustered`) the galaxy is the subject: a bright core, a
   *    haze disc, spiral arms, and a large readable name. The individual
   *    neurons still draw on top as points of light, so the shape you are
   *    looking at is genuinely made of your notes rather than an illustration
   *    of them.
   *  - **Mid zoom** the haze fades back and only a rim and a small label
   *    remain, enough to tell you which region you are in.
   *  - **Close in** nothing but a very faint tint, so it never competes with
   *    the note you are reading.
   */
  private drawGalaxies(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
    clustered: boolean,
  ): void {
    if (opts.galaxies.length === 0) return;

    const zoom = viewport.zoom;
    const view = viewport.visibleRect(400);
    const scale = 1 / zoom;

    // How "galactic" the presentation is: 1 when fully zoomed out, 0 once
    // individual notes are legible.
    const far = smoothstep(CANVAS.LOD_LABEL_THRESHOLD, CANVAS.LOD_CLUSTER_THRESHOLD, zoom);

    ctx.save();

    for (const galaxy of opts.galaxies) {
      if (galaxy.deletedAt) continue;

      // Cull by bounding box of the disc.
      if (
        galaxy.x + galaxy.radius < view.x ||
        galaxy.x - galaxy.radius > view.x + view.width ||
        galaxy.y + galaxy.radius < view.y ||
        galaxy.y - galaxy.radius > view.y + view.height
      ) {
        continue;
      }

      const isTarget = opts.galaxyDropTarget === galaxy.id;

      // --- body ------------------------------------------------
      // Haze, arms and core all come from one pre-rendered sprite. Building
      // them per frame is what made large boards stutter: nine galaxies of
      // ~320 scattered arm points is close to three thousand path operations
      // before a single note has been drawn.
      const sprite = this.galaxySprite(galaxy);
      if (sprite) {
        ctx.globalCompositeOperation = this.palette.additive;

        const seed = hashString(galaxy.id);

        // A slow breath, out of phase per galaxy. Regions do not sit at a
        // constant brightness, and a field of perfectly steady discs reads as
        // a diagram no matter how good the discs are.
        // A printed region does not pulse. Breathing and rotation belong to
        // the emissive model, where they read as a living system; on paper
        // they read as a bug.
        const breath =
          opts.reduceMotion || this.palette.model === 'ink'
            ? 1
            : 0.82 +
              0.28 * Math.sin(opts.time * (0.16 + (seed % 90) / 640) + (seed % 628) / 100);

        // **Rotation.** Galaxies turn. This is the single change that makes the
        // field read as a living system rather than as wallpaper — and because
        // the sprite is cached, spinning it is a transform on a blit and costs
        // nothing. Direction and rate come from the id, so neighbouring
        // galaxies turn at different speeds and some turn the other way.
        const spin =
          opts.reduceMotion || this.palette.model === 'ink'
            ? 0
            : opts.time * (0.012 + (seed % 70) / 5200) * (seed % 2 === 0 ? 1 : -1);

        ctx.globalAlpha = Math.min(1, (0.9 + far * 0.55) * breath * (isTarget ? 1.6 : 1));

        ctx.save();
        ctx.translate(galaxy.x, galaxy.y);
        ctx.rotate(galaxy.rotation + spin);
        ctx.drawImage(
          sprite as CanvasImageSource,
          -galaxy.radius,
          -galaxy.radius,
          galaxy.radius * 2,
          galaxy.radius * 2,
        );
        ctx.restore();

        this.stats.drawCalls += 1;
      }

      // --- rim -------------------------------------------------
      ctx.globalCompositeOperation = 'source-over';
      if (isTarget || far < 0.85) {
        ctx.strokeStyle = rgba(galaxy.color, isTarget ? 0.85 : 0.14 + far * 0.1);
        ctx.lineWidth = (isTarget ? 2.5 : 1) * scale;
        if (isTarget) ctx.setLineDash([12 * scale, 8 * scale]);
        ctx.beginPath();
        ctx.ellipse(galaxy.x, galaxy.y, galaxy.radius, galaxy.radius * 0.82, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        this.stats.drawCalls++;
      }

    }

    ctx.restore();
  }

  /**
   * Galactic centres and names, drawn on top of everything.
   *
   * Split out of the galaxy pass for two reasons. A black hole must
   * **occlude**, and every pass between the galaxies and here is additive — so
   * drawn earlier, the neuron glow simply painted over the event horizon and
   * it disappeared. And a region's name should never be covered by the
   * contents of that region.
   */
  private drawGalaxyOverlay(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
    clustered: boolean,
  ): void {
    if (opts.galaxies.length === 0) return;

    const zoom = viewport.zoom;
    const view = viewport.visibleRect(400);
    const far = smoothstep(CANVAS.LOD_LABEL_THRESHOLD, CANVAS.LOD_CLUSTER_THRESHOLD, zoom);

    /** Galaxies that survived culling, so the label pass does not re-test them. */
    const onScreen: Galaxy[] = [];

    for (const galaxy of opts.galaxies) {
      if (galaxy.deletedAt) continue;
      if (
        galaxy.x + galaxy.radius < view.x ||
        galaxy.x - galaxy.radius > view.x + view.width ||
        galaxy.y + galaxy.radius < view.y ||
        galaxy.y - galaxy.radius > view.y + view.height
      ) {
        continue;
      }

      onScreen.push(galaxy);

      const seed = hashString(galaxy.id);
      const breath = opts.reduceMotion
        ? 1
        : 0.82 + 0.28 * Math.sin(opts.time * (0.16 + (seed % 90) / 640) + (seed % 628) / 100);
      const spin = opts.reduceMotion
        ? 0
        : opts.time * (0.012 + (seed % 70) / 5200) * (seed % 2 === 0 ? 1 : -1);

      this.drawGalaxyCore(ctx, galaxy, breath, spin, zoom, opts);
      this.stats.drawCalls += 3;
    }

    /*
     * Labels are drawn in **screen space**, with the world transform removed.
     *
     * This is not a tidiness preference, it is the fix for the single worst
     * bug this renderer has had. Text was previously drawn inside the world
     * transform with every metric pre-divided by zoom — including
     * `ctx.shadowBlur = 8 / zoom`. Canvas2D does *not* transform `shadowBlur`;
     * it is measured in output pixels. So at the galaxy view (zoom ≈ 0.1) that
     * line asked for an 83-pixel blur, applied per character, on every label,
     * every frame. Frame times went past five seconds and the tab stopped
     * responding — which is exactly the "freezing" this was reported as.
     *
     * Drawn here instead, every metric is already in the units it is measured
     * in, the shadow is a plain 6px, and the label is genuinely a constant
     * readable size at any zoom rather than approximately one.
     */
    if (onScreen.length > 0) {
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      for (const galaxy of onScreen) {
        this.drawGalaxyLabel(ctx, galaxy, viewport, far, clustered, opts);
      }
      ctx.restore();
    }
  }

  /**
   * Whatever sits at a galaxy's centre.
   *
   * Two rules govern the geometry, and breaking either is what made the old
   * black holes read as broken:
   *
   *  1. **It may never outgrow its galaxy.** The drawn extent — accretion disc,
   *     corona, beams — is clamped to a fraction of the galaxy radius, so a
   *     core can never spill past the rim of the thing it is the centre of.
   *  2. **It is clamped in _screen_ pixels, not world units.** Sized purely as
   *     a fraction of the radius, a core is an invisible speck when you are far
   *     out and a black wall that swallows the screen when you are close in.
   *     Clamping the on-screen size means it reads as the same object at every
   *     zoom, which is the whole of "consistent".
   */
  private drawGalaxyCore(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    breath: number,
    spin: number,
    zoom: number,
    opts: RenderOptions,
  ): void {
    const kind = coreOf(galaxy);

    // Rule 2: pick the size on screen, then convert back to world units.
    const wanted = galaxy.radius * 0.055 * zoom;
    const onScreen = Math.max(2, Math.min(22, wanted));
    const core = onScreen / zoom;

    // Rule 1: everything the core draws stays inside this.
    const reach = Math.min(core * 3.4, galaxy.radius * 0.4);
    if (reach <= 0) return;

    ctx.save();
    ctx.translate(galaxy.x, galaxy.y);

    if (this.palette.model === 'ink') {
      this.drawInkCore(ctx, galaxy, kind, core);
      ctx.restore();
      return;
    }

    switch (kind) {
      case 'sun':
        this.drawSunCore(ctx, galaxy, core, reach, breath);
        break;
      case 'pulsar':
        this.drawPulsarCore(ctx, galaxy, core, reach, breath, spin, opts);
        break;
      case 'binary':
        this.drawBinaryCore(ctx, galaxy, core, reach, breath, spin);
        break;
      case 'blackhole':
      default:
        this.drawBlackHoleCore(ctx, galaxy, core, reach, breath, spin);
        break;
    }

    ctx.restore();
  }

  /**
   * A black hole: the one mark in this renderer that removes light.
   *
   * Accretion disc additively, then a hard black horizon drawn `source-over`
   * so it genuinely occludes the glow behind it, then the photon ring on top.
   * The order is the whole trick — drawn before the neuron pass, the horizon is
   * simply painted over by the next additive blit and disappears.
   */
  private drawBlackHoleCore(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    core: number,
    reach: number,
    breath: number,
    spin: number,
  ): void {
    // --- accretion disc, cached and blitted --------------------------
    const disc = this.coreSprite(`accretion|${galaxy.color}`, (sctx, size) => {
      const half = size / 2;
      const { r, g, b } = parseColor(galaxy.color);
      const gradient = sctx.createRadialGradient(half, half, half * 0.22, half, half, half);
      gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
      gradient.addColorStop(0.22, 'rgba(255,236,200,0.6)');
      gradient.addColorStop(0.55, `rgba(${r},${g},${b},0.28)`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = gradient;
      sctx.fillRect(0, 0, size, size);
    });

    ctx.globalCompositeOperation = this.palette.additive;
    ctx.globalAlpha = breath;
    ctx.save();
    ctx.rotate(spin * 2.2);
    // Flattened hard: a disc seen nearly edge-on reads as accretion rather
    // than as one more halo.
    ctx.scale(1, 0.3);
    ctx.drawImage(disc as CanvasImageSource, -reach, -reach, reach * 2, reach * 2);
    ctx.restore();
    ctx.globalAlpha = 1;

    // --- event horizon -----------------------------------------------
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(0, 0, core, 0, Math.PI * 2);
    ctx.fill();

    // --- photon ring -------------------------------------------------
    // Light orbiting just outside the horizon. Without it the horizon reads as
    // a hole punched in the canvas rather than as an object.
    const ring = this.coreSprite(`photon|${galaxy.color}`, (sctx, size) => {
      const half = size / 2;
      const { r, g, b } = parseColor(galaxy.color);
      const gradient = sctx.createRadialGradient(half, half, half * 0.7, half, half, half);
      gradient.addColorStop(0, 'rgba(255,255,255,0)');
      gradient.addColorStop(0.35, 'rgba(255,246,224,0.95)');
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = gradient;
      sctx.fillRect(0, 0, size, size);
    });

    const ringReach = core * 1.4;
    ctx.globalCompositeOperation = this.palette.additive;
    ctx.globalAlpha = breath;
    ctx.drawImage(ring as CanvasImageSource, -ringReach, -ringReach, ringReach * 2, ringReach * 2);
    ctx.globalAlpha = 1;
  }

  /** A star at the centre: all emission, no occlusion. */
  private drawSunCore(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    core: number,
    reach: number,
    breath: number,
  ): void {
    const sprite = this.coreSprite(`sun|${galaxy.color}`, (sctx, size) => {
      const half = size / 2;
      const { r, g, b } = parseColor(galaxy.color);
      const gradient = sctx.createRadialGradient(half, half, 0, half, half, half);
      // White at the photosphere, cooling outward through the galaxy's hue.
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.12, 'rgba(255,248,224,0.95)');
      gradient.addColorStop(0.3, `rgba(255,${Math.min(255, g + 70)},${Math.round(b * 0.5)},0.5)`);
      gradient.addColorStop(0.62, `rgba(${r},${g},${b},0.18)`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = gradient;
      sctx.fillRect(0, 0, size, size);
    });

    ctx.globalCompositeOperation = this.palette.additive;
    ctx.globalAlpha = Math.min(1, 0.75 + breath * 0.25);
    ctx.drawImage(sprite as CanvasImageSource, -reach, -reach, reach * 2, reach * 2);

    // A small hard photosphere, so the centre is a body rather than a haze.
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.arc(0, 0, core * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  /** A neutron star sweeping two beams. The lighthouse of the board. */
  private drawPulsarCore(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    core: number,
    reach: number,
    breath: number,
    spin: number,
    opts: RenderOptions,
  ): void {
    const sprite = this.coreSprite(`pulsar|${galaxy.color}`, (sctx, size) => {
      const half = size / 2;
      const { r, g, b } = parseColor(galaxy.color);

      // Two opposed beams, baked in so sweeping them is a rotated blit.
      sctx.globalCompositeOperation = 'lighter';
      for (const direction of [0, Math.PI]) {
        sctx.save();
        sctx.translate(half, half);
        sctx.rotate(direction);
        const beam = sctx.createLinearGradient(0, 0, half, 0);
        beam.addColorStop(0, 'rgba(255,255,255,0.8)');
        beam.addColorStop(0.35, `rgba(${r},${g},${b},0.22)`);
        beam.addColorStop(1, `rgba(${r},${g},${b},0)`);
        sctx.fillStyle = beam;
        // A wedge, not a bar: it has to widen with distance to read as a beam.
        sctx.beginPath();
        sctx.moveTo(0, 0);
        sctx.lineTo(half, -half * 0.16);
        sctx.lineTo(half, half * 0.16);
        sctx.closePath();
        sctx.fill();
        sctx.restore();
      }

      const glow = sctx.createRadialGradient(half, half, 0, half, half, half * 0.3);
      glow.addColorStop(0, 'rgba(255,255,255,1)');
      glow.addColorStop(0.4, `rgba(${r},${g},${b},0.4)`);
      glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = glow;
      sctx.beginPath();
      sctx.arc(half, half, half * 0.3, 0, Math.PI * 2);
      sctx.fill();
    });

    // Pulsars spin fast — that is the whole of what makes one a pulsar.
    const sweep = opts.reduceMotion ? 0 : spin * 9;

    ctx.globalCompositeOperation = this.palette.additive;
    ctx.globalAlpha = Math.min(1, 0.65 + breath * 0.35);
    ctx.save();
    ctx.rotate(sweep);
    ctx.drawImage(sprite as CanvasImageSource, -reach, -reach, reach * 2, reach * 2);
    ctx.restore();

    ctx.globalAlpha = 1;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, core * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Two cores orbiting a common centre of mass. */
  private drawBinaryCore(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    core: number,
    reach: number,
    breath: number,
    spin: number,
  ): void {
    const sprite = this.coreSprite(`binary|${galaxy.color}`, (sctx, size) => {
      const half = size / 2;
      const { r, g, b } = parseColor(galaxy.color);
      const gradient = sctx.createRadialGradient(half, half, 0, half, half, half);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.2, `rgba(255,${Math.min(255, g + 60)},${b},0.55)`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      sctx.fillStyle = gradient;
      sctx.fillRect(0, 0, size, size);
    });

    // Unequal masses: the heavier star sits closer to the barycentre and is
    // larger. Two identical dots orbiting read as a loading spinner.
    const orbit = reach * 0.42;
    const angle = spin * 5.5;
    const pairs: Array<[number, number]> = [
      [orbit * 0.6, core * 1.5],
      [-orbit, core * 0.95],
    ];

    ctx.globalCompositeOperation = this.palette.additive;
    ctx.globalAlpha = Math.min(1, 0.7 + breath * 0.3);

    for (const [distance, size] of pairs) {
      const x = Math.cos(angle) * distance;
      // Flattened, so the pair reads as an orbit seen at an angle.
      const y = Math.sin(angle) * distance * 0.42;
      ctx.drawImage(sprite as CanvasImageSource, x - size * 2, y - size * 2, size * 4, size * 4);
    }

    ctx.globalAlpha = 1;
  }

  /** Cores on paper: a mark, not a light source. */
  private drawInkCore(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    kind: GalaxyCore,
    core: number,
  ): void {
    // Emission effects print as grey smudges, so each core reduces to the one
    // outline that still tells the kinds apart.
    ctx.fillStyle = kind === 'blackhole' ? 'rgba(18,18,26,0.92)' : withAlphaOf(galaxy.color, 0.9);
    ctx.beginPath();
    ctx.arc(0, 0, core, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = withAlphaOf(galaxy.color, 0.55);
    ctx.lineWidth = Math.max(0.6, core * 0.12);
    ctx.beginPath();
    if (kind === 'binary') {
      ctx.ellipse(0, 0, core * 2.1, core * 0.9, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(0, 0, core * 1.5, 0, Math.PI * 2);
    }
    ctx.stroke();
  }

  /**
   * Build (or fetch) a core sprite.
   *
   * Always rendered at a fixed resolution and blitted scaled, so resizing a
   * galaxy never invalidates anything — only its colour or kind does.
   */
  private coreSprite(
    key: string,
    paint: (ctx: CanvasRenderingContext2D, size: number) => void,
  ): Surface {
    const cached = this.coreCache.get(key);
    if (cached) return cached;

    const SIZE = 128;
    const surface = this.createSurface(SIZE);
    const sctx = surface.getContext('2d') as CanvasRenderingContext2D | null;
    if (sctx) paint(sctx, SIZE);

    if (this.coreCache.size > 64) {
      const oldest = this.coreCache.keys().next().value;
      if (oldest) this.coreCache.delete(oldest);
    }
    this.coreCache.set(key, surface);
    return surface;
  }

  /**
   * Build (or fetch) a galaxy's sprite.
   *
   * The sprite is square, `SPRITE` pixels on a side, and represents the galaxy
   * out to its full radius. It is drawn scaled to world size, which means
   * resizing a galaxy costs nothing — only a change of colour, shape or
   * identity invalidates the cache.
   *
   * Contents: a soft haze disc, logarithmic spiral arms scattered
   * deterministically from the galaxy id, and a bright core. All of it is
   * additive, so blitting it over the background composites the same way the
   * per-frame version did.
   */
  private galaxySprite(galaxy: Galaxy): Surface | null {
    // Rotation is deliberately *not* in the key: it is applied as a transform
    // when the sprite is blitted, so a spinning galaxy reuses one cached
    // bitmap instead of re-rendering ~340 arm points every frame.
    const key = `${galaxy.id}|${galaxy.color}|${galaxy.shape}|${this.palette.model}`;
    const cached = this.galaxyCache.get(key);
    if (cached) return cached;

    const SPRITE = 512;
    const surface = this.createSurface(SPRITE);
    const sctx = surface.getContext('2d') as CanvasRenderingContext2D | null;
    if (!sctx) return null;

    const half = SPRITE / 2;
    const { r, g, b } = parseColor(galaxy.color);

    if (this.palette.model === 'ink') {
      // On paper a galaxy is a **region**, not a glow: a very pale tint with a
      // soft edge and no arms. Spiral arms drawn in ink read as scattered
      // debris rather than as structure, and the tint alone does the job of
      // saying "these notes belong together".
      const tint = sctx.createRadialGradient(half, half, 0, half, half, half);
      tint.addColorStop(0, `rgba(${r},${g},${b},0.11)`);
      tint.addColorStop(0.6, `rgba(${r},${g},${b},0.06)`);
      tint.addColorStop(0.92, `rgba(${r},${g},${b},0.02)`);
      tint.addColorStop(1, `rgba(${r},${g},${b},0)`);

      sctx.save();
      sctx.translate(half, half);
      sctx.scale(1, 0.82);
      sctx.fillStyle = tint;
      sctx.beginPath();
      sctx.arc(0, 0, half, 0, Math.PI * 2);
      sctx.fill();
      sctx.restore();

      if (this.galaxyCache.size > 48) {
        const oldest = this.galaxyCache.keys().next().value;
        if (oldest) this.galaxyCache.delete(oldest);
      }
      this.galaxyCache.set(key, surface);
      return surface;
    }

    // --- haze ------------------------------------------------------
    // An ellipse, not a circle: a perfectly round galaxy reads as a bubble.
    // The flattening is what makes it read as a disc seen at an angle.
    sctx.save();
    sctx.translate(half, half);
    sctx.scale(1, 0.82);

    const haze = sctx.createRadialGradient(0, 0, 0, 0, 0, half);
    haze.addColorStop(0, `rgba(${r},${g},${b},0.5)`);
    haze.addColorStop(0.35, `rgba(${r},${g},${b},0.24)`);
    haze.addColorStop(0.72, `rgba(${r},${g},${b},0.08)`);
    haze.addColorStop(1, `rgba(${r},${g},${b},0)`);
    sctx.fillStyle = haze;
    sctx.beginPath();
    sctx.arc(0, 0, half, 0, Math.PI * 2);
    sctx.fill();
    sctx.restore();

    // --- arms ------------------------------------------------------
    if (galaxy.shape === 'spiral') {
      const random = mulberry32(hashString(galaxy.id));
      const points = 170;
      const turns = 1.9;

      sctx.globalCompositeOperation = this.palette.additive;
      sctx.fillStyle = `rgba(${r},${g},${b},0.62)`;

      for (let arm = 0; arm < 2; arm++) {
        const armOffset = arm * Math.PI;

        for (let i = 0; i < points; i++) {
          const t = i / points;
          // Square root distributes points evenly by area, not along the
          // curve — otherwise the centre is a dense blob and the rim is empty.
          const distance = Math.sqrt(t) * half * 0.94;
          const angle = armOffset + t * Math.PI * 2 * turns;

          // Jitter grows outward, which is how real arms fray.
          const spread = half * 0.05 * (0.3 + t);
          const x = half + Math.cos(angle) * distance + (random() - 0.5) * spread * 2;
          const y = half + Math.sin(angle) * distance * 0.82 + (random() - 0.5) * spread * 2;

          sctx.beginPath();
          sctx.arc(x, y, Math.max(0.6, half * 0.005 * (1.4 - t)), 0, Math.PI * 2);
          sctx.fill();
        }
      }
    }

    // --- bulge -----------------------------------------------------
    // A soft central bulge, but deliberately *not* a bright core: the black
    // hole is drawn separately, unrotated, on top of this. Baking a bright
    // core into the sprite would put a spinning highlight where the nucleus
    // should sit perfectly still.
    sctx.globalCompositeOperation = this.palette.additive;
    const bulgeRadius = half * 0.26;
    const bulge = sctx.createRadialGradient(half, half, 0, half, half, bulgeRadius);
    bulge.addColorStop(0, `rgba(${r},${g},${b},0.34)`);
    bulge.addColorStop(0.5, `rgba(${r},${g},${b},0.16)`);
    bulge.addColorStop(1, `rgba(${r},${g},${b},0)`);
    sctx.fillStyle = bulge;
    sctx.beginPath();
    sctx.arc(half, half, bulgeRadius, 0, Math.PI * 2);
    sctx.fill();

    // Bound the cache. A board with hundreds of galaxies is not a board, but
    // an unbounded map would still be a leak.
    if (this.galaxyCache.size > 48) {
      const oldest = this.galaxyCache.keys().next().value;
      if (oldest) this.galaxyCache.delete(oldest);
    }
    this.galaxyCache.set(key, surface);

    return surface;
  }

  /**
   * A galaxy's name, drawn in screen space.
   *
   * Deliberately quiet: small, uppercase, widely letterspaced, no background
   * plate and no icon. The pill-shaped chips this replaced read as UI badges
   * sitting on top of the image — nine of them turned a night sky into a
   * dashboard. Letterspaced capitals at low contrast read as a *caption on*
   * the image instead, which is what the label of a region should be.
   *
   * Every metric here is a plain screen pixel. The caller has already removed
   * the world transform, which is what lets the shadow be a 6px shadow instead
   * of the `6 / zoom` that froze the renderer, and lets the advance widths be
   * measured once and cached instead of re-derived per character per frame.
   */
  private drawGalaxyLabel(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    viewport: Viewport,
    far: number,
    clustered: boolean,
    opts: RenderOptions,
  ): void {
    const selected = opts.selection.has(galaxy.id);
    const alpha = selected ? 0.95 : clustered ? 0.72 : 0.16 + far * 0.4;
    if (alpha < 0.05) return;

    const FONT_SIZE = 11;
    const TRACKING = 2.2;
    const font = `500 ${FONT_SIZE}px ui-sans-serif, system-ui, -apple-system, sans-serif`;

    // No emoji. Canvas text falls back per glyph to whatever font the platform
    // offers, and colour emoji frequently is not among them — half the labels
    // rendered as tofu boxes.
    const label = galaxy.name.toUpperCase();

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const layout = this.labelLayout(ctx, label, TRACKING);

    /*
     * Drop the name when the galaxy is too small to hold it.
     *
     * A constant-size label is right at every zoom you would actually read at,
     * but it has one failure mode at the far end: once the discs are smaller
     * than their own names, nine labels of fixed width collide into an
     * unreadable pile in the middle of the board. A galaxy you cannot
     * distinguish does not need naming — at that distance the shape and colour
     * are the identifier, and the name comes back the moment you move in.
     *
     * Measured against the drawn width rather than a fixed zoom, so a galaxy
     * called "Q" survives further out than one called "Engineering", which is
     * exactly the behaviour you want.
     */
    const onScreenWidth = galaxy.radius * 2 * viewport.zoom;
    if (onScreenWidth < layout.width * 0.85) {
      ctx.restore();
      return;
    }

    // The label sits above the galaxy's rim, offset in screen pixels so it
    // keeps a constant visual gap rather than one that grows with zoom.
    const anchor = viewport.toScreen(galaxy.x, galaxy.y - galaxy.radius * 0.82);
    const x = anchor.x - layout.width / 2;
    const y = anchor.y - 14;

    // A soft shadow rather than a plate: keeps the name readable over a bright
    // core without boxing it off. Six *screen* pixels — the whole reason this
    // pass moved out of the world transform.
    ctx.shadowColor = this.palette.labelShadow;
    ctx.shadowBlur = 6;
    ctx.fillStyle = selected ? this.palette.ink : this.palette.labelInk;

    for (let i = 0; i < layout.offsets.length; i++) {
      ctx.fillText(label[i]!, x + layout.offsets[i]!, y);
    }

    ctx.restore();
    this.stats.drawCalls++;
  }

  /**
   * Per-character advances for a letterspaced label.
   *
   * `ctx.letterSpacing` is still not universal, so the characters are placed by
   * hand — but their widths depend only on the string and the font, both of
   * which are fixed. Measuring them once and caching turns roughly two hundred
   * `measureText` calls per frame into zero.
   */
  private labelLayout(
    ctx: CanvasRenderingContext2D,
    label: string,
    tracking: number,
  ): { offsets: number[]; width: number } {
    const cached = this.labelLayouts.get(label);
    if (cached) return cached;

    const offsets: number[] = [];
    let cursor = 0;
    for (const char of label) {
      offsets.push(cursor);
      cursor += ctx.measureText(char).width + tracking;
    }

    const layout = { offsets, width: Math.max(0, cursor - tracking) };

    // Bounded: a board where this grows without limit is a board with more
    // galaxy names than a person could read.
    if (this.labelLayouts.size > 256) this.labelLayouts.clear();
    this.labelLayouts.set(label, layout);
    return layout;
  }

  /* ---------------------------------------------------------------- */
  /* Edges (synapses)                                                  */
  /* ---------------------------------------------------------------- */

  private drawEdges(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const view = viewport.visibleRect(400);
    const zoom = viewport.zoom;

    this.edgeBatches.clear();
    let count = 0;

    for (const edge of graph.edges) {
      const sourceIndex = graph.index.get(edge.source);
      const targetIndex = graph.index.get(edge.target);
      if (sourceIndex === undefined || targetIndex === undefined) continue;

      const source = graph.nodes[sourceIndex]!;
      const target = graph.nodes[targetIndex]!;
      if (source.hidden || target.hidden) continue;

      // Cull by the segment's bounding box — cheap and catches the vast
      // majority of off-screen edges.
      const minX = Math.min(source.x, target.x);
      const maxX = Math.max(source.x + source.width, target.x + target.width);
      const minY = Math.min(source.y, target.y);
      const maxY = Math.max(source.y + source.height, target.y + target.height);
      if (
        maxX < view.x ||
        minX > view.x + view.width ||
        maxY < view.y ||
        minY > view.y + view.height
      ) {
        continue;
      }

      const dimmed = opts.focus && !opts.focus.has(edge.source) && !opts.focus.has(edge.target);
      // Batching on the *resolved* colour, so forcing every link to one colour
      // also collapses the board to a single batch — one stroke() for the lot.
      const paint = opts.linkColor ?? edge.color;
      const key = `${paint}|${edge.kind}|${dimmed ? 'd' : 'n'}`;
      const batch = this.edgeBatches.get(key);
      if (batch) batch.push(edge);
      else this.edgeBatches.set(key, [edge]);
      count++;
    }

    this.stats.visibleEdges = count;

    // Pass 1: a whisper of additive glow under the lines.
    //
    // This used to be 6 screen pixels wide at 10% alpha, which stacked under
    // the line itself and made every connection read as a fat saturated cord.
    // Connections are context, not subject: at reading distance you should be
    // aware of them without them competing with the note you are reading.
    if (!opts.interacting && zoom > 0.3) {
      ctx.save();
      ctx.globalCompositeOperation = this.palette.additive;
      ctx.lineCap = 'round';
      for (const [key, batch] of this.edgeBatches) {
        const [color, , dim] = key.split('|');
        ctx.strokeStyle = rgba(color!, dim === 'd' ? 0.015 : 0.045);
        ctx.lineWidth = 3 / zoom;
        ctx.beginPath();
        for (const edge of batch) this.traceEdge(ctx, graph, edge);
        ctx.stroke();
        this.stats.drawCalls++;
      }
      ctx.restore();
    }

    // Pass 2: the lines themselves.
    ctx.save();
    ctx.lineCap = 'round';
    for (const [key, batch] of this.edgeBatches) {
      const [color, kind, dim] = key.split('|');
      const dimmed = dim === 'd';

      /*
       * Fade the lines hard as you zoom in.
       *
       * Far out, the connections *are* the structure of the board and should
       * read clearly. Close in, the note is the subject, and a saturated line
       * ruled across the whole viewport is not context any more — it is the
       * loudest thing on screen. The previous curve only dropped from 0.50 to
       * 0.26, so at reading distance the synapses out-shouted the neurons.
       */
      const closeness = Math.min(1, Math.max(0, (zoom - 0.18) / 0.5));
      const strength = 0.46 - closeness * 0.34;
      ctx.strokeStyle = rgba(
        color!,
        (dimmed ? 0.05 : strength) * this.palette.edgeScale * opts.linkStrength,
      );
      // Width in screen pixels, so a connection is a hairline at every zoom
      // rather than a cord that thickens as you approach it.
      ctx.lineWidth = Math.max(0.5, (batch[0]?.width ?? 1.5) * 0.7) / zoom;

      if (kind === 'dashed') {
        ctx.setLineDash([8 / zoom, 7 / zoom]);
      } else {
        ctx.setLineDash([]);
      }

      ctx.beginPath();
      for (const edge of batch) this.traceEdge(ctx, graph, edge);
      ctx.stroke();
      this.stats.drawCalls++;
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Pass 3: arrowheads, labels and flow particles — per edge, so only worth
    // doing when they are actually legible.
    if (zoom > 0.25) {
      for (const batch of this.edgeBatches.values()) {
        for (const edge of batch) {
          this.drawEdgeDecoration(ctx, graph, edge, zoom, opts);
        }
      }
    }
  }

  /** Append one edge's bezier to the current path. */
  private traceEdge(ctx: CanvasRenderingContext2D, graph: Graph, edge: GraphEdge): void {
    const geometry = this.edgeGeometry(graph, edge);
    if (!geometry) return;
    const { from, c1, c2, to } = geometry;
    ctx.moveTo(from.x, from.y);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y);
  }

  private edgeGeometry(
    graph: Graph,
    edge: GraphEdge,
  ): { from: Point; c1: Point; c2: Point; to: Point } | null {
    const sourceIndex = graph.index.get(edge.source);
    const targetIndex = graph.index.get(edge.target);
    if (sourceIndex === undefined || targetIndex === undefined) return null;

    const source = graph.nodes[sourceIndex]!;
    const target = graph.nodes[targetIndex]!;

    const sourceCenter = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
    const targetCenter = { x: target.x + target.width / 2, y: target.y + target.height / 2 };

    const from = anchorPoint(source, targetCenter);
    const to = anchorPoint(target, sourceCenter);
    const { c1, c2 } = edgeCurve(from, to, edge.curvature);

    return { from, c1, c2, to };
  }

  private drawEdgeDecoration(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    edge: GraphEdge,
    zoom: number,
    opts: RenderOptions,
  ): void {
    const geometry = this.edgeGeometry(graph, edge);
    if (!geometry) return;
    const { from, c1, c2, to } = geometry;
    const dimmed = opts.focus && !opts.focus.has(edge.source) && !opts.focus.has(edge.target);
    if (dimmed) return;

    const scale = 1 / zoom;

    if (edge.kind === 'arrow' || edge.kind === 'bidirectional' || edge.kind === 'flow') {
      const tip = bezierPoint(from, c1, c2, to, 1);
      const before = bezierPoint(from, c1, c2, to, 0.96);
      this.drawArrowhead(ctx, before, tip, edge.color, scale);

      if (edge.kind === 'bidirectional') {
        const tail = bezierPoint(from, c1, c2, to, 0);
        const after = bezierPoint(from, c1, c2, to, 0.04);
        this.drawArrowhead(ctx, after, tail, edge.color, scale);
      }
    }

    // Flow particles: three dots travelling the curve, out of phase.
    if (edge.animated && !opts.reduceMotion && !opts.interacting && zoom > 0.4) {
      ctx.save();
      ctx.globalCompositeOperation = this.palette.additive;
      ctx.fillStyle = rgba(edge.color, 0.9);
      for (let i = 0; i < 3; i++) {
        const t = ((opts.time * 0.35 + i / 3) % 1 + 1) % 1;
        const p = bezierPoint(from, c1, c2, to, t);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.4 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      this.stats.drawCalls++;
    }

    if (edge.label && zoom > 0.55) {
      const mid = bezierPoint(from, c1, c2, to, 0.5);
      ctx.save();
      ctx.font = `${11 * scale}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(edge.label);
      const padX = 6 * scale;
      const padY = 3.5 * scale;

      ctx.fillStyle = 'rgba(5,5,7,0.85)';
      roundRect(
        ctx,
        mid.x - metrics.width / 2 - padX,
        mid.y - 7 * scale - padY,
        metrics.width + padX * 2,
        14 * scale + padY * 2,
        5 * scale,
      );
      ctx.fill();

      ctx.fillStyle = rgba(edge.color, 0.95);
      ctx.fillText(edge.label, mid.x, mid.y);
      ctx.restore();
      this.stats.drawCalls++;
    }
  }

  private drawArrowhead(
    ctx: CanvasRenderingContext2D,
    from: Point,
    to: Point,
    color: string,
    scale: number,
  ): void {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const length = 9 * scale;
    const spread = 0.42;

    ctx.save();
    ctx.fillStyle = rgba(color, 0.85);
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(
      to.x - length * Math.cos(angle - spread),
      to.y - length * Math.sin(angle - spread),
    );
    ctx.lineTo(
      to.x - length * Math.cos(angle + spread),
      to.y - length * Math.sin(angle + spread),
    );
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    this.stats.drawCalls++;
  }

  /* ---------------------------------------------------------------- */
  /* Neural activity                                                   */
  /* ---------------------------------------------------------------- */

  /**
   * Signals travelling along synapses.
   *
   * This is what makes a board look alive rather than diagrammatic. Each edge
   * fires on its own schedule: a pulse with a comet trail runs from source to
   * target, and occasionally the whole synapse arcs with a jagged bolt and both
   * terminals flash.
   *
   * The schedule is **derived, not stored**. An edge's phase comes from a hash
   * of its id, so there is no per-edge animation state to allocate, nothing to
   * garbage-collect, and the pattern is identical on every device and after
   * every reload. Only edges whose firing window is currently open cost
   * anything at all, which is a small fraction on any given frame.
   */
  private drawNeuralActivity(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    if (!opts.neuralActivity || opts.reduceMotion) return;
    // While the camera is moving, the pulses smear into noise and cost frames
    // that are better spent on the pan staying smooth.
    if (opts.interacting) return;

    const zoom = viewport.zoom;
    // Anything above the cluster threshold draws individual neurons, so the
    // synapses between them should be alive too. Gating this higher left a
    // dead band where the board looked like a static diagram.
    if (zoom < CANVAS.LOD_CLUSTER_THRESHOLD) return;

    const scale = 1 / zoom;
    const time = opts.time;

    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;
    ctx.lineCap = 'round';

    for (const batch of this.edgeBatches.values()) {
      for (const edge of batch) {
        const seed = hashString(edge.id);
        // Period between 2.2s and 5.4s, so the board twinkles rather than
        // pulsing in unison.
        const period = 2.2 + (seed % 320) / 100;
        const offset = ((seed >>> 9) % 1000) / 1000;
        const cycle = ((time / period + offset) % 1 + 1) % 1;

        // Each synapse is quiet for most of its cycle. A board where every
        // connection is always firing reads as a screensaver.
        const travel = 0.5;
        if (cycle > travel) continue;

        const geometry = this.edgeGeometry(graph, edge);
        if (!geometry) continue;
        const { from, c1, c2, to } = geometry;

        const t = cycle / travel;
        const fade = Math.sin(t * Math.PI);

        // --- comet trail --------------------------------------
        // Four samples behind the head, shrinking and dimming. Cheaper and
        // more legible than a stroked path with a gradient.
        for (let i = 3; i >= 0; i--) {
          const tt = Math.max(0, t - i * 0.045);
          const point = bezierPoint(from, c1, c2, to, tt);
          const falloff = (1 - i / 4) ** 2;

          ctx.fillStyle = rgba(opts.linkColor ?? edge.color, 0.55 * fade * falloff);
          ctx.beginPath();
          ctx.arc(point.x, point.y, (2.6 - i * 0.45) * scale, 0, Math.PI * 2);
          ctx.fill();
        }

        // --- head ---------------------------------------------
        const head = bezierPoint(from, c1, c2, to, t);
        ctx.fillStyle = rgba(this.palette.spark, 0.95 * fade);
        ctx.beginPath();
        ctx.arc(head.x, head.y, 1.5 * scale, 0, Math.PI * 2);
        ctx.fill();

        // Discharges removed here too, for the same reason.

        this.stats.drawCalls++;
      }
    }

    ctx.restore();
  }

  /**
   * Synapses firing, seen from galaxy distance.
   *
   * At this zoom individual notes are points of light, and drawing every
   * connection between them would be an illegible net. But drawing *none* of
   * them — which is what the renderer used to do — leaves a still image, and a
   * still graph is a diagram rather than a brain.
   *
   * So only the synapses that are firing **right now** are drawn: a bright
   * filament between two neurons, a travelling head, and on a subset of them a
   * jagged discharge. Roughly a quarter of connections are lit at any instant,
   * which is what a cortex looks like from far enough away — scattered
   * filaments flickering inside regions that are otherwise dark.
   *
   * Cost is bounded twice over: an edge that is not in its firing window costs
   * one hash and one comparison, and the number actually drawn is capped, so
   * this stays flat as the board grows from a hundred notes to six thousand.
   */
  private drawClusteredActivity(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    if (!opts.neuralActivity || opts.reduceMotion) return;

    const zoom = viewport.zoom;
    const scale = 1 / zoom;
    const time = opts.time;
    const view = viewport.visibleRect(300);

    /** Hard cap on filaments per frame, so cost does not track board size. */
    const MAX_FILAMENTS = 240;
    let drawn = 0;

    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;
    ctx.lineCap = 'round';

    for (const edge of graph.edges) {
      if (drawn >= MAX_FILAMENTS) break;

      const seed = hashString(edge.id);
      // Between 1.6s and 4.2s per cycle. Varied periods are what stop the
      // whole field pulsing in unison, which reads as a screensaver.
      const period = 1.6 + (seed % 260) / 100;
      const offset = ((seed >>> 9) % 1000) / 1000;
      const cycle = (((time / period + offset) % 1) + 1) % 1;

      // Lit for about 40% of the cycle. Cheap early-out for the rest.
      const window = 0.4;
      if (cycle > window) continue;

      const sourceIndex = graph.index.get(edge.source);
      const targetIndex = graph.index.get(edge.target);
      if (sourceIndex === undefined || targetIndex === undefined) continue;

      const source = graph.nodes[sourceIndex]!;
      const target = graph.nodes[targetIndex]!;
      if (source.hidden || target.hidden) continue;

      const ax = source.x + source.width / 2;
      const ay = source.y + source.height / 2;
      const bx = target.x + target.width / 2;
      const by = target.y + target.height / 2;

      // Cull on the segment's bounding box.
      if (
        Math.max(ax, bx) < view.x ||
        Math.min(ax, bx) > view.x + view.width ||
        Math.max(ay, by) < view.y ||
        Math.min(ay, by) > view.y + view.height
      ) {
        continue;
      }

      const t = cycle / window;
      const fade = Math.sin(t * Math.PI);

      // --- filament ----------------------------------------------
      // Only the lit stretch around the head is stroked, as a flat colour.
      //
      // The obvious implementation is a linear gradient down the whole
      // connection with stops that follow the head. It looks the same and
      // costs a `createLinearGradient` *per filament per frame* — up to 240
      // gradient objects a frame, all allocated and thrown away. Stroking a
      // short sub-segment is the same image for none of the cost.
      const span = 0.28;
      const from = Math.max(0, t - span);
      const to = Math.min(1, t + span);

      ctx.strokeStyle = rgba(
        opts.linkColor ?? edge.color,
        Math.min(1, 0.85 * fade * this.palette.edgeScale),
      );
      // Width in screen pixels, so a filament stays visible however far out
      // the camera is. In world units it would vanish at galaxy zoom.
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.moveTo(ax + (bx - ax) * from, ay + (by - ay) * from);
      ctx.lineTo(ax + (bx - ax) * to, ay + (by - ay) * to);
      ctx.stroke();

      // --- head ---------------------------------------------------
      // Blitted from the shared glow cache rather than built as a radial
      // gradient, for the same reason.
      const hx = ax + (bx - ax) * t;
      const hy = ay + (by - ay) * t;
      if (this.palette.model === 'ink') {
        // A small solid dot. A blitted glow sprite over white is a grey blur.
        ctx.fillStyle = rgba(opts.linkColor ?? edge.color, Math.min(1, fade));
        ctx.beginPath();
        ctx.arc(hx, hy, 3.2 * scale, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const headSprite = this.glow.get(opts.linkColor ?? edge.color, 14, 1.5);
        const headDrawn = headSprite.radius * scale * 0.9;

        ctx.globalAlpha = fade;
        ctx.drawImage(
          headSprite.canvas as CanvasImageSource,
          hx - headDrawn,
          hy - headDrawn,
          headDrawn * 2,
          headDrawn * 2,
        );
        ctx.globalAlpha = 1;
      }

      // Discharges removed. A jagged bolt is a loud effect and it kept
      // pulling the eye to one random synapse instead of letting the field
      // read as a whole. The travelling signal alone carries the life.

      drawn++;
    }

    ctx.restore();
    this.stats.drawCalls += drawn;
  }

  /**
   * Axons between galaxies.
   *
   * At galaxy zoom the individual synapses are invisible, so the neural
   * behaviour moves up a level: where two galaxies are connected by notes, a
   * long arc runs between their cores and fires the same way a synapse does.
   * The board still reads as a brain, just at a coarser scale — which is
   * exactly what zooming out of a brain looks like.
   */
  private drawGalaxyAxons(
    ctx: CanvasRenderingContext2D,
    opts: RenderOptions,
    viewport: Viewport,
  ): void {
    if (opts.galaxyLinks.length === 0 || opts.axonStrength <= 0) return;

    const byId = new Map(opts.galaxies.map((galaxy) => [galaxy.id, galaxy]));
    const scale = 1 / viewport.zoom;
    const time = opts.time;
    const animate = opts.neuralActivity && !opts.reduceMotion && !opts.interacting;

    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;
    ctx.lineCap = 'round';

    for (const link of opts.galaxyLinks) {
      const a = byId.get(link.a);
      const b = byId.get(link.b);
      if (!a || !b) continue;

      const from = { x: a.x, y: a.y };
      const to = { x: b.x, y: b.y };
      // Bow the axon so two galaxies never look joined by a ruler.
      const { c1, c2 } = edgeCurve(from, to, 0.22);

      const thickness = Math.min(6, 0.8 + Math.log2(1 + link.weight)) * scale;

      // The override applies here too, so "make the web white" means the whole
      // web — regions included — rather than only the note-level synapses.
      const fromPaint = opts.linkColor ?? a.color;
      const toPaint = opts.linkColor ?? b.color;
      const k = opts.axonStrength;

      const gradient = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
      gradient.addColorStop(0, rgba(fromPaint, 0.34 * k));
      gradient.addColorStop(0.5, rgba(fromPaint, 0.12 * k));
      gradient.addColorStop(1, rgba(toPaint, 0.34 * k));

      ctx.strokeStyle = gradient;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y);
      ctx.stroke();
      this.stats.drawCalls++;

      if (!animate) continue;

      const seed = hashString(`${link.a}:${link.b}`);
      const period = 3.4 + (seed % 260) / 100;
      const offset = ((seed >>> 7) % 1000) / 1000;
      const cycle = ((time / period + offset) % 1 + 1) % 1;
      if (cycle > 0.55) continue;

      const t = cycle / 0.55;
      const fade = Math.sin(t * Math.PI);
      // Alternate direction per axon, so signal flow does not all run one way.
      const along = seed % 2 === 0 ? t : 1 - t;

      for (let i = 4; i >= 0; i--) {
        const tt = Math.max(0, Math.min(1, along - (seed % 2 === 0 ? i : -i) * 0.03));
        const point = bezierPoint(from, c1, c2, to, tt);
        const falloff = (1 - i / 5) ** 2;

        ctx.fillStyle = rgba(seed % 2 === 0 ? fromPaint : toPaint, 0.6 * fade * falloff * k);
        ctx.beginPath();
        ctx.arc(point.x, point.y, (thickness * 1.8 - i * thickness * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }

      const head = bezierPoint(from, c1, c2, to, along);
      ctx.fillStyle = rgba(this.palette.spark, 0.9 * fade * k);
      ctx.beginPath();
      ctx.arc(head.x, head.y, thickness * 0.9, 0, Math.PI * 2);
      ctx.fill();
      this.stats.drawCalls++;
    }

    ctx.restore();
  }

  /* ---------------------------------------------------------------- */
  /* Nodes (neurons)                                                   */
  /* ---------------------------------------------------------------- */

  /**
   * The neurons, as stars.
   *
   * Drawn in **screen space**, and that single decision is what makes them read
   * as stars at all. A star is not an object that grows when you walk toward
   * it — it is a point of light that stays a point. Sizing the sprite in world
   * units, as this used to, meant a note was a pinprick when you were far out
   * and a soft coloured blob the size of a fist when you were close in, which
   * is why the board looked like scattered smudges rather than a sky.
   *
   * It is also much faster. `GlowCache` keys on radius, so a world-sized sprite
   * lands in a different bucket at every zoom level and the cache thrashes the
   * entire time you are scrolling. In screen pixels the radius is stable, so a
   * handful of sprites serve the whole board forever.
   *
   * Colour comes from age (see `stellarForAge`): the core burns white when a
   * note is fresh and cools through amber into red as it goes untouched, while
   * the halo swells and dims — a red giant is enormous and faint. Nothing
   * about that is decoration; it is the only place the interface reports
   * neglect.
   */
  private drawStars(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const zoom = viewport.zoom;
    const ink = this.palette.model === 'ink';

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    for (const node of this.visible) {
      const dimmed = opts.focus !== null && !opts.focus.has(node.id);
      const selected = opts.selection.has(node.id);
      const hovered = opts.hovered === node.id;

      const centre = viewport.toScreen(
        node.x + node.width / 2,
        node.y + node.height / 2,
      );

      /*
       * Size, in screen pixels.
       *
       * A hub is bigger than a leaf, an old note is swollen, and zoom moves it
       * only a little — enough that pushing in feels like approach, not enough
       * that a star ever stops being a point. The clamp at both ends is what
       * guarantees "nokta gibi": never below a pixel, never a blob.
       */
      const degree = 1 + Math.min(node.degree, 14) * 0.11;
      const approach = 0.72 + 0.28 * Math.min(2, zoom);
      const emphasis = selected ? 1.9 : hovered ? 1.45 : 1;
      const point = clamp(
        1.15 * degree * node.swell * approach * emphasis * (0.8 + node.intensity * 0.28),
        1.1,
        7,
      );

      // Scintillation. Two out-of-phase sines rather than one: a single sine is
      // a visibly regular pulse, while beating two of different periods gives
      // an irregular flicker that never quite repeats. Seeded from the id, so
      // it is stable across frames and reloads.
      let twinkle = 1;
      if (!opts.reduceMotion && !ink) {
        const seed = hashString(node.id);
        const fast = 0.55 + (seed % 140) / 190;
        const slow = 0.11 + ((seed >>> 8) % 90) / 620;
        const phase = (seed % 628) / 100;
        twinkle =
          0.82 +
          0.13 * Math.sin(opts.time * fast + phase) +
          0.07 * Math.sin(opts.time * slow + phase * 1.7);
      }

      // An old star is faint as well as red. Selection and hover override it,
      // because a note you are pointing at must never be the dim one.
      const life = 1 - node.decay * 0.42;
      const alpha =
        clamp(twinkle * life, 0, 1) * (dimmed ? 0.22 : 1) * (selected || hovered ? 1.25 : 1);

      if (ink) {
        // On paper there is nothing to add light to. A solid mark, sized the
        // same way, carries degree and age through size and hue alone.
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.fillStyle = node.color;
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, point, 0, Math.PI * 2);
        ctx.fill();
        this.stats.drawCalls++;
        continue;
      }

      // --- halo ----------------------------------------------------
      // Tight. Brightness comes from the alpha and from the hard core below,
      // not from spreading the halo out: a large soft halo at low alpha reads
      // as a smudge, a small one at high alpha reads as a star. Same total
      // light, completely different image.
      const halo = point * (3.4 + node.decay * 1.8);
      const sprite = this.glow.get(node.glow, halo * this.dpr, 1 + node.intensity * 0.3);
      const drawn = sprite.radius / this.dpr;

      ctx.globalCompositeOperation = this.palette.additive;
      ctx.globalAlpha = clamp(
        alpha * 0.85 * this.palette.glowScale * opts.glowStrength * node.glowScale,
        0,
        1,
      );
      ctx.drawImage(
        sprite.canvas as CanvasImageSource,
        centre.x - drawn,
        centre.y - drawn,
        drawn * 2,
        drawn * 2,
      );

      // --- core ----------------------------------------------------
      // The point itself, and the reason the whole field reads as stars rather
      // than as coloured fog. White when the note is fresh, tinted toward its
      // age colour as it cools — a dying star's core is the last part to go.
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.fillStyle = mixToward('#FFFFFF', node.glow, node.decay * 0.7);
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, point, 0, Math.PI * 2);
      ctx.fill();

      // A ring on the one you are pointing at or have chosen. Screen-space, so
      // it is the same weight whatever the zoom.
      if (selected || hovered) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = selected ? 0.95 : 0.5;
        ctx.strokeStyle = selected ? '#FFFFFF' : rgba(node.glow, 0.9);
        ctx.lineWidth = selected ? 1.6 : 1.1;
        ctx.beginPath();
        ctx.arc(centre.x, centre.y, point + (selected ? 6 : 4.5), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      this.stats.drawCalls += 2;
    }

    ctx.restore();
  }

  /* ---------------------------------------------------------------- */
  /* Gargantua                                                         */
  /* ---------------------------------------------------------------- */

  /**
   * The supermassive black hole out past everything else.
   *
   * One object, far from any galaxy, and the only place on the board where
   * something is destroyed: drag a note into it and the note is gone. Making
   * deletion a *place* rather than a menu item is the whole idea — you throw
   * something away by throwing it somewhere, and the thing you throw it into
   * should look like it means it.
   *
   * The construction follows the film's, which follows the physics:
   *
   *  1. **The disc behind.** Gravitational lensing bends light from the far
   *     side of the disc up and over the hole, so you see the underside of the
   *     back of the disc arcing above the shadow. That arc is the single
   *     detail that makes the image unmistakable — without it you have drawn a
   *     ring, not a black hole.
   *  2. **The shadow.** Pure black, `source-over`, so it genuinely subtracts.
   *  3. **The photon ring.** A thin, fierce line hugging the shadow.
   *  4. **The disc in front,** crossing below the shadow and occluding it.
   *
   * Everything except the shadow is cached into one sprite and blitted, so the
   * whole object costs two draw calls a frame however large it is on screen.
   */
  private drawGargantua(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const g = opts.gargantua;
    if (!g || opts.gargantuaExternal) return;

    const view = viewport.visibleRect(g.radius);
    if (
      g.x + g.radius * 2.4 < view.x ||
      g.x - g.radius * 2.4 > view.x + view.width ||
      g.y + g.radius * 2.4 < view.y ||
      g.y - g.radius * 2.4 > view.y + view.height
    ) {
      return;
    }

    const armed = opts.trashArmed;
    // A slow churn, plus a hard flare when a note is hovering over it.
    const pulse = opts.reduceMotion ? 1 : 0.9 + 0.1 * Math.sin(opts.time * 0.8);
    const heat = armed ? 1.55 : 1;
    const spin = opts.reduceMotion ? 0 : opts.time * 0.09;

    const shadow = g.radius;
    const disc = shadow * 2.9;

    ctx.save();
    ctx.translate(g.x, g.y);

    if (this.palette.model === 'ink') {
      ctx.fillStyle = 'rgba(16,16,22,0.95)';
      ctx.beginPath();
      ctx.arc(0, 0, shadow, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = armed ? '#D93A2B' : 'rgba(20,20,27,0.45)';
      ctx.lineWidth = Math.max(1, shadow * 0.06);
      ctx.beginPath();
      ctx.ellipse(0, 0, disc, disc * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const sprite = this.gargantuaSprite();

    // --- lensed light from behind ------------------------------------
    // Drawn unflattened: this is the arc that appears to pass *over* the hole.
    ctx.globalCompositeOperation = this.palette.additive;
    ctx.globalAlpha = clamp(0.85 * pulse * heat, 0, 1);
    ctx.save();
    ctx.rotate(spin * 0.3);
    ctx.scale(1, 0.62);
    ctx.drawImage(sprite as CanvasImageSource, -disc, -disc, disc * 2, disc * 2);
    ctx.restore();

    // --- the shadow --------------------------------------------------
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(0, 0, shadow, 0, Math.PI * 2);
    ctx.fill();

    // --- photon ring -------------------------------------------------
    ctx.globalCompositeOperation = this.palette.additive;
    const ring = ctx.createRadialGradient(0, 0, shadow * 0.97, 0, 0, shadow * 1.16);
    ring.addColorStop(0, 'rgba(255,255,255,0)');
    ring.addColorStop(0.4, `rgba(255,231,180,${clamp(0.95 * pulse * heat, 0, 1)})`);
    ring.addColorStop(1, 'rgba(255,140,60,0)');
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(0, 0, shadow * 1.16, 0, Math.PI * 2);
    ctx.fill();

    // --- the disc in front -------------------------------------------
    // Flattened hard and clipped to the lower half, so it crosses *under* the
    // shadow and hides its bottom edge — which is what sells the geometry.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-disc, 0, disc * 2, disc);
    ctx.clip();
    ctx.globalAlpha = clamp(0.95 * pulse * heat, 0, 1);
    ctx.rotate(-spin * 0.3);
    ctx.scale(1, 0.22);
    ctx.drawImage(sprite as CanvasImageSource, -disc, -disc, disc * 2, disc * 2);
    ctx.restore();

    ctx.globalAlpha = 1;
    ctx.restore();
    this.stats.drawCalls += 4;
  }

  /**
   * The accretion disc, as one cached sprite.
   *
   * A ring gradient rather than a filled one: the light comes from a band of
   * hot gas orbiting at a distance, not from the middle. Hot white at the
   * inner edge where the gas is fastest, cooling out through orange into the
   * deep red the film is remembered for.
   */
  private gargantuaSprite(): Surface {
    return this.coreSprite('gargantua', (sctx, size) => {
      const half = size / 2;
      const gradient = sctx.createRadialGradient(half, half, half * 0.3, half, half, half);
      gradient.addColorStop(0, 'rgba(255,120,40,0)');
      gradient.addColorStop(0.24, 'rgba(255,168,72,0.35)');
      gradient.addColorStop(0.4, 'rgba(255,236,196,0.95)');
      gradient.addColorStop(0.52, 'rgba(255,178,88,0.8)');
      gradient.addColorStop(0.74, 'rgba(226,88,36,0.4)');
      gradient.addColorStop(1, 'rgba(150,30,12,0)');
      sctx.fillStyle = gradient;
      sctx.fillRect(0, 0, size, size);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Interface layer                                                   */
  /* ---------------------------------------------------------------- */

  /**
   * Point at the thing the panel is talking about.
   *
   * When you pick a note or a galaxy in the list, the two halves of the screen
   * have to agree about what is being discussed. Moving the camera alone is not
   * enough — on a field of a hundred identical points, "it is somewhere in the
   * middle now" is not an answer. A reticle that closes onto the target answers
   * *which one*, and then fades, because a permanent marker becomes furniture.
   */
  private drawLocator(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const locator = opts.locator;
    if (!locator) return;

    // Where is it — a neuron, or a galaxy?
    let world: Point | null = null;
    let reach = 0;
    let tint = opts.accentColor;

    const index = graph.index.get(locator.id);
    if (index !== undefined) {
      const node = graph.nodes[index]!;
      world = { x: node.x + node.width / 2, y: node.y + node.height / 2 };
      reach = 34;
      tint = node.glow;
    } else {
      const galaxy = opts.galaxies.find((candidate) => candidate.id === locator.id);
      if (!galaxy) return;
      world = { x: galaxy.x, y: galaxy.y };
      reach = Math.max(46, galaxy.radius * viewport.zoom * 0.9);
      tint = galaxy.color;
    }

    const age = opts.now - locator.at;
    const DURATION = 2600;
    if (age > DURATION) return;

    const t = clamp(age / DURATION, 0, 1);
    const centre = viewport.toScreen(world.x, world.y);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    // The ring closes in over the first third, then holds and fades. Closing
    // *inward* is what reads as "here"; an expanding ring reads as "something
    // happened", which is a different sentence.
    const close = 1 - (1 - Math.min(1, t / 0.32)) ** 3;
    const radius = reach * (2.4 - 1.4 * close);
    const fade = t < 0.32 ? 1 : 1 - (t - 0.32) / 0.68;

    ctx.strokeStyle = rgba(tint, clamp(fade, 0, 1) * 0.9);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Four ticks at the compass points, which is what turns a circle into a
    // reticle — a plain ring reads as a selection halo instead of a pointer.
    const tick = 7;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      ctx.moveTo(centre.x + dx * (radius - tick), centre.y + dy * (radius - tick));
      ctx.lineTo(centre.x + dx * (radius + tick), centre.y + dy * (radius + tick));
    }
    ctx.stroke();

    ctx.restore();
    this.stats.drawCalls += 2;
  }

  /**
   * The title of the star under the cursor.
   *
   * Pointing at a note should tell you what it is without committing to
   * anything. Text on a soft shadow rather than in a plate: a box drawn around
   * every hover would be exactly the "kutu görünümü" this canvas is meant not
   * to have.
   */
  private drawHoverLabel(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const id = opts.hovered;
    // The open card already says everything the hover label would.
    if (!id || id === opts.openCardId) return;

    const index = graph.index.get(id);
    if (index === undefined) return;
    const node = graph.nodes[index]!;
    if (!node.label) return;

    const centre = viewport.toScreen(
      node.x + node.width / 2,
      node.y + node.height / 2,
    );

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = '500 13px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    const text = truncate(ctx, node.label, 260);
    ctx.shadowColor = this.palette.labelShadow;
    ctx.shadowBlur = 6;
    ctx.fillStyle = this.palette.ink;
    ctx.fillText(text, centre.x, centre.y - 14);

    ctx.restore();
    this.stats.drawCalls++;
  }

  /**
   * The one card that is open.
   *
   * Clicking a star opens a card for *that star only*. This is the sole place a
   * box is ever drawn on the canvas, and the restriction is the point: a
   * hundred boxes is a wall of cards, one box is an answer to the question you
   * just asked by clicking.
   *
   * Screen space, fixed size, anchored beside the star with a hairline leader —
   * so it stays readable at any zoom and never covers the point it belongs to.
   */
  private drawOpenCard(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const id = opts.openCardId;
    if (!id) return;

    const index = graph.index.get(id);
    if (index === undefined) return;
    const node = graph.nodes[index]!;

    const anchor = viewport.toScreen(
      node.x + node.width / 2,
      node.y + node.height / 2,
    );

    const WIDTH = 250;
    const PAD = 14;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    // Lay the text out first, because the card is sized to its contents.
    ctx.font = '600 14px ui-sans-serif, system-ui, -apple-system, sans-serif';
    const titleLines = wrapText(ctx, node.label || '—', WIDTH - PAD * 2, 3);

    ctx.font = '13px ui-sans-serif, system-ui, -apple-system, sans-serif';
    const bodyLines = node.body ? wrapText(ctx, node.body, WIDTH - PAD * 2, 5) : [];

    const height = PAD * 2 + titleLines.length * 19 + (bodyLines.length ? 8 + bodyLines.length * 18 : 0);

    // Prefer the right of the star, flip left when that would leave the canvas.
    const flip = anchor.x + 26 + WIDTH > this.cssWidth;
    const x = flip ? anchor.x - 26 - WIDTH : anchor.x + 26;
    const y = clamp(anchor.y - height / 2, 8, Math.max(8, this.cssHeight - height - 8));

    // Leader line, so the card is visibly *about* that star.
    ctx.strokeStyle = rgba(node.glow, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(flip ? x + WIDTH : x, y + height / 2);
    ctx.stroke();

    // Plate.
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = this.palette.model === 'ink' ? 'rgba(255,255,255,0.98)' : 'rgba(12,12,17,0.94)';
    roundRect(ctx, x, y, WIDTH, height, 12);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowOffsetY = 0;

    ctx.strokeStyle = this.palette.border;
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, WIDTH, height, 12);
    ctx.stroke();

    // A hairline of the star's own colour down the leading edge, so the card
    // carries the note's age with it.
    ctx.fillStyle = rgba(node.glow, 0.95);
    ctx.beginPath();
    ctx.roundRect(x, y + 10, 2.5, height - 20, 2);
    ctx.fill();

    let cursor = y + PAD;

    ctx.font = '600 14px ui-sans-serif, system-ui, -apple-system, sans-serif';
    ctx.fillStyle = this.palette.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (const line of titleLines) {
      ctx.fillText(line, x + PAD, cursor);
      cursor += 19;
    }

    if (bodyLines.length > 0) {
      cursor += 8;
      ctx.font = '13px ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.fillStyle = this.palette.labelInk;
      for (const line of bodyLines) {
        ctx.fillText(line, x + PAD, cursor);
        cursor += 18;
      }
    }

    ctx.restore();
    this.stats.drawCalls += 4;
  }

  /**
   * Birth rings.
   *
   * A ring that expands and fades from wherever the new object appeared. Two
   * details do the work: the radius eases *out*, so it leaps and then settles
   * rather than growing linearly, and the stroke thins as it grows, so it
   * reads as a wave losing energy instead of an expanding circle.
   *
   * Runs for 900ms. Long enough to follow with your eye across a full screen,
   * short enough that creating five notes in a row does not turn into a light
   * show.
   */
  private drawBirths(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    if (opts.reduceMotion) return;

    const scale = 1 / viewport.zoom;
    const DURATION = 900;

    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;

    for (const [id, at] of opts.births) {
      const t = Math.min(1, Math.max(0, (opts.now - at) / DURATION));
      if (t >= 1) continue;

      // Where is it? A note, or a galaxy.
      let x: number;
      let y: number;
      let color: string;
      let reach: number;

      const index = graph.index.get(id);
      if (index !== undefined) {
        const node = graph.nodes[index]!;
        x = node.x + node.width / 2;
        y = node.y + node.height / 2;
        color = node.color;
        reach = 120 * scale;
      } else {
        const galaxy = opts.galaxies.find((candidate) => candidate.id === id);
        if (!galaxy) continue;
        x = galaxy.x;
        y = galaxy.y;
        color = galaxy.color;
        reach = galaxy.radius * 1.15;
      }

      const eased = 1 - (1 - t) ** 3;
      const radius = reach * eased;
      const alpha = (1 - t) ** 1.6;

      ctx.strokeStyle = rgba(color, alpha * 0.85);
      ctx.lineWidth = Math.max(0.5, (3 - t * 2.6) * scale);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();

      // A second ring, delayed. One ring is a click target; two read as an
      // arrival.
      if (t > 0.18) {
        const t2 = (t - 0.18) / 0.82;
        const eased2 = 1 - (1 - t2) ** 3;
        ctx.strokeStyle = rgba(color, (1 - t2) ** 1.6 * 0.4);
        ctx.lineWidth = Math.max(0.4, (2 - t2 * 1.7) * scale);
        ctx.beginPath();
        ctx.arc(x, y, reach * 0.62 * eased2, 0, Math.PI * 2);
        ctx.stroke();
      }

      // A flash at the origin that fades fastest of all.
      if (t < 0.5) {
        const flash = (1 - t / 0.5) ** 2;
        ctx.fillStyle = rgba(this.palette.spark, flash * 0.9);
        ctx.beginPath();
        ctx.arc(x, y, 4 * scale * (1 + flash), 0, Math.PI * 2);
        ctx.fill();
      }

      this.stats.drawCalls += 3;
    }

    ctx.restore();
  }

  /* ---------------------------------------------------------------- */
  /* Overlays                                                          */
  /* ---------------------------------------------------------------- */

  private drawPendingEdge(
    ctx: CanvasRenderingContext2D,
    pending: NonNullable<RenderOptions['pendingEdge']>,
    zoom: number,
    accent: string,
  ): void {
    const color = pending.valid ? accent : '#F87171';
    const scale = 1 / zoom;
    const { c1, c2 } = edgeCurve(pending.from, pending.to, 0.25);

    ctx.save();
    ctx.strokeStyle = rgba(color, 0.9);
    ctx.lineWidth = 2 * scale;
    ctx.setLineDash([6 * scale, 5 * scale]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pending.from.x, pending.from.y);
    ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, pending.to.x, pending.to.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = rgba(color, 0.9);
    ctx.beginPath();
    ctx.arc(pending.to.x, pending.to.y, 4 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    this.stats.drawCalls += 2;
  }

  dispose(): void {
    this.glow.clear();
    this.stars.clear();
    this.galaxyCache.clear();
    this.nebulaSprites = [];
    this.skyTiles = [];
    this.nebulaBuffer = null;
    this.visible.length = 0;
    this.edgeBatches.clear();
  }
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  roundRectPath(ctx, x, y, w, h, r);
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Blend one colour toward another.
 *
 * Used for the star cores, where a fresh note is white and an old one has
 * cooled most of the way to its age colour. Returns an `rgb()` string because
 * the caller assigns it straight to `fillStyle`.
 */
function mixToward(from: string, to: string, t: number): string {
  const a = parseColor(from);
  const b = parseColor(to);
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(a.r + (b.r - a.r) * k)},${Math.round(a.g + (b.g - a.g) * k)},${Math.round(a.b + (b.b - a.b) * k)})`;
}

/**
 * Greedy word wrap, capped at `maxLines` with an ellipsis on the last one.
 *
 * Only ever called for the single open card, so the per-word `measureText`
 * cost is bounded at one note rather than the whole board — which is precisely
 * why the old per-node body labels had to go.
 */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      if (lines.length === maxLines) {
        lines[maxLines - 1] = truncate(ctx, `${lines[maxLines - 1]!} ${word}`, maxWidth);
        return lines;
      }
      line = word;
    } else {
      line = candidate;
    }
  }

  if (line) lines.push(truncate(ctx, line, maxWidth));
  return lines.slice(0, maxLines);
}

/** Cut a string to fit `maxWidth`, appending an ellipsis. */
function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, low)}…`;
}

/** `rgba()` from a hex colour. A local alias so the intent reads at the call site. */
function withAlphaOf(hex: string, alpha: number): string {
  return rgba(hex, alpha);
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Hermite interpolation between two edges, clamped.
 *
 * `edge0` maps to 0 and `edge1` to 1. Note that `edge0 > edge1` is supported
 * and inverts the ramp — used above so that *decreasing* zoom increases the
 * galaxy presentation.
 */
function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** FNV-1a. Turns a galaxy id into a stable seed for its arm scatter. */
function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Small, fast, seedable PRNG. Deterministic arms across frames and reloads. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
