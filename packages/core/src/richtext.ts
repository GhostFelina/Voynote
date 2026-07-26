/**
 * Rich text conversions.
 *
 * The stored document is a small ProseMirror-shaped tree (see
 * `richTextDocSchema`). These helpers turn it into the other shapes the product
 * needs — plain text for the search index, Markdown for export and for the
 * clipboard, and back again for import.
 *
 * Kept dependency-free deliberately: this code runs in the layout worker, in
 * the Next.js server runtime and in Hermes on the phone, and a Markdown library
 * that assumes Node would break two of those three.
 */
import type { RichTextDoc, RichTextNode } from './types';

/* ------------------------------------------------------------------ */
/* Document → plain text                                               */
/* ------------------------------------------------------------------ */

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'code_block',
  'list_item',
  'bullet_list',
  'ordered_list',
  'task_item',
  'horizontal_rule',
]);

/**
 * Flatten a document to searchable text.
 *
 * Block boundaries become newlines so that phrase search cannot match across
 * two unrelated paragraphs.
 */
export function docToText(doc: RichTextDoc | null | undefined): string {
  if (!doc?.content) return '';
  const out: string[] = [];
  walk(doc.content, out);
  return out.join('').replace(/\n{3,}/g, '\n\n').trim();
}

function walk(nodes: RichTextNode[], out: string[]): void {
  for (const node of nodes) {
    if (node.text) out.push(node.text);
    if (node.content) walk(node.content, out);
    if (BLOCK_TYPES.has(node.type)) out.push('\n');
  }
}

/* ------------------------------------------------------------------ */
/* Document → Markdown                                                 */
/* ------------------------------------------------------------------ */

/**
 * Serialise to CommonMark.
 *
 * Used by "export as Markdown", by copy-to-clipboard, and by the `.voynote`
 * bundle's human-readable mirror. Obsidian users can drop the output straight
 * into a vault, which is a deliberate compatibility goal.
 */
export function docToMarkdown(doc: RichTextDoc | null | undefined): string {
  if (!doc?.content) return '';
  return doc.content
    .map((node) => renderBlock(node, 0))
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

function renderBlock(node: RichTextNode, depth: number): string {
  const indent = '  '.repeat(depth);

  switch (node.type) {
    case 'heading': {
      const level = clampLevel(node.attrs?.level);
      return `${'#'.repeat(level)} ${renderInline(node.content)}`;
    }
    case 'paragraph':
      return indent + renderInline(node.content);
    case 'blockquote':
      return (node.content ?? [])
        .map((child) => `> ${renderBlock(child, depth)}`)
        .join('\n');
    case 'code_block': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      return `\`\`\`${lang}\n${renderInline(node.content)}\n\`\`\``;
    }
    case 'bullet_list':
      return (node.content ?? [])
        .map((child) => `${indent}- ${renderBlock(child, depth + 1).trimStart()}`)
        .join('\n');
    case 'ordered_list':
      return (node.content ?? [])
        .map((child, i) => `${indent}${i + 1}. ${renderBlock(child, depth + 1).trimStart()}`)
        .join('\n');
    case 'task_item': {
      const checked = node.attrs?.checked === true ? 'x' : ' ';
      return `${indent}- [${checked}] ${renderInline(node.content)}`;
    }
    case 'list_item':
      return (node.content ?? []).map((child) => renderBlock(child, depth)).join('\n');
    case 'horizontal_rule':
      return '---';
    case 'image': {
      const src = String(node.attrs?.src ?? '');
      const alt = String(node.attrs?.alt ?? '');
      return `![${alt}](${src})`;
    }
    default:
      return renderInline(node.content ?? [node]);
  }
}

function clampLevel(value: unknown): number {
  const n = typeof value === 'number' ? Math.round(value) : 1;
  return Math.min(6, Math.max(1, n));
}

function renderInline(nodes: RichTextNode[] | undefined): string {
  if (!nodes) return '';
  return nodes
    .map((node) => {
      if (node.type === 'hard_break') return '  \n';
      if (node.content && !node.text) return renderInline(node.content);

      let text = node.text ?? '';
      // Applied innermost-first so nested marks nest correctly.
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case 'bold':
          case 'strong':
            text = `**${text}**`;
            break;
          case 'italic':
          case 'em':
            text = `*${text}*`;
            break;
          case 'code':
            text = `\`${text}\``;
            break;
          case 'strike':
            text = `~~${text}~~`;
            break;
          case 'highlight':
            text = `==${text}==`;
            break;
          case 'link': {
            const href = String(mark.attrs?.href ?? '');
            text = `[${text}](${href})`;
            break;
          }
          default:
            break;
        }
      }
      return text;
    })
    .join('');
}

/* ------------------------------------------------------------------ */
/* Markdown → document                                                 */
/* ------------------------------------------------------------------ */

/**
 * Parse a practical subset of Markdown into a document.
 *
 * Covers what people actually paste: headings, lists, task lists, quotes,
 * fenced code, rules, and inline bold/italic/code/strike/link. Anything else
 * degrades to a paragraph rather than being dropped, so importing never loses
 * content.
 */
