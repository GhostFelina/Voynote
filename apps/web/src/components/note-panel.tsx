'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { GALAXY_COLORS, NEURON, coreOf, stellarForAge } from '@voynote/core';
import type { Galaxy, GalaxyCore, Note } from '@voynote/core';

/**
 * The note panel — the right quarter of the workspace.
 *
 * Modelled closely on Apple Notes, and the resemblance is the argument: that
 * interface has spent fifteen years establishing what a list of writing looks
 * like, and a canvas app that invents its own answer is spending novelty on the
 * one part of the screen where the user wants none. So: a folder list, a note
 * list, an editor, in that order; rows of title over preview over date; a
 * filled pill for the selection; hairlines inset to clear the text column.
 *
 * Three states, and the panel is always in exactly one:
 *
 *  - **A note is selected** — its editor, plus the actions that belong to a
 *    note (move it to another galaxy, restyle it, delete it).
 *  - **A galaxy is selected, no note** — that galaxy's notes as a list, plus
 *    the controls that belong to a galaxy.
 *  - **Nothing selected** — every galaxy, as folders.
 *
 * The panel and the canvas are two views of one selection. Hovering a star out
 * there highlights its row in here; picking a row in here raises a reticle out
 * there. Neither is the master — see `workspace.tsx`, which owns the state both
 * of them read.
 *
 * Editing is local and immediate. Nothing here waits on a network round trip,
 * because a note editor that stutters while you type is not a note editor.
 */

export interface NotePanelStrings {
  notes: string;
  newNote: string;
  newGalaxy: string;
  untitled: string;
  titlePlaceholder: string;
  bodyPlaceholder: string;
  deleteNote: string;
  back: string;
  emptyTitle: string;
  emptyBody: string;
  tags: string;
  addTag: string;
  search: string;
  pin: string;
  unpin: string;
  rename: string;
  colour: string;
  brightness: string;
  glow: string;
  swallowed: string;
  restore: string;
  emptyTrash: string;
  style: string;
  core: string;
  coreBlackhole: string;
  coreSun: string;
  corePulsar: string;
  coreBinary: string;
  connections: string;
  moveToGalaxy: string;
  deleteGalaxy: string;
  customise: string;
  allNotes: string;
  done: string;
  /** Carries `{count}`. */
  noteCountTemplate: string;
  wordCountTemplate: string;
}

export interface NotePanelProps {
  strings: NotePanelStrings;
  locale: string;
  notes: Note[];
  galaxies: Galaxy[];
  selectedNoteId: string | null;
  selectedGalaxyId: string | null;
  /** Star currently under the pointer on the canvas, or hovered in here. */
  hoveredNoteId: string | null;
  onHoverNote: (id: string | null) => void;
  onSelectNote: (id: string | null) => void;
  onSelectGalaxy: (id: string | null) => void;
  onChangeNote: (
    id: string,
    patch: { title?: string; contentText?: string; isPinned?: boolean },
  ) => void;
  onCreateNote: (galaxyId: string | null) => void;
  onCreateGalaxy: () => void;
  onDeleteNote: (id: string) => void;
  onMoveNote: (noteId: string, galaxyId: string | null) => void;
  onStyleNote: (noteId: string, patch: { color?: string; intensity?: number }) => void;
  onUpdateGalaxy: (id: string, patch: Partial<Galaxy>) => void;
  onDeleteGalaxy: (id: string) => void;
  onRestoreNote: (id: string) => void;
  onRestoreGalaxy: (id: string) => void;
  onEmptyTrash: () => void;
}

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    vars[key] === undefined ? match : String(vars[key]),
  );
}

