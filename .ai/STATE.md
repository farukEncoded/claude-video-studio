# State — claude-video-studio
Updated: 2026-12-07 19:35 by claude-desktop/opus-5.5
Active: none
## Goal
Open-source, GitHub-hosted `video-studio` skill: interactive create/edit video flow with presets, languages, keys
and a one-command toolchain installer.
## Status
- done: T-001 v0.1.0, public at https://github.com/farukEncoded/claude-video-studio; CI green on 3 OSes.
- done: T-002 free music and sound effects (Openverse) in the create flow, v0.2.0. Committed locally, not pushed.
## Next
1. Push v0.2.0 when the user says so, then check CI.
2. Try `/plugin marketplace add farukEncoded/claude-video-studio` + `/plugin install video-studio@video-studio`
   and `npx skills add` on a machine where changing Claude settings is fine.
3. Test with HyperFrames 0.10.x (latest 0.10.19; tested with 0.9.72; setup installs @latest).
4. Fresh-machine test of `install.ps1` / `install.sh` (no Node, no FFmpeg), ideally a VM or CI job.
5. Test Gemini and ElevenLabs voices and key validation with real keys.
6. Optional: exact word timing for Kokoro/Gemini voice via ASR alignment (captions now use script timing).
## Blockers / open questions
- Whether to wire a HeyGen sign-in (T-001 goal mentioned it); not built.
## Key paths & commands
- Skill: skills/video-studio/ (SKILL.md, references/, presets/, templates/, scripts/studio.mjs + lib/)
- Tests: node --test "tests/*.test.mjs" · Plugin check: claude plugin validate .
- CLI: node skills/video-studio/scripts/studio.mjs help · doctor --fresh --json · music search "<mood>" --json
- Installers: install.ps1 (-PlanOnly -SkillOnly -Full -Target) · install.sh (--plan --skill-only --full --target)
- Test isolation: VIDEO_STUDIO_HOME=<temp dir>, HYPERFRAMES_NO_UPDATE_CHECK=1, CI=1 (no warm-check helper)
