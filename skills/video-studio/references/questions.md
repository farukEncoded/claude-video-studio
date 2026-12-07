# Question payloads

Rules: one AskUserQuestion call per round, at most 4 questions, 2–4 options each (the tool adds "Other" for free
text). Drop every question the request, the defaults or the context already answers. Put the person's default
first, labelled "(Recommended)". Headers are at most 12 characters. Keep labels to 1–5 words.

Without AskUserQuestion, ask the same round as one short numbered list:

```
Quick choices (reply like "1a 2b 3 4a", or in your own words):
1. Type: a) Ad (recommended) b) Promo c) Intro d) Explainer
2. Platform: a) Reels/TikTok/Shorts 9:16 (recommended) b) Feed 4:5 c) YouTube 16:9 d) Square
3. Length: a) 15 s b) 20 s (recommended) c) 30 s
4. Language: a) English (recommended) b) other: ___
```

## Q0 — what to do (only when the request does not say)

```json
{"questions":[{"question":"What would you like to do?","header":"Start","multiSelect":false,"options":[
 {"label":"Create a video (Recommended)","description":"An ad, promo, intro or explainer from your website, script or files"},
 {"label":"Edit a video I have","description":"Cut pauses, add captions or a logo, resize for other platforms"},
 {"label":"Change my defaults","description":"Language, platforms, brand colours, voice, style"},
 {"label":"Check or install tools","description":"See what is installed and fix what is missing"}]}]}
```

## Round A — what are we making

```json
{"questions":[
 {"question":"What kind of video?","header":"Type","multiSelect":false,"options":[
  {"label":"Ad (Recommended)","description":"Paid social ad: stop the scroll, show the offer, one call to action"},
  {"label":"Promo / launch","description":"A product or offer launch with a little story"},
  {"label":"Intro / logo reveal","description":"3–8 s brand opener for YouTube or a website"},
  {"label":"Explainer","description":"How it works in 3 steps, calm voice"}]},
 {"question":"Where will it run?","header":"Platform","multiSelect":true,"options":[
  {"label":"Reels / TikTok / Shorts (Recommended)","description":"Vertical 9:16, 1080x1920"},
  {"label":"Instagram / Facebook feed","description":"Portrait 4:5, 1080x1350"},
  {"label":"YouTube / website","description":"Landscape 16:9, 1920x1080"},
  {"label":"Square","description":"1:1, 1080x1080, any feed"}]},
 {"question":"How long?","header":"Length","multiSelect":false,"options":[
  {"label":"20 seconds (Recommended)","description":"Hook, benefits, proof, call to action"},
  {"label":"15 seconds","description":"Hook, one benefit, call to action"},
  {"label":"30 seconds","description":"Room for proof and an offer"},
  {"label":"6 seconds","description":"Bumper: one message and the logo"}]},
 {"question":"Which language for the voice and text?","header":"Language","multiSelect":false,"options":[
  {"label":"English (Recommended)","description":"Your default. Pick Other to list several (e.g. en, es, bn): each becomes its own version"},
  {"label":"Spanish","description":"Español"},
  {"label":"Hindi","description":"हिन्दी"}]}]}
```

Fill length options from the type's `lengthChoices` (`presets/video-types.json`), the default first. Fill the
language options from their defaults and recent choices; the person can always type any language under Other.
Map platform labels back to ids: reels, tiktok, shorts, stories, whatsapp, feed, linkedin, youtube, website,
square, x (`presets/platforms.json`).

## Context (plain chat, not a menu)

> Send me what I should use, in any form: your website, a script or a few notes, and files or a folder (logo,
> product photos, footage, music). I'll read it and only ask about what is missing.

## Round B — how should it feel

Ask only what matters for this video (an intro needs no voice question; no footage → no B-roll question).