export function NotePanel({
  strings,
  locale,
  notes,
  galaxies,
  selectedNoteId,
  selectedGalaxyId,
  hoveredNoteId,
  onHoverNote,
  onSelectNote,
  onSelectGalaxy,
  onChangeNote,
  onCreateNote,
  onCreateGalaxy,
  onDeleteNote,
  onMoveNote,
  onStyleNote,
  onUpdateGalaxy,
  onDeleteGalaxy,
  onRestoreNote,
  onRestoreGalaxy,
  onEmptyTrash,
}: NotePanelProps) {
  const [showTrash, setShowTrash] = useState(false);

  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;
  const selectedGalaxy = galaxies.find((galaxy) => galaxy.id === selectedGalaxyId) ?? null;
  const swallowed = notes.filter((note) => note.deletedAt);
  const swallowedGalaxies = galaxies.filter((galaxy) => galaxy.deletedAt);

  return (
    <aside
      className="border-line bg-base flex h-full min-h-0 w-full flex-col border-l"
      aria-label={strings.notes}
    >
      {showTrash ? (
        <SwallowedList
          strings={strings}
          locale={locale}
          notes={swallowed}
          galaxies={swallowedGalaxies}
          onBack={() => setShowTrash(false)}
          onRestoreNote={onRestoreNote}
          onRestoreGalaxy={onRestoreGalaxy}
          onEmpty={onEmptyTrash}
        />
      ) : selectedNote ? (
        <NoteEditor
          key={selectedNote.id}
          strings={strings}
          locale={locale}
          note={selectedNote}
          galaxies={galaxies}
          onBack={() => onSelectNote(null)}
          onChange={(patch) => onChangeNote(selectedNote.id, patch)}
          onDelete={() => onDeleteNote(selectedNote.id)}
          onMove={(galaxyId) => onMoveNote(selectedNote.id, galaxyId)}
          onStyle={(patch) => onStyleNote(selectedNote.id, patch)}
        />
      ) : selectedGalaxy ? (
        <GalaxyNotes
          strings={strings}
          locale={locale}
          galaxy={selectedGalaxy}
          notes={notes.filter((note) => note.galaxyId === selectedGalaxy.id && !note.deletedAt)}
          hoveredNoteId={hoveredNoteId}
          onHoverNote={onHoverNote}
          onBack={() => onSelectGalaxy(null)}
          onSelectNote={onSelectNote}
          onCreateNote={() => onCreateNote(selectedGalaxy.id)}
          onUpdateGalaxy={(patch) => onUpdateGalaxy(selectedGalaxy.id, patch)}
          onDeleteGalaxy={() => onDeleteGalaxy(selectedGalaxy.id)}
        />
      ) : (
        <GalaxyList
          strings={strings}
          locale={locale}
          galaxies={galaxies}
          notes={notes}
          hoveredNoteId={hoveredNoteId}
          onHoverNote={onHoverNote}
          onSelectGalaxy={onSelectGalaxy}
          onSelectNote={onSelectNote}
          onCreateGalaxy={onCreateGalaxy}
          onCreateNote={() => onCreateNote(null)}
          swallowedCount={swallowed.length + swallowedGalaxies.length}
          onOpenTrash={() => setShowTrash(true)}
        />
      )}
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

/**
 * A note's date, the way a list shows one.
 *
 * Today collapses to a time, this week to a weekday, anything older to a date.
 * A full timestamp on every row is noise; the useful question a list answers is
 * "how recently", and the precision people need for that shrinks fast.
 */
function useDateFormatter(locale: string) {
  return useMemo(() => {
    const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' });
    const date = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    return (iso: string) => {
      const when = new Date(iso);
      if (Number.isNaN(when.getTime())) return '';
      const elapsed = Date.now() - when.getTime();
      if (elapsed < 24 * 3600_000) return time.format(when);
      if (elapsed < 7 * 24 * 3600_000) return weekday.format(when);
      return date.format(when);
    };
  }, [locale]);
}

/** The first line of a note's body, which is what a list row previews. */
function preview(note: Note): string {
  const text = (note.contentText ?? '').trim().replace(/\s+/g, ' ');
  return text.slice(0, 120);
}

/**
 * The age dot.
 *
 * The same colour the star is painted on the canvas, so a row and its point of
 * light are recognisably the same object. This is the whole reason the list
 * carries a colour swatch at all — not decoration, but the shared key between
 * the two halves of the screen.
 */
function AgeDot({ note }: { note: Note }) {
  const { color } = stellarForAge(note.updatedAt);
  return (
    <span
      className="mt-[7px] h-[5px] w-[5px] shrink-0 rounded-full"
      style={{ background: color, boxShadow: `0 0 6px ${color}` }}
      aria-hidden="true"
    />
  );
}

/**
 * An empty list.
 *
 * A large, very quiet mark and two lines. The temptation is an illustration and
 * a call to action; the reason not to is that an empty list is nearly always a
 * *search* that matched nothing, not a user who has never written anything —
 * and shouting "create your first note!" at someone mid-search is answering a
 * question they did not ask.
 */
function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <svg viewBox="0 0 48 48" className="text-line-strong h-9 w-9" aria-hidden="true">
        <circle cx="24" cy="24" r="15" stroke="currentColor" strokeWidth="1.5" fill="none" />
        <circle cx="24" cy="24" r="2.4" fill="currentColor" />
      </svg>
      <p className="text-ink-soft mt-4 text-[13.5px] font-medium">{title}</p>
      <p className="text-ink-dim mt-1.5 max-w-[26ch] text-[12.5px] leading-[1.6]">{body}</p>
    </div>
  );
}

function SearchField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
}) {
  return (
    <div className="bg-base/85 sticky top-0 z-10 px-3 pb-2 backdrop-blur-xl">
      <div className="bg-raised flex items-center gap-2 rounded-lg px-2.5 py-[7px]">
        <svg viewBox="0 0 16 16" className="text-ink-dim h-3.5 w-3.5 shrink-0" aria-hidden="true">
          <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.4" fill="none" />
          <path d="m10.2 10.2 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={label}
          aria-label={label}
          className="text-ink placeholder:text-ink-dim w-full bg-transparent text-[13px] focus:outline-none"
        />
      </div>
    </div>
  );
}

