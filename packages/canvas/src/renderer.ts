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
import { CANVAS, anchorPoint, bezierPoint, edgeCurve } from '@voynote/core';
import type { Galaxy, Graph, GraphEdge, GraphNode, Point } from '@voynote/core';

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
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  background: 'void',
  accentColor: '#7C5CFF',
  theme: 'oled',
  galaxies: [],
  galaxyDropTarget: null,
  galaxyLinks: [],
  neuralActivity: true,
  selection: new Set(),
  hovered: null,
  focus: null,
  pendingEdge: null,
  interacting: false,
  reduceMotion: false,
  time: 0,
  births: new Map(),
  now: 0,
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
    const showLabels = zoom >= CANVAS.LOD_LABEL_THRESHOLD && !opts.interacting;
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

    this.drawNodeGlow(ctx, graph, viewport, opts, clustered);

    if (!clustered) {
      this.drawNodeBodies(ctx, graph, viewport, opts, showLabels);
    }

    // Galactic centres and labels go last.
    //
    // A black hole has to occlude, and every pass above it is additive — drawn
    // earlier, the neuron glow simply painted over the event horizon and it
    // vanished. Labels go last for the ordinary reason: nothing should cover
    // the name of the region you are looking at.
    this.drawGalaxyOverlay(ctx, viewport, opts, clustered);

    if (opts.births.size > 0) this.drawBirths(ctx, graph, viewport, opts);

    if (opts.pendingEdge) this.drawPendingEdge(ctx, opts.pendingEdge, zoom, opts.accentColor);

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
      if (opts.theme !== 'light') this.drawNebula(ctx, viewport, opts);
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

  /** Backing buffer for the composed nebula, at half resolution. */
  private nebulaBuffer: Surface | null = null;
  private nebulaBufferTime = -Infinity;
  private nebulaBufferSize = { width: 0, height: 0 };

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
    const scale = 1 / zoom;
    const view = viewport.visibleRect(400);
    const far = smoothstep(CANVAS.LOD_LABEL_THRESHOLD, CANVAS.LOD_CLUSTER_THRESHOLD, zoom);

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

      const seed = hashString(galaxy.id);
      const breath = opts.reduceMotion
        ? 1
        : 0.82 + 0.28 * Math.sin(opts.time * (0.16 + (seed % 90) / 640) + (seed % 628) / 100);
      const spin = opts.reduceMotion
        ? 0
        : opts.time * (0.012 + (seed % 70) / 5200) * (seed % 2 === 0 ? 1 : -1);

      this.drawGalacticCentre(ctx, galaxy, breath, spin);
      this.drawGalaxyLabel(ctx, galaxy, far, scale, clustered);
      this.stats.drawCalls += 5;
    }
  }

  /**
   * The galactic centre: a black hole.
   *
   * Every galaxy has one, and drawing it is what stops the middle of a galaxy
   * being a featureless bright blob. The construction, outside in:
   *
   *  1. **Accretion disc** — an inclined ellipse of hot gas, brightest on the
   *     side rotating toward us. Drawn additively, and it turns with the arms.
   *  2. **Event horizon** — a hard black disc, drawn `source-over` so it
   *     genuinely *occludes* the additive light behind it. This is the whole
   *     trick: a black hole has to subtract, and everything else in this
   *     renderer adds.
   *  3. **Photon ring** — a thin, almost-white ring hugging the horizon, where
   *     light orbits before falling in. It is the detail that makes the shape
   *     legible; without it the horizon reads as a hole in the canvas rather
   *     than as an object.
   */
  private drawGalacticCentre(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    breath: number,
    spin: number,
  ): void {
    const { r, g, b } = parseColor(galaxy.color);
    // Sized as a fraction of the galaxy so it scales with it, but large
    // enough to survive the surrounding bloom. At 5.5% it was a five-pixel
    // dot swamped by the neuron glow around it.
    // Big enough to survive the surrounding bloom, small enough not to become
    // the subject. At 10% it read as a black dot punched through each galaxy.
    const horizon = galaxy.radius * 0.07;
    const disc = horizon * 4;

    ctx.save();
    ctx.translate(galaxy.x, galaxy.y);

    if (this.palette.model === 'ink') {
      // A filled dark disc with a hairline. The accretion disc and photon ring
      // are emission effects; on paper they would be a grey halo, which reads
      // as a printing error rather than as a black hole.
      ctx.fillStyle = 'rgba(18,18,26,0.92)';
      ctx.beginPath();
      ctx.arc(0, 0, horizon, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = withAlphaOf(galaxy.color, 0.55);
      ctx.lineWidth = Math.max(0.6, horizon * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, horizon * 1.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
      return;
    }

    // --- accretion disc ------------------------------------------
    ctx.rotate(spin * 2.2);
    ctx.globalCompositeOperation = this.palette.additive;

    const glow = ctx.createRadialGradient(0, 0, horizon * 0.8, 0, 0, disc);
    glow.addColorStop(0, `rgba(255,255,255,${0.9 * breath})`);
    glow.addColorStop(0.22, `rgba(255,236,200,${0.6 * breath})`);
    glow.addColorStop(0.55, `rgba(${r},${g},${b},${0.28 * breath})`);
    glow.addColorStop(1, `rgba(${r},${g},${b},0)`);

    ctx.fillStyle = glow;
    ctx.save();
    // Flattened hard: a disc seen nearly edge-on is what reads as accretion
    // rather than as another halo.
    ctx.scale(1, 0.3);
    ctx.beginPath();
    ctx.arc(0, 0, disc, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.rotate(-spin * 2.2);

    // --- event horizon -------------------------------------------
    // `source-over` black. Everything above is additive, so this is the only
    // mark in the whole renderer that removes light instead of adding it.
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(0, 0, horizon, 0, Math.PI * 2);
    ctx.fill();

    // --- photon ring ---------------------------------------------
    ctx.globalCompositeOperation = this.palette.additive;
    const ring = ctx.createRadialGradient(0, 0, horizon * 0.94, 0, 0, horizon * 1.35);
    ring.addColorStop(0, 'rgba(255,255,255,0)');
    ring.addColorStop(0.35, `rgba(255,246,224,${0.95 * breath})`);
    ring.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(0, 0, horizon * 1.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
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
   * Galaxy name.
   *
   * Drawn in *screen* space rather than world space, so the label stays a
   * constant readable size at every zoom. Rendering it in world space would
   * mean it is either microscopic when zoomed out — exactly when it matters
   * most — or absurdly large when zoomed in.
   */
  /**
   * A galaxy's name.
   *
   * Deliberately quiet: small, uppercase, widely letterspaced, no background
   * plate and no icon. The pill-shaped chips this replaced read as UI badges
   * sitting on top of the image — nine of them turned a night sky into a
   * dashboard. Letterspaced capitals at low contrast read as a *caption on*
   * the image instead, which is what a label of a region should be.
   *
   * Drawn in screen-space metrics so it stays a constant size at any zoom, and
   * with a soft shadow rather than a plate so it survives a bright core
   * underneath without boxing itself off.
   */
  private drawGalaxyLabel(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    far: number,
    scale: number,
    clustered: boolean,
  ): void {
    const alpha = clustered ? 0.72 : 0.16 + far * 0.4;
    if (alpha < 0.05) return;

    const fontSize = 11 * scale;
    const y = galaxy.y - (30 + fontSize / scale) * scale;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;

    // No emoji. Canvas text falls back per glyph to whatever font the platform
    // offers, and colour emoji frequently is not among them — half the labels
    // rendered as tofu boxes.
    //
    // Letterspacing is applied by hand: `ctx.letterSpacing` is not supported
    // everywhere yet, and drawing character by character is exact.
    const label = galaxy.name.toUpperCase();
    const tracking = 2.2 * scale;

    let total = 0;
    for (const char of label) total += ctx.measureText(char).width + tracking;
    total -= tracking;

    // A soft shadow instead of a plate. Keeps the name readable over a bright
    // core without drawing a box around it.
    ctx.shadowColor = this.palette.labelShadow;
    ctx.shadowBlur = 8 * scale;
    ctx.fillStyle = this.palette.labelInk;

    ctx.textAlign = 'left';
    let cursor = galaxy.x - total / 2;
    for (const char of label) {
      ctx.fillText(char, cursor, y);
      cursor += ctx.measureText(char).width + tracking;
    }

    ctx.restore();
    this.stats.drawCalls++;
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
      const key = `${edge.color}|${edge.kind}|${dimmed ? 'd' : 'n'}`;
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

      // Fade the lines out as you zoom in. Far out they carry the structure of
      // the board and should be clear; close in the note is the subject and a
      // bright line across it is just noise.
      const closeness = Math.min(1, Math.max(0, (zoom - 0.3) / 0.7));
      ctx.strokeStyle = rgba(
        color!,
        (dimmed ? 0.06 : 0.5 - closeness * 0.24) * this.palette.edgeScale,
      );
      ctx.lineWidth = Math.max(0.6 / zoom, (batch[0]?.width ?? 1.5) * 0.7 / Math.max(zoom, 0.5));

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

          ctx.fillStyle = rgba(edge.color, 0.55 * fade * falloff);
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
        edge.color,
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
        ctx.fillStyle = rgba(edge.color, Math.min(1, fade));
        ctx.beginPath();
        ctx.arc(hx, hy, 3.2 * scale, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const headSprite = this.glow.get(edge.color, 14, 1.5);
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
    if (opts.galaxyLinks.length === 0) return;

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

      const gradient = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
      gradient.addColorStop(0, rgba(a.color, 0.34));
      gradient.addColorStop(0.5, rgba(a.color, 0.12));
      gradient.addColorStop(1, rgba(b.color, 0.34));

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

        ctx.fillStyle = rgba(seed % 2 === 0 ? a.color : b.color, 0.6 * fade * falloff);
        ctx.beginPath();
        ctx.arc(point.x, point.y, (thickness * 1.8 - i * thickness * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }

      const head = bezierPoint(from, c1, c2, to, along);
      ctx.fillStyle = rgba(this.palette.spark, 0.9 * fade);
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

  private drawNodeGlow(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
    clustered: boolean,
  ): void {
    const zoom = viewport.zoom;

    ctx.save();
    ctx.globalCompositeOperation = this.palette.additive;

    for (const node of this.visible) {
      const dimmed = opts.focus !== null && !opts.focus.has(node.id);
      if (dimmed && !clustered) continue;

      const cx = node.x + node.width / 2;
      const cy = node.y + node.height / 2;

      // Hubs glow larger. Degree is already folded into `intensity` upstream,
      // this is the geometric part.
      // At galaxy zoom a neuron is a *point*, not a blob.
      //
      // The bloom is deliberately tight: brightness comes from the alpha and
      // from the hard core below, not from spreading the halo out. A large
      // soft halo at low alpha reads as a smudge, while a small halo at high
      // alpha reads as a star — same total light, completely different image.
      // It still scales with degree, because a hub should look like one.
      const base = clustered
        ? 26 + Math.min(node.degree, 14) * 4.5
        : Math.max(node.width, node.height) * 0.72;
      // Intensity is cubed into the radius for hubs, so a giant is obviously a
      // giant rather than marginally larger than its neighbours. A field of
      // near-identical points has no hierarchy and nothing to look at.
      const radius = base * (0.55 + node.intensity * node.intensity * 0.4);

      const selected = opts.selection.has(node.id);
      const hovered = opts.hovered === node.id;

      // At galaxy zoom each neuron is a point of light, and a grid of
      // identical steady points looks synthetic. A slow per-node twinkle,
      // seeded from the id so it is stable across frames, is what makes the
      // field read as something observed rather than plotted.
      // Scintillation. Two out-of-phase sines rather than one: a single sine
      // is a visibly regular pulse, while beating two of different periods
      // gives an irregular flicker that never quite repeats. Both are seeded
      // from the id, so it is stable across frames and reloads.
      // Scintillation, centred on 1.0 rather than below it. The previous
      // version averaged around 0.75, which quietly dimmed the entire field —
      // a twinkle should modulate brightness, not subtract from it.
      let twinkle = 1;
      if (clustered && !opts.reduceMotion) {
        const seed = hashString(node.id);
        const fast = 0.55 + (seed % 140) / 190;
        const slow = 0.11 + ((seed >>> 8) % 90) / 620;
        const phase = (seed % 628) / 100;
        twinkle =
          0.78 +
          0.16 * Math.sin(opts.time * fast + phase) +
          0.09 * Math.sin(opts.time * slow + phase * 1.7);
      }

      // **Twinkle is applied as alpha, never as a sprite parameter.**
      //
      // `GlowCache` keys on (colour, radius, intensity), quantising intensity
      // to quarter steps. Feeding a continuously varying twinkle into it meant
      // every neuron crossed a new bucket several times a second, so the cache
      // rendered a fresh gradient sprite per node per second and then thrashed
      // against its own 192-entry limit. That alone was most of the frame time.
      //
      // The sprite is the *shape*; brightness belongs on the context.
      const intensity =
        (dimmed ? 0.25 : 1) * (selected ? 1.7 : hovered ? 1.3 : 1) * node.intensity;

      if (this.palette.model === 'ink') {
        // --- ink ------------------------------------------------
        // A solid mark, not a glow. Size carries degree, a soft shadow
        // carries depth, and a thin ring separates it from the page. No
        // bloom: there is nothing for light to be added to.
        const dot = (clustered ? 2.6 + Math.min(node.degree, 14) * 0.55 : 5) / zoom;

        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = dimmed ? 0.22 : 1;

        // The stellar palette is white and pale — invisible on paper. Ink mode
        // draws the note's *accent* instead, which is the colour chosen to
        // work against a light background.
        const paint = node.color;

        ctx.shadowColor = 'rgba(20,20,40,0.18)';
        ctx.shadowBlur = 10 / zoom;
        ctx.shadowOffsetY = 1.5 / zoom;

        ctx.fillStyle = paint;
        ctx.beginPath();
        ctx.arc(cx, cy, dot * (0.7 + node.intensity * 0.3), 0, Math.PI * 2);
        ctx.fill();

        // A white inner disc on the hubs turns them into rings, which is how a
        // technical drawing distinguishes a hub from a leaf without colour.
        ctx.shadowColor = 'transparent';
        if (node.intensity > 1.5) {
          ctx.fillStyle = this.palette.surface;
          ctx.beginPath();
          ctx.arc(cx, cy, dot * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }

        if (selected || hovered) {
          ctx.strokeStyle = paint;
          ctx.lineWidth = 1.5 / zoom;
          ctx.globalAlpha = selected ? 0.9 : 0.45;
          ctx.beginPath();
          ctx.arc(cx, cy, dot * 1.9, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.restore();
      } else {
        // --- emissive -------------------------------------------
        // A spiked star sprite at galaxy zoom, a soft halo when close in. What
        // the eye reads as a *star* is a needle-thin cross of light through a
        // tiny bright core; a radial gradient alone is only ever a dot.
        const sprite = clustered
          ? this.stars.get(node.glow, radius * zoom * 2.6, intensity)
          : this.glow.get(node.glow, radius * zoom, intensity);
        const drawn = sprite.radius / zoom;

        ctx.globalAlpha = Math.max(0, Math.min(1, twinkle * this.palette.glowScale));
        ctx.drawImage(
          sprite.canvas as CanvasImageSource,
          cx - drawn,
          cy - drawn,
          drawn * 2,
          drawn * 2,
        );
        ctx.globalAlpha = 1;
      }

      this.stats.drawCalls++;
    }

    ctx.restore();
  }

  private drawNodeBodies(
    ctx: CanvasRenderingContext2D,
    graph: Graph,
    viewport: Viewport,
    opts: RenderOptions,
    showLabels: boolean,
  ): void {
    const zoom = viewport.zoom;
    const scale = 1 / zoom;

    for (const node of this.visible) {
      const dimmed = opts.focus !== null && !opts.focus.has(node.id);
      const selected = opts.selection.has(node.id);
      const hovered = opts.hovered === node.id;
      const alpha = dimmed ? 0.22 : 1;

      ctx.save();
      ctx.globalAlpha = alpha;

      const { r, g, b } = parseColor(node.color);

      // --- body --------------------------------------------------
      // Near-black glass with only a whisper of the accent mixed in. The
      // previous version tinted the fill directly from the note colour, which
      // meant a pale note became a flat grey slab and a saturated one became a
      // coloured brick. Neither looked like a note.
      const fill = ctx.createLinearGradient(node.x, node.y, node.x, node.y + node.height);
      fill.addColorStop(0, this.palette.bodyTop);
      fill.addColorStop(1, this.palette.bodyBottom);

      this.tracePath(ctx, node);
      ctx.fillStyle = fill;
      ctx.fill();

      // --- accent ------------------------------------------------
      // A bar down the inside of the left edge, rather than a coloured outline
      // around the whole note. An outline in the note's colour fights every
      // other note on screen; a bar reads as a label and lets the border stay
      // neutral. Clipped to the shape, so it follows a circle or a diamond.
      ctx.save();
      this.tracePath(ctx, node);
      ctx.clip();

      ctx.fillStyle = rgba(node.color, selected ? 1 : 0.85);
      ctx.fillRect(node.x, node.y, 3.5, node.height);

      // A single hairline along the top edge. This is what makes a dark
      // surface read as glass rather than as a hole cut in the background.
      if (this.palette.additive === 'lighter') {
        ctx.fillStyle = 'rgba(255,255,255,0.085)';
        ctx.fillRect(node.x, node.y, node.width, 1);
      }
      ctx.restore();

      // --- border ------------------------------------------------
      // Neutral by default and coloured only when it means something — hover
      // or selection. Everything on this canvas glows; the note bodies are the
      // one place that should stay calm.
      this.tracePath(ctx, node);
      ctx.lineWidth = (selected ? 1.8 : 1) * scale;
      ctx.strokeStyle = selected
        ? rgba(node.color, 1)
        : hovered
          ? this.palette.borderHover
          : this.palette.border;
      ctx.stroke();
      this.stats.drawCalls += 4;

      if (showLabels && node.label) {
        this.drawLabel(ctx, node, scale);
      }

      ctx.restore();
    }
  }

  /** Trace a node's outline according to its shape. */
  private tracePath(ctx: CanvasRenderingContext2D, node: GraphNode): void {
    const { x, y, width: w, height: h } = node;
    ctx.beginPath();

    switch (node.shape) {
      case 'circle': {
        const radius = Math.min(w, h) / 2;
        ctx.ellipse(x + w / 2, y + h / 2, radius, radius, 0, 0, Math.PI * 2);
        break;
      }
      case 'diamond':
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w, y + h / 2);
        ctx.lineTo(x + w / 2, y + h);
        ctx.lineTo(x, y + h / 2);
        ctx.closePath();
        break;
      case 'hexagon': {
        const inset = w * 0.22;
        ctx.moveTo(x + inset, y);
        ctx.lineTo(x + w - inset, y);
        ctx.lineTo(x + w, y + h / 2);
        ctx.lineTo(x + w - inset, y + h);
        ctx.lineTo(x + inset, y + h);
        ctx.lineTo(x, y + h / 2);
        ctx.closePath();
        break;
      }
      case 'rect':
        roundRectPath(ctx, x, y, w, h, 6);
        break;
      case 'sticky':
        roundRectPath(ctx, x, y, w, h, 3);
        break;
      case 'capsule':
      default:
        roundRectPath(ctx, x, y, w, h, Math.min(22, h / 2));
        break;
    }
  }

  /**
   * Draw the title, wrapped and clipped to the note.
   *
   * Wrapping is done by measuring words, which is not free — this is exactly
   * why labels are skipped below the LOD threshold and while interacting.
   */
  private drawLabel(ctx: CanvasRenderingContext2D, node: GraphNode, scale: number): void {
    // Left padding clears the accent bar.
    const padding = 16;
    const fontSize = 15;
    const lineHeight = fontSize * 1.35;
    const maxWidth = node.width - padding * 2;
    if (maxWidth <= 0) return;

    ctx.save();
    this.tracePath(ctx, node);
    ctx.clip();

    ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = this.palette.ink;

    const maxLines = Math.max(1, Math.floor((node.height - padding * 2) / lineHeight));
    const words = node.label.split(/\s+/);
    let line = '';
    let y = node.y + padding;
    let lines = 0;

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && line) {
        if (lines === maxLines - 1) {
          ctx.fillText(`${truncate(ctx, line, maxWidth)}`, node.x + padding, y);
          lines++;
          line = '';
          break;
        }
        ctx.fillText(line, node.x + padding, y);
        y += lineHeight;
        lines++;
        line = word;
      } else {
        line = candidate;
      }
    }

    if (line && lines < maxLines) {
      ctx.fillText(truncate(ctx, line, maxWidth), node.x + padding, y);
    }

    ctx.restore();
    this.stats.drawCalls++;
    void scale;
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
