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

/**
 * The world rectangle the hero frames.
 *
 * Covers the Method, Writing and Product galaxies of the demo board — enough
 * structure to read as a graph, few enough notes that the framing zoom lands
 * in the band where synapses are drawn. Hand-picked rather than derived,
 * because "which part of the board is the most flattering" is an editorial
 * decision, not a computable one.
 */
const HERO_FRAME = { x: -820, y: -1180, width: 3260, height: 2260 };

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

  useEffect(() => {
    if (!ready) return;

    // Two frames: the first hands the data to the engine, the second lets it
    // measure each galaxy from its members before we frame anything.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        // Deliberately *not* `fitToGalaxies`. Framing all nine galaxies lands
        // around 11% zoom, which is below the cluster threshold — every note
        // collapses into its galaxy and the synapses between them stop being
        // drawn at all. The board then reads as a static diagram.
        //
        // Framing three galaxies instead sits around 26%: individual neurons,
        // the synapses joining them, and the signals and discharges running
        // along those synapses are all visible, with the galaxy haze still
        // behind them. That band is where the product actually looks alive.
        engine.current?.viewport.fit(HERO_FRAME, {
          padding: 60,
          maxZoom: 0.34,
          animate: false,
        });
        engine.current?.invalidate();
      });
    });

    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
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

      if (start === 0) start = timestamp;
      const elapsed = (timestamp - start) / 1000;

      // Wait for `fitToGalaxies` to finish before capturing the anchor,
      // otherwise the drift oscillates around the pre-framing viewport and the
      // board sits off-centre for good.
      if (!anchor) {
        if (elapsed < 0.4) {
          handle = requestAnimationFrame(tick);
          return;
        }
        anchor = { ...instance.viewport.toJSON() };
      }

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
