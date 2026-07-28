'use client';

import { useMemo, useRef, useState } from 'react';

import { coreOf, type CelestialBody, type Galaxy } from '@voynote/core';

import { BodyPicker, type BodyPickerStrings } from './body-picker';
import { GalaxyOrb } from './celestial-preview';
import { Dialog } from './dialog';

export interface NoteCreationStrings extends BodyPickerStrings {
  newNote: string;
  moveToGalaxy: string;
  allNotes: string;
  titlePlaceholder: string;
  bodyPlaceholder: string;
  tags: string;
  addTag: string;
}

export interface NoteCreationDraft {
  id: string;
  body: CelestialBody;
  galaxyId: string | null;
  title: string;
  contentText: string;
  tags: string[];
  reminderAt: string | null;
  cosmicEvent: CosmicEventKind;
}

export type CosmicEventKind = 'neutron-collision' | 'galaxy-collision' | 'supernova';

type Step = 'galaxy' | 'body' | 'compose';

export function NoteCreationFlow({
  strings,
  galaxies,
  initialGalaxyId,
  onClose,
  onCreate,
}: {
  strings: NoteCreationStrings;
  galaxies: Galaxy[];
  initialGalaxyId: string | null;
  onClose: () => void;
  onCreate: (draft: NoteCreationDraft) => void;
}) {
  const [step, setStep] = useState<Step>(initialGalaxyId ? 'body' : 'galaxy');
  const [galaxyId, setGalaxyId] = useState<string | null>(initialGalaxyId);
  const [bodyChoice, setBodyChoice] = useState<{ id: string; body: CelestialBody } | null>(null);
  const [title, setTitle] = useState('');
  const [contentText, setContentText] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [showReminder, setShowReminder] = useState(false);
  const [reminderAt, setReminderAt] = useState('');
  const [cosmicEvent, setCosmicEvent] = useState<CosmicEventKind>('neutron-collision');
  const editor = useRef<HTMLTextAreaElement | null>(null);

  const selectedGalaxy = useMemo(
    () => galaxies.find((galaxy) => galaxy.id === galaxyId) ?? null,
    [galaxies, galaxyId],
  );

  const insert = (before: string, after = '', fallback = '') => {
    const element = editor.current;
    if (!element) return;
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const selected = contentText.slice(start, end) || fallback;
    const next = `${contentText.slice(0, start)}${before}${selected}${after}${contentText.slice(end)}`;
    setContentText(next);
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  if (step === 'body') {
    return (
      <BodyPicker
        strings={strings}
        onClose={onClose}
        onCreate={(id, body) => {
          setBodyChoice({ id, body });
          setStep('compose');
        }}
      />
    );
  }

  if (step === 'galaxy') {
    return (
      <Dialog
        wide
        title={strings.moveToGalaxy}
        onClose={onClose}
        footer={
          <>
            <button type="button" onClick={onClose} className="btn-ghost !px-4 !py-2 !text-[13px]">
              {strings.cancel}
            </button>
            <button
              type="button"
              onClick={() => setStep('body')}
              className="btn-primary !px-5 !py-2 !text-[13px]"
            >
              {strings.create}
            </button>
          </>
        }
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setGalaxyId(null)}
            aria-pressed={galaxyId === null}
            className={`rounded-xl border p-4 text-left transition-colors ${
              galaxyId === null ? 'border-neuron-violet bg-overlay' : 'border-line hover:bg-raised'
            }`}
          >
            <span className="text-ink block text-[14px] font-medium">{strings.allNotes}</span>
            <span className="text-ink-dim mt-1 block text-[12px]">{strings.newNote}</span>
          </button>
          {galaxies.map((galaxy) => (
            <button
              key={galaxy.id}
              type="button"
              onClick={() => setGalaxyId(galaxy.id)}
              aria-pressed={galaxyId === galaxy.id}
              className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                galaxyId === galaxy.id
                  ? 'border-neuron-violet bg-overlay'
                  : 'border-line hover:bg-raised'
              }`}
            >
              <GalaxyOrb
                shape={galaxy.shape ?? 'spiral'}
                core={coreOf(galaxy)}
                color={galaxy.color}
                size={48}
              />
              <span className="text-ink min-w-0 flex-1 truncate text-[14px] font-medium">
                {galaxy.name}
              </span>
            </button>
          ))}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      wide
      title={strings.newNote}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => setStep('body')}
            className="btn-ghost !px-4 !py-2 !text-[13px]"
          >
            {strings.cancel}
          </button>
          <button
            type="button"
            disabled={!bodyChoice || !title.trim()}
            onClick={() =>
              bodyChoice &&
              onCreate({
                ...bodyChoice,
                galaxyId,
                title: title.trim(),
                contentText,
                tags,
                reminderAt: reminderAt ? new Date(reminderAt).toISOString() : null,
                cosmicEvent,
              })
            }
            className="btn-primary !px-5 !py-2 !text-[13px] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {strings.create}
          </button>
        </>
      }
    >
      <div className="text-ink-dim mb-5 flex items-center gap-2 text-[12px]">
        <span>{selectedGalaxy?.name ?? strings.allNotes}</span>
        <span aria-hidden="true">/</span>
        <span>{bodyChoice ? strings.bodyNames[bodyChoice.body] : ''}</span>
      </div>

      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder={strings.titlePlaceholder}
        aria-label={strings.titlePlaceholder}
        autoFocus
        className="border-line text-ink placeholder:text-ink-dim w-full border-b bg-transparent pb-3 text-[22px] font-semibold tracking-[-0.02em] focus:outline-none"
      />

      <div className="border-line mt-4 flex flex-wrap gap-1.5 border-b pb-3" role="toolbar">
        <Tool label="Bold" onClick={() => insert('**', '**', 'bold')} />
        <Tool label="Italic" onClick={() => insert('_', '_', 'italic')} />
        <Tool label="Bullet" onClick={() => insert('- ', '', 'item')} />
        <Tool label="Numbered" onClick={() => insert('1. ', '', 'item')} />
        <Tool label="To-do" onClick={() => insert('- [ ] ', '', 'task')} />
        <Tool label="Link" onClick={() => insert('[', '](https://)', 'link')} />
        <Tool label="Drawing" onClick={() => insert('\n[Drawing]\n')} />
        <Tool label="Voice" onClick={() => insert('\n[Voice note]\n')} />
        <Tool label="Grid" onClick={() => insert('\n|  |  |\n|--|--|\n|  |  |\n')} />
        <Tool label="Table" onClick={() => insert('\n| Column | Column |\n|---|---|\n|  |  |\n')} />
        <Tool label="Pen" onClick={() => insert('==', '==', 'highlight')} />
        <Tool label="Reminder" onClick={() => setShowReminder((current) => !current)} />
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

      {showReminder ? (
        <div className="border-line bg-raised/60 mt-3 grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
          <label className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
            Reminder time
            <input
              type="datetime-local"
              value={reminderAt}
              onInput={(event) => setReminderAt(event.currentTarget.value)}
              className="border-line bg-base text-ink mt-1.5 block w-full rounded-lg border px-3 py-2 text-[13px] normal-case"
            />
          </label>
          <label className="text-ink-dim text-[11px] font-medium tracking-[0.1em] uppercase">
            Cosmic event
            <select
              value={cosmicEvent}
              onChange={(event) => setCosmicEvent(event.target.value as CosmicEventKind)}
              className="border-line bg-base text-ink mt-1.5 block w-full rounded-lg border px-3 py-2 text-[13px] normal-case"
            >
              <option value="neutron-collision">Neutron star collision</option>
              <option value="galaxy-collision">Galaxy collision</option>
              <option value="supernova">Supernova</option>
            </select>
          </label>
        </div>
      ) : null}

      <textarea
        ref={editor}
        value={contentText}
        onChange={(event) => setContentText(event.target.value)}
        placeholder={strings.bodyPlaceholder}
        aria-label={strings.bodyPlaceholder}
        className="text-ink-soft placeholder:text-ink-dim mt-4 min-h-64 w-full resize-y bg-transparent text-[15px] leading-7 focus:outline-none"
      />

      <div className="border-line mt-4 border-t pt-4">
        <label className="text-ink-dim text-[11px] font-medium tracking-[0.12em] uppercase">
          {strings.tags}
        </label>
        <div className="mt-2 flex gap-2">
          <input
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const tag = tagInput.trim();
              if (tag && !tags.includes(tag)) setTags((current) => [...current, tag]);
              setTagInput('');
            }}
            placeholder={strings.addTag}
            className="border-line bg-raised text-ink min-w-0 flex-1 rounded-lg border px-3 py-2 text-[13px] focus:outline-none"
          />
        </div>
        {tags.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() =>
                  setTags((current) => current.filter((candidate) => candidate !== tag))
                }
                className="bg-neuron-violet/15 text-neuron-violet rounded-full px-2.5 py-1 text-[11px]"
              >
                {tag}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

function Tool({ label, onClick }: { label: string; onClick: () => void }) {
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
