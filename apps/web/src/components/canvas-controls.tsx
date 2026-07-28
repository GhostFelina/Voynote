'use client';

import { useState } from 'react';

import type { GargantuaSettings } from '@voynote/canvas';
import { GALAXY_COLORS, GALAXY_CORES, coreOf } from '@voynote/core';
import type { Galaxy, GalaxyCore } from '@voynote/core';

/**
 * The board's visual controls.
 *
 * Organised by **object**, not by property. An earlier version was one long
 * column of sliders, which is the arrangement that always suggests itself and
 * always ends up wrong: by the eighth slider nobody can remember which of them
 * belongs to the hole and which to the star field, and two controls called
 * "brightness" sit next to each other meaning entirely different things.
 *
 * So you pick the thing first — the black hole, a galaxy, the stars, the
 * connections — and then see only what that thing can do. It is more clicks and
 * far less reading, which is the right trade for a panel you open to make one
 * change and then close.
 *
 * The galaxy tab carries a picker rather than acting on "the current galaxy",
 * because this panel lives on the canvas where there may not be a current
 * anything. Choosing a galaxy here is also how you choose what sits at its
 * centre.
 */

export interface CanvasControlStrings {
  customise: string;
  glow: string;
  connections: string;
  gargantua: string;
  brightness: string;
  discSpeed: string;
  inclination: string;
  doppler: string;
  starDensity: string;
  colour: string;
  lensing: string;
  reset: string;
  done: string;
  stars: string;
  axons: string;
  ownColour: string;
  centre: string;
  galaxies: string;
  rename: string;
  coreBlackhole: string;
  coreSun: string;
  corePulsar: string;
  coreBinary: string;
}

export interface FieldSettings {
  glowStrength: number;
  linkStrength: number;
  /** `null` keeps every connection's own colour. */
  linkColor: string | null;
  axonStrength: number;
  /** Density of the deep-sky backdrop. */
  skyDensity: number;
}

export const DEFAULT_FIELD: FieldSettings = {
  glowStrength: 1,
  // Connection light is intentionally dormant for the current visual system.
  // Relationships remain in the graph and can be brought back after a calmer
  // interaction language is designed; they simply do not paint by default.
  linkStrength: 0,
  linkColor: null,
  axonStrength: 0,
  skyDensity: 1,
};

/** Accents offered for the disc, matching BlackHolock's own set. */
const ACCENTS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'crimson', hex: '#FF5733' },
  { name: 'ember', hex: '#FF7A1A' },
  { name: 'solar', hex: '#FFB020' },
  { name: 'gold', hex: '#FFD36B' },
  { name: 'rust', hex: '#C2410C' },
  { name: 'ion', hex: '#38BDF8' },
  { name: 'aurora', hex: '#34D399' },
  { name: 'violet', hex: '#A78BFA' },
];

/**
 * Colours a connection can be forced to.
 *
 * White leads, because it is the one people reach for: at reading distance a
 * web of nine inherited hues is noise, and a single white web is structure.
 */
const LINK_COLORS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'white', hex: '#FFFFFF' },
  { name: 'ice', hex: '#CFE3FF' },
  { name: 'violet', hex: '#7C5CFF' },
  { name: 'cyan', hex: '#22D3EE' },
  { name: 'lime', hex: '#A3E635' },
  { name: 'amber', hex: '#FBBF24' },
  { name: 'rose', hex: '#FB7185' },
  { name: 'slate', hex: '#94A3B8' },
];

type Tab = 'hole' | 'galaxy' | 'stars' | 'links';

