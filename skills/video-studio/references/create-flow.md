# Create flow in detail

`studio` = `node "<skill>/scripts/studio.mjs"`. `<p>` = the project folder `new` printed.

## 1. Collect

- Round A and B answers (`questions.md`), title (from the request, else "<brand> <type>").
- Context: `studio context <sources...> --out <staging>/context --json`. Sources can be mixed: URLs, folders,
  files, or quoted notes. `<staging>` can be `<outputDir>/_staging/<slug>`; `new --context` copies it into the
  project. Read `CONTEXT.md` and pick:
  - brand name, website, CTA wording, colours (hex), fonts, logo file (`likelyLogo`), product images;
  - every claim, price, number and quote, with its source: only these may appear on screen or in the voice.
- If the website is the only source and it looks thin, ask for the offer and one proof point, nothing more.

## 2. brief.json

Write it next to the staging context (any path works; media paths may be absolute or relative to the brief).

```json
{
  "settings": { "type": "ad", "platform": "reels,feed", "length": 20, "lang": "en", "style": "brand",
                "voice": "ai", "gender": "female", "tone": "warm, confident", "music": "upbeat",
                "captions": "on", "effort": "standard" },
  "brand": { "name": "Sunny & Co", "website": "https://sunny.example", "colors": ["#FF5A1F", "#101014", "#FFFFFF"],
             "logo": "C:/path/logo.png", "cta": "Shop Now" },
  "look": { "radius": 28 },
  "media": { "heroImage": "C:/path/product.jpg", "proofImage": "", "backgroundVideo": "" },
  "copy": { "hookLine1": "Linen that breathes", "hookLine2": "30% off this week" },
  "brief": { "goal": "Sell the summer linen line", "audience": "Women 25-45 in warm cities",
             "message": "Linen that keeps you cool, 30% off", "cta": "Shop Now",
             "claims": ["30% off until Sunday (website)", "Free shipping (website)"],
             "context": ["https://sunny.example", "C:/path/brand-folder"], "notes": "" }
}
```

- `settings` = any `new` flag. `voice`: ai | recorded | none. `captions`: on | off.
- `brand.colors`: `[accent, background, text]`; one colour is enough (the accent). Background and text are kept
  readable automatically.
- `look`: overrides any look variable (bg, bg2, ink, muted, accent, accentInk, fontDisplay, fontBody, textCase,
  radius, motionSpeed).
- `media`: logo → `assets/brand/`, images → `assets/images/`, `backgroundVideo` → `assets/video/` (plays behind
  hook + value; set `media.videoScenes` to change which scenes).

Then: `studio new "<title>" --brief <brief.json> --context <staging>/context --out <dir?> --json`.

## 3. project.json (the one file you edit)

| Key | Meaning |
|---|---|
| `type`, `template`, `platforms`, `aspect`, `width`, `height`, `fps` | Set by `new`. Change the size with `studio clone <p> --platform feed`, not by hand. |
| `length` | Target length when there is no voice. With a voice, scenes follow the voice. |
| `language`, `languages` | Main language; other versions are made with `clone --lang`. |
| `scenes` | `[{id, duration}]` in order. Remove an entry to drop a scene, add one (`offer`, `proof`, `value`) to bring it back from the template; `build` syncs index.html. |
| `look` | Colours, fonts, case, radius, motionSpeed (1 normal, 1.3 slower, 0.8 snappier). |
| `copy` | On-screen text, see the table below. |
| `media` | `logo`, `heroImage`, `proofImage` (paths inside the project), optional `backgroundVideo`, `videoScenes`, `videoStart`. |
| `voice` | `{source, provider, gender, tone, file, timing, offset 0.2, tail 1.8}`. `file` + `timing` come from `tts`. |
| `music` | `{mood, file, volume, start, credit}`. volume default: 0.2 under a voice, 0.7 without; `start` skips into the track (s); `credit` is set by `studio music get`. |
| `sfx` | `[{file, at, volume}]` short sounds on visible hits; `at` is seconds or a scene id (`"cta"`), volume default 0.6. |
| `captions` | `{enabled, wordsPerGroup 3}`. Needs voice timing. |
| `variants` | `[{name, copy:{...}, look:{...}, media:{...}}]` for `render --variants` (A/B hooks, offers, colours). |
| `sync` | `voice` (default when timing exists) or `manual` (keep your own scene durations). |

