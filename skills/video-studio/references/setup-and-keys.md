# Setup, updates, keys and trouble

## What gets installed

| Tool | Why | With | How |
|---|---|---|---|
| Node.js 22+ | runs everything | first step | `scripts/bootstrap.ps1` · `scripts/bootstrap.sh`: a private copy in the skill's own folder (no password, checksum verified); winget or Homebrew only if that fails |
| FFmpeg | cutting, sound, export | core | winget · Homebrew · apt/dnf/pacman (only without a password prompt), else a private copy; Macs without Homebrew get a signed build |
| HyperFrames + Chrome headless | turns the design into video | core | the version the templates were tested with, as a private copy. One that is already installed and works is used as it is, never changed |
| Kokoro | free AI voice, offline | `--with voice` | Python 3.10+ in a private folder, voice model about 350 MB |
| Parakeet, whisper.cpp | hears speech for captions and clips | `--with captions` | about 600 MB |
| HyperFrames skills | deeper know-how for the agent | `--with skills` | `hyperframes skills` |

`studio setup --json` shows the plan (only what is missing); `--yes` runs it. Profiles: `core`, `full` (all).
`--only captions` runs one step, `--upgrade` renews it. Everything lives in `~/.video-studio/`
(`VIDEO_STUDIO_HOME` moves it): settings, keys, private tools. A tool in an unusual place:
`studio config set-tool ffmpeg <path>`.

`studio doctor --fresh` lists every tool with its state and the exact fix.

## Installing and updating the skill

| Installed as | Update | Notes |
|---|---|---|
| Copied folder (`~/.claude/skills/video-studio`) | `studio update --yes` | Keeps the old version: `studio update --undo --yes` |
| Claude Code plugin | `studio update --yes` runs `claude plugin update` | Then `/reload-plugins` or a new session |
| skills CLI (`npx skills`) | `studio update --yes` runs it | |
| Git clone | `studio update --yes` runs `git pull` | Stops if there are own changes |
| Claude app (uploaded ZIP) | by hand: download `video-studio.zip` from the latest release and upload it again | |

`studio update` alone only shows what is new. The check runs at most once a day, asks GitHub for the version number and
sends nothing about the person. Off: `studio config set updates off`.

## Where it works

| Place | Works | Notes |
|---|---|---|
| Claude Code on a computer (desktop app, terminal, IDE) | everything | Windows, macOS, Linux |
| Claude Code in the cloud (claude.ai/code, phone) | everything, once the person allows a few addresses | See **In the cloud** below |
| Claude app / claude.ai chat | words, plans, scripts; rendering not tested | Say so before starting: for finished MP4s they need Claude Code on a computer |

No screen for the key window (SSH): `keys set` returns a `manual` command.

## In the cloud

`start` returns `cloud` when the session runs on one of Claude's computers instead of theirs. What is different there:

- **How the skill gets there:** in the repository, in `.claude/skills/` (`INSTALL.md` has the one line for it); or once for
  all cloud sessions, when the person uploads `video-studio.zip` to their skills on claude.ai. The skills folder of their
  own computer does not come along.
- **The computer is taken away afterwards.** New projects go into `videos/` of the repository. When a video is done, send
  the MP4 with your app's tool and offer to commit and push the project folder. Working files stay out by themselves.
- **Tools:** Node.js and Chrome are there, `studio setup --yes` gets the rest in about a minute. Each new session starts without
  them. To have them ready every time, the person puts this line into the **Setup script** of the environment:
  `curl -fsSL https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.sh | bash || true`
- **Blocked addresses:** usually only sites for developers can be reached. The error names the address. Say in one line what
  it is for and offer to propose the change for this session's environment; they only accept a card. By hand: menu ⋯ next to
  the title of the session → **Edit environment** → **Network access** → **Limited** → **Allowed domains**, one per line.
  It works about a minute later. Propose a whole row at once:

