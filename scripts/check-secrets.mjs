#!/usr/bin/env node
/**
 * Secret scanner.
 *
 * Runs in three places, and the redundancy is the point:
 *
 *  1. **Pre-commit hook** — catches a secret before it enters history, which
 *     is the only cheap time to catch one. Once a secret is committed, the fix
 *     is a history rewrite *and* rotating the credential, because anyone who
 *     cloned in between still has it.
 *  2. **CI** — catches what someone committed with `--no-verify`.
 *  3. **`npm run verify`** — catches it before you push.
 *
 * Scans **staged content** when run as a hook, and the whole tree otherwise.
 *
 * Usage:
 *   node scripts/check-secrets.mjs           whole working tree
 *   node scripts/check-secrets.mjs --staged  staged changes only
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staged = process.argv.includes('--staged');

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

/**
 * Each rule is a provider-specific shape, not a generic "looks secret-ish"
 * regex. Generic rules produce so many false positives that people start
 * passing `--no-verify` habitually, and then the hook protects nothing.
 */
const RULES = [
  { name: 'AWS access key id', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'AWS secret access key', re: /aws_secret_access_key\s*=\s*\S{40}/i },
  { name: 'GitHub personal access token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'GitHub fine-grained token', re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/ },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'Stripe secret key', re: /\b[sr]k_live_[A-Za-z0-9]{20,}\b/ },
  { name: 'OpenAI / Anthropic key', re: /\b(sk-ant-|sk-)[A-Za-z0-9_-]{32,}\b/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'Expo access token', re: /\bexp_[A-Za-z0-9]{32,}\b/ },
  {
    name: 'Supabase service role JWT',
    // A JWT whose payload decodes to the service_role claim. Matching the
    // shape alone would flag every example token in the docs.
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/,
    verify: (match) => {
      try {
        const payload = JSON.parse(
          Buffer.from(match.split('.')[1] ?? '', 'base64url').toString('utf8'),
        );
        return payload.role === 'service_role' || payload.role === 'anon';
      } catch {
        return false;
      }
    },
  },
];

/** Files whose whole content is exempt. */
const ALLOWED_FILES = new Set(['.env.example', 'scripts/check-secrets.mjs']);

/** Any line carrying this marker is skipped, for documented false positives. */
const ALLOW_MARKER = 'secret-scan:allow';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.turbo',
  'dist',
  'build',
  '.expo',
  'coverage',
  '.vercel',
]);

const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|mov|zip|gz|pdf)$/i;

/* ------------------------------------------------------------------ */
/* Collect                                                             */
/* ------------------------------------------------------------------ */

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function filesToScan() {
  if (staged) {
    return git('diff', '--cached', '--name-only', '--diff-filter=ACM')
      .split('\n')
      .filter(Boolean);
  }
  return git('ls-files').split('\n').filter(Boolean);
}

function readContent(file) {
  // For a staged scan, read the *staged* blob rather than the working copy —
  // otherwise someone can stage a secret and then edit it out of the file.
  if (staged) {
    try {
      return git('show', `:${file}`);
    } catch {
      return null;
    }
  }
  try {
    const full = path.join(ROOT, file);
    if (statSync(full).size > 2 * 1024 * 1024) return null;
    return readFileSync(full, 'utf8');
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Scan                                                                */
/* ------------------------------------------------------------------ */

const findings = [];
let scanned = 0;

for (const file of filesToScan()) {
  if (ALLOWED_FILES.has(file)) continue;
  if (BINARY.test(file)) continue;
  if (file.split('/').some((part) => SKIP_DIRS.has(part))) continue;

  // A committed `.env` is a finding in itself, whatever is inside it.
  if (/(^|\/)\.env($|\.)/.test(file) && !file.endsWith('.example')) {
    findings.push({ file, line: 0, rule: 'Environment file must never be committed', text: '' });
    continue;
  }

  const content = readContent(file);
  if (content === null) continue;
  scanned++;

  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes(ALLOW_MARKER)) continue;
    if (line.length > 4000) continue; // minified or generated

    for (const rule of RULES) {
      const match = rule.re.exec(line);
      if (!match) continue;
      if (rule.verify && !rule.verify(match[0])) continue;

      findings.push({
        file,
        line: i + 1,
        rule: rule.name,
        // Never print the secret itself: this output ends up in CI logs, which
        // are frequently more public than the repository.
        text: `${match[0].slice(0, 6)}…${match[0].slice(-4)}`,
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

if (findings.length === 0) {
  console.log(`  No secrets found (${scanned} file${scanned === 1 ? '' : 's'} scanned).`);
  process.exit(0);
}

console.error(`\n  ${findings.length} possible secret(s) found:\n`);
for (const finding of findings) {
  console.error(`    ${finding.file}:${finding.line}`);
  console.error(`      ${finding.rule}${finding.text ? ` — ${finding.text}` : ''}`);
}

console.error(`
  Nothing was committed.

  If this is a real secret:
    1. Remove it from the file and put it in .env.local (which is gitignored).
    2. **Rotate it anyway.** If it ever reached a terminal, a log, or your
       clipboard history, treat it as compromised.

  If this is a false positive, add ${ALLOW_MARKER} to the end of that line
  with a comment explaining why.
`);

process.exit(1);
