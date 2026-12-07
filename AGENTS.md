# AGENTS.md — claude-video-studio

## Purpose
Open-source agent skill (`video-studio`) that turns Claude Code (or any skills-capable agent) into an
interactive video studio: create ads, promos, intros and explainers, or edit existing videos, with a guided
question flow, saved default presets, multi-language voice and captions, and a one-command installer for the
video toolchain (Node 22, FFmpeg, HyperFrames, Chrome headless, optional Kokoro/Whisper, optional API keys).

## Layout
- `skills/video-studio/SKILL.md` — the skill (interactive router). Keep it under ~300 lines; detail goes in `references/`.
- `skills/video-studio/references/` — create flow, edit flow, question payloads, ad craft, languages, platforms, recipes.
- `skills/video-studio/presets/` — JSON data the flow and scripts share (defaults, video types, platforms, styles, languages).
- `skills/video-studio/templates/` — HyperFrames starter projects (`ad`, `intro`), aspect-agnostic, variable-driven.
- `skills/video-studio/scripts/studio.mjs` — zero-dependency Node CLI (doctor, setup, keys, config, new, context, tts,
  music, build, check, render, caption, cut-silence, export…); modules in `scripts/lib/` (`edit.mjs` = caption overlay
  projects, `music.mjs` = free music/sfx search + download via Openverse, licences that allow ads only).
- `skills/video-studio/scripts/bootstrap.{ps1,sh}` — installs Node 22 + FFmpeg, then runs `studio.mjs setup`.
- `install.{ps1,sh}` — one-line installer: copies the skill into the agent skill folders, then bootstraps.
- `.claude-plugin/` — `marketplace.json` + `plugin.json` + `icon.png`: the repo is a one-plugin Claude Code marketplace
  (`video-studio@video-studio`); the skill is auto-discovered from `skills/`.
- `README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `LICENSE` (MIT), `.github/workflows/ci.yml` (tests on 3 OSes).
- `tests/` — `node --test` unit tests for the scripts.

## Commands
- Tests: `node --test "tests/*.test.mjs"` (a bare folder argument fails on Node 22)
- Validate the plugin: `claude plugin validate .`
- Installer dry run: `powershell -File install.ps1 -PlanOnly -NoClaude -Target <dir>` · `bash install.sh --plan --no-claude --target <dir>`
- Doctor: `node skills/video-studio/scripts/studio.mjs doctor`
- Lint a template: `cd <project> && hyperframes check`

## Conventions
- Scripts: Node >= 22, ESM, no npm dependencies, cross-platform (Windows, macOS, Linux). Never print secrets.
- Every command that agents parse supports `--json`.
- Secrets live only in `~/.video-studio/.env` (or the process env); never in the repo, presets or `.ai/`.
- Presets are data, not code; the skill reads them, the scripts read them.
- Templates must pass `hyperframes check` with 0 errors at 9:16, 16:9, 1:1 and 4:5.

## Roles
None assigned. Do what the user asks; follow the shared protocol.

## Auto-commit
yes

Shared AI protocol: project memory lives in .ai/ (STATE, HANDOFF, DECISIONS, LOG, tasks).
