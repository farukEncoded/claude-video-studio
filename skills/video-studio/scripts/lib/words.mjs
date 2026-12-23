// Words check for a video: placeholder text, lines too long to read, more speech than time, worn-out phrases and,
// most important, numbers and claims that no source backs. It reports; it never rewrites.
import fs from 'node:fs';
import path from 'node:path';
import { printResult, isFile, isDir, round } from './util.mjs';
import { parseScript, splitWords } from './timing.mjs';
import { loadProject } from './revise.mjs';

// Phrases that say nothing concrete. English only: other languages get the length, pace and number checks.
const WORN = [
  'game changer', 'game-changer', 'next level', 'next-level', 'unlock the', 'unlock your', 'unleash', 'elevate your', 'supercharge', 'revolutionize', 'revolutionary',
  'cutting-edge', 'cutting edge', 'state-of-the-art', 'state of the art', 'world-class', 'world class', 'best-in-class', 'seamless', 'effortless', 'look no further',
  'one-stop', 'one stop shop', 'in today\'s world', 'fast-paced', 'discover the power', 'the future of', 'say goodbye to', 'transform your', 'like never before',
  'redefine', 'reimagine', 'second to none', 'synergy', 'empower',
];
const ABSOLUTE = ['guaranteed', 'guarantee', '#1', 'number one', 'no. 1', 'best in the', 'best in town', 'risk-free', 'risk free', '100%', 'always works', 'never fails', 'cure', 'cures', 'instantly', 'clinically proven', 'scientifically proven', 'doctor recommended', 'award-winning', 'award winning', 'trusted by'];

/** Prices, percentages, ratings, multipliers and counts: things a viewer could hold you to. */
export function claimNumbers(text) {
  const out = [];
  const re = /(?:[$€£₹৳¥]\s?\d[\d.,]*(?:\s?(?:k|m|bn|lakh|crore|million|billion))?)|(?:\d[\d.,]*\s?(?:%|percent\b|x\b|★|stars?\b|\+|k\b|m\b|lakh\b|crore\b|million\b|billion\b|taka\b|tk\b|usd\b|eur\b|rs\b|years?\b|days?\b|hours?\b|minutes?\b|customers?\b|clients?\b|users?\b|reviews?\b|people\b|families\b|patients?\b))|(?:\d+(?:\.\d+)?\s?\/\s?(?:5|10)\b)|(?:\b\d{1,3}(?:[.,]\d{3})+\b)|(?:\b\d{3,}[\d.,]*\b)/giu;
  for (const m of String(text).matchAll(re)) out.push(m[0].trim().replace(/[.,]$/, ''));
  return [...new Set(out)];
}

const digits = (s) => (String(s).match(/\d[\d.,]*/)?.[0] || '').replace(/,/g, '').replace(/\.$/, '');

/** Everything the person gave us: brief, context, notes. This is where a number may come from. */
export function sourceText(dir) {
  const parts = [];
  const add = (f) => { if (isFile(f)) parts.push(fs.readFileSync(f, 'utf8')); };
  add(path.join(dir, 'BRIEF.md')); add(path.join(dir, 'brief.json'));
  const walk = (d, depth) => {
    if (depth < 0 || !isDir(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth - 1);
      else if (/\.(md|txt|json|csv|html?)$/i.test(e.name) && fs.statSync(p).size < 2e6) add(p);
    }
  };
  walk(path.join(dir, 'context'), 2);
  return parts.join('\n');
}

