/**
 * Live previews for the pickers.
 *
 * When you choose what a new note or a new galaxy will be, the tile you press
 * has to be the thing itself — turning, lit, with its rings and its moon —
 * rather than an icon standing in for it. A picker of eleven flat glyphs asks
 * you to imagine the result and then discover you were wrong; a picker of
 * eleven live bodies is simply the board, small.
 *
 * So this file exists to run *the same code* the canvas runs, at tile size,
 * outside the engine. {@link paintBodyPreview} calls the identical
 * `drawSlices` / `shade` / `limb` / `drawRings` that the renderer's near-LOD
 * path calls, against the identical {@link BodyCache}. There is no second
 * implementation to drift, and a body cannot look one way in the picker and
 * another on the board.
 *
 * Galaxies are the exception and the compromise. The renderer builds a galaxy
 * from a 512px sprite sized to a world radius, keyed to a persisted record that
 * does not exist yet while you are still deciding whether to create one — so
 * {@link paintGalaxyPreview} draws its own, deliberately simplified, from the
 * same shape and core vocabulary. It is an honest sketch of the result rather
 * than the result, and it is labelled as a choice of *kind*, which is all it
 * needs to convey.
 */
import {
  BODY_SPECS,
  GALAXY_CORES,
  type CelestialBody,
  type GalaxyCore,
  type GalaxyShape,
} from '@voynote/core';

import { BodyCache, drawIrregular, drawRings, drawSlices, limb, shade } from './bodies';
import { parseColor, rgba } from './glow';

export type Surface = HTMLCanvasElement | OffscreenCanvas;

/**
 * One cache shared by every preview on the page.
 *
 * A picker shows eleven bodies at once and a note editor shows one more; giving
 * each tile its own cache would generate the same eleven textures eleven times
 * and hold eleven copies of each. The cache is keyed by `kind|seed`, so sharing
 * it means opening the picker a second time costs nothing at all.
 */
let shared: BodyCache | null = null;

function cache(): BodyCache {
  if (!shared) {
    shared = new BodyCache((width, height) => {
      const surface = document.createElement('canvas');
      surface.width = width;
      surface.height = height ?? width;
      return surface;
    });
  }
  // The previews are not on the engine's frame clock, so nothing else will
  // restore the generation allowance for them. Doing it per paint is correct
  // here: a picker paints a dozen tiles once, not two hundred every frame.
  shared.beginFrame();
  return shared;
}

/**
 * Draw one celestial body, filling the given square.
 *
 * `time` drives the rotation, so passing a rising value from a
 * `requestAnimationFrame` loop gives a turning planet and passing a constant
 * gives a still one. The tiles turn; the swatch beside a colour input does not.
 */
