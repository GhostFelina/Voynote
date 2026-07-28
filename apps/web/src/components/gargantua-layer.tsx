'use client';

import { useEffect, useRef } from 'react';

import {
  GARGANTUA_INFLUENCE,
  GargantuaLayer,
  type CanvasEngine,
  type GargantuaSettings,
} from '@voynote/canvas';

/**
 * The WebGL layer that draws Gargantua over the board.
 *
 * The rest of the canvas is Canvas2D, and Gargantua is the one object that
 * genuinely cannot be: its shadow, photon ring and the disc lensed up over the
 * top of the hole all fall out of integrating photon geodesics per pixel. So it
 * gets its own context, floating above the 2D canvas and below the interface.
 *
 * ### Why it is not full-screen
 *
 * Forty ray-march steps per pixel is by far the most expensive thing on this
 * page — running it across a whole 2× display would cost more than the entire
 * rest of the board put together. Instead the canvas element is sized and
 * positioned to Gargantua's influence box, intersected with the viewport, and
 * removed entirely when the hole is off screen. Travel away from it and the
 * cost goes to zero; sit next to it and you are shading a few hundred pixels
 * across, not a few million.
 *
 * ### Why it drives its own loop
 *
 * The 2D engine idles when nothing changes, and it should keep idling — but the
 * disc has to keep turning. Rather than forcing the whole board awake at 60fps
 * for one object, this layer animates itself at 30, and only while the hole is
 * actually on screen.
 */
export function GargantuaLayerView({
  engineRef,
  settings,
  className,
}: {
  engineRef: React.RefObject<CanvasEngine | null>;
  settings: GargantuaSettings;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Read through a ref so turning a slider re-grades the next frame instead of
  // tearing down the GL context and recompiling the shader.
  const grade = useRef(settings);
  grade.current = settings;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const layer = new GargantuaLayer(canvas);
    if (!layer.supported) {
      // No WebGL2. The Canvas2D renderer keeps its own approximation, so the
      // hole is still there — it simply is not ray-traced.
      canvas.style.display = 'none';
      return;
    }

    const engine = engineRef.current;
    engine?.setOptions({ gargantuaExternal: true });

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let handle = 0;
    let lastDraw = 0;

    const frame = (now: number) => {
      handle = requestAnimationFrame(frame);

      // Full rate, matching the 2D board. This was 30fps on the same "nobody
      // can tell" reasoning the engine used, and it failed the same way: the
      // hole is the most conspicuously *moving* object on the canvas, so it is
      // the first place a halved rate shows. It stays cheap because the canvas
      // is sized to the hole's influence box and carries a hard pixel budget —
      // the cost is bounded by area, not by frame rate.
      if (now - lastDraw < 15) return;
      lastDraw = now;

      const instance = engineRef.current;
      const hole = instance?.getGargantua();
      if (!instance || !hole) {
        canvas.style.display = 'none';
        return;
      }

      const viewport = instance.viewport;
      const centre = viewport.toScreen(hole.x, hole.y);

      /*
       * A floor on the drawn size, in screen pixels.
       *
       * Sized purely by zoom, the hole is an object of a fixed extent in world
       * space — which is correct physics and a broken interface, because the
       * board's own opening frame is far enough out that the hole comes to a
       * couple of pixels and simply is not there. The one landmark that tells
       * you the space has an edge was invisible in the one view that shows you
       * the whole space.
       *
       * So the *position* stays exact and only the *radius* is floored. This is
       * the same rule the galactic cores follow: an object you are meant to
       * recognise is clamped in screen pixels, never in world units, or it
       * stops being recognisable at exactly the distances you look from.
       */
      const MIN_SCREEN_RADIUS = 15;
      const radius = Math.max(MIN_SCREEN_RADIUS, hole.radius * viewport.zoom);
      /*
       * 1.15x the influence radius, not 1.0.
       *
       * The shader paints out to `influence * 1.12` before its hard early-out,
       * so a canvas sized to exactly `influence` clips the outermost ring of
       * the disc against the element edge — a straight cut across a round
       * object. At a shallow tilt the disc is squashed flat enough never to
       * reach it, which is why this only showed up as "the inclination control
       * is broken": raising the tilt extends the disc vertically until it runs
       * into the cut.
       */
      const reach = radius * GARGANTUA_INFLUENCE * 1.15;

      // Intersect the influence box with the viewport. Everything outside is
      // transparent anyway, so shading it would be pure waste.
      const left = Math.max(0, Math.floor(centre.x - reach));
      const top = Math.max(0, Math.floor(centre.y - reach));
      const right = Math.min(viewport.width, Math.ceil(centre.x + reach));
      const bottom = Math.min(viewport.height, Math.ceil(centre.y + reach));

      const width = right - left;
      const height = bottom - top;

      // Off screen. The radius can no longer shrink past being a picture of
      // anything — see the floor above — so only the box needs testing.
      if (width <= 2 || height <= 2) {
        canvas.style.display = 'none';
        return;
      }

      canvas.style.display = 'block';
      canvas.style.left = `${left}px`;
      canvas.style.top = `${top}px`;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      layer.render(width, height, window.devicePixelRatio || 1, {
        // The shader's centre is relative to this box, not to the page.
        centerX: centre.x - left,
        centerY: centre.y - top,
        radius,
        time: (now - start) / 1000,
        // Flare while a note is being dragged in, so the target announces that
        // releasing here destroys something.
        armed: instance.isTrashArmed(),
        reduceMotion,
        settings: grade.current,
      });
    };

    handle = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(handle);
      layer.dispose();
      engineRef.current?.setOptions({ gargantuaExternal: false });
    };
  }, [engineRef]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{ position: 'absolute', pointerEvents: 'none', display: 'none' }}
    />
  );
}
