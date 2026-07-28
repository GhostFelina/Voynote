'use client';

import { useMemo, useState } from 'react';

import {
  BODY_FAMILIES,
  BODY_SPECS,
  CELESTIAL_BODIES,
  bodiesInFamily,
  bodyFor,
  bodySeed,
  uuid,
  type BodyFamily,
  type CelestialBody,
} from '@voynote/core';

import { BodyOrb } from './celestial-preview';
import { Dialog } from './dialog';

/**
 * Choose what a new note will be.
 *
 * ### Why the note's id is minted here
 *
 * A body's surface is generated from `bodySeed(id)`, so the storm on a gas
 * giant belongs to *that note* and not to the kind in general. If the picker
 * previewed with an arbitrary seed and the note were created with a fresh id
 * afterwards, the world you pressed and the world you got would be two
 * different worlds — same kind, different everything else. The only honest fix
 * is to decide the id before drawing anything, preview with it, and create the
 * note with the same one. So {@link BodyPicker} mints a uuid on open and hands
 * it back with the choice.
 *
 * ### Why there is a default already selected
 *
 * Opening on nothing selected makes the dialog a quiz. It opens on the body the
 * note would have got anyway — the hash of its own id — so the fast path is to
 * press Create, and choosing is an option rather than a toll. This is also the
 * honest default: it is what the board does for every note nobody customises.
 */

export interface BodyPickerStrings {
  chooseBody: string;
  create: string;
  cancel: string;
  random: string;
  familyWorld: string;
  familyStar: string;
  familyFragment: string;
  /** Carries `{percent}` — this body's size next to a standard world. */
  sizeRelative: string;
  /** Keyed by `CelestialBody`. */
  bodyNames: Record<CelestialBody, string>;
}

const FAMILY_LABEL: Record<BodyFamily, keyof BodyPickerStrings> = {
  world: 'familyWorld',
  star: 'familyStar',
  fragment: 'familyFragment',
};

export function BodyPicker({
  strings,
  onCreate,
  onClose,
}: {
  strings: BodyPickerStrings;
  onCreate: (id: string, kind: CelestialBody) => void;
  onClose: () => void;
}) {
  // Minted once, for the life of this dialog. See the note above.
  const id = useMemo(() => uuid(), []);
  const seed = useMemo(() => bodySeed(id), [id]);

  const [kind, setKind] = useState<CelestialBody>(() => bodyFor(id));

  return (
    <Dialog
      wide
      title={strings.chooseBody}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={() => setKind(CELESTIAL_BODIES[Math.floor(Math.random() * CELESTIAL_BODIES.length)]!)}
            className="btn-ghost !px-4 !py-2 !text-[13px]"
          >
            {strings.random}
          </button>
          <button type="button" onClick={onClose} className="btn-ghost !px-4 !py-2 !text-[13px]">
            {strings.cancel}
          </button>
          <button
            type="button"
            onClick={() => onCreate(id, kind)}
            className="btn-primary !px-5 !py-2 !text-[13px]"
          >
            {strings.create}
          </button>
        </>
      }
    >
      {/* The choice, large. A 64px tile is enough to pick from and not enough
          to look at, and the whole argument of this product is that these are
          worth looking at. */}
      <div className="flex flex-col items-center pb-7">
        <BodyOrb kind={kind} seed={seed} size={148} />
        <p className="mt-3 text-[15px] font-medium tracking-[-0.01em] text-ink">
          {strings.bodyNames[kind]}
        </p>
      </div>

      {BODY_FAMILIES.map((family) => (
        <section key={family} className="border-t border-line pt-5 first-of-type:border-t-0">
          <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink-dim">
            {strings[FAMILY_LABEL[family]] as string}
          </h3>

          <div className="mt-4 grid grid-cols-3 gap-2 pb-5 sm:grid-cols-4">
            {bodiesInFamily(family).map((candidate) => {
              const selected = candidate === kind;
              return (
                <button
                  key={candidate}
                  type="button"
                  onClick={() => setKind(candidate)}
                  aria-pressed={selected}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 transition-colors ${
                    selected
                      ? 'border-neuron-violet bg-overlay'
                      : 'border-transparent hover:border-line hover:bg-raised/60'
                  }`}
                >
                  {/* Every tile is seeded from the same note, so switching
                      between them compares kinds rather than comparing two
                      unrelated random worlds. */}
                  <BodyOrb kind={candidate} seed={seed} size={62} />
                  <span
                    className={`text-center text-[11.5px] leading-tight ${
                      selected ? 'text-ink' : 'text-ink-soft'
                    }`}
                  >
                    {strings.bodyNames[candidate]}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {/* A note about scale, because the tiles are all the same size and the
          bodies are not. Without this a moon and a gas giant read as equals. */}
      <p className="border-t border-line pt-4 text-[12px] leading-relaxed text-ink-dim">
        {strings.sizeRelative.replace('{percent}', String(Math.round(BODY_SPECS[kind].scale * 100)))}
      </p>
    </Dialog>
  );
}
