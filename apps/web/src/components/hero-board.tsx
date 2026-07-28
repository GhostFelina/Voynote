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
      neuralActivity: false,
      linkStrength: 0,
      axonStrength: 0,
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
        // Frame the authored regions closely. The black hole has its own
        // chapter; including it here made the knowledge map tiny and empty.
        instance.fitToGalaxies(false);
        instance.viewport.zoom *= 1.35;
        instance.invalidate();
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
