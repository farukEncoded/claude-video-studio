// Self-update, tested against a stand-in for GitHub on this computer: nothing here goes online.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compareVersions, notesBetween, installMethod, updatePlan, syncDir } from '../skills/video-studio/scripts/lib/update.mjs';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills', 'video-studio');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'vs-update-')));
const NEWS = '# Changelog\n\n## 9.1.0 (2030-01-01)\n- **Faster** renders\n  on every computer\n- New `looks`\n  - a detail that is not shown\n\n## 9.0.0\n- Older change\n\n## 0.0.1\n- Ancient\n';
let server; let base; let hits = [];

/** A copy of this skill with only what the updater needs, so the tests stay quick. */
function skillCopy(dir, version, extra = {}) {
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  for (const f of ['SKILL.md', 'version.json']) fs.copyFileSync(path.join(SKILL, f), path.join(dir, f));
  fs.cpSync(path.join(SKILL, 'scripts'), path.join(dir, 'scripts'), { recursive: true });
  fs.cpSync(path.join(SKILL, 'presets'), path.join(dir, 'presets'), { recursive: true });
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ ...v, version }));
  for (const [f, text] of Object.entries(extra)) fs.writeFileSync(path.join(dir, f), text);
  return dir;
}

const tar = (parent, folder, out) => {
  const r = spawnSync('tar', ['-czf', path.basename(out), folder], { cwd: parent, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  fs.renameSync(path.join(parent, path.basename(out)), out);
};

test.before(async () => {
  const release = path.join(TMP, 'release', 'claude-video-studio-9.1.0');
  skillCopy(path.join(release, 'skills', 'video-studio'), '9.1.0', { 'new-file.md': 'hello' });
  tar(path.join(TMP, 'release'), 'claude-video-studio-9.1.0', path.join(TMP, 'good.tar.gz'));
  const wrong = path.join(TMP, 'wrong', 'other-1');
  skillCopy(path.join(wrong, 'skills', 'video-studio'), '9.1.0', { 'SKILL.md': '---\nname: something-else\n---\n' });
  tar(path.join(TMP, 'wrong'), 'other-1', path.join(TMP, 'wrong.tar.gz'));
  server = http.createServer((req, res) => {
    hits.push(req.url);
    if (req.url === '/skills/video-studio/version.json') return res.end(JSON.stringify({ name: 'video-studio', version: '9.1.0' }));
    if (req.url === '/CHANGELOG.md') return res.end(NEWS);
    if (/^\/(good|wrong)\.tar\.gz$/.test(req.url)) return res.end(fs.readFileSync(path.join(TMP, req.url.slice(1))));
    if (req.url === '/refused.tar.gz') { res.statusCode = 403; return res.end('GitHub access to this repository is not enabled for this session'); }
    // Single files, as raw.githubusercontent.com gives them. /half has a list with a file that is not there, /odd one that points outside.
    const [, kind, file] = req.url.match(/^\/(files|half|odd)\/(.+)$/) || []; const at = kind && path.join(release, file);
    if (kind && file === 'skills/video-studio/files.txt') return res.end(`${fs.readdirSync(path.dirname(at), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(path.dirname(at), path.join(e.parentPath, e.name)).replace(/\\/g, '/')).join('\n')}\n${{ files: '', half: 'gone.md\n', odd: '../../outside.txt\n' }[kind]}`);
    if (kind && fs.existsSync(at)) return res.end(fs.readFileSync(at));
    res.statusCode = 404; res.end('no');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); dropFolder(TMP, { patience: 8000 }); });

/** The server lives in this process, so the command must not block it: spawn, not spawnSync. */
function studio(dir, home, args, env = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(dir, 'scripts', 'studio.mjs'), ...args, '--json'], {
      env: { ...process.env, VIDEO_STUDIO_HOME: home, HOME: home, USERPROFILE: home, STUDIO_UPDATE_BASE: base, STUDIO_UPDATE_ARCHIVE: `${base}/good.tar.gz`, STUDIO_NO_UPDATE_CHECK: '', ...env },
    });
    let out = ''; let err = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
    c.on('close', (status) => { let data = null; try { data = JSON.parse(out); } catch { /* shown by the assert */ } resolve({ status, data, out, err }); });
  });
}
const installed = (name, version = '0.0.9', under = '') => {
  const dir = skillCopy(path.join(TMP, name, under, 'skills', 'video-studio'), version, { 'old-file.md': 'bye' });
  const home = path.join(TMP, name, 'home');
  fs.mkdirSync(home, { recursive: true });
  return { dir, home };
};

