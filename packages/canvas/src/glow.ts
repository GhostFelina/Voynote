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

type Surface = HTMLCanvasElement | OffscreenCanvas;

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

  constructor(private readonly createSurface: (size: number) => Surface) {}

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
