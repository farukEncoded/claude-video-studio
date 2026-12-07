# Setup, keys and troubleshooting

## What gets installed

| Tool | Why | Profile | How (`studio setup --yes`) |
|---|---|---|---|
| Node.js 22+ | runs HyperFrames and the studio CLI | bootstrap | `scripts/bootstrap.ps1` (winget, else a private copy in `~/.video-studio/node`) · `scripts/bootstrap.sh` (Homebrew on macOS, else a private copy). Checksums verified. |
| FFmpeg + ffprobe | encode, cut, loudness, probe | core | Windows winget `Gyan.FFmpeg`, macOS Homebrew, Linux apt/dnf/pacman (only with password-less sudo), else a static build into `~/.video-studio/ffmpeg` |
| HyperFrames CLI | HTML → MP4 renderer, checks, snapshots, TTS/ASR wrappers | core | `npm i -g hyperframes`, else into `~/.video-studio/npm-global` |
| Chrome headless | the render browser | core | `hyperframes browser ensure` (~150 MB) |
| Kokoro (Python venv) | free local AI voice | voice | Python 3.10+ (winget/brew if missing), venv in `~/.video-studio/venv`, `kokoro-onnx soundfile`, model warm-up (~350 MB) |
| Parakeet + whisper.cpp | local speech-to-text for captions | captions | `hyperframes models install parakeet` (~600 MB); whisper.cpp release (Windows), Homebrew (macOS), built on first use (Linux) |
| HyperFrames agent skills | deeper HyperFrames know-how for the agent | skills | `hyperframes skills` |

Profiles: `core` = ffmpeg, hyperframes, chrome · `full` = core + voice + captions + skills.
`--with voice,captions` adds steps, `--only captions` runs just those, `--upgrade` updates what is there.
Without `--yes`, `setup` only prints the plan (only missing items, with sizes): show it, ask, then run with `--yes`.

Where things live: `~/.video-studio/` (override with `VIDEO_STUDIO_HOME`): `config.json` (defaults, presets, tool
paths), `.env` (keys), `doctor.json` (12 h cache), `venv/`, `ffmpeg/`, `node/`, `npm-global/`.
Found tools are saved in `config.json → tools`; set one by hand with `studio config set-tool ffmpeg <path>`.

## Doctor

`studio doctor --json` → `ok`, `ready.core`, `ready.voice{kokoro,gemini,elevenlabs}`,
`ready.captions{parakeet,whisper,scriptTiming}`, `checks[{id,label,status,detail,fix}]`, `next[]` (fix commands).
`--fresh` re-checks (after installs); `--strict` exits 2 when core is missing (CI).

## Keys

| Key | Unlocks | Get it | Aliases read |
|---|---|---|---|
| `GEMINI_API_KEY` | Gemini TTS (25+ languages, very natural), `hf snapshot --describe` | https://aistudio.google.com/apikey (free tier) | `GOOGLE_API_KEY` |
| `ELEVENLABS_API_KEY` | premium voices, 30+ languages, exact word timing | https://elevenlabs.io/app/settings/api-keys (free tier) | `XI_API_KEY` |

Commands:

```
studio keys status --json                 # set or not, where from, what it unlocks, getUrl (never the value)
studio keys set gemini --wait 300 --json  # opens a private window; waits until saved (or 300 s)
studio keys check gemini --json           # live check against the provider
studio keys unset gemini
studio keys path                          # the .env file
```

How `set` behaves:
- From the agent (no terminal): opens a new terminal window on the person's desktop (Windows `cmd start`, macOS
  Terminal, Linux: the first of x-terminal-emulator, gnome-terminal, konsole, xfce4-terminal, kitty, alacritty,
  xterm). They paste the key (hidden), it is checked online and saved to `~/.video-studio/.env` (owner-only file).
  With `--wait`, the command returns `status: saved` (with `valid`), `cancelled`, `failed` (3 rejected tries) or
  `timeout` (window still open: run `keys check` later).
- No desktop (SSH, container, cloud session): `opened: false` and a `manual` list: they run
  `node <skill>/scripts/studio.mjs keys set gemini` in their own terminal, or add `GEMINI_API_KEY=...` to the
  `.env` file themselves.
- In a real terminal, `keys set gemini` prompts in place. `--stdin` reads the key from a pipe (CI).
- Lookup order when a key is used: process environment → `.env` in the current folder → `~/.video-studio/.env`.

Rules: never ask for a key in chat, never print or log one, never write one into a project, brief, preset or `.ai/`.
If a key appears in chat, don't repeat it; suggest they rotate it later and use the window to store it.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Node.js … is too old` | run `scripts/bootstrap.ps1` / `bootstrap.sh`, open a new terminal |
| `hyperframes` not found right after install | new PATH not loaded yet: `studio doctor --fresh` finds it through npm's global folder anyway |
| fnm / nvm / volta users | the CLI calls HyperFrames as `node <path>/hyperframes.mjs`, so version-manager shims don't matter |
| Render browser missing | `studio hf browser ensure --force` |
| Render is very slow | `--quality draft` while iterating; close other Chrome-heavy apps; 4K sources make caption projects slow (they are scaled to ≤1920 px) |
| Check passes but frames look wrong | look at `hf snapshot --review`; fonts not loaded → use bundled names or `studio fonts` |
| Kokoro install fails | needs Python 3.10–3.13 wheels for onnxruntime on some systems: install Python 3.12 and rerun `setup --with voice` |
| Gemini 429 / quota | free tier limits: the CLI retries and falls back across models; wait a minute or use `--per-line` less |
| Transcription fails | `setup --with captions --yes`; or `--engine whisper`; or import subtitles with `--transcript` |
| Windows says the project folder is in use | a HyperFrames check helper idles up to 5 min after `check`; wait, or end the `node … warmCheck.js` process |
| Linux: no FFmpeg via apt (sudo asks a password) | setup falls back to a static build; or run `sudo apt install ffmpeg` yourself |
| Corporate proxy | set `HTTPS_PROXY` for npm, pip and downloads before `setup` |
