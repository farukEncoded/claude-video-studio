// Find the toolchain (FFmpeg, HyperFrames, npm, Python, whisper.cpp) even when it was installed in this
// session and is not on the PATH of the current shell yet, and run it with the right environment.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  IS_WIN, IS_MAC, SKILL_DIR, which, isFile, isDir, proxyEnv, readJson, runCapture, runLive, studioHome, versionAtLeast, UserError,
} from './util.mjs';
import { whyNot } from './net.mjs';
import { readConfig } from './config.mjs';
import { KEY_SPECS, getKey } from './env.mjs';

const EXE = IS_WIN ? '.exe' : '';

function firstFile(list) { return list.find((p) => p && isFile(p)) || null; }

function globDirs(parent, prefix) {
  try { return fs.readdirSync(parent).filter((n) => n.toLowerCase().startsWith(prefix.toLowerCase())).map((n) => path.join(parent, n)); }
  catch { return []; }
}

/** Recursively look for a file name under dir (bounded depth). */
export function findUnder(dir, fileName, depth = 4) {
  if (!isDir(dir) || depth < 0) return null;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) if (e.isFile() && e.name.toLowerCase() === fileName.toLowerCase()) return path.join(dir, e.name);
  for (const e of entries) if (e.isDirectory()) { const f = findUnder(path.join(dir, e.name), fileName, depth - 1); if (f) return f; }
  return null;
}

