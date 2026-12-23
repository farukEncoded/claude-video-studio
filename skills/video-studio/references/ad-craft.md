# Ad craft and video types

Most of these videos are ads seen on a phone, often muted, while scrolling. Everything below serves three jobs:
stop the scroll, make one point, make the next step obvious.

## The rules that matter most

1. **The first second decides.** Frame 0 is also the thumbnail: the hook text (or the product) is already on
   screen at 0 s. Movement starts immediately. No logo intro, no slow fade from black.
2. **One message.** One product, one benefit, one offer, one CTA. A second idea is a second video (a variant).
3. **Readable muted.** On-screen text carries the message on its own; captions carry the voice. 6 words or fewer per
   hook line, 3 words per caption group, nothing smaller than ~4% of the frame height.
4. **Show, don't list.** Product in use > product shot > icon > text. Real photos and footage beat stock.
5. **Proof is real or absent.** A number, a rating, a review, a recognisable customer, a before/after, a demo.
   Never invented (`SKILL.md` truth rule).
6. **The CTA is a verb and matches the button.** "Shop now", "Book a free call", "Get the app". Hold the end card
   ≥ 2 s (the template keeps CTA scenes ≥ 3 s) and keep the logo or brand name on it.
7. **Safe zones.** On 9:16, platform UI covers the top ~15% and bottom ~35%; the templates keep text inside.
   Don't move text toward the edges.

## Hook patterns (pick angles, write in the brand's voice)

| Angle | Pattern | Example |
|---|---|---|
| Result | The outcome, concretely | "Clear skin in 14 days" (only if true) |
| Problem | Name the pain they feel | "Hot, sticky shirts again?" |
| Offer | The deal first | "30% off all linen. This week." |
| Curiosity | An open loop | "Why chefs keep buying this pan" |
| Call-out | Who it is for | "Runners with bad knees:" |
| Contrast | Old way vs new | "No more 3-hour edits" |
| Social | Real numbers / names | "12,000 shoppers rated it 4.8" |

Write three hooks from different angles; the person chooses one, the others can become A/B variants.

Worn-out lines sell nothing: "Elevate your…", "Unlock…", "Say goodbye to…", "Game-changer", "In today's world". Say what
it does, for whom, in words a friend would use. `studio words` points them out.

## Structures by type (`presets/video-types.json`)

| Type | Default | Lengths | Beats |
|---|---|---|---|
| **ad** | 20 s | 6, 15, 20, 30 | hook → value (problem/solution or 3 benefits) → proof → offer → CTA. Short ads drop optional scenes: ≤8 s hook+CTA, ≤15 s +value, ≤22 s +proof, longer +offer. |
| **promo** | 30 s | 15–60 | hook → tension (the old way) → reveal (the product) → proof → payoff → end card with offer. |
| **intro** | 5 s | 3, 5, 8 | build-up (0–40%) → logo lands with a hit (40–60%) → tagline (60–90%) → hold. No voice, an impact sound. |
| **explainer** | 45 s | 30–90 | problem in one line → 3 steps, one idea each → result or proof → what to do next. Calm voice. |
| **demo** | 30 s | 15–60 | the result first → the real screens doing it (big, cropped to the action) → result again → CTA. |
| **announcement** | 15 s | 10–30 | the news in 6 words → why it matters → date / place / price → how to join. |

Scene minimums: hook 2 s, CTA 3 s, intro reveal 3 s (`minSeconds`). With a voice, scenes follow the voice lines.

## Words

- ~2.5 spoken words per second in English (see `wpm`/`cpm` per language). 15 s ≈ 32 words, 30 s ≈ 70.
- Short sentences. Second person ("you"). Concrete nouns and numbers. No jargon, no superlatives without proof
  ("best", "#1", "guaranteed" need a source).
- On-screen text is a headline, not the script: 2–6 words per line.
- CTA line in the voice names the action and, if useful, the deadline: "Tap Shop Now before Sunday."

## Platform notes

- Reels / TikTok / Shorts: 9:16, 15–30 s sweet spot, captions on, native feel beats polish, music matters.
- Feed: 4:5, the first frame must work as a still; 10–20 s.
- Stories: 9:16, 5–15 s per card, tap-through: put the offer early.
- YouTube pre-roll / website: 16:9, brand in the first 5 s (skip button), more room for proof.
- WhatsApp Status: 9:16, ≤ 30 s, people watch with sound more often.
- Ads that mention health, money, jobs, housing or politics have stricter platform rules: keep claims literal and
  sourced, and remind the person to check the platform's ad policy.

## Variants worth testing (polished effort)

Same video, one change each: hook A/B/C · offer wording · first frame (product vs face vs text) · accent colour ·
CTA wording. Put them in `project.json.variants` and `studio render <p> --variants`.

## Common fixes

| Symptom | Fix |
|---|---|
| Slow start | Cut the first line, start mid-action, drop the kicker. |
| Too much text | Move detail into the voice; one line per scene on screen. |
| Weak proof | Replace adjectives with a real number or quote, or drop the scene. |
| CTA ignored | Make it a verb, repeat it in voice and text, hold the end card 3 s. |
| Looks generic | Use their real photos, logo and colours; `studio looks` for another layout. |
| Only one thing to say | Good. One point fills the scene as a big statement. |
