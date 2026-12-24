# Video Studio for Claude

Make and edit videos by chatting with Claude. Say what you need, answer a few quick questions, approve the pictures, and
get finished MP4s sized for Reels, TikTok, YouTube or your website. Free, open source, and made on your own computer.

**[See the page with ten films](https://farukencoded.github.io/claude-video-studio/)** · **[The guide: every step, and help when something is in the way](https://farukencoded.github.io/claude-video-studio/guide.html)**

[![A harbour street at night with an open-air cinema; every house has its own film, made with this skill](docs/img/street.jpg)](https://farukencoded.github.io/claude-video-studio/)

## Start with one line

Paste this into **Claude Code** (the Code tab of the Claude desktop app, a terminal, or your editor):

> Install the video-studio skill from https://github.com/farukEncoded/claude-video-studio and start it.

Claude shows you what it will install, asks once, and walks you through your first video. It follows
[INSTALL.md](INSTALL.md). Other ways to install are [below](#install).

## What you can ask for

| You want | Say something like |
|---|---|
| An offer on Instagram | "Make a 15-second reel for my bakery. Two for one on rolls until Sunday. Photos are in `D:\Shop\rolls`." |
| An ad from your product page | "Turn https://example.com/lamp into a 20-second ad. Use only the facts on the page." |
| Photos into a film | "Turn the photos in `Pictures\Trip` into a 30-second video with calm music." |
| A channel opener | "Make a 5-second intro for my channel with this logo." |
| Something explained | "Explain how our delivery works in three steps, 45 seconds, friendly voice." |
| Clips from a long video | "Find the three best moments in `podcast.mp4` and make reels with captions." |
| A clean talking video | "Cut the pauses from `interview.mp4`, add captions and my logo." |
| The same in another language | "Make my last video in Spanish and Hindi." |
| A small change | "Make the headline shorter and the yellow darker." · "Undo that." |

No idea yet? Say **"Show me ideas for my hair salon"**. It knows 18 common jobs and gives you prompts to copy.

![The same bakery ad in six looks: bold, minimal, luxury, playful, tech and corporate](docs/img/looks.jpg)

## How it goes

1. **A few choices**, only what you have not said yet, with a recommended answer each time.
2. **Your material:** a website, notes, a script, photos, a logo, footage, a whole folder. It never invents prices, reviews
   or claims. No photos? It finds free ones.
3. **Words first:** the plan, the script and three opening lines for you to choose from.
4. **Look:** your video in three looks on one picture. Pick one.
5. **Voice and music:** a free AI voice, your own recording, or none; free music you can listen to first.
6. **One sheet with every scene** to approve, then it renders and sizes the files for each platform.

Change anything later: words, colours, photos, music, length. Small changes take seconds, with undo.

## Where it works

| Place | |
|---|---|
| Claude Code on Windows, macOS or Linux | Everything |
| Claude Code in the cloud (claude.ai/code, phone) | Everything, with the same line as above. Some downloads need your OK in the network settings; Claude says which and why. Tried on a stand-in with the same limits, not yet in a live session |
| Claude app or claude.ai, without Claude Code | Planning, scripts and shot lists. Finished MP4s need Claude Code on a computer |

## Install

**Ask Claude** with the line at the top. Or choose one of these (only one, so it does not load twice):

<details><summary><b>Claude Code plugin</b></summary>

In Claude Code:

```
/plugin marketplace add farukEncoded/claude-video-studio
/plugin install video-studio@video-studio
```

Or in a terminal: `claude plugin install video-studio --marketplace farukEncoded/claude-video-studio`
</details>

<details><summary><b>One-line installer</b> (skill and video tools together)</summary>

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.ps1 | iex
```

macOS, Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.sh | bash
```

| Windows | macOS, Linux | |
|---|---|---|
| `-PlanOnly` | `--plan` | Only show what would be installed |
| `-Full` | `--full` | Also the free AI voice and speech recognition |
| `-SkillOnly` | `--skill-only` | Only the skill; it offers the tools on first use |
| `-Target <dir>` | `--target <dir>` | Also into another agent's skills folder |

With options on Windows: `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.ps1))) -Full` ·
elsewhere: `curl -fsSL …/install.sh | bash -s -- --full`
</details>

<details><summary><b>Claude app</b> (ZIP upload)</summary>

Download [video-studio.zip](https://github.com/farukEncoded/claude-video-studio/releases/latest/download/video-studio.zip).
In Claude: **Plugins** (or **Customize → Skills**) → **Add → Upload**. See [Where it works](#where-it-works).
</details>

<details><summary><b>Other agents</b></summary>

`npx skills add farukEncoded/claude-video-studio -g` ([skills CLI](https://github.com/vercel-labs/skills), needs Node.js 22.20), or copy
`skills/video-studio` into your agent's skills folder. It is a plain `SKILL.md` with scripts.
</details>

Then say what you want, or type `/video-studio`.

## Update

It tells you when a new version is out and what is new; you choose *now*, *later* or *skip*. Any time you can say:

- **"Update video studio"**
- **"Download video studio fresh"** when something seems broken
- **"Go back to the earlier version"** (for a copied skill folder)

Your defaults, keys and videos stay. Plugin users can also use `/plugin` → Installed → Update now.

## Voices and languages

31 languages, with the right fonts, and right to left where needed: English (US, UK), Spanish, French, German, Italian,
Portuguese, Dutch, Polish, Romanian, Swedish, Turkish, Russian, Ukrainian, Arabic, Persian, Urdu, Hebrew, Hindi, Marathi,
Bengali, Tamil, Telugu, Indonesian, Malay, Filipino, Vietnamese, Thai, Japanese, Chinese and Korean.

| Voice | Languages | Needs |
|---|---|---|
| Kokoro (on your computer) | English, Spanish, French, Italian, Portuguese, Hindi, Japanese, Chinese | nothing; about 350 MB |
| Gemini | all | a Google key with a free tier |
| ElevenLabs | all, exact word timing | an ElevenLabs key with a free tier |
| Your own recording | any | a phone and a quiet room |

A key is only asked for when a video needs it. You type it into a small private window, never into the chat, and it is
stored in `~/.video-studio/.env` on your computer.

## What gets installed

| Tool | For | When |
|---|---|---|
| [FFmpeg](https://ffmpeg.org) | cutting, sound, export | always |
| [HyperFrames](https://github.com/heygen-com/hyperframes) and headless Chrome | turning designs into video | always |
| Node.js 22 or newer | running it | if missing |
| [Kokoro](https://github.com/hexgrad/kokoro) | free AI voice | when you want it |
| Parakeet, whisper.cpp | speech to captions | when you want it |

About 300 MB for the basics. You see the plan first. Settings, keys and private tool copies live in `~/.video-studio/`,
videos in `~/Videos/video-studio` (or a folder you choose). Tools you already have are used, not changed.

**What leaves your computer:** search words for music and photos go to the library's website; with an online voice, the
script goes to Google or ElevenLabs; once a day it asks GitHub for the newest version number. Tools, fonts and voices are
downloaded from their makers; HyperFrames' anonymous usage data is switched off. Your files stay with you.

**What your videos do not tell:** phones write the place, date and phone model into every film. Finished videos are free of it.

## For developers

Claude drives a script without dependencies that you can run too:

```
node ~/.claude/skills/video-studio/scripts/studio.mjs help
```

`start` · `ideas` · `new` · `context` · `voice` · `music` · `photos` · `looks` · `words` · `review` · `render` · `set` · `undo` ·
`clone` · `transcript` · `clip` · `join` · `mix` · `caption` · `cut-silence` · `export` · `update` · `doctor` · `setup`. Every
command takes `--json`.

Contributions are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Changes: [CHANGELOG.md](CHANGELOG.md).

## Something not working?

The [guide](https://farukencoded.github.io/claude-video-studio/guide.html#help) has an answer for every message we know, with a search. Or say "check my video tools", or run `node <skill folder>/scripts/studio.mjs doctor --fresh`: it names what is missing and the
command that fixes it. More in [setup-and-keys.md](skills/video-studio/references/setup-and-keys.md).

## Uninstall

Delete `~/.claude/skills/video-studio` (plugin: `claude plugin uninstall video-studio@video-studio`). To remove settings,
keys and private tools as well, delete `~/.video-studio`.

## Also from this project

**[Website Studio](https://farukencoded.github.io/claude-website-studio/)**: the same idea for websites. Say what you need, get a finished site, and publish it. Its page shows
the same street by day. ([On GitHub](https://github.com/farukEncoded/claude-website-studio))

## Credits and licence

[MIT](LICENSE). HyperFrames, FFmpeg, Kokoro, Parakeet and whisper.cpp are separate projects under their own licences.
Free music in the built-in list is by [Kevin MacLeod](https://incompetech.com) (CC BY 4.0, credit required); other music and
photos come from [Openverse](https://openverse.org) and [Wikimedia Commons](https://commons.wikimedia.org), each with its
licence. Every project keeps a `CREDITS.md` with the lines you need for your post. The bread photo above is
["Bread loaf"](https://www.rawpixel.com/image/6028765/bread-loaf-free-public-domain-cc0-photo) from rawpixel (CC0). Ideas we
learned from other open tools are listed in [docs/tool-study.md](docs/tool-study.md).