function knownBinDirs() {
  const home = os.homedir();
  if (IS_WIN) {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return [
      path.join(studioHome(), 'bin'),
      path.join(local, 'Microsoft', 'WinGet', 'Links'),
      'C:\\ProgramData\\chocolatey\\bin',
      path.join(home, 'scoop', 'shims'),
      'C:\\ffmpeg\\bin',
      'C:\\Program Files\\ffmpeg\\bin',
    ];
  }
  return [path.join(studioHome(), 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/snap/bin', path.join(home, '.local', 'bin')];
}

function wingetPackageBins(tool) {
  if (!IS_WIN) return [];
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pkgs = path.join(local, 'Microsoft', 'WinGet', 'Packages');
  const out = [];
  for (const d of globDirs(pkgs, 'Gyan.FFmpeg')) {
    const f = findUnder(d, `${tool}.exe`, 3);
    if (f) out.push(f);
  }
  return out;
}

export function findFfmpeg() {
  const cfg = readConfig().tools || {};
  const p = firstFile([
    process.env.HYPERFRAMES_FFMPEG_PATH, process.env.VIDEO_STUDIO_FFMPEG, cfg.ffmpeg,
    which('ffmpeg'), ...knownBinDirs().map((d) => path.join(d, `ffmpeg${EXE}`)), ...wingetPackageBins('ffmpeg'),
  ]);
  return p;
}

export function findFfprobe(ffmpegPath = findFfmpeg()) {
  const cfg = readConfig().tools || {};
  const sibling = ffmpegPath ? path.join(path.dirname(ffmpegPath), `ffprobe${EXE}`) : null;
  return firstFile([
    process.env.HYPERFRAMES_FFPROBE_PATH, process.env.VIDEO_STUDIO_FFPROBE, cfg.ffprobe, sibling,
    which('ffprobe'), ...knownBinDirs().map((d) => path.join(d, `ffprobe${EXE}`)), ...wingetPackageBins('ffprobe'),
  ]);
}

export function toolVersion(bin, args = ['-version'], re = /version\s+n?([0-9][^\s]*)/i) {
  if (!bin) return null;
  const r = runCapture(bin, args, { timeout: 20000 });
  const m = (r.stdout + r.stderr).match(re);
  return m ? m[1] : null;
}

/** npm's JS entry, so we can run npm/npx without a shell on Windows. */
export function findNpmCli(name = 'npm-cli.js') {
  const nodeDir = path.dirname(process.execPath);
  const candidates = [
    path.join(nodeDir, 'node_modules', 'npm', 'bin', name),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', name),
    '/usr/local/lib/node_modules/npm/bin/' + name,
    '/opt/homebrew/lib/node_modules/npm/bin/' + name,
    '/usr/lib/node_modules/npm/bin/' + name,
  ];
  return firstFile(candidates);
}

/** Returns { cmd, args } to run npm (or npx with name='npx-cli.js'). */
export function npmCommand(kind = 'npm') {
  const cli = findNpmCli(kind === 'npx' ? 'npx-cli.js' : 'npm-cli.js');
  if (cli) return { cmd: process.execPath, args: [cli] };
  const bin = which(kind);
  if (bin && !/\.(cmd|bat)$/i.test(bin)) return { cmd: bin, args: [] };
  return null;
}

function npmGlobalRoots() {
  const nodeDir = path.dirname(process.execPath);
  const roots = [
    path.join(nodeDir, 'node_modules'),
    path.join(nodeDir, '..', 'lib', 'node_modules'),
    path.join(os.homedir(), '.npm-global', 'lib', 'node_modules'),
    path.join(os.homedir(), '.local', 'lib', 'node_modules'),
  ];
  if (IS_WIN) roots.push(path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'npm', 'node_modules'));
  const cfg = readConfig().tools || {};
  if (cfg.npmGlobalRoot) roots.unshift(cfg.npmGlobalRoot);
  return roots;
}

// fnm and similar version managers expose node through per-shell links that vanish later: keep the real path.
function realEntry(p) { try { return fs.realpathSync.native(p); } catch { return p; } }

/** The HyperFrames version the templates were tested with (version.json). */
const testedHyperframes = () => readJson(path.join(SKILL_DIR, 'version.json'), {}).tools?.hyperframes || 'latest';

/**
 * How to run HyperFrames: { cmd, args, mode, version? }.
 * Prefers an installed copy (fast), else npx (downloads on first use).
 */
export function findHyperframes({ allowNpx = true } = {}) {
  const cfg = readConfig().tools || {};
  if (cfg.hyperframes && cfg.hyperframes !== 'npx' && isFile(cfg.hyperframes)) {
    return { cmd: process.execPath, args: [cfg.hyperframes], mode: 'global', entry: cfg.hyperframes };
  }
  for (const root of npmGlobalRoots()) {
    const entry = path.join(root, 'hyperframes', 'bin', 'hyperframes.mjs');
    if (isFile(entry)) { const e = realEntry(entry); return { cmd: process.execPath, args: [e], mode: 'global', entry: e }; }
  }
  const shim = which('hyperframes');
  if (shim) {
    const entry = firstFile([
      path.join(path.dirname(shim), 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'),
      path.join(path.dirname(shim), '..', 'lib', 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'),
    ]);
    if (entry) { const e = realEntry(entry); return { cmd: process.execPath, args: [e], mode: 'global', entry: e }; }
    if (!IS_WIN) return { cmd: shim, args: [], mode: 'path', entry: shim };
  }
  if (!allowNpx) return null;
  const npx = npmCommand('npx');
  if (npx) return { cmd: npx.cmd, args: [...npx.args, '--yes', `hyperframes@${testedHyperframes()}`], mode: 'npx' };
  return null;
}

export function venvPython() {
  const v = path.join(studioHome(), 'venv');
  return IS_WIN ? path.join(v, 'Scripts', 'python.exe') : path.join(v, 'bin', 'python');
}

/** Python 3.10+ candidates, best first. */
export function pythonCandidates() {
  const cfg = readConfig().tools || {};
  const list = [process.env.HYPERFRAMES_PYTHON, cfg.python, venvPython(), which('python3'), which('python')];
  if (IS_WIN) {
    const r = runCapture('py', ['-3', '-c', 'import sys;print(sys.executable)'], { timeout: 15000 });
    if (r.code === 0) list.push(r.stdout.trim());
  }
  return [...new Set(list.filter((p) => p && isFile(p) && !/WindowsApps/i.test(p)))];
}

export function pythonInfo(py) {
  if (!py) return null;
  const r = runCapture(py, ['-c', [
    'import sys, importlib.util as u',
    'print(".".join(map(str, sys.version_info[:3])))',
    'print(int(bool(u.find_spec("kokoro_onnx")) and bool(u.find_spec("soundfile"))))',
  ].join('\n')], { timeout: 30000 });
  if (r.code !== 0) return null;
  const [version, kokoro] = r.stdout.trim().split(/\r?\n/);
  return { path: py, version, ok: versionAtLeast(version, '3.10'), kokoro: kokoro === '1' };
}

export function findPython({ needKokoro = false } = {}) {
  let fallback = null;
  for (const py of pythonCandidates()) {
    const info = pythonInfo(py);
    if (!info || !info.ok) continue;
    if (info.kokoro) return info;
    if (!fallback) fallback = info;
  }
  return needKokoro ? null : fallback;
}

export function findWhisper() {
  const cfg = readConfig().tools || {};
  const name = `whisper-cli${EXE}`;
  return firstFile([
    process.env.HYPERFRAMES_WHISPER_PATH, cfg.whisper, which('whisper-cli'),
    findUnder(path.join(studioHome(), 'whisper'), name, 4),
    IS_MAC ? '/opt/homebrew/bin/whisper-cli' : null,
  ]);
}

/** Where the tools we start get their big files from. When a download of theirs fails, `farAway` says why in plain words. */
const SOURCES = {
  models: { url: 'https://huggingface.co', what: 'the models for speech recognition come from huggingface.co', more: ' Add *.hf.co the same way: the files themselves lie there.' },
  voice: { url: 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin', what: 'the free voice comes from github.com', more: '' },
  browser: { url: 'https://storage.googleapis.com', what: 'the browser for rendering comes from storage.googleapis.com', more: '' },
};
/** { why, fix } when the address of one of these sources does not answer here, else null. */
export async function farAway(id) {
  const { url, what, more } = SOURCES[id];
  try {
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20000) });
    return r.status === 403 || r.status === 407 ? { why: `${what}, which refuses it here (${r.status})`, fix: 'This network or this session may not fetch it. It works on a computer with a normal connection.' } : null;
  } catch (e) { const w = whyNot(url, e); return { why: `${what}, and ${w.why}`, fix: `${w.fix}${w.blocked ? more : ''}` }; }
}

/** The Kokoro files that HyperFrames downloads the first time it speaks, or null. */
export function voiceFiles() {
  const base = path.join(process.env.HYPERFRAMES_CACHE_DIR || path.join(os.homedir(), '.cache', 'hyperframes'), 'tts');
  const model = path.join(base, 'models', 'kokoro-v1.0.onnx'); const voices = path.join(base, 'voices', 'voices-v1.0.bin');
  return isFile(model) && isFile(voices) ? { model, voices } : null;
}

/** Can HyperFrames render with this browser? Any Chrome will do for its checks, but for rendering it downloads its own small one unless it is told to use another. */
export const rendersWith = (bin, env) => Boolean(env.HYPERFRAMES_BROWSER_PATH) || /^chrome-headless-shell/i.test(path.basename(bin)) || (process.platform === 'linux' && process.arch === 'arm64');

/** Environment for every tool we start: tool paths, keys from ~/.video-studio/.env, no surprise skill installs. */
export function toolEnv(extra = {}) {
  const env = { ...(proxyEnv() || process.env) };
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfprobe(ffmpeg);
  const dirs = [];
  if (ffmpeg) { env.HYPERFRAMES_FFMPEG_PATH = ffmpeg; dirs.push(path.dirname(ffmpeg)); }
  if (ffprobe) env.HYPERFRAMES_FFPROBE_PATH = ffprobe;
  const cfg = readConfig().tools || {};
  const py = process.env.HYPERFRAMES_PYTHON || cfg.python || (isFile(venvPython()) ? venvPython() : null);
  if (py && isFile(py)) env.HYPERFRAMES_PYTHON = py;
  const whisper = findWhisper();
  if (whisper) env.HYPERFRAMES_WHISPER_PATH = whisper;
  if (!env.HYPERFRAMES_BROWSER_PATH && cfg.browser && isFile(cfg.browser)) env.HYPERFRAMES_BROWSER_PATH = cfg.browser;      // setup chose it because HyperFrames' own could not be downloaded
  for (const name of Object.keys(KEY_SPECS)) {
    if (!env[name]) { const { value } = getKey(name); if (value) env[name] = value; }
  }
  env.HYPERFRAMES_SKIP_SKILLS = env.HYPERFRAMES_SKIP_SKILLS || '1';
  env.HYPERFRAMES_NO_UPDATE_CHECK = env.HYPERFRAMES_NO_UPDATE_CHECK || '1';
  env.HYPERFRAMES_NO_TELEMETRY = env.HYPERFRAMES_NO_TELEMETRY || '1';      // its anonymous usage data; the README promises that nothing is sent
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = [...new Set(dirs), env[pathKey] || ''].join(path.delimiter);
  return { ...env, ...extra };
}

export function requireFfmpeg() {
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfprobe(ffmpeg);
  if (!ffmpeg || !ffprobe) throw new UserError('FFmpeg is not installed (or not found).', 'Run: node scripts/studio.mjs setup --yes');
  return { ffmpeg, ffprobe };
}

export function requireHyperframes() {
  const hf = findHyperframes();
  if (!hf) throw new UserError('HyperFrames is not installed and npm was not found.', 'Run: node scripts/studio.mjs setup --yes');
  return hf;
}

/** Run HyperFrames. live=true streams output; otherwise returns captured output. */
export async function hyperframes(args, { cwd, live = false, timeout = 600000, env, stdio } = {}) {
  const hf = requireHyperframes();
  const e = env || toolEnv();
  if (live) return { code: await runLive(hf.cmd, [...hf.args, ...args], { cwd, env: e, stdio }) };
  return runCapture(hf.cmd, [...hf.args, ...args], { cwd, env: e, timeout });
}
