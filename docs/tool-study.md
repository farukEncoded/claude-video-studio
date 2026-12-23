# Study of 11 tools (2026-12-23)

What each tool really is, what we learned from it for `video-studio` and `website-studio`, and what to know before
installing it. Sources: each project's own repository (README, skill files, licence) and the GitHub API, read on
2026-12-23. Nothing was installed or run. Star counts are from that day.

No text or code from these projects is copied into ours. Ideas are credited here and in the READMEs.

## Design and website tools

| Tool | What it is | Licence | Worth knowing first |
|---|---|---|---|
| [Astryx](https://github.com/meta/astryx) (37k stars) | Meta's React 19 + StyleX design system: 150+ components, 7 themes, and a CLI written for agents (`npx @astryxdesign/cli init`) | MIT | Beta. React only: no use for a plain HTML site |
| [Hairline](https://github.com/lucasmarkes/hairline) (5k) | 33 isometric line drawings that react to the pointer. No dependencies, respects reduced motion, and a skill to draw new ones | MIT | Nothing notable |
| [Unslop](https://github.com/heydamir/unslop) (33k) | UI clean-up skill: audit, a short direction, nine ordered passes (spacing, colour, icons, copy, type, layout, details, visuals, motion), then a check | CC BY 4.0 | Several projects share the name; this is by far the closest match. Reuse needs credit |
| [Hallmark](https://github.com/Nutlope/hallmark) (72k) | Design skill for new pages: picks from 50 themes, builds one page, then lints a real render. Also `redesign` and `audit` | MIT | It proposes one design at a time; it does not show styles side by side |
| [21st.dev MCP](https://github.com/21st-dev/magic-mcp) (7k) | Finds ready-made React/shadcn components from a 12k+ library | ISC | Needs an account. Fetching component code is metered |
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (168k) | Design knowledge as searchable tables: 80 styles, 194 product palettes, 74 font pairs, 141 UX rules, 23 stacks | MIT | Needs Python 3 for its search |

## Agent and video tools

| Tool | What it is | Licence | Worth knowing first |
|---|---|---|---|
| [OpenMontage](https://github.com/OpenMontageInc/OpenMontage) (91k) | A full video system with 12 pipelines (explainer, cinematic, clips, dubbing, podcast, screen demo and more), Python + Node | AGPL-3.0 | The licence does not allow copying into an MIT project. Many features need paid providers |
| [Claude-Mem](https://github.com/thedotmack/claude-mem) (124k) | Remembers work between sessions: hooks on most events, a background worker, notes in `~/.claude-mem` | Apache-2.0 | Anonymous analytics are on by default and it updates itself. Overlaps with any project that already keeps shared notes |
| [Caveman](https://github.com/JuliusBrussee/caveman) (128k) | Very short answers, plus an optional local proxy that shrinks tool output | Apache-2.0 | By its own test (10 questions, one run) the default voice is 3% shorter than simply asking for concise answers; its bigger savings come from the proxy, which sits between you and Claude |
| [Humanizer](https://github.com/blader/humanizer) (84k) | Rewrites prose to remove 26 common AI-writing patterns while protecting facts and quotes | MIT | English prose |
| [Karpathy Skills](https://github.com/multica-ai/andrej-karpathy-skills) (243k) | Four working rules in one CLAUDE.md: think first, keep it simple, change only what was asked, define success | Says MIT, but no licence file | Based on a post by Andrej Karpathy, not written by him |

## What we took from them (in our own words and code)

| Idea | From | Where it lives |
|---|---|---|
| Show real options side by side and let the person choose | 21st.dev, Hallmark | `looks` in both skills |
| Start from what the visitor or viewer should do, then design | Hallmark | Website goals; video brief |
| Decide a direction from the product first, then fix in a fixed order; say so when something is already good | Unslop | Website improve flow |
| Never invent proof; leave a marked gap instead | Unslop, Hallmark, Humanizer | Truth rules and the `words` check in both skills |
| Check a real render at several widths, not just the code | Hallmark, Unslop | `site check`, `studio check` |
| Keep knowledge as data you can search, not one long prompt | UI/UX Pro Max | `presets/*.json` in both skills |
| Welcome in plain language: what works on this computer now, plus prompts to try | OpenMontage | `start` and `ideas` |
| Approve still pictures before a full render | OpenMontage | `looks`, `still`, `review` |
| Instructions written for the AI that installs it for someone | Claude-Mem | `INSTALL.md` in both repos |
| Short command output with exact paths and errors; honest numbers | Caveman | CLI output rules |
| Change only what was asked, with a check per step | Karpathy Skills | `set`, `undo` and the change flow |
| Small, accessible, pointer-aware line art as a detail | Hairline | Optional companion for website projects |
| Reuse a design system when the project already has one | Astryx | Website skill, "in an existing app" rules |

## Left out on purpose

- Background workers, hooks and telemetry: both skills run only when asked and send nothing about the person.
- Silent self-updates: both skills offer an update and wait for a yes.
- Anything that needs a paid account to work at all.
