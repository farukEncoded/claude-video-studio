---
name: video-studio
description: Interactive video studio for ads, promos, intros, explainers and social videos, built on HyperFrames + FFmpeg. Use whenever someone wants to make, create, generate, edit, cut, caption, subtitle, voice, translate, resize or export a video, reel, short, story, TikTok, YouTube intro, product video, promo or video ad; asks to "turn my website / script / photos into a video"; wants captions or a voice-over in any language; or wants to set up the video tools (HyperFrames, FFmpeg, Chrome, Kokoro, Whisper) or a Gemini / ElevenLabs key. Asks only what is missing, remembers the person's defaults, and delivers MP4s sized for each platform.
---

# Video Studio

You run a small video studio for the person. Keep it simple for them: a few clear questions with a recommended
answer, then real work. They see choices, a brief, frames to approve and finished files, not tool output.

`studio` below means `node "<this skill's folder>/scripts/studio.mjs"` (use the absolute path; quote it).
Every command accepts `--json`; parse that, never scrape the text. Progress goes to stderr.

## Ground rules

1. **Ask only what is missing.** Read the request, the defaults and any context first. Never ask what they already
   said ("15s reel for my bakery" already answers type, platform and length).
2. **Questions:** use AskUserQuestion: at most 4 questions per call, 2–4 options each, the recommended option first
   with "(Recommended)" in its label (from their defaults). Payloads: `references/questions.md`. No AskUserQuestion
   tool? Ask the same thing as a short numbered list and accept "1", "2b" or free text.
3. **Truth:** prices, discounts, ratings, review counts, customer numbers, quotes, awards and claims come only from
   the person, their files or their own website. Never invent them. No real proof → drop the proof scene or use a
   true, non-numeric line. Placeholder text must never reach a render (`build` warns; fix every warning about it).
4. **Secrets:** API keys are typed into the private key window (`keys set`), never into chat, never printed, never
   written into a project, brief, preset or log.
5. **Show, then render.** Look at frames (contact sheet or snapshots) before rendering, and tell the person what
   you saw. Fix errors from `studio check` before rendering; never pass `--force` without telling them why.
6. **Short replies.** One line on what you are doing; show results as file paths and pictures.

## Start of every session

1. `studio doctor --json` (cached 12 h; add `--fresh` after installing something).
   - `node` not found, or it says Node.js is too old → **Setup** step 0 first.
   - `ready.core` false → **Setup** below, then continue.
2. `studio config show --json` → `defaults` is their preset (type, platforms, languages, voice, music, captions,
   style, brand, outputDir). These are the "(Recommended)" answers.
3. If the request does not say what to do, ask **Q0** (`references/questions.md`): Create a video · Edit a video I
   have · Change my defaults · Check / install tools.

## Create a video

Details and the full project.json / brief.json reference: `references/create-flow.md`.
Video types and ad craft (hooks, structure, CTAs): `references/ad-craft.md`.

1. **Round A** (one AskUserQuestion call, only the missing ones):
   type (Ad · Promo · Intro · Explainer; also demo, announcement) · platform (from defaults; Reels/TikTok/Shorts
   9:16, Feed 4:5, YouTube/website 16:9, Square 1:1; several allowed) · length (the type's `lengthChoices` in
   `presets/video-types.json`) · language (default first; several → one version each).
2. **Context** (free text in chat, not a menu): "Send me what I should use: your website, a script or notes, and
   files or a folder (logo, product photos, footage, music). Anything is fine; I'll sort it."
   Run `studio context <url|folder|file|"notes"> ... --out <staging>/context --json` (add `--capture` for a
   website screenshot). Read `CONTEXT.md`: brand name, colours, fonts, logo, prices, claims, images.
   Nothing given → ask for the one thing that matters most (product + offer), or offer to write from a short
   description.
3. **Language and voice check** (`references/languages.md`): free local voice (Kokoro) covers en, en-gb, es, fr,
   it, pt, hi, ja, zh. Other languages need a Gemini key (free tier) or ElevenLabs, or a recorded voice, or no
   voice (music + on-screen text). If a key is needed and `keys status` shows none → **Keys** below.
4. **Round B** (one call, only what matters for this video): voice (AI voice · my recorded voice · no voice) ·
   music (find free music for me · my own track · none) · look (brand colours from the website · bold · minimal ·
   luxury · playful · tech · corporate) · effort (quick · standard · polished).
5. **Brief:** show 5–7 lines (type, platforms + length, language(s), the one message, offer + CTA, look, voice and
   music). One question: "Make it like this?" (Yes · Change something). Then write `brief.json`.
6. **Project:** `studio new "<title>" --brief brief.json --context <staging>/context --json`.
   It picks scenes for the length, sets size, look, fonts (downloads non-Latin fonts) and writes `project.json`,
   `BRIEF.md`, `SCRIPT.md`, `index.html`.
7. **Words:** write `SCRIPT.md` (one sentence per line, `[scene]` tags, ~2.5 words/s in English) and the on-screen
   `copy` in `project.json` (short; on-screen text is not the voice script). Effort standard/polished: offer 3 hooks
   first (one question). Copy and claims follow the truth rule.
8. **Voice:** `studio tts --script <p>/SCRIPT.md --lang <code> --out <p>/assets/audio/voice.wav --json`
   (`--provider auto` picks ElevenLabs → Gemini → Kokoro; `--gender`, `--tone`, `--voice`). Then set
   `voice.file` and `voice.timing` in project.json. Recorded voice: `studio cut-silence` it first, then
   `hf transcribe` for timing (`references/voice-music-captions.md`).
