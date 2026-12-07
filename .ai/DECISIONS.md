# Decisions — claude-video-studio

Active index:
- D-001 One skill `video-studio`, router + references + presets + templates + Node CLI
- D-002 Render stack: HyperFrames + FFmpeg; local-first voice/captions, keys optional
- D-003 Zero-dependency Node CLI (`studio.mjs`) with tiny OS bootstraps
- D-004 Interactive flow: ask only what is missing, defaults from the saved preset
- D-005 API keys typed into a local hidden-input window, stored in ~/.video-studio/.env
- D-006 Captions for AI voice from script + TTS timing, ASR only for recorded speech
- D-007 Distribution: Claude plugin marketplace + `npx skills add` + install scripts, MIT licence
- D-008 Templates keep scenes inline in one root composition; project.json is the source of truth for scenes
- D-009 Free music/sfx via Openverse, only licences that allow ads (CC0, PD, CC BY; BY-SA on request)

## D-001 One skill `video-studio` — active
2026-12-07 · claude-desktop/opus-5.5 · task: T-001
Decision: ship a single skill named `video-studio` whose SKILL.md is a short interactive router; detail lives in
`references/`, shared data in `presets/*.json`, starter HyperFrames projects in `templates/`.
Why: one entry point (`/video-studio`) is simplest for users; progressive disclosure keeps context small.
Rejected: many small skills (users must know which to call); one giant SKILL.md (slow, costly context).

## D-002 Render stack: HyperFrames + FFmpeg — active
2026-12-07 · claude-desktop/opus-5.5 · depends on: D-001 · task: T-001
Decision: compose and render with HyperFrames (HTML + GSAP → MP4, Apache-2.0); edit/encode with FFmpeg; voice with
Kokoro (local, free), Gemini TTS or ElevenLabs (keys); captions with Parakeet/whisper.cpp (local) or script timing.
Why: matches the stack already proven in the owner's own SOPs; free and open; deterministic renders.
Rejected: Remotion (company licence for teams of 4+); cloud-only editors (not installable, not free).

## D-003 Zero-dependency Node CLI — active
2026-12-07 · claude-desktop/opus-5.5 · depends on: D-002 · task: T-001
Decision: all helpers in one ESM CLI `scripts/studio.mjs` (+ `scripts/lib/`), Node >= 22, no npm packages;
`bootstrap.ps1` / `bootstrap.sh` only install Node + FFmpeg and then call `studio.mjs setup`.
Why: HyperFrames already needs Node 22, so Node is a free dependency; one language = one set of tests, works on
every OS; no `npm install` step that can fail.
Rejected: Python helpers (second runtime required for core); duplicated logic in PowerShell + bash.

## D-004 Interactive flow asks only what is missing — active
2026-12-07 · claude-desktop/opus-5.5 · depends on: D-001 · task: T-001
Decision: parse the request first, then ask the remaining questions in at most two AskUserQuestion rounds
(4 questions each) plus one chat message for context; every "(Recommended)" option comes from the user's saved
preset in `~/.video-studio/config.json`, which the user changes in chat.
Why: interactive but fast; a returning user clicks through in seconds or says "use my defaults".

## D-005 API keys through a local hidden-input window — active
2026-12-07 · claude-desktop/opus-5.5 · task: T-001
Decision: `studio.mjs keys set <NAME>` opens a separate terminal window with hidden input and saves to
`~/.video-studio/.env` (chmod 600 on POSIX); keys are never echoed, logged or committed. Pasting into chat is a
fallback only when the user explicitly prefers it.
Why: keeps keys out of chat transcripts and repos while staying a one-step flow.

## D-006 Captions from script + TTS timing — active
2026-12-07 · claude-desktop/opus-5.5 · depends on: D-002 · task: T-001
Decision: when the voice is generated from a script, `studio.mjs tts` writes `<voice>.timing.json` (line and word
times: Kokoro per line, ElevenLabs character alignment, Gemini silence-split with proportional fallback);
ASR (`hyperframes transcribe`) is only used for recorded speech.
Why: works in every language, even ones local ASR does not cover, with no extra key.

## D-007 Distribution and licence — active
2026-12-07 · claude-desktop/opus-5.5 · task: T-001
Decision: repo is a one-plugin Claude Code marketplace: `.claude-plugin/marketplace.json` (name `video-studio`,
plugin `source: "./"`) + `.claude-plugin/plugin.json` (version lives here) + `icon.png`; the skill is
auto-discovered from `skills/`, so no `skills`/`strict` fields. Install: `/plugin marketplace add
farukEncoded/claude-video-studio` + `/plugin install video-studio@video-studio`, `npx skills add`, or
`install.ps1` / `install.sh` (copy into ~/.claude/skills, replace only an existing Video Studio, then bootstrap).
MIT licence. Names must not start with `claude-` (plugin rule), so the repo is claude-video-studio but the
plugin and marketplace are `video-studio`. (Updated 2026-12-07 after reading the plugin docs and `claude plugin validate`.)
Why: covers Claude Code, Claude desktop Code tab and other agents with one repo layout.

## D-008 Inline scenes in one root composition — active
2026-12-07 · claude-desktop/opus-5.5 · depends on: D-002 · task: T-001
Decision: the ad and intro templates keep every scene as an inline `<section class="scene clip">` (wrapped in
`<!-- vs:scene id -->` markers) inside one root composition, not as sub-composition files. `build` treats
project.json as the source of truth: it removes scene blocks not listed there and restores listed ones from the
skill's template. Scene lengths come from voice timing, else from type weights with per-scene minimums
(video-types.json `minSeconds`: hook 2 s, CTA 3 s).
Why: root-level `data-composition-variables` drive every text, colour and image, so `render --batch` variants and
language clones work without touching HTML, and one file is easy for an agent to patch with markers.
Rejected: one sub-composition per scene (variables would have to be threaded through each mount).
Cost: `hyperframes check` keeps 5–8 lint warnings (`nested_structure_needs_subcomposition`,
`timeline_track_too_dense`, `composition_file_too_large`); they are expected and documented. Errors must stay at 0.

## D-009 Free music and sound effects from Openverse — active
2026-12-07 · claude-desktop/opus-5.5 · depends on: D-002, D-004 · task: T-002
Decision: when the person has no track, `studio music search` queries the Openverse API (Jamendo, ccMixter,
Wikimedia for music; Freesound for sfx) with license=cc0,pdm,by by default (`--license free|credit|sharealike`);
the person picks from the top 3 with listen links; `studio music get <id>` downloads only that file, checks it
is audio, wires music.file / sfx and writes CREDITS.md with the credit line.
Why: no key, one API with clear licence data for every track; NC and ND licences cannot be used in ads/edits.
Rejected: scraping "free mp3" or YouTube sites (rights unclear); Pixabay/Jamendo APIs (need keys); Openverse
category=music filter (too sparse: drops Wikimedia and ccMixter).
