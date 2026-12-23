# Editing footage

The person has a talking head, a podcast, a product clip or an old ad. Never change the original: every step writes a
new file.

## 1. Look, then ask

`studio probe <file> --json` (length, size, sound, HDR) and `studio sheet <file> --frames 16`; open the sheet. Say what
you see in one line ("38 s, upright, good sound, long pauses at the start"). Then `questions.md` → "Edit", unless they
already said it.

With several jobs, this order saves work: clips → pauses → captions and logo → join → music → sizes.

## 2. Jobs

### Short clips from a long video
```
studio transcript <video> --lang en --json          # what is said, with times (saved next to the video)
studio clip <video> --range 12-34.5 --range 1:05-1:32 --platform reels --names first-tip,mistake --json
```
Read the transcript and pick moments that stand alone: a strong first sentence, one complete thought, 15–45 s, no
"as I said before". Offer three to five with time, length and first line; cut what they choose. Cuts move to whole
words by themselves (`--exact` keeps your times). Each clip brings its own piece of the transcript, so captions need no
second listening: run the `next` command it returns.

### Pauses
```
studio cut-silence <file> --dry-run --json           # say how many seconds would go
studio cut-silence <file> --json                     # <name>_cut.mp4
```
`--min-silence 0.45` (shorter = tighter), `--threshold -35` (noisy room: -30), `--pad 0.12` (air kept around speech).
Retakes and slips need judgement: find them in the transcript and keep the good parts with `clip` + `join`.

### Captions and logo
```
studio caption <video> --lang <code> [--logo <png>] [--words 3] --json
```
Listens on this computer (25 European languages, or about 99 with whisper; `--transcript subs.srt` or `.vtt` uses
existing subtitles). Read `<p>/transcript.json`, correct names and numbers without touching the times, then `studio caption <p>`
→ `studio review <p>` → `studio render <p>`. Colour: `studio set <p> accent=#FFD400`. Logo without captions:
`studio set <p> captions=off`.

### Captions in another language
Translate sentence by sentence and save one entry per sentence as `transcript.json`:
`[{ "text": "Pan caliente cada mañana", "start": 0.3, "end": 1.9 }]`; the words share its time by themselves (keep the old
file as `transcript.<lang>.json`). Set `language` in `project.json`; font and
direction follow. A new voice in that language is a new video: Create flow with the translated script.

### Join, intro, end card
```
studio join intro.mp4 main.mp4 end.mp4 [--fade 0.4] [--platform reels] [--reframe pad|crop|fit] [--out x.mp4]
```
Sizes, speeds and missing sound are matched for you; another shape sits whole on a blurred copy of itself (`pad`).
Opener: `studio new "<brand>" --type intro --platform <same> --style <look>`. End card: `studio new "<brand>" --type ad
--scenes cta --length 4`.

### Music under it
```
studio music search "calm piano" --length <seconds> --json      # three to listen to
studio music get <id> --out <folder> --json                     # after their pick; keep the credit line
studio mix <video> --music <file> [--volume 0.3] [--start 8]
```
The music gets quieter by itself while someone speaks, fades at both ends and repeats if it is short. `--replace` drops
the original sound.

### Other sizes and the right loudness
```
studio export <file> --platform reels,feed,youtube,square --reframe crop|pad|fit [--focus-x 0.5 --focus-y 0.4] --json
```
`crop` fills the frame (move `--focus-x` from 0 left to 1 right to keep the face in) · `pad` keeps the whole picture on
a blurred copy · `fit` has bars. Look at the sheet of every crop. A video made here: `studio clone <p> --platform feed`
lays the text out again, which looks better than cropping.

### Anything else
Trim, speed, freeze, rotate, GIF, sound only: copy-paste commands in `ffmpeg-recipes.md`.

## 3. Deliver

`studio sheet <result>` and look: captions off faces and products, logo whole, nothing cut badly. One line per file with
its full path, size and length, then "What next?" (`questions.md`).
