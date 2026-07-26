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

import { GlowCache, parseColor, rgba } from './glow';
import type { Viewport } from './viewport';

export type Surface = HTMLCanvasElement | OffscreenCanvas;

export interface RenderOptions {
  background: 'void' | 'grid' | 'dots' | 'nebula';
  accentColor: string;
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
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  background: 'void',
  accentColor: '#7C5CFF',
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

  constructor(
    private readonly canvas: Surface,
    createSurface: (size: number) => Surface,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('Canvas2D context unavailable');
    this.ctx = ctx;
    this.glow = new GlowCache(createSurface);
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
    }

    this.drawNodeGlow(ctx, graph, viewport, opts, clustered);

    if (!clustered) {
      this.drawNodeBodies(ctx, graph, viewport, opts, showLabels);
    }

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
    // True #000: on OLED these pixels are switched off, which is both the look
    // and a real power saving on phones.
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    this.stats.drawCalls++;

    if (opts.background === 'void') return;

    if (opts.background === 'nebula') {
      this.drawNebula(ctx, viewport, opts);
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
      ctx.fillStyle = rgba('#8A8AA8', alpha);
      const radius = Math.max(0.6, Math.min(1.6, zoom));
      for (let x = offsetX; x < this.cssWidth + screenStep; x += screenStep) {
        for (let y = offsetY; y < this.cssHeight + screenStep; y += screenStep) {
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      ctx.strokeStyle = rgba('#8A8AA8', alpha * 0.7);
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
   * Six large, very low-opacity radial gradients moving on out-of-phase sine
   * paths. It reads as depth without a shader, and because the blobs are huge
   * and few it costs almost nothing. Frozen entirely under reduced motion.
   */
  private drawNebula(
    ctx: CanvasRenderingContext2D,
    viewport: Viewport,
    opts: RenderOptions,
  ): void {
    const t = opts.reduceMotion ? 0 : opts.time * 0.045;
    const w = this.cssWidth;
    const h = this.cssHeight;
    const { r, g, b } = parseColor(opts.accentColor);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 6; i++) {
      const phase = i * 1.37;
      const cx = w * (0.5 + 0.42 * Math.sin(t * (0.5 + i * 0.11) + phase));
      const cy = h * (0.5 + 0.38 * Math.cos(t * (0.4 + i * 0.09) + phase * 1.6));
      const radius = Math.max(w, h) * (0.28 + 0.1 * Math.sin(t * 0.6 + phase));

      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      // Alternate between the accent and a cool blue so the field has hue
      // variation rather than reading as one flat tint.
      const cool = i % 2 === 0;
      const cr = cool ? r : 60;
      const cg = cool ? g : 90;
      const cb = cool ? b : 200;
      gradient.addColorStop(0, `rgba(${cr},${cg},${cb},0.055)`);
      gradient.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);

      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    }

    // Faint vignette pulls the eye to the centre and hides the blob edges.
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
    vignette.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);

    ctx.restore();
    this.stats.drawCalls += 7;

    void viewport;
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
      const { r, g, b } = parseColor(galaxy.color);

      // --- haze ------------------------------------------------
      ctx.globalCompositeOperation = 'lighter';
      const haze = ctx.createRadialGradient(
        galaxy.x,
        galaxy.y,
        0,
        galaxy.x,
        galaxy.y,
        galaxy.radius,
      );
      const intensity = (0.055 + far * 0.16) * (isTarget ? 2.4 : 1);
      haze.addColorStop(0, `rgba(${r},${g},${b},${intensity * 1.6})`);
      haze.addColorStop(0.35, `rgba(${r},${g},${b},${intensity * 0.7})`);
      haze.addColorStop(0.72, `rgba(${r},${g},${b},${intensity * 0.22})`);
      haze.addColorStop(1, `rgba(${r},${g},${b},0)`);

      ctx.fillStyle = haze;
      // Ellipse rather than circle: a perfectly round galaxy reads as a
      // bubble. The slight flattening is what makes it read as a disc seen at
      // an angle.
      ctx.beginPath();
      ctx.ellipse(galaxy.x, galaxy.y, galaxy.radius, galaxy.radius * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      this.stats.drawCalls++;

      // --- spiral arms -----------------------------------------
      // Only worth drawing when the galaxy is the subject. Deterministic from
      // the id, so a galaxy always has the same arms.
      if (far > 0.05 && galaxy.shape === 'spiral') {
        this.drawSpiralArms(ctx, galaxy, far, r, g, b);
      }

      // --- core ------------------------------------------------
      const coreRadius = galaxy.radius * (0.06 + far * 0.05);
      const core = ctx.createRadialGradient(
        galaxy.x,
        galaxy.y,
        0,
        galaxy.x,
        galaxy.y,
        coreRadius,
      );
      core.addColorStop(0, `rgba(255,255,255,${0.5 * far + 0.08})`);
      core.addColorStop(0.4, `rgba(${r},${g},${b},${0.4 * far + 0.06})`);
      core.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(galaxy.x, galaxy.y, coreRadius, 0, Math.PI * 2);
      ctx.fill();
      this.stats.drawCalls++;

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

      // --- name ------------------------------------------------
      this.drawGalaxyLabel(ctx, galaxy, far, scale, clustered);
    }

    ctx.restore();
  }

