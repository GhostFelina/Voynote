'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { DEFAULT_GARGANTUA, type CanvasEngine } from '@voynote/canvas';
import { galaxyAt, placeInGalaxy, stellarForId, suggestGalaxyPosition, uuid } from '@voynote/core';
import type { Edge, Galaxy, HitTarget, Note, Point } from '@voynote/core';

import { usePersistentAppearance } from '~/lib/appearance';
import { buildDemoBoard } from '~/lib/demo-data';

import { CanvasControls, DEFAULT_FIELD, type CanvasControlStrings } from './canvas-controls';
import { ContextMenu, type MenuItem } from './context-menu';
import { CosmicReminderEvent } from './cosmic-reminder-event';
import { GalaxyCreator, type GalaxyCreatorStrings, type GalaxyDraft } from './galaxy-creator';
import { GargantuaLayerView } from './gargantua-layer';
import { NeuralCanvas } from './neural-canvas';
import {
  NoteCreationFlow,
  type CosmicEventKind,
  type NoteCreationDraft,
  type NoteCreationStrings,
} from './note-creation-flow';
import { NotePanel, type NotePanelStrings } from './note-panel';
import { SplitHandle, useSplit } from './split';

const BOARD_STORAGE_KEY = 'voynote.demo.board.v1';
const TRASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The workspace: canvas on the left, notes on the right.
 *
 * The split **starts** at 75/25 and moves anywhere the user puts it, including
 * all the way to either end. The default is unchanged and still defensible — a
 * quarter is comfortable prose at this type size, three quarters still reads as
 * a sky. What changed is the claim that the default should be the only option:
 * arranging a board wants the whole screen for the canvas, and writing the note
 * a world holds wants the whole screen for the text, and those are the same
 * person ten seconds apart. See `split.tsx`.
 *
 * Below `lg` the split collapses: on a phone the canvas is the whole screen
 * and the panel slides over it, because 25% of 390px is not a text editor.
 *
 * ### The two halves are one selection
 *
 * Hovering a star on the canvas highlights its row in the panel and scrolls it
 * into view; hovering a row lights the star. Choosing either raises a reticle
 * on the canvas and moves the camera. Neither side owns this — the state lives
 * here, and both sides are views of it. That is the whole reason this component
 * exists rather than the panel and the canvas talking to each other.
 *
 * ### Where the state lives
 *
 * Here, in React — and *only* here. The engine holds its own copy for
 * rendering and mutates it directly while you drag, then reports back. That
 * duplication is deliberate: routing sixty pointer events a second through
 * `useState` would re-render this tree sixty times a second and no amount of
 * memoisation would save it.
 */

export interface WorkspaceStrings
  extends NotePanelStrings, CanvasControlStrings, NoteCreationStrings, GalaxyCreatorStrings {
  canvasLabel: string;
  universeView: string;
  resizePanel: string;
  zoomIn: string;
  zoomOut: string;
  fit: string;
  galaxyView: string;
  trashHint: string;
  zoomTo: string;
  openNote: string;
  pin: string;
  unpin: string;
  delete: string;
  /** Carries `{visible}` and `{total}`. */
  drawnTemplate: string;
}

