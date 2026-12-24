# AGENTS.md — claude-video-studio

## Purpose
Open-source agent skill (`video-studio`) that turns Claude Code (or any skills-capable agent) into an interactive video
studio: ads, promos, intros, explainers, photo videos, clips from long videos, captions and exports. Guided questions with
saved defaults, voice and captions in 31 languages, free music and photos, self-update, and a one-line install.

## Layout
- `INSTALL.md` — how Claude installs it for someone and guides the first video. `README.md` opens with the line to paste.
- `skills/video-studio/SKILL.md` — the skill (interactive router). Keep it under ~300 lines; detail goes in `references/`.
- `skills/video-studio/references/` — questions, create / change / edit flow, sound, languages, platforms, setup, checklist.
- `skills/video-studio/presets/` — JSON data shared by skill and scripts: defaults, video types, platforms, styles,
  languages, use cases, music list (written by `tools/music-picks.mjs`).
- `skills/video-studio/templates/` — HyperFrames projects `ad` (six layouts) and `intro`; photo videos come from `montage.mjs`.
- `skills/video-studio/version.json` — version, repo and the pinned HyperFrames version.
- `skills/video-studio/scripts/studio.mjs` — zero-dependency Node CLI; commands live in `scripts/lib/`:
  `start` (start, ideas) · `update` · `project` (new, build, check, render, clone) · `montage` · `voice` + `tts` · `revise` (set, undo,
  still, looks, review) · `words` · `clips` (transcript, clip, join, mix) · `edit` (caption) · `media` (probe, sheet, cut, export) ·
  `music` + `catalog` + `sounds` · `photos` · `library` (licences, open libraries) · `colors` · `context` · `doctor`, `setup`, `keys`, `config`.
- `skills/video-studio/scripts/bootstrap.{ps1,sh}` — gets a private Node.js if needed, then runs `studio.mjs setup`.
- `install.{ps1,sh}` — one-line installer: copies the skill into the agent skill folders, then bootstraps.
- `.claude-plugin/` — the repo is a one-plugin Claude Code marketplace (`video-studio@video-studio`).
- `tests/` — `node --test` unit tests; `tests/real/first-video.mjs` makes a real video with an installed skill,
  `tests/real/cloud/` does it in a stand-in for Claude's cloud (Docker, a filtering proxy).
- `site/` — the public page (ten films on a street at night, and the guide), a Website Studio project; `tools/site.mjs` builds it.
  Its films and pictures are on the branch `site-media`, so that nobody who installs the skill downloads them.
- `tools/` — `pack.mjs` (release ZIP), `music-picks.mjs`, `site.mjs`. `docs/` — tool study, pictures for the README.
- `.github/workflows/` — `ci.yml` (unit tests on 3 OSes), `real-video.yml` (installer + real video on clean machines),
  `cloud.yml` (the stand-in for the cloud), `pages.yml` (builds and publishes the page), `release.yml` (tag `vX.Y.Z` → release with `video-studio.zip`).

## Commands
- Tests: `node --test "tests/*.test.mjs"` (a bare folder argument fails on Node 22)
- Validate the plugin: `claude plugin validate .`
- Installer dry run: `powershell -File install.ps1 -PlanOnly -NoClaude -Target <dir>` · `bash install.sh --plan --no-claude --target <dir>`
- Doctor: `node skills/video-studio/scripts/studio.mjs doctor` · all commands: `… studio.mjs help`
- A real video, start to finish (needs the video tools): `node tests/real/first-video.mjs skills/video-studio <work folder> [--voice]`
- The page: `node tools/site.mjs _site --check` (needs a copy of claude-website-studio next to this repo, or `--studio <folder>`)
- The guide has one source for both skills, in claude-website-studio: `node ../claude-website-studio/tools/guide/make.mjs video site`.
  Never edit `site/custom/guide*.html` or its block in `site/custom.css` by hand.
- Release: raise `version.json`, `plugin.json` and `CHANGELOG.md` together, then tag (see CONTRIBUTING.md)
- After adding or removing a skill file: `node tools/pack.mjs --list` (writes `files.txt`, which cloud installs read)
- Try things without touching your own settings: set `VIDEO_STUDIO_HOME` to an empty folder

## Conventions
- Scripts: Node >= 22, ESM, no npm dependencies, cross-platform (Windows, macOS, Linux). Never print secrets.
- Every command that agents parse supports `--json`.
- Secrets live only in `~/.video-studio/.env` (or the process env); never in the repo, presets or `.ai/`.
- Presets are data, not code; the skill reads them, the scripts read them.
- Templates must pass `studio check` with 0 errors at 9:16, 16:9, 1:1 and 4:5, in every style.
- Write for people who have never seen a terminal: plain words in everything they read, no jargon in questions.
- Free media: only licences that allow ads and changes, always with the credit line.
- Commits and tags: the committer is a GitHub no-reply address, never a personal one. With `--author` alone git still writes the
  computer's own identity, so set `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` as well.

## Roles
None assigned. Do what the user asks; follow the shared protocol.

## Auto-commit
yes

Shared AI protocol: project memory lives in .ai/ (STATE, HANDOFF, DECISIONS, LOG, tasks).
