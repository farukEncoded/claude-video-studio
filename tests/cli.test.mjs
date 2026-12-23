// CLI smoke tests. They run in a throwaway VIDEO_STUDIO_HOME and need no video tools installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio', 'scripts', 'studio.mjs');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-test-'));
const env = { ...process.env, VIDEO_STUDIO_HOME: HOME, GEMINI_API_KEY: '', GOOGLE_API_KEY: '', ELEVENLABS_API_KEY: '', XI_API_KEY: '' };
const run = (...args) => spawnSync(process.execPath, [STUDIO, ...args], { env, encoding: 'utf8', cwd: HOME, timeout: 60000 });
const runJson = (...args) => { const r = run(...args, '--json'); return { ...r, data: JSON.parse(r.stdout) }; };

test.after(() => dropFolder(HOME, { patience: 8000 }));

test('help lists the main commands', () => {
  const r = run('help');
  assert.equal(r.status, 0);
  for (const c of ['doctor', 'setup', 'keys', 'config', 'new', 'music', 'tts', 'build', 'render', 'caption', 'export']) assert.match(r.stdout, new RegExp(`\\b${c}\\b`));
});

test('unknown command fails with a JSON error and a fix', () => {
  const r = run('nope', '--json');
  assert.equal(r.status, 1);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, false);
  assert.match(j.error, /Unknown command/);
  assert.ok(j.fix);
});

test('config set/get/reset round trip in the user preset', () => {
  assert.equal(run('config', 'set', 'languages', 'es').status, 0);
  assert.equal(run('config', 'set', 'brand.colors', '["#FF5A1F"]').status, 0);
  const g = runJson('config', 'show');
  assert.deepEqual(g.data.defaults.languages, ['es']);
  assert.deepEqual(g.data.defaults.brand.colors, ['#FF5A1F']);
  assert.equal(run('config', 'reset').status, 0);
  assert.deepEqual(runJson('config', 'show').data.defaults.languages, ['en']);
});

test('named presets save nested values and can be used', () => {
  assert.equal(run('preset', 'save', 'client-a', 'style=luxury', 'voice.gender=male').status, 0);
  const s = runJson('preset', 'show', 'client-a');
  assert.equal(s.data.preset.style, 'luxury');
  assert.equal(s.data.preset.voice.gender, 'male');
  assert.equal(s.data.effective.voice.gender, 'male');
  assert.equal(run('preset', 'delete', 'client-a').status, 0);
});

test('keys status never prints values and reports where to get keys', () => {
  fs.writeFileSync(path.join(HOME, '.env'), 'GEMINI_API_KEY=test-secret-value-123\n');
  const r = runJson('keys', 'status');
  assert.ok(!r.stdout.includes('test-secret-value-123'));
  const gem = r.data.keys.find((k) => k.name === 'GEMINI_API_KEY');
  assert.equal(gem.set, true);
  assert.ok(gem.getUrl.startsWith('https://'));
  fs.rmSync(path.join(HOME, '.env'));
});

test('check refuses a folder that is not a project', () => {
  const r = run('check', HOME, '--json');
  assert.equal(r.status, 1);
  assert.match(JSON.parse(r.stdout).error, /No index.html/);
});
