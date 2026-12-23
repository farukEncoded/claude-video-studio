import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseScript, splitWords, wordTimes, parseSilences, keepSegments, captionGroups,
  scenesFromVoice, scenesFromWeights, pickScenes, wordsToLines, readingMinimums, fitMinimums,
} from '../skills/video-studio/scripts/lib/timing.mjs';

test('parseScript reads [scene] tags, ## headings, and skips notes', () => {
  const lines = parseScript(`# a note
[hook] Your summer sale starts today.
[value] Fresh styles.
- Free shipping.
## proof
**Rated** 4.8 by shoppers.
// comment
[cta]
Tap Shop Now.`);
  assert.deepEqual(lines.map((l) => l.scene), ['hook', 'value', 'value', 'proof', 'cta']);
  assert.equal(lines[2].text, 'Free shipping.');
  assert.equal(lines[3].text, 'Rated 4.8 by shoppers.');
});

test('splitWords splits on spaces, and chunks unspaced scripts', () => {
  assert.deepEqual(splitWords('  Tap   Shop Now '), ['Tap', 'Shop', 'Now']);
  const ja = splitWords('今日はとてもいい天気ですね。');
  assert.ok(ja.length >= 3);
  assert.ok(ja.every((w) => [...w].length <= 4));
  assert.equal(ja.join(''), '今日はとてもいい天気ですね。');
});

test('marks that stand alone stay with their word', () => {
  assert.deepEqual(splitWords('Combien ça coûte ? « Trois euros » !'), ['Combien', 'ça', 'coûte\u00a0?', '«\u00a0Trois', 'euros\u00a0»\u00a0!']);
  assert.deepEqual(splitWords('Sunny & Co – 10 % off'), ['Sunny', '&', 'Co\u00a0–', '10\u00a0%', 'off']);
  assert.deepEqual(splitWords('¡ Hola ! 🔥'), ['¡\u00a0Hola\u00a0!\u00a0🔥']);
  assert.deepEqual(splitWords('Bread ('), ['Bread\u00a0(']);
  assert.deepEqual(splitWords('?'), ['?']);
});

test('a subtitle line becomes words with their own time, without its codes', () => {
  const lines = wordsToLines([
    { text: '<i>Warm bread every morning,</i> baked in Mill Street', start: 0.3, end: 1.9 },
    { text: '{\\an8}Two euros', start: 2, end: 3 }, { text: 'today', start: 3, end: 3.4 }, { text: '<b></b>', start: 3.5, end: 4 },
    { text: '今日はとてもいい天気ですね。', start: 5, end: 7 }, { text: 'コンピューター', start: 7, end: 8 },
  ]);
  const words = lines.flatMap((l) => l.words);
  assert.equal(words.slice(0, 11).map((w) => w.text).join(' '), 'Warm bread every morning, baked in Mill Street Two euros today');
  assert.equal(words[0].start, 0.3); assert.ok(Math.abs(words[7].end - 1.9) < 0.01); assert.equal(words[8].start, 2);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].end - 0.001, words[i].text);
  assert.equal(words.slice(11, -1).map((w) => w.text).join(''), '今日はとてもいい天気ですね。'); assert.ok(words.length > 14);
  assert.equal(words[words.length - 1].text, 'コンピューター', 'a word that was heard as one stays one');
  assert.ok(captionGroups(lines).every((g) => g.words.length <= 9 && g.words.map((w) => w.text).join(' ').length <= 26));
});

test('wordTimes stays inside the line and in order', () => {
  const w = wordTimes('Hello there, how are you today?', 1, 3);
  assert.equal(w.length, 6);
  assert.equal(w[0].start, 1);
  assert.ok(Math.abs(w[w.length - 1].end - 3) < 0.01);
  for (let i = 1; i < w.length; i++) assert.ok(w[i].start >= w[i - 1].end);
});

test('parseSilences and keepSegments cut pauses with padding', () => {
  const stderr = `[silencedetect @ 0x1] silence_start: 1.5
[silencedetect @ 0x1] silence_end: 2.5 | silence_duration: 1
[silencedetect @ 0x1] silence_start: 5.0
[silencedetect @ 0x1] silence_end: 5.3 | silence_duration: 0.3
[silencedetect @ 0x1] silence_start: 9.2`;
  const s = parseSilences(stderr, 10);
  assert.deepEqual(s, [{ start: 1.5, end: 2.5 }, { start: 5, end: 5.3 }, { start: 9.2, end: 10 }]);
  const keep = keepSegments(s, 10, { pad: 0.1, minSilence: 0.4 });
  assert.deepEqual(keep, [{ start: 0, end: 1.6 }, { start: 2.4, end: 9.3 }]);
});

test('captionGroups: at most 3 words, ordered, never overlapping', () => {
  const lines = [{ words: wordTimes('Fresh styles, light fabrics, and free shipping on every order.', 0.5, 4.5) },
    { words: wordTimes('Pick your fit in two taps.', 4.8, 6.4) }];
  const g = captionGroups(lines, { maxWords: 3 });
  assert.ok(g.length >= 5);
  for (const x of g) assert.ok(x.words.length <= 3 && x.end > x.start);
  for (let i = 1; i < g.length; i++) assert.ok(g[i].start >= g[i - 1].end, `group ${i} overlaps`);
});

