// Installs the toolchain. Without --yes it only prints the plan, so the agent can show it and ask first.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  IS_WIN, IS_MAC, which, runCapture, runLive, studioHome, printResult, say, isFile, versionAtLeast, UserError,
} from './util.mjs';
import { readConfig, writeConfig } from './config.mjs';
import {
  findFfmpeg, findFfprobe, findHyperframes, npmCommand, findPython, venvPython, pythonInfo, findWhisper,
  farAway, findUnder, toolEnv, hyperframes, voiceFiles,
} from './tools.mjs';
import { runDoctor, clearDoctorCache, hyperframesSkillsInstalled } from './doctor.mjs';
import { skillInfo } from './update.mjs';
import { noAnswer } from './net.mjs';

const PROFILES = {
  core: ['ffmpeg', 'hyperframes', 'chrome'],
  full: ['ffmpeg', 'hyperframes', 'chrome', 'voice', 'captions', 'skills'],
};

function hasCmd(cmd, args = ['--version']) {
  const r = runCapture(cmd, args, { timeout: 20000 });
  return r.code === 0;
}

const isRoot = () => typeof process.getuid === 'function' && process.getuid() === 0;
/** Prefix for package managers: nothing as root (containers, cloud sessions), silent sudo when allowed, else null. */
function rootPrefix() { return isRoot() ? [] : !IS_WIN && hasCmd('sudo', ['-n', 'true']) ? ['sudo', '-n'] : null; }

function linuxPkgManager() {
  for (const [bin, install] of [['apt-get', ['install', '-y']], ['dnf', ['install', '-y']], ['pacman', ['-S', '--noconfirm']], ['zypper', ['install', '-y']]]) {
    if (which(bin)) return { bin, install };
  }
  return null;
}

const ask = (what, url, opts = {}) => fetch(url, { ...opts, headers: { 'User-Agent': 'video-studio-setup', ...opts.headers } }).catch((e) => { throw noAnswer(`${what} could not be downloaded`, url, e); });

async function download(url, dest, label) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  say(`  downloading ${label || url}`);
  const res = await ask(label || 'A file', url);
  if (!res.ok) throw new Error(`download failed (${res.status}) ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const file = fs.createWriteStream(dest);
  let got = 0; let lastPct = -10;
  for await (const chunk of res.body) {
    file.write(chunk);
    got += chunk.length;
    if (total) { const pct = Math.floor((got / total) * 100); if (pct >= lastPct + 10) { say(`    ${pct}%`); lastPct = pct; } }
  }
  await new Promise((r) => file.end(r));
  return dest;
}

function extract(archive, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const r = runCapture('tar', ['-xf', archive, '-C', destDir], { timeout: 600000 });
  if (r.code !== 0) throw new Error(`could not extract ${path.basename(archive)}: ${r.stderr.trim()}`);
}

/** Macs without Homebrew: signed builds (macOS runs them without questions), each checked against its SHA-256. */
async function macFfmpeg() {
  const base = `https://ffmpeg.martin-riedl.de/redirect/latest/macos/${process.arch === 'arm64' ? 'arm64' : 'amd64'}/release`;
  const dest = path.join(studioHome(), 'ffmpeg');
  for (const tool of ['ffmpeg', 'ffprobe']) {
    const first = await ask('FFmpeg', `${base}/${tool}.zip`, { redirect: 'manual' });
    const url = new URL(first.headers.get('location') || '', `${base}/${tool}.zip`).href;
    const sum = await ask('FFmpeg', `${url}.sha256`);
    const want = sum.ok ? (await sum.text()).trim().split(/\s+/)[0].toLowerCase() : '';
    const zip = path.join(os.tmpdir(), `video-studio-${tool}.zip`);
    await download(url, zip, `FFmpeg (${tool}, signed build from ffmpeg.martin-riedl.de)`);
    const got = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    if (got !== want) throw new Error(`${tool}: the download does not match its checksum`);
    extract(zip, dest);
    try { fs.unlinkSync(zip); } catch { /* ignore */ }
    const bin = findUnder(dest, tool, 4);
    if (bin) { fs.chmodSync(bin, 0o755); saveTool(tool, bin); }
  }
}

