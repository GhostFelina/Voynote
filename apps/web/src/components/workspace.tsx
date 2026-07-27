'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { CanvasEngine } from '@voynote/canvas';
import {
  galaxyAt,
  nextGalaxyStyle,
  placeInGalaxy,
  stellarForId,
  suggestGalaxyPosition,
  uuid,
} from '@voynote/core';
import type { Edge, Galaxy, Note, Point } from '@voynote/core';

import { buildDemoBoard } from '~/lib/demo-data';

import { NeuralCanvas } from './neural-canvas';
import { NotePanel, type NotePanelStrings } from './note-panel';

/**
 * The workspace: canvas on the left, notes on the right.
 *
 * The split is 75/25 and fixed. It is not a resizable pane, because the two
 * sides are not competing for the same job — the canvas answers *where a
 * thought sits and what it touches*, the panel answers *what it says*. A
 * quarter is enough for comfortable prose at this type size, and three
 * quarters is enough for the graph to still read as a graph. Letting people
 * drag it mostly produces layouts where one side is useless.
 *
 * Below `lg` the split collapses: on a phone the canvas is the whole screen
 * and the panel slides over it, because 25% of 390px is not a text editor.
 *
 * ### Where the state lives
 *
 * Here, in React — and *only* here. The engine holds its own copy for
 * rendering and mutates it directly while you drag, then reports back. That
 * duplication is deliberate: routing sixty pointer events a second through
 * `useState` would re-render this tree sixty times a second and no amount of
 * memoisation would save it.
 */

export interface WorkspaceStrings extends NotePanelStrings {
  canvasLabel: string;
  zoomIn: string;
  zoomOut: string;
  fit: string;
  galaxyView: string;
  /** Carries `{visible}` and `{total}`. */
  drawnTemplate: string;
}

