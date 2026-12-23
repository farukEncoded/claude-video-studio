# Questions

One AskUserQuestion call per round: at most 4 questions, 2–4 options each (the tool adds "Other" for free text).
Drop every question that the request, the defaults or the material already answers. Best option first, marked
"(Recommended)": normally the person's default. Headers up to 12 characters, labels 1–5 words. Write questions and
options in the person's language.

No AskUserQuestion? One short numbered list for the whole round:

```
Quick choices (answer like "1a 2b 3 4a", or in your own words):
1. Type: a) Ad (recommended) b) Promo c) Intro d) Explainer
2. Where: a) Reels/TikTok/Shorts (recommended) b) Feed c) YouTube d) Square
3. Length: a) 15 s b) 20 s (recommended) c) 30 s
4. Language: a) English (recommended) b) other: ___
```

## Q0: where to start (only when the request does not say)

```json
{"questions":[{"question":"What would you like to do?","header":"Start","multiSelect":false,"options":[
 {"label":"Make a video (Recommended)","description":"From your website, a few notes, photos or a script"},
 {"label":"Edit a video I have","description":"Clips, captions, pauses out, music, other sizes"},
 {"label":"Change my last video","description":"<title of recent[0]>: words, colours, music, length"},
 {"label":"Show me ideas","description":"What people make, with prompts you can copy"}]}]}
```
No `recent` project → use "Set my defaults" (brand colour, language, platforms) instead of the third option.

**Ideas:** ask "What is it for?" in chat (one line: business, channel or occasion), run `studio ideas "<answer>"`, and
offer the top three as options: label = the title, description = what they need to send. Their pick fills type,
platform and length; go straight to Material.

## Round A: what

```json
{"questions":[
 {"question":"What kind of video?","header":"Type","multiSelect":false,"options":[
  {"label":"Ad (Recommended)","description":"Stops the scroll, shows the offer, one call to action"},
  {"label":"Photo video","description":"Your photos with a title, gentle movement and music"},
  {"label":"Intro / logo opener","description":"3–8 seconds for a channel or website"},
  {"label":"Explainer","description":"How it works in three steps, calm voice"}]},
 {"question":"Where will people see it?","header":"Platform","multiSelect":true,"options":[
  {"label":"Reels / TikTok / Shorts (Recommended)","description":"Vertical 9:16"},
  {"label":"Instagram / Facebook feed","description":"Portrait 4:5"},
  {"label":"YouTube / website","description":"Wide 16:9"},
  {"label":"Square","description":"1:1, any feed"}]},
 {"question":"How long?","header":"Length","multiSelect":false,"options":[
  {"label":"20 seconds (Recommended)","description":"Opening, benefits, call to action"},
  {"label":"15 seconds","description":"One message"},
  {"label":"30 seconds","description":"Room for proof and an offer"}]},
 {"question":"Which language in the video?","header":"Language","multiSelect":false,"options":[
  {"label":"English (Recommended)","description":"Several? Pick Other and list them; each becomes its own version"},
  {"label":"Spanish","description":"Español"},
  {"label":"Hindi","description":"हिन्दी"}]}]}
```
Lengths come from the type's `lengthChoices` (`presets/video-types.json`). Offer promo, demo and announcement when the
request points that way. Languages: their default first, then the one they write in, then likely ones for their market.
Platform ids: reels, tiktok, shorts, stories, whatsapp, feed, linkedin, youtube, website, square, x.

## Material (plain chat, not a menu)

> Send me what I should use, in any form: your website, a few notes or a script, and photos, logo, footage or music
> as files or a folder. I'll read it and only ask about what is missing.

## Round B: feel

Ask only what matters here (an intro has no voice; a photo video has no voice and always wants music).

```json
{"questions":[
 {"question":"Who speaks?","header":"Voice","multiSelect":false,"options":[
  {"label":"AI voice (Recommended)","description":"Natural voice in the video's language, with captions"},
  {"label":"My own voice","description":"Send a recording; I cut the pauses and time everything to it"},
  {"label":"No voice","description":"Music and text on screen; most social videos are watched muted"}]},
 {"question":"Music?","header":"Music","multiSelect":false,"options":[
  {"label":"Find free music (Recommended)","description":"Three tracks to listen to, all allowed in ads"},
  {"label":"Music and soft sounds","description":"The same, plus quiet whooshes and clicks on scene changes"},
  {"label":"I'll send a track","description":"One you have the rights to"},
  {"label":"No music","description":"Voice and text only"}]},
 {"question":"Which look?","header":"Look","multiSelect":false,"options":[
  {"label":"Show me three (Recommended)","description":"Your own video in three looks on one picture; you pick"},
  {"label":"My brand","description":"Colours, font and logo from your website or files"},
  {"label":"Bold","description":"Big type, strong contrast"},
  {"label":"Calm and elegant","description":"Lots of space, slower"}]},
 {"question":"How much polish?","header":"Polish","multiSelect":false,"options":[
  {"label":"Standard (Recommended)","description":"You approve the pictures, then I render"},
  {"label":"Quick draft","description":"Fastest first version"},
  {"label":"Best quality","description":"Extra checks, two versions to test against each other"}]}]}
```
Brand website or logo known → "My brand" first. Looks: bold, minimal, luxury, playful, tech, corporate, brand.
"Calm and elegant" is `minimal` for services, `luxury` for premium goods.
Polish → effort: Quick draft = quick, Standard = standard, Best quality = polished.

