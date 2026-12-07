# Changelog

## 0.2.0 — 2026-12-07

- Free music and sound effects: `studio music search` finds tracks on Openverse (Jamendo, ccMixter, Freesound,
  Wikimedia) whose licences allow ads and edits (CC0, public domain, CC BY; BY-SA on request; never NC/ND).
  `studio music get` downloads the pick into the project, sets `music.file` or an `sfx` entry, and writes
  `CREDITS.md`. The create flow now offers "Find free music for me" and a "Pick a track" question.
- Tests accept CRLF checkouts; `.gitattributes` keeps LF.

## 0.1.0 — 2026-12-07

First release.

- `video-studio` skill: guided create and edit flows with AskUserQuestion, saved defaults and named presets.
- Create: ad, promo, intro, explainer, demo and announcement videos from a website, script, notes, assets or a
  folder; HyperFrames templates `ad` and `intro` for 9:16, 16:9, 1:1 and 4:5.
- Voice: Kokoro (local), Gemini TTS and ElevenLabs, with word-timed captions; 31 languages with fonts and RTL.
- Edit: probe, contact sheet, cut silences, caption overlay with logo, platform export at −14 LUFS, HDR to SDR.
- Setup: `doctor`, `setup` (plan first, then install), API keys typed in a private window, `bootstrap.{ps1,sh}`
  for Node.js 22+, one-line `install.{ps1,sh}`, Claude Code plugin marketplace.
