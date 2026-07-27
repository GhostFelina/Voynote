'use client';

import { useState } from 'react';

import type { GargantuaSettings } from '@voynote/canvas';

/**
 * The board's visual controls.
 *
 * Two groups, and they are deliberately separated because they answer different
 * questions. *The field* — how loud the neurons glow and how visible the
 * synapses are — is about reading the graph: some people navigate by the links
 * and want them bright, others find anything but the notes a distraction, and
 * neither is wrong. *The hole* is about how one object looks, and it is here
 * rather than in a preferences dialog because every one of these values changes
 * the picture live, and a control you cannot see the effect of is a control you
 * cannot set.
 *
 * Everything is a plain range input. Sliders are the honest widget for a
 * continuous physical quantity, and the numbers are shown because someone who
 * finds a grade they like will want to write it down.
 */

export interface CanvasControlStrings {
  customise: string;
  field: string;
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
}

export interface FieldSettings {
  glowStrength: number;
  linkStrength: number;
}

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

export function CanvasControls({
  strings,
  field,
  onFieldChange,
  gargantua,
  onGargantuaChange,
  onReset,
}: {
  strings: CanvasControlStrings;
  field: FieldSettings;
  onFieldChange: (patch: Partial<FieldSettings>) => void;
  gargantua: GargantuaSettings;
  onGargantuaChange: (patch: Partial<GargantuaSettings>) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
      {open ? (
        <div className="glass mb-2 w-[19rem] rounded-2xl p-3.5">
          <Group label={strings.field}>
            <Slider
              label={strings.glow}
              value={field.glowStrength}
              min={0}
              max={2}
              step={0.05}
              onChange={(glowStrength) => onFieldChange({ glowStrength })}
            />
            <Slider
              label={strings.connections}
              value={field.linkStrength}
              min={0}
              max={2}
              step={0.05}
              onChange={(linkStrength) => onFieldChange({ linkStrength })}
            />
          </Group>

          <Group label={strings.gargantua}>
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
            <Slider
              label={strings.inclination}
              value={gargantua.inclination}
              min={0.5}
              max={40}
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

            <div className="mt-2">
              <span className="text-[11px] text-ink-dim">{strings.colour}</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ACCENTS.map((accent) => (
                  <button
                    key={accent.name}
                    type="button"
                    onClick={() => onGargantuaChange({ accent: accent.hex })}
                    aria-label={accent.name}
                    aria-pressed={gargantua.accent === accent.hex}
                    className="h-5 w-5 rounded-full transition-transform hover:scale-110"
                    style={{
                      background: accent.hex,
                      boxShadow:
                        gargantua.accent === accent.hex
                          ? `0 0 0 2px #000, 0 0 0 3.5px ${accent.hex}`
                          : 'none',
                    }}
                  />
                ))}
              </div>
            </div>
          </Group>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 rounded-lg bg-overlay py-1.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-raised"
            >
              {strings.done}
            </button>
            <button
              type="button"
              onClick={onReset}
              className="rounded-lg px-3 py-1.5 text-[12.5px] text-ink-dim transition-colors hover:bg-overlay hover:text-ink"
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
        className="glass mx-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium text-ink-soft transition-colors hover:text-ink"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
          <path
            d="M2 5h12M2 11h12"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="6" cy="5" r="1.8" fill="currentColor" />
          <circle cx="10.5" cy="11" r="1.8" fill="currentColor" />
        </svg>
        {strings.customise}
      </button>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mb-3 last:mb-0">
      <h3 className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-dim">
        {label}
      </h3>
      {children}
    </section>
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
        <span className="text-[11.5px] text-ink-soft">{label}</span>
        <span className="font-mono text-[10.5px] tabular-nums text-ink-dim">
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
        className="mt-0.5 h-1 w-full cursor-pointer appearance-none rounded-full bg-overlay accent-neuron-violet"
      />
    </label>
  );
}
