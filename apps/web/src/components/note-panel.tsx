'use client';

import { useEffect, useRef, useState } from 'react';

import type { Galaxy, Note } from '@voynote/core';

/**
 * The note panel.
 *
 * Occupies the right quarter of the workspace and is the only place text is
 * ever typed. The canvas shows *where* a note sits and what it connects to;
 * this shows what it says. Splitting those two jobs is what lets the canvas
 * stay a canvas — an editor rendered inside the graph would mean either a
 * cramped text box or a note large enough to hide its own neighbourhood.
 *
 * Three states, and the panel is always in exactly one:
 *
 *  - **A note is selected** — its editor.
 *  - **A galaxy is selected, no note** — that galaxy's notes, as a list.
 *  - **Nothing selected** — every galaxy, as a list.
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
  /** Carries `{count}`. */
  noteCountTemplate: string;
  wordCountTemplate: string;
}

export interface NotePanelProps {
  strings: NotePanelStrings;
  notes: Note[];
  galaxies: Galaxy[];
  selectedNoteId: string | null;
  selectedGalaxyId: string | null;
  onSelectNote: (id: string | null) => void;
  onSelectGalaxy: (id: string | null) => void;
  onChangeNote: (id: string, patch: { title?: string; contentText?: string }) => void;
  onCreateNote: (galaxyId: string | null) => void;
  onCreateGalaxy: () => void;
  onDeleteNote: (id: string) => void;
}

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    vars[key] === undefined ? match : String(vars[key]),
  );
}