export function Workspace({ strings }: { strings: WorkspaceStrings }) {
  const engine = useRef<CanvasEngine | null>(null);

  const initial = useMemo(() => buildDemoBoard(), []);
  const [notes, setNotes] = useState<Note[]>(initial.notes);
  const [edges, setEdges] = useState<Edge[]>(initial.edges);
  const [galaxies, setGalaxies] = useState<Galaxy[]>(initial.galaxies);

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedGalaxyId, setSelectedGalaxyId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);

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
    let handle = 0;
    let attempts = 0;

    // `Viewport.fit` returns early when the canvas has no size yet, and the
    // canvas usually has no size on the frame the engine is created. Retry
    // until it has measured, then frame once.
    const attempt = () => {
      const instance = engine.current;
      attempts++;
      if (instance && instance.viewport.width > 0) {
        instance.fitToGalaxies(false);
        return;
      }
      if (attempts < 120) handle = requestAnimationFrame(attempt);
    };

    handle = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(handle);
  }, []);

  // Sampled rather than pushed: the initial programmatic framing lands in the
  // same frame the engine starts, and a pushed readout can latch at its default.
  useEffect(() => {
    const id = window.setInterval(() => {
      setZoom(engine.current?.viewport.zoom ?? 1);
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Creating                                                          */
  /* ---------------------------------------------------------------- */

  /**
   * Make a note.
   *
   * Placed inside the given galaxy if there is one, otherwise at the centre of
   * the current view — never at a fixed world origin, which on a large board
   * puts it somewhere you are not looking.
   */
  const createNote = useCallback(
    (galaxyId: string | null, at?: Point) => {
      const id = uuid();
      const galaxy = galaxyId ? galaxies.find((g) => g.id === galaxyId) : null;
      const template = notes[0];
      if (!template) return;

      const size = { width: 250, height: 140 };
      let position: Point;

      if (galaxy) {
        const members = notes.filter((note) => note.galaxyId === galaxy.id).length;
        position = placeInGalaxy(galaxy, members, size);
      } else if (at) {
        position = { x: at.x - size.width / 2, y: at.y - size.height / 2 };
      } else {
        const viewport = engine.current?.viewport;
        const centre = viewport
          ? viewport.toWorld(viewport.width / 2, viewport.height / 2)
          : { x: 0, y: 0 };
        position = { x: centre.x - size.width / 2, y: centre.y - size.height / 2 };
      }

      const note: Note = {
        ...template,
        id,
        title: '',
        contentText: '',
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        isPinned: false,
        tags: [],
        galaxyId: galaxy?.id ?? null,
        style: {
          ...template.style,
          shape: 'capsule',
          color: galaxy?.color ?? template.style.color,
          glow: stellarForId(id),
          intensity: 1,
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setNotes((current) => [...current, note]);
      setSelectedNoteId(id);
      setPanelOpen(true);

      // Announce it on the canvas so you can see where it landed. On a board
      // of a hundred points, a note that simply exists on the next frame is
      // indistinguishable from one that was always there.
      requestAnimationFrame(() => engine.current?.announceBirth(id));
    },
    [galaxies, notes],
  );

  /**
   * Make a galaxy.
   *
   * Placed on an expanding ring around the existing ones, so a new region
   * never lands on top of an old one and the board grows outward in a way that
   * still frames sensibly.
   */
  const createGalaxy = useCallback(() => {
    const style = nextGalaxyStyle(galaxies.length);
    const position = suggestGalaxyPosition(galaxies);
    const id = uuid();

    const galaxy: Galaxy = {
      id,
      boardId: notes[0]?.boardId ?? uuid(),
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
    setSelectedGalaxyId(id);
    setSelectedNoteId(null);
    setPanelOpen(true);

    requestAnimationFrame(() => {
      engine.current?.announceBirth(id);
      engine.current?.zoomToGalaxy(id, true);
    });
  }, [galaxies, notes, strings.newGalaxy]);

  /* ---------------------------------------------------------------- */
  /* Editing                                                           */
  /* ---------------------------------------------------------------- */

  const changeNote = useCallback(
    (id: string, patch: { title?: string; contentText?: string }) => {
      setNotes((current) =>
        current.map((note) =>
          note.id === id
            ? { ...note, ...patch, updatedAt: new Date().toISOString(), rev: note.rev + 1 }
            : note,
        ),
      );
    },
    [],
  );

  const deleteNote = useCallback((id: string) => {
    // Soft delete, matching the database. The 30-day restore window in the
    // product is only real if the client deletes the same way the server does.
    setNotes((current) =>
      current.map((note) =>
        note.id === id ? { ...note, deletedAt: new Date().toISOString() } : note,
      ),
    );
    setEdges((current) =>
      current.map((edge) =>
        edge.sourceId === id || edge.targetId === id
          ? { ...edge, deletedAt: new Date().toISOString() }
          : edge,
      ),
    );
    setSelectedNoteId(null);
  }, []);

  const handleNodeMove = useCallback((moves: Array<{ id: string; x: number; y: number }>) => {
    setNotes((current) => {
      const byId = new Map(moves.map((move) => [move.id, move]));
      return current.map((note) => {
        const move = byId.get(note.id);
        return move ? { ...note, x: move.x, y: move.y } : note;
      });
    });
  }, []);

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

  const handleEdgeCreate = useCallback((sourceId: string, targetId: string) => {
    setEdges((current) => {
      if (current.some((e) => !e.deletedAt && e.sourceId === sourceId && e.targetId === targetId)) {
        return current;
      }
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

  const handleCanvasDoubleClick = useCallback(
    (world: Point) => {
      createNote(galaxyAt(world, galaxies)?.id ?? null, world);
    },
    [createGalaxy, createNote, galaxies],
  );

  const handleSelectionChange = useCallback((ids: string[]) => {
    setSelectedNoteId(ids[0] ?? null);
    if (ids.length > 0) setPanelOpen(true);
  }, []);

  // Selecting a note in the panel should move the camera to it, otherwise the
  // two halves of the screen are showing unrelated things.
  const selectNote = useCallback((id: string | null) => {
    setSelectedNoteId(id);
    if (id) {
      engine.current?.setSelection([id]);
      engine.current?.focusNode(id, true);
    } else {
      engine.current?.setSelection([]);
    }
  }, []);

  const selectGalaxy = useCallback((id: string | null) => {
    setSelectedGalaxyId(id);
    setSelectedNoteId(null);
    if (id) engine.current?.zoomToGalaxy(id, true);
    else engine.current?.fitToGalaxies(true);
  }, []);

  const liveNotes = useMemo(() => notes.filter((note) => !note.deletedAt), [notes]);

  return (
    <div className="flex h-[calc(100dvh-4rem)] w-full overflow-hidden bg-void">
      {/* ------------------------------------------------------------ */}
      {/* Canvas — three quarters                                       */}
      {/* ------------------------------------------------------------ */}
      <div className="relative min-w-0 flex-1">
        <NeuralCanvas
          notes={liveNotes}
          edges={edges}
          galaxies={galaxies}
          options={options}
          className="h-full w-full"
          ariaLabel={strings.canvasLabel}
          engineRef={(instance) => {
            engine.current = instance;
          }}
          onSelectionChange={handleSelectionChange}
          onNodeMove={handleNodeMove}
          onEdgeCreate={handleEdgeCreate}
          onNodeOpen={selectNote}
          onCanvasDoubleClick={handleCanvasDoubleClick}
          onGalaxyChange={handleGalaxyChange}
          onGalaxyOpen={(id) => setSelectedGalaxyId(id)}
        />

        {/* Camera controls, bottom left so they never sit under the panel. */}
        <div className="glass absolute bottom-4 left-4 flex items-center gap-0.5 rounded-xl px-1.5 py-1">
          <IconButton label={strings.zoomOut} onClick={() => engine.current?.viewport.zoomBy(0.75)}>
            <path d="M5 10h10" />
          </IconButton>
          <span className="min-w-[3rem] text-center font-mono text-[11px] tabular-nums text-ink-dim">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton label={strings.zoomIn} onClick={() => engine.current?.viewport.zoomBy(1.33)}>
            <path d="M10 5v10M5 10h10" />
          </IconButton>
          <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />
          <IconButton label={strings.galaxyView} onClick={() => engine.current?.fitToGalaxies(true)}>
            <ellipse cx="10" cy="10" rx="7" ry="3.4" />
            <circle cx="10" cy="10" r="1.6" />
          </IconButton>
        </div>

        <p className="pointer-events-none absolute bottom-4 right-4 font-mono text-[11px] text-ink-dim">
          {strings.drawnTemplate
            .replace('{visible}', String(liveNotes.length))
            .replace('{total}', String(liveNotes.length))}
        </p>

        {/* On a phone the panel is hidden until asked for; 25% of 390px is not
            a text editor. */}
        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          className="glass absolute right-4 top-4 rounded-full px-4 py-2 text-[13px] font-medium text-ink lg:hidden"
        >
          {strings.notes}
        </button>
      </div>

      {/* ------------------------------------------------------------ */}
      {/* Panel — one quarter                                           */}
      {/* ------------------------------------------------------------ */}
      <div
        className={`fixed inset-y-0 right-0 z-40 w-[min(88vw,26rem)] transition-transform duration-300 ease-out lg:static lg:z-auto lg:w-[25%] lg:min-w-[20rem] lg:max-w-[30rem] lg:translate-x-0 ${
          panelOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <NotePanel
          strings={strings}
          notes={notes}
          galaxies={galaxies}
          selectedNoteId={selectedNoteId}
          selectedGalaxyId={selectedGalaxyId}
          onSelectNote={selectNote}
          onSelectGalaxy={selectGalaxy}
          onChangeNote={changeNote}
          onCreateNote={createNote}
          onCreateGalaxy={createGalaxy}
          onDeleteNote={deleteNote}
        />
      </div>

      {/* Scrim behind the sliding panel on small screens. */}
      {panelOpen ? (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setPanelOpen(false)}
          className="fixed inset-0 z-30 bg-void/60 lg:hidden"
        />
      ) : null}
    </div>
  );
}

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
      className="rounded-lg p-1.5 text-ink-soft transition-colors hover:bg-overlay hover:text-ink"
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
