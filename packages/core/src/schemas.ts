/**
 * Zod schemas — the single source of truth for Voynote's domain shapes.
 *
 * Every boundary validates through these: HTTP route handlers, the realtime
 * sync reducer, import/export, and the mobile offline queue. Types in
 * `types.ts` are inferred from here, so a schema change ripples out as a
 * compile error rather than a runtime surprise.
 */
import { z } from 'zod';

import { CELESTIAL_BODIES } from './bodies';
import {
  BOARD_BACKGROUNDS,
  CANVAS,
  EDGE_ANCHORS,
  EDGE_KINDS,
  LIMITS,
  MEMBER_ROLES,
  NODE_SHAPES,
  NOTE_KINDS,
  REMINDER_MODES,
  SHARE_SCOPES,
} from './constants';

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

export const uuidSchema = z.uuid();
export const timestampSchema = z.iso.datetime({ offset: true });

/** Hex colour, `#rgb` / `#rrggbb` / `#rrggbbaa`. */
export const colorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'invalid_hex_color');

/** A world-space coordinate, clamped so quadtrees stay shallow. */
export const worldCoordSchema = z
  .number()
  .finite()
  .min(-CANVAS.WORLD_EXTENT)
  .max(CANVAS.WORLD_EXTENT);

export const tagSchema = z
  .string()
  .trim()
  .min(1)
  .max(LIMITS.MAX_TAG_LENGTH)
  .regex(/^[^\s#,][^,]*$/u, 'invalid_tag');

/* ------------------------------------------------------------------ */
/* Rich text document                                                  */
/* ------------------------------------------------------------------ */

/**
 * A portable, editor-agnostic document tree.
 *
 * Deliberately *not* tied to a specific editor library: the web app renders it
 * with its own editor and the mobile app with a native one, and export to
 * Markdown/HTML/PDF walks this same tree. Recursive, so declared with a getter.
 */
export interface RichTextNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: RichTextNode[];
}

export const richTextNodeSchema: z.ZodType<RichTextNode> = z.lazy(() =>
  z.object({
    type: z.string().min(1).max(64),
    text: z.string().optional(),
    attrs: z.record(z.string(), z.unknown()).optional(),
    marks: z
      .array(
        z.object({
          type: z.string().min(1).max(64),
          attrs: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .optional(),
    content: z.array(richTextNodeSchema).optional(),
  }),
);

export const richTextDocSchema = z.object({
  type: z.literal('doc'),
  content: z.array(richTextNodeSchema).default([]),
});

/* ------------------------------------------------------------------ */
/* Encryption envelope                                                 */
/* ------------------------------------------------------------------ */

/**
 * What the server stores for an end-to-end encrypted note.
 *
 * The server never sees `content`/`title` for these — only this envelope. See
 * `crypto.ts` for how it is produced. `v` lets us rotate the KDF/cipher later
 * without breaking existing rows.
 */
export const encryptedEnvelopeSchema = z.object({
  v: z.literal(1),
  alg: z.literal('AES-GCM-256'),
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.number().int().min(100_000).max(2_000_000),
  salt: z.base64(),
  iv: z.base64(),
  ciphertext: z.base64(),
  /** Optional hint the user chose. Never the password itself. */
  hint: z.string().max(120).optional(),
});

/* ------------------------------------------------------------------ */
/* Style                                                               */
/* ------------------------------------------------------------------ */

export const noteStyleSchema = z.object({
  /**
   * Which celestial body this note is drawn as.
   *
   * Optional, and optional on purpose: unset means "whatever the id hashes to",
   * which is what gives an untouched board its variety without asking anyone to
   * make two hundred decisions. Setting it is a deliberate act and is persisted.
   *
   * Stored in the note's `style` jsonb rather than as a column, because it *is*
   * appearance — a note whose body is a comet is the same note it was as a
   * moon, and no query will ever filter on it.
   */
  body: z.enum(CELESTIAL_BODIES).optional(),
  /**
   * Legacy box shape.
   *
   * Kept so boards written by 0.3 and earlier still parse. Nothing draws it —
   * notes stopped being boxes when they became bodies — but dropping the field
   * outright would make every stored note fail validation on first load.
   */
  shape: z.enum(NODE_SHAPES).default('capsule'),
  /** Base colour: tints the body's card, its links, and its ring accent. */
  color: colorSchema.default('#7C5CFF'),
  /** Glow / halo colour. Defaults to `color` when omitted. */
  glow: colorSchema.optional(),
  textColor: colorSchema.optional(),
  fontFamily: z.string().max(64).default('inter'),
  fontSize: z.number().int().min(8).max(96).default(15),
  fontWeight: z.number().int().min(100).max(900).step(100).default(400),
  /** 0 = fully transparent body (outline only), 1 = solid. */
  opacity: z.number().min(0).max(1).default(1),
  borderWidth: z.number().min(0).max(12).default(1),
  borderRadius: z.number().min(0).max(200).default(18),
  /** Extra bloom multiplier, for making a hub neuron pop. */
  intensity: z.number().min(0).max(3).default(1),
  emoji: z.string().max(8).optional(),
  icon: z.string().max(48).optional(),
});

/* ------------------------------------------------------------------ */
/* Reminder                                                            */
/* ------------------------------------------------------------------ */

export const reminderSchema = z.object({
  mode: z.enum(REMINDER_MODES),
  /** When the reminder first becomes due. */
  dueAt: timestampSchema,
  /** Minutes between repeat fires. Required for `nag` and `recurring`. */
  intervalMinutes: z.number().int().min(1).max(60 * 24 * 30).optional(),
  /** Shrink the interval on each unacknowledged fire (the "darlama" mode). */
  escalate: z.boolean().default(false),
  /** RFC 5545 RRULE, only for `recurring`. */
  rrule: z.string().max(512).optional(),
  /** IANA timezone the schedule is anchored to, e.g. `Europe/Istanbul`. */
  timezone: z.string().max(64).default('UTC'),
  /** Quiet hours, local to `timezone`, as `HH:MM` — no fires inside this range. */
  quietFrom: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  quietTo: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});

export const reminderStateSchema = z.object({
  fireCount: z.number().int().min(0).default(0),
  lastFiredAt: timestampSchema.nullable().default(null),
  nextFireAt: timestampSchema.nullable().default(null),
  acknowledgedAt: timestampSchema.nullable().default(null),
  completedAt: timestampSchema.nullable().default(null),
  snoozedUntil: timestampSchema.nullable().default(null),
});

/* ------------------------------------------------------------------ */
/* Note (neuron)                                                       */
/* ------------------------------------------------------------------ */

export const noteSchema = z.object({
  id: uuidSchema,
  boardId: uuidSchema,
  workspaceId: uuidSchema,
  ownerId: uuidSchema,

  kind: z.enum(NOTE_KINDS).default('note'),
  title: z.string().max(LIMITS.MAX_TITLE_LENGTH).default(''),

  /** Plaintext body. `null` when the note is end-to-end encrypted. */
  content: richTextDocSchema.nullable().default(null),
  /** Flattened text, maintained for search. Also `null` when encrypted. */
  contentText: z.string().max(LIMITS.MAX_CONTENT_BYTES).nullable().default(null),
  /** Present only when `isEncrypted`. */
  encrypted: encryptedEnvelopeSchema.nullable().default(null),
  isEncrypted: z.boolean().default(false),
  /** Hidden notes are excluded from search and the graph until unlocked. */
  isHidden: z.boolean().default(false),

  x: worldCoordSchema,
  y: worldCoordSchema,
  width: z.number().min(CANVAS.MIN_NODE_WIDTH).max(8000).default(CANVAS.DEFAULT_NODE_WIDTH),
  height: z.number().min(CANVAS.MIN_NODE_HEIGHT).max(8000).default(CANVAS.DEFAULT_NODE_HEIGHT),
  z: z.number().int().default(0),
  rotation: z.number().min(-180).max(180).default(0),

  style: noteStyleSchema.default({
    shape: 'capsule',
    color: '#7C5CFF',
    fontFamily: 'inter',
    fontSize: 15,
    fontWeight: 400,
    opacity: 1,
    borderWidth: 1,
    borderRadius: 18,
    intensity: 1,
  }),
  tags: z.array(tagSchema).max(LIMITS.MAX_TAGS_PER_NOTE).default([]),

  /** Optional grouping frame this note belongs to. */
  frameId: uuidSchema.nullable().default(null),
  /**
   * The galaxy this note belongs to, if any.
   *
   * Distinct from `frameId`: a frame is a drawn rectangle you can see at any
   * zoom, whereas a galaxy is the grouping the canvas collapses into when you
   * zoom far enough out. A note can be in both, or neither.
   */
  galaxyId: uuidSchema.nullable().default(null),

  isPinned: z.boolean().default(false),
  isLocked: z.boolean().default(false),
  isCollapsed: z.boolean().default(false),

  reminder: reminderSchema.nullable().default(null),
  reminderState: reminderStateSchema.nullable().default(null),

  /** Storage path for image/video/audio/file notes. */
  assetPath: z.string().max(512).nullable().default(null),
  assetMime: z.string().max(128).nullable().default(null),
  assetBytes: z.number().int().min(0).max(LIMITS.MAX_ATTACHMENT_BYTES).nullable().default(null),

  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable().default(null),
  /** Monotonic per-row counter used for last-writer-wins conflict resolution. */
  rev: z.number().int().min(0).default(0),
});

/* ------------------------------------------------------------------ */
/* Edge (synapse)                                                      */
/* ------------------------------------------------------------------ */

export const edgeSchema = z
  .object({
    id: uuidSchema,
    boardId: uuidSchema,
    sourceId: uuidSchema,
    targetId: uuidSchema,

    kind: z.enum(EDGE_KINDS).default('arrow'),
    sourceAnchor: z.enum(EDGE_ANCHORS).default('auto'),
    targetAnchor: z.enum(EDGE_ANCHORS).default('auto'),

    label: z.string().max(160).default(''),
    color: colorSchema.default('#5B7CFA'),
    width: z.number().min(0.5).max(24).default(1.5),
    /** 0 = straight line, 1 = maximally bowed bezier. */
    curvature: z.number().min(0).max(1).default(0.35),
    /** Association strength. Feeds the force layout and the glow intensity. */
    weight: z.number().min(0).max(10).default(1),
    animated: z.boolean().default(false),

    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    deletedAt: timestampSchema.nullable().default(null),
    rev: z.number().int().min(0).default(0),
  })
  .refine((e) => e.sourceId !== e.targetId, {
    message: 'self_loop_not_allowed',
    path: ['targetId'],
  });

/* ------------------------------------------------------------------ */
/* Viewport & board                                                    */
/* ------------------------------------------------------------------ */

export const viewportSchema = z.object({
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  zoom: z.number().min(CANVAS.MIN_ZOOM).max(CANVAS.MAX_ZOOM).default(CANVAS.DEFAULT_ZOOM),
});

export const boardSchema = z.object({
  id: uuidSchema,
  workspaceId: uuidSchema,
  ownerId: uuidSchema,

  title: z.string().min(1).max(160),
  description: z.string().max(2000).default(''),
  icon: z.string().max(8).default('🧠'),

  background: z.enum(BOARD_BACKGROUNDS).default('void'),
  accentColor: colorSchema.default('#7C5CFF'),
  viewport: viewportSchema.default({ x: 0, y: 0, zoom: 1 }),

  /** Turn the force-directed layout on so the graph self-organises. */
  physicsEnabled: z.boolean().default(false),
  snapToGrid: z.boolean().default(false),

  shareScope: z.enum(SHARE_SCOPES).default('private'),
  shareSlug: z.string().min(8).max(64).nullable().default(null),

  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable().default(null),
  rev: z.number().int().min(0).default(0),
});

export const workspaceSchema = z.object({
  id: uuidSchema,
  ownerId: uuidSchema,
  name: z.string().min(1).max(120),
  slug: z.string().min(2).max(64).regex(/^[a-z0-9-]+$/),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const memberSchema = z.object({
  workspaceId: uuidSchema,
  userId: uuidSchema,
  role: z.enum(MEMBER_ROLES),
  createdAt: timestampSchema,
});

export const profileSchema = z.object({
  id: uuidSchema,
  displayName: z.string().max(120).nullable().default(null),
  avatarUrl: z.url().nullable().default(null),
  locale: z.string().max(12).default('en'),
  timezone: z.string().max(64).default('UTC'),
  theme: z.enum(['system', 'oled', 'dark', 'light']).default('oled'),
  /** Explicit, revocable consents. Mirrors `legal/` and the KVKK requirements. */
  consents: z
    .object({
      terms: z.object({ version: z.string(), acceptedAt: timestampSchema }).nullable().default(null),
      privacy: z
        .object({ version: z.string(), acceptedAt: timestampSchema })
        .nullable()
        .default(null),
      analytics: z.boolean().default(false),
      marketing: z.boolean().default(false),
      /** KVKK m.5/m.6 explicit consent for cross-border transfer. */
      crossBorderTransfer: z.boolean().default(false),
    })
    .default({
      terms: null,
      privacy: null,
      analytics: false,
      marketing: false,
      crossBorderTransfer: false,
    }),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

/* ------------------------------------------------------------------ */
/* Mutation payloads                                                   */
/* ------------------------------------------------------------------ */

const serverOwned = {
  id: true,
  ownerId: true,
  createdAt: true,
  updatedAt: true,
  rev: true,
} as const;

export const createNoteSchema = noteSchema
  .omit({ ...serverOwned, deletedAt: true, workspaceId: true })
  .partial()
  .required({ boardId: true, x: true, y: true });

export const updateNoteSchema = noteSchema
  .omit({ ...serverOwned, boardId: true, workspaceId: true })
  .partial()
  .extend({ id: uuidSchema });

export const createEdgeSchema = z.object({
  boardId: uuidSchema,
  sourceId: uuidSchema,
  targetId: uuidSchema,
  kind: z.enum(EDGE_KINDS).optional(),
  label: z.string().max(160).optional(),
  color: colorSchema.optional(),
  weight: z.number().min(0).max(10).optional(),
});

export const updateEdgeSchema = z.object({
  id: uuidSchema,
  kind: z.enum(EDGE_KINDS).optional(),
  sourceAnchor: z.enum(EDGE_ANCHORS).optional(),
  targetAnchor: z.enum(EDGE_ANCHORS).optional(),
  label: z.string().max(160).optional(),
  color: colorSchema.optional(),
  width: z.number().min(0.5).max(24).optional(),
  curvature: z.number().min(0).max(1).optional(),
  weight: z.number().min(0).max(10).optional(),
  animated: z.boolean().optional(),
});

/* ------------------------------------------------------------------ */
/* Portable export format                                              */
/* ------------------------------------------------------------------ */

/**
 * `.voynote` bundle — the user's data, in the open.
 *
 * Required by GDPR art. 20 / KVKK m.11 (right to data portability), and it is
 * also what the "export board" button produces. Intentionally a plain,
 * documented JSON shape so a third party could implement an importer.
 */
export const voynoteBundleSchema = z.object({
  format: z.literal('voynote-bundle'),
  version: z.literal(1),
  exportedAt: timestampSchema,
  app: z.object({ name: z.string(), version: z.string() }),
  board: boardSchema.omit({ ownerId: true, workspaceId: true }),
  notes: z.array(noteSchema.omit({ ownerId: true, workspaceId: true })),
  edges: z.array(edgeSchema),
  /** Attachment binaries referenced by `assetPath`, base64 encoded. */
  assets: z
    .array(
      z.object({
        path: z.string(),
        mime: z.string(),
        bytes: z.number().int().min(0),
        data: z.base64(),
      }),
    )
    .default([]),
});