test('scenesFromVoice: voiced scenes start with their voice, silent ones only fill real gaps', () => {
  const lines = [{ scene: 'hook', start: 0.2, end: 1.8 }, { scene: 'value', start: 2.2, end: 5 }, { scene: 'cta', start: 5.4, end: 7 }];
  const s = scenesFromVoice(['hook', 'value', 'proof', 'cta'], lines, { tail: 1.8, fallback: 2 });
  assert.deepEqual(s.map((x) => x.id), ['hook', 'value', 'cta'], 'no room for proof: skipped');
  const cta = s[s.length - 1];
  assert.ok(Math.abs(cta.start - 5.25) < 0.02, 'cta starts with its line');
  assert.ok(Math.abs(cta.start + cta.duration - 8.8) < 0.02, 'end card holds the tail');

  const roomy = [{ scene: 'hook', start: 0.2, end: 1.8 }, { scene: 'value', start: 2.2, end: 4 }, { scene: 'cta', start: 7, end: 8.5 }];
  const r = scenesFromVoice(['hook', 'value', 'proof', 'cta'], roomy, { tail: 1.8, fallback: 2 });
  assert.deepEqual(r.map((x) => x.id), ['hook', 'value', 'proof', 'cta']);
  const proof = r[2];
  assert.ok(Math.abs(proof.start - 4.25) < 0.02 && Math.abs(proof.start + proof.duration - 6.85) < 0.02);
  for (let i = 1; i < r.length; i++) assert.ok(Math.abs(r[i].start - (r[i - 1].start + r[i - 1].duration)) < 0.02, 'contiguous');
});

test('scenesFromWeights sums exactly and respects per-scene minimums', () => {
  const w = { hook: 0.15, value: 0.35, proof: 0.22, cta: 0.18 };
  const s = scenesFromWeights(['hook', 'value', 'proof', 'cta'], w, 12, { mins: { hook: 2, cta: 3 } });
  const sum = s.reduce((a, x) => a + x.duration, 0);
  assert.ok(Math.abs(sum - 12) < 1e-9);
  assert.ok(s[0].duration >= 2);
  assert.ok(s[3].duration >= 3);
  for (let i = 1; i < s.length; i++) assert.ok(Math.abs(s[i].start - (s[i - 1].start + s[i - 1].duration)) < 1e-9);
});

test('pickScenes keeps more optional scenes as the length grows', () => {
  const spec = ['hook', 'value?', 'proof?', 'offer?', 'cta'];
  assert.deepEqual(pickScenes(spec, 6), ['hook', 'cta']);
  assert.deepEqual(pickScenes(spec, 15), ['hook', 'value', 'cta']);
  assert.deepEqual(pickScenes(spec, 20), ['hook', 'value', 'proof', 'cta']);
  assert.deepEqual(pickScenes(spec, 30), ['hook', 'value', 'proof', 'offer', 'cta']);
});

test('wordsToLines splits ASR words at punctuation and pauses', () => {
  const words = [
    { text: 'Your', start: 0, end: 0.3 }, { text: 'sale', start: 0.3, end: 0.7 }, { text: 'starts.', start: 0.7, end: 1.1 },
    { text: 'Fresh', start: 1.2, end: 1.5 }, { text: 'styles', start: 1.5, end: 1.9 },
    { text: 'free', start: 3.0, end: 3.3 }, { text: 'shipping', start: 3.3, end: 3.8 }, { text: ' ', start: 3.8, end: 3.9 },
  ];
  const lines = wordsToLines(words, { maxPause: 0.6 });
  assert.deepEqual(lines.map((l) => l.text), ['Your sale starts.', 'Fresh styles', 'free shipping']);
  assert.equal(lines[1].start, 1.2);
  assert.equal(lines[2].end, 3.8);
});

test('long lines get time to be read, short videos say when it is too much', () => {
  const long = { hookLine1: 'New here', offerMain: 'First visit free', offerSub: 'For new patients registering in person or on the phone', ctaText: 'Call us' };
  const r = readingMinimums(long);
  assert.ok(r.offer >= 3.6, `ten words need more than ${r.offer} s`);
  assert.ok(r.hook < 2 && !('proof' in r), 'short lines and missing scenes add nothing');
  assert.ok(readingMinimums({ offerSub: '新しく登録される患者さま全員が対象です' }).offer > 2.4, 'counts characters where there are no spaces');
  const scenes = ['hook', 'value', 'offer', 'cta'];
  const roomy = fitMinimums(scenes, { hook: 2, offer: 2.7, cta: 3 }, r, 20);
  assert.equal(roomy.mins.offer, r.offer);
  assert.equal(roomy.tight, false);
  const wordy = readingMinimums({ hookLine1: 'one two three four five six seven eight nine', point1: 'one two three four five six seven', point2: 'one two three four five six seven', offerSub: long.offerSub, ctaSub: long.offerSub });
  const tight = fitMinimums(scenes, { hook: 2, offer: 2.7, cta: 3 }, wordy, 10);
  assert.equal(tight.tight, true);
  assert.ok(tight.needed > 10);
  const slots = scenesFromWeights(scenes, { hook: 0.2, value: 0.4, offer: 0.15, cta: 0.25 }, 10, { mins: tight.mins });
  assert.equal(Math.round(slots.reduce((a, s) => a + s.duration, 0) * 10) / 10, 10);
  assert.ok(slots.every((s) => s.duration > 1));
});
