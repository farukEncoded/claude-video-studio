// Free photos and the shared library code. The network is replaced by a stand-in, so nothing goes online.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-library-'));
process.env.VIDEO_STUDIO_HOME = HOME;
const lib = await import('../skills/video-studio/scripts/lib/library.mjs');
const { rankPhotos, shapeOf, normalizeImage, cmdPhotos } = await import('../skills/video-studio/scripts/lib/photos.mjs');
const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });
test.after(() => dropFolder(HOME, { patience: 8000 }));

const answer = (data, { status = 200, headers = {} } = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });

test('licence sets never include non-commercial or no-derivatives licences', () => {
  for (const set of Object.values(lib.LICENSE_SETS)) for (const l of set) assert.ok(!/nc|nd/.test(l), l);
  assert.deepEqual(lib.licenseSet('free'), ['cc0', 'pdm']);
  assert.deepEqual(lib.licenseSet(), ['cc0', 'pdm', 'by']);
  assert.throws(() => lib.licenseSet('anything'), /Unknown licence/);
  assert.equal(lib.commonsLicenseFilter(lib.licenseSet('free')), 'haslicense:unrestricted');
  assert.equal(lib.commonsLicenseFilter(lib.licenseSet('credit')), 'haslicense:unrestricted|attribution');
});

test('parseLicense understands links, names and codes', () => {
  assert.deepEqual(lib.parseLicense('https://creativecommons.org/licenses/by-sa/4.0/'), { license: 'by-sa', version: '4.0' });
  assert.deepEqual(lib.parseLicense('cc-by-3.0'), { license: 'by', version: '3.0' });
  assert.equal(lib.parseLicense('CC BY-NC 2.0').license, 'by-nc');
  assert.equal(lib.parseLicense('https://creativecommons.org/publicdomain/zero/1.0/').license, 'cc0');
  assert.equal(lib.parseLicense('Public domain').license, 'pdm');
  assert.ok(!lib.ALLOWED.has(lib.parseLicense('CC BY-NC 2.0').license));
});

test('a search uses the two words that say most, then one', () => {
  assert.deepEqual(lib.openverseQueries('fresh bread bakery'), ['fresh bread', 'fresh']);
  assert.deepEqual(lib.openverseQueries('whoosh'), ['whoosh']);
  assert.ok(lib.wordScore('fresh bread', 'Fresh Bread on a table') > lib.wordScore('fresh bread', 'A table', ['bread']));
});

test('an answer is remembered, and an old one is better than none', async () => {
  const url = 'https://example.org/list'; let calls = 0;
  globalThis.fetch = async () => { calls++; return answer({ n: 1 }, { headers: { 'x-ratelimit-available-anon_search': '7' } }); };
  const a = await lib.getJson(url, { cache: true });
  assert.equal(a.left, 7);
  const b = await lib.getJson(url, { cache: true });
  assert.equal(b.cached, true);
  assert.equal(calls, 1);
  const dir = path.join(HOME, 'cache', 'library');
  const file = path.join(dir, fs.readdirSync(dir)[0]);
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), at: Date.now() - 90 * 86400e3 }));
  globalThis.fetch = async () => { throw Object.assign(new Error('offline'), { cause: { code: 'ENOTFOUND' } }); };
  assert.deepEqual((await lib.getJson(url, { cache: true })).data, { n: 1 });
  await assert.rejects(lib.getJson('https://example.org/other', { cache: true }), /Could not reach/);
});

test('a used-up daily limit is reported as such, a busy server is asked again', async () => {
  globalThis.fetch = async () => answer({}, { status: 429 });
  await assert.rejects(lib.getJson('https://example.org/limit'), (e) => e.limit === true);
  let n = 0;
  globalThis.fetch = async () => (++n < 2 ? answer({ error: { code: 'cirrussearch-too-busy-error' } }) : answer({ ok: 1 }));
  assert.deepEqual((await lib.getJson('https://example.org/busy', { tries: 3 })).data, { ok: 1 });
  assert.equal(n, 2);
});

test('credits follow the project and keep lines people wrote', () => {
  const pj = { music: { file: 'a.mp3', credit: { line: '"A" by B, CC BY 4.0' } }, sfx: [{ file: 'w.mp3', credit: { line: '"W" by X, CC0' } }], media: { heroImage: 'h.jpg' }, mediaCredits: { heroImage: { file: 'h.jpg', line: '"H" by Y, CC BY 2.0' } } };
  const lines = lib.creditLines(pj);
  assert.deepEqual(lines, ['- Music: "A" by B, CC BY 4.0', '- Sound effect: "W" by X, CC0', '- Photo: "H" by Y, CC BY 2.0']);
  const one = lib.creditsMarkdown('', lines);
  assert.match(one, /^# Credits/);
  assert.equal(lib.creditsMarkdown(one, lines), one);
  const own = lib.creditsMarkdown(`${one}- Filmed by our team\n`, lib.creditLines({ ...pj, music: { file: '' }, media: { heroImage: 'other.jpg' } }));
  assert.ok(own.includes('- Filmed by our team') && own.includes('Sound effect') && !own.includes('Music:') && !own.includes('Photo:'));
});

const photo = (over = {}) => normalizeImage({ id: 'x', title: 'Fresh bread', creator: 'Ann', license: 'cc0', license_version: '1.0', source: 'stocksnap', url: 'https://example.org/a.jpg', width: 3000, height: 2000, tags: [{ name: 'bread' }], ...over });

test('rankPhotos keeps real, large photos in the wanted shape', () => {
  assert.equal(shapeOf(1000, 2000), 'tall');
  assert.equal(shapeOf(1000, 1000), 'square');
  const list = [
    photo({ id: 'drawing', title: 'Bread vector illustration' }), photo({ id: 'nc', license: 'by-nc' }), photo({ id: 'svg', url: 'https://example.org/a.svg' }),
    photo({ id: 'small', width: 500, height: 400 }), photo({ id: 'wide' }), photo({ id: 'tall', width: 2000, height: 3000 }),
  ];
  assert.deepEqual(rankPhotos(list, { shape: 'tall', q: 'bread' }).map((p) => p.id), ['tall', 'wide', 'small']);
  assert.equal(rankPhotos(list, { any: true }).length, 4);
});

test('photo search goes on to Wikimedia when Openverse has reached its limit', async () => {
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url); asked.push(u.host);
    if (u.host === 'api.openverse.org') return answer({}, { status: 429 });
    return answer({ query: { pages: [{ pageid: 7, index: 1, title: 'File:Rye bread (Unsplash).jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/a.jpg', thumburl: 'https://upload.wikimedia.org/t.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg', width: 4000, height: 3000, mime: 'image/jpeg', extmetadata: { LicenseShortName: { value: 'CC0' }, License: { value: 'cc0' }, Artist: { value: '<a href="x">Jo Baker</a>' } } }] }] } });
  };
  const log = console.log; let out = '';
  console.log = (s) => { out += s; }; const write = process.stdout.write; process.stdout.write = (s) => { out += s; return true; };
  try { await cmdPhotos({ _: ['search', 'rye bread'], json: true, sheet: false, count: 1 }); } finally { console.log = log; process.stdout.write = write; }
  const r = JSON.parse(out);
  assert.equal(r.results[0].id, 'wm-7');
  assert.equal(r.results[0].creator, 'Jo Baker');
  assert.equal(r.results[0].licenseName, 'CC0');
  assert.ok(asked.includes('commons.wikimedia.org'));
  assert.ok(r.notes.some((n) => /daily limit/.test(n)));
});