test('versions are compared by number', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('0.3.0-beta', '0.3.1'), -1);
});

test('notes are the main points of every release in between', () => {
  assert.deepEqual(notesBetween(NEWS, '0.1.0', '9.1.0'), ['Faster renders on every computer', 'New looks', 'Older change']);
  assert.deepEqual(notesBetween(NEWS, '9.0.0', '9.1.0'), ['Faster renders on every computer', 'New looks']);
  assert.deepEqual(notesBetween('', '1.0.0', '2.0.0'), []);
});

test('the way it was installed decides how it is updated', () => {
  const at = (p) => installMethod(path.join(TMP, 'm', ...p.split('/')), 'video-studio').method;
  assert.equal(at('.claude/plugins/cache/video-studio/video-studio/0.2.0/skills/video-studio'), 'plugin');
  assert.equal(at('.claude/skills/synced/video-studio'), 'claude-app');
  assert.equal(at('.agents/skills/video-studio'), 'npx-skills');
  assert.equal(at('.claude/skills/video-studio'), 'copy');
  const info = { name: 'video-studio', version: '1.0.0', repo: 'o/r' };
  assert.deepEqual(updatePlan({ info, how: { method: 'plugin' } }).steps, [['plugin', 'marketplace', 'update', 'video-studio'], ['plugin', 'update', 'video-studio@video-studio']]);
  assert.match(updatePlan({ info, how: { method: 'claude-app' } }).manual, /releases\/latest\/download\/video-studio\.zip/);
  assert.equal(updatePlan({ info, how: { method: 'clone', root: '/x' } }).steps[0].join(' '), 'pull --ff-only');
});

test('syncDir makes the folder match, and writes version.json last', () => {
  const a = path.join(TMP, 'sync-a'); const b = path.join(TMP, 'sync-b');
  fs.mkdirSync(path.join(a, 'deep'), { recursive: true }); fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(a, 'version.json'), '{}'); fs.writeFileSync(path.join(a, 'deep', 'x.txt'), 'new');
  fs.writeFileSync(path.join(b, 'gone.txt'), 'old');
  const r = syncDir(a, b);
  assert.deepEqual(r.removed, ['gone.txt']);
  assert.equal(fs.readFileSync(path.join(b, 'deep', 'x.txt'), 'utf8'), 'new');
  assert.ok(!fs.existsSync(path.join(b, 'gone.txt')));
});