function saveTool(key, value) {
  const cfg = readConfig();
  cfg.tools = { ...(cfg.tools || {}), [key]: value };
  writeConfig(cfg);
}

// ---------- steps ----------

async function stepFfmpeg(ctx) {
  if (findFfmpeg() && findFfprobe()) return { status: 'skipped', detail: 'already installed' };
  if (ctx.dry) return { status: 'planned', detail: IS_WIN ? 'winget install Gyan.FFmpeg.Essentials, ~120 MB (fallback: official static build)' : IS_MAC ? (which('brew') ? 'brew install ffmpeg' : 'signed build from ffmpeg.martin-riedl.de, ~60 MB, private copy') : 'package manager or official static build (no sudo needed)' };
  if (IS_WIN && hasCmd('winget')) {
    say('> Installing FFmpeg with winget (no admin needed)...');
    await runLive('winget', ['install', '--id', 'Gyan.FFmpeg.Essentials', '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity']);
  } else if (IS_MAC) {
    if (which('brew')) { say('> Installing FFmpeg with Homebrew...'); await runLive('brew', ['install', 'ffmpeg']); }
    if (!findFfmpeg() || !findFfprobe()) { say('> Installing FFmpeg...'); await macFfmpeg(); }
  } else if (!IS_WIN) {
    const pm = linuxPkgManager();
    const pre = pm && rootPrefix();
    if (pre) {
      say(`> Installing FFmpeg with ${pm.bin}...`);
      const run = (...a) => { const [cmd, ...rest] = [...pre, pm.bin, ...a]; return runLive(cmd, rest); };
      if (pm.bin === 'apt-get') await run('update', '-qq');
      await run(...pm.install, 'ffmpeg');
    }
  }
  if (!findFfmpeg() && (IS_WIN || process.platform === 'linux')) {
    // Official static builds linked from ffmpeg.org (BtbN). No admin rights needed.
    const arch = process.arch === 'arm64' ? 'arm64' : '64';
    const name = IS_WIN ? `ffmpeg-master-latest-win${arch}-gpl.zip` : `ffmpeg-master-latest-linux${arch}-gpl.tar.xz`;
    const url = `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/${name}`;
    const tmp = path.join(os.tmpdir(), name);
    const dest = path.join(studioHome(), 'ffmpeg');
    await download(url, tmp, `FFmpeg static build (${name})`);
    extract(tmp, dest);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    const bin = findUnder(dest, IS_WIN ? 'ffmpeg.exe' : 'ffmpeg', 4);
    if (bin) { saveTool('ffmpeg', bin); saveTool('ffprobe', path.join(path.dirname(bin), IS_WIN ? 'ffprobe.exe' : 'ffprobe')); }
  }
  const ok = findFfmpeg() && findFfprobe();
  if (ok) { saveTool('ffmpeg', findFfmpeg()); saveTool('ffprobe', findFfprobe()); }
  return ok ? { status: 'done', detail: findFfmpeg() } : { status: 'failed', fix: IS_MAC ? 'Get ffmpeg and ffprobe from https://ffmpeg.martin-riedl.de (or: brew install ffmpeg) and run: studio.mjs config set-tool ffmpeg <path-to-ffmpeg>' : 'Install FFmpeg 6+ from https://ffmpeg.org/download.html and run: studio.mjs config set-tool ffmpeg <path-to-ffmpeg>' };
}

/** Does this HyperFrames start here? (0.10+ refuses Node.js older than 22.19.) */
function hyperframesStarts(hf) {
  if (!hf) return false;
  return runCapture(hf.cmd, [...hf.args, '--version'], { env: toolEnv(), timeout: 60000 }).code === 0;
}

