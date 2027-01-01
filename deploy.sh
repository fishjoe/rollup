#!/usr/bin/env bash
set -euo pipefail

REPO="fishjoe/rollup"
OLD_REPO="fishjoe/tripflow"
BRANCH="main"
OWNER="${REPO%%/*}"
REPO_NAME="${REPO##*/}"
URL="https://${OWNER}.github.io/${REPO_NAME}/"

command -v gh >/dev/null 2>&1 || { echo "GitHub CLI (gh) not found. Install it first."; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Not logged into GitHub. Run: gh auth login"; exit 1; }

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git init -b "$BRANCH"
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "https://github.com/${REPO}.git"
fi

if ! gh repo view "$REPO" >/dev/null 2>&1; then
  echo "Creating ${REPO}..."
  gh repo create "$REPO" --public --source=. --remote=origin --push
else
  echo "Pushing to ${REPO}..."
  git push -u origin "$BRANCH"
fi

echo "Configuring GitHub Pages (main / root)..."
gh api -X PUT "repos/${REPO}/pages" \
  -f 'source[branch]='"${BRANCH}" \
  -f 'source[path]=/' >/dev/null 2>&1 || true

PAGE_FILE="$(mktemp)"
trap 'rm -f "$PAGE_FILE"' EXIT

echo "Waiting for ${URL}..."
for _ in $(seq 1 30); do
  if curl -fsSL "$URL" -o "$PAGE_FILE" 2>/dev/null && grep -q 'Rollup' "$PAGE_FILE"; then
    echo "Deployed: ${URL}"
    break
  fi
  sleep 2
done

if ! grep -q 'Rollup' "$PAGE_FILE" 2>/dev/null; then
  echo "Deployment verification failed; ${OLD_REPO} was not deleted." >&2
  exit 1
fi

if [ "${1:-}" = "--delete-old" ]; then
  echo "Backing up ${OLD_REPO} before deletion..."
  BACKUP="../tripflow-backup-$(date +%Y%m%d-%H%M%S)"
  gh repo clone "$OLD_REPO" "$BACKUP" >/dev/null
  echo "Deleting ${OLD_REPO} (irrecoverable)..."
  gh repo delete "$OLD_REPO" --yes
  echo "Deleted ${OLD_REPO}. Backup: ${BACKUP}"
else
  echo "${OLD_REPO} kept. Re-run with --delete-old to remove it after confirming."
fi