'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { CanvasEngine, type EngineOptions } from '@voynote/canvas';
import type { Edge, Galaxy, HitTarget, Note, Point } from '@voynote/core';

import { useTheme } from './theme-provider';

/**
 * React wrapper around `CanvasEngine`.
 *
 * The engine owns all mutable state and the render loop; React owns nothing
 * that changes per frame. That separation is deliberate — routing pointer moves
 * or node positions through `useState` would re-render the tree sixty times a
 * second and make a smooth canvas impossible.
 *
 * React's only jobs here are: mount the canvas, feed data in when it changes,
 * and surface the handful of events (selection, viewport) that the surrounding
 * UI genuinely needs.
 */

export interface NeuralCanvasProps {
  notes: Note[];
  edges: Edge[];
  galaxies?: Galaxy[];
  options?: EngineOptions;
  className?: string;
  ariaLabel?: string;
  onSelectionChange?: (ids: string[]) => void;
  onNodeMove?: (moves: Array<{ id: string; x: number; y: number }>) => void;
  onEdgeCreate?: (sourceId: string, targetId: string) => void;
  onNodeOpen?: (id: string) => void;
  onCanvasDoubleClick?: (world: Point) => void;
  onZoomChange?: (zoom: number) => void;
  onGalaxyChange?: (
    moves: Array<{ noteId: string; galaxyId: string | null; x: number; y: number }>,
  ) => void;
  onGalaxyOpen?: (galaxyId: string) => void;
  onGalaxyMove?: (galaxyId: string, x: number, y: number) => void;
  /** The pointer moved onto or off a star. Drives the panel's highlight. */
  onHoverChange?: (id: string | null) => void;
  /** A star was clicked, opening (or closing) its single card. */
  onNodeActivate?: (id: string | null) => void;
  /** Notes were dropped into Gargantua. */
  onNotesDestroyed?: (ids: string[]) => void;
  /** A galaxy was dropped into Gargantua. */
  onGalaxyDestroyed?: (galaxyId: string) => void;
  /** Right click, resolved to whatever sits under the pointer. */
  onContextMenu?: (target: HitTarget, screen: Point) => void;
  /** Receives the engine so a parent toolbar can drive zoom/fit. */
  engineRef?: (engine: CanvasEngine | null) => void;
}