export function Workspace({ strings, locale }: { strings: WorkspaceStrings; locale: string }) {
  const engine = useRef<CanvasEngine | null>(null);
  /** The canvas's box on the page, so menu coordinates can leave the canvas. */
  const canvasHost = useRef<HTMLDivElement | null>(null);

  const initial = useMemo(() => buildDemoBoard(), []);
  const [notes, setNotes] = useState<Note[]>(initial.notes);
  const [edges, setEdges] = useState<Edge[]>(initial.edges);
  const [galaxies, setGalaxies] = useState<Galaxy[]>(initial.galaxies);
  const [boardHydrated, setBoardHydrated] = useState(false);

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedGalaxyId, setSelectedGalaxyId] = useState<string | null>(null);
  const [hoveredNoteId, setHoveredNoteId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; target: HitTarget } | null>(null);
  const [cosmicEvent, setCosmicEvent] = useState<{
    kind: CosmicEventKind;
    noteTitle: string;
  } | null>(null);

  /**
   * Which creation dialog is open, and where the thing will go.
   *
   * One piece of state for both, because they are mutually exclusive by
   * construction — you are either naming a region or choosing a world, never
   * both — and two independent booleans would permit a state that must not
   * exist.
   */
  const [creating, setCreating] = useState<
    { kind: 'note'; galaxyId: string | null; at?: Point } | { kind: 'galaxy' } | null
  >(null);

  const split = useSplit();

  // The public demo is local-first: positions, bodies, edits, pin state,
  // galaxies and soft-deletes survive reloads without pretending a backend is
  // connected. Deleted notes age out after the product's seven-day promise.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(BOARD_STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as {
          notes?: Note[];
          edges?: Edge[];
          galaxies?: Galaxy[];
        };
        const cutoff = Date.now() - TRASH_RETENTION_MS;
        if (Array.isArray(stored.notes)) {
          const retainedIds = new Set(
            stored.notes
              .filter((note) => !note.deletedAt || new Date(note.deletedAt).getTime() >= cutoff)
              .map((note) => note.id),
          );
          setNotes(stored.notes.filter((note) => retainedIds.has(note.id)));
          if (Array.isArray(stored.edges)) {
            setEdges(
              stored.edges.filter(
                (edge) => retainedIds.has(edge.sourceId) && retainedIds.has(edge.targetId),
              ),
            );
          }
        }
        if (Array.isArray(stored.galaxies)) {
          setGalaxies(
            stored.galaxies.filter(
              (galaxy) => !galaxy.deletedAt || new Date(galaxy.deletedAt).getTime() >= cutoff,
            ),
          );
        }
      }
    } catch {
      // Corrupt or denied storage should never stop the demo from opening.
    } finally {
      setBoardHydrated(true);
    }
  }, []);

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      const due = notes.find(
        (note) =>
          !note.deletedAt &&
          note.reminder &&
          !note.reminderState?.lastFiredAt &&
          new Date(note.reminder.dueAt).getTime() <= now,
      );
      if (!due?.reminder) return;
      const firedAt = new Date().toISOString();
      const eventTag = due.tags.find((tag) => tag.startsWith('cosmic:'))?.slice(7);
      const kind: CosmicEventKind =
        eventTag === 'galaxy-collision' || eventTag === 'supernova'
          ? eventTag
          : 'neutron-collision';
      setNotes((current) =>
        current.map((note) =>
          note.id === due.id
            ? {
                ...note,
                reminderState: {
                  fireCount: 1,
                  lastFiredAt: firedAt,
                  nextFireAt: null,
                  acknowledgedAt: null,
                  completedAt: null,
                  snoozedUntil: null,
                },
              }
            : note,
        ),
      );
      setCosmicEvent({ kind, noteTitle: due.title || strings.untitled });
    };
    check();
    const timer = window.setInterval(check, 1000);
    return () => window.clearInterval(timer);
  }, [notes, strings.untitled]);

  useEffect(() => {
    if (!boardHydrated) return;
    try {
      window.localStorage.setItem(BOARD_STORAGE_KEY, JSON.stringify({ notes, edges, galaxies }));
    } catch {
      // The session remains fully usable when storage is unavailable.
    }
  }, [boardHydrated, notes, edges, galaxies]);

  // How loud the field is drawn. Kept in state so the sliders re-render only
  // the options object, not the board — and kept in storage so a refresh does
  // not throw the grade away (see `lib/appearance`).
  const [field, patchField, resetField] = usePersistentAppearance('field', DEFAULT_FIELD);
  const [gargantua, patchGargantua, resetGargantua] = usePersistentAppearance(
    'gargantua',
    DEFAULT_GARGANTUA,
  );

  const options = useMemo(
    () => ({
      background: 'nebula' as const,
      accentColor: '#7C5CFF',
      physicsEnabled: false,
      snapToGrid: false,
      neuralActivity: true,
      glowStrength: field.glowStrength,
      // Connections remain part of the data model, but their light/line layer
      // is deliberately disabled until the next visual language is designed.
      linkStrength: 0,
      linkColor: field.linkColor,
      axonStrength: 0,
      skyDensity: field.skyDensity,
    }),
    [field.glowStrength, field.linkColor, field.skyDensity],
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
        // The whole universe, from as far out as it goes — galaxies, and the
        // hole past them. Opening on anything closer means the first thing you
        // see is a detail of a place you have not been shown yet.
        instance.fitToUniverse(false);
        return;
      }
      if (attempts < 120) handle = requestAnimationFrame(attempt);
    };

    handle = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(handle);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Creating                                                          */
  /* ---------------------------------------------------------------- */

  /**
   * Ask what the new note should be, then make it.
   *
   * Split into two steps because the choice has to happen *before* the note
   * exists: a body's surface is generated from the note's own id, so the picker
   * mints that id, previews with it, and hands it back. Creating first and
   * restyling afterwards would mean the world you chose and the world you got
   * were different worlds.
   */
  const requestNote = useCallback((galaxyId: string | null, at?: Point) => {
    setCreating({ kind: 'note', galaxyId, at });
  }, []);

  /**
   * Make a note.
   *
   * Placed inside the given galaxy if there is one, otherwise at the centre of
   * the current view — never at a fixed world origin, which on a large board
   * puts it somewhere you are not looking.
   */
  const createNote = useCallback(
    (draft: NoteCreationDraft, at?: Point) => {
      const galaxy = draft.galaxyId ? galaxies.find((g) => g.id === draft.galaxyId) : null;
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

      const now = new Date().toISOString();
      const note: Note = {
        ...template,
        id: draft.id,
        title: draft.title,
        contentText: draft.contentText,
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        isPinned: false,
        reminder: draft.reminderAt
          ? {
              mode: 'once',
              dueAt: draft.reminderAt,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              escalate: false,
            }
          : null,
        reminderState: draft.reminderAt
          ? {
              fireCount: 0,
              lastFiredAt: null,
              nextFireAt: draft.reminderAt,
              acknowledgedAt: null,
              completedAt: null,
              snoozedUntil: null,
            }
          : null,
        tags: draft.reminderAt ? [...draft.tags, `cosmic:${draft.cosmicEvent}`] : draft.tags,
        galaxyId: galaxy?.id ?? null,
        style: {
          ...template.style,
          body: draft.body,
          shape: 'capsule',
          color: galaxy?.color ?? template.style.color,
          glow: stellarForId(draft.id),
          intensity: 1,
        },
        createdAt: now,
        updatedAt: now,
      };

      setNotes((current) => [...current, note]);
      setSelectedNoteId(draft.id);
      setPanelOpen(true);
      setCreating(null);

      // Announce it on the canvas so you can watch it form. On a board of a
      // hundred points, a note that simply exists on the next frame is
      // indistinguishable from one that was always there.
      requestAnimationFrame(() => engine.current?.announceBirth(draft.id));
    },
    [galaxies, notes],
  );

  const requestGalaxy = useCallback(() => setCreating({ kind: 'galaxy' }), []);

  /**
   * Make a galaxy.
   *
   * Placed on an expanding ring around the existing ones, so a new region
   * never lands on top of an old one and the board grows outward in a way that
   * still frames sensibly.
   */
  const createGalaxy = useCallback(
    (draft: GalaxyDraft) => {
      const position = suggestGalaxyPosition(galaxies);
      const id = uuid();

      const galaxy: Galaxy = {
        id,
        boardId: notes[0]?.boardId ?? uuid(),
        name: draft.name,
        color: draft.color,
        // The icon is vestigial — nothing on the canvas draws it any more, the
        // shape and the core say what a region is. Kept because the record
        // still carries it and the panel still lists it.
        icon: '\u2726',
        shape: draft.shape,
        // Explicit, so it is a decision rather than a hash of the id.
        core: draft.core,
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
      setCreating(null);

      requestAnimationFrame(() => {
        engine.current?.announceBirth(id);
        engine.current?.zoomToGalaxy(id, true);
      });
    },
    [galaxies, notes],
  );

  /* ---------------------------------------------------------------- */
  /* Editing                                                           */
  /* ---------------------------------------------------------------- */

  const changeNote = useCallback(
    (id: string, patch: { title?: string; contentText?: string; isPinned?: boolean }) => {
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
    const at = new Date().toISOString();
    setNotes((current) =>
      current.map((note) => (note.id === id ? { ...note, deletedAt: at } : note)),
    );
    setEdges((current) =>
      current.map((edge) =>
        edge.sourceId === id || edge.targetId === id ? { ...edge, deletedAt: at } : edge,
      ),
    );
    setSelectedNoteId(null);
  }, []);

  /** Notes dropped into Gargantua. Same soft delete, reached a different way. */
  const destroyNotes = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const doomed = new Set(ids);
    const at = new Date().toISOString();

    setNotes((current) =>
      current.map((note) => (doomed.has(note.id) ? { ...note, deletedAt: at } : note)),
    );
    setEdges((current) =>
      current.map((edge) =>
        doomed.has(edge.sourceId) || doomed.has(edge.targetId) ? { ...edge, deletedAt: at } : edge,
      ),
    );
    setSelectedNoteId((current) => (current && doomed.has(current) ? null : current));
  }, []);

  /** Move a note into another galaxy from the panel, rather than by dragging. */
  const moveNote = useCallback(
    (noteId: string, galaxyId: string | null) => {
      setNotes((current) => {
        const galaxy = galaxyId ? galaxies.find((g) => g.id === galaxyId) : null;
        const members = galaxy
          ? current.filter((note) => note.galaxyId === galaxy.id && !note.deletedAt).length
          : 0;
        // Placed on the galaxy's ring rather than left at its old coordinates,
        // which would leave it visually inside the galaxy it just left.
        const position = galaxy
          ? placeInGalaxy(galaxy, members, { width: 250, height: 140 })
          : null;

        return current.map((note) =>
          note.id === noteId
            ? {
                ...note,
                galaxyId,
                ...(position ? { x: position.x, y: position.y } : {}),
                updatedAt: new Date().toISOString(),
                rev: note.rev + 1,
              }
            : note,
        );
      });

      requestAnimationFrame(() => engine.current?.setLocator(noteId));
    },
    [galaxies],
  );

  /**
   * Restyle a note.
   *
   * Deliberately does *not* bump `updatedAt`. Ageing answers "have you thought
   * about this lately", and picking a colour is not thinking about it — letting
   * a style tweak reset the star to white would make the whole decay signal
   * trivially falsifiable.
   */
  const styleNote = useCallback((id: string, patch: { color?: string; intensity?: number }) => {
    setNotes((current) =>
      current.map((note) =>
        note.id === id ? { ...note, style: { ...note.style, ...patch }, rev: note.rev + 1 } : note,
      ),
    );
  }, []);

  /** Pull a note back out of the hole. */
  const restoreNote = useCallback((id: string) => {
    setNotes((current) =>
      current.map((note) => (note.id === id ? { ...note, deletedAt: null } : note)),
    );
    setEdges((current) =>
      current.map((edge) =>
        edge.sourceId === id || edge.targetId === id ? { ...edge, deletedAt: null } : edge,
      ),
    );
  }, []);

  /**
   * Drop the swallowed notes for good.
   *
   * The only irreversible action in the product, which is why it lives behind
   * an explicit control in one place rather than being something a drag can do
   * by accident.
   */
  const emptyTrash = useCallback(() => {
    setNotes((current) => current.filter((note) => !note.deletedAt));
    setEdges((current) => current.filter((edge) => !edge.deletedAt));
    setGalaxies((current) => current.filter((galaxy) => !galaxy.deletedAt));
  }, []);

  const updateGalaxy = useCallback((id: string, patch: Partial<Galaxy>) => {
    setGalaxies((current) =>
      current.map((galaxy) =>
        galaxy.id === id
          ? { ...galaxy, ...patch, updatedAt: new Date().toISOString(), rev: galaxy.rev + 1 }
          : galaxy,
      ),
    );
  }, []);

  const deleteGalaxy = useCallback(
    (id: string) => {
      const at = new Date().toISOString();
      setGalaxies((current) =>
        current.map((galaxy) => (galaxy.id === id ? { ...galaxy, deletedAt: at } : galaxy)),
      );
      setNotes((current) =>
        current.map((note) =>
          note.galaxyId === id && !note.deletedAt ? { ...note, deletedAt: at } : note,
        ),
      );
      setEdges((current) => {
        const memberIds = new Set(
          notes.filter((note) => note.galaxyId === id && !note.deletedAt).map((note) => note.id),
        );
        return current.map((edge) =>
          memberIds.has(edge.sourceId) || memberIds.has(edge.targetId)
            ? { ...edge, deletedAt: at }
            : edge,
        );
      });
      setSelectedGalaxyId(null);
    },
    [notes],
  );

  const restoreGalaxy = useCallback(
    (id: string) => {
      const swallowedAt = galaxies.find((galaxy) => galaxy.id === id)?.deletedAt ?? null;
      if (!swallowedAt) return;
      const memberIds = new Set(
        notes
          .filter((note) => note.galaxyId === id && note.deletedAt === swallowedAt)
          .map((note) => note.id),
      );
      setGalaxies((current) =>
        current.map((galaxy) => (galaxy.id === id ? { ...galaxy, deletedAt: null } : galaxy)),
      );
      setNotes((current) =>
        current.map((note) =>
          note.galaxyId === id && note.deletedAt === swallowedAt
            ? { ...note, deletedAt: null }
            : note,
        ),
      );
      setEdges((current) =>
        current.map((edge) =>
          edge.deletedAt === swallowedAt &&
          (memberIds.has(edge.sourceId) || memberIds.has(edge.targetId))
            ? { ...edge, deletedAt: null }
            : edge,
        ),
      );
    },
    [galaxies, notes],
  );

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

  const handleGalaxyMove = useCallback(
    (galaxyId: string, x: number, y: number) => {
      // `isPinned` is what stops the next measurement dragging the galaxy back
      // to the centre of mass of its notes.
      updateGalaxy(galaxyId, { x, y, isPinned: true });
    },
    [updateGalaxy],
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
      requestNote(galaxyAt(world, galaxies)?.id ?? null, world);
    },
    [requestNote, galaxies],
  );

  const handleSelectionChange = useCallback((ids: string[]) => {
    setSelectedNoteId(ids[0] ?? null);
    if (ids.length > 0) setPanelOpen(true);
  }, []);

  /* ---------------------------------------------------------------- */
  /* Keeping the two halves in agreement                               */
  /* ---------------------------------------------------------------- */

  /** A star was clicked on the canvas: show it in the panel too. */
  const handleNodeActivate = useCallback((id: string | null) => {
    if (!id) return;
    setSelectedNoteId(id);
    setPanelOpen(true);
  }, []);

  /**
   * Hovering, in either direction.
   *
   * The engine reports pointer moves over stars; the panel reports pointer
   * moves over rows. Both land here, and both sides read the result — so the
   * highlight is always on the same object no matter which side caused it.
   */
  const handleHoverFromCanvas = useCallback((id: string | null) => {
    setHoveredNoteId(id);
  }, []);

  const handleHoverFromPanel = useCallback((id: string | null) => {
    setHoveredNoteId(id);
    engine.current?.setHovered(id);
  }, []);

  // Selecting a note in the panel moves the camera to it and raises a reticle,
  // otherwise the two halves of the screen are showing unrelated things.
  const selectNote = useCallback((id: string | null) => {
    setSelectedNoteId(id);
    if (id) {
      engine.current?.setSelection([id]);
      engine.current?.setLocator(id, true);
    } else {
      engine.current?.setSelection([]);
      engine.current?.setLocator(null);
    }
  }, []);

  const selectGalaxy = useCallback((id: string | null) => {
    setSelectedGalaxyId(id);
    setSelectedNoteId(null);
    if (id) {
      engine.current?.setLocator(id, true);
    } else {
      engine.current?.setLocator(null);
      engine.current?.fitToGalaxies(true);
    }
  }, []);

  /**
   * What the right-click menu offers, given what was clicked.
   *
   * Built per open rather than kept in state: the actions depend on the target,
   * and a stale list is worse than a rebuilt one that costs nothing.
   */
  const menuItems = useMemo((): MenuItem[] => {
    if (!menu) return [];

    if (menu.target.type === 'node') {
      const id = menu.target.id;
      const note = notes.find((candidate) => candidate.id === id);
      return [
        { id: 'open', label: strings.openNote, onSelect: () => selectNote(id) },
        {
          id: 'pin',
          label: note?.isPinned ? strings.unpin : strings.pin,
          onSelect: () => changeNote(id, { isPinned: !note?.isPinned }),
        },
        {
          id: 'move',
          label: strings.moveToGalaxy,
          onSelect: () => {
            setSelectedNoteId(id);
            setPanelOpen(true);
          },
        },
        // `deleteNote` is the *confirmation* string ("Delete this note?") and
        // reads as a question in a menu. A menu item is an imperative.
        { id: 'delete', label: strings.delete, danger: true, onSelect: () => deleteNote(id) },
      ];
    }

    if (menu.target.type === 'galaxy') {
      const id = menu.target.id;
      const galaxy = galaxies.find((candidate) => candidate.id === id);
      return [
        { id: 'open', label: strings.notes, onSelect: () => selectGalaxy(id) },
        {
          id: 'pin',
          label: galaxy?.isPinned ? strings.unpin : strings.pin,
          onSelect: () => updateGalaxy(id, { isPinned: !galaxy?.isPinned }),
        },
        {
          id: 'zoom',
          label: strings.zoomTo,
          onSelect: () => engine.current?.zoomToGalaxy(id, true),
        },
        { id: 'note', label: strings.newNote, onSelect: () => requestNote(id) },
        {
          id: 'delete',
          label: strings.deleteGalaxy,
          danger: true,
          onSelect: () => deleteGalaxy(id),
        },
      ];
    }

    return [
      { id: 'note', label: strings.newNote, onSelect: () => requestNote(null) },
      { id: 'galaxy', label: strings.newGalaxy, onSelect: requestGalaxy },
      {
        id: 'fit',
        label: strings.galaxyView,
        onSelect: () => engine.current?.fitToGalaxies(true),
      },
      {
        id: 'universe',
        label: strings.universeView,
        onSelect: () => engine.current?.fitToUniverse(true),
      },
    ];
  }, [
    menu,
    strings,
    selectNote,
    selectGalaxy,
    requestNote,
    requestGalaxy,
    deleteNote,
    deleteGalaxy,
    changeNote,
    updateGalaxy,
    notes,
    galaxies,
  ]);

  const liveNotes = useMemo(() => notes.filter((note) => !note.deletedAt), [notes]);
  const liveGalaxies = useMemo(() => galaxies.filter((galaxy) => !galaxy.deletedAt), [galaxies]);

  return (
    <div
      ref={split.containerRef}
      className="bg-void flex h-[calc(100dvh-4rem)] w-full overflow-hidden"
    >
      {/* ------------------------------------------------------------ */}
      {/* Canvas — everything the panel is not using                     */}
      {/* ------------------------------------------------------------ */}
      {/*
        Hidden outright rather than merely squeezed once the panel takes the
        whole width. A zero-width canvas still resizes, still renders, and still
        holds its WebGL context — so "the editor is full screen" would otherwise
        mean "the editor is full screen *and* a hidden board is repainting
        behind it".
      */}
      <div
        className={`relative min-w-0 flex-1 ${split.percent >= 100 ? 'hidden' : ''}`}
        ref={canvasHost}
      >
        <NeuralCanvas
          notes={liveNotes}
          edges={edges}
          galaxies={liveGalaxies}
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
          onNodeActivate={handleNodeActivate}
          onHoverChange={handleHoverFromCanvas}
          onNotesDestroyed={destroyNotes}
          onGalaxyDestroyed={deleteGalaxy}
          onContextMenu={(target, screen) => {
            const rect = canvasHost.current?.getBoundingClientRect();
            setMenu({
              x: (rect?.left ?? 0) + screen.x,
              y: (rect?.top ?? 0) + screen.y,
              target,
            });
          }}
          onCanvasDoubleClick={handleCanvasDoubleClick}
          onGalaxyChange={handleGalaxyChange}
          onGalaxyMove={handleGalaxyMove}
          onGalaxyOpen={(id) => setSelectedGalaxyId(id)}
          onZoomChange={setZoom}
        />

        {/* Gargantua is ray-traced in WebGL over the 2D board — see the layer. */}
        <GargantuaLayerView engineRef={engine} settings={gargantua} />

        <CanvasControls
          strings={strings}
          field={field}
          onFieldChange={patchField}
          gargantua={gargantua}
          onGargantuaChange={patchGargantua}
          galaxies={liveGalaxies}
          onUpdateGalaxy={updateGalaxy}
          onReset={() => {
            resetField();
            resetGargantua();
            engine.current?.resetGargantuaPosition();
          }}
        />

        {/* Camera controls, bottom left so they never sit under the panel. */}
        <div className="glass absolute bottom-4 left-4 flex items-center gap-0.5 rounded-xl px-1.5 py-1">
          <IconButton label={strings.zoomOut} onClick={() => engine.current?.viewport.zoomBy(0.75)}>
            <path d="M5 10h10" />
          </IconButton>
          <span className="text-ink-dim min-w-[3rem] text-center font-mono text-[11px] tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton label={strings.zoomIn} onClick={() => engine.current?.viewport.zoomBy(1.33)}>
            <path d="M10 5v10M5 10h10" />
          </IconButton>
          <span className="bg-line mx-0.5 h-4 w-px" aria-hidden="true" />
          <IconButton
            label={strings.galaxyView}
            onClick={() => engine.current?.fitToGalaxies(true)}
          >
            <ellipse cx="10" cy="10" rx="7" ry="3.4" />
            <circle cx="10" cy="10" r="1.6" />
          </IconButton>
          <IconButton
            label={strings.universeView}
            onClick={() => engine.current?.fitToUniverse(true)}
          >
            <circle cx="10" cy="10" r="7.2" />
            <circle cx="10" cy="10" r="2.6" />
          </IconButton>
        </div>

        <p className="text-ink-dim pointer-events-none absolute right-4 bottom-4 max-w-[18rem] text-right font-mono text-[11px] leading-relaxed">
          {strings.drawnTemplate
            .replace('{visible}', String(liveNotes.length))
            .replace('{total}', String(liveNotes.length))}
          <span className="mt-1 block opacity-70">{strings.trashHint}</span>
        </p>

        {/* On a phone the panel is hidden until asked for; 25% of 390px is not
            a text editor. */}
        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          className="glass text-ink absolute top-4 right-4 rounded-full px-4 py-2 text-[13px] font-medium lg:hidden"
        >
          {strings.notes}
        </button>
      </div>

      {/* ------------------------------------------------------------ */}
      {/* The divider                                                   */}
      {/* ------------------------------------------------------------ */}
      <SplitHandle split={split} label={strings.resizePanel} />

      {/* ------------------------------------------------------------ */}
      {/* Panel — a quarter by default, anything by choice               */}
      {/* ------------------------------------------------------------ */}
      {/*
        The width is applied inline because it is a *value*, not a state: no
        finite set of Tailwind classes covers every percentage a drag can
        produce. Below `lg` the inline width is ignored — the element is fixed
        and slides over the canvas instead, because a split pane on a phone is
        two unusable columns.
      */}
      <div
        style={split.percent > 0 ? { ['--panel-width' as string]: `${split.percent}%` } : undefined}
        className={`fixed inset-y-0 right-0 z-40 w-[min(88vw,26rem)] transition-transform duration-300 ease-out lg:static lg:z-auto lg:w-[var(--panel-width,25%)] lg:translate-x-0 lg:transition-none ${
          panelOpen ? 'translate-x-0' : 'translate-x-full'
        } ${split.percent <= 0 ? 'lg:hidden' : ''}`}
      >
        <NotePanel
          strings={strings}
          locale={locale}
          notes={notes}
          galaxies={galaxies}
          selectedNoteId={selectedNoteId}
          selectedGalaxyId={selectedGalaxyId}
          hoveredNoteId={hoveredNoteId}
          onHoverNote={handleHoverFromPanel}
          onSelectNote={selectNote}
          onSelectGalaxy={selectGalaxy}
          onChangeNote={changeNote}
          onCreateNote={requestNote}
          onCreateGalaxy={requestGalaxy}
          onDeleteNote={deleteNote}
          onMoveNote={moveNote}
          onStyleNote={styleNote}
          onUpdateGalaxy={updateGalaxy}
          onDeleteGalaxy={deleteGalaxy}
          onRestoreNote={restoreNote}
          onRestoreGalaxy={restoreGalaxy}
          onEmptyTrash={emptyTrash}
        />
      </div>

      {menu ? (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      ) : null}

      {creating?.kind === 'note' ? (
        <NoteCreationFlow
          strings={strings}
          galaxies={liveGalaxies}
          initialGalaxyId={creating.galaxyId}
          onClose={() => setCreating(null)}
          onCreate={(draft) => createNote(draft, creating.at)}
        />
      ) : null}

      {creating?.kind === 'galaxy' ? (
        <GalaxyCreator
          strings={strings}
          existingCount={liveGalaxies.length}
          onClose={() => setCreating(null)}
          onCreate={createGalaxy}
        />
      ) : null}

      {cosmicEvent ? (
        <CosmicReminderEvent
          kind={cosmicEvent.kind}
          locale={locale}
          noteTitle={cosmicEvent.noteTitle}
          onDismiss={() => setCosmicEvent(null)}
        />
      ) : null}

      {/* Scrim behind the sliding panel on small screens. */}
      {panelOpen ? (
        <button
          type="button"
          aria-hidden="true"
          tabIndex={-1}
          onClick={() => setPanelOpen(false)}
          className="bg-void/60 fixed inset-0 z-30 lg:hidden"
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
      className="text-ink-soft hover:bg-overlay hover:text-ink rounded-lg p-1.5 transition-colors"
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