test('a copied skill: look first, then update, keep settings, and go back', async () => {
  const { dir, home } = installed('copy');
  fs.writeFileSync(path.join(home, 'config.json'), '{"defaults":{"style":"luxury"}}');
  fs.writeFileSync(path.join(home, '.env'), 'GEMINI_API_KEY=keep-me\n');
  const look = await studio(dir, home, ['update']);
  assert.equal(look.status, 0, look.out + look.err);
  assert.equal(look.data.dryRun, true);
  assert.equal(look.data.updateAvailable, true);
  assert.equal(look.data.installedAs, 'copy');
  assert.deepEqual(look.data.notes.slice(0, 2), ['Faster renders on every computer', 'New looks']);
  assert.ok(fs.existsSync(path.join(dir, 'old-file.md')), 'looking changes nothing');

  const done = await studio(dir, home, ['update', '--yes']);
  assert.equal(done.status, 0, done.out + done.err);
  assert.equal(done.data.version, '9.1.0');
  assert.ok(fs.existsSync(path.join(dir, 'new-file.md')));
  assert.ok(!fs.existsSync(path.join(dir, 'old-file.md')));
  assert.equal(fs.readFileSync(path.join(home, '.env'), 'utf8'), 'GEMINI_API_KEY=keep-me\n');
  assert.match(fs.readFileSync(path.join(home, 'config.json'), 'utf8'), /luxury/);
  assert.equal((await studio(dir, home, ['version'])).data.version, '9.1.0');
  assert.equal((await studio(dir, home, ['update', '--yes'])).data.changed, false);

  fs.rmSync(path.join(dir, 'new-file.md'));
  const fresh = await studio(dir, home, ['update', '--fresh', '--yes']);
  assert.equal(fresh.data.changed, true, fresh.out + fresh.err);
  assert.ok(fs.existsSync(path.join(dir, 'new-file.md')), 'a fresh download repairs it');
  assert.equal(fresh.data.undo, 'update --undo --yes', 'and the earlier version is still there to go back to');

  const back = await studio(dir, home, ['update', '--undo', '--yes']);
  assert.equal(back.data.version, '0.0.9');
  assert.match((await studio(dir, home, ['update', '--undo'])).data.error, /no earlier version/);
  assert.ok(fs.existsSync(path.join(dir, 'old-file.md')));
  assert.equal((await studio(dir, home, ['version'])).data.version, '0.0.9');
});

test('a folder shared through the skills tool: a fresh download repairs it, although the version is the same', async () => {
  const { dir, home } = installed('shared', '9.1.0', '.agents');
  fs.writeFileSync(path.join(dir, 'SKILL.md'), 'damaged');
  const look = await studio(dir, home, ['update', '--fresh']);
  assert.equal(look.data.installedAs, 'npx-skills', look.out + look.err);
  assert.ok(!look.data.will.join(' ').includes('skills update'), 'that would only say "up to date"');
  const r = await studio(dir, home, ['update', '--fresh', '--yes']);
  assert.equal(r.data?.changed, true, r.out + r.err);
  assert.match(fs.readFileSync(path.join(dir, 'SKILL.md'), 'utf8'), /^name: video-studio$/m);
  assert.ok(fs.existsSync(path.join(dir, 'new-file.md')));
  assert.equal(r.data.undo, null);
});

