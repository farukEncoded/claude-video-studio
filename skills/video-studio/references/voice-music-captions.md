# Voice, music and captions

## AI voice: `studio tts`

```
studio tts --script <p>/SCRIPT.md --lang <code> --out <p>/assets/audio/voice.wav \
  [--provider auto|kokoro|gemini|elevenlabs] [--voice ID] [--gender female|male] [--tone "warm"] [--speed 1.0] --json
studio tts --text "One line to test" --lang es --out test.wav     # quick sample
studio tts --provider elevenlabs --list-voices                     # voices on their account
```

Output: `voice.wav` (48 kHz mono, lines joined with 0.28 s gaps, 0.45 s between scenes) and
`voice.timing.json` (`lines[{scene, text, start, end, words[{text, start, end}]}]`), which `build` uses for scene
lengths and captions.

| Provider | Needs | Languages | Word timing | Notes |
|---|---|---|---|---|
| kokoro | local Python + model (`setup --with voice`) | en, en-gb, es, fr, it, pt-BR, hi, ja, zh | estimated per line | Free, offline, good English. Voices: `af_heart` (default female), `am_michael` (male); `presets/languages.json` has one per language. |
| gemini | `GEMINI_API_KEY` (free tier) | 25+ (most in languages.json) | estimated per line | Very natural; picks a voice by gender + tone (`geminiVoices.byTone`: upbeat Puck, warm Sulafat, firm Kore, bright Zephyr, informative Charon, friendly Achird...). Retries on rate limits and falls back across models. `--per-line` = one request per line (exact line timing, more requests). |
| elevenlabs | `ELEVENLABS_API_KEY` | 30+ (multilingual model) | exact (aligned) | Premium. Default voices Rachel/Sarah (female), Adam/Antoni (male) or any id from `--list-voices`. |

`--provider auto` (default) picks, in order: ElevenLabs (key set, language fully supported) → Gemini (key set) →
Kokoro (installed, language covered) → ElevenLabs for "try" languages → Gemini. No match → it stops with the
options; ask the "Missing language voice" question. Say which voice you used.

Tone words that work: warm, confident, conversational, upbeat, calm, premium, energetic, friendly, serious.
Listen-check: render a draft or play the wav; if a word is mispronounced, respell it in SCRIPT.md
("Nvidia" → "En-vidia"), write numbers out, or add commas for pauses, then run `tts` again.

## Recorded voice (theirs)

1. Put the file in `<p>/assets/audio/`. Video file? `studio ffmpeg -i in.mp4 -vn -ac 1 -ar 48000 voice.wav`.
2. `studio cut-silence voice.wav --json` → `voice_cut.wav` (tighter pacing).
3. Timing: `studio hf transcribe <p>/assets/audio/voice_cut.wav -d <p> --json` writes `<p>/transcript.json` (words).
   Convert to `voice.timing.json`: group words into the SCRIPT.md lines (same order), one line object per sentence
   with `scene`, `start`, `end`, `words`. Set `voice.file` and `voice.timing`, then `build`.
4. Captions come from that transcript; fix misheard names in the words first.

## Music

- Only music the person has the rights to: their own track, a licensed library, or royalty-free sources they choose
  (for example the YouTube Audio Library or Pixabay Music: they download it, you never fetch from unknown sites).
- Copy to `<p>/assets/audio/`, set `music.file` (and `music.start` to skip an intro). `build` fits it to the video;
  volume 0.2 under a voice, 0.7 without (`music.volume` to override). A track shorter than the video is reported.
- Mood by type: ad upbeat, promo energetic, explainer calm, intro impact (`presets/video-types.json`); by style
  (`presets/styles.json`): luxury elegant, tech electronic, playful happy, corporate corporate.
- Sound effects: short whoosh/hit/click files in `sfx` (`{file, at: seconds or scene id, volume}`) on visible moves
  only. The HyperFrames `media-use` skill (if installed) can find or make music and sound effects.

## Captions

| Source | How | Timing quality |
|---|---|---|
| AI voice (studio project) | automatic from `voice.timing.json` during `build` | line-exact, words estimated (ElevenLabs: exact) |
| Recorded voice / footage | `hf transcribe` (Parakeet, else whisper.cpp) or `studio caption <video>` | word-exact |
| Existing subtitles | `studio caption <video> --transcript subs.srt` | as given |

Style: 3 words per group (`captions.wordsPerGroup`), at most ~22 characters, a dark pill, the active word in the
accent colour, no overlap between groups, position above the platform UI (9:16 bottom edge at 35% of the height).
Non-Latin languages use the language font from `presets/languages.json` (downloaded by `new` / `caption`);
right-to-left languages (ar, fa, ur, he) flow right to left.

Engines: Parakeet covers 25 European languages and is fast on CPU; whisper.cpp covers ~99 languages (`small.en`
for English, `small`/`medium` multilingual from `whisperModel` in languages.json). Always skim the transcript for
brand names and numbers before rendering.
