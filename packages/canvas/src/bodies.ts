/**
 * Procedural celestial bodies.
 *
 * Every world on the board is generated here, from a seed, at the moment it
 * first becomes large enough to be worth generating. Nothing is loaded, nothing
 * is bundled, and no two notes are the same world.
 *
 * ### The problem this file solves
 *
 * A note has to be legible as a point of light at zoom 0.02 and as an *object*
 * at zoom 8 — a four-hundred-fold range. Those are not the same drawing at two
 * sizes; they are two different drawings, and the interesting one is expensive:
 * a lit sphere with a rotating surface, an atmospheric limb, a ring system and
 * a moon.
 *
 * The saving grace is that the two never happen at once. At galaxy zoom there
 * are two hundred bodies on screen and each is three pixels across; at reading
 * zoom there are a dozen and each is a hundred. So the budget per body scales
 * *inversely* with how many there are, and the whole design follows from that:
 *
 *  - **LOD 0** — a point. Handled by the star pass in the renderer, not here.
 *  - **LOD 1** — one cached, pre-lit sprite. A single `drawImage`.
 *  - **LOD 2** — the real thing: a sphere-mapped surface that actually turns.
 *
 * ### How a sphere is made to rotate in Canvas2D
 *
 * There is no texture sampler and no shader, so the mapping has to be built out
 * of blits. It is done in two halves, and splitting it that way is what makes
 * it affordable:
 *
 *  1. **Latitude, once.** An equirectangular texture has latitude linear in
 *     *y*, but a sphere shows it as `sin(latitude)` — the poles compress. That
 *     warp is identical for every frame and every rotation, so it is baked into
 *     the cached texture: {@link warpLatitude} rewrites the strip row by row so
 *     that a vertical line through it is already spherically correct.
 *  2. **Longitude, per frame.** The horizontal warp is the one that *has* to
 *     move, because moving it is what rotation is. The disc is cut into
 *     {@link SLICES} vertical columns whose destination widths follow
 *     `sin(longitude)`, and the source column for each is offset by the
 *     rotation phase.
 *
 * The result is a genuine sphere: features compress as they approach the limb,
 * disappear round the edge, and come back the other side a rotation later. It
 * costs one `drawImage` per slice, only at LOD 2, only for bodies large enough
 * on screen to show it — which is a dozen, not two hundred.
 *
 * ### Why generation is budgeted
 *
 * A 256×128 texture is thirty-two thousand pixels and each wants four octaves
 * of noise. That is a millisecond or two — trivial once, and forty dropped
 * frames if forty bodies enter the view together on one pan. {@link BodyCache}
 * therefore builds at most {@link BUILD_BUDGET} textures per frame and lets the
 * rest keep drawing as points until their turn comes. Nobody has ever noticed
 * a planet arriving one frame late; everybody notices a stutter.
 */
import {
  BODY_SPECS,
  type BodyFamily,
  type BodySpec,
  type CelestialBody,
  type SurfaceKind,
} from '@voynote/core';

import { parseColor } from './glow';

export type Surface = HTMLCanvasElement | OffscreenCanvas;

/**
 * Vertical columns the disc is cut into at LOD 2.
 *
 * Forty is where the seam between two slices stops being findable on a
 * hundred-pixel body. Eighty looks identical and costs twice as much; twenty
 * shows visible banding across the terminator, which is the one place the eye
 * is already looking for structure.
 */
const SLICES = 40;

/** Equirectangular texture height. Width is always twice this. */
const TEXTURE_H = 128;
const TEXTURE_W = TEXTURE_H * 2;

/** Size of the pre-lit LOD 1 sprite, in device pixels. */
const DISC_SIZE = 96;

/** Textures generated per frame, at most. See the note on budgeting above. */
const BUILD_BUDGET = 3;

/** Cached entries before the least recently used ones are dropped. */
const MAX_TEXTURES = 48;
const MAX_DISCS = 96;

/* ------------------------------------------------------------------ */
/* Noise                                                               */
/* ------------------------------------------------------------------ */

/**
 * Seeded value noise that tiles horizontally.
 *
 * Tiling is not optional here: the texture is wrapped round a sphere, so the
 * left edge meets the right edge. Ordinary noise leaves a vertical seam down
 * the planet that sweeps past once per rotation, and once you have seen it you
 * cannot stop seeing it.
 *
 * Value noise rather than gradient noise because the difference is invisible
 * under four octaves of summation and value noise is roughly twice as fast —
 * which matters when this runs thirty-two thousand times per body.
 */
