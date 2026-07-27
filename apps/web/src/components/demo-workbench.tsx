'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { CanvasEngine } from '@voynote/canvas';
import {
  accentForIndex,
  galaxyAt,
  nextGalaxyStyle,
  placeInGalaxy,
  suggestGalaxyPosition,
  uuid,
} from '@voynote/core';
import type { Edge, Galaxy, Note, Point } from '@voynote/core';

import { DEMO_CORE_SIZE, buildDemoBoard } from '~/lib/demo-data';

import { NeuralCanvas } from './neural-canvas';

/**
 * The public playground.
 *
 * Everything here runs entirely in the browser — no account, no network, no
 * persistence. That is the point: someone should be able to feel how the canvas
 * behaves before deciding whether to sign up, and the honest way to prove "it
 * never stutters" is to let them push it to 5 000 neurons themselves.
 */

export interface WorkbenchStrings {
  zoomIn: string;
  zoomOut: string;
  fit: string;
  physics: string;
  background: string;
  backgroundVoid: string;
  backgroundGrid: string;
  backgroundDots: string;
  backgroundNebula: string;
  neurons: string;
  hint: string;
  addNote: string;
  reset: string;
  newGalaxy: string;
  galaxyView: string;
  /** Carries `{count}`. */
  selectionTemplate: string;
  /** Carries `{visible}` and `{total}`. */
  drawnTemplate: string;
}

/**
 * Fill `{name}` placeholders.
 *
 * A four-line local copy of the i18n interpolator, so this client bundle does
 * not import `@voynote/i18n` — which would pull in all ten message catalogues
 * for the sake of one function.
 */
function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    vars[key] === undefined ? match : String(vars[key]),
  );
}

/**
 * Board sizes the slider steps through.
 *
 * The first stop is the curated board exactly as authored — that is the one
 * meant to be read. Everything above it pads with filler so the frame counter
 * has something to prove.
 */
const SIZES = [DEMO_CORE_SIZE, 500, 1500, 3000, 6000];