export function markdownToDoc(markdown: string): RichTextDoc {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content: RichTextNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code
    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence) {
      const language = fence[1] ?? '';
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!)) body.push(lines[i]!), i++;
      i++; // closing fence
      content.push({
        type: 'code_block',
        ...(language ? { attrs: { language } } : {}),
        content: [{ type: 'text', text: body.join('\n') }],
      });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      content.push({
        type: 'heading',
        attrs: { level: heading[1]!.length },
        content: parseInline(heading[2]!),
      });
      i++;
      continue;
    }

    if (/^(?:---|\*\*\*|___)\s*$/.test(line)) {
      content.push({ type: 'horizontal_rule' });
      i++;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) {
        body.push(lines[i]!.replace(/^>\s?/, ''));
        i++;
      }
      content.push({
        type: 'blockquote',
        content: markdownToDoc(body.join('\n')).content,
      });
      continue;
    }

    // Task list — checked before bullets, since `- [ ]` also matches a bullet.
    if (/^\s*[-*]\s+\[[ xX]\]\s+/.test(line)) {
      const items: RichTextNode[] = [];
      while (i < lines.length && /^\s*[-*]\s+\[[ xX]\]\s+/.test(lines[i]!)) {
        const m = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]!)!;
        items.push({
          type: 'task_item',
          attrs: { checked: m[1]!.toLowerCase() === 'x' },
          content: parseInline(m[2]!),
        });
        i++;
      }
      content.push({ type: 'bullet_list', content: items });
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: RichTextNode[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i]!)) {
        items.push({
          type: 'list_item',
          content: [{ type: 'paragraph', content: parseInline(lines[i]!.replace(/^\s*[-*+]\s+/, '')) }],
        });
        i++;
      }
      content.push({ type: 'bullet_list', content: items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: RichTextNode[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i]!)) {
        items.push({
          type: 'list_item',
          content: [
            { type: 'paragraph', content: parseInline(lines[i]!.replace(/^\s*\d+[.)]\s+/, '')) },
          ],
        });
        i++;
      }
      content.push({ type: 'ordered_list', content: items });
      continue;
    }

    // Paragraph: consume until a blank line or the start of another block.
    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !isBlockStart(lines[i]!)) {
      paragraph.push(lines[i]!);
      i++;
    }
    if (paragraph.length > 0) {
      content.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) });
    } else {
      i++; // safety: never loop without consuming
    }
  }

  return { type: 'doc', content };
}

function isBlockStart(line: string): boolean {
  return (
    /^#{1,6}\s/.test(line) ||
    /^>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+[.)]\s+/.test(line) ||
    /^```/.test(line) ||
    /^(?:---|\*\*\*|___)\s*$/.test(line)
  );
}

const INLINE = /(\*\*|__)(.+?)\1|(\*|_)(.+?)\3|`([^`]+)`|~~(.+?)~~|\[([^\]]*)\]\(([^)]+)\)/g;

function parseInline(text: string): RichTextNode[] {
  const nodes: RichTextNode[] = [];
  let cursor = 0;

  for (const m of text.matchAll(INLINE)) {
    const at = m.index;
    if (at > cursor) nodes.push({ type: 'text', text: text.slice(cursor, at) });

    if (m[2] !== undefined) {
      nodes.push({ type: 'text', text: m[2], marks: [{ type: 'bold' }] });
    } else if (m[4] !== undefined) {
      nodes.push({ type: 'text', text: m[4], marks: [{ type: 'italic' }] });
    } else if (m[5] !== undefined) {
      nodes.push({ type: 'text', text: m[5], marks: [{ type: 'code' }] });
    } else if (m[6] !== undefined) {
      nodes.push({ type: 'text', text: m[6], marks: [{ type: 'strike' }] });
    } else if (m[8] !== undefined) {
      nodes.push({
        type: 'text',
        text: m[7] || m[8],
        marks: [{ type: 'link', attrs: { href: m[8] } }],
      });
    }

    cursor = at + m[0].length;
  }

  if (cursor < text.length) nodes.push({ type: 'text', text: text.slice(cursor) });
  return nodes.length > 0 ? nodes : [{ type: 'text', text }];
}

/* ------------------------------------------------------------------ */
/* Convenience                                                         */
/* ------------------------------------------------------------------ */

export function emptyDoc(): RichTextDoc {
  return { type: 'doc', content: [{ type: 'paragraph', content: [] }] };
}

export function textToDoc(text: string): RichTextDoc {
  return {
    type: 'doc',
    content: text
      .split(/\n{2,}/)
      .map((block) => ({ type: 'paragraph', content: [{ type: 'text', text: block }] })),
  };
}

/**
 * Derive a title from a body when the user did not type one.
 *
 * Takes the first non-empty line, strips Markdown noise, and truncates on a
 * word boundary so titles never end mid-word.
 */
export function deriveTitle(text: string, maxLength = 60): string {
  const first = text
    .split('\n')
    .map((l) => l.replace(/^[#>\-*+\s]+/, '').trim())
    .find(Boolean);
  if (!first) return '';
  if (first.length <= maxLength) return first;
  const cut = first.slice(0, maxLength);
  const space = cut.lastIndexOf(' ');
  return `${space > maxLength * 0.6 ? cut.slice(0, space) : cut}…`;
}
