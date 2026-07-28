/**
 * Celestial bodies — what a note *is*.
 *
 * The product used to say a note was a neuron. That metaphor bought one thing
 * (a note is small and connects to others) and cost a great deal: a neuron has
 * no interior, nothing to approach, and nothing that distinguishes one from
 * another except position. A field of a hundred identical dots is a diagram of
 * a brain, and a diagram is finished the moment you have understood it.
 *
 * A note is a **body in space** instead. That single substitution is what makes
 * zooming worth doing: from far out a body is a point of light like every other
 * point of light, and as you approach it resolves into an object with a
 * surface, weather, rings, a moon — something that was always there and that
 * you had simply been too far away to see. Nothing about the *data* changes.
 * What changes is that the canvas now has a reason to be looked at closely.
 *
 * ### Why these are generated rather than drawn
 *
 * Every surface in this file is produced from a seed by
 * `packages/canvas/src/bodies.ts`. There is no image asset anywhere in the
 * pipeline, and that is a design decision rather than a licensing convenience:
 *
 *  - A bitmap of a planet is one planet. Two hundred notes would be two
 *    hundred copies of eleven pictures, and the eye finds a repeat in a field
 *    of repeats immediately.
 *  - A bitmap has a resolution. The canvas zooms from 0.02 to 8 — four hundred
 *    fold — and any texture large enough to survive the near end is far too
 *    large to hold two hundred of at the far end.
 *  - A generated surface is seeded from the note's id, so *this* note has
 *    *that* storm band forever, on every device, and no two notes are alike.
 *
 * ### Why the taxonomy is closed
 *
 * Eleven kinds, fixed, mirrored by a CHECK constraint. An open string field
 * would mean the renderer needs a fallback branch that will one day be the only
 * branch anyone sees. Eleven is enough that a board looks like a real system
 * and small enough that a picker fits on one screen without scrolling.
 */

/* ------------------------------------------------------------------ */
/* Taxonomy                                                            */
/* ------------------------------------------------------------------ */

export const CELESTIAL_BODIES = [
  'terran', // ocean world with continents and weather
  'gasGiant', // banded giant with a persistent storm
  'ringed', // giant with a ring system
  'iceGiant', // pale, methane-blue, faintly banded
  'lava', // molten crust, cooling into black plates
  'desert', // dune-banded rock, no water
  'barren', // airless and cratered — a moon
  'star', // a small sun, granulated and emitting
  'comet', // nucleus, coma, and two tails
  'meteor', // a rock mid-fall, ablating
  'asteroid', // irregular, tumbling, cratered
] as const;

export type CelestialBody = (typeof CELESTIAL_BODIES)[number];

/**
 * Which drawer of the picker a body lives in.
 *
 * Three groups rather than eleven flat tiles: a picker of eleven equal squares
 * is a colour swatch grid, and the user reads it as "pick a decoration". Three
 * named families say the choice means something — a world, a sun, or a
 * fragment — before any individual body has been looked at.
 */
export const BODY_FAMILIES = ['world', 'star', 'fragment'] as const;
export type BodyFamily = (typeof BODY_FAMILIES)[number];

/**
 * How a body's surface is generated.
 *
 * Names the *algorithm*, not the look: `bands` is latitudinal noise stretched
 * horizontally, `continents` is thresholded value noise, `craters` is stamped
 * discs with rim highlights. The renderer switches on this.
 */
export type SurfaceKind =
  | 'bands'
  | 'continents'
  | 'craters'
  | 'cracked'
  | 'dunes'
  | 'granulation'
  | 'rock';

export interface BodySpec {
  kind: CelestialBody;
  family: BodyFamily;
  /**
   * Surface colours, darkest first.
   *
   * Three to five stops. The generator interpolates between them by noise
   * value, so the count controls how banded the result reads: three stops give
   * a smooth world, five give a striped one.
   */
  palette: readonly string[];
  /**
   * Colour of the atmospheric rim, or `null` for an airless body.
   *
   * This is the single detail that separates a planet from a painted ball. Air
   * scatters light at the limb, so a world with an atmosphere has a bright
   * edge that is *brighter than its own surface* — and an airless one has a
   * knife-sharp terminator instead. Getting this wrong makes everything look
   * like a marble.
   */
  atmosphere: string | null;
  /** Ring system, drawn split so the back half passes behind the body. */
  rings: boolean;
  /** Radius relative to a standard world. A star is large, a fragment small. */
  scale: number;
  /**
   * Rotation rate multiplier.
   *
   * Giants spin fast (Jupiter's day is ten hours), rocks spin slowly. This is
   * not pedantry — the relative rates are what make a system of bodies read as
   * physical rather than as a set of icons all turning at one speed.
   */
  spin: number;
  surface: SurfaceKind;
  /** Emits its own light rather than reflecting a star's. */
  emissive: boolean;
  /** A trailing structure that always points away from the nearest star. */
  tail: 'none' | 'comet' | 'meteor';
  /** Satellites, drawn in orbit once close enough to see them. */
  moons: number;
  /** A hint for the picker, in case the name alone is not enough. */
  glyph: string;
}

