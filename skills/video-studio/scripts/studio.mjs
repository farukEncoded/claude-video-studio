#!/usr/bin/env node
// Video Studio CLI: the helper the video-studio skill drives. Zero dependencies, Node 22+.
// Run `node studio.mjs help` for commands. Every command the agent parses supports --json.

import { parseArgs, UserError, runLive } from './lib/util.mjs';

const SPEC = {
  booleans: ['json', 'yes', 'fresh', 'strict', 'dry-run', 'upgrade', 'here', 'stdin', 'window', 'force', 'capture', 'per-line', 'list-voices',
    'variants', 'no-build', 'no-check', 'no-fonts', 'fast', 'duplicate', 'retranscribe', 'sfx', 'help'],
  arrays: ['with', 'only', 'platform'],
};

const HELP = `Video Studio - make and edit videos with HyperFrames + FFmpeg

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
  new "<title>" [--type ad|promo|intro|explainer|demo|announcement] [--platform reels,feed]
      [--length 20] [--lang en] [--style bold] [--brief brief.json] [--out <dir>] [--preset <name>]
  context <url|folder|file|"notes"> ... --out <project>/context [--capture]
  tts --script SCRIPT.md --lang en [--provider auto|kokoro|gemini|elevenlabs] [--voice ID]
      [--gender female|male] [--tone "warm"] --out <project>/assets/audio/voice.wav
  music search "<mood, genre>" [--project <dir>] [--length 20] [--sfx] [--license free|credit|sharealike]
                                            Free music / sound effects that allow ads (Openverse)
  music get <id> --project <dir> [--start 4] [--as sfx --at 2.5]
                                            Download the pick, wire it into project.json, save CREDITS.md
  fonts "<Google font>" --project <dir>
  build <project>                           Apply project.json (timing, voice, captions, copy, look)
  check <project>                           HyperFrames lint + layout + contrast gate
  render <project> [--quality draft|looks|delivery] [--variants]
  clone <project> --lang es | --platform feed
  status <project>

Edit and deliver
  probe <file>                              Duration, size, fps, audio, HDR, aspect
  sheet <video> [--frames 24]               Contact sheet PNG to look at a video
  cut-silence <file> [--threshold -35] [--min-silence 0.45] [--pad 0.12] [--dry-run]
  caption <video> [--lang en] [--logo logo.png] [--transcript subs.srt] [--words 3]
                                            Word-timed captions (+ logo) over a video, transcribed locally
  caption <project> [--retranscribe]        Rebuild after fixing transcript.json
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
    case 'tts': case 'voice': return load('tts', 'cmdTts');
    case 'music': return load('music', 'cmdMusic');
    case 'fonts': case 'font': return load('fonts', 'cmdFonts');
    case 'probe': return load('media', 'cmdProbe');
    case 'sheet': return load('media', 'cmdSheet');
    case 'export': return load('media', 'cmdExport');
    case 'cut-silence': case 'cut': return load('media', 'cmdCutSilence');
    case 'caption': case 'captions': return load('edit', 'cmdCaption');
    default:
      throw new UserError(`Unknown command "${cmd}".`, 'Run: node studio.mjs help');
  }
}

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