```json
{"questions":[
 {"question":"Voice-over?","header":"Voice","multiSelect":false,"options":[
  {"label":"AI voice (Recommended)","description":"Natural voice in your language; female, warm and confident by default"},
  {"label":"My recorded voice","description":"Send an audio or video file; I clean the pauses and time the captions to it"},
  {"label":"No voice","description":"Music and on-screen text only (most social videos play muted)"}]},
 {"question":"Music?","header":"Music","multiSelect":false,"options":[
  {"label":"Find free music for me (Recommended)","description":"I search free libraries for tracks that allow ads, you pick one, I download it and keep the credit"},
  {"label":"I'll send a track","description":"Any track you have the rights to; I set the level under the voice and the fades"},
  {"label":"No music","description":"Voice and on-screen text only"}]},
 {"question":"Look?","header":"Look","multiSelect":false,"options":[
  {"label":"My brand (Recommended)","description":"Colours, font and logo from your website or files"},
  {"label":"Bold & punchy","description":"Big type, high contrast, fast"},
  {"label":"Clean & minimal","description":"Light, calm, lots of space"},
  {"label":"Premium / luxury","description":"Serif type, dark and gold, slow and elegant"}]},
 {"question":"How much polish?","header":"Effort","multiSelect":false,"options":[
  {"label":"Standard (Recommended)","description":"3 hook options, a frame review, high-quality render"},
  {"label":"Quick draft","description":"Fastest path to a first cut, draft render"},
  {"label":"Polished","description":"Hooks, two variants to A/B test, extra QC, delivery quality"}]}]}
```

Other looks (playful, tech, corporate) are available under Other or when the brand suggests them.

## Pick a track (after `studio music search`)

First list the top 3 in the message, one line each with its `listen` link so they can hear it:
`1. Upbeat Corporate - Soundrider/Dope · 1:40 · CC BY (credit in the post) · https://www.jamendo.com/track/1670486`

```json
{"questions":[{"question":"Which track should I use?","header":"Music","multiSelect":false,"options":[
  {"label":"1. Upbeat Corporate (Recommended)","description":"Soundrider/Dope · 1:40 · CC BY: credit line goes in the post"},
  {"label":"2. Corporate Music","description":"Ruslan Latypov · 2:27 · CC BY"},
  {"label":"3. The Corporate Upbeat","description":"Soundrider/Dope · 2:01 · CC BY"},
  {"label":"Search again","description":"Tell me other words: mood, genre, instrument, tempo"}]}]}
```
Recommend the best fit (long enough, matching mood, CC0 first when equal). "Other" lets them paste their own file.

## Brief confirmation

```json
{"questions":[{"question":"Make it like this?","header":"Brief","multiSelect":false,"options":[
 {"label":"Yes, make it (Recommended)","description":"I write the script and build the first version"},
 {"label":"Change something","description":"Tell me what to change"}]}]}
```

## Hooks (standard and polished effort)

Write three hooks from different angles (problem, result, curiosity or offer), each 6 words or fewer, then:

```json
{"questions":[{"question":"Which opening line?","header":"Hook","multiSelect":false,"options":[
 {"label":"<hook 1> (Recommended)","description":"Angle: result"},
 {"label":"<hook 2>","description":"Angle: problem"},
 {"label":"<hook 3>","description":"Angle: offer"}]}]}
```

Polished: the unused hooks become `variants` in project.json for an A/B render.

## Missing language voice (no key, language without Kokoro)

```json
{"questions":[{"question":"<Language> needs an online voice. How should we do it?","header":"Voice","multiSelect":false,"options":[
 {"label":"Add a free Gemini key (Recommended)","description":"Natural voice in <Language>; takes 2 minutes, free tier"},
 {"label":"Use ElevenLabs","description":"Premium voices, exact word timing; needs an ElevenLabs key"},
 {"label":"My recorded voice","description":"Send a recording in <Language>"},
 {"label":"No voice","description":"Music + on-screen text in <Language>"}]}]}
```

## Key window

```json
{"questions":[{"question":"Add your Gemini key now?","header":"Key","multiSelect":false,"options":[
 {"label":"Open the key window (Recommended)","description":"A small private window opens; paste the key there. It is never shown in chat"},
 {"label":"I'll add it later","description":"Continue with another voice option for now"}]}]}
```

## Edit: what to do

```json
{"questions":[{"question":"What should I do with the video?","header":"Edit","multiSelect":true,"options":[
 {"label":"Add captions","description":"Word-by-word captions from the speech, in its language"},
 {"label":"Cut pauses","description":"Remove silences and dead air"},
 {"label":"Resize for platforms","description":"9:16, 4:5, 16:9 or 1:1 versions, loudness fixed"},
 {"label":"Add logo or end card","description":"Logo in the corner, intro or end card with the call to action"}]}]}
```

## Setup

```json
{"questions":[{"question":"Install the video tools now?","header":"Setup","multiSelect":false,"options":[
 {"label":"Install core (Recommended)","description":"FFmpeg, HyperFrames and its render browser (~250 MB)"},
 {"label":"Core + voice and captions","description":"Adds free local AI voice (Kokoro) and speech-to-text (~1 GB)"},
 {"label":"Not now","description":"Nothing is installed"}]}]}
```
