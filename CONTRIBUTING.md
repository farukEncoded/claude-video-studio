# Contributing

Thanks for helping. Small, focused pull requests are easiest to review.

## Setup

- Node.js 22+. Nothing to `npm install`: the scripts use only Node's standard library.
- Run the tests: `node --test "tests/*.test.mjs"` (no video tools needed).
- To try the real thing, install the tools once (`node skills/video-studio/scripts/studio.mjs setup --yes`) and
  point Claude Code at your clone: copy or link `skills/video-studio` into `~/.claude/skills/`, or run
  `claude plugin validate .` and install the repo as a local marketplace (`/plugin marketplace add ./`).

## Where things go

| Change | File |
|---|---|
| What Claude asks and in what order | `skills/video-studio/SKILL.md` (keep it under ~300 lines), `references/questions.md` |
| How a step works in detail | `skills/video-studio/references/*.md` |
| Defaults, platforms, styles, languages, video types | `skills/video-studio/presets/*.json` (data only) |
| Animation and layout | `skills/video-studio/templates/<name>/index.html` |
| CLI behaviour | `skills/video-studio/scripts/studio.mjs` and `scripts/lib/*.mjs` |

## Rules

- Scripts: ESM, no npm dependencies, Windows + macOS + Linux. Every command an agent parses supports `--json`.
- Never print, log or commit API keys. Keys live in `~/.video-studio/.env` or the environment only.
- Templates must pass `hyperframes check` with 0 errors at 9:16, 16:9, 1:1 and 4:5:
  `node skills/video-studio/scripts/studio.mjs new "Test" --type ad --platform reels` then `studio check <project>`.
- Adding a language: add it to `presets/languages.json` (name, script, rtl, font, voices, speech rate), then
  update `references/languages.md`. The preset tests check the shape.
- Add or update a test in `tests/` for any script change.
- Write docs in plain, short sentences; say what is verified and what is not.
