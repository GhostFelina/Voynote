#!/usr/bin/env bash
#
# Local backup.
#
# Creates a timestamped, compressed snapshot of the repository outside the
# repository — on the Desktop, next to the project, where it is visible rather
# than buried in a cache directory nobody looks in.
#
# What it deliberately does *not* include: `node_modules`, build output, and
# `.git`. Those are either reproducible from `package-lock.json` or already
# backed up by being on GitHub. Including them turns a 3 MB snapshot into a
# 900 MB one, and a backup nobody keeps because it is too big is not a backup.
#
# What it *does* include: `.env*` files, which are excluded from git precisely
# because they hold secrets — meaning this local snapshot is the only copy.
# That is the whole reason this script exists alongside GitHub.
#
# Usage:
#   npm run backup              snapshot to ~/Desktop/Voynote_Yedek
#   bash scripts/backup.sh DIR  snapshot to DIR
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$(basename "$ROOT")"
DEST="${1:-$HOME/Desktop/${PROJECT}_Yedek}"
STAMP="$(date +%Y-%m-%d_%H%M)"
ARCHIVE="$DEST/${PROJECT}_${STAMP}.tar.gz"

# Keep this many snapshots; older ones are pruned at the end.
KEEP=10

mkdir -p "$DEST"

echo ""
echo "  Voynote backup"
echo "  source : $ROOT"
echo "  target : $ARCHIVE"
echo ""

# --- record what was backed up ---------------------------------------
# A snapshot you cannot place in history is hard to trust. This manifest makes
# each archive self-describing even if the repo it came from is long gone.
MANIFEST="$(mktemp)"
trap 'rm -f "$MANIFEST"' EXIT

{
  echo "Voynote backup"
  echo "created:  $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "host:     $(hostname)"
  echo "source:   $ROOT"
  if git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
    echo "branch:   $(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
    echo "commit:   $(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)"
    echo "tag:      $(git -C "$ROOT" describe --tags --abbrev=0 2>/dev/null || echo none)"
    echo "dirty:    $(test -n "$(git -C "$ROOT" status --porcelain)" && echo yes || echo no)"
  else
    echo "git:      not a repository"
  fi
  echo "version:  $(node -p "require('$ROOT/package.json').version" 2>/dev/null || echo unknown)"
} > "$MANIFEST"

cp "$MANIFEST" "$ROOT/.backup-manifest.txt"

# --- archive ---------------------------------------------------------
tar --exclude='./node_modules' \
    --exclude='./**/node_modules' \
    --exclude='./.git' \
    --exclude='./.turbo' \
    --exclude='./**/.turbo' \
    --exclude='./**/.next' \
    --exclude='./**/.expo' \
    --exclude='./**/dist' \
    --exclude='./**/build' \
    --exclude='./.vercel' \
    --exclude='./**/*.tsbuildinfo' \
    --exclude='./.DS_Store' \
    --exclude='./**/.DS_Store' \
    -czf "$ARCHIVE" \
    -C "$ROOT" .

rm -f "$ROOT/.backup-manifest.txt"

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
echo "  archived: $SIZE"

# --- verify ----------------------------------------------------------
# An unverified backup is a guess. Listing the archive proves it is at least
# readable and non-empty before we go and prune an older one.
COUNT="$(tar -tzf "$ARCHIVE" | wc -l | tr -d ' ')"
if [ "$COUNT" -lt 50 ]; then
  echo "  FAILED: archive holds only $COUNT entries — refusing to prune."
  exit 1
fi
echo "  verified: $COUNT entries"

# --- prune -----------------------------------------------------------
mapfile -t OLD < <(ls -1t "$DEST"/${PROJECT}_*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) || true)
if [ "${#OLD[@]}" -gt 0 ]; then
  for file in "${OLD[@]}"; do
    rm -f "$file"
    echo "  pruned:   $(basename "$file")"
  done
fi

echo ""
echo "  Done. $(ls -1 "$DEST"/${PROJECT}_*.tar.gz 2>/dev/null | wc -l | tr -d ' ') snapshot(s) kept in $DEST"
echo ""