| For | Allow |
|---|---|
| the built-in music list | `incompetech.com` |
| more music and sounds | `api.openverse.org` `*.jamendo.com` `ccmixter.org` `*.freesound.org` `*.wikimedia.org` |
| free photos | `api.openverse.org` `*.wikimedia.org` `images.rawpixel.com` `cdn.stocksnap.io` |
| hearing speech: captions, clips, a recorded voice | `huggingface.co` `*.hf.co` |
| ElevenLabs voices | `api.elevenlabs.io` |
| their website as material | its own address |

- **Works without any of them:** every design with its fonts, the free voice, Gemini voices, soft sounds, photos and music
  from the repository, captions from a subtitle file (`--transcript`).
- **Keys:** there is no screen for the key window. The person writes `GEMINI_API_KEY=…` under **Environment variables** of the
  environment and starts a new session. Whoever uses that environment can read it, so only in one of their own.

Tried on a stand-in with the same system and the same blocked addresses, not yet in a live session. If something else is in
the way there, say so plainly and use what works.

## Keys

| Key | Unlocks | Get it | Also read |
|---|---|---|---|
| `GEMINI_API_KEY` | natural voice in every language of `languages.md` | https://aistudio.google.com/apikey (free tier) | `GOOGLE_API_KEY` |
| `ELEVENLABS_API_KEY` | premium voices, exact word timing | https://elevenlabs.io/app/settings/api-keys (free tier) | `XI_API_KEY` |

```
studio keys status --json                 # set or not, what it unlocks, getUrl; never the value
studio keys set gemini --wait 300 --json  # private window on their screen; waits until it is saved
studio keys check gemini --json           # asks the provider whether it works
studio keys unset gemini · studio keys path
```

`set` ends with `saved` (and `valid`), `cancelled`, `failed` (refused three times) or `timeout` (the window is still
open: `keys check` later). Saved to `~/.video-studio/.env`, readable only by them. The process environment and a `.env`
in the current folder come first.

Never ask for a key in chat, never print one, never write one into a project, brief, preset or log. If one lands in
chat, don't repeat it; suggest replacing it, and use the window.

## Trouble

The same help for people, with every message and a search: https://farukencoded.github.io/claude-video-studio/guide.html#help

| What they see | Do |
|---|---|
| "Node.js is too old" | `scripts/bootstrap.ps1` / `bootstrap.sh` |
| "node" is unknown right after installing it | programs that were open keep the old search path: write the full path the script printed instead of `node`; after a restart of the app plain `node` works |
| HyperFrames "needs Node.js 22.19" | an installed 0.10+ with an older Node: `studio setup --yes` adds the tested version as a private copy |
| Browser missing | `studio setup --only chrome --yes`: gets the small one for rendering, or uses the installed Chrome when that cannot be downloaded |
| Rendering is slow | `--quality draft` while trying; close other browsers; 4K footage is scaled to 1920 px for captions |
| Kokoro does not install | needs Python 3.10–3.13: install 3.12, then `studio setup --with voice --yes` |
| Gemini "429" or quota | free-tier limit; it retries and changes model by itself. Wait a minute |
| Speech not recognised | `studio setup --with captions --yes`, or `--engine whisper`, or give subtitles with `--transcript` |
| Music or photo search says the limit is reached | Openverse's daily limit without an account; the built-in music list still works |
| Windows: "the folder is in use" | a check helper waits up to 5 minutes for the next check; it ends by itself |
| Linux: FFmpeg asks for a password | a private copy is used instead, or `sudo apt install ffmpeg` |
| Company proxy | `HTTPS_PROXY` is used by itself with Node.js 22.21 or 24.5 and newer. An older one cannot: `scripts/bootstrap.ps1` / `bootstrap.sh` gets a private copy, and every command then finds it |
| "The network settings here do not allow …" | In the cloud: **In the cloud** above. In a company: whoever looks after the network |
| Something in the skill itself is broken | `studio update --fresh --yes`, then `studio start --fresh` |