  /**
   * Logarithmic spiral arms, drawn as scattered points.
   *
   * Two arms, offset by π, with points jittered outward from the curve so the
   * arms look like dust rather than a drawn line. Sampling is deterministic
   * from the galaxy id — a galaxy that flickered between different arms every
   * frame would be unusable.
   */
  private drawSpiralArms(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    far: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const seed = hashString(galaxy.id);
    const random = mulberry32(seed);
    const points = 160;
    const turns = 1.9;

    ctx.fillStyle = `rgba(${r},${g},${b},${0.3 * far})`;

    for (let arm = 0; arm < 2; arm++) {
      const armOffset = arm * Math.PI + galaxy.rotation;

      for (let i = 0; i < points; i++) {
        const t = i / points;
        // Square root distributes points evenly by area, not along the curve —
        // otherwise the centre is a dense blob and the rim is empty.
        const distance = Math.sqrt(t) * galaxy.radius * 0.94;
        const angle = armOffset + t * Math.PI * 2 * turns;

        // Jitter grows outward, which is how real arms fray.
        const spread = galaxy.radius * 0.05 * (0.3 + t);
        const jx = (random() - 0.5) * spread * 2;
        const jy = (random() - 0.5) * spread * 2;

        const x = galaxy.x + Math.cos(angle) * distance + jx;
        const y = galaxy.y + Math.sin(angle) * distance * 0.82 + jy;
        const size = galaxy.radius * 0.004 * (1.4 - t);

        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.5, size), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    this.stats.drawCalls++;
  }

  /**
   * Galaxy name.
   *
   * Drawn in *screen* space rather than world space, so the label stays a
   * constant readable size at every zoom. Rendering it in world space would
   * mean it is either microscopic when zoomed out — exactly when it matters
   * most — or absurdly large when zoomed in.
   */
  private drawGalaxyLabel(
    ctx: CanvasRenderingContext2D,
    galaxy: Galaxy,
    far: number,
    scale: number,
    clustered: boolean,
  ): void {
    const alpha = clustered ? 1 : 0.25 + far * 0.6;
    if (alpha < 0.06) return;

    const fontSize = (clustered ? 17 : 13) * scale;
    const y = galaxy.y - galaxy.radius * 0.82 - 18 * scale;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const label = `${galaxy.icon}  ${galaxy.name}`;
    ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;

    // A dark plate behind the text, so a name never sits unreadable on top of
    // its own bright core.
    const metrics = ctx.measureText(label);
    const padX = 10 * scale;
    const padY = 5 * scale;

    ctx.fillStyle = 'rgba(3,3,6,0.72)';
    roundRect(
      ctx,
      galaxy.x - metrics.width / 2 - padX,
      y - fontSize * 0.72 - padY,
      metrics.width + padX * 2,
      fontSize * 1.44 + padY * 2,
      999,
    );
    ctx.fill();

    ctx.fillStyle = rgba(galaxy.color, 0.95);
    ctx.fillText(label, galaxy.x, y);

    ctx.restore();
    this.stats.drawCalls += 2;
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

    // Pass 1: additive glow under the lines. Skipped while interacting and at
    // low zoom, where it is invisible anyway.
    if (!opts.interacting && zoom > 0.3) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const [key, batch] of this.edgeBatches) {
        const [color, , dim] = key.split('|');
        ctx.strokeStyle = rgba(color!, dim === 'd' ? 0.03 : 0.1);
        ctx.lineWidth = 6 / zoom;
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

      ctx.strokeStyle = rgba(color!, dimmed ? 0.08 : 0.62);
      ctx.lineWidth = Math.max(0.6 / zoom, (batch[0]?.width ?? 1.5) / Math.max(zoom, 0.5));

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
      ctx.globalCompositeOperation = 'lighter';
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
    if (zoom < 0.18) return;

    const scale = 1 / zoom;
    const time = opts.time;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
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
        const travel = 0.42;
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
        ctx.fillStyle = `rgba(255,255,255,${0.95 * fade})`;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 1.5 * scale, 0, Math.PI * 2);
        ctx.fill();

        // --- arc ----------------------------------------------
        // A minority of firings escalate into a full bolt. `seed % 5` picks a
        // stable subset, so the same synapses are the dramatic ones.
        if (seed % 5 === 0 && cycle < 0.14 && zoom > 0.3) {
          const bolt = 1 - cycle / 0.14;
          const path = jaggedBetween(from, to, seed + Math.floor(time * 30));

          ctx.strokeStyle = rgba(edge.color, 0.3 * bolt);
          ctx.lineWidth = 5 * scale;
          strokePolyline(ctx, path);

          ctx.strokeStyle = `rgba(255,255,255,${0.85 * bolt})`;
          ctx.lineWidth = 1.2 * scale;
          strokePolyline(ctx, path);

          // Terminals flash when the synapse arcs.
          for (const terminal of [from, to]) {
            const flash = ctx.createRadialGradient(
              terminal.x,
              terminal.y,
              0,
              terminal.x,
              terminal.y,
              40 * scale,
            );
            flash.addColorStop(0, rgba(edge.color, 0.45 * bolt));
            flash.addColorStop(1, rgba(edge.color, 0));
            ctx.fillStyle = flash;
            ctx.beginPath();
            ctx.arc(terminal.x, terminal.y, 40 * scale, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        this.stats.drawCalls++;
      }
    }

    ctx.restore();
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
    ctx.globalCompositeOperation = 'lighter';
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
      ctx.fillStyle = `rgba(255,255,255,${0.9 * fade})`;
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
    ctx.globalCompositeOperation = 'lighter';

    for (const node of this.visible) {
      const dimmed = opts.focus !== null && !opts.focus.has(node.id);
      if (dimmed && !clustered) continue;

      const cx = node.x + node.width / 2;
      const cy = node.y + node.height / 2;

      // Hubs glow larger. Degree is already folded into `intensity` upstream,
      // this is the geometric part.
      const base = clustered
        ? 26 + Math.min(node.degree, 12) * 3
        : Math.max(node.width, node.height) * 0.72;
      const radius = base * (0.7 + node.intensity * 0.35);

      const selected = opts.selection.has(node.id);
      const hovered = opts.hovered === node.id;
      const intensity =
        (dimmed ? 0.25 : 1) * (selected ? 1.7 : hovered ? 1.3 : 1) * node.intensity;

      const sprite = this.glow.get(node.glow, radius * zoom, intensity);
      const drawn = sprite.radius / zoom;

      ctx.drawImage(
        sprite.canvas as CanvasImageSource,
        cx - drawn,
        cy - drawn,
        drawn * 2,
        drawn * 2,
      );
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

      // Body: a dark glassy fill so the glow reads *behind* the note rather
      // than through it, plus a coloured rim that carries the accent.
      const { r, g, b } = parseColor(node.color);
      const fill = ctx.createLinearGradient(node.x, node.y, node.x, node.y + node.height);
      fill.addColorStop(0, `rgba(${(r * 0.16) | 0},${(g * 0.16) | 0},${(b * 0.2) | 0},0.94)`);
      fill.addColorStop(1, `rgba(${(r * 0.07) | 0},${(g * 0.07) | 0},${(b * 0.1) | 0},0.97)`);

      this.tracePath(ctx, node);
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.lineWidth = (selected ? 2.2 : hovered ? 1.6 : 1) * scale;
      ctx.strokeStyle = rgba(node.color, selected ? 1 : hovered ? 0.85 : 0.5);
      ctx.stroke();
      this.stats.drawCalls += 2;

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
    const padding = 14;
    const fontSize = 15;
    const lineHeight = fontSize * 1.35;
    const maxWidth = node.width - padding * 2;
    if (maxWidth <= 0) return;

    ctx.save();
    this.tracePath(ctx, node);
    ctx.clip();

    ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#F4F4F7';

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

/**
 * A jagged path between two points, by midpoint displacement.
 *
 * Seeded rather than random: passing a seed that advances with time gives the
 * flicker of a live arc, while the same seed always produces the same shape —
 * so a paused board draws a stable bolt instead of a jittering one.
 */
function jaggedBetween(from: Point, to: Point, seed: number): number[] {
  const random = mulberry32(seed);
  let points = [from.x, from.y, to.x, to.y];
  let amplitude = Math.hypot(to.x - from.x, to.y - from.y) * 0.12;

  for (let depth = 0; depth < 3; depth++) {
    const next: number[] = [points[0]!, points[1]!];

    for (let i = 0; i < points.length - 2; i += 2) {
      const x1 = points[i]!;
      const y1 = points[i + 1]!;
      const x2 = points[i + 2]!;
      const y2 = points[i + 3]!;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const length = Math.hypot(dx, dy) || 1;
      const offset = (random() - 0.5) * amplitude;

      next.push(
        (x1 + x2) / 2 + (-dy / length) * offset,
        (y1 + y2) / 2 + (dx / length) * offset,
        x2,
        y2,
      );
    }

    points = next;
    amplitude *= 0.55;
  }

  return points;
}

function strokePolyline(ctx: CanvasRenderingContext2D, points: number[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
  ctx.stroke();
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
