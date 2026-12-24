// Small changes after a video exists: set, undo, scenes that follow the words. No video tools needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyChange, sceneForKey, settledTime, followColours } from '../skills/video-studio/scripts/lib/revise.mjs';
import { focusOf, scenesFor, sceneOfCopy, resolveLook, lookCss } from '../skills/video-studio/scripts/lib/project.mjs';
import { contrast, readableOn, inkOn, isDark } from '../skills/video-studio/scripts/lib/colors.mjs';
import { dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio', 'scripts', 'studio.mjs');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-change-'));
const env = { ...process.env, VIDEO_STUDIO_HOME: path.join(TMP, 'home'), STUDIO_NO_UPDATE_CHECK: '1' };
const run = (...a) => { const r = spawnSync(process.execPath, [STUDIO, ...a, '--json'], { env, cwd: TMP, encoding: 'utf8', timeout: 60000 }); let data = null; try { data = JSON.parse(r.stdout); } catch { /* shown below */ } return { ...r, data }; };
test.after(() => dropFolder(TMP, { patience: 8000 }));

const project = () => ({ template: 'ad', style: 'bold', language: 'en', look: { accent: '#FF0000', motionSpeed: 1 }, copy: { ctaText: 'Shop now' }, media: {}, music: { file: 'a.mp3' }, captions: { enabled: false }, scenes: [{ id: 'hook', duration: 3 }, { id: 'value', duration: 5 }, { id: 'cta', duration: 4 }] });
const copy = ['hookLine1', 'ctaText', 'offerMain', 'point1'];

test('plain words change the right thing', () => {
  const pj = project();
  assert.deepEqual(applyChange(pj, 'ctaText', 'Order now', { copy }), { key: 'copy.ctaText', from: 'Shop now', to: 'Order now' });
  applyChange(pj, 'accent', '#00AA55', { copy });
  applyChange(pj, 'captions', 'on', { copy });
  applyChange(pj, 'music', 'off', { copy });
  applyChange(pj, 'pace', 'faster', { copy });
  applyChange(pj, 'scene.hook', '2.5', { copy });
  assert.equal(pj.look.accent, '#00AA55');
  assert.equal(pj.captions.enabled, true);
  assert.equal(pj.music.file, '');
  assert.equal(pj.look.motionSpeed, 0.8);
  assert.equal(pj.scenes[0].duration, 2.5);
  applyChange(pj, 'length', '23', { copy });
  assert.equal(pj.scenes.reduce((s, x) => s + x.duration, 0), 23);
  assert.throws(() => applyChange(pj, 'ctaTxt', 'x', { copy }), (e) => /ctaText/.test(e.fix || e.message + e.hint));
});

test('the visible part of a cropped photo can be chosen', () => {
  assert.equal(focusOf('top'), '50% 0%'); assert.equal(focusOf('left'), '0% 50%'); assert.equal(focusOf('centre'), '50% 50%'); assert.equal(focusOf('Bottom left'), '0% 100%'); assert.equal(focusOf('left, 20%'), '0% 20%'); assert.equal(focusOf('50% 20%'), '50% 20%'); assert.equal(focusOf('top 30%'), '30% 0%');
  for (const bad of ['up', '20%', 'top bottom', '10% 120%', '1 2 3', '', 'top"; x']) assert.throws(() => focusOf(bad), /which part/, bad);
  const pj = project(); pj.media = { heroImage: 'a.jpg' };
  assert.deepEqual(applyChange(pj, 'heroFocus', 'top', { copy }), { key: 'media.heroFocus', from: null, to: '50% 0%' }); assert.equal(sceneForKey('media.heroFocus', ['hook', 'cta']), 'hook'); assert.equal(sceneForKey('media.proofFocus', ['hook', 'proof']), 'proof');
  applyChange(pj, 'heroImage', 'b.jpg', { copy }); assert.equal(pj.media.heroFocus, '');
  const film = { photos: [{ file: 'a.jpg' }] }; applyChange(film, 'photo1.focus', 'top', {}); applyChange(film, 'photo1.fit', 'whole', {}); assert.deepEqual(film.photos[0], { file: 'a.jpg', focus: '50% 0%', fit: 'whole' }); assert.throws(() => applyChange(film, 'photo1.fit', 'big', {}), /way to fit/);
});

