# Creating a video, in detail

`studio` = `node "<skill>/scripts/studio.mjs"` · `<p>` = the project folder that `new` returns · `<staging>` =
`<outputDir>/_staging/<slug>`.

## 1. Material

`studio context <sources...> --out <staging>/context --json`: URLs, folders, files and quoted notes can be mixed
(`--capture` adds a website screenshot). Read `CONTEXT.md` and take from it:

- brand name, website, colours (hex), fonts, `likelyLogo`, product pictures, the words on their buttons;
- every claim, price, number and quote **with its source**: only these may appear on screen or in the voice.

A thin website → ask for the offer and one true proof point, nothing more. No pictures: `studio photos search`
(`voice-music-captions.md` has the licence rules), or build it with type only: all looks work without photos.

## 2. brief.json

```json
{
  "settings": { "type": "ad", "platform": "reels,feed", "length": 20, "lang": "en", "style": "brand",
                "voice": "ai", "gender": "female", "tone": "warm, confident", "music": "upbeat",
                "sounds": "on", "captions": "on", "effort": "standard" },
  "brand": { "name": "Sunny & Co", "website": "https://sunny.example", "colors": ["#FF5A1F", "#101014", "#FFFFFF"],
             "logo": "C:/path/logo.png", "cta": "Shop Now" },
  "media": { "heroImage": "C:/path/product.jpg", "heroFocus": "top", "proofImage": "", "backgroundVideo": "" },
  "copy": { "hookLine1": "Linen that breathes", "hookLine2": "30% off this week",
            "point1": "Cool in any heat", "ctaText": "Shop Now", "ctaSub": "sunny.example" },
  "brief": { "goal": "Sell the summer linen line", "audience": "Women 25-45 in warm cities",
             "message": "Linen that keeps you cool, 30% off", "cta": "Shop Now",
             "claims": ["30% off until Sunday (website)", "Free shipping (website)"],
             "context": ["https://sunny.example"], "notes": "" }
}
```

- `settings` = any flag of `new`. `voice`: ai, recorded or none.
- `brand.colors` = `[accent, background, text]`. One colour is enough; the others are made to stay readable.
- `copy`: write only lines you have something true to say for. **A line you leave out stays empty and its scene is
  left out**; that is better than filler. One selling point is fine too: it becomes one big statement.
- Pictures are copied into the project. They are cropped to the scene: `heroFocus` and `proofFocus` say what stays
  visible (`top`, `left`, `"50% 20%"`; default: the middle), so no face or product is cut off. `backgroundVideo` plays behind the first scenes and is looped if it is short.

`studio new "<title>" --brief brief.json --context <staging>/context --json` picks scenes for the length, sets size,
look and fonts (non-Latin fonts are downloaded) and writes `project.json`, `BRIEF.md`, `SCRIPT.md` and `index.html`.

## 3. Words on screen

| Field | Scene | Max | Notes |
|---|---|---|---|
| `hookKicker` | hook | 24 | Small label above: "This week", "New" |
| `hookLine1`, `hookLine2` | hook | 40 each | Line 1 is readable in the very first frame (it is the thumbnail) |
| `valueTitle`, `point1`…`point3` | value | 40 / 48 | Benefits, not features |
| `proofStat`, `proofLabel` | proof | 14 / 40 | A real number ("4.8", "12,000+"); it counts up |
| `proofStars` | proof | 0–5 | Only a real rating |
| `proofQuote`, `proofSource` | proof | 140 / 48 | A real quote and who said it |
| `offerKicker`, `offerMain`, `offerSub` | offer | 32 / 24 / 60 | "Until Sunday" · "2 FOR 1" · "On all rolls before 10" |
| `ctaText`, `ctaSub`, `tagline`, `brandName` | cta | 28 / 48 / 60 | Same words as the ad's button; `ctaSub` = address, link or handle |

Intro: `brandName`, `tagline`, `logo`. Photo video: `title`, `subtitle`, a `text` per photo, `brandName`, `ctaText`,
`ctaSub`. Long text shrinks to fit, but short always looks better.

## 4. Script

```
[hook] Your summer sale starts today.
[value] Light linen that keeps you cool.
[value] Free shipping on every order.
[cta] Tap Shop Now before Sunday.
```

One sentence per line, each with its scene; lines starting with `#` are notes. About 2.5 words a second in English
(20 s ≈ 45 words); other languages have `wpm`/`cpm` in `presets/languages.json`. The voice and the screen say the same
thing in different words; only the call to action matches exactly.

`studio words <p> --json` finds leftover sample text, lines too long to read, numbers without a source in the
material, worn-out phrases and a script that is too long. Fix errors and warnings, read the notes.

## 5. Look

`studio looks <p>` shows the same two frames in three looks (`--styles bold,luxury,tech` to choose them). Each look has
its own layout, type and movement:

| Look | Feels like | Good for |
|---|---|---|
| `bold` | poster: huge type, hard blocks of colour | offers, food, sport, events |
| `minimal` | magazine: white space, fine lines | services, health, interiors, apps |
| `luxury` | dark, serif, slow, thin gold line | jewellery, hotels, beauty, property |
| `playful` | stickers, round shapes, bounce | kids, snacks, creators, pets |
| `tech` | console: mono type, grid, glow | software, gadgets, games |
| `corporate` | tidy panels, calm | B2B, finance, hiring, training |
| `brand` | their colours and font | whenever the brand is known |

## 6. Voice, music, review, render

- `studio voice <p>` speaks `SCRIPT.md` and times scenes and captions to it; `--file <recording>` uses their own voice
  (`voice-music-captions.md`).
- `studio review <p>` before every full render: one sheet with every scene, the words and the layout check. Look for
  text over faces, a cut-off logo, captions on top of words, an empty scene.
- `studio render <p>`: quick → draft, standard → looks, polished → delivery quality. `--variants` renders every entry in
  `variants`: `[{"name":"offer-first","copy":{"hookLine1":"2 for 1 till Sunday"}}]`.
- `studio sheet <mp4>` once more, then `studio export`.

## 7. project.json (what `set` changes for you)

| Key | Meaning |
|---|---|
| `scenes` | `[{id, duration}]` in order. Leave one out to drop it; add `offer`, `proof` or `value` to bring it back |
| `copy`, `media`, `look`, `style` | Words, files, colours and fonts, look |
| `voice` | `{source, provider, gender, tone, file, timing, offset 0.2, tail 1.8}`; `studio voice` fills it |
| `music` | `{file, volume, start, credit}`; volume by default 0.2 under a voice, 0.7 without |
| `sounds`, `sfx` | `on` = soft sounds on scene changes; `sfx` = your own `[{file, at, volume}]` |
| `captions` | `{enabled, wordsPerGroup 3}` |
| `sync` | `voice` (scenes follow the voice) or `manual` (your own scene lengths) |
| `photos` | photo video: `[{file, text, seconds, focus, fit}]` |

After editing the file by hand: `studio build <p>` (or `review`, which builds too).

## 8. More versions

- Language: `studio clone <p> --lang es` → translate `copy` and `SCRIPT.md` → `studio voice` → `review` → `render`.
- Shape: `studio clone <p> --platform feed` lays it out again for that shape (better than cropping), or
  `studio export <mp4> --platform feed --reframe pad` (faster).