// The version the templates were tested with goes into a private folder, so a HyperFrames the person installed
// themselves is never changed. One that already works is used as it is.
async function stepHyperframes(ctx) {
  const existing = findHyperframes({ allowNpx: false });
  const works = hyperframesStarts(existing);
  if (works && !ctx.upgrade) return { status: 'skipped', detail: `already installed (${existing.entry})` };
  const want = ctx.hyperframes || skillInfo().tools.hyperframes || 'latest';
  const prefix = path.join(studioHome(), 'npm-global');
  if (ctx.dry) return { status: 'planned', detail: `HyperFrames ${want} from npm, private copy in ${prefix}${existing && !works ? ' (the installed one does not start with this Node.js)' : ''}` };
  const npm = npmCommand('npm');
  if (!npm) return { status: 'failed', fix: 'npm not found: reinstall Node.js 22 LTS from https://nodejs.org' };
  say(`> Installing HyperFrames ${want} into ${prefix}...`);
  await runLive(npm.cmd, [...npm.args, 'install', '-g', '--prefix', prefix, `hyperframes@${want}`, '--no-fund', '--no-audit', '--loglevel', 'error']);
  const entry = [path.join(prefix, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'), path.join(prefix, 'lib', 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs')].find(isFile);
  if (entry && hyperframesStarts({ cmd: process.execPath, args: [entry] })) { saveTool('hyperframes', entry); return { status: 'done', detail: `${want} at ${entry}` }; }
  return { status: 'failed', fix: `Run in a terminal: npm install -g hyperframes@${want}` };
}

async function stepChrome(ctx) {
  if (ctx.dry) return ctx.has('chrome') ? { status: 'skipped', detail: 'already installed' } : { status: 'planned', detail: 'hyperframes browser ensure (downloads Chrome headless, ~130 MB)' };
  if (!findHyperframes({ allowNpx: false })) return { status: 'failed', fix: 'Install HyperFrames first' };
  say('> Making sure the render browser is installed...');
  const env = toolEnv(); if (!process.env.HYPERFRAMES_BROWSER_PATH) delete env.HYPERFRAMES_BROWSER_PATH;      // an earlier second choice does not count
  const r = await hyperframes(['browser', 'ensure'], { live: true, env });
  if (r.code === 0) { if (readConfig().tools?.browser) saveTool('browser', undefined); return { status: 'done' }; }
  const other = (await hyperframes(['browser', 'path'], { env, timeout: 60000 })).stdout.trim().split(/\r?\n/).pop();
  if (other && isFile(other)) { saveTool('browser', other); return { status: 'done', detail: `${other}: the small browser for rendering could not be downloaded, and this one works too` }; }
  const far = await farAway('browser');
  return { status: 'failed', ...(far ? { detail: far.why } : {}), fix: far?.fix || 'Run: studio.mjs hf browser ensure --force' };
}

