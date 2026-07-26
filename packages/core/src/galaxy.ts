/**
 * Galaxies — the layer above notes.
 *
 * A board can hold thousands of neurons, which is more than anyone can hold in
 * their head at once. A **galaxy** is a named region of the board that its
 * member notes belong to, and it is what the canvas shows when you zoom far
 * enough out: instead of ten thousand unreadable dots you see nine labelled
 * galaxies, and zooming into one dissolves it back into individual neurons.
 *
 * This is a real grouping, not just a rendering trick. A note has a
 * `galaxyId`, moving a note between galaxies is a persisted edit, and a
 * galaxy's gravity affects the force layout so members drift toward their own
 * cluster rather than into a neighbour's.
 *
 * Galaxies deliberately do **not** nest. One level of grouping is legible; two
 * turns into a folder tree, which is exactly the thing this product is arguing
 * against.
 */
import type { GraphNode, Point } from './types.js';

/** Visual archetypes. Purely cosmetic — they do not change behaviour. */
export const GALAXY_SHAPES = ['spiral', 'elliptical', 'cluster', 'nebula'] as const;
export type GalaxyShape = (typeof GALAXY_SHAPES)[number];

export interface Galaxy {
  id: string;
  boardId: string;
  name: string;
  /** Core colour. Members inherit it unless they override. */
  color: string;
  icon: string;
  shape: GalaxyShape;
  /** Centre in world space. */
  x: number;
  y: number;
  /**
   * Influence radius in world units.
   *
   * Two jobs: it is the drop target when dragging a note in, and it sets how
   * large the disc is drawn at far zoom. Recomputed from members whenever they
   * move — see {@link measureGalaxy}.
   */
  radius: number;
  /** Rotation of the drawn arms, in radians. Cosmetic. */
  rotation: number;
  isCollapsed: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  rev: number;
}

/* ------------------------------------------------------------------ */
/* Measurement                                                         */
/* ------------------------------------------------------------------ */

export interface GalaxyStats {
  id: string;
  /** Centre of mass of the members, which is where the label sits. */
  centroid: Point;
  /** Distance from centroid to the furthest member, plus its own size. */
  radius: number;
  memberCount: number;
  /** Sum of member degrees — how internally connected the galaxy is. */
  density: number;
  /** Brightest member colour, used when the galaxy has no colour of its own. */
  dominantColor: string;
}

const MIN_RADIUS = 320;

/**
 * Derive a galaxy's geometry from its members.
 *
 * The stored `x`/`y`/`radius` are a cache of this. Recomputing on every frame
 * would be wasteful, so the engine calls this when membership or positions
 * change and writes the result back.
 */
export function measureGalaxy(
  galaxy: Pick<Galaxy, 'id' | 'color' | 'x' | 'y'>,
  members: readonly GraphNode[],
): GalaxyStats {
  if (members.length === 0) {
    return {
      id: galaxy.id,
      centroid: { x: galaxy.x, y: galaxy.y },
      radius: MIN_RADIUS,
      memberCount: 0,
      density: 0,
      dominantColor: galaxy.color,
    };
  }

  let sumX = 0;
  let sumY = 0;
  let density = 0;
  let brightest = members[0]!;

  for (const node of members) {
    sumX += node.x + node.width / 2;
    sumY += node.y + node.height / 2;
    density += node.degree;
    if (node.degree > brightest.degree) brightest = node;
  }

  const centroid = { x: sumX / members.length, y: sumY / members.length };

  let furthest = 0;
  for (const node of members) {
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    // Include the node's own extent so a big note at the rim is fully inside.
    const distance = Math.hypot(cx - centroid.x, cy - centroid.y) + Math.max(node.width, node.height) / 2;
    if (distance > furthest) furthest = distance;
  }

  return {
    id: galaxy.id,
    centroid,
    // Breathing room, so the drawn disc does not clip its outermost members.
    radius: Math.max(MIN_RADIUS, furthest * 1.18),
    memberCount: members.length,
    density,
    dominantColor: brightest.color,
  };
}