test('words for a missing scene bring it in, and off takes a scene out', () => {
  const pj = project();
  assert.equal(applyChange(pj, 'offerMain', '2 for 1', { copy }).addedScene, 'offer');
  assert.deepEqual(pj.scenes.map((s) => s.id), ['hook', 'value', 'offer', 'cta']);
  applyChange(pj, 'scene.value', 'off', { copy });
  assert.deepEqual(pj.scenes.map((s) => s.id), ['hook', 'offer', 'cta']);
  assert.throws(() => applyChange(pj, 'scene.nope', '3', { copy }), /No scene/);
});

test('the picture shown after a change is of the changed part', () => {
  const ids = ['hook', 'value', 'cta'];
  assert.equal(sceneForKey('copy.point2', ids), 'value');
  assert.equal(sceneForKey('copy.ctaSub', ids), 'cta');
  assert.equal(sceneForKey('look.accent', ids), 'hook');
  const at = settledTime({ start: 4, duration: 5 });
  assert.ok(at > 6.5 && at < 8.7);
});

test('a new video has exactly the scenes there are words for', () => {
  const spec = ['hook', 'value?', 'proof?', 'offer?', 'cta'];
  const words = { hookLine1: 'Fresh bread', point1: 'Rye', offerMain: '2 for 1', ctaText: 'Visit us' };
  assert.deepEqual(scenesFor(spec, 20, words), ['hook', 'value', 'offer', 'cta']);
  assert.deepEqual(scenesFor(spec, 6, words), ['hook', 'cta'], 'too short for more');
  assert.deepEqual(scenesFor(spec, 9, words), ['hook', 'offer', 'cta'], 'the offer outlives the details');
  assert.deepEqual(scenesFor(spec, 30, { ...words, proofQuote: 'Best rolls in town' }), ['hook', 'value', 'proof', 'offer', 'cta']);
  assert.deepEqual(scenesFor(spec, 20, {}), ['hook', 'value', 'proof', 'cta'], 'a draft without words shows what fits');
  assert.equal(sceneOfCopy('offerSub'), 'offer');
  assert.equal(sceneOfCopy('point3'), 'value');
});

test('each style has its own layout and written-out fonts, readable with any brand colour', () => {
  const layouts = new Set();
  for (const id of ['bold', 'minimal', 'luxury', 'playful', 'tech', 'corporate']) {
    for (const colors of [[], ['#FFE600'], ['#1A1A2E'], ['#FF5A1F']]) {
      const look = resolveLook(id, { colors });
      layouts.add(look.layout);
      assert.ok(contrast(look.ink, look.bg) >= 4.5, `${id} ${colors}: text ${look.ink} on ${look.bg}`);
      assert.ok(contrast(look.accentInk, look.accent) >= (colors.length ? 4.5 : 3), `${id} ${colors}: ${look.accentInk} on ${look.accent}`);
      assert.ok(lookCss(look).includes(look.fontDisplay), `${id}: the font is written in the CSS, where the renderer looks for it`);
    }
  }
  assert.equal(layouts.size, 6);
});

