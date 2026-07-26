/**
 * Voynote core constants.
 *
 * Everything here is deliberately plain data so it can be shared verbatim
 * between the web bundle, the React Native bundle and the Postgres migrations
 * (the enum lists below are mirrored by CHECK constraints in
 * `supabase/migrations/0001_init.sql` — keep them in sync).
 */

/** Product identity. */
export const APP_NAME = 'Voynote';
export const APP_TAGLINE = 'A neural canvas for your notes.';
export const APP_BUNDLE_ID = 'com.ghostfelina.voynote';
export const APP_SCHEME = 'voynote';

/**
 * Domain vocabulary.
 *
 * A note is rendered as a *neuron*; a link between notes is a *synapse*;
 * a canvas holding them is a *brain*. The database uses the neutral terms
 * (`notes`, `edges`, `boards`) so the schema stays legible to outsiders.
 */
export const NODE_SHAPES = [
  'capsule',
  'rect',
  'circle',
  'diamond',
  'hexagon',
  'sticky',
] as const;

export const EDGE_KINDS = [
  'arrow', // one-way, arrowhead at target
  'bidirectional', // arrowheads at both ends
  'line', // plain connector, no arrowhead
  'dashed', // "weak"/tentative association
  'flow', // animated particles travelling source -> target
] as const;

export const EDGE_ANCHORS = ['auto', 'n', 'e', 's', 'w'] as const;

export const BOARD_BACKGROUNDS = [
  'void', // pure OLED black, nothing but the glow of the neurons
  'grid', // faint engineering grid
  'dots', // Miro-style dot matrix
  'nebula', // slow-drifting volumetric noise
] as const;

export const NOTE_KINDS = ['note', 'image', 'video', 'audio', 'file', 'link', 'frame'] as const;

export const REMINDER_MODES = [
  'once', // fire once at due_at
  'nag', // keep firing on an interval until acknowledged  ← "sürekli darlama"
  'recurring', // fire on a repeating schedule
] as const;

export const SHARE_SCOPES = ['private', 'link', 'public'] as const;

export const MEMBER_ROLES = ['owner', 'admin', 'editor', 'commenter', 'viewer'] as const;

/** Canvas limits — enforced client-side *and* by DB constraints. */
export const CANVAS = {
  /** Zoom bounds. 0.02 shows ~50 screens of board; 8 is pixel-level detail. */
  MIN_ZOOM: 0.02,
  MAX_ZOOM: 8,
  DEFAULT_ZOOM: 1,

  /** Below this zoom we stop drawing text and render neurons as glowing dots. */
  LOD_LABEL_THRESHOLD: 0.42,
  /** Below this zoom individual neurons collapse into cluster blobs. */
  LOD_CLUSTER_THRESHOLD: 0.12,

  MIN_NODE_WIDTH: 80,
  MIN_NODE_HEIGHT: 48,
  DEFAULT_NODE_WIDTH: 260,
  DEFAULT_NODE_HEIGHT: 150,

  /** World-space bounds. Keeps float precision sane and quadtrees shallow. */
  WORLD_EXTENT: 500_000,

  /** Grid size used when snap-to-grid is on. */
  GRID_SIZE: 16,

  /** Hit-test slop in screen pixels, so thin edges stay clickable. */
  EDGE_HIT_SLOP: 8,
} as const;

/** Hard limits that protect performance and the free tier. */
export const LIMITS = {
  MAX_NOTES_PER_BOARD: 25_000,
  MAX_EDGES_PER_BOARD: 60_000,
  MAX_TITLE_LENGTH: 200,
  MAX_CONTENT_BYTES: 1_000_000, // 1 MB of rich text per note
  MAX_TAGS_PER_NOTE: 32,
  MAX_TAG_LENGTH: 48,
  MAX_ATTACHMENT_BYTES: 50 * 1024 * 1024, // 50 MB
  MAX_BOARDS_FREE: 3,
  MAX_NOTES_FREE: 1_000,
} as const;

/** Reminder cadence presets, in minutes. Used by the "nag" mode. */
export const NAG_INTERVALS_MIN = [5, 15, 30, 60, 180, 360, 720, 1440] as const;

/** Default escalation: each unacknowledged fire moves one step down this list. */
export const NAG_ESCALATION_MIN = [60, 30, 15, 10, 5] as const;

/** Maximum times we will nag before going quiet, so we never become spam. */
export const NAG_MAX_FIRES = 24;

export type NodeShape = (typeof NODE_SHAPES)[number];
export type EdgeKind = (typeof EDGE_KINDS)[number];
export type EdgeAnchor = (typeof EDGE_ANCHORS)[number];
export type BoardBackground = (typeof BOARD_BACKGROUNDS)[number];
export type NoteKind = (typeof NOTE_KINDS)[number];
export type ReminderMode = (typeof REMINDER_MODES)[number];
export type ShareScope = (typeof SHARE_SCOPES)[number];
export type MemberRole = (typeof MEMBER_ROLES)[number];
