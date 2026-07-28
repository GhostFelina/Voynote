/**
 * Domain types.
 *
 * All inferred from `schemas.ts` so there is exactly one definition of every
 * shape. Anything that is *not* persisted (view state, engine internals) is
 * declared directly here.
 */
import type { z } from 'zod';

import type { CelestialBody } from './bodies';
import type {
  boardSchema,
  createEdgeSchema,
  createNoteSchema,
  edgeSchema,
  encryptedEnvelopeSchema,
  memberSchema,
  noteSchema,
  noteStyleSchema,
  profileSchema,
  reminderSchema,
  reminderStateSchema,
  richTextDocSchema,
  updateEdgeSchema,
  updateNoteSchema,
  viewportSchema,
  voynoteBundleSchema,
  workspaceSchema,
} from './schemas';

/**
 * Re-exported from `schemas.ts`, where it is declared as an interface because
 * the shape is recursive and `z.infer` cannot express that on its own.
 */
export type { RichTextNode } from './schemas';

export type Note = z.infer<typeof noteSchema>;
export type NoteStyle = z.infer<typeof noteStyleSchema>;
export type Edge = z.infer<typeof edgeSchema>;
export type Board = z.infer<typeof boardSchema>;
export type Workspace = z.infer<typeof workspaceSchema>;
export type Member = z.infer<typeof memberSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type Viewport = z.infer<typeof viewportSchema>;
export type Reminder = z.infer<typeof reminderSchema>;
export type ReminderState = z.infer<typeof reminderStateSchema>;
export type RichTextDoc = z.infer<typeof richTextDocSchema>;
export type EncryptedEnvelope = z.infer<typeof encryptedEnvelopeSchema>;
export type VoynoteBundle = z.infer<typeof voynoteBundleSchema>;

export type CreateNoteInput = z.infer<typeof createNoteSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>;
export type CreateEdgeInput = z.infer<typeof createEdgeSchema>;
export type UpdateEdgeInput = z.infer<typeof updateEdgeSchema>;

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/* ------------------------------------------------------------------ */
/* Graph, as the canvas engine sees it                                 */
/* ------------------------------------------------------------------ */

/**
 * A note projected into the physics/render layer.
 *
 * Kept as a flat struct of numbers on purpose: the layout worker copies these
 * into typed arrays, and anything boxed here would show up as GC pressure at
 * 60 fps.
 */
export interface GraphNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Physics velocity. Zero when physics is disabled. */
  vx: number;
  vy: number;
  /** Derived from edge count — hubs are heavier and glow brighter. */
  mass: number;
  degree: number;
  /** Pinned nodes are excluded from force integration. */
  fixed: boolean;
  color: string;
  glow: string;
  label: string;
  /**
   * First line or so of the note's text.
   *
   * Carried on the node purely so the one open card can show a preview without
   * the renderer having to reach back into the note store. Truncated at build
   * time — the canvas never needs the whole body.
   */
  body: string;
  /**
   * Which celestial body this note is drawn as.
   *
   * Resolved once when the graph is built — from the stored style if the user
   * chose one, otherwise hashed from the id. The renderer must never call
   * `bodyOf` itself: that would be a hash per node per frame to re-derive a
   * value that only changes when the note does.
   */
  kind: CelestialBody;
  /**
   * The seed that decides what this body's surface looks like.
   *
   * Carried on the node so the sprite cache can key on it without touching the
   * id string. Two notes with the same `kind` and different `seed` are two
   * different worlds, which is what stops a board of twenty gas giants from
   * looking like twenty copies of one gas giant.
   */
  seed: number;
  /** Legacy box shape. Nothing reads it; kept so old boards still project. */
  shape: string;
  intensity: number;
  hidden: boolean;
  /**
   * How far along the stellar sequence this note has burned: 0 just written,
   * 1 a cold red giant. Computed once per data change from `updatedAt`, never
   * per frame — the value only moves on the scale of days.
   */
  decay: number;
  /** Radius multiplier that comes with age. Dying stars swell. */
  swell: number;
  /**
   * Brightness multiplier inherited from this node's galaxy.
   *
   * Denormalised onto the node for the same reason `galaxyId` is: the star pass
   * runs per visible node per frame, and a map lookup there would be a lookup
   * the renderer does not need to make.
   */
  glowScale: number;
  /** Galaxy membership, denormalised so the renderer needs no extra lookup. */
  galaxyId: string | null;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: string;
  color: string;
  width: number;
  curvature: number;
  weight: number;
  label: string;
  animated: boolean;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** id -> index into `nodes`, so edge resolution is O(1). */
  index: Map<string, number>;
}

/* ------------------------------------------------------------------ */
/* Selection & interaction                                             */
/* ------------------------------------------------------------------ */

export type HitTarget =
  | { type: 'node'; id: string }
  | { type: 'galaxy'; id: string }
  | { type: 'edge'; id: string }
  | { type: 'handle'; id: string; anchor: 'n' | 'e' | 's' | 'w' }
  | { type: 'resize'; id: string; corner: 'nw' | 'ne' | 'se' | 'sw' }
  | { type: 'canvas' };

export type CanvasTool =
  | 'select'
  | 'pan'
  | 'connect'
  | 'note'
  | 'frame'
  | 'draw'
  | 'erase'
  | 'text';

/* ------------------------------------------------------------------ */
/* Sync                                                                */
/* ------------------------------------------------------------------ */

/**
 * One unit of change in the offline queue.
 *
 * The mobile app and the web app both write into this queue first and flush to
 * Supabase afterwards, which is what makes the canvas feel instant regardless
 * of connectivity. Conflicts resolve last-writer-wins on (`rev`, `updatedAt`).
 */
export interface SyncOp<T = unknown> {
  opId: string;
  entity: 'note' | 'edge' | 'board';
  action: 'create' | 'update' | 'delete';
  entityId: string;
  payload: T;
  /** Client clock at enqueue time; used only for ordering within one device. */
  queuedAt: number;
  attempts: number;
  lastError?: string;
}

export interface SearchHit {
  noteId: string;
  boardId: string;
  title: string;
  /** Snippet around the strongest match, with `<mark>` around the terms. */
  snippet: string;
  score: number;
  matchedTags: string[];
}