test('a new background takes the letters along, unless they were named too', () => {
  const pj = { look: { bg: '#1F3A2B', bg2: '#334E3F', ink: '#FBF6E9', muted: '#B8B8C6', accent: '#E3A72F', accentInk: '#0B0B0F' } }; const change = (k, v) => { const from = pj.look[k]; pj.look[k] = v; return { key: `look.${k}`, from, to: v }; };
  const also = followColours(pj, [change('bg', '#F4E9D3')]);
  assert.deepEqual(also.map((c) => c.key), ['look.bg2', 'look.ink', 'look.muted']); assert.ok(also.every((c) => c.follows === 'look.bg'));
  for (const on of ['bg', 'bg2']) for (const k of ['ink', 'muted']) assert.ok(contrast(pj.look[k], pj.look[on]) >= 4, `${k} on ${on}`);
  followColours(pj, [change('bg', '#0E1B2A')]); assert.equal(pj.look.ink, '#FFFFFF'); assert.ok(isDark(pj.look.bg2));
  assert.deepEqual(followColours(pj, [change('bg', '#101010'), change('ink', '#EEEEEE'), change('bg2', '#202020')]).map((c) => c.key), []);
  assert.deepEqual(followColours(pj, [change('accent', '#0A3D62')]).map((c) => [c.key, c.to]), [['look.accentInk', '#FFFFFF']]);
  assert.deepEqual(followColours(pj, [change('accent', '#FFD400')]).map((c) => [c.key, c.to]), [['look.accentInk', '#0B0B0F']]);
  assert.deepEqual(followColours(pj, [{ key: 'copy.ctaText' }]), []);
});

test('colour helpers', () => {
  assert.equal(Math.round(contrast('#000000', '#FFFFFF')), 21);
  assert.ok(contrast(readableOn('#FFE600', '#FFFFFF'), '#FFFFFF') >= 4.5);
  assert.equal(inkOn('#FFFFFF'), '#0B0B0F');
  assert.equal(inkOn('#101820'), '#FFFFFF');
  assert.equal(isDark('#101820'), true);
});

test('new, set and undo work from the command line', () => {
  const brief = path.join(TMP, 'brief.json');
  fs.writeFileSync(brief, JSON.stringify({ brand: { name: 'Corner Bakery', website: 'example.com' }, copy: { hookLine1: 'Warm bread', hookLine2: 'at 7', point1: 'Rye', offerMain: '2 for 1', ctaText: 'Visit us', ctaSub: '12 Mill Street', brandName: 'Corner Bakery' } }));
  const made = run('new', 'Test ad', '--type', 'ad', '--platform', 'reels', '--style', 'minimal', '--length', '20', '--brief', brief, '--out', TMP);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  const dir = made.data.dir;
  const html = () => fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.deepEqual(made.data.scenes.map((s) => s.id), ['hook', 'value', 'offer', 'cta']);
  assert.ok(!/A real customer quote/.test(html().split('data-composition-variables')[0] + html().split('</head>')[1]), 'no made-up quote on screen');
  assert.match(html(), /data-layout="editorial"/);
  const pj = () => JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'));
  assert.equal(pj().copy.ctaSub, '12 Mill Street', 'given words win over the website');
  for (const k of ['point2', 'point3', 'offerKicker', 'offerSub', 'hookKicker', 'valueTitle']) assert.equal(pj().copy[k], '', `${k} stays empty, not sample text`);

  const set = run('set', dir, 'ctaText=Order now', 'accent=#0A7D4B', 'style=luxury');
  assert.equal(set.status, 0, set.stdout + set.stderr);
  assert.equal(pj().copy.ctaText, 'Order now');
  assert.match(html(), /data-layout="luxe"/);
  assert.equal(run('undo', dir).status, 0);
  assert.equal(pj().copy.ctaText, 'Visit us');
  assert.equal(pj().style, 'minimal');
  assert.match(html(), /data-layout="editorial"/);
  assert.match(run('undo', dir).data.error, /Nothing to undo/);

  const words = run('words', dir);
  assert.equal(words.status, 0, words.stdout + words.stderr);
  assert.equal(words.data.errors, 0);
  const typo = run('set', dir, 'ctatext=x');
  assert.equal(typo.status, 1);
  assert.match(typo.data.fix, /ctaText/);
});
