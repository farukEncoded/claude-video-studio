# Changing a video

People see the video and say "bigger headline", "not that yellow", "slower". Do the smallest thing that answers it,
show one picture, ask nothing you can see for yourself. Which video? The one from this conversation, else
`recent[0]` from `studio start --json`; name it so they can correct you.

## One call per wish

`studio set <p> key=value [key=value ...] --still --json` changes `project.json`, keeps an undo copy, rebuilds and
pictures the scene that changed (seconds, not a render). Look at the picture before you show it.

| They say | Do |
|---|---|
| "Change the headline to …" | `set <p> hookLine1="…"` (any field from `create-flow.md` §3; `set <p>` alone lists them) |
| "Another colour", "more like our red" | `set <p> accent=#C8102E` (background `bg`, text `ink`; letters follow by themselves when they would no longer be readable) |
| "Another look", "more elegant" | `looks <p>`, show the sheet, then `set <p> style=luxury` |
| "Different font" | `set <p> font="Poppins"` (any Google font) |
| "Too slow", "too hectic" | `set <p> pace=faster` · `pace=slower` · `pace=normal` |
| "The first part is too short" | `set <p> scene.hook=3.5` |
| "Drop the quote", "no offer scene" | `set <p> scene.proof=off` |
| "Add an offer" | `set <p> offerMain="2 FOR 1" offerSub="Until Sunday"` (the scene appears by itself) |
| "Make it 15 seconds" | without a voice: `set <p> length=15`; with a voice: shorten `SCRIPT.md`, then `voice <p>` |
| "Swap the photo", "use this logo" | `set <p> heroImage=<file>` · `logo=<file>` (copied into the project) |
| "Her head is cut off", "show more of the left side" | `set <p> heroFocus=top` · `proofFocus=left` · `heroFocus="50% 20%"` (from the left, from the top) |
| "Other music", "no music" | `music search …` then `music get …` · `set <p> music=<file>` · `set <p> music=off` |
| "Sounds are too much", "add sounds" | `set <p> sounds=off` · `sounds=on` |
| "Man's voice", "say it warmer" | `voice <p> --gender male` · `--tone "warm, calm"` |
| "She says the name wrong" | respell it in `SCRIPT.md` ("Nvidia" → "En-vidia"), then `voice <p>` |
| "No captions" | `set <p> captions=off` |
| Photo video: "text on photo 3", "photo 2 longer" | `set <p> photo3="Sunset, day two"` · `photo2.seconds=4` · `photo2.focus=top` · `photo2.fit=whole` (all of it) |
| "Go back", "it was better before" | `undo <p>` (again for the step before; `--list` shows them) |
| "Show me second 7" | `still <p> --at 7` · `--at hook,cta` |
| "Test two openings" | add `variants` (`create-flow.md` §6), then `render <p> --variants` |
| "The same in Spanish", "for the feed too" | `clone <p> --lang es` · `clone <p> --platform feed` |

Several wishes at once → one `set` call with several pairs. A wish that no key covers (a new shape, another
animation) → `hyperframes-essentials.md`: own CSS goes into `/* vs:style-extra */`, which every build keeps.

## Then

- `review` when words, timing or several scenes changed; a single colour or word only needs its still.
- Ask "Render it like this?" once, when they stop asking for changes. Nothing is rendered in between.
- A caption or cut in a video that was edited, not created: fix `transcript.json`, then `studio caption <p>`.
- The same wish for the third time in different videos ("always white text") → offer to keep it as a default.