/**
 * The eleven bodies.
 *
 * Palettes are sampled from real imagery rather than invented, which is why
 * none of them are saturated. Actual planets are pale — Jupiter is beige, Mars
 * is a dusty ochre, Neptune is the only genuinely vivid body in the solar
 * system and even it is closer to slate than to cyan. A board painted in
 * poster colours reads as a game; a board painted in these reads as observed.
 */
export const BODY_SPECS: Record<CelestialBody, BodySpec> = {
  terran: {
    kind: 'terran',
    family: 'world',
    palette: ['#0A1F3C', '#123A63', '#1E6B54', '#3E8C4A', '#C6B48A'],
    atmosphere: '#7FB6F0',
    rings: false,
    scale: 1,
    spin: 1,
    surface: 'continents',
    emissive: false,
    tail: 'none',
    moons: 1,
    glyph: '🜨',
  },
  gasGiant: {
    kind: 'gasGiant',
    family: 'world',
    palette: ['#6B4B32', '#9A7350', '#C8A379', '#E4CBA4', '#F2E3C8'],
    atmosphere: '#E8CFA6',
    rings: false,
    scale: 1.45,
    spin: 2.4,
    surface: 'bands',
    emissive: false,
    tail: 'none',
    moons: 2,
    glyph: '♃',
  },
  ringed: {
    kind: 'ringed',
    family: 'world',
    palette: ['#8A6A44', '#B8945F', '#D9BB86', '#EEDCB4', '#F7EED8'],
    atmosphere: '#EBD9AE',
    rings: true,
    scale: 1.35,
    spin: 2.2,
    surface: 'bands',
    emissive: false,
    tail: 'none',
    moons: 1,
    glyph: '♄',
  },
  iceGiant: {
    kind: 'iceGiant',
    family: 'world',
    palette: ['#123A62', '#1D5B8E', '#3B84B8', '#6FB0D6', '#A9D6EA'],
    atmosphere: '#8FCDEA',
    rings: false,
    scale: 1.2,
    spin: 1.8,
    surface: 'bands',
    emissive: false,
    tail: 'none',
    moons: 1,
    glyph: '♆',
  },
  lava: {
    kind: 'lava',
    family: 'world',
    palette: ['#160C0A', '#3A150E', '#7A2A12', '#D1521C', '#FFA94A'],
    // Thin and hot: a volcanic world's air is ash, so the limb smoulders
    // rather than scattering blue.
    atmosphere: '#FF7A3C',
    rings: false,
    scale: 0.95,
    spin: 0.8,
    surface: 'cracked',
    emissive: false,
    tail: 'none',
    moons: 0,
    glyph: '🜂',
  },
  desert: {
    kind: 'desert',
    family: 'world',
    palette: ['#3E2418', '#6B3D24', '#9E6238', '#C89055', '#E6C08A'],
    atmosphere: '#D79A63',
    rings: false,
    scale: 0.9,
    spin: 1,
    surface: 'dunes',
    emissive: false,
    tail: 'none',
    moons: 0,
    glyph: '♂',
  },
  barren: {
    kind: 'barren',
    family: 'world',
    palette: ['#1B1B20', '#3A3A42', '#5C5C66', '#82828E', '#AFAFB8'],
    // Airless. The terminator on a body with no atmosphere is a hard line,
    // and that hardness is the whole reason this body reads as a moon.
    atmosphere: null,
    rings: false,
    scale: 0.72,
    spin: 0.5,
    surface: 'craters',
    emissive: false,
    tail: 'none',
    moons: 0,
    glyph: '☾',
  },
  star: {
    kind: 'star',
    family: 'star',
    palette: ['#FF9A3C', '#FFC061', '#FFE0A0', '#FFF3D6', '#FFFFFF'],
    atmosphere: '#FFD08A',
    rings: false,
    scale: 1.6,
    spin: 0.35,
    surface: 'granulation',
    emissive: true,
    tail: 'none',
    moons: 0,
    glyph: '☉',
  },
  comet: {
    kind: 'comet',
    family: 'fragment',
    palette: ['#1A2230', '#2E3B4E', '#4A5B71', '#7B8CA1', '#C3D2E2'],
    atmosphere: '#9FD8F0',
    rings: false,
    scale: 0.42,
    spin: 0.6,
    surface: 'rock',
    emissive: false,
    tail: 'comet',
    moons: 0,
    glyph: '☄',
  },
  meteor: {
    kind: 'meteor',
    family: 'fragment',
    palette: ['#17120F', '#302620', '#4E3A2C', '#7A5A3E', '#B08A5C'],
    atmosphere: null,
    rings: false,
    scale: 0.34,
    spin: 1.6,
    surface: 'rock',
    emissive: false,
    tail: 'meteor',
    moons: 0,
    glyph: '✦',
  },
  asteroid: {
    kind: 'asteroid',
    family: 'fragment',
    palette: ['#1C1C1F', '#33333A', '#4E4E56', '#6E6E78', '#93939E'],
    atmosphere: null,
    rings: false,
    scale: 0.38,
    spin: 2.8,
    surface: 'rock',
    emissive: false,
    tail: 'none',
    moons: 0,
    glyph: '⬦',
  },
};

