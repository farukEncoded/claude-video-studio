// Shared helpers: arguments, paths, JSON files, processes, output. No dependencies.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const IS_WIN = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';
export const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL_DIR = path.resolve(SCRIPTS_DIR, '..');
export const STUDIO_JS = path.join(SCRIPTS_DIR, 'studio.mjs');

/** Per-user home of the studio: config, keys, venv, caches. Override with VIDEO_STUDIO_HOME. */
export function studioHome() {
  return process.env.VIDEO_STUDIO_HOME
    ? path.resolve(expandHome(process.env.VIDEO_STUDIO_HOME))
    : path.join(os.homedir(), '.video-studio');
}

export function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/**
 * Minimal argv parser.
 * spec.booleans: flags that take no value. spec.arrays: keys that may repeat or take comma lists.
 * Returns { _: positionals, ...options }. Supports --k v, --k=v, --no-k, and "--" (rest is positional).
 */
export function parseArgs(argv, spec = {}) {
  const booleans = new Set(spec.booleans || []);
  const arrays = new Set(spec.arrays || []);
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { out._.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith('--') || a === '--') { out._.push(a); continue; }
    let key = a.slice(2);
    let val;
    const eq = key.indexOf('=');
    if (eq >= 0) { val = key.slice(eq + 1); key = key.slice(0, eq); }
    if (key.startsWith('no-') && booleans.has(key.slice(3)) && val === undefined) {
      out[camel(key.slice(3))] = false; continue;
    }
    const k = camel(key);
    if (booleans.has(key)) {
      out[k] = val === undefined ? true : !/^(0|false|no)$/i.test(val);
      continue;
    }
    if (val === undefined) {
      const next = argv[i + 1];
      if (next === undefined || (next.startsWith('--') && next.length > 2)) { val = true; }
      else { val = next; i++; }
    }
    if (arrays.has(key)) {
      const parts = val === true ? [] : String(val).split(',').map((s) => s.trim()).filter(Boolean);
      out[k] = [...(out[k] || []), ...parts];
    } else {
      out[k] = val;
    }
  }
  return out;
}

function camel(s) { return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase()); }

export function readJson(file, fallback = undefined) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (fallback !== undefined) return fallback; throw e; }
}

/** A step on the disk. Windows refuses it while a virus scanner, OneDrive or a program that is just ending holds the file: try again for `ms`. */
function patiently(step, ms) {
  const end = Date.now() + ms;
  for (let wait = 60; ; wait = Math.min(wait * 2, 500)) {
    try { return step(); } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'].includes(e.code) || Date.now() + wait > end) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}

/** Puts a finished file (or folder) in its place. */
export function putInPlace(from, to, { patience = 8000 } = {}) {
  try { patiently(() => fs.renameSync(from, to), patience); } catch (e) {
    dropFolder(from);
    throw new UserError(`${to} could not be changed (${e.code || e.message}).`, 'It may be open in another program, or the folder does not allow changes. Close that program and try again.');
  }
}

/** Atomic JSON write (tmp + rename) so a crash never leaves half a config. */
export function writeJson(file, data, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', mode ? { mode } : undefined);
  putInPlace(tmp, file);
}

export function writeText(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, mode ? { mode } : undefined);
  putInPlace(tmp, file);
}

export function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

/** Deep merge; arrays and scalars from `b` replace those in `a`. Keys starting with $ are dropped. */
export function deepMerge(a, b) {
  if (!isPlainObject(a)) return clone(b);
  if (!isPlainObject(b)) return b === undefined ? clone(a) : clone(b);
  const out = {};
  for (const [k, v] of Object.entries(a)) if (!k.startsWith('$')) out[k] = clone(v);
  for (const [k, v] of Object.entries(b)) {
    if (k.startsWith('$') || v === undefined) continue;
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : clone(v);
  }
  return out;
}

export function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

export function getPath(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, dotted, value) {
  const keys = dotted.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (!isPlainObject(o[k])) o[k] = {};
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
  return obj;
}

export function unsetPath(obj, dotted) {
  const keys = dotted.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) { if (!isPlainObject(o[k])) return obj; o = o[k]; }
  delete o[keys[keys.length - 1]];
  return obj;
}

/** Parse a CLI value: JSON when it parses (numbers, booleans, arrays, objects), else a string. */
export function parseValue(raw) {
  if (typeof raw !== 'string') return raw;
  const t = raw.trim();
  if (t === '') return '';
  try { return JSON.parse(t); } catch { return raw; }
}

export function slugify(s, max = 48) {
  const slug = String(s || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, max).replace(/-+$/g, '');
  return slug || 'video';
}

