import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LICENSE_SETS, licenseSet, searchUrl, normalizeTrack, rankTracks, fallbackQueries, extFor, creditsMarkdown,
} from '../skills/video-studio/scripts/lib/music.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio', 'scripts', 'studio.mjs');

const raw = (over = {}) => ({
  id: '3b4580e1-1454-4b4c-a03a-e03bf4af0849', title: 'Upbeat Corporate', creator: 'Soundrider/Dope', license: 'by',
  license_version: '3.0', license_url: 'https://creativecommons.org/licenses/by/3.0/', duration: 100000, filetype: 'mp32',
  source: 'jamendo', provider: 'jamendo', url: 'https://prod-1.storage.jamendo.com/?trackid=1670486&format=mp32',
  foreign_landing_url: 'https://www.jamendo.com/track/1670486', genres: ['corporate'], tags: [{ name: 'upbeat' }], ...over,
});

test('licence sets never include non-commercial or no-derivatives licences', () => {
  for (const set of Object.values(LICENSE_SETS)) for (const l of set) assert.ok(!/nc|nd/.test(l), l);
  assert.deepEqual(licenseSet('free'), ['cc0', 'pdm']);
  assert.deepEqual(licenseSet(), ['cc0', 'pdm', 'by']);
  assert.throws(() => licenseSet('anything'), /Unknown licence/);
});

test('searchUrl searches music libraries for music, and Freesound for sound effects', () => {
  const m = new URL(searchUrl({ q: 'calm piano' }));
  assert.equal(m.searchParams.get('q'), 'calm piano');
  assert.equal(m.searchParams.get('license'), 'cc0,pdm,by');
  assert.equal(m.searchParams.get('source'), 'jamendo,ccmixter,wikimedia_audio');
  assert.equal(m.searchParams.get('mature'), 'false');
  const s = new URL(searchUrl({ q: 'whoosh', sfx: true, licenses: LICENSE_SETS.free }));
  assert.equal(s.searchParams.get('category'), null);
  assert.equal(s.searchParams.get('source'), 'freesound');
  assert.equal(s.searchParams.get('license'), 'cc0,pdm');
});

test('normalizeTrack builds the credit line and flags what needs credit', () => {
  const t = normalizeTrack(raw());
  assert.equal(t.seconds, 100);
  assert.equal(t.licenseName, 'CC BY 3.0');
  assert.equal(t.needsCredit, true);
  assert.equal(t.shareAlike, false);
  assert.equal(t.source, 'Jamendo');
  assert.match(t.credit, /^"Upbeat Corporate" by Soundrider\/Dope, CC BY 3\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/3\.0\/\), via Jamendo: https:\/\/www\.jamendo\.com\/track\/1670486$/);
  const pd = normalizeTrack(raw({ license: 'cc0', license_version: '1.0' }));
  assert.equal(pd.licenseName, 'CC0');
  assert.equal(pd.needsCredit, false);
  assert.equal(normalizeTrack(raw({ license: 'by-sa' })).shareAlike, true);
});

test('rankTracks drops unusable licences and puts tracks long enough for the video first', () => {
  const tracks = [
    normalizeTrack(raw({ id: 'a', duration: 12000 })),
    normalizeTrack(raw({ id: 'b', license: 'by-nc' })),
    normalizeTrack(raw({ id: 'c', duration: 95000 })),
    normalizeTrack(raw({ id: 'd', url: null })),
    normalizeTrack(raw({ id: 'midi', filetype: 'mid', license: 'cc0' })),
    normalizeTrack(raw({ id: 'e', duration: 40000, license: 'by-sa' })),
  ];
  const r = rankTracks(tracks, { length: 30 });
  assert.deepEqual(r.map((t) => t.id), ['c', 'e', 'a']);
  assert.equal(r[0].fits, true);
  assert.equal(r[2].fits, false);
  const sfx = rankTracks([normalizeTrack(raw({ id: 'long', duration: 30000 })), normalizeTrack(raw({ id: 'short', duration: 900 }))], { sfx: true });
  assert.deepEqual(sfx.map((t) => t.id), ['short', 'long']);
});

test('fallbackQueries widens the search step by step', () => {
  assert.deepEqual(fallbackQueries('upbeat happy corporate pop'), ['upbeat happy corporate pop', 'upbeat happy', 'upbeat', 'happy', 'upbeat instrumental']);
  assert.deepEqual(fallbackQueries('whoosh', true), ['whoosh']);
});

test('extFor picks the extension from the content type, then the file type', () => {
  assert.equal(extFor('audio/mpeg', 'mp32'), '.mp3');
  assert.equal(extFor('audio/ogg', ''), '.ogg');
  assert.equal(extFor('audio/x-wav'), '.wav');
  assert.equal(extFor('application/octet-stream', 'flac'), '.flac');
  assert.equal(extFor('', 'mp32'), '.mp3');
});

test('creditsMarkdown starts the file once and never repeats a line', () => {
  const e = { role: 'Music', credit: '"A" by B, CC BY 4.0, via Jamendo' };
  const one = creditsMarkdown('', e);
  assert.match(one, /^# Credits/);
  assert.equal(creditsMarkdown(one, e), one);
  const two = creditsMarkdown(one, { role: 'Sound effect', credit: '"W" by X, CC0, via Freesound' });
  assert.equal(two.split('\n').filter((l) => l.startsWith('- ')).length, 2);
});

test('music CLI explains itself and rejects a bad id without going online', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-music-'));
  const run = (...a) => spawnSync(process.execPath, [STUDIO, ...a, '--json'], { encoding: 'utf8', env: { ...process.env, VIDEO_STUDIO_HOME: home }, timeout: 30000 });
  try {
    const none = run('music');
    assert.equal(none.status, 1);
    assert.match(JSON.parse(none.stdout).fix, /music search/);
    const bad = run('music', 'get', 'not-an-id');
    assert.equal(bad.status, 1);
    assert.match(JSON.parse(bad.stdout).error, /Which track/);
    const noProject = run('music', 'search', 'calm', '--project', home);
    assert.equal(noProject.status, 1);
    assert.match(JSON.parse(noProject.stdout).error, /No project\.json/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
