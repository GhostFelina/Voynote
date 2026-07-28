'use client';

import { useEffect, useRef } from 'react';

import { paintBodyPreview, paintGalaxyPreview } from '@voynote/canvas';
import type { CelestialBody, GalaxyCore, GalaxyShape } from '@voynote/core';

/**
 * Live celestial previews for the pickers.
 *
 * Two components, one loop each, both drawing through the canvas package rather
 * than reimplementing anything. What you press is what you get — a picker whose
 * tiles are icons is a picker that lies by omission, and you find out it lied
 * only after the note exists.
 *
 * ### Why each tile owns its own loop
 *
 * The obvious optimisation is one `requestAnimationFrame` driving every tile.
 * It is the wrong trade here: a picker shows at most a dozen tiles, they exist
 * for the few seconds the dialog is open, and a shared clock would need a
 * registry, refcounting, and a teardown path that has to be correct or the
 * whole page keeps animating after the dialog closes. Twelve short-lived loops
 * that stop when their element unmounts is the version that cannot leak.
 *
 * ### Why the canvas is sized in device pixels
 *
 * A planet is a circle with a lit edge. At 1× on a retina display that edge is
 * a visible staircase, and the one thing these tiles exist to demonstrate is
 * that the bodies are *not* crude. The backing store is therefore `size × dpr`
 * with the CSS box left at `size`, which is the standard arrangement and the
 * only one that survives a screenshot.
 */

/** Cap matching the renderer's. Phones report 3 and nobody can see the third. */
const MAX_DPR = 2;

function useOrb(
  paint: (ctx: CanvasRenderingContext2D, size: number, time: number) => void,
  size: number,
  /** Values that, when changed, mean the tile is drawing something else now. */
  deps: unknown[],
) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  // Held in a ref so the animation loop always calls the newest closure without
  // being torn down and rebuilt on every render — restarting the loop would
  // reset the rotation to zero each time the parent re-renders.
  const painter = useRef(paint);
  painter.current = paint;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    const dpr = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Anyone who asked their OS for less motion gets a still frame. Not a
    // slower one — a still one. A picker is a place people look at carefully,
    // which is exactly where motion sensitivity bites hardest.
    const still =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let handle = 0;
    const started = performance.now();

    const frame = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      painter.current(ctx, size, still ? 0 : (now - started) / 1000);
      if (!still) handle = requestAnimationFrame(frame);
    };

    handle = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, ...deps]);

  return ref;
}

export function BodyOrb({
  kind,
  seed,
  size = 72,
  className,
}: {
  kind: CelestialBody;
  seed: number;
  size?: number;
  className?: string;
}) {
  const ref = useOrb(
    (ctx, box, time) => paintBodyPreview(ctx, kind, seed, box, time),
    size,
    [kind, seed],
  );

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

export function GalaxyOrb({
  shape,
  core,
  color,
  size = 96,
  className,
}: {
  shape: GalaxyShape;
  core: GalaxyCore;
  color: string;
  size?: number;
  className?: string;
}) {
  const ref = useOrb(
    (ctx, box, time) => paintGalaxyPreview(ctx, shape, core, color, box, time),
    size,
    [shape, core, color],
  );

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}