function makeNoise(seed: number, periodX: number) {
  /** Hash of a lattice point, in [0, 1). */
  const lattice = (ix: number, iy: number): number => {
    // Wrap x so the field is periodic; y is clamped by the caller's range.
    const x = ((ix % periodX) + periodX) % periodX;
    let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(iy, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  /** Smoothstep, so the interpolation has no visible lattice creases. */
  const fade = (t: number) => t * t * (3 - 2 * t);

  const value = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = fade(x - ix);
    const fy = fade(y - iy);

    const a = lattice(ix, iy);
    const b = lattice(ix + 1, iy);
    const c = lattice(ix, iy + 1);
    const d = lattice(ix + 1, iy + 1);

    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };

  /**
   * Fractal sum. Each octave doubles the frequency and halves the amplitude,
   * which is the spectrum most natural surfaces actually have.
   */
  const fbm = (x: number, y: number, octaves: number): number => {
    let sum = 0;
    let amplitude = 0.5;
    let total = 0;
    let frequency = 1;

    for (let i = 0; i < octaves; i++) {
      sum += value(x * frequency, y * frequency) * amplitude;
      total += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }
    return sum / total;
  };

  /**
   * Ridged noise: `1 - |2n - 1|`, raised to a power.
   *
   * Produces sharp creases where ordinary fbm produces soft blobs, which is
   * what a fracture network looks like and what a smooth field never will.
   */
  const ridged = (x: number, y: number, octaves: number, sharpness = 3): number => {
    const n = fbm(x, y, octaves);
    return Math.pow(1 - Math.abs(n * 2 - 1), sharpness);
  };

  return { value, fbm, ridged };
}

/* ------------------------------------------------------------------ */
/* Colour                                                              */
/* ------------------------------------------------------------------ */

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/* ------------------------------------------------------------------ */
/* Per-instance variation                                              */
/* ------------------------------------------------------------------ */

/**
 * Shift a palette so that this body is not the same body as its neighbour.
 *
 * The eleven specs define *kinds*, and a kind drawn faithfully two hundred
 * times is wallpaper — which is exactly what the first version produced: every
 * gas giant the same beige, every ocean world the same blue, and a board that
 * read as eleven stickers repeated rather than as a populated sky. Real
 * planetary bodies of the same class are not one colour; Jupiter and Saturn are
 * both banded hydrogen giants and nobody would mistake one for the other.
 *
 * So the whole palette is rotated in hue, stretched in saturation and moved in
 * lightness, by amounts drawn from the body's own seed. The shift is applied
 * uniformly to every stop, which is the important part: moving the stops
 * independently would break the internal relationships that make a surface
 * read as one material, and the result is a rainbow rather than a planet.
 *
 * The ranges are wide enough that two neighbours never look alike and narrow
 * enough that a gas giant is still recognisably a gas giant — that boundary is
 * the entire design of this function, and it is why `hue` is bounded rather
 * than free.
 */
function varyPalette(stops: readonly Rgb[], seed: number, spread: number): Rgb[] {
  // Three decorrelated draws from one seed. Reusing one value for all three
  // would tie hue to brightness, and every dark world would also be blue.
  const h = ((Math.imul(seed ^ 0x2545f491, 2654435761) >>> 0) / 4294967296 - 0.5) * 2;
  const s = ((Math.imul(seed ^ 0x9e3779b1, 1597334677) >>> 0) / 4294967296 - 0.5) * 2;
  const l = ((Math.imul(seed ^ 0x85ebca6b, 2246822519) >>> 0) / 4294967296 - 0.5) * 2;

  const hueShift = h * spread;
  const satScale = 1 + s * 0.34;
  const lightScale = 1 + l * 0.17;

  return stops.map((stop) => {
    const hsl = rgbToHsl(stop);
    return hslToRgb(
      (hsl.h + hueShift + 1) % 1,
      Math.max(0, Math.min(1, hsl.s * satScale)),
      // Clamped away from both ends: a stop driven to pure white or pure black
      // stops carrying any of the surface detail that was painted into it.
      Math.max(0.04, Math.min(0.96, hsl.l * lightScale)),
    );
  });
}

/** How far each family may wander in hue, as a fraction of the wheel. */
const HUE_SPREAD: Record<BodyFamily, number> = {
  // Worlds get the most room. A green ocean world and a violet one are both
  // plausible and the difference is what makes a galaxy worth flying into.
  world: 0.13,
  // Stars span the real spectrum — blue-white through orange — which is a
  // wider hue range than anything else here and physically the right one.
  star: 0.1,
  // Rock is rock. A magenta asteroid reads as a bug, so fragments barely move.
  fragment: 0.05,
};

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) return { h: 0, s: 0, l };

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;

  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255 };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  const channel = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };

  return {
    r: channel(h + 1 / 3) * 255,
    g: channel(h) * 255,
    b: channel(h - 1 / 3) * 255,
  };
}

/** Sample a palette at `t` in [0, 1], interpolating between adjacent stops. */
function samplePalette(stops: readonly Rgb[], t: number): Rgb {
  const clamped = t <= 0 ? 0 : t >= 1 ? 0.999999 : t;
  const scaled = clamped * (stops.length - 1);
  const index = Math.floor(scaled);
  const frac = scaled - index;
  const a = stops[index]!;
  const b = stops[Math.min(stops.length - 1, index + 1)]!;
  return {
    r: a.r + (b.r - a.r) * frac,
    g: a.g + (b.g - a.g) * frac,
    b: a.b + (b.b - a.b) * frac,
  };
}

