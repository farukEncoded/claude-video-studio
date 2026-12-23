import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SOUNDS, soundWav, findSounds, soundPlan } from '../skills/video-studio/scripts/lib/sounds.mjs';
import { applyChange } from '../skills/video-studio/scripts/lib/revise.mjs';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio', 'scripts', 'studio.mjs');

test('every built-in sound is a clean stereo WAV, the same each time', () => {
  for (const [id, s] of Object.entries(SOUNDS)) {
    const b = soundWav(id);
    assert.equal(b.toString('ascii', 0, 4), 'RIFF', id);
    assert.equal(b.readUInt16LE(22), 2, `${id}: stereo`);
    assert.equal(b.readUInt32LE(24), 48000, `${id}: 48 kHz`);
    assert.equal((b.length - 44) / 4, Math.round(s.seconds * 48000), `${id}: length`);
    let peak = 0;
    for (let i = 44; i < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
    assert.ok(Math.abs(peak / 32767 - s.level) < 0.01, `${id}: peak ${peak / 32767}`);
    assert.ok(Math.abs(b.readInt16LE(b.length - 2)) < 40, `${id}: ends in silence, no click`);
    assert.ok(b.equals(soundWav(id)), `${id}: repeatable`);
  }
});

test('a sound search finds built-in sounds first', () => {
  assert.equal(findSounds('soft whoosh')[0].id, 'own-whoosh');
  assert.equal(findSounds('camera click')[0].id, 'own-shutter');
  assert.equal(findSounds('logo impact')[0].id, 'own-hit');
  assert.deepEqual(findSounds('applause'), []);
  assert.ok(findSounds('pop').every((s) => !s.needsCredit));
});

test('sounds follow what moves, and step back under a voice', () => {
  const slots = [{ id: 'hook', start: 0, duration: 3 }, { id: 'value', start: 3, duration: 6 }, { id: 'offer', start: 9, duration: 3 }, { id: 'cta', start: 12, duration: 3 }];
  const pj = { template: 'ad', look: { layout: 'sticker' }, copy: { hookLine1: 'A', point1: 'a', point2: 'b', point3: 'c', offerMain: '2 for 1', ctaText: 'Go' } };
  const plan = soundPlan(pj, slots); const of = (id) => plan.filter((s) => s.id === id);
  assert.deepEqual(of('whoosh').map((s) => s.at), [2.85, 8.85, 11.85]);
  assert.equal(of('pop').length, 3);
  assert.equal(of('hit')[0].at, 9.3);
  assert.equal(of('click')[0].at, 13.3);
  assert.equal(of('swish').length, 0, 'no second headline, no swish');
  assert.ok(soundPlan({ ...pj, voice: { file: 'v.wav' } }, slots)[0].volume < plan[0].volume);
  assert.equal(soundPlan({ ...pj, look: { layout: 'luxe' } }, slots).filter((s) => s.id === 'pop').length, 0);
  assert.equal(soundPlan({ ...pj, copy: { ...pj.copy, point2: '', point3: '' } }, slots).filter((s) => s.id === 'pop').length, 0, 'one statement is not a list');
  const intro = soundPlan({ template: 'intro', look: {} }, [{ id: 'reveal', start: 0, duration: 5 }]);
  assert.deepEqual(intro.map((s) => s.id), ['riser', 'hit']);
  assert.ok(intro[0].at + SOUNDS.riser.seconds <= intro[1].at + 0.05, 'the riser ends as the logo lands');
  assert.deepEqual(soundPlan({ template: 'montage' }, slots), []);
});

test('sounds are switched with one word and placed without the internet', () => {
  const pj = { scenes: [] };
  applyChange(pj, 'sounds', 'on'); assert.equal(pj.sounds, 'on');
  applyChange(pj, 'sounds', 'off'); assert.equal(pj.sounds, 'off');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-sounds-'));
  try {
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ template: 'ad', scenes: [{ id: 'hook', duration: 3 }] }));
    const run = (...a) => JSON.parse(spawnSync(process.execPath, [STUDIO, ...a, '--json'], { encoding: 'utf8', env: { ...process.env, VIDEO_STUDIO_HOME: dir }, timeout: 30000 }).stdout);
    assert.equal(run('music', 'search', 'whoosh', '--sfx').results[0].id, 'own-whoosh');
    run('music', 'get', 'own-pop', '--project', dir, '--at', '1.5'); run('music', 'get', 'own-pop', '--project', dir, '--at', 'cta'); run('music', 'get', 'own-pop', '--project', dir, '--at', 'cta', '--volume', '0.3');
    const { sfx } = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'));
    assert.deepEqual(sfx.map((s) => [s.at, s.volume]), [[1.5, 0.6], ['cta', 0.3]], 'the same sound can play twice');
    assert.ok(fs.existsSync(path.join(dir, 'assets', 'audio', 'sounds', 'pop.wav')));
    assert.match(run('music', 'get', 'own-nope', '--project', dir).fix, /whoosh/);
  } finally { dropFolder(dir, { patience: 8000 }); }
});
