# HyperFrames essentials (for changing templates and fixing check findings)

HyperFrames renders HTML + CSS + GSAP to MP4 frame by frame in headless Chrome. The studio's templates follow its
contract; if the HyperFrames agent skills are installed (`studio setup --with skills`), the `hyperframes` and
`hyperframes-cli` skills have the full reference. Run any HyperFrames command through `studio hf ...` so it gets
the right FFmpeg, Python, Whisper and key paths.

## The contract (what must stay true)

- Root `#root` has `data-composition-id="main"`, `data-start="0"`, `data-duration`, `data-width`, `data-height`.
- Every timed element has `class="clip"`, `data-start`, `data-duration`, `data-track-index`. Scenes are
  `<section id="s-<id>" class="scene clip">` wrapped in `<!-- vs:scene <id> -->` … `<!-- /vs:scene <id> -->`.
- The page builds one paused GSAP timeline and registers it: `window.__timelines["main"] = tl`. Time comes from the
  renderer seeking that timeline: no `setTimeout`, no CSS animations or transitions, no `Date.now()`, no random
  values without a fixed seed.
- Animate transforms and opacity (`x`, `y`, `scale`, `rotation`, `opacity`, `filter`). Never animate layout
  properties (`letterSpacing`, `width`, `top`, `fontSize`): check fails with `gsap_non_transform_motion`.
- Don't put a CSS `transform` on an element GSAP also transforms (wrap it instead).
- `<video>` and `<audio>` are direct children of a composition, never inside a timed `<section>`. A video with
  sound has `data-has-audio="true"`; a silent one has `muted`.
- Fonts: bundled names (Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Space Mono,
  IBM Plex Mono, JetBrains Mono, EB Garamond, Playfair Display, Source Code Pro, Noto Sans JP, Roboto, Open Sans,
  Lato, Poppins) work by name; any other font needs `@font-face` (`studio fonts` writes it).
- Variables: `data-composition-variables` on `<html>` declares them; elements read them with `data-var-text` /
  `data-var-src`; `render --batch rows.json` renders one video per row of values.

## Marker blocks `build` owns (don't edit inside them by hand)

| Marker | Filled with |
|---|---|
| `/* vs:size */` | `width/height` of html and body |
| `/* vs:fonts */` | `@font-face` rules for downloaded fonts |
| `<!-- vs:media -->` | background video + scrim |
| `<!-- vs:captions -->` | the captions sub-composition host (`compositions/captions.html`) |
| `<!-- vs:audio -->` | voice-over, music, sound effects |
| `<!-- vs:scene <id> -->` | one scene; removed/restored to match `project.json.scenes` |
| `/* vs:style-extra */` | free: your own CSS for this project |

Scene timing (`data-start`/`data-duration` on each `s-<id>` and the root) is rewritten on every `build`. To change
timing, edit `project.json` (`scenes[].duration` with `sync: "manual"`, or the voice script) and build again.

## Changing a project's look or layout

- Colours, fonts, case, radius, speed: `project.json.look` → `build`.
- Text: `project.json.copy` → `build`. The template shrinks text that overflows (`fit()`), but shorter is better.
- Custom CSS: put it inside `/* vs:style-extra */` (survives builds). Scope it with `#root[data-aspect="9:16"]` when it
  only applies to one size.
- New motion: add tweens in the template script inside the scene's block, starting at `scene.start`; keep every
  scene alive (something moves at least every 3 s, or mark a deliberate still with `data-hold`).
- A genuinely new layout: copy a scene block, give it a new id, add the id to `project.json.scenes`, add its
  timeline code; keep the safe zones (`platforms.md`).

## `studio check` findings and fixes

| Code | Meaning | Fix |
|---|---|---|
| `gsap_non_transform_motion` (error) | a tween animates a layout property | animate transforms/opacity per element instead |
| `video_missing_muted` (error) | video without `muted` or `data-has-audio` | add the right one |
| `first_frame_empty` | frame 0 shows only background | have the hook text/product visible at 0 s (settle, don't enter) |
| `dead_stretch` | nothing changes for > 3 s | add a slow drift, stagger entrances, or `data-hold` on a deliberate still |
| `line_unread` | a closing line is on screen < 2 s | lengthen the CTA scene (≥ 3 s) or bring the line in earlier |
| `panel_out_of_canvas` | an element sits outside the frame | real content: move it in; decoration: `data-layout-ignore` |
| contrast findings | text too close to its background | darken the scrim, change `ink`/`accentInk`, add a pill |
| `film_silent` | no audio at all | add voice/music, or accept for a silent template |
| `nested_structure_needs_subcomposition`, `timeline_track_too_dense`, `composition_file_too_large`, `duplicate_media_discovery_risk` | structure advice | expected for the inline templates (decision D-008); leave them |

## Useful HyperFrames commands (via `studio hf`)

```
studio hf snapshot <p> --review              # beats sheet, seams around cuts, phone-size check
studio hf snapshot <p> --at 0,2.5,9 --no-end # exact moments
studio hf snapshot <p> --describe "Is the logo readable in every frame?"   # needs GEMINI_API_KEY
studio hf preview                            # live preview server in the current folder (stop it when done)
studio hf transcribe <file> -d <p> --json    # word timestamps (Parakeet / whisper.cpp)
studio hf render <p> --start 3 --end 8 -o renders/part.mp4   # render a span
studio hf skills                             # install the HyperFrames agent skills
```

`check` runs leave a small HyperFrames helper idling for up to 5 minutes to make the next check faster; on
Windows it can keep a project folder "in use" until it exits.