function PanelHeader({
  onBack,
  backLabel,
  children,
}: {
  onBack?: () => void;
  backLabel: string;
  children: React.ReactNode;
}) {
  return (
    <header className="flex items-center gap-2 px-3 py-2.5">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="text-ink-dim hover:bg-raised hover:text-ink -ml-1 rounded-lg p-1.5 transition-colors"
          aria-label={backLabel}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <path
              d="M10 3 5 8l5 5"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ) : null}
      {children}
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Folders — the galaxy index                                          */
/* ------------------------------------------------------------------ */

function GalaxyList({
  strings,
  locale,
  galaxies,
  notes,
  hoveredNoteId,
  onHoverNote,
  onSelectGalaxy,
  onSelectNote,
  onCreateGalaxy,
  onCreateNote,
  swallowedCount,
  onOpenTrash,
}: {
  strings: NotePanelStrings;
  locale: string;
  galaxies: Galaxy[];
  notes: Note[];
  hoveredNoteId: string | null;
  onHoverNote: (id: string | null) => void;
  onSelectGalaxy: (id: string) => void;
  onSelectNote: (id: string) => void;
  onCreateGalaxy: () => void;
  onCreateNote: () => void;
  swallowedCount: number;
  onOpenTrash: () => void;
}) {
  const [query, setQuery] = useState('');
  const formatDate = useDateFormatter(locale);
  const retentionLabel = useMemo(
    () =>
      new Intl.NumberFormat(locale, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(7),
    [locale],
  );

  const live = useMemo(() => notes.filter((note) => !note.deletedAt), [notes]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const note of live) {
      if (!note.galaxyId) continue;
      map.set(note.galaxyId, (map.get(note.galaxyId) ?? 0) + 1);
    }
    return map;
  }, [live]);

  // Searching crosses folders. Looking for a note you cannot place is exactly
  // the case where you do not know which galaxy it is in.
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return null;
    return live
      .filter(
        (note) =>
          note.title.toLowerCase().includes(needle) ||
          (note.contentText ?? '').toLowerCase().includes(needle),
      )
      .slice(0, 80);
  }, [live, query]);

  /*
   * The galaxy holding the star under the cursor.
   *
   * When the pointer is over a star out on the canvas but the panel is showing
   * folders, the honest thing to highlight is the folder that contains it —
   * jumping the list into that galaxy on hover would make the panel thrash as
   * the pointer crossed the board.
   */
  const hoveredGalaxyId = hoveredNoteId
    ? (live.find((note) => note.id === hoveredNoteId)?.galaxyId ?? null)
    : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader backLabel={strings.back}>
        <h2 className="text-ink text-[15px] font-semibold tracking-[-0.01em]">{strings.notes}</h2>
        <span className="text-ink-dim ml-auto text-[12px] tabular-nums">{live.length}</span>
      </PanelHeader>

      <SearchField value={query} onChange={setQuery} label={strings.search} />

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {results ? (
          results.length === 0 ? (
            <EmptyState title={strings.emptyTitle} body={strings.emptyBody} />
          ) : (
            results.map((note) => (
              <NoteRow
                key={note.id}
                note={note}
                selected={false}
                hovered={hoveredNoteId === note.id}
                untitled={strings.untitled}
                formatDate={formatDate}
                onSelect={() => onSelectNote(note.id)}
                onHover={onHoverNote}
              />
            ))
          )
        ) : galaxies.length === 0 ? (
          <EmptyState title={strings.emptyTitle} body={strings.emptyBody} />
        ) : (
          [...galaxies]
            .filter((galaxy) => !galaxy.deletedAt)
            .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)))
            .map((galaxy) => (
              <button
                key={galaxy.id}
                type="button"
                onClick={() => onSelectGalaxy(galaxy.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  hoveredGalaxyId === galaxy.id ? 'bg-overlay' : 'hover:bg-raised'
                }`}
              >
                <GalaxyGlyph galaxy={galaxy} />
                <span className="text-ink min-w-0 flex-1 truncate text-[13.5px]">
                  {galaxy.name}
                </span>
                {galaxy.isPinned ? (
                  <span className="text-neuron-violet shrink-0 text-[10.5px] font-medium">
                    {strings.pin}
                  </span>
                ) : null}
                <span className="text-ink-dim shrink-0 text-[12px] tabular-nums">
                  {counts.get(galaxy.id) ?? 0}
                </span>
                <svg
                  viewBox="0 0 16 16"
                  className="text-ink-dim h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                >
                  <path
                    d="m6 3 5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ))
        )}
      </div>

      <button
        type="button"
        onClick={onOpenTrash}
        className="border-line hover:bg-raised mx-2 mb-1 flex items-center gap-2.5 rounded-lg border-t px-2.5 py-2.5 text-left transition-colors"
      >
        {/* A ring with a dark centre: the hole itself, at list scale. */}
        <span
          className="grid h-5 w-5 shrink-0 place-items-center rounded-full"
          style={{ background: '#FF573322', border: '1px solid #FF573355' }}
          aria-hidden="true"
        >
          <span className="bg-void h-1.5 w-1.5 rounded-full shadow-[0_0_0_1px_#FF5733]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-ink-soft block truncate text-[13.5px]">{strings.swallowed}</span>
          <span className="text-ink-dim block text-[10.5px]">{retentionLabel}</span>
        </span>
        <span className="text-ink-dim shrink-0 text-[12px] tabular-nums">{swallowedCount}</span>
      </button>

      <div className="border-line grid gap-1.5 border-t p-2">
        <PanelButton onClick={onCreateNote} label={strings.newNote} />
        <PanelButton onClick={onCreateGalaxy} label={strings.newGalaxy} subtle />
      </div>
    </div>
  );
}

/** A galaxy's mark: its colour, ringed the way its core is drawn. */
function GalaxyGlyph({ galaxy }: { galaxy: Galaxy }) {
  const core = coreOf(galaxy);
  return (
    <span
      className="grid h-5 w-5 shrink-0 place-items-center rounded-full"
      style={{ background: `${galaxy.color}22`, border: `1px solid ${galaxy.color}55` }}
      aria-hidden="true"
    >
      <span
        className="rounded-full"
        style={{
          width: core === 'blackhole' ? 5 : 6,
          height: core === 'blackhole' ? 5 : 6,
          background: core === 'blackhole' ? '#000' : galaxy.color,
          boxShadow: core === 'blackhole' ? `0 0 0 1px ${galaxy.color}` : `0 0 6px ${galaxy.color}`,
        }}
      />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* One galaxy's notes                                                  */
/* ------------------------------------------------------------------ */

function GalaxyNotes({
  strings,
  locale,
  galaxy,
  notes,
  hoveredNoteId,
  onHoverNote,
  onBack,
  onSelectNote,
  onCreateNote,
  onUpdateGalaxy,
  onDeleteGalaxy,
}: {
  strings: NotePanelStrings;
  locale: string;
  galaxy: Galaxy;
  notes: Note[];
  hoveredNoteId: string | null;
  onHoverNote: (id: string | null) => void;
  onBack: () => void;
  onSelectNote: (id: string) => void;
  onCreateNote: () => void;
  onUpdateGalaxy: (patch: Partial<Galaxy>) => void;
  onDeleteGalaxy: () => void;
}) {
  const [query, setQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const formatDate = useDateFormatter(locale);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const sorted = [...notes].sort(
      (a, b) =>
        Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
    if (!needle) return sorted;
    return sorted.filter(
      (note) =>
        note.title.toLowerCase().includes(needle) ||
        (note.contentText ?? '').toLowerCase().includes(needle),
    );
  }, [notes, query]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader onBack={onBack} backLabel={strings.back}>
        <GalaxyGlyph galaxy={galaxy} />
        <h2 className="text-ink min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.01em]">
          {galaxy.name}
        </h2>
        <button
          type="button"
          onClick={() => setSettingsOpen((open) => !open)}
          aria-label={strings.customise}
          aria-expanded={settingsOpen}
          className={`hover:bg-raised rounded-lg p-1.5 transition-colors ${
            settingsOpen ? 'bg-raised text-ink' : 'text-ink-dim hover:text-ink'
          }`}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <circle cx="8" cy="8" r="2.1" stroke="currentColor" strokeWidth="1.4" fill="none" />
            <path
              d="M8 1.6v2M8 12.4v2M1.6 8h2M12.4 8h2M3.5 3.5l1.4 1.4M11.1 11.1l1.4 1.4M12.5 3.5l-1.4 1.4M4.9 11.1l-1.4 1.4"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </PanelHeader>

      {settingsOpen ? (
        <GalaxySettings
          strings={strings}
          galaxy={galaxy}
          onUpdate={onUpdateGalaxy}
          onDelete={onDeleteGalaxy}
          onClose={() => setSettingsOpen(false)}
        />
      ) : (
        <SearchField value={query} onChange={setQuery} label={strings.search} />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {visible.length === 0 ? (
          <EmptyState title={strings.emptyTitle} body={strings.emptyBody} />
        ) : (
          visible.map((note) => (
            <NoteRow
              key={note.id}
              note={note}
              selected={false}
              hovered={hoveredNoteId === note.id}
              untitled={strings.untitled}
              formatDate={formatDate}
              onSelect={() => onSelectNote(note.id)}
              onHover={onHoverNote}
            />
          ))
        )}
      </div>

      <div className="border-line flex items-center justify-between border-t p-2">
        <span className="text-ink-dim pl-1.5 text-[12px]">
          {fill(strings.noteCountTemplate, { count: notes.length })}
        </span>
        <PanelButton onClick={onCreateNote} label={strings.newNote} compact />
      </div>
    </div>
  );
}

/**
 * One row.
 *
 * Title, preview, date — the Apple Notes triple, and the order matters: the
 * title is what you scan, the preview is what disambiguates two similar titles,
 * the date is what you fall back on when both fail.
 *
 * `hovered` is driven from the canvas as well as from the mouse, which is why
 * it is a prop rather than a CSS `:hover`. When a star lights up out there this
 * row has to light up in here, and it has to scroll itself into view to do it.
 */
function NoteRow({
  note,
  selected,
  hovered,
  untitled,
  formatDate,
  onSelect,
  onHover,
}: {
  note: Note;
  selected: boolean;
  hovered: boolean;
  untitled: string;
  formatDate: (iso: string) => string;
  onSelect: () => void;
  onHover: (id: string | null) => void;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (hovered) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [hovered]);

  const body = preview(note);

  return (
    <button
      ref={ref}
      type="button"
      onClick={onSelect}
      onPointerEnter={() => onHover(note.id)}
      onPointerLeave={() => onHover(null)}
      className="group relative block w-full px-2 text-left"
    >
      {/*
        The selection is a filled pill *inside* the padding, not a full-bleed
        band. Apple Notes does this and it matters more than it sounds: a band
        that touches both edges reads as a state of the whole list, a pill reads
        as a state of one row — which is what a selection is.
      */}
      <span
        className={`block rounded-lg px-2.5 py-[9px] transition-colors ${
          selected ? 'bg-neuron-violet/20' : hovered ? 'bg-overlay' : 'group-hover:bg-raised'
        }`}
      >
        <span className="flex items-start gap-2">
          <AgeDot note={note} />
          <span className="min-w-0 flex-1">
            <span className="text-ink block truncate text-[14px] leading-[1.35] font-medium tracking-[-0.01em]">
              {note.title || untitled}
            </span>
            {/*
              Date and preview share one line, the date first. Apple puts the
              date first because it is fixed-width enough to scan down the
              column, while the preview is what you fall back to when two
              titles look alike.
            */}
            <span className="mt-[3px] flex items-baseline gap-1.5 text-[12.5px] leading-[1.35]">
              <span className="text-ink-soft shrink-0 tabular-nums">
                {formatDate(note.updatedAt)}
              </span>
              {body ? <span className="text-ink-dim min-w-0 flex-1 truncate">{body}</span> : null}
            </span>
          </span>
        </span>
      </span>

      {/*
        A hairline between rows, inset to where the text starts rather than
        running the full width. The inset is the detail that makes a list look
        typeset instead of tabulated — it groups the rule with the column it
        divides. Hidden on the last row and around a selection, because a rule
        touching a filled pill reads as a seam.
      */}
      <span
        className={`bg-line mr-2.5 ml-[38px] block h-px transition-opacity group-last:opacity-0 ${
          selected || hovered ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden="true"
      />
    </button>
  );
}

/**
 * What the hole has swallowed.
 *
 * Deletion here is soft — the database keeps a 30-day restore window and the
 * client deletes the same way the server does — so "gone" has to be a place you
 * can go and look at, not a claim the interface makes and cannot back up.
 * Dragging a note into Gargantua is a satisfying gesture precisely *because*
 * this list exists: the drama is free when it is reversible.
 */
function SwallowedList({
  strings,
  locale,
  notes,
  galaxies,
  onBack,
  onRestoreNote,
  onRestoreGalaxy,
  onEmpty,
}: {
  strings: NotePanelStrings;
  locale: string;
  notes: Note[];
  galaxies: Galaxy[];
  onBack: () => void;
  onRestoreNote: (id: string) => void;
  onRestoreGalaxy: (id: string) => void;
  onEmpty: () => void;
}) {
  const formatDate = useDateFormatter(locale);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader onBack={onBack} backLabel={strings.back}>
        <h2 className="text-ink min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.01em]">
          {strings.swallowed}
        </h2>
        <span className="text-ink-dim text-[12px] tabular-nums">
          {notes.length + galaxies.length}
        </span>
      </PanelHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {galaxies.map((galaxy) => (
          <div key={galaxy.id} className="group px-0">
            <div className="group-hover:bg-raised flex items-start gap-2 rounded-lg px-2.5 py-[9px] transition-colors">
              <span className="mt-0.5 text-base" aria-hidden="true">
                {galaxy.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-ink-soft block truncate text-[14px] leading-[1.35]">
                  {galaxy.name}
                </span>
                <span className="text-ink-dim mt-[3px] block text-[12.5px] leading-[1.35]">
                  {galaxy.deletedAt ? formatDate(galaxy.deletedAt) : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onRestoreGalaxy(galaxy.id)}
                className="text-neuron-violet hover:bg-neuron-violet/15 shrink-0 rounded-lg px-2 py-1 text-[12.5px] transition-colors"
              >
                {strings.restore}
              </button>
            </div>
            <span className="bg-line mx-2.5 block h-px group-last:opacity-0" aria-hidden="true" />
          </div>
        ))}
        {notes.map((note) => (
          <div key={note.id} className="group px-0">
            <div className="group-hover:bg-raised flex items-start gap-2 rounded-lg px-2.5 py-[9px] transition-colors">
              <span className="min-w-0 flex-1">
                <span className="text-ink-soft block truncate text-[14px] leading-[1.35]">
                  {note.title || strings.untitled}
                </span>
                <span className="text-ink-dim mt-[3px] block text-[12.5px] leading-[1.35]">
                  {note.deletedAt ? formatDate(note.deletedAt) : ''}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onRestoreNote(note.id)}
                className="text-neuron-violet hover:bg-neuron-violet/15 shrink-0 rounded-lg px-2 py-1 text-[12.5px] transition-colors"
              >
                {strings.restore}
              </button>
            </div>
            <span className="bg-line mx-2.5 block h-px group-last:opacity-0" aria-hidden="true" />
          </div>
        ))}
      </div>

      {notes.length + galaxies.length > 0 ? (
        <div className="border-line border-t p-2">
          <button
            type="button"
            onClick={onEmpty}
            className="text-danger hover:bg-danger/10 w-full rounded-lg py-2 text-[13px] font-medium transition-colors"
          >
            {strings.emptyTrash}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Galaxy settings                                                     */
/* ------------------------------------------------------------------ */

/**
 * What a galaxy lets you change.
 *
 * Name, colour, and how loudly it is drawn. The core kind is shown but not
 * editable: it is derived from the galaxy's id so that it is stable forever and
 * costs no storage, and offering a control that silently could not be honoured
 * would be worse than showing the value plainly.
 */
function GalaxySettings({
  strings,
  galaxy,
  onUpdate,
  onDelete,
  onClose,
}: {
  strings: NotePanelStrings;
  galaxy: Galaxy;
  onUpdate: (patch: Partial<Galaxy>) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const coreNames: Record<GalaxyCore, string> = {
    blackhole: strings.coreBlackhole,
    sun: strings.coreSun,
    pulsar: strings.corePulsar,
    binary: strings.coreBinary,
  };

  return (
    <div className="border-line bg-raised/40 border-y px-3 py-3">
      <label className="block">
        <span className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
          {strings.rename}
        </span>
        <input
          value={galaxy.name}
          onChange={(event) => onUpdate({ name: event.target.value })}
          className="bg-base text-ink focus:ring-neuron-violet mt-1 w-full rounded-lg px-2.5 py-1.5 text-[13.5px] focus:ring-1 focus:outline-none"
        />
      </label>

      <div className="mt-3">
        <span className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
          {strings.colour}
        </span>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {GALAXY_COLORS.map((colour) => (
            <button
              key={colour}
              type="button"
              onClick={() => onUpdate({ color: colour })}
              aria-label={colour}
              aria-pressed={galaxy.color === colour}
              className="h-6 w-6 rounded-full transition-transform hover:scale-110"
              style={{
                background: colour,
                boxShadow:
                  galaxy.color === colour
                    ? `0 0 0 2px var(--color-base, #050507), 0 0 0 3.5px ${colour}`
                    : 'none',
              }}
            />
          ))}
        </div>
      </div>

      <label className="mt-3 block">
        <span className="flex items-baseline justify-between">
          <span className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
            {strings.glow}
          </span>
          <span className="text-ink-dim font-mono text-[10.5px] tabular-nums">
            {(galaxy.glow ?? 1).toFixed(2)}
          </span>
        </span>
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={galaxy.glow ?? 1}
          onChange={(event) => onUpdate({ glow: Number(event.target.value) })}
          className="bg-overlay accent-neuron-violet mt-1 h-1 w-full cursor-pointer appearance-none rounded-full"
        />
      </label>

      <div className="mt-3 flex items-center justify-between">
        <span className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
          {strings.core}
        </span>
        <span className="text-ink-soft text-[12.5px]">{coreNames[coreOf(galaxy)]}</span>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          className="bg-raised text-ink hover:bg-overlay flex-1 rounded-lg py-1.5 text-[12.5px] font-medium transition-colors"
        >
          {strings.done}
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="text-danger hover:bg-danger/10 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors"
        >
          {strings.deleteGalaxy}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function NoteEditor({
  strings,
  locale,
  note,
  galaxies,
  onBack,
  onChange,
  onDelete,
  onMove,
  onStyle,
}: {
  strings: NotePanelStrings;
  locale: string;
  note: Note;
  galaxies: Galaxy[];
  onBack: () => void;
  onChange: (patch: { title?: string; contentText?: string; isPinned?: boolean }) => void;
  onDelete: () => void;
  onMove: (galaxyId: string | null) => void;
  onStyle: (patch: { color?: string; intensity?: number }) => void;
}) {
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const [moving, setMoving] = useState(false);
  const [styling, setStyling] = useState(false);
  const formatDate = useDateFormatter(locale);

  // Focus the title when a note opens, but only if it is still untitled —
  // stealing the caret from someone who opened an existing note to read it
  // would be worse than making them click once.
  useEffect(() => {
    if (!note.title) titleRef.current?.focus();
  }, [note.id, note.title]);

  const words = (note.contentText ?? '').trim().split(/\s+/).filter(Boolean).length;
  const galaxy = galaxies.find((candidate) => candidate.id === note.galaxyId) ?? null;

  const insert = (before: string, after = '', fallback = '') => {
    const element = bodyRef.current;
    if (!element) return;
    const value = note.contentText ?? '';
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const selected = value.slice(start, end) || fallback;
    onChange({
      contentText: `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`,
    });
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader onBack={onBack} backLabel={strings.back}>
        <button
          type="button"
          onClick={() => setMoving((open) => !open)}
          aria-expanded={moving}
          className="text-ink-dim hover:bg-raised hover:text-ink flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11px] tracking-[0.12em] uppercase transition-colors"
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ background: galaxy?.color ?? '#77778A' }}
            aria-hidden="true"
          />
          <span className="truncate">{galaxy?.name ?? strings.allNotes}</span>
          <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0" aria-hidden="true">
            <path
              d="m4 6 4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => onChange({ isPinned: !note.isPinned })}
          aria-label={note.isPinned ? strings.unpin : strings.pin}
          aria-pressed={note.isPinned}
          className={`hover:bg-raised ml-auto rounded-lg p-1.5 transition-colors ${
            note.isPinned ? 'text-neuron-violet' : 'text-ink-dim hover:text-ink'
          }`}
        >
          <span className="text-[11px] font-medium">
            {note.isPinned ? strings.unpin : strings.pin}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStyling((open) => !open)}
          aria-expanded={styling}
          aria-label={strings.style}
          className={`hover:bg-raised rounded-lg p-1.5 transition-colors ${
            styling ? 'bg-raised text-ink' : 'text-ink-dim hover:text-ink'
          }`}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <circle cx="8" cy="8" r="5.4" stroke="currentColor" strokeWidth="1.4" fill="none" />
            <circle cx="8" cy="8" r="2" fill="currentColor" />
          </svg>
        </button>

        <button
          type="button"
          onClick={onDelete}
          className="text-ink-dim hover:bg-raised hover:text-danger rounded-lg p-1.5 transition-colors"
          aria-label={strings.deleteNote}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <path
              d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5 5 13.5h6l.5-9"
              stroke="currentColor"
              strokeWidth="1.4"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </PanelHeader>

      {moving ? (
        <div className="border-line bg-raised/40 border-y px-2 py-2">
          <p className="text-ink-dim px-1.5 pb-1.5 text-[11px] font-medium tracking-[0.1em] uppercase">
            {strings.moveToGalaxy}
          </p>
          <div className="max-h-48 overflow-y-auto">
            {galaxies
              .filter((candidate) => !candidate.deletedAt)
              .map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() => {
                    onMove(candidate.id);
                    setMoving(false);
                  }}
                  className={`hover:bg-overlay flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors ${
                    candidate.id === note.galaxyId ? 'text-ink' : 'text-ink-soft'
                  }`}
                >
                  <GalaxyGlyph galaxy={candidate} />
                  <span className="min-w-0 flex-1 truncate">{candidate.name}</span>
                  {candidate.id === note.galaxyId ? (
                    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
                      <path
                        d="m3.5 8.5 3 3 6-7"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : null}
                </button>
              ))}
          </div>
        </div>
      ) : null}

      {styling ? (
        <div className="border-line bg-raised/40 border-y px-3 py-3">
          {/*
            Colour and brightness, and deliberately not shape.
            
            There are no note bodies on this canvas any more, so a shape picker
            would be a control that changes nothing — and the star's *own*
            colour is its age, which the user should not be able to falsify or
            the ageing stops meaning anything. What this colour actually drives
            is the note's card accent and the connections drawn from it, which
            is a real and visible choice.
          */}
          <span className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
            {strings.colour}
          </span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {NEURON.map((accent) => (
              <button
                key={accent.name}
                type="button"
                onClick={() => onStyle({ color: accent.hex })}
                aria-label={accent.name}
                aria-pressed={note.style.color === accent.hex}
                className="h-6 w-6 rounded-full transition-transform hover:scale-110"
                style={{
                  background: accent.hex,
                  boxShadow:
                    note.style.color === accent.hex
                      ? `0 0 0 2px var(--color-base, #050507), 0 0 0 3.5px ${accent.hex}`
                      : 'none',
                }}
              />
            ))}
          </div>

          <label className="mt-3 block">
            <span className="flex items-baseline justify-between">
              <span className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
                {strings.brightness}
              </span>
              <span className="text-ink-dim font-mono text-[10.5px] tabular-nums">
                {note.style.intensity.toFixed(1)}
              </span>
            </span>
            {/*
              Brightness is the one control that changes the star itself, and it
              is the honest one to expose: how much this note matters is a
              judgement only the author can make, and on a field of a hundred
              points size is the only channel left once colour has been spent on
              age.
            */}
            <input
              type="range"
              min={0.4}
              max={4}
              step={0.1}
              value={note.style.intensity}
              onChange={(event) => onStyle({ intensity: Number(event.target.value) })}
              className="bg-overlay accent-neuron-violet mt-1 h-1 w-full cursor-pointer appearance-none rounded-full"
            />
          </label>

          <button
            type="button"
            onClick={() => setStyling(false)}
            className="bg-raised text-ink hover:bg-overlay mt-3 w-full rounded-lg py-1.5 text-[12.5px] font-medium transition-colors"
          >
            {strings.done}
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3">
        <p className="text-ink-dim pb-2 text-[11.5px]">{formatDate(note.updatedAt)}</p>

        {/*
          A textarea rather than an input, so a long title wraps instead of
          scrolling sideways. It auto-grows, because a title you cannot see all
          of is a title you cannot edit confidently.
        */}
        <textarea
          ref={titleRef}
          value={note.title}
          onChange={(event) => onChange({ title: event.target.value })}
          placeholder={strings.titlePlaceholder}
          rows={1}
          className="text-ink placeholder:text-ink-dim w-full resize-none bg-transparent text-[19px] leading-snug font-semibold tracking-[-0.015em] focus:outline-none"
          onInput={(event) => {
            const el = event.currentTarget;
            el.style.height = 'auto';
            el.style.height = `${el.scrollHeight}px`;
          }}
        />

        <div className="bg-line my-3 h-px" />

        {note.reminder ? (
          <div className="border-neuron-cyan/25 bg-neuron-cyan/8 text-ink-soft mb-3 rounded-xl border px-3 py-2 text-[12px]">
            <span className="text-neuron-cyan mr-2" aria-hidden="true">
              ✦
            </span>
            <span>
              {new Intl.DateTimeFormat(locale, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }).format(new Date(note.reminder.dueAt))}
            </span>
            <span className="text-ink-dim ml-2">
              {note.reminderState?.lastFiredAt ? 'Event fired' : 'Cosmic event scheduled'}
            </span>
          </div>
        ) : null}

        <div className="border-line mb-3 flex flex-wrap gap-1.5 border-b pb-3" role="toolbar">
          <EditorTool label="Bold" onClick={() => insert('**', '**', 'bold')} />
          <EditorTool label="Italic" onClick={() => insert('_', '_', 'italic')} />
          <EditorTool label="Bullet" onClick={() => insert('- ', '', 'item')} />
          <EditorTool label="Numbered" onClick={() => insert('1. ', '', 'item')} />
          <EditorTool label="To-do" onClick={() => insert('- [ ] ', '', 'task')} />
          <EditorTool label="Link" onClick={() => insert('[', '](https://)', 'link')} />
          <EditorTool label="Drawing" onClick={() => insert('\n[Drawing]\n')} />
          <EditorTool label="Voice" onClick={() => insert('\n[Voice note]\n')} />
          <EditorTool label="Grid" onClick={() => insert('\n|  |  |\n|--|--|\n|  |  |\n')} />
          <EditorTool
            label="Table"
            onClick={() => insert('\n| Column | Column |\n|---|---|\n|  |  |\n')}
          />
          <EditorTool label="Pen" onClick={() => insert('==', '==', 'highlight')} />
          <EditorTool label="Reminder" onClick={() => insert('\n[Reminder: ]\n')} />
          <label className="border-line text-ink-soft hover:bg-raised hover:text-ink cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11.5px] transition-colors">
            Image
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) insert(`\n![${file.name}](local://${file.name})\n`);
              }}
            />
          </label>
        </div>

        <textarea
          ref={bodyRef}
          value={note.contentText ?? ''}
          onChange={(event) => onChange({ contentText: event.target.value })}
          placeholder={strings.bodyPlaceholder}
          className="text-ink-soft placeholder:text-ink-dim min-h-[40vh] w-full flex-1 resize-none bg-transparent text-[14.5px] leading-[1.7] focus:outline-none"
        />
      </div>

      <footer className="border-line text-ink-dim border-t px-4 py-2.5 text-[11px]">
        {fill(strings.wordCountTemplate, { count: words })}
      </footer>
    </div>
  );
}

function EditorTool({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="border-line text-ink-soft hover:bg-raised hover:text-ink rounded-lg border px-2.5 py-1.5 text-[11.5px] transition-colors"
    >
      {label}
    </button>
  );
}

function PanelButton({
  onClick,
  label,
  subtle,
  compact,
}: {
  onClick: () => void;
  label: string;
  subtle?: boolean;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium transition-colors ${
        compact ? 'px-3 py-1.5' : 'w-full py-2.5'
      } ${
        subtle
          ? 'text-ink-dim hover:bg-raised hover:text-ink'
          : 'bg-neuron-violet/15 text-neuron-violet hover:bg-neuron-violet/25'
      }`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
        <path
          d="M8 3.5v9M3.5 8h9"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      {label}
    </button>
  );
}
