# Changelog

## 0.3.2 — 2026-12-24

- Photo videos: photos fill the picture now. Until 0.3.1 every photo stood between blurred borders, because its size was not read. Rather with borders? Say "fit the whole photo".
- Photos are no longer saved again with every small change, so they stay sharp.
- "Cream instead of green": the letters turn dark by themselves when the new background is light, and the other way round.
- New: a page with ten films, a step-by-step guide and help for when something is in the way: [farukencoded.github.io/claude-video-studio](https://farukencoded.github.io/claude-video-studio/).
- A Git copy whose history no longer matches the one on GitHub is told how to get a fresh copy.

## 0.3.1 — 2026-12-24

- Privacy: finished videos no longer contain the place where a phone filmed them, its model or your notes. Clips cut, joined, mixed or exported with 0.3.0 or older from phone footage still do: export them again before you share them.
- Privacy: the anonymous usage data of HyperFrames is switched off.
- Subtitle files (.srt, .vtt) become word-by-word captions; very long words get smaller letters instead of stopping the video.
- The pauses can be cut out of a video into a sound file.
- Choose which part of a photo stays visible: "her head is cut off", "show more of the left side", "fit the whole photo".
- Works in Claude Code's cloud sessions: one line brings it into your repository, new videos are kept there, and when the network settings block a download, it names the address and how to allow it. Tried on a stand-in with the same limits, not yet in a live session.
- Works behind a company proxy by itself, and says in plain words why an address does not answer.
- When the small browser for rendering cannot be downloaded, your installed Chrome does the job. The free voice counts as ready only when it has spoken.
- "Go back to the earlier version" also works after "download it fresh", and a fresh download also repairs a folder shared by several agents.
- Easier on a new computer: Node.js comes as a private copy without a password prompt, Macs no longer need Homebrew, and on Windows FFmpeg is 145 MB smaller.
- Windows: when the installer has to stop, it says why in one plain sentence and leaves the window open. A virus scanner or OneDrive that holds a file for a moment no longer stops a command.
- New: [Website Studio](https://github.com/farukEncoded/claude-website-studio), the same idea for websites. Three films made with Video Studio are on [its page](https://farukencoded.github.io/claude-website-studio/#videos).

## 0.3.0 — 2026-12-23

- Tell Claude to install it with one line: `INSTALL.md` guides Claude, and Claude guides you to your first finished video.
- Updates itself: it tells you when a new version is out and what changed; "update", "later", "skip", "download it fresh" and "go back" all work, and settings, keys and videos stay.
- Six real looks (bold, minimal, luxury, playful, tech, corporate), each with its own layout, type and movement; "show me three" puts your own video in three looks on one picture.
- Change a finished video in seconds: words, colours, photos, music, length, pace; with undo and a picture of what changed.
- New kinds of work: photo videos from a folder, short clips from a long video, joining videos, music under speech, your own recorded voice matched to the script.
- Free photos, a built-in list of free music that is searched instantly, and soft sounds made on your computer.
- 18 ready ideas with prompts to copy ("ideas for my bakery").
- One review before rendering: every scene on one sheet, the words checked for leftovers, long lines and numbers without a source.
- Only real words reach the screen: a line nobody wrote stays empty and its scene is left out; one selling point fills the scene.
- Background videos work in every look and are looped when they are short; text stays clear of TikTok, Reels and Shorts buttons.
- Long lines stay on screen long enough to be read, and you hear when a video has too much text for its length.
- Voice-over is made about twice as fast; checks report only what matters for your video.
- Fixed: every look except "bold" fell back to a plain font in the rendered video.
- Fixed: words from the brand's website could replace the ones you wrote.
- Fixed: a layout check that did not finish was reported as "0 errors"; now it is repeated, and never counts as passed.
- Fixed: a newer HyperFrames refuses Node.js older than 22.19; setup now installs the version the designs were tested with, next to yours.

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
