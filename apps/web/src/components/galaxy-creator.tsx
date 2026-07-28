'use client';

import { useMemo, useState } from 'react';

import {
  GALAXY_COLORS,
  GALAXY_CORES,
  GALAXY_SHAPES,
  nextGalaxyStyle,
  type GalaxyCore,
  type GalaxyShape,
} from '@voynote/core';

import { GalaxyOrb } from './celestial-preview';
import { Dialog } from './dialog';

/**
 * Create a galaxy — the thing that used to be a folder.
 *
 * Three decisions, and they are deliberately not three dropdowns:
 *
 *  - **Shape** decides what the region looks like from across the board. At
 *    galaxy zoom this is the only thing you can see, so it is the closest thing
 *    this product has to a folder icon — and unlike an icon it is *readable at
 *    the size it is actually seen*, which is the whole reason folder icons fail
 *    on a canvas.
 *  - **Core** decides what sits at the centre. Four of them, with genuinely
 *    different physics, so a region becomes recognisable the way a
 *    constellation is: by its brightest thing.
 *  - **Colour**, which everything else inherits.
 *
 * All three are shown against one live preview rather than previewed
 * separately, because they interact: a black hole reads completely differently
 * inside a sparse cluster than inside a bright spiral, and picking them from
 * three isolated menus means discovering that only after the galaxy exists.
 */

export interface GalaxyCreatorStrings {
  chooseGalaxy: string;
  create: string;
  cancel: string;
  random: string;
  name: string;
  shape: string;
  core: string;
  colour: string;
  newGalaxy: string;
  shapeNames: Record<GalaxyShape, string>;
  coreNames: Record<GalaxyCore, string>;
}

export interface GalaxyDraft {
  name: string;
  shape: GalaxyShape;
  core: GalaxyCore;
  color: string;
}

export function GalaxyCreator({
  strings,
  existingCount,
  onCreate,
  onClose,
}: {
  strings: GalaxyCreatorStrings;
  /** How many galaxies the board already has, for the default style and name. */
  existingCount: number;
  onCreate: (draft: GalaxyDraft) => void;
  onClose: () => void;
}) {
  // The defaults are the ones the board would have chosen on its own, so
  // pressing Create immediately produces exactly what the old one-click button
  // produced. Choosing is an option, never a toll.
  const suggested = useMemo(() => nextGalaxyStyle(existingCount), [existingCount]);

  const [name, setName] = useState(`${strings.newGalaxy} ${existingCount + 1}`);
  const [shape, setShape] = useState<GalaxyShape>(suggested.shape);
  const [core, setCore] = useState<GalaxyCore>(GALAXY_CORES[existingCount % GALAXY_CORES.length]!);
  const [color, setColor] = useState<string>(suggested.color);

  const randomise = () => {
    setShape(GALAXY_SHAPES[Math.floor(Math.random() * GALAXY_SHAPES.length)]!);
    setCore(GALAXY_CORES[Math.floor(Math.random() * GALAXY_CORES.length)]!);
    setColor(GALAXY_COLORS[Math.floor(Math.random() * GALAXY_COLORS.length)]!);
  };

  return (
    <Dialog
      title={strings.chooseGalaxy}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={randomise} className="btn-ghost !px-4 !py-2 !text-[13px]">
            {strings.random}
          </button>
          <button type="button" onClick={onClose} className="btn-ghost !px-4 !py-2 !text-[13px]">
            {strings.cancel}
          </button>
          <button
            type="button"
            onClick={() => onCreate({ name: name.trim() || strings.newGalaxy, shape, core, color })}
            className="btn-primary !px-5 !py-2 !text-[13px]"
          >
            {strings.create}
          </button>
        </>
      }
    >
      <div className="flex flex-col items-center pb-6">
        <GalaxyOrb shape={shape} core={core} color={color} size={168} />
      </div>

      {/* --- name --------------------------------------------------- */}
      <label className="block pb-6">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink-dim">
          {strings.name}
        </span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          className="mt-2 w-full rounded-lg border border-line bg-raised px-3 py-2 text-[14px] text-ink outline-none transition-colors focus:border-line-strong"
        />
      </label>

      {/* --- shape -------------------------------------------------- */}
      <Choice label={strings.shape}>
        {GALAXY_SHAPES.map((candidate) => (
          <Tile
            key={candidate}
            selected={candidate === shape}
            label={strings.shapeNames[candidate]}
            onSelect={() => setShape(candidate)}
          >
            {/* Each tile previews its own shape with the *current* core and
                colour, so the row answers "what would this shape look like for
                the galaxy I am building" rather than "what is a spiral". */}
            <GalaxyOrb shape={candidate} core={core} color={color} size={54} />
          </Tile>
        ))}
      </Choice>

      {/* --- core --------------------------------------------------- */}
      <Choice label={strings.core}>
        {GALAXY_CORES.map((candidate) => (
          <Tile
            key={candidate}
            selected={candidate === core}
            label={strings.coreNames[candidate]}
            onSelect={() => setCore(candidate)}
          >
            <GalaxyOrb shape={shape} core={candidate} color={color} size={54} />
          </Tile>
        ))}
      </Choice>

      {/* --- colour ------------------------------------------------- */}
      <section className="border-t border-line pt-5">
        <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink-dim">
          {strings.colour}
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {GALAXY_COLORS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              onClick={() => setColor(candidate)}
              aria-label={candidate}
              aria-pressed={candidate === color}
              className={`h-7 w-7 rounded-full transition-transform ${
                candidate === color
                  ? 'ring-2 ring-ink ring-offset-2 ring-offset-raised'
                  : 'hover:scale-110'
              }`}
              style={{ background: candidate }}
            />
          ))}
        </div>
      </section>
    </Dialog>
  );
}

function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pb-6 pt-5">
      <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink-dim">{label}</h3>
      <div className="mt-3 grid grid-cols-4 gap-2">{children}</div>
    </section>
  );
}

function Tile({
  selected,
  label,
  onSelect,
  children,
}: {
  selected: boolean;
  label: string;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2.5 transition-colors ${
        selected
          ? 'border-neuron-violet bg-overlay'
          : 'border-transparent hover:border-line hover:bg-raised/60'
      }`}
    >
      {children}
      <span
        className={`text-center text-[11px] leading-tight ${selected ? 'text-ink' : 'text-ink-soft'}`}
      >
        {label}
      </span>
    </button>
  );
}
