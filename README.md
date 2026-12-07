# Video Studio for Claude

Make and edit videos by chatting with Claude. Say what you need ("a 15-second Reels ad for my website"), answer a
few quick questions, and get finished MP4s sized for each platform, with voice-over and captions in 31 languages.
It also edits videos you already have: cut the pauses, add word-timed captions and your logo, resize for Reels,
Feed or YouTube.

Video Studio is an open-source agent skill (a `SKILL.md` folder Claude loads when it is relevant) built on
[HyperFrames](https://github.com/heygen-com/hyperframes) (HTML → video) and [FFmpeg](https://ffmpeg.org).
Everything renders on your own computer. It installs the tools it needs, and it only asks for an API key when
a feature needs one.

## What it does

- **Create:** ads, promos, intros, explainers, product demos and announcements. Give it a website, a script,
  notes, images, a logo or a whole folder; it writes the words with you, then voices, animates, checks and renders.
- **Free music:** no track? It finds free music and sound effects whose licences allow ads (CC0, public domain,
  CC BY via [Openverse](https://openverse.org): Jamendo, ccMixter, Freesound, Wikimedia), lets you pick and listen,
  downloads it into the project and keeps the credit line you need for the post.
- **Edit:** cut silences and pauses, add captions (transcribed locally), put your logo on, add music under a voice,
  add an intro or end card, and export for every platform at the right loudness.
- **Remember your defaults:** platform, language, voice, style, brand colours and logo, output folder. Change them
  in chat ("make Spanish my default language") or keep named presets per client.
- **Speak 31 languages:** English, Spanish, French, German, Italian, Portuguese, Dutch, Polish, Romanian, Swedish,
  Turkish, Russian, Ukrainian, Arabic, Persian, Urdu, Hebrew, Hindi, Marathi, Bengali, Tamil, Telugu, Indonesian,
  Malay, Filipino, Vietnamese, Thai, Japanese, Chinese, Korean and British English, with the right fonts and
  right-to-left layout where needed.
- **Platforms:** Reels, TikTok, Shorts, Stories, WhatsApp Status (9:16) · YouTube, website, X (16:9) ·
  Feed, LinkedIn (4:5) · square (1:1).

## Install

Pick one. All of them end the same way: open Claude Code and ask for a video.

**1. Claude Code plugin (recommended)**

In Claude Code:

```
/plugin marketplace add farukEncoded/claude-video-studio
/plugin install video-studio@video-studio
```

Or from a terminal:

```
claude plugin install video-studio --marketplace farukEncoded/claude-video-studio
```

The first time you use it, the skill checks your computer and offers to install the video tools (it shows the
plan and asks first).

**2. One-line installer (skill + video tools in one go)**

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.ps1 | iex
```

macOS / Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.sh | bash
```

This copies the skill into `~/.claude/skills/video-studio` and installs whatever is missing: Node.js 22+,
FFmpeg, HyperFrames and its headless Chrome. Options:

| Windows | macOS / Linux | What it does |
|---|---|---|
| `-PlanOnly` | `--plan` | Show what would be installed; change nothing |
| `-Full` | `--full` | Also install the free local AI voice (Kokoro) and local captions (Parakeet / whisper.cpp) |
| `-SkillOnly` | `--skill-only` | Copy the skill only; it offers the tools on first use |
| `-Target <dir>` | `--target <dir>` | Also install into another agent's skills folder |

To pass options on Windows: `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.ps1))) -Full`.
On macOS / Linux: `curl -fsSL .../install.sh | bash -s -- --full`.

**3. Ask Claude to do it**

Paste this into Claude Code:

> Install the video-studio skill from https://github.com/farukEncoded/claude-video-studio (use its installer for
> my system, show me the plan first), then check that the video tools are ready.

**4. Other agents**

```
npx skills add farukEncoded/claude-video-studio
```

The [skills CLI](https://github.com/vercel-labs/skills) puts it in the right folder for agents that read skills
(the skill is plain `SKILL.md` + scripts). Then ask your agent to
"set up video studio" to install the tools.

Use one install method per agent: the plugin and a copy in `~/.claude/skills` would both load.

## First run

Ask for anything video-related, or type `/video-studio`:

- "Make a 20-second Instagram ad for https://example.com"
- "Turn the photos in `D:\Shop\summer` into a promo with a Spanish voice-over"
- "Make a 5-second intro for my YouTube channel"
- "Add captions and my logo to `C:\Videos\interview.mp4`, and cut the long pauses"
- "Export this video for Reels, Feed and YouTube"
- "Change my defaults: TikTok, French, male voice, minimal style"

The skill checks your tools (`doctor`), loads your defaults, and asks only what is still missing, with a
recommended answer each time. A create session goes like this:

1. **What and where:** type of video, platforms, length, language.
2. **Context:** a website, script, notes, assets or a folder. It reads them and pulls out facts, brand colours,
   logo and images. It never invents prices, reviews or claims.
3. **Brief and words:** a short brief and a script for you to approve, with 2–3 hook options.
4. **Voice and music:** AI voice (local Kokoro, or Gemini / ElevenLabs with a key), your own recording, or none.
   Music is your own track, or free music it finds online for you to pick (licences that allow ads only).
5. **Build and check:** it builds the HyperFrames project, checks layout, contrast and timing, and looks at
   still frames before rendering.
6. **Render and export:** MP4s per platform at −14 LUFS, plus extra language or aspect versions if you want them.

## Languages and voices

| Voice | Languages | Needs |
|---|---|---|
| Kokoro (local, free) | English (US/UK), Spanish, French, Italian, Portuguese, Hindi, Japanese, Chinese | `--full` install or "install local voice" |
| Gemini TTS | all 31 | a Gemini API key (free tier) |
| ElevenLabs | all 31, exact word timing | an ElevenLabs API key (free tier) |
| Your own recording | any | a WAV/MP3/M4A file |

Captions work in every language: from the script's timing, or transcribed locally (Parakeet for 25 European
languages, whisper.cpp for the rest).

## API keys (optional)

Only some features need a key: Gemini or ElevenLabs voices, and AI review of video frames. When one is needed,
the skill says what it unlocks and where to get it, then opens a small private window on your screen where you
paste the key (hidden input). The key is checked and saved to `~/.video-studio/.env`. Keys never go into the
chat, the projects or this repo. You can also set `GEMINI_API_KEY` / `ELEVENLABS_API_KEY` in your environment.

## What gets installed, and where

| Tool | Why | When |
|---|---|---|
| Node.js 22+ | runs HyperFrames and the studio CLI | if missing (winget / Homebrew, else a checksum-verified private copy) |
| FFmpeg | encoding, cutting, loudness | core |
| HyperFrames + Chrome headless | renders HTML to video | core |
| Kokoro (Python venv) | free local AI voice | `--full` or on request |
| Parakeet / whisper.cpp | local speech-to-text for captions | `--full` or on request |

Your settings, keys and private tool copies live in `~/.video-studio/` (change it with `VIDEO_STUDIO_HOME`).
Videos go to `~/Videos/video-studio` unless you choose another folder.

## The studio CLI

The skill drives a zero-dependency Node script you can also run yourself:

```
node ~/.claude/skills/video-studio/scripts/studio.mjs help
```

| Command | What it does |
|---|---|
| `doctor` · `setup` | check and install tools |
| `keys status` · `keys set gemini` | API keys (typed in a private window) |
| `config show` · `config set <key> <value>` · `preset save/use` | defaults and presets |
| `new "<title>" --type ad --platform reels --lang en` | start a project |
| `context <url\|folder\|file>` | gather facts and assets |
| `music search "<mood>"` · `music get <id> --project <p>` | free music and sound effects, with credits |
| `tts` · `build` · `check` · `render` · `clone --lang es` | voice, build, check, render, translate |
| `probe` · `sheet` · `cut-silence` · `caption` · `export` | edit and deliver existing videos |

Every command takes `--json` for agents.

## Update and uninstall

- Plugin: `claude plugin update video-studio@video-studio`; remove with
  `claude plugin uninstall video-studio@video-studio`.
- Installer: run the one-liner again to update. To remove, delete `~/.claude/skills/video-studio`; delete
  `~/.video-studio` too if you want your settings, keys and private tool copies gone.

## Troubleshooting

Ask Claude "check my video tools", or run `node <skill folder>/scripts/studio.mjs doctor --fresh`. It names
each missing piece and the exact command that fixes it. More in
[`setup-and-keys.md`](skills/video-studio/references/setup-and-keys.md).

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Run the tests with
`node --test "tests/*.test.mjs"` (Node 22+, no video tools needed).

## License

[MIT](LICENSE). HyperFrames, FFmpeg, Kokoro, Parakeet and whisper.cpp are separate projects under their own
licences; music, fonts and footage you use keep theirs. Free tracks come with their licence and credit line in
the project's `CREDITS.md`; check them before publishing. Music search sends only your search words to
Openverse.