/* ------------------------------------------------------------------ */
/* Surface generation                                                  */
/* ------------------------------------------------------------------ */

/**
 * Paint one body's equirectangular surface into an `ImageData` buffer.
 *
 * Writes raw bytes rather than issuing fill calls: thirty-two thousand
 * one-pixel `fillRect`s would be slower by two orders of magnitude, and the
 * whole point of doing this once is that it is allowed to be thorough.
 *
 * `u` runs 0–1 around the equator, `v` runs 0 (north pole) to 1 (south).
 */
function paintSurface(
  data: Uint8ClampedArray,
  spec: BodySpec,
  seed: number,
  width: number,
  height: number,
): void {
  const stops = varyPalette(
    spec.palette.map((hex) => parseColor(hex)),
    seed,
    HUE_SPREAD[spec.family],
  );
  // Period in lattice units must match the x frequency used below, or the
  // wrap lands mid-feature. Each generator picks its own and passes it in.
  const noise = makeNoise(seed, 8);
  const coarse = makeNoise(seed ^ 0x9e3779b9, 4);

  /** Deterministic per-body randomness for one-off features. */
  let rngState = seed || 1;
  const random = () => {
    rngState ^= rngState << 13;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5;
    return ((rngState >>> 0) % 100000) / 100000;
  };

  // Pre-rolled feature parameters. Drawn before the pixel loop so the loop is
  // branch-light and the features are stable regardless of iteration order.
  const stormLon = random();
  const stormLat = 0.3 + random() * 0.4;
  const stormSize = 0.05 + random() * 0.06;
  const tilt = (random() - 0.5) * 0.6;
  /**
   * How many belts this giant has.
   *
   * Fixed at twenty-two originally, which meant every banded world had the same
   * number of stripes at the same latitudes — the single most obvious tell that
   * they came out of one function. Between fourteen and thirty-four is the
   * difference between a broad two-belt world and a finely striped one.
   */
  const bandCount = 14 + random() * 20;
  /** Whether this giant has a storm at all. Not all of them do. */
  const hasStorm = random() < 0.62;
  /** Cloud and continent coverage, so ocean worlds are not all half-land. */
  const seaLevel = 0.38 + random() * 0.2;

  const craters: Array<{ u: number; v: number; r: number }> = [];
  if (spec.surface === 'craters') {
    const count = 22 + Math.floor(random() * 18);
    for (let i = 0; i < count; i++) {
      craters.push({
        u: random(),
        // Biased away from the poles, where the equirectangular projection
        // stretches a round crater into a smear across the whole top row.
        v: 0.12 + random() * 0.76,
        r: 0.012 + random() * random() * 0.075,
      });
    }
  }

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    // Latitude in [-1, 1]. Used for polar caps and for limb-independent
    // shading cues baked into the albedo.
    const lat = v * 2 - 1;
    const polar = Math.abs(lat);

    for (let x = 0; x < width; x++) {
      const u = x / width;
      let t: number;

      switch (spec.surface) {
        case 'bands': {
          // Latitudinal banding: high frequency in v, low in u, so features
          // are stretched into belts the way a fast rotator's clouds are.
          // The domain warp in u is what stops the belts from being straight
          // lines — real belts shear and curl into each other.
          const warp = noise.fbm(u * 8, v * 3, 3) * 0.14;
          t = noise.fbm(u * 8 + warp * 8, (v + warp) * bandCount + tilt * 4, 4);
          // Sharpen: belts have edges, gradients do not.
          t = Math.pow(t, 1.35);

          // One persistent storm, the detail that makes a giant a *place*.
          const du = Math.min(Math.abs(u - stormLon), 1 - Math.abs(u - stormLon));
          const dv = (v - stormLat) * 2.4;
          const storm = hasStorm
            ? Math.max(0, 1 - Math.hypot(du / stormSize, dv / stormSize))
            : 0;
          if (storm > 0) {
            const swirl = noise.fbm(u * 40, v * 40, 2);
            t = t * (1 - storm) + (0.82 + swirl * 0.18) * storm;
          }
          break;
        }

        case 'continents': {
          // Thresholded value noise: below sea level is ocean, above is land.
          // A continuous gradient here gives a world of mud; the threshold is
          // what produces coastlines, and coastlines are what makes it read
          // as a planet rather than as a marble.
          const elevation = coarse.fbm(u * 4, v * 4, 5);
          if (elevation < seaLevel) {
            // Ocean, deepening away from the shelf.
            t = (elevation / seaLevel) * 0.28;
          } else {
            const land = (elevation - seaLevel) / (1 - seaLevel);
            t = 0.42 + land * 0.55;
          }
          // Ice caps. Sharp-edged, because they are.
          const cap = Math.max(0, (polar - 0.78) / 0.22);
          if (cap > 0) t = t * (1 - cap) + 1 * cap;
          break;
        }

        case 'craters': {
          t = 0.35 + noise.fbm(u * 8, v * 8, 4) * 0.4;
          for (const crater of craters) {
            const du = Math.min(Math.abs(u - crater.u), 1 - Math.abs(u - crater.u));
            // Compensate for the projection: a crater near a pole covers more
            // longitude than the same crater at the equator.
            const spread = Math.max(0.2, Math.cos(lat * 1.4));
            const d = Math.hypot(du * spread, (v - crater.v) * 2) / crater.r;
            if (d > 1.25) continue;
            if (d < 0.78) {
              // Floor: flat and dark.
              t -= 0.16 * (1 - d / 0.78);
            } else {
              // Rim: raised and catching light. The bright ring is what makes
              // a crater read as a hollow rather than as a stain.
              t += 0.26 * (1 - Math.abs(d - 1) / 0.25);
            }
          }
          break;
        }

        case 'cracked': {
          // A cooling crust: dark plates separated by a glowing fracture net.
          const crust = noise.fbm(u * 7, v * 7, 4);
          const cracks = noise.ridged(u * 5 + 11, v * 5, 3, 5);
          t = crust * 0.34 + Math.pow(cracks, 1.6) * 1.1;
          break;
        }

        case 'dunes': {
          // Ridges perpendicular to the prevailing wind, drifting across a
          // slowly varying albedo. The sine is the dune train; the fbm inside
          // it is what stops the train from being a corduroy pattern.
          const drift = noise.fbm(u * 5, v * 5, 3);
          const ridges = (Math.sin((v * 38 + drift * 9 + u * 3) * Math.PI) + 1) / 2;
          t = 0.3 + drift * 0.45 + ridges * 0.22;
          break;
        }

        case 'granulation': {
          // Convection cells, small and everywhere, plus a few cool spots.
          const cells = noise.fbm(u * 26, v * 26, 3);
          const large = coarse.fbm(u * 5, v * 5, 2);
          t = 0.55 + cells * 0.4 + large * 0.18;
          // Spots: darker, and darker in the middle than at the edge.
          const spot = coarse.fbm(u * 3 + 31, v * 3, 3);
          if (spot > 0.74) t -= (spot - 0.74) * 3.2;
          break;
        }

        case 'rock':
        default: {
          t = 0.3 + noise.fbm(u * 10, v * 10, 4) * 0.6;
          break;
        }
      }

      const colour = samplePalette(stops, t);
      const offset = (y * width + x) * 4;
      data[offset] = colour.r;
      data[offset + 1] = colour.g;
      data[offset + 2] = colour.b;
      data[offset + 3] = 255;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Cache                                                               */
/* ------------------------------------------------------------------ */

interface BodyTexture {
  /** Latitude-corrected equirectangular strip, ready to be sliced. */
  strip: Surface;
  /** Pre-lit sphere for LOD 1. One blit, no warping. */
  disc: Surface;
  /** Cloud layer, or `null`. Rotates at a different rate to the surface. */
  clouds: Surface | null;
}

/**
 * Everything generated, keyed by what it was generated from.
 *
 * Two maps rather than one because the two products have very different sizes
 * and lifetimes: the discs are small and wanted by everything on screen, the
 * strips are large and wanted only by whatever is close enough to rotate.
 */
export class BodyCache {
  private textures = new Map<string, BodyTexture>();
  private order: string[] = [];
  private discs = new Map<string, Surface>();
  private discOrder: string[] = [];

  /** Reset each frame by the renderer, so generation is spread over frames. */
  private budget = BUILD_BUDGET;

  constructor(private readonly createSurface: (width: number, height?: number) => Surface) {}

  /** Called once per frame. Restores the generation allowance. */
  beginFrame(): void {
    this.budget = BUILD_BUDGET;
  }

  /**
   * The pre-lit sprite for a body, or `null` if the budget is spent.
   *
   * `null` is not a failure — the caller falls back to the point sprite, which
   * is what the body looked like one zoom level ago anyway.
   */
  disc(kind: CelestialBody, seed: number): Surface | null {
    const key = `${kind}|${seed}`;
    const cached = this.discs.get(key);
    if (cached) return cached;

    const texture = this.texture(kind, seed);
    if (!texture) return null;

    this.discs.set(key, texture.disc);
    this.discOrder.push(key);
    if (this.discOrder.length > MAX_DISCS) {
      const evicted = this.discOrder.shift();
      if (evicted) this.discs.delete(evicted);
    }
    return texture.disc;
  }

  /**
   * The full texture set for a body, or `null` if the budget is spent.
   *
   * The generation cost is charged once, here, and both products come out of
   * it — a body that has a disc always has a strip, so approaching one never
   * pays the noise cost a second time.
   */
  texture(kind: CelestialBody, seed: number): BodyTexture | null {
    const key = `${kind}|${seed}`;
    const cached = this.textures.get(key);
    if (cached) return cached;

    if (this.budget <= 0) return null;
    this.budget--;

    const built = this.build(kind, seed);
    if (!built) return null;

    this.textures.set(key, built);
    this.order.push(key);
    if (this.order.length > MAX_TEXTURES) {
      const evicted = this.order.shift();
      if (evicted) this.textures.delete(evicted);
    }
    return built;
  }

  private build(kind: CelestialBody, seed: number): BodyTexture | null {
    const spec = BODY_SPECS[kind];

    const flat = this.createSurface(TEXTURE_W, TEXTURE_H);
    const fctx = flat.getContext('2d') as CanvasRenderingContext2D | null;
    if (!fctx) return null;

    const image = fctx.createImageData(TEXTURE_W, TEXTURE_H);
    paintSurface(image.data, spec, seed, TEXTURE_W, TEXTURE_H);
    fctx.putImageData(image, 0, 0);

    const strip = this.warpLatitude(flat);
    if (!strip) return null;

    const clouds = spec.surface === 'continents' ? this.buildClouds(seed) : null;
    const disc = this.buildDisc(spec, strip, clouds);

    return { strip, disc, clouds };
  }

  /**
   * Rewrite a strip so that a vertical line through it is spherically correct.
   *
   * Equirectangular puts latitude linearly down the image; a sphere shows
   * `sin(latitude)`, so the poles have to compress toward the top and bottom
   * edges. Doing that per frame would mean a hundred and twenty-eight row
   * blits per body per frame. It never changes, so it is done once and the
   * result is what everything downstream slices.
   *
   * Row-by-row rather than per-pixel because the transform is purely vertical:
   * source row `j` maps to destination row `asin`-spaced, and `drawImage` can
   * move a whole row at a time.
   */
  private warpLatitude(flat: Surface): Surface | null {
    const warped = this.createSurface(TEXTURE_W, TEXTURE_H);
    const ctx = warped.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return null;

    for (let y = 0; y < TEXTURE_H; y++) {
      // Destination row `y` sits at height `h` on a unit sphere; the latitude
      // showing there is `asin(h)`, which is the source row we want.
      const h = (y / (TEXTURE_H - 1)) * 2 - 1;
      const latitude = Math.asin(Math.max(-1, Math.min(1, h)));
      const source = ((latitude / Math.PI) + 0.5) * (TEXTURE_H - 1);

      // One-pixel-tall slab. Sampling with a source height of 1 keeps the
      // interpolation the browser does the same as a nearest-neighbour read,
      // which is correct: there is nothing to average across a single row.
      ctx.drawImage(flat as CanvasImageSource, 0, source, TEXTURE_W, 1, 0, y, TEXTURE_W, 1);
    }

    return warped;
  }

  /**
   * A separate, sparser cloud sheet for worlds that have weather.
   *
   * Drawn as its own layer and rotated at a slightly different rate, because
   * clouds are not painted onto the ground — an atmosphere that turns with the
   * surface it sits on is an atmosphere nobody believes.
   */
  private buildClouds(seed: number): Surface | null {
    const sheet = this.createSurface(TEXTURE_W, TEXTURE_H);
    const ctx = sheet.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return null;

    const noise = makeNoise(seed ^ 0x51ed270b, 6);
    const image = ctx.createImageData(TEXTURE_W, TEXTURE_H);
    const data = image.data;

    for (let y = 0; y < TEXTURE_H; y++) {
      const v = y / (TEXTURE_H - 1);
      // Banded like real weather: cloud belongs to latitudes, not to a blur
      // spread evenly over the globe.
      const belt = 0.55 + 0.45 * Math.sin(v * Math.PI * 3.2);
      for (let x = 0; x < TEXTURE_W; x++) {
        const u = x / TEXTURE_W;
        const n = noise.fbm(u * 6, v * 9, 4) * belt;
        // A high threshold: mostly clear sky, some cloud. Low thresholds give
        // a permanently overcast planet, which hides the surface that took all
        // the work.
        const alpha = n < 0.52 ? 0 : Math.min(1, (n - 0.52) / 0.3) * 0.85;
        const offset = (y * TEXTURE_W + x) * 4;
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = Math.round(alpha * 255);
      }
    }

    ctx.putImageData(image, 0, 0);

    const warped = this.warpLatitude(sheet);
    return warped;
  }

  /**
   * The LOD 1 sprite: one sphere, lit, finished.
   *
   * Built by running the same slice mapping the live path uses, once, at phase
   * zero — so a body does not visibly change identity when it crosses the LOD
   * boundary. Two different constructions for near and far is how you get a
   * planet that pops into a different planet as you approach it.
   */
  private buildDisc(spec: BodySpec, strip: Surface, clouds: Surface | null): Surface {
    const surface = this.createSurface(DISC_SIZE, DISC_SIZE);
    const ctx = surface.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return surface;

    const radius = DISC_SIZE / 2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(radius, radius, radius, 0, Math.PI * 2);
    ctx.clip();

    drawSlices(ctx, strip, radius, radius, radius, 0);
    if (clouds) drawSlices(ctx, clouds, radius, radius, radius, 0.15);

    shade(ctx, spec, radius, radius, radius, -0.55, -0.4);
    ctx.restore();

    if (spec.atmosphere) limb(ctx, spec, radius, radius, radius);

    return surface;
  }

  dispose(): void {
    this.textures.clear();
    this.discs.clear();
    this.order.length = 0;
    this.discOrder.length = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Drawing                                                             */
/* ------------------------------------------------------------------ */

/**
 * Map a latitude-corrected strip onto a disc at a given rotation.
 *
 * The caller is responsible for clipping to the disc — this deliberately does
 * not clip itself, so the surface and the cloud sheet can share one clip.
 *
 * Each slice is a vertical column of the source drawn into a destination column
 * whose edges are at `sin(longitude)`. Near the limb many source columns
 * compress into one destination pixel, which is exactly the foreshortening a
 * sphere has; near the centre the mapping is nearly one to one.
 */
export function drawSlices(
  ctx: CanvasRenderingContext2D,
  strip: Surface,
  cx: number,
  cy: number,
  radius: number,
  phase: number,
): void {
  const width = TEXTURE_W;

  // Only the hemisphere facing the viewer is drawn, so longitude runs over
  // half the texture: from `phase` to `phase + 0.5` of the way round.
  for (let i = 0; i < SLICES; i++) {
    const t0 = i / SLICES;
    const t1 = (i + 1) / SLICES;

    // Destination edges. `sin` maps the visible half-circumference onto the
    // diameter, which is the whole of the horizontal sphere projection.
    const x0 = cx - radius * Math.cos(t0 * Math.PI);
    const x1 = cx - radius * Math.cos(t1 * Math.PI);
    const destWidth = x1 - x0;
    if (destWidth <= 0) continue;

    // Source columns, wrapped. The `+ 2` guard overlaps neighbouring slices by
    // a fraction of a pixel: without it the browser's edge clamping leaves a
    // hairline of background between slices, and forty hairlines read as a
    // corduroy texture over the whole planet.
    const sourceStart = ((phase + t0 * 0.5) % 1) * width;
    const sourceWidth = (t1 - t0) * 0.5 * width;

    if (sourceStart + sourceWidth <= width) {
      ctx.drawImage(
        strip as CanvasImageSource,
        sourceStart,
        0,
        sourceWidth + 0.5,
        TEXTURE_H,
        x0,
        cy - radius,
        destWidth + 0.6,
        radius * 2,
      );
    } else {
      // The slice straddles the seam. Drawn in two halves rather than letting
      // it clamp, which would smear the last column across the join.
      const firstWidth = width - sourceStart;
      const ratio = firstWidth / sourceWidth;
      ctx.drawImage(
        strip as CanvasImageSource,
        sourceStart,
        0,
        firstWidth,
        TEXTURE_H,
        x0,
        cy - radius,
        destWidth * ratio + 0.6,
        radius * 2,
      );
      ctx.drawImage(
        strip as CanvasImageSource,
        0,
        0,
        sourceWidth - firstWidth + 0.5,
        TEXTURE_H,
        x0 + destWidth * ratio,
        cy - radius,
        destWidth * (1 - ratio) + 0.6,
        radius * 2,
      );
    }
  }
}

/**
 * Light the sphere.
 *
 * Two overlays, in this order and for different reasons:
 *
 *  1. **The terminator.** A radial gradient offset toward the light, multiplied
 *     over the surface. Offsetting it is what makes the shadow a *crescent*
 *     rather than a vignette — a centred darkening reads as a dirty lens, and
 *     it is the single most common way a drawn planet fails.
 *  2. **The specular hot spot,** added back where the light strikes squarely.
 *     Only on bodies with an atmosphere or an ocean; an airless rock has no
 *     highlight, and giving it one is what makes it look plastic.
 *
 * `lx`/`ly` are the light direction in disc-relative units, so the caller can
 * point the light at the galaxy's core and have every body in that region lit
 * consistently — which is the detail that turns a scattering of planets into a
 * solar system.
 */
export function shade(
  ctx: CanvasRenderingContext2D,
  spec: BodySpec,
  cx: number,
  cy: number,
  radius: number,
  lx: number,
  ly: number,
): void {
  if (spec.emissive) return;

  const previous = ctx.globalCompositeOperation;

  // --- terminator --------------------------------------------------
  ctx.globalCompositeOperation = 'source-atop';
  const lit = ctx.createRadialGradient(
    cx + lx * radius * 0.85,
    cy + ly * radius * 0.85,
    radius * 0.08,
    cx + lx * radius * 0.3,
    cy + ly * radius * 0.3,
    radius * 1.95,
  );
  lit.addColorStop(0, 'rgba(0,0,0,0)');
  lit.addColorStop(0.42, 'rgba(0,0,0,0.06)');
  // An airless body has a hard terminator; an atmosphere scatters light round
  // the limb and softens it. The two stops below are the whole difference.
  lit.addColorStop(spec.atmosphere ? 0.72 : 0.62, 'rgba(0,0,0,0.62)');
  lit.addColorStop(1, 'rgba(0,0,0,0.97)');
  ctx.fillStyle = lit;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  // --- specular ----------------------------------------------------
  if (spec.atmosphere) {
    ctx.globalCompositeOperation = 'lighter';
    const hot = ctx.createRadialGradient(
      cx + lx * radius * 0.5,
      cy + ly * radius * 0.5,
      0,
      cx + lx * radius * 0.5,
      cy + ly * radius * 0.5,
      radius * 0.75,
    );
    const { r, g, b } = parseColor(spec.atmosphere);
    hot.addColorStop(0, `rgba(${r},${g},${b},0.22)`);
    hot.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = hot;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  }

  ctx.globalCompositeOperation = previous;
}

/**
 * The atmospheric limb.
 *
 * A ring of scattered light hugging the edge, drawn *outside* the clip so it
 * spills a pixel or two past the body. That spill is the point: an atmosphere
 * is not on the planet, it is around it, and a rim drawn strictly inside the
 * silhouette reads as a highlight on a ball bearing.
 */
export function limb(
  ctx: CanvasRenderingContext2D,
  spec: BodySpec,
  cx: number,
  cy: number,
  radius: number,
): void {
  if (!spec.atmosphere) return;

  const { r, g, b } = parseColor(spec.atmosphere);
  const previous = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';

  const halo = ctx.createRadialGradient(cx, cy, radius * 0.82, cx, cy, radius * 1.16);
  halo.addColorStop(0, `rgba(${r},${g},${b},0)`);
  halo.addColorStop(0.55, `rgba(${r},${g},${b},0.34)`);
  halo.addColorStop(0.74, `rgba(${r},${g},${b},0.2)`);
  halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = previous;
}

/**
 * A ring system, drawn as one half.
 *
 * Called twice per body: once before the sphere with `back = true`, once after
 * with `back = false`. That split is the entire illusion — rings that are drawn
 * in one pass either float in front of the planet or hide behind it, and either
 * way the planet stops sitting *inside* them.
 *
 * The gap is not decoration. A ring system with a division in it reads as an
 * orbiting population of particles being shepherded; a solid annulus reads as a
 * hoop somebody put there.
 */
export function drawRings(
  ctx: CanvasRenderingContext2D,
  colour: string,
  cx: number,
  cy: number,
  radius: number,
  tilt: number,
  rotation: number,
  back: boolean,
): void {
  const inner = radius * 1.32;
  const outer = radius * 2.15;
  const { r, g, b } = parseColor(colour);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  // The vertical squash is the viewing angle. At 1 the rings are seen face on
  // and read as a target; near 0 they are edge on and vanish. This range is
  // where they read as a system seen from slightly above.
  ctx.scale(1, tilt);

  ctx.beginPath();
  // Half at a time. `back` is the far semicircle, which the planet will cover.
  ctx.ellipse(0, 0, outer, outer, 0, back ? Math.PI : 0, back ? Math.PI * 2 : Math.PI);
  ctx.ellipse(0, 0, inner, inner, 0, back ? Math.PI * 2 : Math.PI, back ? Math.PI : 0, true);
  ctx.closePath();

  const bands = ctx.createRadialGradient(0, 0, inner, 0, 0, outer);
  bands.addColorStop(0, `rgba(${r},${g},${b},0)`);
  bands.addColorStop(0.08, `rgba(${r},${g},${b},0.5)`);
  bands.addColorStop(0.3, `rgba(${r},${g},${b},0.72)`);
  // The division.
  bands.addColorStop(0.46, `rgba(${r},${g},${b},0.1)`);
  bands.addColorStop(0.52, `rgba(${r},${g},${b},0.62)`);
  bands.addColorStop(0.82, `rgba(${r},${g},${b},0.4)`);
  bands.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = bands;
  ctx.fill();

  ctx.restore();
}

/**
 * A comet's tails.
 *
 * Two of them, and they are not parallel, which is the detail everybody gets
 * wrong. The ion tail is swept straight back by the solar wind; the dust tail
 * is heavier, lags behind along the orbit, and curves. Drawing one tail makes a
 * comet look like a thrown rock — drawing two, at an angle to each other, is
 * what makes it read as a comet.
 *
 * `angle` points *away* from the light, because that is the one thing a tail
 * always does regardless of which way the comet is travelling.
 */
export function drawCometTail(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  time: number,
  seed: number,
): void {
  const previous = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  // --- ion tail: straight, blue, long -------------------------------
  const ionLength = radius * 16;
  const ion = ctx.createLinearGradient(0, 0, ionLength, 0);
  ion.addColorStop(0, 'rgba(150,215,255,0.5)');
  ion.addColorStop(0.25, 'rgba(110,180,255,0.22)');
  ion.addColorStop(1, 'rgba(90,150,255,0)');
  ctx.fillStyle = ion;
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.7);
  // A slight flutter, so the tail is a stream rather than a shape.
  ctx.quadraticCurveTo(ionLength * 0.5, -radius * (1.6 + Math.sin(time * 0.7 + seed) * 0.3), ionLength, -radius * 2.4);
  ctx.lineTo(ionLength, radius * 2.4);
  ctx.quadraticCurveTo(ionLength * 0.5, radius * (1.6 + Math.cos(time * 0.6 + seed) * 0.3), 0, radius * 0.7);
  ctx.closePath();
  ctx.fill();

  // --- dust tail: curved, warm, shorter ------------------------------
  const dustLength = radius * 10;
  const dust = ctx.createLinearGradient(0, 0, dustLength, 0);
  dust.addColorStop(0, 'rgba(255,238,205,0.42)');
  dust.addColorStop(0.35, 'rgba(255,220,170,0.16)');
  dust.addColorStop(1, 'rgba(255,210,150,0)');
  ctx.fillStyle = dust;
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.5);
  ctx.quadraticCurveTo(dustLength * 0.55, radius * 1.2, dustLength, radius * 4.2);
  ctx.lineTo(dustLength, radius * 5.6);
  ctx.quadraticCurveTo(dustLength * 0.5, radius * 2.6, 0, radius * 0.6);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // --- coma ----------------------------------------------------------
  // The bright envelope of gas around the nucleus. Larger than the nucleus by
  // an order of magnitude, which is why a comet is visible at all.
  const coma = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 3.4);
  coma.addColorStop(0, 'rgba(220,245,255,0.85)');
  coma.addColorStop(0.3, 'rgba(160,210,255,0.3)');
  coma.addColorStop(1, 'rgba(120,180,255,0)');
  ctx.fillStyle = coma;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 3.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = previous;
}

/**
 * An irregular body: asteroid, meteor, cometary nucleus.
 *
 * Small bodies are not spheres and must not be drawn as one. Below a few tens
 * of kilometres gravity cannot pull a rock round, so the silhouette is lumpy —
 * and the lumpy silhouette is the whole of the read. A perfectly circular
 * asteroid is a pebble; an irregular one is a fragment of something.
 *
 * The outline is a closed spline through points at seeded radii, so it tumbles
 * as one solid rather than deforming.
 */
export function drawIrregular(
  ctx: CanvasRenderingContext2D,
  spec: BodySpec,
  cx: number,
  cy: number,
  radius: number,
  rotation: number,
  seed: number,
): void {
  const points = 11;
  const stops = spec.palette.map((hex) => parseColor(hex));

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);

  ctx.beginPath();
  for (let i = 0; i <= points; i++) {
    const angle = (i / points) * Math.PI * 2;
    // A stable pseudo-random radius per vertex. Two sines of incommensurate
    // frequency rather than a hash, because the result has to be continuous
    // around the loop — a hash gives a shape with a seam at angle zero.
    const wobble =
      0.76 +
      0.16 * Math.sin(angle * 3 + seed * 0.7) +
      0.1 * Math.sin(angle * 5 + seed * 1.9) +
      0.06 * Math.sin(angle * 8 + seed * 0.3);
    const r = radius * wobble;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();

  const body = samplePalette(stops, 0.55);
  const dark = samplePalette(stops, 0.12);
  const fill = ctx.createLinearGradient(-radius, -radius, radius, radius);
  fill.addColorStop(0, `rgb(${Math.round(body.r)},${Math.round(body.g)},${Math.round(body.b)})`);
  fill.addColorStop(1, `rgb(${Math.round(dark.r)},${Math.round(dark.g)},${Math.round(dark.b)})`);
  ctx.fillStyle = fill;
  ctx.fill();

  // A few craters, clipped to the silhouette so none hang off the edge.
  ctx.clip();
  ctx.fillStyle = `rgba(${Math.round(dark.r)},${Math.round(dark.g)},${Math.round(dark.b)},0.75)`;
  for (let i = 0; i < 5; i++) {
    const a = seed * 0.37 + i * 2.4;
    const d = radius * (0.15 + ((i * 7 + (seed % 13)) % 10) / 18);
    const cr = radius * (0.1 + ((i * 3 + (seed % 7)) % 5) / 26);
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, cr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/** Exported so the renderer can size its slice loop consistently. */
export const BODY_TEXTURE_SIZE = { width: TEXTURE_W, height: TEXTURE_H, disc: DISC_SIZE };

export type { BodySpec, CelestialBody, SurfaceKind };
