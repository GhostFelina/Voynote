/**
 * Search.
 *
 * Two jobs, and they pull in opposite directions:
 *
 *  1. Instant, offline, in-memory search over the notes already on the device.
 *  2. Query syntax rich enough to be useful (`tag:`, `is:`, `before:`, phrases).
 *
 * The index is an inverted map from token → posting list, built once and
 * updated incrementally. Scoring is BM25, which beats naive TF-IDF on short
 * documents like notes because it saturates term frequency.
 *
 * Tokenisation handles CJK: Chinese, Japanese and Korean text has no spaces, so
 * whitespace splitting would index whole sentences as one token and break
 * search for three of our ten locales. CJK runs are indexed as character
 * bigrams instead, which is what Elasticsearch's CJK analyzer does and is good
 * enough without shipping a dictionary segmenter.
 */
import type { Note, SearchHit } from './types';

/* ------------------------------------------------------------------ */
/* Tokenisation                                                        */
/* ------------------------------------------------------------------ */

// Han, Hiragana, Katakana, Hangul.
const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/;
const CJK_RUN = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/gu;
const WORD_RUN = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

/**
 * Split text into index terms.
 *
 * Latin/Cyrillic words are lowercased whole; CJK runs become overlapping
 * bigrams (`東京都` → `東京`, `京都`) plus the single characters, so both
 * one-character and two-character queries hit.
 */
export function tokenize(text: string): string[] {
  if (!text) return [];
  const tokens: string[] = [];

  const lower = text.toLocaleLowerCase();

  for (const match of lower.matchAll(WORD_RUN)) {
    const word = match[0];
    if (CJK.test(word)) continue; // handled below
    if (word.length > 1 || /\p{N}/u.test(word)) tokens.push(word);
  }

  for (const match of lower.matchAll(CJK_RUN)) {
    const run = match[0];
    for (let i = 0; i < run.length; i++) {
      tokens.push(run[i]!);
      if (i + 1 < run.length) tokens.push(run.slice(i, i + 2));
    }
  }

  return tokens;
}

/* ------------------------------------------------------------------ */
/* Query parsing                                                       */
/* ------------------------------------------------------------------ */

export interface ParsedQuery {
  /** Free-text terms, already tokenised. */
  terms: string[];
  /** Quoted phrases, matched literally against the document text. */
  phrases: string[];
  /** Terms that must NOT appear (`-word`). */
  negated: string[];
  tags: string[];
  /** `is:` filters — pinned, locked, hidden, done, due, orphan. */
  flags: string[];
  boardId?: string;
  createdBefore?: Date;
  createdAfter?: Date;
  /** True when the query has no constraints at all. */
  isEmpty: boolean;
}

const FILTER = /(\w+):("[^"]*"|\S+)/g;
const PHRASE = /"([^"]+)"/g;

/**
 * Parse a search bar string.
 *
 * Supported: `tag:idea`, `is:pinned`, `board:<uuid>`, `before:2026-01-01`,
 * `after:2026-01-01`, `"exact phrase"`, `-excluded`, and bare words.
 */
export function parseQuery(input: string): ParsedQuery {
  const q: ParsedQuery = {
    terms: [],
    phrases: [],
    negated: [],
    tags: [],
    flags: [],
    isEmpty: true,
  };
  if (!input?.trim()) return q;

  let rest = input;

  for (const m of input.matchAll(FILTER)) {
    const key = m[1]!.toLowerCase();
    const raw = m[2]!.replace(/^"|"$/g, '');
    let consumed = true;

    switch (key) {
      case 'tag':
      case 'etiket': // tr
      case 'label':
        q.tags.push(raw.toLocaleLowerCase());
        break;
      case 'is':
        q.flags.push(raw.toLowerCase());
        break;
      case 'board':
        q.boardId = raw;
        break;
      case 'before': {
        const d = new Date(raw);
        if (!Number.isNaN(d.getTime())) q.createdBefore = d;
        else consumed = false;
        break;
      }
      case 'after': {
        const d = new Date(raw);
        if (!Number.isNaN(d.getTime())) q.createdAfter = d;
        else consumed = false;
        break;
      }
      default:
        consumed = false;
    }
    if (consumed) rest = rest.replace(m[0], ' ');
  }

  for (const m of rest.matchAll(PHRASE)) {
    q.phrases.push(m[1]!.toLocaleLowerCase());
    rest = rest.replace(m[0], ' ');
  }

  for (const word of rest.split(/\s+/)) {
    if (!word) continue;
    if (word.startsWith('-') && word.length > 1) {
      q.negated.push(...tokenize(word.slice(1)));
    } else {
      q.terms.push(...tokenize(word));
    }
  }

  q.isEmpty =
    q.terms.length === 0 &&
    q.phrases.length === 0 &&
    q.tags.length === 0 &&
    q.flags.length === 0 &&
    !q.createdBefore &&
    !q.createdAfter;

  return q;
}