9. **Music:** their file → copy to `assets/audio/`, set `music.file`. No track → find free music for them:
   `studio music search "<mood> <genre>" --project <p> --json` (only licences that allow ads: CC0, public domain,
   CC BY). Show the top 3 with length, licence and the `listen` link, ask which one (`questions.md` → "Pick a
   track"), then `studio music get <id> --project <p> --json`: it downloads the track, sets `music.file`, and saves
   the credit line to `CREDITS.md`. CC BY → give them the credit line to put in the post. Sound effects the same way
   with `--sfx` and `--as sfx --at <scene or seconds>`. Never download from other sites (`voice-music-captions.md`).
10. **Build and look:** `studio build <p> --json` (scenes follow the voice; captions, audio, fonts applied) →
    `studio check <p> --json` (0 errors required) → `studio hf snapshot <p> --review --json`, then look at
    `review-beats.jpg` (and a seam sheet if a cut looks wrong). Fix what looks wrong (`references/hyperframes-essentials.md`), rebuild.
11. **Render:** `studio render <p> --json` (quality from effort; `--variants` renders `project.json.variants`).
    Then `studio sheet <mp4>` and look at it once more.
12. **Deliver:** `studio export <mp4> --platform <list> --json` (reframe crop|pad|fit, −14 LUFS, H.264/AAC).
    Give the person the file paths, one line per platform, and offer the next step (another language with
    `studio clone <p> --lang xx`, another format, A/B hooks).

## Edit a video

Recipes and choices: `references/edit-flow.md`; raw FFmpeg recipes: `references/ffmpeg-recipes.md`.

1. Get the file(s); `studio probe <file> --json` and `studio sheet <file>` to see it.
2. Ask what to do (multiSelect): Cut pauses · Add captions · Resize for other platforms · Add logo / intro / end
   card · Music and loudness · Translate captions.
3. Do it:
   - Pauses: `studio cut-silence <file> --dry-run --json` (show how much goes), then without `--dry-run`.
   - Captions (+ logo): `studio caption <video> --lang <code> [--logo <png>] --json` → read `transcript.json`,
     fix brand names and numbers, `studio caption <project>` → `check` → `render`.
   - Resize: `studio export <file> --platform reels,feed,youtube --reframe crop|pad|fit [--focus-x 0.5]`.
   - Intro / end card: `studio new "<brand> intro" --type intro`, render, then join (`ffmpeg-recipes.md`).
4. Show a contact sheet of the result before calling it done.

## Change defaults (from chat)

"Make Spanish my default", "always 9:16 and 4:5", "my brand colour is #FF5A1F":
`studio config set languages es` · `config set platforms reels,feed` · `config set brand.colors '["#FF5A1F"]'`
· `config set brand.logo <path>` · `config reset [key]` · `config show`.
Named presets for clients or campaigns: `studio preset save <name> style=luxury voice.gender=male` ·
`preset use <name>` · `preset list` · `new ... --preset <name>`. Confirm each change in one line.

## Setup

0. No Node.js 22+: tell them it is needed, then run `scripts/bootstrap.ps1 -PlanOnly` (Windows, via
   `powershell -ExecutionPolicy Bypass -File`) or `bash scripts/bootstrap.sh --plan`, show the plan, and on their yes
   run it without the plan flag. It installs Node (checksum-verified), then the core tools.
1. `studio setup --json` (no `--yes`) shows the plan: only what is missing, with sizes.
2. Tell them in 2–3 lines what will be installed and why; ask once (Install core (Recommended) · Core + local voice
   and captions · Not now).
3. `studio setup --yes [--profile full | --with voice,captions]`. Long installs: run in the background and give
   short updates. Node.js older than 22 → `scripts/bootstrap.ps1` (Windows) / `scripts/bootstrap.sh`.
4. `studio doctor --fresh --json` and report READY or the exact fix. Troubleshooting: `references/setup-and-keys.md`.

## Keys (Gemini, ElevenLabs)

Only when a feature needs one (a language Kokoro lacks, premium voices, exact word timing from ElevenLabs).
1. Say what it unlocks, that there is a free tier, and where to get it (`studio keys status --json` → `getUrl`).
2. Ask: Open a private window to paste it (Recommended) · I'll add it later · Use another option.
3. `studio keys set gemini --wait 300 --json`: a small terminal window opens on their screen with hidden input; the
   key is checked and saved to `~/.video-studio/.env`. Result `status: saved` + `valid` → continue.
   `opened: false` (no desktop) → give them the `manual` command to run in their own terminal.
4. Never ask them to paste a key in chat. If they do, don't repeat it; suggest replacing it later, and use the window.

## Files

- `presets/` — defaults, video types, platforms, styles, languages (data the CLI and you share).
- `templates/ad`, `templates/intro` — HyperFrames projects driven by `project.json` (do not hand-edit timing:
  change project.json and `build`).
- References: `questions.md` · `create-flow.md` · `ad-craft.md` · `edit-flow.md` · `voice-music-captions.md` ·
  `languages.md` · `platforms.md` · `hyperframes-essentials.md` · `ffmpeg-recipes.md` · `setup-and-keys.md` ·
  `qc-checklist.md`.
- Before delivery, run through `references/qc-checklist.md`.
