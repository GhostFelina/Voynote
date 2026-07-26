#!/usr/bin/env node
/**
 * Translation completeness check.
 *
 * TypeScript already makes a missing key a compile error, because every locale
 * is typed as `Messages`. This script exists to catch the things the type
 * system cannot see:
 *
 *  1. **Placeholder drift** — a translation that says `{name}` where the
 *     English says `{count}` type-checks perfectly and renders a literal
 *     `{name}` to the user.
 *  2. **Untranslated strings** — a value copied verbatim from English. Some
 *     are legitimate (`Voynote`, `Beta`, `fps`), most are an oversight.
 *  3. **Missing plural categories** — a locale whose language needs `_few` or
 *     `_many` but only declares `_one` and `_other`.
 *
 * Runs in CI via `npm run verify`. Exits non-zero on a real problem; warnings
 * are printed but do not fail the build.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES_DIR = path.join(ROOT, 'packages/i18n/src/locales');

/** Locales whose plural rules need more than `one`/`other`. */
const EXTRA_PLURAL_CATEGORIES = {
  ru: ['few', 'many'],
};

/** Values that are legitimately identical across languages. */
const ALLOWED_IDENTICAL = new Set([
  'Voynote',
  'Beta',
  'GitHub',
  'Google',
  'Apple',
  'fps',
  'Markdown',
  'PDF',
  'KVKK',
  'ICO',
]);

/* ------------------------------------------------------------------ */
/* Parse                                                               */
/* ------------------------------------------------------------------ */

/**
 * Pull `key: 'value'` pairs out of a locale module.
 *
 * A regex rather than an import: these are `.ts` files with a type annotation
 * that plain Node cannot evaluate, and adding a TypeScript loader just to lint
 * strings would make the check slower than the build it guards.
 */
function parseLocale(file) {
  const source = readFileSync(file, 'utf8');
  const entries = new Map();

  // Matches: `  key: 'value',` including escaped quotes and multi-line strings
  // joined by the formatter.
  const pattern = /^\s{4}([A-Za-z0-9_]+):\s*\n?\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/gm;

  for (const match of source.matchAll(pattern)) {
    const key = match[1];
    const raw = match[2].slice(1, -1).replace(/\\'/g, "'").replace(/\\"/g, '"');
    entries.set(key, raw);
  }

  return entries;
}

function placeholders(value) {
  return new Set([...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
}

/* ------------------------------------------------------------------ */
/* Check                                                               */
/* ------------------------------------------------------------------ */

const files = readdirSync(LOCALES_DIR).filter((name) => name.endsWith('.ts'));
const english = parseLocale(path.join(LOCALES_DIR, 'en.ts'));

const errors = [];
const warnings = [];

console.log(`\n  Checking ${files.length} locales against ${english.size} English keys\n`);

for (const file of files) {
  const locale = path.basename(file, '.ts');
  if (locale === 'en') continue;

  const messages = parseLocale(path.join(LOCALES_DIR, file));
  let identical = 0;
  let missing = 0;

  for (const [key, englishValue] of english) {
    const value = messages.get(key);

    if (value === undefined) {
      // Plural variants English does not have are not required elsewhere.
      if (!/_(one|other|few|many|zero|two)$/.test(key)) {
        errors.push(`${locale}: missing key "${key}"`);
        missing++;
      }
      continue;
    }

    // --- placeholders -------------------------------------------
    const expected = placeholders(englishValue);
    const actual = placeholders(value);

    for (const name of expected) {
      if (!actual.has(name)) {
        errors.push(`${locale}: "${key}" is missing placeholder {${name}}`);
      }
    }
    for (const name of actual) {
      if (!expected.has(name)) {
        errors.push(`${locale}: "${key}" has unexpected placeholder {${name}}`);
      }
    }

    // --- untranslated -------------------------------------------
    if (
      value === englishValue &&
      englishValue.length > 3 &&
      !ALLOWED_IDENTICAL.has(englishValue) &&
      !/^\{[\w]+\}$/.test(englishValue)
    ) {
      identical++;
    }
  }

  // --- plural categories -----------------------------------------
  const required = EXTRA_PLURAL_CATEGORIES[locale] ?? [];
  if (required.length > 0) {
    for (const key of english.keys()) {
      if (!key.endsWith('_other')) continue;
      const stem = key.slice(0, -'_other'.length);
      // Only complain when the key is genuinely a plural, i.e. it has a
      // `_one` sibling too.
      if (!english.has(`${stem}_one`)) continue;

      for (const category of required) {
        if (!messages.has(`${stem}_${category}`)) {
          warnings.push(`${locale}: "${stem}" has no _${category} form (needed for this language)`);
        }
      }
    }
  }

  const status = missing === 0 ? 'ok' : `${missing} missing`;
  const note = identical > 0 ? `, ${identical} identical to English` : '';
  console.log(`  ${locale.padEnd(4)} ${String(messages.size).padStart(4)} keys — ${status}${note}`);

  if (identical > 5) {
    warnings.push(`${locale}: ${identical} values are identical to English — probably untranslated`);
  }
}

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

if (warnings.length > 0) {
  console.log(`\n  ${warnings.length} warning(s):\n`);
  for (const warning of warnings.slice(0, 20)) console.log(`    ! ${warning}`);
  if (warnings.length > 20) console.log(`    … and ${warnings.length - 20} more`);
}

if (errors.length > 0) {
  console.error(`\n  ${errors.length} error(s):\n`);
  for (const error of errors.slice(0, 40)) console.error(`    ✗ ${error}`);
  if (errors.length > 40) console.error(`    … and ${errors.length - 40} more`);
  console.error('');
  process.exit(1);
}

console.log('\n  All locales complete and consistent.\n');
