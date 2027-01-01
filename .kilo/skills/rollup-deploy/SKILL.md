---
name: rollup-deploy
description: Deploy the Rollup (fishjoe/rollup) static app after every change, including validation, commit, push, and live verification.
---

# Rollup deploy

Use this workflow after any change in `/Users/zhouyu/Projects/rollup` (`app.js`, `index.html`, `data/*`, `assets/*`, `manifest.webmanifest`, `deploy.sh`, or project skill/config). Deploy immediately; do not ask for a separate deploy approval.

## Standard loop

1. Review changes:
   - `git status --short`
   - `git diff --check`
   - Stage only intended files; never commit secrets.

2. Validate:
   - `node --check app.js data/schema.js`
   - `cd /tmp/rollup-test && node local-suite.js` (jsdom/static suite on `127.0.0.1:8767`)
   - For behavior changes, exercise the affected flow in jsdom or a browser: new trip, first-day focus/default code, import update, tree/back-to-current, save/refresh.

3. Bump the user-facing version when behavior or assets change:
   - `data/schema.js`: set `window.ROLLUP_VERSION` to the next patch (e.g. `2.8.3`).
   - `index.html`: replace every `?v=<old>` with the new version (manifest, scripts, logo, icons, `gmail-config.js`).
   - Keep `manifest.webmanifest` icon paths valid.

4. Commit:
   - `git add <intended files>` (include skill/config files if changed)
   - `git commit -m "<concise imperative message>"`
   - `deploy.sh` only pushes; it does not commit. A clean push requires a commit first.

5. Deploy:
   - `./deploy.sh`
   - It pushes `main`, configures GitHub Pages main/root, and waits for the URL to contain `Rollup`.
   - Do not use `--delete-old`; the old `fishjoe/tripflow` repo is already gone and `/tripflow/` should 404.

6. Verify live beyond the deploy script:
   - `curl -fsSL https://fishjoe.github.io/rollup/ -o /tmp/rollup-live.html`
   - Confirm the new version/title/feature marker in the HTML.
   - `curl -fsSI` the manifest and icons; expect `200` and `application/manifest+json` / `image/png` as appropriate.
   - If the browser looks stale, hard refresh or clear the icon cache; check the version badge and `?v=` query strings.

7. If verification fails:
   - Do not delete the old repo.
   - Check `git status`, remote branch, Pages build, and `./deploy.sh` output; fix and rerun the loop.
   - Report the live URL, commit, version, and test results.

## Notes

- `gh` may not be on `PATH`; if needed use `/tmp/gh-macos/gh_2.108.0_macos_amd64/bin/gh`.
- The app stores data in `localStorage` (`rollup.localGroups`, `rollup.currentGroup`); imports merge/update by `meta.groupId`.
- Do not edit `.kilo/agent-manager.json`; use the Agent Manager API for session/worktree state.