export function DemoWorkbench({ strings, ariaLabel }: { strings: WorkbenchStrings; ariaLabel: string }) {
  const [size, setSize] = useState(0);
  const [physics, setPhysics] = useState(false);
  const [background, setBackground] = useState<'void' | 'grid' | 'dots' | 'nebula'>('nebula');
  const [selection, setSelection] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  const [fps, setFps] = useState(0);
  const [visibleNodes, setVisibleNodes] = useState(0);

  const engine = useRef<CanvasEngine | null>(null);

  // Board data is regenerated only when the size changes, never on every
  // render — the canvas rebuilds its spatial index whenever this identity
  // changes, which is expensive at 6 000 notes.
  const initial = useMemo(() => buildDemoBoard(SIZES[size]!), [size]);
  const [notes, setNotes] = useState<Note[]>(initial.notes);
  const [edges, setEdges] = useState<Edge[]>(initial.edges);
  const [galaxies, setGalaxies] = useState<Galaxy[]>(initial.galaxies);

  useEffect(() => {
    setNotes(initial.notes);
    setEdges(initial.edges);
    setGalaxies(initial.galaxies);
    setSelection([]);

    // Open at the galaxy view. Two frames of delay, not one: the first hands
    // the data to the engine, the second lets it measure each galaxy from its
    // members before we frame them.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => engine.current?.fitToGalaxies(false));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [initial]);

  const options = useMemo(
    () => ({
      background,
      accentColor: '#7C5CFF',
      physicsEnabled: physics,
      snapToGrid: false,
      neuralActivity: true,
    }),
    [background, physics],
  );

  /* ---------------------------------------------------------------- */
  /* Frame counter                                                     */
  /* ---------------------------------------------------------------- */

  /**
   * Sampled once a second from the engine's own stats.
   *
   * Reading it more often would mean a React render per frame, which is exactly
   * the thing this architecture avoids — the number would then be measuring the
   * measurement.
   */
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let handle = 0;

    const tick = () => {
      frames++;
      const now = performance.now();
      if (now - last >= 1000) {
        setFps(Math.round((frames * 1000) / (now - last)));
        setVisibleNodes(engine.current?.renderStats.visibleNodes ?? 0);
        // Sampled rather than pushed. The engine reports the viewport when it
        // changes, but the initial programmatic framing happens in the same
        // frame the engine starts, and the readout could latch at its default
        // of 100%. Reading it once a second is cheap and cannot get stuck.
        setZoom(engine.current?.viewport.zoom ?? 1);
        frames = 0;
        last = now;
      }
      handle = requestAnimationFrame(tick);
    };

    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Editing                                                           */
  /* ---------------------------------------------------------------- */

  const handleNodeMove = useCallback((moves: Array<{ id: string; x: number; y: number }>) => {
    // The engine already moved the nodes it renders; this keeps React's copy in
    // step so a later data change does not snap them back.
    setNotes((current) => {
      const byId = new Map(moves.map((m) => [m.id, m]));
      return current.map((note) => {
        const move = byId.get(note.id);
        return move ? { ...note, x: move.x, y: move.y } : note;
      });
    });
  }, []);

  const handleEdgeCreate = useCallback((sourceId: string, targetId: string) => {
    setEdges((current) => {
      const exists = current.some(
        (e) => !e.deletedAt && e.sourceId === sourceId && e.targetId === targetId,
      );
      if (exists) return current;

      const template = current[0];
      if (!template) return current;

      return [
        ...current,
        {
          ...template,
          id: uuid(),
          sourceId,
          targetId,
          kind: 'arrow',
          label: '',
          color: '#7C5CFF',
          weight: 1,
          animated: false,
        },
      ];
    });
  }, []);

  const addNoteAt = useCallback(
    (world: Point) => {
      // A note created inside a galaxy joins it. Leaving it unassigned would
      // mean it vanishes the moment you zoom out, since the galaxy view only
      // shows what belongs somewhere.
      const host = galaxyAt(world, galaxies);

      setNotes((current) => {
        const template = current[0];
        if (!template) return current;
        return [
          ...current,
          {
            ...template,
            id: uuid(),
            title: 'New neuron',
            contentText: '',
            x: world.x - 125,
            y: world.y - 70,
            width: 250,
            height: 140,
            isPinned: false,
            tags: [],
            galaxyId: host?.id ?? null,
            style: {
              ...template.style,
              shape: 'capsule',
              color: host?.color ?? accentForIndex(current.length),
              intensity: 1,
            },
          },
        ];
      });
    },
    [galaxies],
  );

  const handleGalaxyChange = useCallback(
    (moves: Array<{ noteId: string; galaxyId: string | null; x: number; y: number }>) => {
      setNotes((current) => {
        const byId = new Map(moves.map((move) => [move.noteId, move]));
        return current.map((note) => {
          const move = byId.get(note.id);
          return move ? { ...note, galaxyId: move.galaxyId, x: move.x, y: move.y } : note;
        });
      });
    },
    [],
  );

  /**
   * Create a galaxy and move the current selection into it.
   *
   * Creating an empty galaxy would be a region with nothing in it, which the
   * engine would measure as a minimum-radius circle floating in space. Seeding
   * it from the selection means a new galaxy is immediately meaningful — and
   * with nothing selected it lands empty but positioned, ready to receive
   * notes by drag.
   */
  const addGalaxy = useCallback(() => {
    const style = nextGalaxyStyle(galaxies.length);
    const position = suggestGalaxyPosition(galaxies);
    const id = uuid();
    const boardId = notes[0]?.boardId ?? uuid();

    const galaxy: Galaxy = {
      id,
      boardId,
      name: `${strings.newGalaxy} ${galaxies.length + 1}`,
      color: style.color,
      icon: style.icon,
      shape: style.shape,
      x: position.x,
      y: position.y,
      radius: 380,
      rotation: galaxies.length * 0.7,
      isCollapsed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      rev: 1,
    };

    setGalaxies((current) => [...current, galaxy]);

    if (selection.length > 0) {
      const chosen = new Set(selection);
      setNotes((current) =>
        current.map((note, index) => {
          if (!chosen.has(note.id)) return note;
          const spot = placeInGalaxy(galaxy, index % Math.max(1, selection.length), note);
          return { ...note, galaxyId: id, x: spot.x, y: spot.y };
        }),
      );
    }

    requestAnimationFrame(() => engine.current?.zoomToGalaxy(id, true));
  }, [galaxies, notes, selection, strings.newGalaxy]);

  const reset = useCallback(() => {
    const fresh = buildDemoBoard(SIZES[size]!);
    setNotes(fresh.notes);
    setEdges(fresh.edges);
    setGalaxies(fresh.galaxies);
    setSelection([]);
    requestAnimationFrame(() => engine.current?.fitToGalaxies(true));
  }, [size]);

  const backgrounds = [
    { value: 'nebula', label: strings.backgroundNebula },
    { value: 'void', label: strings.backgroundVoid },
    { value: 'grid', label: strings.backgroundGrid },
    { value: 'dots', label: strings.backgroundDots },
  ] as const;

  return (
    <div className="relative h-[calc(100dvh-4rem)] w-full overflow-hidden bg-void">
      <NeuralCanvas
        notes={notes}
        edges={edges}
        galaxies={galaxies}
        options={options}
        className="h-full w-full"
        ariaLabel={ariaLabel}
        engineRef={(instance) => {
          engine.current = instance;
        }}
        onSelectionChange={setSelection}
        onNodeMove={handleNodeMove}
        onEdgeCreate={handleEdgeCreate}
        onCanvasDoubleClick={addNoteAt}
        onZoomChange={setZoom}
        onGalaxyChange={handleGalaxyChange}
      />

      {/* ------------------------------------------------------------ */}
      {/* Toolbar                                                       */}
      {/* ------------------------------------------------------------ */}
      <div className="glass pointer-events-auto absolute left-1/2 bottom-5 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-1 overflow-x-auto rounded-2xl px-2 py-1.5 shadow-2xl">
        <IconButton label={strings.zoomOut} onClick={() => engine.current?.viewport.zoomBy(0.75)}>
          <path d="M5 10h10" />
        </IconButton>

        <span className="min-w-[3.4rem] text-center font-mono text-xs tabular-nums text-ink-dim">
          {Math.round(zoom * 100)}%
        </span>

        <IconButton label={strings.zoomIn} onClick={() => engine.current?.viewport.zoomBy(1.33)}>
          <path d="M10 5v10M5 10h10" />
        </IconButton>

        <Divider />

        <IconButton label={strings.fit} onClick={() => engine.current?.fitToContent(true)}>
          <path d="M4 7V4h3M16 7V4h-3M4 13v3h3M16 13v3h-3" />
        </IconButton>

        <IconButton
          label={strings.galaxyView}
          onClick={() => engine.current?.fitToGalaxies(true)}
        >
          <ellipse cx="10" cy="10" rx="7" ry="3.4" />
          <circle cx="10" cy="10" r="1.6" />
        </IconButton>

        <IconButton label={strings.newGalaxy} onClick={addGalaxy}>
          <ellipse cx="8.5" cy="11" rx="5.5" ry="2.8" />
          <path d="M15 4v5M12.5 6.5h5" />
        </IconButton>

        <button
          type="button"
          onClick={() => setPhysics((value) => !value)}
          aria-pressed={physics}
          className={`rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
            physics
              ? 'bg-neuron-violet/20 text-neuron-violet'
              : 'text-ink-dim hover:bg-overlay hover:text-ink'
          }`}
        >
          {strings.physics}
        </button>

        <Divider />

        <label className="flex items-center gap-2 px-1.5">
          <span className="sr-only">{strings.background}</span>
          <select
            value={background}
            onChange={(event) => setBackground(event.target.value as typeof background)}
            className="cursor-pointer rounded-lg bg-transparent py-1.5 text-xs text-ink-soft focus:outline-none"
          >
            {backgrounds.map((option) => (
              <option key={option.value} value={option.value} className="bg-overlay text-ink">
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <Divider />

        <label className="flex items-center gap-2 px-1.5">
          <span className="whitespace-nowrap text-xs text-ink-dim">
            {SIZES[size]!.toLocaleString()} {strings.neurons}
          </span>
          <input
            type="range"
            min={0}
            max={SIZES.length - 1}
            step={1}
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
            className="w-20 accent-[var(--color-neuron-violet)]"
            aria-label={strings.neurons}
          />
        </label>

        <Divider />

        <button
          type="button"
          onClick={reset}
          className="rounded-xl px-3 py-2 text-xs font-medium text-ink-dim transition-colors hover:bg-overlay hover:text-ink"
        >
          {strings.reset}
        </button>
      </div>

      {/* ------------------------------------------------------------ */}
      {/* Stats                                                         */}
      {/* ------------------------------------------------------------ */}
      <div className="glass pointer-events-none absolute right-4 top-4 rounded-xl px-3 py-2 font-mono text-[11px] leading-relaxed text-ink-dim">
        <div>
          <span className={fps >= 55 ? 'text-ok' : fps >= 30 ? 'text-warn' : 'text-danger'}>
            {fps}
          </span>{' '}
          fps
        </div>
        <div>
          {fill(strings.drawnTemplate, {
            visible: visibleNodes.toLocaleString(),
            total: notes.length.toLocaleString(),
          })}
        </div>
        {selection.length > 0 ? (
          <div className="text-neuron-violet">
            {fill(strings.selectionTemplate, { count: selection.length })}
          </div>
        ) : null}
      </div>

      {/* ------------------------------------------------------------ */}
      {/* Hint                                                          */}
      {/* ------------------------------------------------------------ */}
      <p className="pointer-events-none absolute left-4 top-4 max-w-[26ch] text-xs leading-relaxed text-ink-dim">
        {strings.hint}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toolbar atoms                                                       */
/* ------------------------------------------------------------------ */

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="rounded-xl p-2 text-ink-soft transition-colors hover:bg-overlay hover:text-ink"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
        <g
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {children}
        </g>
      </svg>
    </button>
  );
}

function Divider() {
  return <span className="mx-0.5 h-5 w-px bg-line" aria-hidden="true" />;
}