/** Group nodes by galaxy. Unassigned nodes land under the `null` key. */
export function groupByGalaxy(
  nodes: readonly GraphNode[],
  galaxyOf: (nodeId: string) => string | null,
): Map<string | null, GraphNode[]> {
  const groups = new Map<string | null, GraphNode[]>();
  for (const node of nodes) {
    const key = galaxyOf(node.id);
    const bucket = groups.get(key);
    if (bucket) bucket.push(node);
    else groups.set(key, [node]);
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/* Membership                                                          */
/* ------------------------------------------------------------------ */

/**
 * Which galaxy contains a world point?
 *
 * Returns the *innermost* match: when discs overlap, the smaller one wins,
 * because that is the one the user was aiming at. Ties resolve to the nearer
 * centre.
 */
export function galaxyAt(point: Point, galaxies: readonly Galaxy[]): Galaxy | null {
  let best: Galaxy | null = null;
  let bestRadius = Infinity;
  let bestDistance = Infinity;

  for (const galaxy of galaxies) {
    if (galaxy.deletedAt) continue;
    const distance = Math.hypot(point.x - galaxy.x, point.y - galaxy.y);
    if (distance > galaxy.radius) continue;

    if (galaxy.radius < bestRadius || (galaxy.radius === bestRadius && distance < bestDistance)) {
      best = galaxy;
      bestRadius = galaxy.radius;
      bestDistance = distance;
    }
  }

  return best;
}

/**
 * Where to place a note being dropped into a galaxy.
 *
 * Rather than leaving it exactly where the cursor was — which is often right on
 * the rim, or on top of an existing note — this finds a free spot on a ring
 * inside the galaxy. The golden angle spreads successive arrivals evenly
 * instead of stacking them along one radius.
 */
export function placeInGalaxy(
  galaxy: Pick<Galaxy, 'x' | 'y' | 'radius'>,
  memberCount: number,
  size: { width: number; height: number },
): Point {
  const angle = memberCount * 2.399963;
  // Square-root spacing keeps the area per note constant as the galaxy grows.
  const distance = galaxy.radius * 0.62 * Math.sqrt((memberCount + 1) / Math.max(1, memberCount + 4));

  return {
    x: galaxy.x + Math.cos(angle) * distance - size.width / 2,
    y: galaxy.y + Math.sin(angle) * distance * 0.8 - size.height / 2,
  };
}

/**
 * Move a note into a galaxy, returning its new position.
 *
 * Pure: the caller persists both the `galaxyId` change and the coordinates. The
 * note keeps its relative offset when the drop lands well inside the target, so
 * a deliberate placement is respected; it is only re-placed when dropped near
 * the rim where it would look like it fell off.
 */
export function relocateToGalaxy(
  droppedAt: Point,
  size: { width: number; height: number },
  galaxy: Pick<Galaxy, 'x' | 'y' | 'radius'>,
  memberCount: number,
): Point {
  const distance = Math.hypot(droppedAt.x - galaxy.x, droppedAt.y - galaxy.y);
  if (distance < galaxy.radius * 0.82) {
    return { x: droppedAt.x - size.width / 2, y: droppedAt.y - size.height / 2 };
  }
  return placeInGalaxy(galaxy, memberCount, size);
}

/* ------------------------------------------------------------------ */
/* Creation                                                            */
/* ------------------------------------------------------------------ */

/** Suggested colours for new galaxies, in the order they are handed out. */
export const GALAXY_COLORS = [
  '#7C5CFF',
  '#22D3EE',
  '#FB7185',
  '#A3E635',
  '#FBBF24',
  '#E879F9',
  '#2DD4BF',
  '#5B7CFA',
  '#FB923C',
] as const;

export const GALAXY_ICONS = ['🌌', '✦', '🪐', '☄️', '🌠', '⭐', '🌀', '✧', '🔭'] as const;

export function nextGalaxyStyle(existingCount: number): {
  color: string;
  icon: string;
  shape: GalaxyShape;
} {
  return {
    color: GALAXY_COLORS[existingCount % GALAXY_COLORS.length]!,
    icon: GALAXY_ICONS[existingCount % GALAXY_ICONS.length]!,
    // Cycle the archetypes so a board of nine galaxies does not look uniform.
    shape: GALAXY_SHAPES[existingCount % GALAXY_SHAPES.length]!,
  };
}

/**
 * Somewhere sensible to put a new galaxy.
 *
 * Placed on an expanding ring around the existing ones so a new galaxy never
 * lands on top of an old one, and the board grows outward in a way that still
 * frames nicely.
 */
export function suggestGalaxyPosition(existing: readonly Galaxy[]): Point {
  if (existing.length === 0) return { x: 0, y: 0 };

  let sumX = 0;
  let sumY = 0;
  let reach = 0;

  for (const galaxy of existing) {
    sumX += galaxy.x;
    sumY += galaxy.y;
    reach = Math.max(reach, Math.hypot(galaxy.x, galaxy.y) + galaxy.radius);
  }

  const centerX = sumX / existing.length;
  const centerY = sumY / existing.length;
  const angle = existing.length * 2.399963;
  const distance = reach + MIN_RADIUS * 1.6;

  return {
    x: centerX + Math.cos(angle) * distance,
    y: centerY + Math.sin(angle) * distance * 0.78,
  };
}
