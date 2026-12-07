# State — claude-video-studio
Updated: 2026-12-07 18:35 by claude-desktop/opus-5.5
Active: none
## Goal
Open-source, GitHub-hosted `video-studio` skill: interactive create/edit video flow with presets, languages, keys
and a one-command toolchain installer.
## Status
- done: T-001 v0.1.0 (skill, CLI, templates, references, installers, plugin manifests, README, CI, 32 tests).
- verified on Windows only (this machine, tools already installed). Not yet on GitHub; nothing pushed.
## Next
1. Create the GitHub repo farukEncoded/claude-video-studio and push (needs the user's go-ahead), then check CI
   on ubuntu/windows/macos and try `/plugin marketplace add` + `npx skills add` from GitHub.
2. Test with HyperFrames 0.10.x (latest is 0.10.19; tested with 0.9.72; setup installs @latest).
3. Fresh-machine test of `install.ps1` / `install.sh` (no Node, no FFmpeg), ideally a VM or CI job.
4. Test Gemini and ElevenLabs voices and key validation with real keys.
5. Optional: exact word timing for Kokoro/Gemini voice via ASR alignment (captions now use script timing).
## Blockers / open questions
- Whether to wire a HeyGen sign-in (T-001 goal mentioned it); not built in v0.1.0.
## Key paths & commands
- Skill: skills/video-studio/ (SKILL.md, references/, presets/, templates/, scripts/studio.mjs + lib/)
- Tests: node --test "tests/*.test.mjs" · Plugin check: claude plugin validate .
- CLI: node skills/video-studio/scripts/studio.mjs help · doctor --fresh --json
- Installers: install.ps1 (-PlanOnly -SkillOnly -Full -Target) · install.sh (--plan --skill-only --full --target)
- Test isolation: VIDEO_STUDIO_HOME=<temp dir>, HYPERFRAMES_NO_UPDATE_CHECK=1