/** The bodies in a family, in picker order. */
export function bodiesInFamily(family: BodyFamily): CelestialBody[] {
  return CELESTIAL_BODIES.filter((kind) => BODY_SPECS[kind].family === family);
}

export function specOf(kind: CelestialBody | undefined | null): BodySpec {
  return BODY_SPECS[kind ?? 'terran'] ?? BODY_SPECS.terran;
}

/* ------------------------------------------------------------------ */
/* Assignment                                                          */
/* ------------------------------------------------------------------ */

/**
 * How often each kind turns up when nobody has chosen.
 *
 * Weighted, not uniform, and the weights are the difference between a solar
 * system and a bag of marbles. A real system is mostly ordinary rock and gas
 * with a *few* remarkable objects in it, so a ringed giant is worth noticing
 * precisely because there are three of them and not thirty. Stars are rarest
 * of all: a note that outshines its own galaxy's core should be an event.
 */
const BODY_WEIGHTS: ReadonlyArray<readonly [CelestialBody, number]> = [
  ['terran', 20],
  ['gasGiant', 16],
  ['barren', 14],
  ['desert', 12],
  ['iceGiant', 10],
  ['asteroid', 8],
  ['ringed', 7],
  ['lava', 6],
  ['comet', 4],
  ['meteor', 2],
  ['star', 1],
];

const TOTAL_WEIGHT = BODY_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);

/** FNV-1a. Small, fast, and stable across engines — which is the whole point. */
export function hashId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * The body a note gets when nobody has picked one.
 *
 * Hashed from the id rather than drawn at random or cycled from an index.
 * Random would mean a note is a different world every time the page loads,
 * which destroys the one thing a body is for — being recognisable. An index
 * cycle would mean inserting a note re-rolls every note after it.
 */
export function bodyFor(id: string): CelestialBody {
  // A second round of mixing before the modulo. The low bits of FNV-1a are the
  // weakest part of the hash, and `bodySeed` below reads the same value — using
  // it raw for both would correlate a note's kind with its surface pattern.
  let hash = hashId(id);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;

  let roll = (hash >>> 0) % TOTAL_WEIGHT;
  for (const [kind, weight] of BODY_WEIGHTS) {
    if (roll < weight) return kind;
    roll -= weight;
  }
  return 'terran';
}

/**
 * The seed that decides what this particular body looks like.
 *
 * Separate from the kind so that two gas giants are unmistakably different
 * gas giants: the same eleven specs, two hundred distinct worlds.
 */
export function bodySeed(id: string): number {
  let hash = hashId(id);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2654435761);
  return hash >>> 0;
}

/**
 * The body a note actually has.
 *
 * One place to ask, so the renderer, the picker and the panel can never
 * disagree about which world is drawn at a point.
 */
export function bodyOf(style: { body?: CelestialBody | null } | null | undefined, id: string): CelestialBody {
  return style?.body ?? bodyFor(id);
}
