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
- D-010 Self-update from chat: detect how it was installed, always ask, keep a backup, settings survive
- D-011 One `start` call per session; first run gets a plain welcome and prompts that fit the computer
- D-012 Small changes go through `set` / `undo` / `still`; full render only after approval
- D-013 HyperFrames is pinned to a tested version (0.9.72); `latest` only on request
- D-014 Website skill is a separate repo (`claude-website-studio`), same shape, no shared runtime code
- D-015 One ad template with six layouts; looks and fonts are written literally into the page
- D-016 Free media: shipped music list first, then Openverse / Wikimedia / ccMixter; no API keys
- D-017 Lines and scenes without real words are left out, never filled with samples
- D-018 Sound effects are generated on the computer, off by default (on for intros)
- D-019 `voice` and `review` are single steps; the check report shows only what applies
- D-020 CI installs the skill on clean machines and makes a real video
- D-021 A private Node.js first; signed FFmpeg for Macs without Homebrew
- D-022 Finished files carry no place, phone or notes; HyperFrames usage data is off
- D-023 Cloud sessions: files one by one, projects in the repository, blocked addresses named, a stand-in to test
- D-024 The installed Chrome renders when HyperFrames' own cannot be downloaded; "ready" means tried
- D-025 The public page is the street by night, built with Website Studio; its films are on a branch of their own
- D-026 Letters follow a new background when they would no longer be readable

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

## D-010 Self-update from chat — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-007 · task: T-003
Decision: `studio update` compares the local `version.json` with the one on GitHub (plain GET, at most once a day,
quiet when offline, can be turned off), shows what is new and waits for a yes. It picks the right way to update for a
plugin, a copied folder, `npx skills`, a git clone or a claude.ai sync. Copies are replaced only after the new version
has started once; the old one is kept for `update --undo`. `--fresh` reinstalls the same version.
Why: Claude Code does not auto-update third-party plugins by default, and copied skills never update at all.
Rejected: silent auto-update (surprising, unsafe); a background updater or hook.

## D-011 One start call, first-run welcome — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-004 · task: T-003
Decision: `studio start --json` returns everything a session needs (ready or not, what works on this computer, at most
two upgrades, defaults, update offer, recent projects, three prompts). Use cases are data (`presets/use-cases.json`).
Why: one short call instead of four; newcomers get told what they can do in plain words instead of a menu.
Rejected: a longer SKILL.md that explains all this every time (costs context in every session).

## D-012 Cheap small changes — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-008 · task: T-003
Decision: feedback becomes `studio set <project> key=value --still`: it saves an undo copy, rebuilds, and returns the one
frame that changed. The full render waits until the person approves. `looks` shows three styles on one sheet first.
Why: a still takes seconds and a few tokens; a render takes minutes.
Rejected: editing index.html by hand for copy, colour or timing changes (drifts from project.json).

## D-013 Pin HyperFrames — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-002 · task: T-003
Decision: setup installs the tested HyperFrames version named in `version.json` (0.9.72). `--hyperframes latest` overrides.
Why: npm `latest` changes several times a day, and 0.10+ needs Node 22.19+, so a new user on Node 22.0-22.18 got a CLI
that refuses to start. 0.9.72 runs on any Node 22 and is what the templates were tested with.
Rejected: raising our minimum Node to 22.19 (breaks working setups for no gain today).

## D-014 Website skill in its own repo — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-007 · task: T-004
Decision: `website-studio` ships from `farukEncoded/claude-website-studio`, same structure and install options, no shared
runtime code. Its GitHub Pages site presents both skills.
Why: people install only what they need; each repo stays a one-plugin marketplace that is easy to explain.
Rejected: one repo with two plugins (one install page has to explain two products; both versions move together).

## D-015 Six layouts in one ad template, looks written into the page — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-008 · task: T-003
Decision: each style picks its own layout (poster, editorial, luxe, sticker, console, panel) through `data-layout`; colours
and font families are written literally into the `vs:look` CSS block on every build.
Why: styles used to be one layout in different colours. HyperFrames only loads fonts it finds literally in the CSS, so every
style except bold was rendered in a fallback font.
Rejected: one template per style (six copies of the scene logic); CSS variables for fonts.

## D-016 Free music and photos: own list first, then open libraries — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-009 · task: T-003
Decision: music search uses a list of 223 Kevin MacLeod tracks shipped with the skill (CC BY 4.0, made by
`tools/music-picks.mjs`), then Openverse, Wikimedia Commons and ccMixter with `--more`. Photos: Openverse, then Wikimedia.
Answers are cached; the daily limit is shown.
Why: Openverse allows about 10 searches a day without a key and version 0.2.0 could use 5 for one request.
Rejected: API keys for Pixabay, Pexels or Jamendo (a sign-up before the first video).

