import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { Marked } from 'marked';

import { DEFAULT_LOCALE, type Locale } from '@voynote/i18n';

/**
 * Legal document loader.
 *
 * The policies live as Markdown in `/legal`, outside the app, on purpose:
 *
 *  - they are reviewed and diffed as prose, not as JSX;
 *  - the exact text that is legally binding is the file in version control,
 *    which anyone can inspect at a commit;
 *  - a lawyer can edit them without touching the application.
 *
 * They are read at **build time** — every legal page is statically generated —
 * so there is no filesystem access in the request path.
 *
 * ### On translation
 *
 * Only English and Turkish are published. That is deliberate rather than
 * unfinished: a machine-translated privacy policy is a legal document nobody
 * has read, and publishing one in ten languages would be worse than publishing
 * two that are accurate. English is authoritative for everything except the
 * KVKK disclosure, where Turkish is authoritative because that is the law it is
 * written under. Readers in other locales get the English text with a clear
 * banner saying so.
 */

const AVAILABLE_LOCALES = ['en', 'tr'] as const;
type LegalLocale = (typeof AVAILABLE_LOCALES)[number];

export const LEGAL_DOCUMENTS = [
  'privacy',
  'terms',
  'cookies',
  'kvkk',
  'security',
  'licenses',
] as const;

export type LegalDocument = (typeof LEGAL_DOCUMENTS)[number];

/**
 * Which locale each document is authoritative in.
 *
 * The KVKK disclosure is written under Turkish law and exists to satisfy a
 * Turkish statute, so the Turkish text governs. Everything else is drafted in
 * English.
 */
const AUTHORITATIVE: Record<LegalDocument, LegalLocale> = {
  privacy: 'en',
  terms: 'en',
  cookies: 'en',
  kvkk: 'tr',
  security: 'en',
  licenses: 'en',
};

export interface LegalContent {
  slug: LegalDocument;
  title: string;
  version: string;
  effective: string;
  lastUpdated: string;
  /** Locale the rendered text is actually in. */
  renderedLocale: LegalLocale;
  /** True when the reader asked for a locale we do not publish. */
  isFallback: boolean;
  /** Locale whose text legally governs. */
  authoritativeLocale: LegalLocale;
  html: string;
  headings: Array<{ id: string; text: string; level: number }>;
}

/* ------------------------------------------------------------------ */
/* Markdown                                                            */
/* ------------------------------------------------------------------ */

const headings: Array<{ id: string; text: string; level: number }> = [];

/**
 * A configured Marked instance.
 *
 * GFM is on for tables — the policies are full of them and a renderer without
 * table support would silently mangle the most information-dense parts.
 * Headings get slug ids so the table of contents can link to them.
 */
const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    heading(token) {
      const text = this.parser.parseInline(token.tokens);
      const id = slugify(stripTags(text));
      headings.push({ id, text: stripTags(text), level: token.depth });
      return `<h${token.depth} id="${id}">${text}</h${token.depth}>\n`;
    },
    link(token) {
      const href = token.href ?? '';
      const text = this.parser.parseInline(token.tokens ?? []);
      // External links open in a new tab and get the usual security rel.
      const external = /^https?:\/\//i.test(href);
      const attrs = external ? ' target="_blank" rel="noreferrer noopener"' : '';
      return `<a href="${href}"${attrs}>${text}</a>`;
    },
  },
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    // Strip combining marks so Turkish and Russian headings produce usable ids.
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/* ------------------------------------------------------------------ */
/* Frontmatter                                                         */
/* ------------------------------------------------------------------ */

interface Frontmatter {
  title: string;
  version: string;
  effective: string;
  lastUpdated: string;
}

/**
 * Parse the YAML-ish header.
 *
 * Only flat `key: value` pairs are supported, which is all these files use —
 * pulling in a YAML parser for six string fields would not earn its place.
 */
function parseFrontmatter(source: string): { data: Frontmatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  const data: Record<string, string> = {};

  if (!match) {
    return {
      data: { title: '', version: '', effective: '', lastUpdated: '' },
      body: source,
    };
  }

  for (const line of match[1]!.split('\n')) {
    const separator = line.indexOf(':');
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
    if (key) data[key] = value;
  }

  return {
    data: {
      title: data.title ?? '',
      version: data.version ?? '',
      effective: data.effective ?? '',
      lastUpdated: data.lastUpdated ?? '',
    },
    body: source.slice(match[0].length),
  };
}

/* ------------------------------------------------------------------ */
/* Loading                                                             */
/* ------------------------------------------------------------------ */

/** Repository root, reached from `apps/web` where Next runs. */
function legalRoot(): string {
  return path.join(process.cwd(), '..', '..', 'legal');
}

export function isLegalDocument(value: string): value is LegalDocument {
  return (LEGAL_DOCUMENTS as readonly string[]).includes(value);
}

export async function loadLegalDocument(
  slug: LegalDocument,
  locale: Locale,
): Promise<LegalContent | null> {
  const requested = (AVAILABLE_LOCALES as readonly string[]).includes(locale)
    ? (locale as LegalLocale)
    : null;

  // Fall back to whichever locale the document is authoritative in, so a
  // Japanese reader opening the KVKK notice gets the Turkish original rather
  // than a 404.
  const renderedLocale: LegalLocale = requested ?? AUTHORITATIVE[slug];

  let source: string;
  try {
    source = await readFile(path.join(legalRoot(), renderedLocale, `${slug}.md`), 'utf8');
  } catch {
    // Some documents exist in one language only (security, licenses).
    try {
      source = await readFile(
        path.join(legalRoot(), AUTHORITATIVE[slug], `${slug}.md`),
        'utf8',
      );
    } catch {
      return null;
    }
  }

  const { data, body } = parseFrontmatter(source);

  // `headings` is module-level state that the renderer pushes into. Reset it
  // per document — this is fine because Next renders pages sequentially during
  // the static build, and these pages are never rendered at request time.
  headings.length = 0;
  const html = await marked.parse(body);

  return {
    slug,
    title: data.title,
    version: data.version,
    effective: data.effective,
    lastUpdated: data.lastUpdated,
    renderedLocale,
    isFallback: requested === null || requested !== locale,
    authoritativeLocale: AUTHORITATIVE[slug],
    html,
    headings: headings.filter((heading) => heading.level === 2).map((heading) => ({ ...heading })),
  };
}

export { AVAILABLE_LOCALES, DEFAULT_LOCALE };
export type { LegalLocale };