test('a git clone is pulled, never written over, and only counts as changed when it did', async () => {
  const git = (cwd, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const origin = path.join(TMP, 'origin'); const root = path.join(TMP, 'clone'); const home = path.join(TMP, 'clone-home');
  const src = skillCopy(path.join(origin, 'skills', 'video-studio'), '0.0.9');
  fs.cpSync(path.join(ROOT, '.claude-plugin'), path.join(origin, '.claude-plugin'), { recursive: true });
  git(origin, 'init', '-q'); git(origin, 'add', '-A'); git(origin, 'commit', '-q', '-m', 'one');
  git(TMP, 'clone', '-q', origin, root); git(root, 'config', 'core.autocrlf', 'false');
  const dir = path.join(root, 'skills', 'video-studio');
  skillCopy(src, '9.1.0', { 'new-file.md': 'hello' }); git(origin, 'add', '-A'); git(origin, 'commit', '-q', '-m', 'two');

  fs.appendFileSync(path.join(dir, 'SKILL.md'), 'my own line\n');
  const mine = await studio(dir, home, ['update', '--yes']);
  assert.match(mine.data?.error || '', /your own changes/, mine.out + mine.err);
  git(root, 'checkout', '-q', '--', '.');

  const done = await studio(dir, home, ['update', '--yes']);
  assert.deepEqual([done.data?.installedAs, done.data?.changed, done.data?.version], ['clone', true, '9.1.0'], done.out + done.err);
  assert.ok(fs.existsSync(path.join(dir, 'new-file.md')));
  const again = await studio(dir, home, ['update', '--fresh', '--yes']);
  assert.equal(again.data?.changed, false, again.out + again.err);

  // the history on GitHub was written anew: say how to get a fresh copy, not the pull that just failed
  git(origin, 'commit', '-q', '--amend', '-m', 'two, said differently');
  const apart = await studio(dir, home, ['update', '--fresh', '--yes']);
  assert.match(apart.data?.error || '', /history differs/, apart.out + apart.err);
  assert.match(apart.data?.fix || '', /git clone https:/);
});

test('a download that is not this skill never replaces anything', async () => {
  const { dir, home } = installed('wrongdl');
  const r = await studio(dir, home, ['update', '--yes'], { STUDIO_UPDATE_ARCHIVE: `${base}/wrong.tar.gz` });
  assert.equal(r.status, 1);
  assert.match(r.data.error, /not this skill/);
  assert.ok(fs.existsSync(path.join(dir, 'old-file.md')));
  const gone = await studio(dir, home, ['update', '--yes'], { STUDIO_UPDATE_ARCHIVE: `${base}/missing.tar.gz` });
  assert.match(gone.data.error, /Could not download/);
});

test('where archives are refused (Claude in the cloud), the files come one by one', async () => {
  const one = (kind) => ({ STUDIO_UPDATE_BASE: `${base}/${kind}`, STUDIO_UPDATE_ARCHIVE: `${base}/refused.tar.gz` });
  const { dir, home } = installed('single');
  for (const kind of ['half', 'odd']) {
    const bad = await studio(dir, home, ['update', '--yes'], one(kind));
    assert.match(bad.data?.error || '', /Could not download the new version: HTTP 403/, bad.out + bad.err);
    assert.ok(fs.existsSync(path.join(dir, 'old-file.md')) && !fs.existsSync(path.join(dir, 'new-file.md')), `${kind}: nothing was changed`);
  }
  const r = await studio(dir, home, ['update', '--yes'], one('files'));
  assert.deepEqual([r.data?.changed, r.data?.version], [true, '9.1.0'], r.out + r.err);
  assert.ok(fs.existsSync(path.join(dir, 'new-file.md')) && !fs.existsSync(path.join(dir, 'old-file.md')));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'scripts', 'lib', 'net.mjs')), fs.readFileSync(path.join(SKILL, 'scripts', 'lib', 'net.mjs')));
});

test('start offers an update once a day, and respects skip, later and off', async () => {
  const { dir, home } = installed('offer');
  hits = [];
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ version: 1, defaults: {}, presets: {}, tools: { ffmpeg: '/usr/bin/ffmpeg' } }));   // as the installer leaves it
  const first = await studio(dir, home, ['start']);
  assert.equal(first.data.update?.latest, '9.1.0', first.out + first.err);
  assert.equal(first.data.firstRun, true, 'installing is not the same as having been here');
  const again = await studio(dir, home, ['start']);
  assert.equal(again.data.update?.latest, '9.1.0');
  assert.equal(again.data.firstRun, false);
  assert.equal(hits.filter((h) => /version\.json/.test(h)).length, 1, 'asked GitHub once');
  await studio(dir, home, ['update', '--later']);
  assert.equal((await studio(dir, home, ['start'])).data.update, null);
  const s = path.join(home, 'state.json');
  fs.writeFileSync(s, JSON.stringify({ ...JSON.parse(fs.readFileSync(s, 'utf8')), update: { latest: '9.1.0', checkedAt: new Date().toISOString() } }));
  await studio(dir, home, ['update', '--skip']);
  assert.equal((await studio(dir, home, ['start'])).data.update, null);
  const off = installed('off');
  hits = [];
  const quiet = await studio(off.dir, off.home, ['start'], { STUDIO_NO_UPDATE_CHECK: '1' });
  assert.equal(quiet.data.update, null);
  assert.equal(hits.length, 0, 'no request when turned off');
});

test('offline is quiet at the start and clear when asked', async () => {
  const { dir, home } = installed('offline');
  const env = { STUDIO_UPDATE_BASE: 'http://127.0.0.1:9' };
  assert.equal((await studio(dir, home, ['start'], env)).data.update, null);
  const r = await studio(dir, home, ['update'], env);
  assert.equal(r.status, 1);
  assert.match(r.data.error, /Could not reach GitHub/);
});
