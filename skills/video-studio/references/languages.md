# Languages

Source of truth: `presets/languages.json` (31 languages; add more there). For each language the studio knows the
script, direction, a Google font for non-Latin scripts, which voices can speak it and which caption engine hears it.

## Voice and captions by language

"try" = the provider lists it but quality varies: make a short sample (`studio tts --text ...`) before a full video.
The fonts column is what `new` downloads by itself.

| Code | Language | Free local voice | Gemini | ElevenLabs | Captions from speech | Font |
|---|---|---|---|---|---|---|
| `en` | English | Kokoro `af_heart`/`am_michael` | yes | yes | Parakeet | bundled |
| `en-gb` | English (UK) | Kokoro `bf_emma`/`bm_george` | yes | yes | Parakeet | bundled |
| `es` | Spanish (Español) | Kokoro `ef_dora`/`em_alex` | yes | yes | Parakeet | bundled |
| `fr` | French (Français) | Kokoro `ff_siwis`/`null` | yes | yes | Parakeet | bundled |
| `de` | German (Deutsch) | – | yes | yes | Parakeet | bundled |
| `it` | Italian (Italiano) | Kokoro `if_sara`/`im_nicola` | yes | yes | Parakeet | bundled |
| `pt` | Portuguese (Brazil) (Português) | Kokoro `pf_dora`/`pm_alex` | yes | yes | Parakeet | bundled |
| `nl` | Dutch (Nederlands) | – | yes | yes | Parakeet | bundled |
| `pl` | Polish (Polski) | – | yes | yes | Parakeet | bundled |
| `ro` | Romanian (Română) | – | yes | yes | Parakeet | bundled |
| `sv` | Swedish (Svenska) | – | try | yes | Parakeet | bundled |
| `tr` | Turkish (Türkçe) | – | yes | yes | whisper `small` | bundled |
| `ru` | Russian (Русский) | – | yes | yes | Parakeet | Montserrat |
| `uk` | Ukrainian (Українська) | – | yes | yes | Parakeet | Montserrat |
| `ar` | Arabic (العربية) | – | yes | yes | whisper `medium` | Noto Sans Arabic · RTL |
| `fa` | Persian (فارسی) | – | try | try | whisper `medium` | Vazirmatn · RTL |
| `ur` | Urdu (اردو) | – | try | try | whisper `medium` | Noto Sans Arabic · RTL |
| `he` | Hebrew (עברית) | – | try | try | whisper `medium` | Noto Sans Hebrew · RTL |
| `hi` | Hindi (हिन्दी) | Kokoro `hf_alpha`/`hm_omega` | yes | yes | whisper `medium` | Noto Sans Devanagari |
| `mr` | Marathi (मराठी) | – | yes | try | whisper `medium` | Noto Sans Devanagari |
| `bn` | Bengali (বাংলা) | – | yes | try | whisper `medium` | Hind Siliguri |
| `ta` | Tamil (தமிழ்) | – | yes | yes | whisper `medium` | Noto Sans Tamil |
| `te` | Telugu (తెలుగు) | – | yes | try | whisper `medium` | Noto Sans Telugu |
| `id` | Indonesian (Bahasa Indonesia) | – | yes | yes | whisper `small` | bundled |
| `ms` | Malay (Bahasa Melayu) | – | try | yes | whisper `small` | bundled |
| `fil` | Filipino (Filipino) | – | try | yes | whisper `small` | bundled |
| `vi` | Vietnamese (Tiếng Việt) | – | yes | yes | whisper `small` | Montserrat |
| `th` | Thai (ไทย) | – | yes | try | whisper `medium` | Noto Sans Thai |
| `ja` | Japanese (日本語) | Kokoro `jf_alpha`/`jm_kumo` | yes | yes | whisper `medium` | Noto Sans JP |
| `zh` | Chinese (Mandarin) (中文) | Kokoro `zf_xiaobei`/`zm_yunjian` | try | yes | whisper `medium` | Noto Sans SC |
| `ko` | Korean (한국어) | – | yes | yes | whisper `medium` | Noto Sans KR |

## How to choose the voice

1. Language has Kokoro and no key is set → Kokoro (free, offline).
2. Language without Kokoro → Gemini (free tier key, natural) or ElevenLabs (premium, exact word timing). No key →
   the "Missing language voice" question in `questions.md`: add a key, recorded voice, or no voice.
3. The person asks for the most natural voice in any language → ElevenLabs if they have a key, else Gemini.

## Text and fonts

- Latin scripts use the style's fonts. Other scripts switch to the language font (`font`), downloaded into
  `assets/fonts/` with its licence by `new`, `clone --lang` and `caption`; headlines are not upper-cased.
  Manual: `studio fonts "<Google font>" --project <p>`.
- Right-to-left (ar, fa, ur, he): `build` sets `dir="rtl"` and captions flow right to left. Check the snapshot:
  numbers and Latin brand names inside RTL lines must read correctly.
- CJK and Thai have no spaces: captions group by characters (`cpm`), on-screen lines should be short.
- Speech rate: `wpm` (words per minute) or `cpm` (characters per minute) per language; use it to size scripts.

## Multi-language versions

1. Make and approve the main language first.
2. `studio clone <p> --lang <code>` per language: a sibling project with the language set and the font ready.
3. Translate `copy` in its project.json and its SCRIPT.md (keep `[scene]` tags, keep claims identical, adapt the
   CTA to the local button text), then `voice`, `review`, `render`, `export`.
4. Prices and currencies change per market only when the person gives them.
