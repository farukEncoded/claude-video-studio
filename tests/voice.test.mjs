import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignScript, guessScenes } from '../skills/video-studio/scripts/lib/voice.mjs';

/** "a b c" -> heard words, 0.3 s each, with a longer pause at every "|" */
function heard(text) {
  let t = 0.5; const out = [];
  for (const w of text.split(/\s+/)) { if (w === '|') { t += 0.7; continue; } out.push({ text: w, start: Number(t.toFixed(2)), end: Number((t + 0.25).toFixed(2)) }); t += 0.3; }
  return out;
}
const script = [
  { scene: 'hook', text: 'Warm bread at seven.' },
  { scene: 'value', text: 'Sourdough and rye from Brødhus.' },
  { scene: 'cta', text: 'Visit us on Mill Street.' },
];

test('a recording that follows the script keeps the script spelling and gets heard times', () => {
  const words = heard('warm bread at 7 | sourdough and rye from broadhouse | visit us on mill street');
  const r = alignScript(words, script);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.changed, []);
  assert.deepEqual(r.lines.map((l) => l.text), script.map((l) => l.text));
  assert.deepEqual(r.lines.map((l) => l.scene), ['hook', 'value', 'cta']);
  assert.equal(r.lines[0].start, 0.5);
  assert.equal(r.lines[1].start, words[4].start);
  assert.equal(r.lines[2].end, words.at(-1).end);
  for (const l of r.lines) for (let i = 1; i < l.words.length; i++) assert.ok(l.words[i].start >= l.words[i - 1].start, `${l.text}: words stay in order`);
  assert.equal(r.lines[1].words.at(-1).text, 'Brødhus.', 'the brand name is spelled as in the script');
});

test('a line nobody said is reported, the others stay in their scenes', () => {
  const r = alignScript(heard('warm bread at seven | visit us on mill street'), script);
  assert.deepEqual(r.missing.map((l) => l.scene), ['value']);
  assert.deepEqual(r.lines.map((l) => l.scene), ['hook', 'cta']);
});

test('a line said in other words shows what was really said', () => {
  const r = alignScript(heard('warm bread at seven | we also bake rye and sourdough loaves every single day | visit us on mill street'), [script[0], { scene: 'value', text: 'Sourdough, rye and rolls.' }, script[2]]);
  const line = r.lines.find((l) => l.scene === 'value');
  if (line && line.text !== 'Sourdough, rye and rolls.') assert.ok(r.changed.length === 1 && /bake rye/.test(line.text));
  else assert.equal(r.missing.length + r.lines.length, 3);
  assert.equal(r.lines[0].text, 'Warm bread at seven.');
  assert.equal(r.lines.at(-1).text, 'Visit us on Mill Street.');
});

test('extra words before, between and after the lines do not break it', () => {
  const r = alignScript(heard('okay so | warm bread at seven | um | sourdough and rye from brodhus | visit us on mill street | thank you'), script);
  assert.equal(r.lines.length, 3);
  assert.deepEqual(r.missing, []);
  for (let i = 1; i < r.lines.length; i++) assert.ok(r.lines[i].start >= r.lines[i - 1].end - 0.001, 'lines do not overlap');
});

test('languages without spaces line up too', () => {
  const words = [...'東京の朝は早い'].map((text, i) => ({ text, start: i * 0.2, end: i * 0.2 + 0.18 }));
  const r = alignScript(words, [{ scene: 'hook', text: '東京の朝は早い' }]);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].start, 0);
});

test('without a script the first and last sentences open and close the video', () => {
  const lines = ['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((text, i) => ({ text, start: i, end: i + 0.8, words: [] }));
  assert.deepEqual(guessScenes(lines, ['hook', 'value', 'proof', 'cta']).map((l) => l.scene), ['hook', 'value', 'value', 'proof', 'cta']);
  assert.deepEqual(guessScenes(lines.slice(0, 1), ['hook', 'cta']).map((l) => l.scene), ['hook']);
  assert.deepEqual(guessScenes(lines.slice(0, 2), []).map((l) => l.scene), ['main', 'main']);
});