export function NeuralCanvas({
  notes,
  edges,
  galaxies,
  options,
  className,
  ariaLabel,
  onSelectionChange,
  onNodeMove,
  onEdgeCreate,
  onNodeOpen,
  onCanvasDoubleClick,
  onZoomChange,
  onGalaxyChange,
  onGalaxyOpen,
  onGalaxyMove,
  onHoverChange,
  onNodeActivate,
  onNotesDestroyed,
  onGalaxyDestroyed,
  onContextMenu,
  engineRef,
}: NeuralCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engine = useRef<CanvasEngine | null>(null);
  const [ready, setReady] = useState(false);
  /** Grab cursor while the pointer is over Gargantua — see `onGargantuaHover`. */
  const [overHole, setOverHole] = useState(false);

  // Callbacks live in a ref so changing a handler does not tear down and
  // rebuild the engine — which would lose the viewport and the selection.
  const handlers = useRef({
    onSelectionChange,
    onNodeMove,
    onEdgeCreate,
    onNodeOpen,
    onCanvasDoubleClick,
    onZoomChange,
    onGalaxyChange,
    onGalaxyOpen,
    onGalaxyMove,
    onHoverChange,
    onNodeActivate,
    onNotesDestroyed,
    onGalaxyDestroyed,
    onContextMenu,
  });
  handlers.current = {
    onSelectionChange,
    onNodeMove,
    onEdgeCreate,
    onNodeOpen,
    onCanvasDoubleClick,
    onZoomChange,
    onGalaxyChange,
    onGalaxyOpen,
    onGalaxyMove,
    onHoverChange,
    onNodeActivate,
    onNotesDestroyed,
    onGalaxyDestroyed,
    onContextMenu,
  };

  /* ---------------------------------------------------------------- */
  /* Engine lifecycle                                                  */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const instance = new CanvasEngine(
      canvas,
      // Square unless a height is asked for. The glow and star caches only ever
      // want squares; the body textures are equirectangular and want 2:1.
      (width, height) => {
        const surface = document.createElement('canvas');
        surface.width = width;
        surface.height = height ?? width;
        return surface;
      },
      {
        onSelectionChange: (ids) => handlers.current.onSelectionChange?.(ids),
        onNodeMove: (moves) => handlers.current.onNodeMove?.(moves),
        onEdgeCreate: (source, target) => handlers.current.onEdgeCreate?.(source, target),
        onNodeDoubleClick: (id) => handlers.current.onNodeOpen?.(id),
        onCanvasDoubleClick: (world) => handlers.current.onCanvasDoubleClick?.(world),
        onViewportChange: (viewport) => handlers.current.onZoomChange?.(viewport.zoom),
        onGalaxyChange: (moves) => handlers.current.onGalaxyChange?.(moves),
        onGalaxyOpen: (galaxyId) => handlers.current.onGalaxyOpen?.(galaxyId),
        onGalaxyMove: (galaxyId, x, y) => handlers.current.onGalaxyMove?.(galaxyId, x, y),
        onHoverChange: (id) => handlers.current.onHoverChange?.(id),
        onNodeActivate: (id) => handlers.current.onNodeActivate?.(id),
        onNotesDestroyed: (ids) => handlers.current.onNotesDestroyed?.(ids),
        onGalaxyDestroyed: (id) => handlers.current.onGalaxyDestroyed?.(id),
        onContextMenu: (target, screen) => handlers.current.onContextMenu?.(target, screen),
        onGargantuaHover: setOverHole,
      },
    );

    engine.current = instance;
    engineRef?.(instance);

    const applySize = () => {
      const rect = canvas.getBoundingClientRect();
      instance.resize(rect.width, rect.height, window.devicePixelRatio || 1);
    };

    applySize();
    instance.start();
    setReady(true);

    const observer = new ResizeObserver(applySize);
    observer.observe(canvas);

    // The OS setting can change while the tab is open; honour it live rather
    // than only at mount.
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const applyMotion = () => instance.setOptions({ reduceMotion: motionQuery.matches });
    applyMotion();
    motionQuery.addEventListener('change', applyMotion);

    return () => {
      observer.disconnect();
      motionQuery.removeEventListener('change', applyMotion);
      instance.dispose();
      engine.current = null;
      engineRef?.(null);
      setReady(false);
    };
    // Mount-only: the engine is imperative and updates through its own methods.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------------------------------------------------------- */
  /* Data & options                                                    */
  /* ---------------------------------------------------------------- */

  /*
   * Notes and galaxies are fed in through two separate effects, deliberately.
   *
   * Combined, every note edit also re-applied the whole galaxy set — and
   * `setData` already re-measures galaxies from their members, so each edit
   * paid for that work twice. Split, a note change runs only `setData` (which
   * fast-paths a text-only edit to a linear patch) and a galaxy change runs
   * only `setGalaxies`.
   *
   * Order is guaranteed on mount: effects fire in declaration order, so the
   * notes exist before anything tries to measure a galaxy from them.
   */
  useEffect(() => {
    if (ready) engine.current?.setData(notes, edges);
  }, [ready, notes, edges]);

  useEffect(() => {
    if (ready && galaxies) engine.current?.setGalaxies(galaxies);
  }, [ready, galaxies]);

  useEffect(() => {
    if (ready && options) engine.current?.setOptions(options);
  }, [ready, options]);

  // The canvas paints itself, so it cannot inherit the theme through CSS the
  // way the rest of the page does — it has to be told.
  const { resolved } = useTheme();
  useEffect(() => {
    if (ready) engine.current?.setOptions({ theme: resolved });
  }, [ready, resolved]);

  /* ---------------------------------------------------------------- */
  /* Pointer plumbing                                                  */
  /* ---------------------------------------------------------------- */

  const toLocal = useCallback((event: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      // Capture so a drag that leaves the canvas still delivers move/up.
      event.currentTarget.setPointerCapture(event.pointerId);
      engine.current?.onPointerDown(toLocal(event), {
        shift: event.shiftKey,
        meta: event.metaKey || event.ctrlKey,
        button: event.button,
      });
    },
    [toLocal],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      engine.current?.onPointerMove(toLocal(event));
    },
    [toLocal],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      engine.current?.onPointerUp(toLocal(event));
    },
    [toLocal],
  );

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      // Suppress the browser menu: on a canvas it offers nothing but "save
      // image as", and it would cover ours.
      event.preventDefault();
      engine.current?.onContextMenu(toLocal(event));
    },
    [toLocal],
  );

  const handleDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      engine.current?.onDoubleClick(toLocal(event));
    },
    [toLocal],
  );

  /**
   * Wheel handling has to be a native non-passive listener.
   *
   * React attaches wheel handlers as passive, so `preventDefault()` inside one
   * is ignored — and without it, a pinch-zoom on a trackpad zooms the whole
   * page instead of the canvas.
   */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      engine.current?.onWheel(
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        event.deltaX,
        event.deltaY,
        event.deltaMode,
        event.ctrlKey,
      );
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [ready]);

  /* ---------------------------------------------------------------- */
  /* Keyboard                                                          */
  /* ---------------------------------------------------------------- */

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLCanvasElement>) => {
    const instance = engine.current;
    if (!instance) return;

    const step = event.shiftKey ? 240 : 60;

    switch (event.key) {
      case 'ArrowLeft':
        instance.viewport.panBy(step, 0);
        break;
      case 'ArrowRight':
        instance.viewport.panBy(-step, 0);
        break;
      case 'ArrowUp':
        instance.viewport.panBy(0, step);
        break;
      case 'ArrowDown':
        instance.viewport.panBy(0, -step);
        break;
      case '+':
      case '=':
        instance.viewport.zoomBy(1.25);
        break;
      case '-':
      case '_':
        instance.viewport.zoomBy(0.8);
        break;
      case '0':
        instance.fitToContent();
        break;
      case 'Escape':
        instance.setSelection([]);
        return;
      default:
        return;
    }

    event.preventDefault();
    instance.invalidate();
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      // Focusable and labelled: the canvas is the application, so it has to be
      // reachable and describable without a mouse.
      tabIndex={0}
      role="application"
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDown}
      style={{ touchAction: 'none', cursor: overHole ? 'move' : 'grab' }}
    />
  );
}
