# Handoff — 2026-12-24 10:59 from claude-desktop/opus-5.6 (none) → next: anyone
Task: T-005   Result: done (page live, v0.3.2 released)
Did:
- A public page, https://farukencoded.github.io/claude-video-studio/: the street of Website Studio's page at night with an open-air cinema,
  ten films made with this skill, one ad in six looks, a small change from start to end, five languages.
- A guide on it (guide.html): four ways (app, terminal, cloud, chat only), "Looks different?" under every step, a search over all answers.
- 0.3.2: photos fill the picture (their size was read as 0×0), photos are not saved again with every change, letters follow a new background.
Next:
- The Mac jobs of the 0.3.2 push were still waiting for a machine at 11:05 (Windows and Linux passed): `gh run view 51517281090` (a whole
  film), 51517281389 and 51517694660 (unit tests). If one failed, look at it first; otherwise nothing is open.
- For what nobody tried yet see STATE.
Watch out:
- The guide is written by claude-website-studio `tools/guide/make.mjs` (text.mjs, guide.css) for both pages: never edit `site/custom/guide*.html`
  or its block in `site/custom.css` here. A change there needs a commit in both repositories.
- Films and pictures of the page are on the branch `site-media` (folders files/, photos/); after a push there start the workflow `page` by hand.
- `pages.yml` builds with the release of Website Studio named in it (v0.1.1): raise it there when the page needs something newer.
- Commit numbers changed on 2026-12-24 (same files and dates): a git copy from before must be cloned again; plugins and folders are fine.
- `macos-latest` machines on GitHub are scarce: a job that ends "cancelled" after about 20 minutes without a log never got one.
- `hyperframes render` insists on its own small Chrome unless HYPERFRAMES_BROWSER_PATH is set; setup writes `tools.browser` when needed.
- Behind a proxy Node.js 24.0 to 24.4 follows it for fetch only: `canUseProxy` and both bootstraps ask for 22.21 or 24.5.
- `net.mjs`, `update.mjs` and the installers exist in both studios on purpose (D-014). Change them in both repositories.
- The updater reads version.json and CHANGELOG.md from main (the first six bullets are shown): raise the version only with the tag.
- tests/real/first-video.mjs needs an empty folder; `hyperframes check` locks its folder on Windows for a while, set CI=1 in tests.
- Openverse has a daily limit without an account; the shipped music list and Wikimedia Commons still answer.
Files touched: see git log.
