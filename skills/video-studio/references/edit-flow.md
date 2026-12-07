# Edit flow

The person has footage (a talking head, a product clip, an existing ad, a screen recording) and wants it better or
in more formats. Never change the original file: every step writes a new file next to it or into a project.

## 1. Look first

```
studio probe <file> --json        # duration, size, fps, rotation, audio, HDR, aspect
studio sheet <file> --frames 16   # contact sheet PNG: read it before deciding anything
```

Say what you see in one or two lines (e.g. "38 s vertical talking head, good sound, long pauses at the start").
HDR or 10-bit phone footage is fine; `export` converts to SDR H.264.

## 2. Ask what to do (only what the request leaves open)

Payload: `questions.md` → "Edit: what to do". Typical order when several are picked:
cut pauses → captions (+ logo) → music → resize/export.

## 3. Recipes

### Cut pauses and dead air
```
studio cut-silence <file> --dry-run --json      # keep segments, seconds removed
studio cut-silence <file> --json                # writes <name>_cut.mp4 (video) or <name>_cut.wav (audio)
```
Tune: `--threshold -35` (dB; noisier room → -30), `--min-silence 0.45` (s; shorter = tighter),
`--pad 0.12` (s kept around speech). Each cut has a 12 ms audio fade. Retakes and false starts need judgement:
transcribe (`studio hf transcribe <file> --json`), find the repeated lines, and cut with
`ffmpeg-recipes.md` → "Keep segments".

### Captions (and a logo) on footage
```
studio caption <video> --lang <code> [--logo <png>] [--words 3] --json
```
- Transcribes locally (Parakeet for 25 European languages, else whisper.cpp; `--engine whisper|parakeet`).
  Existing subtitles: `--transcript subs.srt|.vtt|.json` (no transcription).
- Creates a caption project: the video, word-highlight captions in the brand accent, the logo top corner.
- Read `<project>/transcript.json` and fix brand names, product names and numbers (keep start/end times),
  then `studio caption <project>`, `studio check <project>`, `studio render <project>`.
- Caption position follows the aspect (9:16 sits above the platform UI). Font: language font from
  `presets/languages.json`, else the brand body font.
- Logo only, no captions: set `captions.enabled: false` in the project's project.json and run
  `studio caption <project>`; or use the FFmpeg overlay recipe (faster, no project).

### Translated captions
Keep the timing, change the words: group the transcript into lines (one sentence each, same `start`/`end`),
translate each line, spread the translated words evenly over the line's span, and save the result as
`transcript.json` (keep the original as `transcript.<lang>.json`). Set `language` in project.json to the new code
(fonts and RTL follow), then `studio caption <project>`. A translated voice-over is a new video: use the create
flow with the translated script.

### Resize for other platforms
```
studio export <file> --platform reels,feed,youtube,square --reframe crop|pad|fit [--focus-x 0.5 --focus-y 0.4] --json
```
- `crop` fills the frame (cuts the sides): best for footage with one subject; move `--focus-x` (0 left … 1 right)
  to keep the face in frame. Check the sheet of every crop.
- `pad` keeps the whole picture over a blurred, darkened copy of itself (looks native); `fit` keeps it with black
  bars. Default is `crop`.
- Text-heavy designs: rebuild natively instead (`studio clone <p> --platform feed`) when it is a studio project.
- Loudness is normalised to −14 LUFS, true peak −1 dB; files land in `exports/` with platform and size in the name.

### Add an intro or an end card
1. `studio new "<brand> intro" --type intro --platform <same aspect> --json`, set logo/tagline, render.
2. For an end card: `studio new "<brand> end card" --type announcement --length 4` and keep only the `cta` scene,
   or the ad's `cta` scene alone (scenes: `[{"id":"cta","duration":4}]`).
3. Join with FFmpeg (`ffmpeg-recipes.md` → "Join clips"), matching size, fps and audio.

### Music under footage, loudness
`ffmpeg-recipes.md` → "Music under voice (ducking)". Then `studio export` for loudness. Only music the person has
the rights to, or free music found with `studio music search "<mood>" --length <video seconds> --json` and saved
with `studio music get <id> --out <folder>/music --json` (the extension follows the file: `.mp3`, `.ogg`…; use the
`file` it returns, and give them the credit line).

### Trim, speed, freeze, rotate
`ffmpeg-recipes.md` has copy-paste commands. Always re-encode with the encode settings in `presets/platforms.json`.

## 4. Check and deliver

- `studio sheet <result>`: look at it; captions not over faces or products, logo visible, nothing cropped badly.
- `studio probe <result> --json`: duration and audio as expected.
- Report each file with platform, size and length. Offer the next useful step (other formats, a language).