### On-screen copy (ad template)

| Field | Scene | Max | Notes |
|---|---|---|---|
| `brandName` | cta | – | Shown when there is no logo. |
| `hookKicker` | hook | 24 | Small pill above the hook: "Summer sale", "New". Empty hides it. |
| `hookLine1`, `hookLine2` | hook | 40 each | Line 1 is readable at frame 0 (thumbnail); line 2 is the accent. |
| `valueTitle`, `point1..3` | value | 40 / 48 | Benefits, not features. Empty points are hidden. |
| `proofStat`, `proofLabel` | proof | 14 / 40 | Real number only ("4.8", "12,000+", "2x"); it counts up. |
| `proofStars` | proof | 0–5 | Only with a real rating. |
| `proofQuote`, `proofSource` | proof | 140 / 48 | Real quote only. Set `proofQuote` to "" when there is none. |
| `offerKicker`, `offerMain`, `offerSub` | offer | 32 / 24 / 60 | "Limited time" · "30% OFF" · "Until Sunday, online only". |
| `ctaText`, `ctaSub`, `tagline` | cta | 28 / 48 / 60 | Button words must match the ad's button. `ctaSub` = URL or handle. |

Intro template: `brandName`, `logo`, `tagline` (+ look). Long text shrinks to fit, but short is always better.

## 4. Script (SCRIPT.md)

```
[hook] Your summer sale starts today.
[value] Light linen that keeps you cool.
[value] Free shipping on every order.
[proof] Rated 4.8 by 12,000 shoppers.
[cta] Tap Shop Now before Sunday.
```

- One sentence per line; every line carries its scene tag; `#` lines are notes. Scenes without a line are kept
  short (`fallback` 2 s).
- Words per second: about 2.5 (English); `presets/languages.json` has `wpm`/`cpm` per language. 20 s ≈ 45 words.
- Write numbers the way they should be spoken when the voice struggles ("four point eight").
- The voice and the on-screen text say the same thing in different words; the CTA words match exactly.

## 5. Voice, music, build

```
studio tts --script <p>/SCRIPT.md --lang en --out <p>/assets/audio/voice.wav --json
```
Set `voice.file: "assets/audio/voice.wav"`, `voice.timing: "assets/audio/voice.timing.json"`. Music: copy their
track to `<p>/assets/audio/` and set `music.file`, or find a free one with `studio music search` + `studio music get`
(`voice-music-captions.md`). Then `studio build <p> --json` and read `warnings`:
placeholder copy, missing files, scenes without blocks, captions without timing. Fix all of them.

## 6. Review and render

1. `studio check <p> --json` → 0 errors. Expected warnings (inline scenes, decision D-008):
   `nested_structure_needs_subcomposition`, `timeline_track_too_dense`, `composition_file_too_large`,
   `duplicate_media_discovery_risk` (empty images). Treat every other warning as a task.
2. `studio hf snapshot <p> --review --json` → look at `review-beats.jpg`; open `review-seam-NN.jpg` when a cut looks
   empty or jumpy; `review-phone.jpg` shows text size on a phone.
3. `studio render <p> --json`: quick → draft, standard → looks, polished → delivery. `--variants` renders every
   entry in `variants` with `render --batch`.
4. `studio sheet <mp4>` → look once more (text cut off? captions over faces? logo visible at the end?).

## 7. Versions and delivery

- Language: `studio clone <p> --lang es` → translate `copy` in project.json and SCRIPT.md, `tts`, `build`, `render`.
- Format: `studio clone <p> --platform feed` (re-laid-out natively, better than cropping) or
  `studio export <mp4> --platform feed --reframe pad|crop|fit` (fast).
- `studio export <mp4> --platform reels,feed,youtube --json` → files in `<p>/exports/`, −14 LUFS, H.264 + AAC.
- Report: one line per file (platform, size, length), and the brief's open points, if any.
