// Readiness check: what is installed, what each missing piece unlocks, and the one command that fixes it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { studioHome, readJson, writeJson, printResult, versionAtLeast, isDir, IS_WIN, IS_MAC } from './util.mjs';
import {
  findFfmpeg, findFfprobe, toolVersion, npmCommand, findHyperframes, findPython, findWhisper, hyperframes, toolEnv, rendersWith, voiceFiles,
} from './tools.mjs';
import { keyStatus } from './env.mjs';

const CACHE_HOURS = 12;
const cacheFile = () => path.join(studioHome(), 'doctor.json');

export function hyperframesSkillsInstalled() {
  const home = os.homedir();
  const dirs = [
    path.join(home, '.claude', 'skills', 'hyperframes'),
    path.join(home, '.agents', 'skills', 'hyperframes'),
    path.join(home, '.codex', 'skills', 'hyperframes'),
  ];
  if (dirs.some(isDir)) return true;
  const pluginRoot = path.join(home, '.claude', 'plugins');
  try {
    const stack = [[pluginRoot, 0]];
    while (stack.length) {
      const [d, depth] = stack.pop();
      if (depth > 5) continue;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (!e.isDirectory()) continue;
        if (e.name === 'hyperframes' && isDir(path.join(d, e.name)) && fs.existsSync(path.join(d, e.name, 'SKILL.md'))) return true;
        stack.push([path.join(d, e.name), depth + 1]);
      }
    }
  } catch { /* no plugins */ }
  return false;
}

export async function runDoctor() {
  const checks = [];
  const add = (c) => checks.push(c);

  // Node
  const nodeOk = versionAtLeast(process.versions.node, '22.0.0');
  add({ id: 'node', label: 'Node.js 22+', level: 'core', status: nodeOk ? 'ok' : 'missing', detail: `v${process.versions.node}`,
    fix: nodeOk ? null : 'Run the bootstrap: scripts/bootstrap.ps1 (Windows) or scripts/bootstrap.sh (macOS/Linux)' });

  const npm = npmCommand('npm');
  add({ id: 'npm', label: 'npm', level: 'core', status: npm ? 'ok' : 'missing', detail: npm ? 'found' : 'not found',
    fix: npm ? null : 'Reinstall Node.js 22 LTS from https://nodejs.org (npm ships with it)' });

  // FFmpeg
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfprobe(ffmpeg);
  const ffv = toolVersion(ffmpeg);
  const ffOld = ffv && !versionAtLeast(ffv.replace(/[^0-9.].*$/, ''), '6');
  add({ id: 'ffmpeg', label: 'FFmpeg', level: 'core', status: ffmpeg ? (ffOld ? 'warn' : 'ok') : 'missing',
    detail: ffmpeg ? `${ffv || '?'} at ${ffmpeg}` : 'not found', fix: ffmpeg ? (ffOld ? 'FFmpeg 6+ is recommended: studio.mjs setup --yes' : null) : 'studio.mjs setup --yes' });
  add({ id: 'ffprobe', label: 'FFprobe', level: 'core', status: ffprobe ? 'ok' : 'missing', detail: ffprobe || 'not found', fix: ffprobe ? null : 'studio.mjs setup --yes' });

  // HyperFrames
  const hf = findHyperframes({ allowNpx: false });
  let hfVersion = null; let hfBroken = null;
  let chrome = { status: 'missing', detail: 'HyperFrames not installed' };
  let parakeet = false;
  if (hf) {
    const env = toolEnv();
    const v = await hyperframes(['--version'], { env, timeout: 60000 });
    hfVersion = (v.stdout.match(/\d+\.\d+\.\d+/) || [null])[0];
    if (v.code !== 0) hfBroken = (v.stderr || v.stdout).trim().split(/\r?\n/)[0].slice(0, 200) || 'does not start';
    const b = await hyperframes(['browser', 'path'], { env, timeout: 60000 });
    const p = (b.stdout || '').trim().split(/\r?\n/).pop();
    chrome = b.code === 0 && p && fs.existsSync(p) && rendersWith(p, env) ? { status: 'ok', detail: p } : { status: 'missing', detail: 'render browser not downloaded yet' };
    const m = await hyperframes(['models', 'list'], { env, timeout: 60000 });
    parakeet = /parakeet\S*\s+installed/i.test(m.stdout);
  }
  const npxOnly = !hf && npm;
  add({ id: 'hyperframes', label: 'HyperFrames CLI', level: 'core', status: hfBroken ? 'missing' : hf ? 'ok' : npxOnly ? 'warn' : 'missing',
    detail: hfBroken ? hfBroken : hf ? `${hfVersion || '?'} (${hf.mode})` : npxOnly ? 'not installed; would run through npx (slow first run)' : 'not installed',
    fix: hfBroken ? 'studio.mjs setup --only hyperframes,chrome --upgrade --yes' : hf ? null : 'studio.mjs setup --yes' });
  add({ id: 'chrome', label: 'Render browser (Chrome headless)', level: 'core', status: chrome.status, detail: chrome.detail,
    fix: chrome.status === 'ok' ? null : 'studio.mjs setup --yes' });

  // Optional: voice
  const py = findPython({ needKokoro: true }) || findPython();
  const speaks = Boolean(py?.kokoro && voiceFiles());
  add({ id: 'kokoro', label: 'Free local AI voice (Kokoro)', level: 'optional', status: speaks ? 'ok' : 'missing',
    detail: speaks ? `Python ${py.version} at ${py.path}` : py?.kokoro ? 'the voice itself is not downloaded yet' : py ? `Python ${py.version} found, Kokoro not installed` : 'Python 3.10+ not found',
    unlocks: 'Free offline voice-overs in English, Spanish, French, Italian, Portuguese, Hindi, Japanese, Chinese',
    fix: speaks ? null : 'studio.mjs setup --with voice --yes' });

  // Optional: captions
  const whisper = findWhisper();
  add({ id: 'parakeet', label: 'Local captions, 25 European languages (Parakeet)', level: 'optional', status: parakeet ? 'ok' : 'missing',
    detail: parakeet ? 'installed' : 'not installed', unlocks: 'Fast, accurate word-timed captions from recorded speech',
    fix: parakeet ? null : 'studio.mjs setup --with captions --yes' });
  add({ id: 'whisper', label: 'Local captions, 99 languages (whisper.cpp)', level: 'optional',
    status: whisper ? 'ok' : (IS_WIN ? 'missing' : 'warn'),
    detail: whisper || (IS_WIN ? 'not installed' : (IS_MAC ? 'not installed (brew install whisper-cpp)' : 'builds on first use (needs git, cmake, a C++ compiler)')),
    unlocks: 'Captions for recorded speech in Hindi, Bengali, Arabic, Japanese and most other languages',
    fix: whisper ? null : 'studio.mjs setup --with captions --yes' });

  // Optional: skills, keys
  const skills = hyperframesSkillsInstalled();
  add({ id: 'hf-skills', label: 'HyperFrames agent skills', level: 'optional', status: skills ? 'ok' : 'missing',
    detail: skills ? 'installed' : 'not installed', unlocks: 'Deeper motion design, 450+ ready-made blocks, media tools',
    fix: skills ? null : 'studio.mjs setup --with skills --yes' });
  for (const k of keyStatus()) {
    add({ id: `key-${k.id}`, label: `${k.label} API key`, level: 'optional', status: k.set ? 'ok' : 'missing',
      detail: k.set ? `set (${k.source})` : 'not set', unlocks: k.unlocks, fix: k.set ? null : `studio.mjs keys set ${k.name}` });
  }

  // Disk
  let freeGb = null;
  try { const s = fs.statfsSync(os.homedir()); freeGb = Math.round((s.bavail * s.bsize) / 1e9 * 10) / 10; } catch { /* old node */ }
  if (freeGb !== null) add({ id: 'disk', label: 'Free disk space', level: 'core', status: freeGb >= 5 ? 'ok' : 'warn', detail: `${freeGb} GB`, fix: freeGb >= 5 ? null : 'Free up space: renders need a few GB' });

  const st = (id) => checks.find((c) => c.id === id)?.status;
  const coreOk = checks.filter((c) => c.level === 'core').every((c) => c.status !== 'missing');
  const ready = {
    core: coreOk,
    voice: { kokoro: st('kokoro') === 'ok', gemini: st('key-gemini') === 'ok', elevenlabs: st('key-elevenlabs') === 'ok' },
    captions: { parakeet: st('parakeet') === 'ok', whisper: st('whisper') === 'ok', scriptTiming: true },
    skills: st('hf-skills') === 'ok',
  };
  ready.anyVoice = ready.voice.kokoro || ready.voice.gemini || ready.voice.elevenlabs;
  const next = [...new Set(checks.filter((c) => c.level === 'core' && c.status === 'missing' && c.fix).map((c) => c.fix))];
  return {
    ok: coreOk,
    platform: `${process.platform}-${process.arch}`,
    os: `${os.type()} ${os.release()}`,
    studioHome: studioHome(),
    ready,
    checks,
    next,
    checkedAt: new Date().toISOString(),
  };
}