async function stepVoice(ctx) {
  const ready = findPython({ needKokoro: true });
  if (ready && voiceFiles()) { saveTool('python', ready.path); return { status: 'skipped', detail: `Kokoro ready (Python ${ready.version})` }; }
  if (ctx.dry) return { status: 'planned', detail: ready ? 'the files of the Kokoro voice (~350 MB)' : `Python venv at ${path.join(studioHome(), 'venv')} + pip install kokoro-onnx soundfile + voice model (~350 MB)` };
  if (ready) return speakOnce(ready.path);
  let py = findPython();
  if (!py) {
    if (IS_WIN && hasCmd('winget')) {
      say('> Installing Python 3.12 (user scope)...');
      await runLive('winget', ['install', '--id', 'Python.Python.3.12', '-e', '--scope', 'user', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity']);
      const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      const p = path.join(local, 'Programs', 'Python', 'Python312', 'python.exe');
      if (isFile(p)) py = pythonInfo(p);
    } else if (IS_MAC && which('brew')) {
      say('> Installing Python 3.12 with Homebrew...');
      await runLive('brew', ['install', 'python@3.12']);
    }
    py = py || findPython();
  }
  if (!py) return { status: 'manual', fix: IS_WIN ? 'Install Python 3.12 from https://www.python.org/downloads/ then run setup again' : 'Install Python 3.10+ (e.g. sudo apt install python3 python3-venv) then run setup again' };
  const vpy = venvPython();
  if (!isFile(vpy)) {
    say(`> Creating a private Python environment in ${path.dirname(path.dirname(vpy))}...`);
    const r = runCapture(py.path, ['-m', 'venv', path.join(studioHome(), 'venv')], { timeout: 300000 });
    if (r.code !== 0) return { status: 'failed', detail: r.stderr.trim().slice(-400), fix: IS_WIN ? 'Reinstall Python with pip/venv' : 'sudo apt install python3-venv, then run setup again' };
  }
  say('> Installing the Kokoro voice engine (pip install kokoro-onnx soundfile)...');
  const code = await runLive(vpy, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', 'kokoro-onnx', 'soundfile']);
  const info = pythonInfo(vpy);
  if (code !== 0 || !info?.kokoro) return { status: 'failed', fix: `Run: "${vpy}" -m pip install kokoro-onnx soundfile` };
  return speakOnce(vpy);
}

/** The voice is ready when it has spoken: the first sentence also downloads its files. */
async function speakOnce(python) {
  saveTool('python', python);
  if (!findHyperframes({ allowNpx: false })) return { status: 'done', detail: `Kokoro in ${python}` };
  say('> Downloading the voice (first run only) and trying it...');
  const out = path.join(os.tmpdir(), `video-studio-voice-test-${process.pid}.wav`);
  const r = await hyperframes(['tts', 'Video Studio is ready.', '-o', out], { live: true, env: toolEnv({ HYPERFRAMES_PYTHON: python }) });
  const spoke = r.code === 0 && isFile(out);
  try { fs.unlinkSync(out); } catch { /* ignore */ }
  if (spoke) return { status: 'done', detail: `Kokoro in ${python}` };
  const far = voiceFiles() ? null : await farAway('voice');
  return { status: 'failed', detail: far ? far.why : 'the test sentence could not be spoken; the reason stands above', fix: far?.fix || 'Run it again: studio.mjs setup --only voice --yes' };
}

async function whisperWindows() {
  const api = 'https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest';
  const res = await ask('whisper.cpp', api, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const rel = await res.json();
  const asset = (rel.assets || []).find((a) => /^whisper-bin-x64\.zip$/i.test(a.name)) || (rel.assets || []).find((a) => /whisper-bin-x64.*\.zip$/i.test(a.name));
  if (!asset) throw new Error('no whisper-bin-x64.zip in the latest whisper.cpp release');
  const tmp = path.join(os.tmpdir(), asset.name);
  const dest = path.join(studioHome(), 'whisper');
  await download(asset.browser_download_url, tmp, `whisper.cpp ${rel.tag_name} (${asset.name})`);
  extract(tmp, dest);
  try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  const bin = findUnder(dest, 'whisper-cli.exe', 4);
  if (bin) saveTool('whisper', bin);
  return bin;
}

async function stepCaptions(ctx) {
  const results = [];
  if (ctx.dry) {
    const plan = [];
    if (!ctx.has('parakeet')) plan.push('hyperframes models install parakeet (~600 MB)');
    if (!ctx.has('whisper')) plan.push(IS_WIN ? 'whisper.cpp release build' : IS_MAC ? 'brew install whisper-cpp' : 'whisper.cpp (HyperFrames builds it on first use)');
    return plan.length ? { status: 'planned', detail: plan.join(' + ') } : { status: 'skipped', detail: 'Parakeet and whisper.cpp already installed' };
  }
  if (findHyperframes({ allowNpx: false })) {
    const list = await hyperframes(['models', 'list']);
    if (/parakeet\S*\s+installed/i.test(list.stdout)) results.push('parakeet: already installed');
    else {
      say('> Installing Parakeet (local captions for 25 European languages)...');
      const r = await hyperframes(['models', 'install', 'parakeet'], { live: true });
      const far = r.code === 0 ? null : await farAway('models');
      if (far) return { status: 'failed', detail: far.why, fix: far.fix };
      results.push(r.code === 0 ? 'parakeet: installed' : 'parakeet: not available on this system (whisper will be used)');
    }
  }
  if (!findWhisper()) {
    try {
      if (IS_WIN) { say('> Installing whisper.cpp (captions in 99 languages)...'); const b = await whisperWindows(); results.push(b ? `whisper: ${b}` : 'whisper: download ok but whisper-cli.exe not found'); }
      else if (IS_MAC && which('brew')) { say('> Installing whisper.cpp with Homebrew...'); await runLive('brew', ['install', 'whisper-cpp']); results.push(findWhisper() ? 'whisper: installed' : 'whisper: brew install failed'); }
      else results.push('whisper: HyperFrames builds it on first use (needs git, cmake and a C++ compiler)');
    } catch (e) { results.push(`whisper: ${e.message}`); }
  } else results.push('whisper: already installed');
  return { status: 'done', detail: results.join('; ') };
}

async function stepSkills(ctx) {
  if (hyperframesSkillsInstalled() && !ctx.upgrade) return { status: 'skipped', detail: 'already installed' };
  if (ctx.dry) return { status: 'planned', detail: 'hyperframes skills (installs the HyperFrames agent skills for Claude Code and other agents)' };
  if (!findHyperframes({ allowNpx: false })) return { status: 'failed', fix: 'Install HyperFrames first' };
  say('> Installing the HyperFrames agent skills...');
  const env = toolEnv();
  delete env.HYPERFRAMES_SKIP_SKILLS;
  const r = await hyperframes(['skills'], { live: true, env });
  return r.code === 0 ? { status: 'done' } : { status: 'failed', fix: 'Run: npx skills add heygen-com/hyperframes --all' };
}

const STEPS = { ffmpeg: stepFfmpeg, hyperframes: stepHyperframes, chrome: stepChrome, voice: stepVoice, captions: stepCaptions, skills: stepSkills };

export async function cmdSetup(args) {
  if (!versionAtLeast(process.versions.node, '22.0.0')) {
    throw new UserError(`Node.js ${process.versions.node} is too old (HyperFrames needs 22+).`, 'Run scripts/bootstrap.ps1 (Windows) or scripts/bootstrap.sh (macOS/Linux) first.');
  }
  const profile = args.profile || (args.with || args.only ? null : 'core');
  let steps = args.only ? [...args.only] : [...(PROFILES[profile] || PROFILES.core)];
  for (const w of args.with || []) if (!steps.includes(w)) steps.push(w);
  if (args.with && !args.only && !profile) steps = [...new Set([...PROFILES.core, ...steps])];
  const unknown = steps.filter((s) => !STEPS[s]);
  if (unknown.length) throw new UserError(`Unknown setup step(s): ${unknown.join(', ')}`, `Steps: ${Object.keys(STEPS).join(', ')}`);

  const ctx = { dry: !args.yes, upgrade: Boolean(args.upgrade || args.hyperframes), hyperframes: args.hyperframes || null, has: () => false };
  if (ctx.dry) {
    // A plan should only list what is really missing.
    const before = await runDoctor();
    ctx.has = (id) => before.checks.some((c) => c.id === id && c.status === 'ok');
  }
  const results = [];
  for (const s of steps) {
    try { results.push({ step: s, ...(await STEPS[s](ctx)) }); }
    catch (e) { results.push({ step: s, status: 'failed', detail: e.message, ...(e.fix ? { fix: e.fix } : {}) }); }
  }
  clearDoctorCache();
  const doctor = ctx.dry ? null : await runDoctor();
  const result = { dryRun: ctx.dry, steps: results, ready: doctor?.ready, ok: doctor?.ok, next: doctor?.next };
  printResult(result, args.json, (r) => {
    const lines = [r.dryRun ? 'Setup plan (nothing installed yet; add --yes to install):' : 'Setup results:'];
    for (const s of r.steps) lines.push(`  ${s.step.padEnd(12)} ${s.status}${s.detail ? `  ${s.detail}` : ''}${s.fix ? `\n               fix: ${s.fix}` : ''}`);
    if (!r.dryRun) lines.push('', r.ok ? 'READY: core tools are installed.' : `Still missing: ${(r.next || []).join(' | ')}`);
    return lines.join('\n');
  });
}
