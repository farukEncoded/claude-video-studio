// Self-update from chat. Compares version.json here with the one on GitHub, shows what is new, and updates the way
// this copy was installed (plugin, copied folder, npx skills, git clone, claude.ai). Nothing changes without --yes.
// The check is one plain download of a small public file: no identifiers, at most once a day, silent when offline.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SKILL_DIR, studioHome, readJson, writeJson, printResult, say, UserError, runCapture, which, isFile, isDir, dropFolder,
} from './util.mjs';
import { readConfig } from './config.mjs';
import { npmCommand } from './tools.mjs';
import { noAnswer, whyNot } from './net.mjs';

const DAY = 24 * 3600e3;

export function skillInfo(dir = SKILL_DIR) {
  const v = readJson(path.join(dir, 'version.json'), {});
  return { name: v.name || path.basename(dir), version: v.version || '0.0.0', repo: v.repo || '', tools: v.tools || {} };
}

// ---------------- small state file (last check, skipped version) ----------------

const stateFile = () => path.join(studioHome(), 'state.json');
export function readState() { return readJson(stateFile(), {}); }
export function patchState(patch) {
  const next = { ...readState(), ...patch };
  try { writeJson(stateFile(), next); } catch { /* read-only home: the check simply runs again next time */ }
  return next;
}

// ---------------- versions and changelog ----------------

/** -1, 0 or 1. Pre-release tags are ignored: "0.3.0-beta" counts as 0.3.0. */
export function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  return 0;
}

