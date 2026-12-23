import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { searchUrl, normalizeTrack, normalizeCcmixter, rankTracks, extFor } from '../skills/video-studio/scripts/lib/music.mjs';
import { LICENSE_SETS } from '../skills/video-studio/scripts/lib/library.mjs';
import { searchPieces, normalizePiece } from '../skills/video-studio/scripts/lib/catalog.mjs';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio');
const STUDIO = path.join(SKILL, 'scripts', 'studio.mjs');
const PICKS = JSON.parse(fs.readFileSync(path.join(SKILL, 'presets', 'music-picks.json'), 'utf8')).pieces;

const raw = (over = {}) => ({
  id: '3b4580e1-1454-4b4c-a03a-e03bf4af0849', title: 'Upbeat Corporate', creator: 'Soundrider/Dope', license: 'by',
  license_version: '3.0', license_url: 'https://creativecommons.org/licenses/by/3.0/', duration: 100000, filetype: 'mp32',
  source: 'jamendo', provider: 'jamendo', url: 'https://prod-1.storage.jamendo.com/?trackid=1670486&format=mp32',
  foreign_landing_url: 'https://www.jamendo.com/track/1670486', genres: ['corporate'], tags: [{ name: 'upbeat' }], ...over,
});

test('searchUrl searches music libraries for music, and Freesound for sound effects', () => {
  const m = new URL(searchUrl({ q: 'calm piano' }));
  assert.equal(m.searchParams.get('q'), 'calm piano');
  assert.equal(m.searchParams.get('license'), 'cc0,pdm,by');
  assert.equal(m.searchParams.get('source'), 'jamendo,ccmixter,wikimedia_audio');
  assert.equal(m.searchParams.get('mature'), 'false');
  const s = new URL(searchUrl({ q: 'whoosh', sfx: true, licenses: LICENSE_SETS.free }));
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

test('normalizeCcmixter reads the playable file, its length and licence', () => {
  const t = normalizeCcmixter({
    upload_id: 12, upload_name: 'Sunny Day', user_name: 'ann', license_url: 'http://creativecommons.org/licenses/by/3.0/', file_page_url: 'http://ccmixter.org/files/ann/12',
    files: [{ download_url: 'http://ccmixter.org/content/ann/x.zip', file_format_info: { 'default-ext': 'zip' } }, { download_url: 'http://ccmixter.org/content/ann/x.mp3', file_format_info: { 'default-ext': 'mp3', ps: '3:05' } }],
  });
  assert.equal(t.id, 'ccm-12');
  assert.equal(t.seconds, 185);
  assert.equal(t.license, 'by');
  assert.equal(t.file, 'https://ccmixter.org/content/ann/x.mp3');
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

test('the music shortlist is well formed', () => {
  assert.ok(PICKS.length >= 120, `${PICKS.length} tracks`);
  const seen = new Set();
  for (const p of PICKS) {
    assert.ok(p.title && /\.mp3$/i.test(p.filename) && /^[A-Z0-9]+$/.test(p.isrc) && /^\d+:\d\d/.test(p.length) && p.feel !== undefined, JSON.stringify(p));
    assert.ok(!seen.has(p.isrc), `${p.title} twice`);
    seen.add(p.isrc);
  }
});

test('a mood search gives fitting tracks, long enough, and nothing gloomy unless asked', () => {
  for (const q of ['upbeat', 'warm acoustic', 'corporate', 'calm', 'energetic', 'playful kids', 'luxury']) {
    const r = searchPieces(PICKS, q, { length: 20, count: 5 });
    assert.ok(r.length >= 4, `${q}: ${r.length} results`);
    for (const t of r) {
      assert.ok(t.seconds >= 20, `${q}: ${t.title} is too short`);
      assert.ok(!t.tags.some((x) => ['Dark', 'Eerie', 'Unnerving', 'Horror', 'Holiday'].includes(x)), `${q}: ${t.title} ${t.tags}`);
    }
  }
  assert.ok(searchPieces(PICKS, 'christmas', { length: 20 }).every((t) => t.tags.includes('Holiday')));
  assert.ok(searchPieces(PICKS, 'horror', { length: 20 })[0].tags.some((x) => /Eerie|Horror|Dark/.test(x)));
  assert.ok(searchPieces(PICKS, 'impact', { length: 5, count: 3 }).some((t) => t.seconds < 45), 'a short logo gets a short sting');
  assert.deepEqual(searchPieces(PICKS, 'xyzzy', { length: 20 }), []);
});

test('catalogue tracks carry the credit text their author asks for', () => {
  const t = normalizePiece({ title: 'Carefree', filename: 'Carefree.mp3', length: '00:03:25', bpm: '96', feel: 'Bouncy, Bright', instruments: 'Ukulele, Guitar', genre: '5', isrc: 'USUAN1400037' });
  assert.equal(t.id, 'inc-USUAN1400037');
  assert.equal(t.seconds, 205);
  assert.equal(t.credit, '"Carefree" Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0, http://creativecommons.org/licenses/by/4.0/');
  assert.equal(t.needsCredit, true);
  assert.equal(new URL(t.file).pathname, '/music/royalty-free/mp3-royaltyfree/Carefree.mp3');
});

test('extFor picks the extension from the content type, then the file type', () => {
  assert.equal(extFor('audio/mpeg', 'mp32'), '.mp3');
  assert.equal(extFor('audio/ogg', ''), '.ogg');
  assert.equal(extFor('audio/x-wav'), '.wav');
  assert.equal(extFor('application/octet-stream', 'flac'), '.flac');
  assert.equal(extFor('', 'mp32'), '.mp3');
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
  } finally { dropFolder(home, { patience: 8000 }); }
});
