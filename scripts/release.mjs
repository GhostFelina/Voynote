#!/usr/bin/env node
/**
 * Release script.
 *
 * One command moves the whole monorepo to a new version: every `package.json`,
 * the mobile app's build numbers, `VERSIONS.md`, `CHANGELOG.md`, a git commit
 * and an annotated tag. Doing this by hand across six files is exactly the sort
 * of job that gets half-done, and a half-done version bump is worse than none —
 * you can no longer tell what is actually deployed.
 *
 * Usage:
 *   node scripts/release.mjs patch          0.1.0 -> 0.1.1
 *   node scripts/release.mjs minor          0.1.0 -> 0.2.0
 *   node scripts/release.mjs major          0.1.0 -> 1.0.0
 *   node scripts/release.mjs 0.4.2          explicit
 *
 * Flags:
 *   --dry      show what would change, write nothing
 *   --no-tag   bump and commit, but do not tag
 *   --notes "" one-line summary for the changelog entry
 *
 * Versioning follows SemVer, with the pre-1.0 reading that a minor bump may
 * break things and a patch may not.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every manifest that carries the product version. */
const MANIFESTS = [
  'package.json',
  'apps/web/package.json',
  'apps/mobile/package.json',
  'packages/core/package.json',
  'packages/i18n/package.json',
  'packages/canvas/package.json',
];

/* ------------------------------------------------------------------ */
/* Arguments                                                           */
/* ------------------------------------------------------------------ */

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry');
const skipTag = argv.includes('--no-tag');

const notesIndex = argv.indexOf('--notes');
const notes = notesIndex !== -1 ? (argv[notesIndex + 1] ?? '') : '';

const bump = argv.find((arg) => !arg.startsWith('--') && arg !== notes) ?? 'patch';

/* ------------------------------------------------------------------ */
/* Version maths                                                       */
/* ------------------------------------------------------------------ */

function readJson(relative) {
  return JSON.parse(readFileSync(path.join(ROOT, relative), 'utf8'));
}

function writeJson(relative, value) {
  // Trailing newline so the file stays diff-clean against every formatter.
  writeFileSync(path.join(ROOT, relative), `${JSON.stringify(value, null, 2)}\n`);
}

function nextVersion(current, kind) {
  if (/^\d+\.\d+\.\d+$/.test(kind)) return kind;

  const [major, minor, patch] = current.split('.').map(Number);
  switch (kind) {
    case 'major':
      return `${major + 1}.0.0`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
    default:
      throw new Error(`Unknown bump "${kind}". Use major, minor, patch, or an explicit version.`);
  }
}

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

const root = readJson('package.json');
const current = root.version;
const version = nextVersion(current, bump);

console.log(`\n  Voynote ${current}  →  ${version}\n`);

if (version === current) {
  console.error('  Nothing to do: that is already the current version.\n');
  process.exit(1);
}

// Refuse to release from a dirty tree. A tag that does not correspond to a
// commit is worse than no tag, because it looks authoritative.
let dirty = '';
try {
  dirty = git('status', '--porcelain');
} catch {
  console.error('  Not a git repository — run `git init` first.\n');
  process.exit(1);
}

if (dirty && !dryRun) {
  console.error('  Working tree is not clean. Commit or stash first:\n');
  console.error(`${dirty}\n`);
  process.exit(1);
}

/* --- manifests ---------------------------------------------------- */

for (const manifest of MANIFESTS) {
  if (!existsSync(path.join(ROOT, manifest))) {
    console.log(`  skip   ${manifest} (not present yet)`);
    continue;
  }
  const json = readJson(manifest);
  json.version = version;
  if (!dryRun) writeJson(manifest, json);
  console.log(`  bump   ${manifest}`);
}

/* --- mobile build numbers ----------------------------------------- */
// Store submissions are rejected if the build number does not increase, and
// unlike the version string it may never be reused — so it only ever goes up,
// even for a re-release of the same version.

const appConfig = 'apps/mobile/app.json';
if (existsSync(path.join(ROOT, appConfig))) {
  const config = readJson(appConfig);
  if (config.expo) {
    config.expo.version = version;
    config.expo.ios = config.expo.ios ?? {};
    config.expo.android = config.expo.android ?? {};
    config.expo.ios.buildNumber = String(Number(config.expo.ios.buildNumber ?? '0') + 1);
    config.expo.android.versionCode = Number(config.expo.android.versionCode ?? 0) + 1;
    if (!dryRun) writeJson(appConfig, config);
    console.log(
      `  bump   ${appConfig} (ios build ${config.expo.ios.buildNumber}, android ${config.expo.android.versionCode})`,
    );
  }
}

/* --- VERSIONS.md -------------------------------------------------- */

const date = new Date().toISOString().slice(0, 10);
const versionsPath = path.join(ROOT, 'VERSIONS.md');

if (existsSync(versionsPath)) {
  const source = readFileSync(versionsPath, 'utf8');
  const marker = '<!-- releases -->';
  const entry = `| \`${version}\` | ${date} | ${notes || '_no summary_'} |`;

  const updated = source.includes(marker)
    ? source.replace(marker, `${marker}\n${entry}`)
    : `${source}\n${entry}\n`;

  if (!dryRun) writeFileSync(versionsPath, updated);
  console.log('  write  VERSIONS.md');
}

/* --- CHANGELOG.md ------------------------------------------------- */

const changelogPath = path.join(ROOT, 'CHANGELOG.md');
if (existsSync(changelogPath)) {
  const source = readFileSync(changelogPath, 'utf8');
  const marker = '<!-- next -->';
  const heading = `## ${version} — ${date}\n\n${notes ? `${notes}\n` : '- _no summary_\n'}`;

  const updated = source.includes(marker)
    ? source.replace(marker, `${marker}\n\n${heading}`)
    : `${source}\n\n${heading}`;

  if (!dryRun) writeFileSync(changelogPath, updated);
  console.log('  write  CHANGELOG.md');
}

/* --- commit and tag ----------------------------------------------- */

if (dryRun) {
  console.log('\n  --dry: nothing was written.\n');
  process.exit(0);
}

git('add', '-A');
git('commit', '-m', `release: v${version}${notes ? ` — ${notes}` : ''}`);
console.log(`  commit release: v${version}`);

if (!skipTag) {
  git('tag', '-a', `v${version}`, '-m', notes || `Voynote v${version}`);
  console.log(`  tag    v${version}`);
}

console.log(`
  Done. To publish:

    git push origin main${skipTag ? '' : ' --follow-tags'}

  Vercel deploys from the push; the tag is what makes a deployment traceable
  back to an exact tree six months from now.
`);