/* ------------------------------------------------------------------ */
/* Index                                                               */
/* ------------------------------------------------------------------ */

interface Doc {
  id: string;
  boardId: string;
  title: string;
  text: string;
  lowerText: string;
  tags: string[];
  length: number;
  createdAt: number;
  isPinned: boolean;
  isLocked: boolean;
  isHidden: boolean;
  hasReminder: boolean;
  isDone: boolean;
}

const BM25_K1 = 1.2;
const BM25_B = 0.75;
/** Title matches count for more than body matches. */
const TITLE_BOOST = 3;

export class SearchIndex {
  private docs = new Map<string, Doc>();
  /** token → (docId → term frequency) */
  private postings = new Map<string, Map<string, number>>();
  private totalLength = 0;

  get size(): number {
    return this.docs.size;
  }

  /**
   * Add or replace a note.
   *
   * Encrypted and hidden notes are indexed by *title and tags only* when
   * locked — indexing their plaintext would defeat the point of locking them,
   * and the body is not available to us anyway while the note is sealed.
   */
  upsert(note: Note): void {
    this.remove(note.id);
    if (note.deletedAt) return;

    const body = note.isEncrypted ? '' : (note.contentText ?? '');
    const text = `${note.title}\n${body}`;
    const doc: Doc = {
      id: note.id,
      boardId: note.boardId,
      title: note.title,
      text,
      lowerText: text.toLocaleLowerCase(),
      tags: note.tags.map((t) => t.toLocaleLowerCase()),
      length: 0,
      createdAt: Date.parse(note.createdAt),
      isPinned: note.isPinned,
      isLocked: note.isEncrypted,
      isHidden: note.isHidden,
      hasReminder: note.reminder !== null,
      isDone: note.reminderState?.completedAt != null,
    };

    const titleTokens = tokenize(note.title);
    const bodyTokens = tokenize(body);
    const counts = new Map<string, number>();

    for (const t of titleTokens) counts.set(t, (counts.get(t) ?? 0) + TITLE_BOOST);
    for (const t of bodyTokens) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const tag of doc.tags) {
      for (const t of tokenize(tag)) counts.set(t, (counts.get(t) ?? 0) + TITLE_BOOST);
    }

    doc.length = titleTokens.length + bodyTokens.length;
    this.totalLength += doc.length;
    this.docs.set(doc.id, doc);

