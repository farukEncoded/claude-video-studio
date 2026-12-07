# Platforms, sizes and safe zones

Source of truth: `presets/platforms.json`. The first platform chosen is the master size the project is built at;
other platforms are made with `clone --platform` (native re-layout) or `export --reframe` (fast).

| Id | Platform | Aspect | Size | Good length (s) |
|---|---|---|---|---|
| `reels` | Instagram / Facebook Reels | 9:16 | 1080x1920 | 9–30 |
| `tiktok` | TikTok | 9:16 | 1080x1920 | 9–34 |
| `shorts` | YouTube Shorts | 9:16 | 1080x1920 | 15–60 |
| `stories` | Instagram / Facebook Stories | 9:16 | 1080x1920 | 6–15 |
| `whatsapp` | WhatsApp Status | 9:16 | 1080x1920 | 6–30 |
| `feed` | Instagram / Facebook feed | 4:5 | 1080x1350 | 10–30 |
| `linkedin` | LinkedIn feed | 4:5 | 1080x1350 | 15–30 |
| `square` | Square feed (any) | 1:1 | 1080x1080 | 10–30 |
| `youtube` | YouTube / website (landscape) | 16:9 | 1920x1080 | 15–90 |
| `website` | Website hero / landing page | 16:9 | 1920x1080 | 10–60 |
| `x` | X (Twitter) | 16:9 | 1920x1080 | 10–45 |

Platform limits and recommendations change; these are sensible defaults, not rules. If the person names a spec
from their ad manager, follow it (`export --name`, `--fps`, or a new entry in platforms.json).

## Safe zones (px, at the sizes above)

| Aspect | Top | Bottom | Left | Right | Why |
|---|---|---|---|---|---|
| 9:16 | 288 | 672 | 120 | 192 | Profile row and caption text at the bottom, buttons on the right, status bar on top |
| 4:5 | 108 | 140 | 108 | 108 | Feed crops and UI |
| 1:1 | 108 | 108 | 108 | 108 | |
| 16:9 | 108 | 108 | 192 | 192 | Player controls, title overlays |

The templates position text inside these (CSS per `#root[data-aspect]`), and captions sit above the 9:16 bottom
zone. When you add elements, keep text and faces inside the safe box; backgrounds and decoration can bleed.

## Delivery encode (`studio export`)

- Video: H.264 High, yuv420p, CRF 18, preset slow, the project fps (30 default), `+faststart`.
- Audio: AAC 160 kb/s, 48 kHz; loudness normalised in two passes to −14 LUFS integrated, −1 dBTP, LRA 9
  (the usual target for social and YouTube).
- Names: `<name>_<platform>_<WxH>.mp4` in `exports/`.
- Reframe: `crop` (default; `--focus-x/--focus-y` 0–1), `pad` (blurred background), `fit` (black bars).
- HDR or 10-bit sources are converted to SDR 8-bit.