export function paintBodyPreview(
  ctx: CanvasRenderingContext2D,
  kind: CelestialBody,
  seed: number,
  size: number,
  time: number,
): void {
  const spec = BODY_SPECS[kind];
  const centre = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Leave room for whatever reaches past the body: rings are twice its radius,
  // a comet's coma three times. Sizing to the body alone crops exactly the
  // feature that distinguishes the kind.
  const margin = spec.rings ? 2.35 : spec.tail !== 'none' ? 2.9 : 1.28;
  const radius = (size / 2) / margin;

  const phase = (time * 0.06 * spec.spin) % 1;

  // Light from the upper left, fixed. On the board the light comes from the
  // galaxy's core, but a picker has no galaxy — and a tile lit from a direction
  // that changes per tile reads as eleven photographs rather than one set.
  const lx = -0.55;
  const ly = -0.4;

  if (spec.family === 'fragment') {
    if (spec.tail === 'comet') {
      paintComa(ctx, centre, centre, radius);
    }
    drawIrregular(ctx, spec, centre, centre, radius, time * 0.35 * spec.spin, seed % 1000);
    return;
  }

  if (spec.rings) {
    drawRings(ctx, spec.palette[3]!, centre, centre, radius, 0.28, -0.22, true);
  }

  if (spec.emissive) {
    const corona = ctx.createRadialGradient(centre, centre, radius * 0.7, centre, centre, radius * 2.1);
    const { r, g, b } = parseColor(spec.palette[1]!);
    corona.addColorStop(0, `rgba(${r},${g},${b},0.5)`);
    corona.addColorStop(0.5, `rgba(${r},${g},${b},0.16)`);
    corona.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(centre, centre, radius * 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = cache().texture(kind, seed);
  if (!texture) {
    // Still generating. A flat disc in the body's own mid-tone rather than a
    // spinner: the tile is about to become a planet, and a spinner in the hole
    // where a planet is going to be is worse than a planet-coloured circle.
    ctx.fillStyle = spec.palette[2]!;
    ctx.beginPath();
    ctx.arc(centre, centre, radius, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(centre, centre, radius, 0, Math.PI * 2);
  ctx.clip();

  drawSlices(ctx, texture.strip, centre, centre, radius, phase);
  if (texture.clouds) {
    ctx.globalAlpha = 0.9;
    drawSlices(ctx, texture.clouds, centre, centre, radius, (phase * 1.14) % 1);
    ctx.globalAlpha = 1;
  }
  shade(ctx, spec, centre, centre, radius, lx, ly);
  ctx.restore();

  limb(ctx, spec, centre, centre, radius);

  if (spec.rings) {
    drawRings(ctx, spec.palette[3]!, centre, centre, radius, 0.28, -0.22, false);
  }

  // One moon, if it has any. Shown even though the board only draws moons close
  // in, because in a picker the moon is information: it tells you this body
  // comes with one.
  if (spec.moons > 0) {
    const angle = time * 0.5;
    ctx.fillStyle = '#8A8A94';
    ctx.beginPath();
    ctx.arc(
      centre + Math.cos(angle) * radius * 1.75,
      centre + Math.sin(angle) * radius * 1.75 * 0.34,
      Math.max(1.2, radius * 0.12),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

/** A comet's envelope of gas, without the tails — a tile is too small for them. */
function paintComa(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  const previous = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  const coma = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.8);
  coma.addColorStop(0, 'rgba(220,245,255,0.7)');
  coma.addColorStop(0.35, 'rgba(160,210,255,0.24)');
  coma.addColorStop(1, 'rgba(120,180,255,0)');
  ctx.fillStyle = coma;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = previous;
}

/* ------------------------------------------------------------------ */
/* Galaxies                                                            */
/* ------------------------------------------------------------------ */

/**
 * Sketch a galaxy of a given shape and core.
 *
 * The four shapes have to be **distinguishable at ninety pixels**, which is a
 * stronger constraint than looking right at full size and is what drives every
 * decision here. A spiral is its arms, an elliptical is a smooth graded blob
 * with no structure at all, a cluster is discrete resolved points with gaps
 * between them, and a nebula is filaments with a hole through the middle. Those
 * are four genuinely different silhouettes rather than four settings of one.
 */
export function paintGalaxyPreview(
  ctx: CanvasRenderingContext2D,
  shape: GalaxyShape,
  core: GalaxyCore,
  color: string,
  size: number,
  time: number,
): void {
  const centre = size / 2;
  const radius = size * 0.42;
  const { r, g, b } = parseColor(color);

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  ctx.translate(centre, centre);
  // Everything but a cluster is a disc seen at an angle, and everything but an
  // elliptical turns.
  if (shape !== 'cluster') ctx.rotate(time * 0.06);
  ctx.scale(1, shape === 'elliptical' ? 0.62 : 0.8);

  // --- haze ---------------------------------------------------------
  const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  haze.addColorStop(0, `rgba(${r},${g},${b},${shape === 'nebula' ? 0.12 : 0.4})`);
  haze.addColorStop(0.4, `rgba(${r},${g},${b},0.2)`);
  haze.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = haze;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  const random = seeded(shape.length * 977 + core.length * 31);

  if (shape === 'spiral') {
    ctx.fillStyle = `rgba(${r},${g},${b},0.72)`;
    for (let arm = 0; arm < 2; arm++) {
      for (let i = 0; i < 90; i++) {
        const t = i / 90;
        const distance = Math.sqrt(t) * radius * 0.95;
        const angle = arm * Math.PI + t * Math.PI * 3.6;
        const spread = radius * 0.06 * (0.3 + t);
        ctx.beginPath();
        ctx.arc(
          Math.cos(angle) * distance + (random() - 0.5) * spread * 2,
          Math.sin(angle) * distance + (random() - 0.5) * spread * 2,
          Math.max(0.5, radius * 0.016 * (1.4 - t)),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  } else if (shape === 'cluster') {
    // Resolved stars with space between them. The gaps are the point: a
    // cluster you can count is a cluster.
    ctx.fillStyle = `rgba(${r},${g},${b},0.9)`;
    for (let i = 0; i < 70; i++) {
      // Square root again, for even coverage by area rather than by radius.
      const distance = Math.sqrt(random()) * radius * 0.9;
      const angle = random() * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(
        Math.cos(angle) * distance,
        Math.sin(angle) * distance,
        Math.max(0.7, radius * 0.028 * random() + radius * 0.012),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else if (shape === 'nebula') {
    // Filaments: overlapping soft strokes on arcs, with the centre left empty
    // so the shape reads as a shell rather than as a ball.
    ctx.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const angle = random() * Math.PI * 2;
      const distance = radius * (0.35 + random() * 0.55);
      ctx.strokeStyle = `rgba(${r},${g},${b},${0.1 + random() * 0.22})`;
      ctx.lineWidth = radius * (0.06 + random() * 0.14);
      ctx.beginPath();
      ctx.arc(0, 0, distance, angle, angle + 0.5 + random() * 1.1);
      ctx.stroke();
    }
  }

  ctx.restore();

  // --- core ---------------------------------------------------------
  paintCore(ctx, core, color, centre, centre, size * 0.055, time);
}

/**
 * What sits at the centre.
 *
 * Small — five and a half per cent of the tile — because a core drawn large
 * enough to admire is a core that has eaten the shape it is supposed to be the
 * centre of, and the shape is the other half of the choice being made.
 */
function paintCore(
  ctx: CanvasRenderingContext2D,
  core: GalaxyCore,
  color: string,
  x: number,
  y: number,
  radius: number,
  time: number,
): void {
  const { r, g, b } = parseColor(color);
  ctx.save();
  ctx.translate(x, y);

  switch (core) {
    case 'sun': {
      ctx.globalCompositeOperation = 'lighter';
      const corona = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 3.4);
      corona.addColorStop(0, 'rgba(255,255,255,1)');
      corona.addColorStop(0.15, 'rgba(255,248,224,0.8)');
      corona.addColorStop(0.5, `rgba(${r},${g},${b},0.22)`);
      corona.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 3.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'pulsar': {
      ctx.globalCompositeOperation = 'lighter';
      ctx.rotate(time * 1.4);
      for (const direction of [0, Math.PI]) {
        ctx.save();
        ctx.rotate(direction);
        const beam = ctx.createLinearGradient(0, 0, radius * 7, 0);
        beam.addColorStop(0, 'rgba(255,255,255,0.85)');
        beam.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(0, -radius * 0.5);
        ctx.lineTo(radius * 7, -radius * 1.7);
        ctx.lineTo(radius * 7, radius * 1.7);
        ctx.lineTo(0, radius * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'binary': {
      ctx.globalCompositeOperation = 'lighter';
      const angle = time * 1.1;
      for (const sign of [1, -1]) {
        const bx = Math.cos(angle) * radius * 1.5 * sign;
        const by = Math.sin(angle) * radius * 1.5 * 0.4 * sign;
        const halo = ctx.createRadialGradient(bx, by, 0, bx, by, radius * 1.8);
        halo.addColorStop(0, 'rgba(255,255,255,0.95)');
        halo.addColorStop(0.4, `rgba(${r},${g},${b},0.4)`);
        halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(bx, by, radius * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'blackhole':
    default: {
      // Disc first, additively; then the shadow, opaquely, so it genuinely
      // subtracts. Reversing these two makes the hole disappear.
      ctx.globalCompositeOperation = 'lighter';
      ctx.save();
      ctx.scale(1, 0.32);
      const disc = ctx.createRadialGradient(0, 0, radius * 0.6, 0, 0, radius * 3.4);
      disc.addColorStop(0, 'rgba(255,255,255,0.9)');
      disc.addColorStop(0.3, 'rgba(255,236,200,0.55)');
      disc.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rgba('#FFF6E0', 0.9);
      ctx.lineWidth = Math.max(0.8, radius * 0.18);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.12, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

/** Mulberry32. Deterministic, so a tile looks the same every time it is opened. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { GALAXY_CORES };
