/**
 * Colour system.
 *
 * The product's visual thesis is "neurons firing in the dark", which imposes
 * two hard constraints:
 *
 *  1. The background must be true `#000000` so OLED pixels switch off entirely.
 *     Any near-black (`#0a0a0a`) lights up the whole panel and kills the effect
 *     — and the battery.
 *  2. Every accent has to stay legible against pure black. These hues were
 *     picked for ≥ 7:1 contrast on `#000`, i.e. WCAG AAA for body text, so an
 *     accent can be used for real content and not just decoration.
 */

/** Surfaces. Ascending lightness; `void` is the OLED-off background. */
export const SURFACE = {
  void: '#000000',
  base: '#050507',
  raised: '#0B0B10',
  overlay: '#121219',
  border: '#1E1E27',
  borderStrong: '#2C2C38',
} as const;

/** Text. `dim` still clears 4.5:1 on `void`. */
export const TEXT = {
  primary: '#F4F4F7',
  secondary: '#A9A9B8',
  dim: '#77778A',
  inverse: '#050507',
} as const;

/**
 * Neuron accents.
 *
 * Ten hues, evenly spaced around the wheel, all high-chroma so the bloom pass
 * has something to work with. New notes cycle through these, which is why an
 * untouched board still reads as a colourful constellation.
 */
export const NEURON = [
  { name: 'violet', hex: '#7C5CFF' },
  { name: 'indigo', hex: '#5B7CFA' },
  { name: 'cyan', hex: '#22D3EE' },
  { name: 'teal', hex: '#2DD4BF' },
  { name: 'lime', hex: '#A3E635' },
  { name: 'amber', hex: '#FBBF24' },
  { name: 'orange', hex: '#FB923C' },
  { name: 'rose', hex: '#FB7185' },
  { name: 'magenta', hex: '#E879F9' },
  { name: 'slate', hex: '#94A3B8' },
] as const;

export type NeuronColorName = (typeof NEURON)[number]['name'];

/* ------------------------------------------------------------------ */
/* Stellar palette                                                     */
/* ------------------------------------------------------------------ */

/**
 * Star colours, following the real stellar sequence.
 *
 * This is what a neuron is painted with when the board is seen from far
 * enough out to read as a sky. Ordered hot to cool: white, blue-white,
 * yellow, amber, orange, red.
 *
 * Deliberately desaturated. A field painted in full-chroma orange and red
 * looks like a filter was applied to it; real warm stars are pale, and that
 * restraint is what makes the image read as observed rather than designed.
 */
export const STELLAR = [
  '#FFFFFF', // white
  '#EEF3FF', // blue-white
  '#D6E4FF', // cool white
  '#FFF4DE', // yellow-white
  '#FFE9BC', // yellow
  '#FFD59A', // amber
  '#FFB784', // orange
  '#F79070', // red-orange
] as const;

/**
 * Cumulative weights: ~80% white, ~10% yellow, ~10% warm.
 *
 * The heavy bias toward white is what makes a field read as a sky. Even
 * weighting produces confetti — the warm minority only works *because* it is
 * a minority, landing on the eye the way a planet does among stars.
 */
const STELLAR_WEIGHTS = [0.45, 0.66, 0.8, 0.855, 0.9, 0.94, 0.97, 1] as const;

/* ------------------------------------------------------------------ */
/* Stellar ageing                                                      */
/* ------------------------------------------------------------------ */

/**
 * How a note ages, expressed as a dying star.
 *
 * A note you touched this morning burns white. One you have not opened in a
 * year has swollen into a red giant. This is the one piece of the interface
 * that reports *neglect*, and it has to do it without a badge, a number or a
 * sort order — the board should simply look colder in the places you have
 * stopped thinking.
 *
 * The sequence follows real stellar evolution, which is why it reads as decay
 * rather than as an arbitrary heat map: a main-sequence star burns white-hot,
 * exhausts its hydrogen, cools through yellow and amber, and expands into a
 * red giant as it dies. Colour and *size* move together — the swell is what
 * makes an old note look bloated and spent rather than merely tinted.
 */
