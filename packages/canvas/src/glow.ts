/**
 * Glow sprite cache.
 *
 * The bloom around each neuron is the whole visual identity of the product, and
 * the obvious way to draw it — `ctx.shadowBlur` — is one of the slowest
 * operations in Canvas2D. On a board with a few hundred visible notes it alone
 * costs more than the entire frame budget.
 *
 * Instead each (colour, size) pair is rendered *once* into a small offscreen
 * canvas holding a radial gradient, and every frame just blits that sprite with
 * `globalCompositeOperation = 'lighter'`. Blitting a cached bitmap is a GPU
 * upload the browser is very good at; the cost per neuron drops by more than an
 * order of magnitude and stays flat as the board grows.
 *
 * Sizes are quantised into buckets so a note being resized does not thrash the
 * cache, and the cache is bounded so a board with hundreds of custom colours
 * cannot grow memory without limit.
 */

export type Surface = HTMLCanvasElement | OffscreenCanvas;

const MAX_SPRITES = 192;
/** Radii snap to multiples of this, in device pixels. */
const SIZE_BUCKET = 8;

interface Sprite {
  canvas: Surface;
  /** Half-width of the sprite, i.e. the glow radius it was drawn for. */
  radius: number;
}

export class GlowCache {
  private sprites = new Map<string, Sprite>();
  /** Insertion-ordered keys, for cheap LRU-ish eviction. */
  private order: string[] = [];

  constructor(private readonly createSurface: (width: number, height?: number) => Surface) {}

  /**
   * Get (or build) a glow sprite.
   *
   * @param color   CSS colour of the core.
   * @param radius  Desired glow radius in device pixels.
   * @param intensity Multiplier on the core opacity, for hub emphasis.
   */
  get(color: string, radius: number, intensity = 1): Sprite {
    const bucketed = Math.max(SIZE_BUCKET, Math.ceil(radius / SIZE_BUCKET) * SIZE_BUCKET);
    const level = Math.round(Math.min(3, Math.max(0.25, intensity)) * 4) / 4;
    const key = `${color}|${bucketed}|${level}`;

    const cached = this.sprites.get(key);
    if (cached) return cached;

    const sprite = this.render(color, bucketed, level);
    this.sprites.set(key, sprite);
    this.order.push(key);

    if (this.order.length > MAX_SPRITES) {
      const evicted = this.order.shift();
      if (evicted) this.sprites.delete(evicted);
    }

    return sprite;
  }

  private render(color: string, radius: number, intensity: number): Sprite {
    const size = radius * 2;
    const canvas = this.createSurface(size);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;

    if (!ctx) return { canvas, radius };

    const gradient = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
    const { r, g, b } = parseColor(color);

    // Four stops rather than two: a linear falloff reads as a flat disc, while
    // this curve gives the soft, physically-plausible halo the design wants.
    gradient.addColorStop(0, `rgba(${r},${g},${b},${0.95 * intensity})`);
    gradient.addColorStop(0.18, `rgba(${r},${g},${b},${0.55 * intensity})`);
    gradient.addColorStop(0.45, `rgba(${r},${g},${b},${0.16 * intensity})`);
    gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    return { canvas, radius };
  }

  clear(): void {
    this.sprites.clear();
    this.order = [];
  }

  get size(): number {
    return this.sprites.size;
  }
}

/* ------------------------------------------------------------------ */
/* Colour parsing                                                      */
/* ------------------------------------------------------------------ */

const colorCache = new Map<string, { r: number; g: number; b: number }>();

/**
 * Parse `#rgb`, `#rrggbb`, `#rrggbbaa` or `rgb()` into channels.
 *
 * Memoised because the renderer asks for the same handful of colours thousands
 * of times per second and string parsing shows up in profiles otherwise.
 */
export function parseColor(input: string): { r: number; g: number; b: number } {
  const cached = colorCache.get(input);
  if (cached) return cached;

  let result = { r: 124, g: 92, b: 255 }; // fall back to the brand violet

  if (input.startsWith('#')) {
    let hex = input.slice(1);
    if (hex.length === 3) hex = hex[0]! + hex[0]! + hex[1]! + hex[1]! + hex[2]! + hex[2]!;
    if (hex.length >= 6) {
      const value = Number.parseInt(hex.slice(0, 6), 16);
      if (!Number.isNaN(value)) {
        result = { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
      }
    }
  } else {
    const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(input);
    if (match) {
      result = { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) };
    }
  }

  if (colorCache.size > 512) colorCache.clear();
  colorCache.set(input, result);
  return result;
}