    for (const [token, tf] of counts) {
      let posting = this.postings.get(token);
      if (!posting) {
        posting = new Map();
        this.postings.set(token, posting);
      }
      posting.set(doc.id, tf);
    }
  }

  remove(noteId: string): void {
    const doc = this.docs.get(noteId);
    if (!doc) return;
    this.totalLength -= doc.length;
    this.docs.delete(noteId);
    // Postings are sparse; walking them all on delete is O(vocabulary), which
    // is fine at our scale and keeps the structure free of tombstones.
    for (const [token, posting] of this.postings) {
      if (posting.delete(noteId) && posting.size === 0) this.postings.delete(token);
    }
  }

  clear(): void {
    this.docs.clear();
    this.postings.clear();
    this.totalLength = 0;
  }

  /** Rebuild from scratch. Cheaper than N upserts for the initial load. */
  rebuild(notes: Note[]): void {
    this.clear();
    for (const note of notes) this.upsert(note);
  }

  search(query: string | ParsedQuery, options: { limit?: number } = {}): SearchHit[] {
    const q = typeof query === 'string' ? parseQuery(query) : query;
    const limit = options.limit ?? 50;
    if (q.isEmpty) return [];

    const avgLength = this.docs.size > 0 ? this.totalLength / this.docs.size : 1;
    const scores = new Map<string, number>();

    // --- BM25 over the free-text terms -----------------------------
    for (const term of q.terms) {
      // Prefix expansion: typing "neur" should already surface "neuron".
      const matched =
        this.postings.get(term) ??
        this.expandPrefix(term);
      if (!matched) continue;

      const df = matched.size;
      const idf = Math.log(1 + (this.docs.size - df + 0.5) / (df + 0.5));

      for (const [docId, tf] of matched) {
        const doc = this.docs.get(docId)!;
        const norm = tf * (BM25_K1 + 1);
        const denom = tf + BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / avgLength);
        scores.set(docId, (scores.get(docId) ?? 0) + idf * (norm / denom));
      }
    }

    // A tag-only or flag-only query still needs candidates to filter.
    if (q.terms.length === 0 && q.phrases.length === 0) {
      for (const id of this.docs.keys()) scores.set(id, 1);
    }

    const hits: SearchHit[] = [];

    for (const [docId, baseScore] of scores) {
      const doc = this.docs.get(docId);
      if (!doc) continue;
      if (!this.passesFilters(doc, q)) continue;

      let score = baseScore;

      // Phrases are a hard requirement, and a strong boost when present.
      let phrasesOk = true;
      for (const phrase of q.phrases) {
        if (!doc.lowerText.includes(phrase)) {
          phrasesOk = false;
          break;
        }
        score += 5;
      }
      if (!phrasesOk) continue;

      if (doc.isPinned) score *= 1.25;
      // Gentle recency tilt: a note from today edges out an identical one from
      // last year, without letting age dominate relevance.
      const ageDays = (Date.now() - doc.createdAt) / 86_400_000;
      score *= 1 + 0.35 / (1 + ageDays / 30);

      hits.push({
        noteId: doc.id,
        boardId: doc.boardId,
        title: doc.title,
        snippet: buildSnippet(doc.text, [...q.terms, ...q.phrases]),
        score,
        matchedTags: doc.tags.filter((t) => q.tags.includes(t)),
      });
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit);
  }

  private expandPrefix(prefix: string): Map<string, number> | undefined {
    if (prefix.length < 2) return undefined;
    let merged: Map<string, number> | undefined;
    for (const [token, posting] of this.postings) {
      if (!token.startsWith(prefix)) continue;
      merged ??= new Map();
      for (const [docId, tf] of posting) {
        // Prefix hits are worth less than exact hits.
        merged.set(docId, Math.max(merged.get(docId) ?? 0, tf * 0.6));
      }
    }
    return merged;
  }

  private passesFilters(doc: Doc, q: ParsedQuery): boolean {
    if (q.boardId && doc.boardId !== q.boardId) return false;
    if (q.createdBefore && doc.createdAt >= q.createdBefore.getTime()) return false;
    if (q.createdAfter && doc.createdAt <= q.createdAfter.getTime()) return false;

    for (const tag of q.tags) {
      if (!doc.tags.includes(tag)) return false;
    }

    for (const flag of q.flags) {
      switch (flag) {
        case 'pinned':
          if (!doc.isPinned) return false;
          break;
        case 'locked':
        case 'encrypted':
          if (!doc.isLocked) return false;
          break;
        case 'hidden':
          if (!doc.isHidden) return false;
          break;
        case 'due':
          if (!doc.hasReminder || doc.isDone) return false;
          break;
        case 'done':
          if (!doc.isDone) return false;
          break;
        default:
          break; // unknown flag: ignore rather than return nothing
      }
    }

    // Hidden notes stay out of results unless explicitly asked for.
    if (doc.isHidden && !q.flags.includes('hidden')) return false;

    for (const term of q.negated) {
      if (this.postings.get(term)?.has(doc.id)) return false;
    }

    return true;
  }
}

/* ------------------------------------------------------------------ */
/* Snippets                                                            */
/* ------------------------------------------------------------------ */

const SNIPPET_RADIUS = 90;

/**
 * Build a highlighted excerpt centred on the first match.
 *
 * Returns HTML with `<mark>` around hits; callers render it into a sanitised
 * container. Terms are escaped before being put in a RegExp so a query like
 * `c++` cannot blow up.
 */
export function buildSnippet(text: string, terms: string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  if (terms.length === 0) return escapeHtml(flat.slice(0, SNIPPET_RADIUS * 2));

  const lower = flat.toLocaleLowerCase();
  let at = -1;
  for (const term of terms) {
    const i = lower.indexOf(term.toLocaleLowerCase());
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  if (at === -1) return escapeHtml(flat.slice(0, SNIPPET_RADIUS * 2));

  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(flat.length, at + SNIPPET_RADIUS);
  let excerpt = escapeHtml(flat.slice(start, end));

  const pattern = terms
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length)
    .join('|');
  if (pattern) {
    excerpt = excerpt.replace(new RegExp(`(${pattern})`, 'gi'), '<mark>$1</mark>');
  }

  return `${start > 0 ? '…' : ''}${excerpt}${end < flat.length ? '…' : ''}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
