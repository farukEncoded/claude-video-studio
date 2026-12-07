# State — claude-video-studio
Updated: 2026-12-07 18:37 by claude-desktop/opus-5.5
Active: none
## Goal
Open-source, GitHub-hosted `video-studio` skill: interactive create/edit video flow with presets, languages, keys
and a one-command toolchain installer.
## Status
- done: T-001 v0.1.0 (skill, CLI, templates, references, installers, plugin manifests, README, CI, 32 tests).
- public on GitHub: https://github.com/farukEncoded/claude-video-studio (main). CI green on ubuntu, macos, windows.
- install.ps1 / install.sh tested downloading from GitHub (plan + skill-only). Full runs only on this Windows PC.
## Next
1. Try `/plugin marketplace add farukEncoded/claude-video-studio` + `/plugin install video-studio@video-studio`
   and `npx skills add` on a machine where changing Claude settings is fine (not done: it edits user config).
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