/** Top-level bullets of every release newer than `from` and not newer than `to`, newest first. */
export function notesBetween(changelog, from, to, max = 6) {
  const notes = [];
  let take = false;
  for (const line of String(changelog || '').split(/\r?\n/)) {
    const h = line.match(/^##\s+\[?v?(\d+\.\d+\.\d+)/);
    if (h) { take = compareVersions(h[1], from) > 0 && compareVersions(h[1], to) <= 0; continue; }
    if (!take) continue;
    const b = line.match(/^[-*]\s+(.*)$/);
    if (b) notes.push(b[1].replace(/\*\*/g, '').replace(/`/g, '').trim());
    else if (notes.length && /^\s{2,}(?![-*]\s)\S/.test(line)) notes[notes.length - 1] += ' ' + line.trim().replace(/\*\*/g, '').replace(/`/g, '');
  }
  return notes.slice(0, max);
}

const rawBase = (repo) => (process.env.STUDIO_UPDATE_BASE || `https://raw.githubusercontent.com/${repo}/main`).replace(/\/$/, '');

async function fetchText(url, ms) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'studio-update-check' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export function updatesOff() {
  return Boolean(process.env.STUDIO_NO_UPDATE_CHECK) || /^(off|false|no|0)$/i.test(String(readConfig().defaults?.updates ?? ''));
}

/** Latest version on GitHub (cached for a day). Returns null when offline, turned off, or the repo is unknown. */
export async function latestVersion({ force = false, timeout = 2500 } = {}) {
  const info = skillInfo();
  if (!info.repo || (updatesOff() && !force)) return null;
  const cached = readState().update || {};
  if (!force && cached.latest && Date.now() - Date.parse(cached.checkedAt || 0) < DAY) return { version: cached.latest, notes: cached.notes || [], cached: true };
  try {
    const base = rawBase(info.repo);
    const remote = JSON.parse(await fetchText(`${base}/skills/${info.name}/version.json`, timeout));
    let notes = [];
    if (compareVersions(remote.version, info.version) > 0) {
      try { notes = notesBetween(await fetchText(`${base}/CHANGELOG.md`, timeout), info.version, remote.version); } catch { /* notes are optional */ }
    }
    patchState({ update: { ...cached, latest: remote.version, notes, checkedAt: new Date().toISOString() } });
    return { version: remote.version, notes };
  } catch (e) {
    const w = whyNot(rawBase(info.repo), e);
    return force ? { error: w.why, fix: w.fix } : null;
  }
}

/** What `start` shows: an update worth asking about, or null. */
export async function updateOffer() {
  const info = skillInfo();
  const latest = await latestVersion();
  if (!latest?.version || compareVersions(latest.version, info.version) <= 0) return null;
  const st = readState().update || {};
  if (st.skipped === latest.version) return null;
  if (st.remindAfter && Date.now() < Date.parse(st.remindAfter)) return null;
  return { installed: info.version, latest: latest.version, notes: latest.notes };
}

// ---------------- how was this copy installed? ----------------

const slash = (p) => String(p).replace(/\\/g, '/');
function realDir(p) { try { return fs.realpathSync.native(p); } catch { return p; } }

export function installMethod(skillDir = SKILL_DIR, name = skillInfo(skillDir).name) {
  const given = slash(path.resolve(skillDir));
  const real = slash(realDir(skillDir));
  const both = `${given}\n${real}`;
  if (/\/skills\/synced\//.test(both)) return { method: 'claude-app', dir: real };
  if (/\/plugins\/(cache|marketplaces)\//.test(both)) return { method: 'plugin', dir: real };
  if (/\/\.agents\/skills\//.test(real)) return { method: 'npx-skills', dir: real };
  const root = path.resolve(real, '..', '..');
  if (fs.existsSync(path.join(root, '.git')) && readJson(path.join(root, '.claude-plugin', 'plugin.json'), {}).name === name) return { method: 'clone', dir: real, root };
  return { method: 'copy', dir: real };
}

const METHOD_LABEL = {
  plugin: 'Claude Code plugin', copy: 'copied skill folder', 'npx-skills': 'npx skills', clone: 'git clone', 'claude-app': 'claude.ai skill (synced)',
};

function claudeCli() {
  const bin = which('claude');
  if (!bin) return null;
  // .cmd shims need cmd.exe; every argument we pass is a fixed word, never user text.
  return /\.(cmd|bat)$/i.test(bin)
    ? (args) => runCapture(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', bin, ...args], { timeout: 240000 })
    : (args) => runCapture(bin, args, { timeout: 240000 });
}

/** The steps for this install method: what runs with --yes, and what to tell the person if it cannot run here. */
export function updatePlan({ info = skillInfo(), how = installMethod(), fresh = false } = {}) {
  const id = `${info.name}@${info.name}`;
  const zip = `https://github.com/${info.repo}/releases/latest/download/${info.name}.zip`;
  switch (how.method) {
    case 'plugin': return {
      steps: fresh
        ? [['plugin', 'marketplace', 'update', info.name], ['plugin', 'uninstall', id, '--keep-data'], ['plugin', 'install', id]]
        : [['plugin', 'marketplace', 'update', info.name], ['plugin', 'update', id]],
      after: 'Type /reload-plugins (or start a new session) to use the new version.',
      manual: `In Claude Code type /plugin, open Installed, pick ${info.name} and choose Update now. Then type /reload-plugins.`,
    };
    case 'npx-skills': return { steps: [['--yes', 'skills', 'update', info.name, '-g', '-y']], after: 'The new version is used from the next message on.', manual: `npx skills update ${info.name} -g` };
    case 'clone': return { steps: [['pull', '--ff-only']], after: 'The new version is used from the next message on.', manual: `git -C "${how.root}" pull --ff-only` };
    case 'claude-app': return { steps: [], after: '', manual: `This copy comes from your claude.ai account. Download ${zip} and upload it again where you added the skill.` };
    default: return { steps: [['download', info.repo], ['test the download'], ['back up the current version'], ['replace the files']], after: 'The new version is used from the next message on.', manual: `Run the installer again: https://github.com/${info.repo}#install` };
  }
}

// ---------------- copied folder: download, test, back up, replace ----------------

function listFiles(dir, base = dir) {
  const out = [];
  if (!isDir(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else if (e.isFile()) out.push(slash(path.relative(base, p)));
  }
  return out;
}

/** Make `dst` match `src` file by file. No folder renames, so it also works while the folder is being watched. */
export function syncDir(src, dst) {
  const want = listFiles(src);
  const have = listFiles(dst);
  const last = want.filter((f) => f === 'version.json');
  for (const f of [...want.filter((x) => x !== 'version.json'), ...last]) {
    fs.mkdirSync(path.dirname(path.join(dst, f)), { recursive: true });
    fs.copyFileSync(path.join(src, f), path.join(dst, f));
  }
  const gone = have.filter((f) => !want.includes(f));
  for (const f of gone) { try { fs.unlinkSync(path.join(dst, f)); } catch { /* in use: harmless leftover */ } }
  return { written: want.length, removed: gone };
}

/** Claude's cloud sessions refuse archives of other people's repositories but allow single files, so the last way is one by one. */
async function downloadFiles(info, base, out) {
  const root = `${base}/skills/${info.name}`;
  const list = (await fetchText(`${root}/files.txt`, 20000)).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!list.includes('SKILL.md') || list.some((f) => !/^[\w.-]+(\/[\w.-]+)*$/.test(f) || f.split('/').includes('..'))) throw new Error('the list of its files looks wrong');
  const queue = [...list];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const res = await fetch(`${root}/${f}`, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'studio-update' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${f}`);
      fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
      fs.writeFileSync(path.join(out, f), Buffer.from(await res.arrayBuffer()));
    }
  }));
  return out;
}

async function downloadRelease(info, version, tmp) {
  const base = process.env.STUDIO_UPDATE_ARCHIVE;
  const urls = base ? [base] : [
    `https://codeload.github.com/${info.repo}/tar.gz/refs/tags/v${version}`,
    `https://codeload.github.com/${info.repo}/tar.gz/refs/heads/main`,
  ];
  let lastError = null; let from = urls[0];
  for (const url of urls) {
    from = url;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(180000), headers: { 'User-Agent': 'studio-update' }, redirect: 'follow' });
      if (!res.ok) { lastError = new Error(`HTTP ${res.status}`); continue; }
      const file = path.join(tmp, 'release.tar.gz');
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      const out = path.join(tmp, 'src');
      fs.mkdirSync(out, { recursive: true });
      const x = runCapture('tar', ['-xzf', 'release.tar.gz', '-C', 'src'], { cwd: tmp, timeout: 180000 });
      if (x.code !== 0) { lastError = new Error(x.stderr.trim().slice(-200)); continue; }
      const root = fs.readdirSync(out).map((d) => path.join(out, d)).find(isDir);
      const dir = root && path.join(root, 'skills', info.name);
      if (dir && isFile(path.join(dir, 'SKILL.md'))) return dir;
      lastError = new Error(`the download has no skills/${info.name}`);
    } catch (e) { lastError = e; }
  }
  // First the finished version (its files never change), then the newest state.
  for (const [i, ref] of (process.env.STUDIO_UPDATE_BASE ? [rawBase(info.repo)] : [`v${version}`, 'main'].map((r) => `https://raw.githubusercontent.com/${info.repo}/${r}`)).entries()) {
    try { return await downloadFiles(info, ref, path.join(tmp, `files-${i}`)); } catch { /* the reason of the archive says more */ }
  }
  throw noAnswer('Could not download the new version', from, lastError, 'Nothing was changed.');
}

/** The new version must be ours and must start before it replaces anything. */
function testRelease(dir, info) {
  const md = fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8');
  if (!new RegExp(`^name:\\s*${info.name}\\s*$`, 'm').test(md)) throw new UserError('The download is not this skill. Nothing was changed.');
  const next = skillInfo(dir);
  const cli = fs.readdirSync(path.join(dir, 'scripts')).find((f) => /^(studio|site)\.mjs$/.test(f));
  const r = runCapture(process.execPath, [path.join(dir, 'scripts', cli || 'studio.mjs'), 'version', '--json'], { timeout: 30000, env: { ...process.env, STUDIO_NO_UPDATE_CHECK: '1' } });
  if (r.code !== 0) throw new UserError(`The new version does not start on this computer: ${(r.stderr || r.stdout).trim().slice(-300)}`, 'Nothing was changed. Please report it on GitHub.');
  return next;
}

export async function replaceCopy(info, version, dir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `${info.name}-update-`));
  try {
    say(`> Downloading ${info.name} ${version}...`);
    const src = await downloadRelease(info, version, tmp);
    const next = testRelease(src, info);
    // The same version once more (it seemed broken): the kept earlier version stays the one to go back to.
    const again = next.version === info.version;
    const backup = again ? path.join(tmp, 'before') : path.join(studioHome(), 'backup', info.version);
    if (!again) dropFolder(path.join(studioHome(), 'backup'));
    syncDir(dir, backup);
    say('> Replacing the skill files (settings and keys stay as they are)...');
    let r;
    try { r = syncDir(src, dir); } catch (e) {
      syncDir(backup, dir);
      throw new UserError(`Could not replace the files (${e.message}). The old version was put back.`, 'Close other Claude sessions that use this skill and try again.');
    }
    if (!again) patchState({ backup: { version: info.version, dir: backup, at: new Date().toISOString() } });
    return { version: next.version, files: r.written, removed: r.removed, ...(again ? {} : { backup }) };
  } finally { dropFolder(tmp); }
}

// ---------------- commands ----------------

export async function cmdVersion(args) {
  const info = skillInfo();
  const how = installMethod();
  printResult({ name: info.name, version: info.version, installedAs: how.method, dir: how.dir, node: process.versions.node }, args.json,
    (r) => `${r.name} ${r.version} (${METHOD_LABEL[r.installedAs]}) at ${r.dir}`);
}

/** The earlier version that was kept, if there is one. */
function earlier(current) {
  const b = readState().backup;
  return b && b.version !== current && isDir(b.dir) ? b : null;
}

export async function cmdUpdate(args) {
  const info = skillInfo();
  const how = installMethod();

  if (args.later) {
    const days = args.later === true ? 7 : Number(args.later) || 7;
    patchState({ update: { ...(readState().update || {}), remindAfter: new Date(Date.now() + days * DAY).toISOString() } });
    return printResult({ ok: true, remindInDays: days }, args.json, (r) => `OK, I will ask again in ${r.remindInDays} days.`);
  }
  if (args.undo) {
    const b = earlier(info.version);
    if (!b) throw new UserError('There is no earlier version to go back to.', 'Only updates of a copied skill folder keep one.');
    if (how.method !== 'copy') throw new UserError(`This copy is managed by ${METHOD_LABEL[how.method]}, so it cannot be rolled back here.`);
    if (!args.yes) return printResult({ dryRun: true, installed: info.version, goBackTo: b.version }, args.json, (r) => `This would go back from ${r.installed} to ${r.goBackTo}. Add --yes to do it.`);
    const keep = fs.mkdtempSync(path.join(os.tmpdir(), `${info.name}-undo-`));
    syncDir(b.dir, keep);
    syncDir(keep, how.dir);
    dropFolder(keep);
    patchState({ update: { ...(readState().update || {}), skipped: info.version } });
    return printResult({ ok: true, from: info.version, version: b.version }, args.json, (r) => `Back on version ${r.version}.`);
  }

  const latest = await latestVersion({ force: true, timeout: 8000 });
  if (!latest || latest.error) throw new UserError(`Could not reach GitHub to look for updates${latest?.error ? `: ${latest.error}` : ''}.`, latest?.fix || 'Check the internet connection and try again.');
  if (args.skip) {
    patchState({ update: { ...(readState().update || {}), skipped: latest.version } });
    return printResult({ ok: true, skipped: latest.version }, args.json, (r) => `OK, version ${r.skipped} will not be offered again.`);
  }

  const newer = compareVersions(latest.version, info.version) > 0;
  // "Fresh" is for a damaged copy. The skills tool compares version marks only and would answer "up to date", so then the files are replaced here.
  const direct = how.method === 'copy' || (how.method === 'npx-skills' && !newer);
  const plan = updatePlan({ info, how: direct ? { ...how, method: 'copy' } : how, fresh: Boolean(args.fresh) });
  const base = {
    installed: info.version, latest: latest.version, updateAvailable: newer, notes: latest.notes || [],
    installedAs: how.method, installedAsLabel: METHOD_LABEL[how.method], keeps: 'Your defaults, saved presets, keys and projects stay as they are.',
  };

  if (!args.yes) {
    const will = newer || args.fresh ? plan.steps.map((s) => s.join(' ')) : [];
    return printResult({ dryRun: true, ...base, will, manual: plan.manual }, args.json, (r) => [
      r.updateAvailable ? `Version ${r.latest} is available (you have ${r.installed}).` : `You have the newest version (${r.installed}).`,
      ...r.notes.map((n) => `  - ${n}`),
      ...(will.length ? [`Add --yes to ${newer ? 'update' : 'download it fresh'}. ${r.keeps}`] : ['Add --fresh --yes to download the same version again.']),
    ].join('\n'));
  }
  if (!newer && !args.fresh) return printResult({ ok: true, ...base, changed: false }, args.json, (r) => `You already have the newest version (${r.installed}).`);

  let detail = {};
  if (direct) detail = await replaceCopy(info, latest.version, how.dir);
  else {
    const run = how.method === 'plugin' ? claudeCli()
      : how.method === 'npx-skills' ? (() => { const n = npmCommand('npx'); return n && ((a) => runCapture(n.cmd, [...n.args, ...a], { timeout: 240000 })); })()
        : how.method === 'clone' ? (a) => runCapture('git', ['-C', how.root, ...a], { timeout: 120000 }) : null;
    if (!run || !plan.steps.length) return printResult({ ok: false, ...base, changed: false, manual: plan.manual }, args.json, (r) => `Please do this step yourself: ${r.manual}`);
    if (how.method === 'clone') {
      const dirty = runCapture('git', ['-C', how.root, 'status', '--porcelain', '--untracked-files=no'], { timeout: 30000 });
      if (dirty.stdout.trim()) throw new UserError('This clone has your own changes, so it was not updated.', `Commit or stash them, then: ${plan.manual}`);
    }
    const commit = () => (how.method === 'clone' ? runCapture('git', ['-C', how.root, 'rev-parse', 'HEAD'], { timeout: 30000 }).stdout.trim() : '');
    const before = commit();
    for (const step of plan.steps) {
      say(`> ${how.method === 'plugin' ? 'claude' : how.method === 'clone' ? 'git' : 'npx'} ${step.join(' ')}`);
      const r = run(step);
      const said = (r.stderr || r.stdout).trim();
      if (r.code !== 0 && how.method === 'clone' && /fast-forward|divergent|unrelated histories/i.test(said)) throw new UserError('This Git copy cannot be updated in place: its history differs from the one on GitHub.', `Get a fresh copy: git clone https://github.com/${info.repo}.git (settings, keys and videos are kept elsewhere and stay)`);
      if (r.code !== 0) throw new UserError(`The update stopped: ${said.slice(-300)}`, plan.manual);
    }
    detail = { version: latest.version };
    if (before && before === commit()) return printResult({ ok: true, ...base, changed: false }, args.json, (r) => `This clone is already the same as on GitHub (version ${r.installed}).`);
  }
  patchState({ update: { latest: latest.version, notes: latest.notes, checkedAt: new Date().toISOString() } });
  printResult({ ok: true, ...base, changed: true, ...detail, after: plan.after, undo: how.method === 'copy' && earlier(detail.version) ? 'update --undo --yes' : null }, args.json, (r) => [
    r.version === r.installed ? `Downloaded ${info.name} ${r.version} fresh. ${r.keeps}` : `Updated ${info.name}: ${r.installed} -> ${r.version}. ${r.keeps}`, ...r.notes.map((n) => `  - ${n}`), r.after,
  ].join('\n'));
}