function human(r) {
  const icon = { ok: '[ok]', warn: '[!!]', missing: '[--]' };
  const lines = [`Video Studio doctor  (${r.platform}${r.cached ? ', cached' : ''})`, ''];
  for (const level of ['core', 'optional']) {
    lines.push(level === 'core' ? 'Required to make videos:' : 'Optional extras:');
    for (const c of r.checks.filter((x) => x.level === level)) {
      lines.push(`  ${icon[c.status]} ${c.label.padEnd(46)} ${c.detail}`);
      if (c.status !== 'ok' && c.fix) lines.push(`        fix: ${c.fix}${c.unlocks ? `   (unlocks: ${c.unlocks})` : ''}`);
    }
    lines.push('');
  }
  lines.push(r.ok ? 'READY: you can create and render videos.' : `NOT READY. Next: ${r.next.join('  |  ')}`);
  return lines.join('\n');
}

/** The report, from the 12-hour cache when it was all fine. */
export async function doctorReport({ fresh = false } = {}) {
  if (!fresh) {
    const cached = readJson(cacheFile(), null);
    if (cached && cached.ok && Date.now() - Date.parse(cached.checkedAt) < CACHE_HOURS * 3600e3 && cached.studioHome === studioHome()) return { ...cached, cached: true };
  }
  const r = await runDoctor();
  try { writeJson(cacheFile(), r); } catch { /* read-only home: fine */ }
  return r;
}

export async function cmdDoctor(args) {
  const r = await doctorReport({ fresh: args.fresh });
  printResult(r, args.json, human);
  if (args.strict && !r.ok) process.exitCode = 2;
}

export function clearDoctorCache() { try { fs.unlinkSync(cacheFile()); } catch { /* none */ } }

export const _test = { human, IS_WIN };