export function rgba(color: string, alpha: number): string {
  const { r, g, b } = parseColor(color);
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ------------------------------------------------------------------ */
/* Star sprites                                                        */
/* ------------------------------------------------------------------ */

/**
 * Stars, with diffraction spikes.
 *
 * A soft radial gradient is a *dot*. What the eye reads as a **star** is a
 * needle-thin cross of light through a very small, very bright core — the
 * artefact a camera's aperture blades produce, which we have all seen in every
 * photograph of the night sky and therefore recognise instantly.
 *
 * Six spikes rather than four: four reads as a sparkle icon, six reads as
 * optics. The two diagonal spikes are deliberately shorter and dimmer, exactly
 * as a real six-blade aperture produces.
 *
 * The spikes are drawn as gradients that fade to nothing at both ends, so they
 * taper to a point instead of stopping with a visible flat end — that taper is
 * most of what separates this from a plus sign.
 *
 * Cached exactly like `GlowCache`: sizes are bucketed, the map is bounded, and
 * nothing here runs per frame.
 */
export class StarCache {
  private sprites = new Map<string, { canvas: Surface; radius: number }>();
  private order: string[] = [];

  constructor(private readonly createSurface: (width: number, height?: number) => Surface) {}

  /**
   * @param color     Star temperature.
   * @param radius    Sprite half-size in device pixels — the spikes reach this far.
   * @param intensity Brightness multiplier; also lengthens the spikes, so a
   *                  giant is spikier as well as bigger.
   */
  get(color: string, radius: number, intensity = 1): { canvas: Surface; radius: number } {
    const bucketed = Math.max(SIZE_BUCKET, Math.ceil(radius / SIZE_BUCKET) * SIZE_BUCKET);
    const level = Math.round(Math.min(4, Math.max(0.25, intensity)) * 2) / 2;
    const key = `${color}|${bucketed}|${level}`;

    const cached = this.sprites.get(key);
    if (cached) return cached;

    const sprite = this.render(color, bucketed, level);
    this.sprites.set(key, sprite);
    this.order.push(key);

    if (this.order.length > MAX_SPRITES) {
      const evicted = this.order.shift();
      if (evicted) this.sprites.delete(evicted);
    }

    return sprite;
  }

  private render(color: string, radius: number, intensity: number): { canvas: Surface; radius: number } {
    const size = radius * 2;
    const canvas = this.createSurface(size);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return { canvas, radius };

    const half = radius;
    const { r, g, b } = parseColor(color);

    ctx.globalCompositeOperation = 'lighter';

    // --- halo ------------------------------------------------------
    // Tight. A wide halo swallows the spikes and turns the whole thing back
    // into a smudge.
    const halo = ctx.createRadialGradient(half, half, 0, half, half, half * 0.42);
    halo.addColorStop(0, `rgba(255,255,255,${Math.min(1, 0.9 * intensity)})`);
    halo.addColorStop(0.1, `rgba(${r},${g},${b},${0.55 * intensity})`);
    halo.addColorStop(0.35, `rgba(${r},${g},${b},${0.14 * intensity})`);
    halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.42, 0, Math.PI * 2);
    ctx.fill();

    // --- spikes ----------------------------------------------------
    // Two long (vertical and horizontal), four short (diagonals). Widths are
    // in sprite pixels and deliberately sub-pixel-thin at the tips.
    const spikes: Array<{ angle: number; length: number; width: number; alpha: number }> = [
      { angle: 0, length: half * 0.98, width: 1.15, alpha: 0.85 },
      { angle: Math.PI / 2, length: half * 0.98, width: 1.15, alpha: 0.85 },
      { angle: Math.PI / 4, length: half * 0.5, width: 0.8, alpha: 0.3 },
      { angle: -Math.PI / 4, length: half * 0.5, width: 0.8, alpha: 0.3 },
    ];

    for (const spike of spikes) {
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(spike.angle);

      // Fades to nothing at both tips, so the spike tapers to a point rather
      // than ending in a visible flat edge.
      const gradient = ctx.createLinearGradient(-spike.length, 0, spike.length, 0);
      const peak = Math.min(1, spike.alpha * intensity);
      gradient.addColorStop(0, `rgba(${r},${g},${b},0)`);
      gradient.addColorStop(0.35, `rgba(${r},${g},${b},${peak * 0.25})`);
      gradient.addColorStop(0.5, `rgba(255,255,255,${peak})`);
      gradient.addColorStop(0.65, `rgba(${r},${g},${b},${peak * 0.25})`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);

      ctx.fillStyle = gradient;
      ctx.fillRect(-spike.length, -spike.width / 2, spike.length * 2, spike.width);
      ctx.restore();
    }

    // --- core ------------------------------------------------------
    // Last, and pure white. The spikes must appear to emanate *from* it.
    const core = ctx.createRadialGradient(half, half, 0, half, half, half * 0.06);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(0.6, `rgba(255,255,255,${0.6 * intensity})`);
    core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.06, 0, Math.PI * 2);
    ctx.fill();

    return { canvas, radius };
  }

  clear(): void {
    this.sprites.clear();
    this.order = [];
  }
}
