'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { usePersistentAppearance } from '~/lib/appearance';

/**
 * The draggable divider between the canvas and the notes.
 *
 * The split used to be fixed at 75/25, with a comment arguing that the two
 * sides do different jobs and neither benefits from starving the other. That
 * argument was right about the *default* and wrong about everything else, for a
 * reason no amount of taste can fix: what the right ratio is depends on what
 * you are doing this minute. Placing a new world wants the canvas; writing the
 * note that world holds wants the text. A ratio that is correct for one is
 * wrong for the other, and switching between them is the actual workflow.
 *
 * So the divider moves, and it moves all the way — to a full-screen canvas at
 * one end and a full-screen editor at the other. Both extremes are genuinely
 * useful, which is why they are reachable rather than clamped away:
 *
 *  - At **0%** the canvas is the whole screen. This is the view for arranging
 *    a board, and it is what the product is for.
 *  - At **100%** the editor is the whole screen. This is the view for actually
 *    writing, and a note-taking app that cannot be a text editor is a toy.
 *
 * ### Why a percentage and not pixels
 *
 * A pixel width chosen on a 27-inch display is most of a laptop screen. A
 * percentage means the same choice means the same thing on both — and it
 * survives a window resize without the panel silently eating the canvas.
 *
 * ### Why the drag does not go through React state
 *
 * It does, and that is fine *here* — the split changes a couple of hundred
 * times over a drag, not sixty times a second per node, and each change is one
 * style property on two elements. The canvas re-measures itself through a
 * `ResizeObserver` it already has. This is the rare case where the simple thing
 * is also the fast one, and reaching for a ref-and-mutate dance would only make
 * it harder to read.
 */

const DEFAULT_PERCENT = 25;

/** Below this the pane is snapped shut, so a near-zero sliver is never left. */
const SNAP_PX = 40;

export interface SplitState {
  percent: number;
  setPercent: (next: number) => void;
  reset: () => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  dragging: boolean;
  setDragging: (next: boolean) => void;
}

export function useSplit(): SplitState {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [stored, patch, resetStored] = usePersistentAppearance('layout', {
    panelPercent: DEFAULT_PERCENT,
  });

  const setPercent = useCallback(
    (next: number) => {
      patch({ panelPercent: Math.min(100, Math.max(0, next)) });
    },
    [patch],
  );

  const reset = useCallback(() => resetStored(), [resetStored]);

  return {
    percent: stored.panelPercent,
    setPercent,
    reset,
    containerRef,
    dragging,
    setDragging,
  };
}

export function SplitHandle({ split, label }: { split: SplitState; label: string }) {
  const { containerRef, setPercent, dragging, setDragging, reset, percent } = split;

  // Bound to the window rather than to the handle, so a fast drag that outruns
  // the pointer does not "let go" the moment the cursor leaves the 6px strip.
  // Pointer capture would also work; a window listener additionally survives
  // the handle re-rendering underneath the gesture.
  useEffect(() => {
    if (!dragging) return;

    const onMove = (event: PointerEvent) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || box.width === 0) return;

      const fromRight = box.right - event.clientX;
      // Snap shut near either end. Without this the last few pixels of the drag
      // leave a two-percent pane that is not a pane, just a scar down the edge.
      if (fromRight < SNAP_PX) return setPercent(0);
      if (fromRight > box.width - SNAP_PX) return setPercent(100);

      setPercent((fromRight / box.width) * 100);
    };

    const onUp = () => setDragging(false);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    // The canvas and the editor both contain selectable content, and a drag
    // across either of them would otherwise highlight text the whole way.
    const previousSelect = document.body.style.userSelect;
    const previousCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = previousSelect;
      document.body.style.cursor = previousCursor;
    };
  }, [dragging, containerRef, setPercent, setDragging]);

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDoubleClick={reset}
      // Keyboard users get the same range. Arrow keys nudge, Home and End go to
      // the extremes — the two positions that are worth reaching in one press.
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 2;
        if (event.key === 'ArrowLeft') setPercent(percent + step);
        else if (event.key === 'ArrowRight') setPercent(percent - step);
        else if (event.key === 'Home') setPercent(100);
        else if (event.key === 'End') setPercent(0);
        else if (event.key === 'Enter') reset();
        else return;
        event.preventDefault();
      }}
      className={`group relative z-20 hidden w-1.5 shrink-0 cursor-col-resize touch-none lg:block ${
        dragging ? 'bg-neuron-violet/60' : 'bg-line/60 hover:bg-neuron-violet/40'
      } transition-colors`}
    >
      {/*
        A wider invisible target over the visible hairline. Six pixels is the
        right *look* for a divider and a poor target for a pointer; the
        Fitts's-law fix is to keep the look and widen the hit area.
      */}
      <span className="absolute inset-y-0 -left-2 -right-2" aria-hidden="true" />

      {/* A grip, visible only when it matters. */}
      <span
        className={`pointer-events-none absolute left-1/2 top-1/2 h-8 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-dim transition-opacity ${
          dragging ? 'opacity-90' : 'opacity-0 group-hover:opacity-60'
        }`}
        aria-hidden="true"
      />
    </div>
  );
}
