import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankIdeas, capabilities } from '../skills/video-studio/scripts/lib/start.mjs';
import { claimNumbers, hasSource, checkWords } from '../skills/video-studio/scripts/lib/words.mjs';
import { nearest } from '../skills/video-studio/scripts/lib/util.mjs';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio');
const cases = JSON.parse(fs.readFileSync(path.join(SKILL, 'presets', 'use-cases.json'), 'utf8')).cases;

test('ideas fit what the person said', () => {
  const top = (q) => rankIdeas(cases, q)[0].id;
  assert.equal(top('make a video from my wedding photos'), 'photo-montage');
  assert.equal(top('cut the best parts of my podcast'), cases.find((c) => /podcast/i.test(`${c.title} ${c.words.join(' ')}`)).id);
  assert.equal(top('a logo intro for my youtube channel'), 'youtube-intro');
  assert.equal(rankIdeas(cases, '').length, cases.length);
  assert.equal(rankIdeas(cases, 'zzzz')[0].score, 0);
});

test('capabilities say what works and suggest at most two additions', () => {
  const none = capabilities({ core: true, anyVoice: false, voice: {}, captions: {} });
  assert.ok(none.can.some((c) => /Create videos/.test(c)));
  assert.equal(none.add.length, 2);
  const all = capabilities({ core: true, anyVoice: true, voice: { kokoro: true, gemini: true }, captions: { whisper: true } });
  assert.equal(all.add.length, 0);
  assert.equal(capabilities({ core: false }).can.length, 0);
});

test('claimNumbers finds what a viewer could hold you to', () => {
  assert.deepEqual(claimNumbers('Save 30% on 2,500 tiles, rated 4.8/5 by 1,200 customers'), ['30%', '2,500', '4.8/5', '1,200 customers']);
  assert.deepEqual(claimNumbers('From $19.99 in 24 hours'), ['$19.99', '24 hours']);
  assert.deepEqual(claimNumbers('2 for 1 until Sunday'), []);
});

test('a number needs the same number in the source', () => {
  assert.ok(hasSource('2,500 customers', 'We have 2500 customers since 2019'));
  assert.ok(!hasSource('30%', 'Save 3% today'));
  assert.ok(!hasSource('4.8/5', 'rated 14.85'));
  assert.ok(hasSource('$19.99', 'Price: 19.99 USD'));
});

test('checkWords reports placeholders, missing sources, worn-out phrases and overlong lines', () => {
  const r = checkWords({
    copy: { hookLine1: 'Your big promise', point1: 'Save 40% today', valueTitle: 'Elevate your style', ctaText: 'Click here to learn a lot more now' },
    script: [{ scene: 'hook', text: 'word '.repeat(60).trim() }], length: 10, hasVoice: true, source: 'We sell shoes.', placeholders: ['Your big promise'], maxLength: { valueTitle: 10 },
  });
  const at = (level, where) => r.issues.filter((i) => i.level === level && i.where.startsWith(where));
  assert.equal(at('error', 'hookLine1').length, 1);
  assert.ok(at('warn', 'point1').some((i) => /No source found for "40%"/.test(i.problem)));
  assert.ok(at('note', 'valueTitle').some((i) => /worn out/.test(i.problem)));
  assert.ok(at('warn', 'valueTitle').length === 1);
  assert.ok(at('note', 'ctaText').length >= 1);
  assert.ok(at('warn', 'SCRIPT.md').some((i) => /24 s of speech for a 10 s video/.test(i.problem)));
  assert.equal(r.issues[0].level, 'error', 'worst first');
  const fine = checkWords({ copy: { hookLine1: 'Fresh bread at 7', point1: 'Save 40% today' }, source: 'Offer: 40% off' });
  assert.deepEqual(fine.issues, []);
});

test('typing mistakes get a suggestion', () => {
  assert.equal(nearest('lok', ['looks', 'render', 'new'])[0], 'looks');
  assert.equal(nearest('cutsilence', ['cut-silence', 'caption'])[0], 'cut-silence');
  assert.deepEqual(nearest('qqqqqqqq', ['new', 'set']), []);
});