## Plan and opening line (one round)

First show, in chat: the plan in five lines (type and length · where · the one message · offer and call to action ·
voice, music, look) and the script, line by line. Three opening lines of 6 words or fewer, each from another angle.

```json
{"questions":[
 {"question":"Which opening line?","header":"Opening","multiSelect":false,"options":[
  {"label":"<line 1> (Recommended)","description":"Shows the result"},
  {"label":"<line 2>","description":"Names the problem"},
  {"label":"<line 3>","description":"Starts with the offer"}]},
 {"question":"Make it like this?","header":"Plan","multiSelect":false,"options":[
  {"label":"Yes, make it (Recommended)","description":"I build it and show you pictures before the final render"},
  {"label":"Change something","description":"Tell me what"}]}]}
```
Best quality: the two unused lines become `variants` (`studio render <p> --variants`). Quick draft: no question; pick
one and say which.

## Free photos (after `studio photos search`)

Show the numbered sheet, then ask in chat: "Which numbers?" (several are fine). `studio photos get <id> --project <p>
--as hero|proof|photo`. Say that free stock is a stand-in: their own photos sell better.

## Which look (after `studio looks <p>`)

Show the sheet first. Use the labels and summaries it returns.

```json
{"questions":[{"question":"Which look?","header":"Look","multiSelect":false,"options":[
 {"label":"1. <label> (Recommended)","description":"<summary>"},
 {"label":"2. <label>","description":"<summary>"},
 {"label":"3. <label>","description":"<summary>"}]}]}
```

## Pick a track (after `studio music search`)

List three in chat, one line each, with the link so they can listen:
`1. Morning · Kevin MacLeod · 2:33 · credit line needed · https://incompetech.com/…`

```json
{"questions":[{"question":"Which track?","header":"Music","multiSelect":false,"options":[
 {"label":"1. <title> (Recommended)","description":"<mood> · <length> · <credit needed or free>"},
 {"label":"2. <title>","description":"…"},
 {"label":"3. <title>","description":"…"},
 {"label":"Search again","description":"Tell me the mood or an instrument"}]}]}
```
Download and wire it in only after their pick.

## Before rendering

Show the review sheet, then:

```json
{"questions":[{"question":"Render it like this?","header":"Render","multiSelect":false,"options":[
 {"label":"Yes, render (Recommended)","description":"Final video for <platforms>"},
 {"label":"Change something","description":"Words, colours, photos, music, order"},
 {"label":"Show other looks","description":"The same video in three looks"}]}]}
```

## What next (after delivering)

```json
{"questions":[{"question":"What next?","header":"Next","multiSelect":false,"options":[
 {"label":"It's done (Recommended)","description":"Files are ready to post"},
 {"label":"Change something","description":"A word, colour, photo or the music: quick"},
 {"label":"Another language","description":"Same video, new voice and text"},
 {"label":"Another size","description":"Feed, YouTube or square"}]}]}
```
After the first finished video, ask once in chat whether to keep the brand, platform and language as defaults.

## Missing language voice (no free voice, no key)

```json
{"questions":[{"question":"<Language> needs an online voice. How should we do it?","header":"Voice","multiSelect":false,"options":[
 {"label":"Free Gemini key (Recommended)","description":"Natural <Language> voice; about 2 minutes to get the key"},
 {"label":"ElevenLabs key","description":"Premium voices, exact word timing"},
 {"label":"My own voice","description":"Send a recording in <Language>"},
 {"label":"No voice","description":"Music and <Language> text on screen"}]}]}
```

## Key window

```json
{"questions":[{"question":"Add your Gemini key now?","header":"Key","multiSelect":false,"options":[
 {"label":"Open the key window (Recommended)","description":"A small private window; paste the key there. It never appears in chat"},
 {"label":"Later","description":"Use another voice for now"}]}]}
```

## Edit: what to do

```json
{"questions":[{"question":"What should I do with it?","header":"Edit","multiSelect":true,"options":[
 {"label":"Short clips from it","description":"I find the best moments; you choose"},
 {"label":"Captions","description":"Word by word, from the speech; your logo if you like"},
 {"label":"Cut the pauses","description":"Silences and dead air out"},
 {"label":"Other sizes or music","description":"Vertical, feed, wide, square; music under the speech"}]}]}
```

**Moments for clips** (after `studio transcript`): show the best three to five in chat with times, length and first
line, then one multiSelect question "Which clips?" with them as options.

## Update

```json
{"questions":[{"question":"Version <latest> is out (you have <installed>). Update now?","header":"Update","multiSelect":false,"options":[
 {"label":"Update now (Recommended)","description":"<the change that matters most to them>. Your settings, keys and videos stay"},
 {"label":"Later","description":"I ask again in a week"},
 {"label":"Skip this version","description":"I stay quiet until the next one"}]}]}
```

## Setup

```json
{"questions":[{"question":"Install the video tools now?","header":"Setup","multiSelect":false,"options":[
 {"label":"Install (Recommended)","description":"FFmpeg, HyperFrames and its browser: about 300 MB, free"},
 {"label":"With voice and captions","description":"Adds a free AI voice and speech-to-text: about 1 GB, free"},
 {"label":"Not now","description":"Nothing is installed"}]}]}
```
Use the sizes from `studio setup --json`.