/** Find an executable on PATH (honours PATHEXT on Windows). Returns absolute path or null. */
export function which(cmd, extraDirs = []) {
  if (!cmd) return null;
  if (path.isAbsolute(cmd)) return isFile(cmd) ? cmd : null;
  const dirs = [...extraDirs, ...(process.env.PATH || '').split(path.delimiter)].filter(Boolean);
  const exts = IS_WIN ? ['', ...(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').map((e) => e.toLowerCase())] : [''];
  for (const d of dirs) {
    for (const e of exts) {
      const p = path.join(d.replace(/^"|"$/g, ''), cmd + e);
      if (isFile(p)) return p;
    }
  }
  return null;
}

export function isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
export function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

/**
 * Takes a work folder (or file) away. What stays because it is in use is a leftover in the temp folder: no reason to lose
 * finished work. `must`: new files go to this place, so it really has to be gone.
 */
export function dropFolder(dir, { must = false, patience = must ? 8000 : 2000 } = {}) {
  try { patiently(() => fs.rmSync(dir, { recursive: true, force: true }), patience); return true; } catch (e) {
    if (must) throw new UserError(`${dir} is still in use (${e.code || e.message}).`, 'Close the programs that show something from it and try again.');
    return false;
  }
}

/**
 * Run a program and capture output. Never uses a shell, so arguments need no quoting.
 * Windows .cmd/.bat files cannot be spawned without a shell; callers resolve those to node scripts first.
 */
export function runCapture(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeout ?? 120000,
    cwd: opts.cwd,
    env: opts.env || process.env,
    input: opts.input,
  });
  return {
    code: r.status ?? (r.error ? -1 : 0),
    stdout: r.stdout || '',
    stderr: (r.stderr || '') + (r.error ? String(r.error.message || r.error) : ''),
    error: r.error,
  };
}

/** Run with live output (inherits stdio). Resolves with the exit code. */
export function runLive(cmd, args = [], opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      // Child stdout -> our stderr by default: stdout is reserved for our own (JSON) result.
      stdio: opts.stdio || ['inherit', 2, 2],
      cwd: opts.cwd,
      env: opts.env || process.env,
      windowsHide: true,
    });
    child.on('error', (e) => { process.stderr.write(`  ! ${cmd}: ${e.message}\n`); resolve(-1); });
    child.on('close', (code) => resolve(code ?? -1));
  });
}

/** Progress and messages go to stderr so stdout stays clean JSON when --json is used. */
export function say(msg = '') { process.stderr.write(msg + '\n'); }

export function printResult(result, asJson, human) {
  if (asJson) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  else if (human) process.stdout.write(human(result) + '\n');
  else process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

/** The words in `list` that look most like `word` (typos, missing letters, parts of words). */
export function nearest(word, list, max = 4) {
  const w = String(word).toLowerCase();
  const distance = (a, b) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  return list.map((k) => { const l = k.toLowerCase(); const part = w.length > 2 && (l.includes(w) || w.includes(l)); return { k, d: part ? 0.5 : distance(w, l) }; })
    .filter((x) => x.d <= Math.max(2, Math.floor(w.length / 3))).sort((a, b) => a.d - b.d).slice(0, max).map((x) => x.k);
}

export class UserError extends Error {
  constructor(message, fix) { super(message); this.fix = fix; }
}

export function fmtSeconds(s) {
  if (!Number.isFinite(s)) return '?';
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
}

export function round(n, d = 3) { const f = 10 ** d; return Math.round(n * f) / f; }

export function loadPreset(name) {
  return readJson(path.join(SKILL_DIR, 'presets', `${name}.json`));
}

/** Companies and cloud sessions often reach the internet through a proxy. Node only follows HTTPS_PROXY when it is told so at its start, from 22.21 and 24.5 on (24.0 to 24.4 do it for fetch alone, and HyperFrames uses more than that). */
export const proxyOf = (env = process.env) => env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy || null;
export const canUseProxy = (version = process.versions.node) => versionAtLeast(version, '24.5.0') || (/^22\./.test(version) && versionAtLeast(version, '22.21.0'));
/** The environment for starting the same command once more with the proxy in use, or null when that is not needed. This computer itself is never asked through the proxy. */
export function proxyEnv(env = process.env, version = process.versions.node) {
  if (!proxyOf(env) || env.NODE_USE_ENV_PROXY || !canUseProxy(version)) return null;
  const none = [env.NO_PROXY || env.no_proxy, 'localhost', '127.0.0.1', '::1'].filter(Boolean).join(',');
  return { ...env, NODE_USE_ENV_PROXY: '1', NODE_USE_SYSTEM_CA: env.NODE_USE_SYSTEM_CA || '1', NO_PROXY: none, no_proxy: none };      // such networks often have a certificate of their own, which the computer knows
}

/** A second Node.js on this computer: the private copy of this skill, or the newer one that Claude's cloud computers carry. */
const otherNodes = () => [path.join(studioHome(), 'node', ...(IS_WIN ? ['node.exe'] : ['bin', 'node'])), '/opt/node24/bin/node'];
/** How to start the same command once more ({ node, env }), or null: with a Node.js that is new enough, and with the proxy in use. */
export function restart(env = process.env, version = process.versions.node, nodes = otherNodes()) {
  const fits = (x) => versionAtLeast(x, '22.0.0') && (!proxyOf(env) || canUseProxy(x));
  let node = process.execPath; let v = version;
  if (!fits(v)) for (const p of nodes) { const other = isFile(p) ? runCapture(p, ['--version'], { timeout: 20000 }).stdout.trim().slice(1) : ''; if (other && fits(other)) { node = p; v = other; break; } }
  const proxied = proxyEnv(env, v);
  return node === process.execPath && !proxied ? null : { node, env: proxied || env };
}

export function versionAtLeast(version, min) {
  const a = String(version).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = String(min).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return true;
}

export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
