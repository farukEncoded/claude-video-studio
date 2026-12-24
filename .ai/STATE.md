# State — claude-video-studio
Updated: 2026-12-24 10:59 by claude-desktop/opus-5.6
Active: none
## Goal
Open-source `video-studio` skill: a guided flow to make and change videos, with presets, 31 languages, free media, self-update
and an install that starts with one line said to Claude.
## Status
- done: T-001 v0.1.0, T-002 v0.2.0, T-003 v0.3.0 and v0.3.1, T-005 v0.3.2 (all with `video-studio.zip`)
- done: T-004 second skill `website-studio`, in its own repo (sibling folder claude-website-studio)
- done: T-005 public page https://farukencoded.github.io/claude-video-studio/ (ten films, guide), linked both ways with the page of Website Studio
- tested: 119 unit tests; a whole video on clean Windows, macOS and Linux machines, also without Node.js; a stand-in for Claude's cloud;
  updates from published versions, plugin install and the installer lines against GitHub; both pages on phone, tablet and computer
- not tested: a live cloud session, the ZIP on claude.ai, Gemini and ElevenLabs with real keys; sounds were measured, not heard
## Next
1. A live cloud session of Claude Code: install line of INSTALL.md, one video; then tick it here, in the changelog and in the guide
2. Gemini and ElevenLabs voices and the key check with real keys
3. Someone listens to the built-in sounds and the mix; native speakers read the Spanish, Bengali, Arabic and Japanese texts
4. FFmpeg for Intel Macs: ffmpeg.martin-riedl.de stops its release builds for them in January 2027; find another signed source
5. HyperFrames 0.10.x as the pinned version once Node.js 22.19 is common (the weekly job `newest-hyperframes` passes)
6. Optional: exact word timing for AI voices by listening to them (captions now use the script timing)
## Blockers / open questions
- Whether to wire a HeyGen sign-in (T-001 mentioned it); not built
## Key paths & commands
- Skill: skills/video-studio/ (SKILL.md, references/, presets/, templates/, scripts/studio.mjs + lib/)
- Tests: node --test "tests/*.test.mjs" · real video: node tests/real/first-video.mjs skills/video-studio <empty folder> [--voice]
- Page: node tools/site.mjs _site --check · guide: node ../claude-website-studio/tools/guide/make.mjs video site
- Cloud stand-in: tests/real/cloud/run.sh (needs Docker; cloud.yml runs it) · Plugin check: claude plugin validate .
- After adding or removing a skill file: node tools/pack.mjs --list · Release: version.json, plugin.json, CHANGELOG, then tag vX.Y.Z
- Test isolation: VIDEO_STUDIO_HOME=<temp dir>, HYPERFRAMES_NO_UPDATE_CHECK=1, CI=1 (no warm-check helper)
