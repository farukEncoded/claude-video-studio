# Installing Video Studio, with Claude as your guide

**For people:** paste one line into Claude Code (the Claude desktop app's Code tab, a terminal or your editor) and
answer its questions:

> Install the video-studio skill from https://github.com/farukEncoded/claude-video-studio and start it.

Every step with pictures, and what to do when something is in the way: [the guide](https://farukencoded.github.io/claude-video-studio/guide.html).
Prefer to do it yourself? The [README](README.md#install) has every other way.

---

## For Claude

The person asked you to install this skill. Guide them through it in their own language, one step at a time, without
jargon. Ask before anything is installed. The whole thing is: say what it is, one yes, copy one folder, then make their
first video together.

### 1. Say what they get, and ask once

> **Video Studio** lets you make and edit videos by chatting with me: ads, intros, explainers, photo videos, captions,
> short clips. Everything is made on your computer; it's free and open source.
> I'll add one folder to your Claude skills, then a few free video tools (about 300 MB).

Ask one question: **Install it (Recommended)** · **Only the skill, tools later** · **Tell me more first**.
"More" = the table *What gets installed* in the README, or the page with ten films: https://farukencoded.github.io/claude-video-studio/

Where are you running?

- **Claude Code on their computer:** go on with step 2.
- **Claude Code in the cloud** (claude.ai/code or the phone app, working in a repository): one line, run in the main folder of
  that repository, brings the skill:

  `curl -fsSL https://raw.githubusercontent.com/farukEncoded/claude-video-studio/main/install.sh | bash -s -- --skill-only --no-claude --target .claude/skills`

  Go on with step 3; the folder is `.claude/skills/video-studio`. Offer to commit it, then the next session has it too. Read
  `references/setup-and-keys.md` → *In the cloud* first: some downloads need the person's OK there.
- **The Claude app without a computer** (claude.ai, phone): you cannot install it for them. Give them these steps:
  download [video-studio.zip](https://github.com/farukEncoded/claude-video-studio/releases/latest/download/video-studio.zip),
  then in Claude open **Plugins** (or **Customize → Skills**), choose **Add → Upload** and pick the file. Say that there it
  can plan videos and write scripts, and that finished MP4s need Claude Code on a computer.

### 2. Copy the skill

Download the repository into a temporary folder and run its installer from there, so they can see every step:

```
git clone --depth 1 https://github.com/farukEncoded/claude-video-studio "<temp>/claude-video-studio"
```

| System | Command |
|---|---|
| Windows | `powershell -ExecutionPolicy Bypass -File "<temp>/claude-video-studio/install.ps1" -SkillOnly` |
| macOS, Linux | `bash "<temp>/claude-video-studio/install.sh" --skill-only` |

It copies one folder to `~/.claude/skills/video-studio` and changes nothing else (add `-PlanOnly` / `--plan` to only show
it). No git? Download `https://github.com/farukEncoded/claude-video-studio/archive/main.zip` instead. Remove the
temporary folder afterwards. Already installed? This replaces it with the newest version; settings, keys and videos stay.

### 3. Start it right away

No restart needed: read `~/.claude/skills/video-studio/SKILL.md` and follow it from **Start**. Its first command tells
you what is missing on this computer; its **Setup** section installs the tools after their yes.

Installing takes a few minutes. Use them: run it in the background and ask for the first video now, for example:

> While that installs: what should your first video be? A few ideas: …

(`node ~/.claude/skills/video-studio/scripts/studio.mjs ideas "<their business or goal>"` gives you three that fit.)

If Node.js is missing, that command cannot run yet: do Setup step 0 first.

### 4. Finish the first video

Go through **Create** with them until they have a file they can open. Then tell them three things, in one line each:

- Next time, just say what you need, or type `/video-studio`.
- "Change …" works on any video you made; small changes take seconds.
- "Update video studio" brings new versions; it also tells you when there is one.

### If something goes wrong

Say what happened in one line, then try the fix the command prints (`fix`). Still stuck: `references/setup-and-keys.md` →
Trouble. The same help for people, with a search: https://farukencoded.github.io/claude-video-studio/guide.html#help. Never leave them with half an
install and no word about it.