export function NotePanel({
  strings,
  notes,
  galaxies,
  selectedNoteId,
  selectedGalaxyId,
  onSelectNote,
  onSelectGalaxy,
  onChangeNote,
  onCreateNote,
  onCreateGalaxy,
  onDeleteNote,
}: NotePanelProps) {
  const selectedNote = notes.find((note) => note.id === selectedNoteId) ?? null;
  const selectedGalaxy = galaxies.find((galaxy) => galaxy.id === selectedGalaxyId) ?? null;

  return (
    <aside
      className="flex h-full min-h-0 w-full flex-col border-l border-line bg-base"
      aria-label={strings.notes}
    >
      {selectedNote ? (
        <NoteEditor
          key={selectedNote.id}
          strings={strings}
          note={selectedNote}
          galaxy={galaxies.find((g) => g.id === selectedNote.galaxyId) ?? null}
          onBack={() => onSelectNote(null)}
          onChange={(patch) => onChangeNote(selectedNote.id, patch)}
          onDelete={() => onDeleteNote(selectedNote.id)}
        />
      ) : selectedGalaxy ? (
        <GalaxyNotes
          strings={strings}
          galaxy={selectedGalaxy}
          notes={notes.filter((note) => note.galaxyId === selectedGalaxy.id && !note.deletedAt)}
          onBack={() => onSelectGalaxy(null)}
          onSelectNote={onSelectNote}
          onCreateNote={() => onCreateNote(selectedGalaxy.id)}
        />
      ) : (
        <GalaxyList
          strings={strings}
          galaxies={galaxies}
          notes={notes}
          onSelectGalaxy={onSelectGalaxy}
          onCreateGalaxy={onCreateGalaxy}
          onCreateNote={() => onCreateNote(null)}
        />
      )}
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function NoteEditor({
  strings,
  note,
  galaxy,
  onBack,
  onChange,
  onDelete,
}: {
  strings: NotePanelStrings;
  note: Note;
  galaxy: Galaxy | null;
  onBack: () => void;
  onChange: (patch: { title?: string; contentText?: string }) => void;
  onDelete: () => void;
}) {
  const titleRef = useRef<HTMLTextAreaElement | null>(null);

  // Focus the title when a note opens, but only if it is still untitled —
  // stealing the caret from someone who opened an existing note to read it
  // would be worse than making them click once.
  useEffect(() => {
    if (!note.title) titleRef.current?.focus();
  }, [note.id, note.title]);

  const words = (note.contentText ?? '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 rounded-lg p-1.5 text-ink-dim transition-colors hover:bg-raised hover:text-ink"
          aria-label={strings.back}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <path
              d="M10 3 5 8l5 5"
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {galaxy ? (
          <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-ink-dim">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: galaxy.color }}
              aria-hidden="true"
            />
            {galaxy.name}
          </span>
        ) : null}

        <button
          type="button"
          onClick={onDelete}
          className="ml-auto rounded-lg p-1.5 text-ink-dim transition-colors hover:bg-raised hover:text-danger"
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
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4">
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
          className="w-full resize-none bg-transparent text-[19px] font-medium leading-snug tracking-[-0.01em] text-ink placeholder:text-ink-dim focus:outline-none"
          onInput={(event) => {
            const el = event.currentTarget;
            el.style.height = 'auto';
            el.style.height = `${el.scrollHeight}px`;
          }}
        />

        <div className="my-3 h-px bg-line" />

        <textarea
          value={note.contentText ?? ''}
          onChange={(event) => onChange({ contentText: event.target.value })}
          placeholder={strings.bodyPlaceholder}
          className="min-h-[40vh] w-full flex-1 resize-none bg-transparent text-[14.5px] leading-[1.7] text-ink-soft placeholder:text-ink-dim focus:outline-none"
        />
      </div>

      <footer className="border-t border-line px-4 py-2.5 text-[11px] text-ink-dim">
        {fill(strings.wordCountTemplate, { count: words })}
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lists                                                               */
/* ------------------------------------------------------------------ */

function GalaxyNotes({
  strings,
  galaxy,
  notes,
  onBack,
  onSelectNote,
  onCreateNote,
}: {
  strings: NotePanelStrings;
  galaxy: Galaxy;
  notes: Note[];
  onBack: () => void;
  onSelectNote: (id: string) => void;
  onCreateNote: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 rounded-lg p-1.5 text-ink-dim transition-colors hover:bg-raised hover:text-ink"
          aria-label={strings.back}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <path
              d="M10 3 5 8l5 5"
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: galaxy.color }}
          aria-hidden="true"
        />
        <h2 className="text-sm font-medium text-ink">{galaxy.name}</h2>
        <span className="ml-auto text-[11px] text-ink-dim">
          {fill(strings.noteCountTemplate, { count: notes.length })}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {notes.map((note) => (
          <button
            key={note.id}
            type="button"
            onClick={() => onSelectNote(note.id)}
            className="group w-full rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-raised"
          >
            <span className="block truncate text-[13.5px] text-ink">
              {note.title || strings.untitled}
            </span>
            {note.contentText ? (
              <span className="mt-0.5 block truncate text-[12px] text-ink-dim">
                {note.contentText}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="border-t border-line p-2">
        <PanelButton onClick={onCreateNote} label={strings.newNote} />
      </div>
    </div>
  );
}

function GalaxyList({
  strings,
  galaxies,
  notes,
  onSelectGalaxy,
  onCreateGalaxy,
  onCreateNote,
}: {
  strings: NotePanelStrings;
  galaxies: Galaxy[];
  notes: Note[];
  onSelectGalaxy: (id: string) => void;
  onCreateGalaxy: () => void;
  onCreateNote: () => void;
}) {
  const counts = new Map<string, number>();
  for (const note of notes) {
    if (note.deletedAt || !note.galaxyId) continue;
    counts.set(note.galaxyId, (counts.get(note.galaxyId) ?? 0) + 1);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-line px-4 py-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink-dim">
          {strings.notes}
        </h2>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {galaxies.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-sm text-ink">{strings.emptyTitle}</p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-dim">
              {strings.emptyBody}
            </p>
          </div>
        ) : (
          galaxies.map((galaxy) => (
            <button
              key={galaxy.id}
              type="button"
              onClick={() => onSelectGalaxy(galaxy.id)}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-raised"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: galaxy.color }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{galaxy.name}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-ink-dim">
                {counts.get(galaxy.id) ?? 0}
              </span>
            </button>
          ))
        )}
      </div>

      <div className="grid gap-1.5 border-t border-line p-2">
        <PanelButton onClick={onCreateNote} label={strings.newNote} />
        <PanelButton onClick={onCreateGalaxy} label={strings.newGalaxy} subtle />
      </div>
    </div>
  );
}

function PanelButton({
  onClick,
  label,
  subtle,
}: {
  onClick: () => void;
  label: string;
  subtle?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-2.5 text-[13px] font-medium transition-colors ${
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
