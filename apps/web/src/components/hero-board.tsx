'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import type { CanvasEngine } from '@voynote/canvas';

import { buildDemoBoard } from '~/lib/demo-data';

import { NeuralCanvas } from './neural-canvas';

/**
 * The hero: a real board, running.
 *
 * Not a screenshot, not a video, not an abstract particle field — the actual
 * canvas engine with the actual demo board, rendering live. Every galaxy,
 * every synapse and every signal you see is the same code that runs inside the
 * product.
 *
 * That decision costs more than a static image and is worth it twice over.
 * First, it is honest: if the canvas ever regresses, the landing page regresses
 * with it, so the marketing cannot drift away from the software. Second, an
 * abstract background says "we could not show you anything"; the product
 * running says the opposite.
 *
 * ### The camera
 *
 * Left alone, a static frame of a graph is a diagram. The camera therefore
 * drifts continuously on a slow Lissajous path with an independent breathing
 * zoom — the two periods are deliberately coprime, so the motion never
 * visibly repeats. It is slow enough that you feel depth rather than notice
 * movement.
 *
 * ### Interaction
 *
 * None. The canvas is `pointer-events: none` so that scrolling the page over
 * it behaves exactly like scrolling over an image. A hero that swallows scroll
 * to pan a canvas is a well-known way to make people leave.
 */

/** Seconds per full cycle. Coprime, so the path does not visibly loop. */
const DRIFT_X_PERIOD = 47;
const DRIFT_Y_PERIOD = 71;
const ZOOM_PERIOD = 103;

/** Drift amplitude as a fraction of the framed board's size. */
const DRIFT_AMPLITUDE = 0.055;
/** Zoom breathes by this fraction either side of the framing zoom. */
const ZOOM_AMPLITUDE = 0.07;

export function HeroBoard({ className }: { className?: string }) {
  const engine = useRef<CanvasEngine | null>(null);
  const [ready, setReady] = useState(false);

  // The curated board, built once. Passing a fresh object identity would make
  // the canvas rebuild its spatial index on every render.
  const board = useMemo(() => buildDemoBoard(), []);

  const options = useMemo(
    () => ({
      background: 'nebula' as const,
      accentColor: '#7C5CFF',
      physicsEnabled: false,
      snapToGrid: false,
      neuralActivity: true,
    }),
    [],
  );

  /* ---------------------------------------------------------------- */
  /* Framing                                                           */
  /* ---------------------------------------------------------------- */

  /**
   * True once the board has actually been framed, so the drift knows it has a
   * real anchor to oscillate around.
   */
  const framed = useRef(false);

  useEffect(() => {
    if (!ready) return;

    framed.current = false;
    let handle = 0;
    let attempts = 0;

    /**
     * Frame the farthest view: every galaxy at once, separate and labelled.
     * This is the shot the product is about — the whole of what you know, laid
     * out as regions rather than as a list.
     *
     * It sits below the cluster threshold, where notes collapse into their
     * galaxies and the renderer draws only the synapses that are firing right
     * now, so the regions flicker instead of sitting inert.
     *
     * ### Why this retries
     *
     * `Viewport.fit` returns early when the canvas has no size yet, and the
     * canvas often has no size on the frame the engine is created — layout has
     * not run, or the aspect-ratio box has not resolved. Calling it once and
     * hoping meant the viewport silently stayed at 100% zoom, which is exactly
     * the "it opened zoomed in" failure. So: keep trying until the canvas has
     * measured, then frame once and stop.
     */
    const attempt = () => {
      const instance = engine.current;
      attempts++;

      if (instance && instance.viewport.width > 0 && instance.viewport.height > 0) {
        // The whole universe, hole included. The hero's job is to establish
        // the scale of the thing before any of its contents.
        instance.fitToUniverse(false);
        framed.current = true;
        return;
      }

      // ~2 seconds of frames. If the canvas still has no size by then,
      // something else is wrong and retrying forever would just burn a core.
      if (attempts < 120) handle = requestAnimationFrame(attempt);
    };

    handle = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(handle);
  }, [ready]);

  /* ---------------------------------------------------------------- */
  /* Camera drift                                                      */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (!ready) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let handle = 0;
    let start = 0;
    /** The framing the drift oscillates around, captured once it settles. */
    let anchor: { x: number; y: number; zoom: number } | null = null;

    const tick = (timestamp: number) => {
      const instance = engine.current;
      if (!instance) {
        handle = requestAnimationFrame(tick);
        return;
      }

      // Wait for the framing to land before capturing the anchor. Capturing
      // early would leave the drift oscillating around the unframed viewport,
      // and the board would sit off-centre and over-zoomed for good.
      if (!framed.current) {
        handle = requestAnimationFrame(tick);
        return;
      }

      if (start === 0) start = timestamp;
      const elapsed = (timestamp - start) / 1000;

      if (!anchor) anchor = { ...instance.viewport.toJSON() };

      const span = instance.viewport.width / anchor.zoom;

      instance.viewport.x =
        anchor.x + Math.sin((elapsed / DRIFT_X_PERIOD) * Math.PI * 2) * span * DRIFT_AMPLITUDE;
      instance.viewport.y =
        anchor.y +
        Math.cos((elapsed / DRIFT_Y_PERIOD) * Math.PI * 2) * span * DRIFT_AMPLITUDE * 0.6;
      instance.viewport.zoom =
        anchor.zoom * (1 + Math.sin((elapsed / ZOOM_PERIOD) * Math.PI * 2) * ZOOM_AMPLITUDE);

      instance.invalidate();
      handle = requestAnimationFrame(tick);
    };

    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [ready]);

  return (
    <div className={className}>
      <NeuralCanvas
        notes={board.notes}
        edges={board.edges}
        galaxies={board.galaxies}
        options={options}
        className="h-full w-full"
        // Decorative here: the same board is fully interactive and properly
        // labelled at /demo, which is one click away.
        ariaLabel=""
        engineRef={(instance) => {
          engine.current = instance;
          setReady(instance !== null);
        }}
      />
    </div>
  );
}
