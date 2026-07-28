'use client';

import { BODY_SPECS, bodySeed, type CelestialBody } from '@voynote/core';

import { BodyOrb } from './celestial-preview';

/**
 * The pieces of the home screen that have to be alive.
 *
 * Everything else on that page is static HTML the browser can paint before any
 * script runs, which is the right default for a marketing page. These two are
 * the exceptions, and both earn it the same way: they are the product, not a
 * picture of the product.
 *
 * That is the whole argument of the page. A landing page for a note-taking app
 * can show a screenshot of some notes and nobody learns anything, because
 * everybody already knows what notes look like. The claim being made here is
 * unusual enough — *your folders are galaxies and your notes are worlds* — that
 * asserting it in a headline is worthless. It has to be demonstrated, with the
 * same renderer, or it reads as a metaphor somebody wrote rather than a thing
 * that exists.
 */

/**
 * A row of real, turning worlds.
 *
 * Six of the eleven kinds, chosen to span the range rather than to be pretty:
 * an ocean world, a ringed giant, an ice giant, a molten one, an airless moon
 * and a comet. Somebody scrolling past should be able to tell at a glance that
 * these are not six tints of one sphere.
 *
 * Sized generously and staggered in the seed so no two share a surface. The
 * seeds are fixed constants rather than random, so the page looks the same to
 * everyone and the same on every reload — a marketing surface that reshuffles
 * itself is a marketing surface nobody can point at.
 */
const SHOWCASE: ReadonlyArray<{ kind: CelestialBody; seed: string }> = [
  { kind: 'terran', seed: 'voynote-terran-01' },
  { kind: 'ringed', seed: 'voynote-ringed-04' },
  { kind: 'iceGiant', seed: 'voynote-ice-07' },
  { kind: 'lava', seed: 'voynote-lava-02' },
  { kind: 'barren', seed: 'voynote-barren-09' },
  { kind: 'comet', seed: 'voynote-comet-03' },
];

export function BodyShowcase({ names }: { names: Record<CelestialBody, string> }) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-6">
      {SHOWCASE.map(({ kind, seed }) => (
        <li key={kind} className="flex flex-col items-center gap-3">
          {/*
            Sized in CSS below the canvas's own box so the orbs scale down on a
            phone without the backing store being rebuilt — the component sizes
            its buffer once from the `size` prop, and letting CSS shrink it is
            free where re-rendering it is not.
          */}
          <BodyOrb kind={kind} seed={bodySeed(seed)} size={120} className="max-w-full" />
          <span className="text-center text-[12.5px] leading-tight text-ink-soft">
            {names[kind]}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One world, large, with the thing that makes it that world named beside it.
 *
 * A single orb at the size it deserves. The showcase above answers "how many
 * kinds are there"; this answers "is any one of them actually good", and the
 * only way to answer that is to make it big enough to look at.
 */
export function BodyPortrait({
  kind,
  label,
  detail,
}: {
  kind: CelestialBody;
  label: string;
  detail: string;
}) {
  const spec = BODY_SPECS[kind];

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:gap-10">
      <BodyOrb kind={kind} seed={bodySeed(`voynote-portrait-${kind}`)} size={200} />
      <div className="text-center sm:text-left">
        <p className="text-[17px] font-medium tracking-[-0.015em] text-ink">{label}</p>
        <p className="mt-2 max-w-[34ch] text-[14px] leading-[1.65] text-ink-soft">{detail}</p>
        {/* The one honest technical detail: this has rings, or it does not. */}
        <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.16em] text-ink-dim">
          {spec.rings ? '· rings ·' : spec.moons > 0 ? '· moons ·' : '· airless ·'}
        </p>
      </div>
    </div>
  );
}