export function CanvasControls({
  strings,
  field,
  onFieldChange,
  gargantua,
  onGargantuaChange,
  galaxies,
  onUpdateGalaxy,
  onReset,
}: {
  strings: CanvasControlStrings;
  field: FieldSettings;
  onFieldChange: (patch: Partial<FieldSettings>) => void;
  gargantua: GargantuaSettings;
  onGargantuaChange: (patch: Partial<GargantuaSettings>) => void;
  galaxies: Galaxy[];
  onUpdateGalaxy: (id: string, patch: Partial<Galaxy>) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('hole');
  const [galaxyId, setGalaxyId] = useState<string | null>(null);

  const selected = galaxies.find((galaxy) => galaxy.id === galaxyId) ?? galaxies[0] ?? null;

  const coreNames: Record<GalaxyCore, string> = {
    blackhole: strings.coreBlackhole,
    sun: strings.coreSun,
    pulsar: strings.corePulsar,
    binary: strings.coreBinary,
  };

  return (
    <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      {open ? (
        <div className="glass mb-2 max-h-[70vh] w-[21rem] overflow-y-auto rounded-2xl p-3">
          <div
            role="tablist"
            aria-label={strings.customise}
            className="bg-void/50 mb-3 flex gap-0.5 rounded-xl p-0.5"
          >
            <TabButton active={tab === 'hole'} onClick={() => setTab('hole')}>
              {strings.gargantua}
            </TabButton>
            <TabButton active={tab === 'galaxy'} onClick={() => setTab('galaxy')}>
              {strings.galaxies}
            </TabButton>
            <TabButton active={tab === 'stars'} onClick={() => setTab('stars')}>
              {strings.stars}
            </TabButton>
            <TabButton active={tab === 'links'} onClick={() => setTab('links')}>
              {strings.connections}
            </TabButton>
          </div>

          {tab === 'hole' ? (
            <>
              <Slider
                label={strings.brightness}
                value={gargantua.discBrightness}
                min={0}
                max={4}
                step={0.05}
                onChange={(discBrightness) => onGargantuaChange({ discBrightness })}
              />
              <Slider
                label={strings.discSpeed}
                value={gargantua.discSpeed}
                min={0}
                max={6}
                step={0.1}
                onChange={(discSpeed) => onGargantuaChange({ discSpeed })}
              />
              {/*
                Up to 80°, not 40°. The film's Gargantua is seen almost exactly
                edge-on, which is where the default sits — but the control is
                there to *leave* that, and stopping at 40 never reached a view
                from properly above, where the disc opens into a full ring.
              */}
              <Slider
                label={strings.inclination}
                value={gargantua.inclination}
                min={0.5}
                max={80}
                step={0.5}
                unit="°"
                onChange={(inclination) => onGargantuaChange({ inclination })}
              />
              <Slider
                label={strings.doppler}
                value={gargantua.doppler}
                min={0}
                max={1}
                step={0.01}
                onChange={(doppler) => onGargantuaChange({ doppler })}
              />
              {/* The sky the hole bends — distinct from the board's backdrop. */}
              <Slider
                label={strings.starDensity}
                value={gargantua.starDensity}
                min={0}
                max={2}
                step={0.05}
                onChange={(starDensity) => onGargantuaChange({ starDensity })}
              />
              <Slider
                label={strings.lensing}
                value={gargantua.intensity}
                min={0.1}
                max={1}
                step={0.01}
                onChange={(intensity) => onGargantuaChange({ intensity })}
              />
              <Slider
                label={strings.glow}
                value={gargantua.bloom}
                min={0}
                max={1}
                step={0.01}
                onChange={(bloom) => onGargantuaChange({ bloom })}
              />
              <Swatches
                label={strings.colour}
                options={ACCENTS}
                value={gargantua.accent}
                onChange={(accent) => onGargantuaChange({ accent })}
              />
            </>
          ) : null}

          {tab === 'galaxy' ? (
            selected ? (
              <>
                <label className="mb-2 block">
                  <span className="text-ink-dim text-[11px]">{strings.galaxies}</span>
                  <select
                    value={selected.id}
                    onChange={(event) => setGalaxyId(event.target.value)}
                    className="bg-void/60 text-ink focus:ring-neuron-violet mt-1 w-full rounded-lg px-2 py-1.5 text-[13px] focus:ring-1 focus:outline-none"
                  >
                    {galaxies.map((galaxy) => (
                      <option key={galaxy.id} value={galaxy.id}>
                        {galaxy.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="mb-2 block">
                  <span className="text-ink-dim text-[11px]">{strings.rename}</span>
                  <input
                    value={selected.name}
                    onChange={(event) => onUpdateGalaxy(selected.id, { name: event.target.value })}
                    className="bg-void/60 text-ink focus:ring-neuron-violet mt-1 w-full rounded-lg px-2 py-1.5 text-[13px] focus:ring-1 focus:outline-none"
                  />
                </label>

                {/*
                  What sits at the centre. Unset means "whatever the id hashes
                  to", which is what gives a new board its variety without
                  anyone having to choose nine times — so choosing here is a
                  deliberate override, not a default being filled in.
                */}
                <div className="mb-2">
                  <span className="text-ink-dim text-[11px]">{strings.centre}</span>
                  <div className="mt-1 grid grid-cols-2 gap-1">
                    {GALAXY_CORES.map((core) => (
                      <button
                        key={core}
                        type="button"
                        onClick={() => onUpdateGalaxy(selected.id, { core })}
                        aria-pressed={coreOf(selected) === core}
                        className={`rounded-lg px-2 py-1.5 text-[12px] transition-colors ${
                          coreOf(selected) === core
                            ? 'bg-neuron-violet/25 text-ink'
                            : 'bg-void/40 text-ink-dim hover:bg-overlay hover:text-ink'
                        }`}
                      >
                        {coreNames[core]}
                      </button>
                    ))}
                  </div>
                </div>

                <Swatches
                  label={strings.colour}
                  options={GALAXY_COLORS.map((hex) => ({ name: hex, hex }))}
                  value={selected.color}
                  onChange={(color) => onUpdateGalaxy(selected.id, { color })}
                />

                <Slider
                  label={strings.glow}
                  value={selected.glow ?? 1}
                  min={0}
                  max={2}
                  step={0.05}
                  onChange={(glow) => onUpdateGalaxy(selected.id, { glow })}
                />
              </>
            ) : (
              <p className="text-ink-dim px-1 py-6 text-center text-[12.5px]">—</p>
            )
          ) : null}

          {tab === 'stars' ? (
            <>
              <Slider
                label={strings.glow}
                value={field.glowStrength}
                min={0}
                max={2}
                step={0.05}
                onChange={(glowStrength) => onFieldChange({ glowStrength })}
              />
              {/* The board's own sky, independent of the black hole. */}
              <Slider
                label={strings.starDensity}
                value={field.skyDensity}
                min={0}
                max={2}
                step={0.05}
                onChange={(skyDensity) => onFieldChange({ skyDensity })}
              />
            </>
          ) : null}

          {tab === 'links' ? (
            <>
              <Slider
                label={strings.connections}
                value={field.linkStrength}
                min={0}
                max={2}
                step={0.05}
                onChange={(linkStrength) => onFieldChange({ linkStrength })}
              />
              <Slider
                label={strings.axons}
                value={field.axonStrength}
                min={0}
                max={2}
                step={0.05}
                onChange={(axonStrength) => onFieldChange({ axonStrength })}
              />

              <div className="mt-2">
                <span className="text-ink-dim text-[11px]">{strings.colour}</span>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {/* Back to per-edge colour — the state the board starts in. */}
                  <button
                    type="button"
                    onClick={() => onFieldChange({ linkColor: null })}
                    aria-pressed={field.linkColor === null}
                    className={`rounded-full px-2 py-1 text-[11px] transition-colors ${
                      field.linkColor === null
                        ? 'bg-neuron-violet/25 text-ink'
                        : 'bg-void/40 text-ink-dim hover:text-ink'
                    }`}
                  >
                    {strings.ownColour}
                  </button>
                  {LINK_COLORS.map((option) => (
                    <button
                      key={option.name}
                      type="button"
                      onClick={() => onFieldChange({ linkColor: option.hex })}
                      aria-label={option.name}
                      aria-pressed={field.linkColor === option.hex}
                      className="h-5 w-5 rounded-full transition-transform hover:scale-110"
                      style={{
                        background: option.hex,
                        boxShadow:
                          field.linkColor === option.hex
                            ? `0 0 0 2px #000, 0 0 0 3.5px ${option.hex}`
                            : 'none',
                      }}
                    />
                  ))}
                </div>
              </div>
            </>
          ) : null}

          <div className="border-line mt-3 flex gap-2 border-t pt-2.5">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="bg-overlay text-ink hover:bg-raised flex-1 rounded-lg py-1.5 text-[12.5px] font-medium transition-colors"
            >
              {strings.done}
            </button>
            <button
              type="button"
              onClick={onReset}
              className="text-ink-dim hover:bg-overlay hover:text-ink rounded-lg px-3 py-1.5 text-[12.5px] transition-colors"
            >
              {strings.reset}
            </button>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="glass text-ink-soft hover:text-ink mx-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium transition-colors"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M2 5h12M2 11h12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="6" cy="5" r="1.8" fill="currentColor" />
          <circle cx="10.5" cy="11" r="1.8" fill="currentColor" />
        </svg>
        {strings.customise}
      </button>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`min-w-0 flex-1 truncate rounded-[10px] px-1.5 py-1.5 text-[11.5px] font-medium transition-colors ${
        active ? 'bg-overlay text-ink' : 'text-ink-dim hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

function Swatches({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ name: string; hex: string }>;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="mt-2">
      <span className="text-ink-dim text-[11px]">{label}</span>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option.hex}
            type="button"
            onClick={() => onChange(option.hex)}
            aria-label={option.name}
            aria-pressed={value === option.hex}
            className="h-5 w-5 rounded-full transition-transform hover:scale-110"
            style={{
              background: option.hex,
              boxShadow:
                value === option.hex ? `0 0 0 2px #000, 0 0 0 3.5px ${option.hex}` : 'none',
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (next: number) => void;
}) {
  return (
    <label className="mb-1.5 block">
      <span className="flex items-baseline justify-between">
        <span className="text-ink-soft text-[11.5px]">{label}</span>
        <span className="text-ink-dim font-mono text-[10.5px] tabular-nums">
          {value.toFixed(step < 0.1 ? 2 : 1)}
          {unit ?? ''}
        </span>
      </span>
      <input
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(Number(event.target.value))}
        className="bg-overlay accent-neuron-violet mt-0.5 h-1 w-full cursor-pointer appearance-none rounded-full"
      />
    </label>
  );
}