## D-017 Only real words reach the screen — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-005 · task: T-003
Decision: lines without text in the brief stay empty and their scenes are left out; one selling point becomes a big statement.
Why: sample text ("Limited time", "Second real benefit") could reach a finished ad.
Rejected: warnings only (they were easy to miss).

## D-018 Sound effects are made on the computer — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-009 · task: T-003
Decision: ten short sounds are generated in code (`sounds.mjs`); `sounds=on` places them on scene changes. Off by default,
on for intros. Freesound stays available with `--more`.
Why: no download, licence, credit or daily limit. Rejected: shipping sound files (size, licences).

## D-019 One step from words to voice, one review before rendering — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-012 · task: T-003
Decision: `studio voice <project>` speaks or takes a recording and wires it in; `studio review <project>` returns words, layout
check and one sheet with every scene. The check report leaves out notes that do not apply (counted in `hidden`), and an
unchanged page is not checked twice.
Why: these were 3-5 manual steps with JSON edits, the main place where a session could go wrong.

## D-020 A real video on clean machines in CI — active
2026-12-23 · claude-desktop/opus-5.6 · depends on: D-013 · task: T-003
Decision: `real-video.yml` runs the real installer and `tests/real/first-video.mjs` on Windows, macOS and Linux for changes to the
skill and once a week; the newest HyperFrames is tried separately and may fail.
Why: unit tests never showed whether a newcomer gets a finished MP4.

## D-021 A private Node.js first, no Homebrew needed on Macs — active
2026-12-24 · claude-desktop/opus-5.6 · depends on: D-003 · task: T-003
Decision: `bootstrap` puts a checksum-verified Node.js into `~/.video-studio/node`; winget and Homebrew are only the way out. Macs
without Homebrew get signed FFmpeg builds from ffmpeg.martin-riedl.de. A too old `node` hands over to a newer one by itself (`restart`).
Why: package managers ask for passwords or are missing, and an open Claude session does not see a new PATH.
Rejected: evermeet.cx builds (Intel only), asking people to install Homebrew.

## D-022 Finished files do not tell where they were filmed — active
2026-12-24 · claude-desktop/opus-5.6 · task: T-003
Decision: everything `studio` cuts, joins, mixes, captions or exports loses place, phone model, dates and notes; HyperFrames' usage data is
switched off. Why: phones write the address of a home into every film, and FFmpeg copies it along.

## D-023 Cloud sessions are a place of their own — active
2026-12-24 · claude-desktop/opus-5.6 · depends on: D-010 · task: T-003
Decision: where GitHub's archives are refused, installer and updater fetch the files one by one from `files.txt`; new projects go into the
repository; `net.mjs` says in plain words which address is blocked and how to allow it. `tests/real/cloud/` is a stand-in (Ubuntu whose
only way out is a filtering proxy, addresses after the documentation), run by `cloud.yml`.
Why: "fetch failed" helps nobody, and a cloud computer is taken away afterwards. Not proven in a live session yet.

## D-024 A second choice for the render browser, and "ready" means tried — active
2026-12-24 · claude-desktop/opus-5.6 · depends on: D-002, D-023 · task: T-003
Decision: when HyperFrames cannot download its small browser, setup stores the installed Chrome as `tools.browser` and every render uses it.
The free voice counts as ready only after it has spoken a sentence. Behind a proxy Node.js must be 22.21 or 24.5.
Why: a stand-in session said "READY" although nothing could be rendered or spoken. Rejected: always the installed Chrome (slower, and it
changes with every update of the browser).

## D-025 A page of its own: the street by night — active
2026-12-24 · claude-desktop/opus-5.6 · depends on: D-014 · task: T-005
Decision: `site/` is a Website Studio project (the same street as on its page, after dark, with an open-air cinema); `pages.yml` builds it with
the release of Website Studio named there and publishes it. Films and pictures are on the orphan branch `site-media`. The guide is written by
claude-website-studio `tools/guide/` for both pages.
Why: the pair shows both skills at work and leads people from one to the other; installs, plugins and clones of `main` stay small.
Rejected: films in `main` (every install would download 16 MB more), Git LFS (another program to install, and a limit on traffic), one page for both skills.

## D-026 Letters follow the background — active
2026-12-24 · claude-desktop/opus-5.6 · depends on: D-012 · task: T-005
Decision: `set bg=…` also sets the second background, the letters and the muted letters when their contrast falls below 4.5, and `accent=…` the
letters on it; what the person named themself is never touched, and the answer lists what followed.
Why: "cream instead of green" gave light letters on cream without a word of warning.