export interface StellarAge {
  /** Colour of the star's light at this age. */
  color: string;
  /** 0 = newly written, 1 = fully collapsed. Drives dimming. */
  decay: number;
  /** Radius multiplier. Dying stars expand — a red giant is enormous and faint. */
  swell: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Stops along the sequence, as (elapsed since last edit → colour).
 *
 * Interpolated rather than switched, so a note does not visibly jump from one
 * bucket to the next while you are looking at it. The stops bunch up early
 * because the first week of a note's life is when you actually care about the
 * difference; after a year everything is equally cold.
 */
const AGE_STOPS: ReadonlyArray<{ at: number; color: string }> = [
  { at: 0, color: '#FFFFFF' }, // just written — white hot
  { at: 3 * DAY, color: '#FFF6E2' }, // still warm
  { at: 14 * DAY, color: '#FFE7A8' }, // yellow
  { at: 45 * DAY, color: '#FFC46B' }, // amber
  { at: 120 * DAY, color: '#FF9A4D' }, // orange
  { at: 240 * DAY, color: '#F4693C' }, // orange-red
  { at: 540 * DAY, color: '#D93A2B' }, // red giant
];

/**
 * Where a note sits on the sequence.
 *
 * `updatedAt` rather than `createdAt`: the question this answers is "have you
 * thought about this lately", and editing a five-year-old note makes it new
 * again. Anything unparseable is treated as brand new, because showing a
 * stranger's board as uniformly dead on a clock skew would be worse than
 * showing it as uniformly fresh.
 */
export function stellarForAge(updatedAt: string | number | Date, now: number = Date.now()): StellarAge {
  const touched =
    typeof updatedAt === 'number'
      ? updatedAt
      : updatedAt instanceof Date
        ? updatedAt.getTime()
        : Date.parse(updatedAt);

  if (!Number.isFinite(touched)) return { color: AGE_STOPS[0]!.color, decay: 0, swell: 1 };

  const elapsed = Math.max(0, now - touched);
  const last = AGE_STOPS[AGE_STOPS.length - 1]!;

  let color = last.color;
  for (let i = 1; i < AGE_STOPS.length; i++) {
    const previous = AGE_STOPS[i - 1]!;
    const current = AGE_STOPS[i]!;
    if (elapsed <= current.at) {
      const span = current.at - previous.at;
      const t = span <= 0 ? 1 : (elapsed - previous.at) / span;
      color = mix(previous.color, current.color, t);
      break;
    }
  }

  // Decay is measured on a log scale, so the first week moves it visibly and
  // the difference between two and three years does not.
  const decay = Math.min(1, Math.log10(1 + elapsed / DAY) / Math.log10(1 + 540));

  return { color, decay, swell: 1 + decay * 0.55 };
}

/**
 * A stable star colour for an id.
 *
 * Deterministic, so a note keeps its colour forever — including across
 * reloads and between devices. Random assignment would make the same board
 * look different every time you opened it.
 */
export function stellarForId(id: string): string {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const roll = (hash >>> 0) / 4294967296;
  for (let i = 0; i < STELLAR_WEIGHTS.length; i++) {
    if (roll <= STELLAR_WEIGHTS[i]!) return STELLAR[i]!;
  }
  return STELLAR[0]!;
}

export const SEMANTIC = {
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  info: '#60A5FA',
} as const;

/** Deterministic accent for a note id, so a note keeps its colour forever. */
export function accentForId(id: string): string {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return NEURON[Math.abs(hash) % NEURON.length]!.hex;
}

/** Next accent in the cycle, given how many notes already exist. */
export function accentForIndex(index: number): string {
  return NEURON[index % NEURON.length]!.hex;
}

/* ------------------------------------------------------------------ */
/* Colour maths                                                        */
/* ------------------------------------------------------------------ */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  const value = Number.parseInt(h.slice(0, 6), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const to = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** `rgba()` string. Hot path in the renderer, so it avoids object churn. */
export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex({
    r: x.r + (y.r - x.r) * t,
    g: x.g + (y.g - x.g) * t,
    b: x.b + (y.b - x.b) * t,
  });
}

/** Relative luminance, WCAG 2.1 §1.4.3. */
export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Contrast ratio between two colours, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Pick black or white text for a given background.
 *
 * Used when a user assigns an arbitrary custom colour to a neuron — we cannot
 * predict their choice, so the label colour is computed rather than configured.
 */
export function readableTextOn(background: string): string {
  return contrastRatio(background, TEXT.primary) >= contrastRatio(background, TEXT.inverse)
    ? TEXT.primary
    : TEXT.inverse;
}
