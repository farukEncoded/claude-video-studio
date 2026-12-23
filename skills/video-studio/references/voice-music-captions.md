# Voice, music, photos and captions

## AI voice

`studio voice <p> --json [--gender female|male] [--tone "warm"] [--provider auto|kokoro|gemini|elevenlabs] [--voice ID]
[--speed 1.05]` speaks `SCRIPT.md` in the project's language, saves the choice for next time and times scenes and
captions to it. Run it again after every change to the script.

| Provider | Needs | Languages | Notes |
|---|---|---|---|
| kokoro | installed on this computer (free) | en, en-gb, es, fr, it, pt, hi, ja, zh | Works offline. One voice per language and gender in `presets/languages.json` |
| gemini | a Gemini key (free tier) | every language in `languages.md` | Very natural; picks a voice by gender and tone. `--per-line` = exact line timing, more requests |
| elevenlabs | an ElevenLabs key | every language in `languages.md` | Premium; exact word timing. `studio tts --provider elevenlabs --list-voices` |

`auto`: ElevenLabs, then Gemini, then Kokoro, whichever has a key and speaks the language. Say which voice you used.
Tone words that work: warm, confident, upbeat, calm, premium, energetic, friendly, serious.
A quick listen before a whole video: `studio tts --text "One line" --lang es --out test.wav`.
Mispronounced? Respell it in `SCRIPT.md` ("Nvidia" → "En-vidia"), write numbers as words, add a comma for a pause.

## Their own voice

`studio voice <p> --file <recording> --json` takes any audio or video file: levels it, cuts the pauses
(`--keep-pauses` leaves them), listens on this computer and finds each script line in it.

- With a script: captions keep the script's spelling. `notSaid` = lines missing from the recording; `saidDifferently` =
  lines where they used other words (the captions show what was said). Tell them in one line.
- Without a script: `SCRIPT.md` is written from the recording. Check names, numbers and the `[scene]` of each line, then
  `studio voice <p> --retime`.
- Tip to give them: a quiet room, phone 20 cm away, one line at a time, two seconds of silence between takes.

## Music

Only music they have the rights to: their own file (`studio set <p> music=<file>`), or free music found here. Never from
YouTube or "free mp3" sites.

1. `studio music search "<mood> <genre>" --project <p> --json` (or `--length <s>`). Use two or three plain English words
   whatever language you speak with them: "upbeat corporate", "calm piano", "epic cinematic", "lofi".
2. Show three: title, artist, length, `listen` link (`questions.md` → "Pick a track").
3. `studio music get <id> --project <p> --json` downloads it, checks it and sets it up (`--start 8` skips an intro).
   The credit goes into `<p>/CREDITS.md`; `needsCredit` → give them that line for the caption or description.

- First source: a list of tracks by Kevin MacLeod (incompetech.com, CC BY 4.0: free also in ads, credit required). It is
  in the skill, so searching is instant; the download can take a minute, say so.
- `--more` also searches Openverse (Jamendo, ccMixter) and Wikimedia Commons. Openverse allows about ten searches a day
  without an account; `searchesLeftToday` tells you.
- `--license`: `credit` (default: CC0, public domain, CC BY) · `free` (no credit needed) · `sharealike` (adds CC BY-SA:
  the video may have to be shared under the same licence; ask first). Licences that forbid ads or changes are never shown.
- Moods: ad upbeat · promo energetic · explainer calm · intro impact · luxury elegant · tech electronic · playful happy.
- Under a voice the music sits at 0.2, alone at 0.7 (`studio set <p> music.volume=0.15`).

## Sounds

`studio set <p> sounds=on`: soft whooshes, pops and clicks on scene changes, points and the button, made on this computer
(no download, no credit). Intros have them on. Single sounds: `studio music search "whoosh" --sfx` (whoosh, swish, pop,
click, hit, riser, ding, success, shutter, typing) → `studio music get own-hit --project <p> --at offer`.
Less is more: in a calm video leave them off.

## Free photos

Their own photos sell better; use these when there are none.
`studio photos search "<one or two things you can see>" --project <p> --json` puts numbered pictures on one sheet
(`--shape tall|wide|square`, `--count 8`). After their pick: `studio photos get <id> --project <p> --as hero|proof|photo`.
The licence covers the photo, not the people or brands in it: for ads avoid recognisable faces and other companies'
logos, and never present a stock photo as their product, team or customer.

What leaves the computer: the search words, sent to the library's site. With an online voice, the script goes to Google
or ElevenLabs. Nothing else.

## Captions

| Source | How | Timing |
|---|---|---|
| AI voice | automatic with `studio voice` | per line exact, words estimated (ElevenLabs: exact) |
| Own voice | automatic with `studio voice --file` | per word, heard |
| Footage | `studio caption <video>` | per word, heard |
| Existing subtitles | `studio caption <video> --transcript subs.srt` | as given |

Three words at a time in a dark box, the spoken word in the accent colour, above the platform's buttons.
Non-Latin languages get their own font; ar, fa, ur and he run right to left. Speech recognition on this computer:
Parakeet (25 European languages, fast) or whisper (about 99 languages; `studio setup --with captions`). Always read
names and numbers before rendering.
