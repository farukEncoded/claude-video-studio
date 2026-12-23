import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { fileList, zip, skillFiles, releaseNotes } from '../tools/pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills/video-studio');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8').replace(/\r/g, '');
const docs = [['SKILL.md', read(SKILL, 'SKILL.md')], ['README.md', read(ROOT, 'README.md')], ['INSTALL.md', read(ROOT, 'INSTALL.md')],
  ...fs.readdirSync(path.join(SKILL, 'references')).map((f) => [f, read(SKILL, 'references', f)])];

test('every command in the guides exists', () => {
  const cli = read(SKILL, 'scripts/studio.mjs');
  const known = new Set([...cli.matchAll(/case '([\w-]+)'/g)].map((m) => m[1]).concat([...cli.matchAll(/cmd === '([\w-]+)'/g)].map((m) => m[1])));
  for (const c of ['start', 'voice', 'review', 'hf', 'ffmpeg', 'help']) assert.ok(known.has(c), `the CLI knows ${c}`);
  const missing = [];
  for (const [file, text] of docs) {
    const code = [...text.matchAll(/```[\s\S]*?```|`[^`\n]+`/g)].map((m) => m[0]).filter((c) => !c.startsWith('```json')).join('\n');
    for (const m of code.matchAll(/(?<![\w-])studio(?:\.mjs)?"? ([a-z][a-z-]+)/g)) if (!known.has(m[1])) missing.push(`${file}: studio ${m[1]}`);
  }
  assert.deepEqual([...new Set(missing)], []);
});

test('the question payloads are valid and follow the limits of the question tool', () => {
  const blocks = [...read(SKILL, 'references/questions.md').matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
  assert.ok(blocks.length >= 10);
  for (const b of blocks) {
    assert.ok(b.questions.length >= 1 && b.questions.length <= 4);
    for (const q of b.questions) {
      assert.ok(q.header.length <= 12, `${q.header} is at most 12 characters`);
      assert.ok(q.options.length >= 2 && q.options.length <= 4, `${q.question} has 2-4 options`);
      assert.ok(q.options.every((o) => o.label && o.description), `${q.question}: every option says what it means`);
      if (!q.multiSelect) assert.equal(q.options.filter((o) => /\(Recommended\)/.test(o.label)).length, 1, `${q.question} recommends one`);
    }
  }
});

test('links between the documents work', () => {
  for (const file of ['README.md', 'INSTALL.md', 'CONTRIBUTING.md', 'docs/tool-study.md']) {
    for (const m of read(ROOT, file).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)(?:#[\w-]+)?\)/g)) {
      assert.ok(fs.existsSync(path.join(ROOT, path.dirname(file), m[1])), `${file} -> ${m[1]}`);
    }
  }
});

test('the release archive holds the skill folder and opens again', () => {
  const files = skillFiles(SKILL, 'video-studio');
  assert.ok(files.some((f) => f.name === 'video-studio/SKILL.md'));
  assert.ok(files.every((f) => f.name.startsWith('video-studio/') && !/\\|\.env|node_modules/.test(f.name)));
  const data = zip(files);
  assert.deepEqual(data, zip(files), 'the same input gives the same archive');
  let at = 0; const names = [];
  while (data.readUInt32LE(at) === 0x04034b50) {
    const method = data.readUInt16LE(at + 8); const size = data.readUInt32LE(at + 18); const n = data.readUInt16LE(at + 26); const name = data.toString('utf8', at + 30, at + 30 + n);
    const body = data.subarray(at + 30 + n, at + 30 + n + size); const plain = method ? zlib.inflateRawSync(body) : body;
    assert.ok(plain.equals(files[names.length].data), name);
    names.push(name); at += 30 + n + size;
  }
  assert.equal(names.length, files.length);
  assert.ok(data.length < 30e6, 'the Claude app takes files up to 30 MB');
});

test('the list of files is complete (after adding or removing one: node tools/pack.mjs --list)', () => {
  assert.equal(read(SKILL, 'files.txt'), fileList(SKILL)); assert.ok(fileList(SKILL).split('\n').includes('scripts/lib/net.mjs')); assert.ok(!/video-studio\/|\\|\.\./.test(fileList(SKILL)));
});

test('release notes come from the entry of that version only', () => {
  const log = '# Changelog\n\n## 1.1.0 — 2026-01-02\n\n- New.\n\n## 1.0.0 — 2026-01-01\n\n- Old.\n';
  assert.equal(releaseNotes(log, '1.1.0'), '- New.');
  assert.equal(releaseNotes(log, '1.0.0'), '- Old.');
  assert.equal(releaseNotes(log, '1.0'), '');
});