export function hasSource(claim, source) {
  const d = digits(claim);
  if (!d) return true;
  const plain = source.replace(/(\d),(?=\d{3}\b)/g, '$1');
  return new RegExp(`(^|[^\\d.])${d.replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(plain);
}

export function checkWords({ copy = {}, script = [], maxLength = {}, language = 'en', length = 0, source = '', placeholders = [], hasVoice = false }) {
  const issues = [];
  const add = (level, where, text, problem, fix) => issues.push({ level, where, text, problem, fix });
  const all = [...Object.entries(copy).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => ({ where: k, text: v.trim(), screen: true })), ...script.map((l, i) => ({ where: `script line ${i + 1} [${l.scene}]`, text: l.text, screen: false }))];

  for (const { where, text, screen } of all) {
    if (placeholders.includes(text) || /lorem ipsum|your (headline|text|company) here|<[a-z ]{3,}>|\bTBD\b|xxx/i.test(text)) add('error', where, text, 'This is placeholder text.', 'Replace it with the real line, or leave the field empty.');
    if (screen && maxLength[where] && [...text].length > maxLength[where]) add('warn', where, text, `${[...text].length} characters; it reads well up to ${maxLength[where]}.`, 'Say the same in fewer words.');
    if (!screen && splitWords(text).length > 16) add('note', where, text, 'A long sentence to say in one breath.', 'Split it into two lines.');
    for (const n of claimNumbers(text)) {
      if (!hasSource(n, source)) add('warn', where, text, `No source found for "${n}".`, 'Check it with the person. If it is true, add it to BRIEF.md under "Approved claims"; if not, take it out.');
    }
    if (/^en/.test(language)) {
      const low = text.toLowerCase();
      const worn = WORN.find((w) => low.includes(w));
      if (worn) add('note', where, text, `"${worn}" is worn out and says nothing specific.`, 'Say the concrete thing: what they get, how fast, for how much.');
      const abs = ABSOLUTE.find((w) => (/\w$/.test(w) ? new RegExp(`(^|[^\\w])${w.replace(/[.#]/g, '\\$&')}(?![\\w])`).test(low) : low.includes(w)));
      if (abs && !source.toLowerCase().includes(abs)) add('warn', where, text, `"${abs}" is a promise someone may have to prove.`, 'Keep it only if the person can back it up; ad platforms reject unproven claims.');
    }
  }
  const words = script.reduce((s, l) => s + splitWords(l.text).length, 0);
  const seconds = round(words / 2.5, 1);
  if (hasVoice && length && words && /^(en|es|fr|it|pt|de|nl)/.test(language) && seconds > length * 1.08) add('warn', 'SCRIPT.md', `${words} words`, `About ${seconds} s of speech for a ${length} s video.`, `Cut to about ${Math.floor(length * 2.4)} words, or make the video longer.`);
  if (copy.ctaText && splitWords(copy.ctaText).length > 5) add('note', 'ctaText', copy.ctaText, 'A button reads best with 2-4 words.', 'For example: Order now, Book a visit, See the menu.');
  const seen = new Map();
  for (const { where, text, screen } of all) { if (!screen) continue; const k = text.toLowerCase(); if (seen.has(k) && !/brand|cta|source/i.test(where)) add('note', where, text, `Says the same as ${seen.get(k)}.`, 'Use the line for something new.'); else seen.set(k, where); }
  const rank = { error: 0, warn: 1, note: 2 };
  issues.sort((a, b) => rank[a.level] - rank[b.level]);
  return { issues, words, speechSeconds: seconds };
}

export async function cmdWords(args) {
  const { dir, pj } = loadProject(args._[0]);
  const r = await wordsReport(dir, pj);
  printResult(r, args.json, (x) => x.issues.length
    ? x.issues.map((i) => `[${i.level}] ${i.where}: "${i.text}"\n    ${i.problem} ${i.fix}`).join('\n') : 'The words are fine: nothing to change.');
  if (r.errors) process.exitCode = 4;
}

/** The words of a project, checked: placeholders, length, claims without a source, worn-out phrases. */
export async function wordsReport(dir, pj) {
  const html = isFile(path.join(dir, 'index.html')) ? fs.readFileSync(path.join(dir, 'index.html'), 'utf8') : '';
  let vars = [];
  try { vars = JSON.parse(html.match(/data-composition-variables='([\s\S]*?)'/)?.[1] || '[]'); } catch { /* caption or montage project */ }
  const inUse = (id) => !vars.length || html.includes(`data-var-text="${id}"`);
  const copy = Object.fromEntries(Object.entries({ ...Object.fromEntries(vars.filter((v) => v.type === 'string').map((v) => [v.id, v.default])), ...(pj.copy || {}) }).filter(([k]) => inUse(k) && !/^(font|logo|heroImage|proofImage)/.test(k)));
  (pj.photos || []).forEach((p, i) => { if (p.text) copy[`photo${i + 1}`] = p.text; });
  const script = isFile(path.join(dir, 'SCRIPT.md')) ? parseScript(fs.readFileSync(path.join(dir, 'SCRIPT.md'), 'utf8')) : [];
  const { PLACEHOLDERS } = await import('./project.mjs');
  const r = checkWords({ copy, script, maxLength: Object.fromEntries(vars.filter((v) => v.maxLength).map((v) => [v.id, v.maxLength])), language: pj.language, length: pj.length || pj.duration, source: sourceText(dir), placeholders: PLACEHOLDERS, hasVoice: Boolean(pj.voice) });
  const count = (l) => r.issues.filter((i) => i.level === l).length;
  return { dir, ok: count('error') === 0, errors: count('error'), warnings: count('warn'), notes: count('note'), words: r.words, speechSeconds: r.speechSeconds, issues: r.issues };
}
