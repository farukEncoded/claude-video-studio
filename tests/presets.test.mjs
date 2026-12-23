import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio');
const json = (rel) => JSON.parse(fs.readFileSync(path.join(SKILL, rel), 'utf8'));
const templateVars = (name) => {
  const html = fs.readFileSync(path.join(SKILL, 'templates', name, 'index.html'), 'utf8');
  const m = html.match(/data-composition-variables='([\s\S]*?)'/);
  assert.ok(m, `${name}: no data-composition-variables`);
  return { html, vars: JSON.parse(m[1]) };
};

test('SKILL.md has frontmatter, stays short, and every referenced file exists', () => {
  const md = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const fm = md.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(fm, 'frontmatter');
  assert.match(fm[1], /^name: video-studio$/m);
  const desc = fm[1].match(/^description: (.*)$/m)[1];
  assert.ok(desc.length > 100 && desc.length <= 1024, `description length ${desc.length}`);
  assert.ok(md.split('\n').length <= 300, 'SKILL.md under 300 lines');
  const refs = [...md.matchAll(/`(?:references\/)?([a-z-]+\.md)`/g)].map((m) => m[1]).filter((f) => f !== 'SKILL.md' && f !== 'CONTEXT.md' && f !== 'BRIEF.md' && f !== 'SCRIPT.md');
  for (const f of new Set(refs)) assert.ok(fs.existsSync(path.join(SKILL, 'references', f)), `references/${f} missing`);
});

test('presets parse and reference each other correctly', () => {
  const types = json('presets/video-types.json').types;
  const plat = json('presets/platforms.json');
  const styles = json('presets/styles.json').styles;
  const langs = json('presets/languages.json').languages;
  const defaults = json('presets/default.json');
  assert.ok(types[defaults.type]);
  assert.ok(styles[defaults.style]);
  for (const p of defaults.platforms) assert.ok(plat.platforms[p], `default platform ${p}`);
  for (const l of defaults.languages) assert.ok(langs[l], `default language ${l}`);
  for (const [id, t] of Object.entries(types)) {
    for (const p of t.platforms) assert.ok(plat.platforms[p], `${id}: platform ${p}`);
    assert.ok(t.lengthChoices.includes(t.defaultLength), `${id}: defaultLength in lengthChoices`);
    if (t.template === 'montage') continue; // written by scripts/lib/montage.mjs from the photos, so it has no template folder
    assert.ok(fs.existsSync(path.join(SKILL, 'templates', t.template, 'index.html')), `${id}: template ${t.template}`);
    const { html } = templateVars(t.template);
    for (const s of t.scenes.map((x) => x.replace(/\?$/, ''))) assert.ok(html.includes(`<!-- vs:scene ${s} -->`), `${id}: scene ${s} in template`);
  }
  for (const [id, p] of Object.entries(plat.platforms)) assert.ok(plat.aspects[p.aspect], `${id}: aspect ${p.aspect}`);
  for (const [id, s] of Object.entries(styles)) {
    const base = s.base ? styles[s.base] : s;
    assert.ok(base && base.colors && base.colors.accent, `${id}: colours`);
  }
  for (const [id, l] of Object.entries(langs)) {
    assert.ok(l.name && l.script && typeof l.rtl === 'boolean', `${id}: basics`);
    assert.ok(l.wpm || l.cpm, `${id}: speech rate`);
    if (l.kokoro) assert.ok((l.kokoro.female || l.kokoro.male) && l.kokoro.lang, `${id}: kokoro voices`);
    assert.ok(l.kokoro || l.gemini || l.elevenlabs, `${id}: at least one voice`);
  }
});

test('ideas point to things that exist and have a prompt people can paste', () => {
  const types = json('presets/video-types.json').types;
  const plat = json('presets/platforms.json').platforms;
  const { cases } = json('presets/use-cases.json');
  assert.ok(cases.length >= 12);
  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length, 'ids are unique');
  for (const c of cases) {
    assert.ok(c.title && c.words?.length && c.send?.length && c.prompt?.length > 20, `${c.id}: title, words, send, prompt`);
    if (c.job === 'create') assert.ok(types[c.type], `${c.id}: type ${c.type}`);
    else assert.ok(['clips', 'captions', 'export'].includes(c.type), `${c.id}: editing job ${c.type}`);
    for (const p of c.platforms || []) assert.ok(plat[p], `${c.id}: platform ${p}`);
  }
});

test('every place that names the version says the same', () => {
  const root = path.resolve(SKILL, '..', '..');
  const { version, repo, tools } = json('version.json');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.match(tools.hyperframes, /^\d+\.\d+\.\d+$/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8')).version, version, 'plugin.json');
  assert.equal(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').match(/^## (\d+\.\d+\.\d+)/m)[1], version, 'the newest CHANGELOG entry');
  assert.ok(fs.readFileSync(path.join(root, 'README.md'), 'utf8').includes(`github.com/${repo}`), 'README links the repo');
});

test('templates declare valid variables and keep the markers build needs', () => {
  for (const name of ['ad', 'intro']) {
    const { html, vars } = templateVars(name);
    const ids = new Set(vars.map((v) => v.id));
    for (const k of ['brandName', 'logo', 'bg', 'ink', 'accent', 'fontDisplay', 'fontBody', 'motionSpeed']) assert.ok(ids.has(k), `${name}: ${k}`);
    for (const m of ['/* vs:size */', '/* vs:fonts */', '/* vs:style-extra */', '<!-- vs:media -->', '<!-- vs:captions -->', '<!-- vs:audio -->']) assert.ok(html.includes(m), `${name}: ${m}`);
    for (const m of html.matchAll(/data-var-(?:text|src)="([\w-]+)"/g)) assert.ok(ids.has(m[1]), `${name}: data-var ${m[1]} declared`);
    assert.match(html, /window\.__timelines\["main"\]\s*=/);
    assert.ok(!/letterSpacing\s*:/.test(html.split('<script>')[1] || ''), `${name}: no letterSpacing tweens`);
  }
});
