# Handoff — 2026-12-24 02:29 from claude-desktop/opus-5.6 (none) → next: anyone
Task: T-003, T-004   Result: done (v0.3.1 released; website-studio v0.1.0 released, showcase live)
Did:
- 0.3.0: six looks, self-update, quick changes with undo, photo videos, clips, own voice, review on one sheet, INSTALL.md.
- 0.3.1: no hidden place data in finished files, .srt/.vtt captions, choose what stays visible of a photo, private Node.js, proxies,
  Claude's cloud sessions, the installed Chrome as second choice for rendering, "voice ready" only after it has spoken.
Next:
- Nothing is open. For what nobody tried yet see STATE.
Watch out:
- `macos-latest` machines on GitHub are scarce: a job that ends "cancelled" after about 20 minutes without a log never got one.
- `hyperframes render` insists on its own small Chrome unless HYPERFRAMES_BROWSER_PATH is set; `check` takes any Chrome. Setup writes
  `tools.browser` when the small one cannot be downloaded, and `toolEnv` passes it on.
- Behind a proxy Node.js 24.0 to 24.4 follows it for fetch only: `canUseProxy` and both bootstraps ask for 22.21 or 24.5.
- `net.mjs`, `update.mjs` and the installers exist in both studios on purpose (D-014). Change them in both repositories.
- The updater reads version.json and CHANGELOG.md from main (the first six bullets are shown): raise the version only with the tag.
- tests/real/first-video.mjs needs an empty folder; `hyperframes check` locks its folder on Windows for a while, set CI=1 in tests.
- Openverse has a daily limit without an account; the shipped music list and Wikimedia Commons still answer.
Files touched: see git log.
