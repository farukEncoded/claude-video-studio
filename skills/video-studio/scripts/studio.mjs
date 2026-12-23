#!/usr/bin/env node
// Video Studio CLI: the helper the video-studio skill drives. Zero dependencies, Node 22+.
// Run `node studio.mjs help` for commands. Every command the agent parses supports --json.

import { spawnSync } from 'node:child_process';
import { parseArgs, UserError, runLive, nearest, restart } from './lib/util.mjs';

const SPEC = {
  booleans: ['json', 'yes', 'more', 'fresh', 'strict', 'dry-run', 'upgrade', 'here', 'stdin', 'window', 'force', 'capture', 'per-line', 'list-voices',
    'variants', 'no-build', 'no-check', 'no-fonts', 'fast', 'duplicate', 'retranscribe', 'sfx', 'help',
    'check', 'undo', 'welcome', 'still', 'list', 'all', 'exact', 'any', 'sheet', 'retime', 'keep-pauses', 'replace'],
  arrays: ['with', 'only', 'platform', 'range', 'names'],
};

const HELP = `Video Studio - make and edit videos with HyperFrames + FFmpeg

Start
  start [--for "<business or goal>"]        Everything for a new session: ready or not, defaults, update, ideas
  ideas ["<business or goal>"] [--all]      What people make, with prompts to copy
  update [--yes] [--fresh] [--skip] [--later 7] [--undo]
                                            New version of this skill (without --yes: only shows what is new)
  version

Setup
  doctor [--fresh] [--json]                 What is installed, what is missing, how to fix it
  setup [--yes] [--profile core|full] [--with voice,captions,skills] [--only ...]
                                            Install tools (without --yes: show the plan only)
  keys status|set <name> [--wait 300]|check <name>|unset <name>|path
                                            API keys (gemini, elevenlabs), typed in a private window
  config show|get <key>|set <key> <value>|reset [key]|path|set-tool <tool> <path>
                                            Your default preset (language, platform, style...)
  preset list|show <n>|save <n> [k=v ...] [--from brief.json]|use <n>|delete <n>

Create
  new "<title>" [--type ad|promo|intro|explainer|demo|announcement|montage] [--platform reels,feed]
      [--length 20] [--lang en] [--style bold] [--brief brief.json] [--out <dir>] [--preset <name>]
      montage: --photos <folder> [--move still|gentle|lively] [--transition fade|slide|wipe]
  context <url|folder|file|"notes"> ... --out <project>/context [--capture]
  voice <project> [--gender female|male] [--tone "warm"] [--provider auto|kokoro|gemini|elevenlabs] [--voice ID]
                                            Speak SCRIPT.md and wire it in (scenes and captions follow the voice)
  voice <project> --file <recording>        The person's own voice: pauses cut, matched with the script line by line
  tts --text "..." --lang en --out test.wav | --script SCRIPT.md --out voice.wav | --list-voices
                                            Only the sound, for a quick test
  music search "<mood, genre>" [--project <dir>] [--length 20] [--more] [--sfx] [--license free|credit|sharealike]
                                            Free music / sound effects that allow ads (Openverse)
  music get <id> --project <dir> [--start 4] [--as sfx --at 2.5]   (own-whoosh, own-pop, own-hit… are made on this computer)
                                            Download the pick, wire it into project.json, save CREDITS.md
  photos search "<what it shows>" [--project <dir>] [--shape tall|wide|square] [--count 8] [--any]
                                            Free photos that allow ads, numbered on one picture sheet
  photos get <id> --project <dir> [--as hero|proof|photo]
  fonts "<Google font>" --project <dir>
  build <project>                           Apply project.json (timing, voice, captions, copy, look)
  review <project>                          Before rendering: words, layout check and a picture of every scene
  check <project>                           Only the layout check (HyperFrames lint, layout, contrast)
  render <project> [--quality draft|looks|delivery] [--variants]
  clone <project> --lang es | --platform feed
  status <project>

Change (no full render needed)
  set <project> key=value ... [--still]     Change words, colours, style, timing; --still shows the changed frame
                                            e.g. hookLine1="Fresh at 7" accent=#E4572E style=luxury scene.hook=3 heroFocus=top
  undo <project> [--list]                   Take back the last change
  still <project> [--at hook,cta | 3.2]     Pictures of exact moments
  looks <project> [--styles bold,luxury]    The same frames in 3 looks on one sheet
  words <project>                           Placeholders, long lines, worn-out phrases, numbers without a source

Edit and deliver
  probe <file>                              Duration, size, fps, audio, HDR, aspect
  sheet <video> [--frames 24]               Contact sheet PNG to look at a video
  cut-silence <file> [--threshold -35] [--min-silence 0.45] [--pad 0.12] [--dry-run]
  caption <video> [--lang en] [--logo logo.png] [--transcript subs.srt] [--words 3]
                                            Word-timed captions (+ logo) over a video, transcribed locally
  caption <project> [--retranscribe]        Rebuild after fixing transcript.json
  transcript <video> [--lang en]            What is said, with times (to pick the best moments)
  clip <video> --range 12-34.5 [--range 1:05-1:32] [--platform reels] [--names a,b]
  join <a.mp4> <b.mp4> ... [--out x.mp4] [--platform reels] [--fade 0.4] [--reframe pad|crop|fit]
  mix <video> --music <file> [--volume 0.3] [--start 4] [--replace]
                                            Music under a video; it gets quieter by itself while someone speaks
  export <video> --platform reels,feed,youtube [--reframe crop|pad|fit] [--name NAME]

Run tools with the right paths and keys
  hf <hyperframes args...>                  e.g. hf preview, hf snapshot --at 1,3, hf transcribe a.wav
  ffmpeg <args...> | ffprobe <args...>
`;

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { process.stdout.write(HELP); return; }

  // Pass-through commands keep their arguments untouched.
  if (cmd === 'hf' || cmd === 'hyperframes' || cmd === 'ffmpeg' || cmd === 'ffprobe') {
    const tools = await import('./lib/tools.mjs');
    if (cmd === 'hf' || cmd === 'hyperframes') {
      const r = await tools.hyperframes(rest, { live: true, cwd: process.cwd(), stdio: 'inherit' });
      process.exitCode = r.code; return;
    }
    const { ffmpeg, ffprobe } = tools.requireFfmpeg();
    process.exitCode = await runLive(cmd === 'ffmpeg' ? ffmpeg : ffprobe, rest, { env: tools.toolEnv(), stdio: 'inherit' });
    return;
  }

  const args = parseArgs(rest, SPEC);
  const load = async (mod, fn) => (await import(`./lib/${mod}.mjs`))[fn](args);
  switch (cmd) {
    case 'start': case 'welcome': return load('start', 'cmdStart');
    case 'ideas': return load('start', 'cmdIdeas');
    case 'update': return load('update', 'cmdUpdate');
    case 'version': case '--version': case '-v': return load('update', 'cmdVersion');
    case 'set': return load('revise', 'cmdSet');
    case 'undo': return load('revise', 'cmdUndo');
    case 'still': case 'stills': return load('revise', 'cmdStill');
    case 'looks': return load('revise', 'cmdLooks');
    case 'words': return load('words', 'cmdWords');
    case 'transcript': return load('clips', 'cmdTranscript');
    case 'clip': return load('clips', 'cmdClip');
    case 'join': return load('clips', 'cmdJoin');
    case 'mix': return load('clips', 'cmdMix');
    case 'doctor': return load('doctor', 'cmdDoctor');
    case 'setup': return load('setup', 'cmdSetup');
    case 'keys': case 'key': return load('keys', 'cmdKeys');
    case 'config': return load('config', 'cmdConfig');
    case 'preset': case 'presets': return load('config', 'cmdPreset');
    case 'new': case 'create': return load('project', 'cmdNew');
    case 'build': return load('project', 'cmdBuild');
    case 'check': return load('project', 'cmdCheck');
    case 'render': return load('project', 'cmdRender');
    case 'clone': return load('project', 'cmdClone');
    case 'status': return load('project', 'cmdStatus');
    case 'context': return load('context', 'cmdContext');
    case 'tts': return load('tts', 'cmdTts');
    case 'voice': return load('voice', 'cmdVoice');
    case 'review': return load('revise', 'cmdReview');
    case 'music': return load('music', 'cmdMusic');
    case 'photos': case 'photo': case 'images': return load('photos', 'cmdPhotos');
    case 'fonts': case 'font': return load('fonts', 'cmdFonts');
    case 'probe': return load('media', 'cmdProbe');
    case 'sheet': return load('media', 'cmdSheet');
    case 'export': return load('media', 'cmdExport');
    case 'cut-silence': case 'cut': return load('media', 'cmdCutSilence');
    case 'caption': case 'captions': return load('edit', 'cmdCaption');
    default: {
      const near = nearest(cmd, ['start', 'ideas', 'update', 'version', 'doctor', 'setup', 'keys', 'config', 'preset', 'new', 'context', 'voice', 'tts', 'review', 'music', 'photos', 'fonts', 'build', 'check', 'render', 'clone', 'status', 'set', 'undo', 'still', 'looks', 'words', 'probe', 'sheet', 'cut-silence', 'caption', 'transcript', 'clip', 'join', 'mix', 'export', 'hf', 'ffmpeg', 'ffprobe']);
      throw new UserError(`Unknown command "${cmd}".`, near.length ? `Did you mean: ${near.join(', ')}? All commands: node studio.mjs help` : 'Run: node studio.mjs help');
    }
  }
}

// Behind a proxy, or when this Node.js is too old and a newer one is here, the same command starts once more (`hf` may keep running, so it stays one process where it can).
const again = restart();
if (again && (process.argv[2] !== 'hf' || again.node !== process.execPath)) process.exit(spawnSync(again.node, process.argv.slice(1), { stdio: 'inherit', env: again.env, windowsHide: true }).status ?? 1);

main(process.argv.slice(2)).catch((e) => {
  const json = process.argv.includes('--json');
  if (e instanceof UserError) {
    if (json) process.stdout.write(JSON.stringify({ ok: false, error: e.message, fix: e.fix || null }, null, 2) + '\n');
    else process.stderr.write(`\nError: ${e.message}\n${e.fix ? `Fix: ${e.fix}\n` : ''}`);
    process.exitCode = 1;
  } else {
    if (json) process.stdout.write(JSON.stringify({ ok: false, error: String(e?.message || e), stack: String(e?.stack || '').split('\n').slice(0, 4) }, null, 2) + '\n');
    else process.stderr.write(`\nUnexpected error: ${e?.stack || e}\nPlease report it with the command you ran: https://github.com/farukEncoded/claude-video-studio/issues\n`);
    process.exitCode = 1;
  }
});

