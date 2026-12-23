// Uses an installed skill like a person would: start, new video, look, review, render, change, export.
//   node tests/real/first-video.mjs <skill folder> <work folder> [--voice]
// Needs the video tools (install.sh / install.ps1), so it is not part of the unit tests.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [skill, work] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const withVoice = process.argv.includes('--voice');
const report = path.join(work, 'report');
fs.mkdirSync(report, { recursive: true });
let failed = 0;

function studio(...args) {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(skill, 'scripts', 'studio.mjs'), ...args, '--json'], { encoding: 'utf8', timeout: 900000, maxBuffer: 64e6 });
  let j = null; try { j = JSON.parse(r.stdout); } catch { /* shown below */ }
  const ok = r.status === 0 && j;
  console.log(`${ok ? 'ok  ' : 'FAIL'} studio ${args[0]} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  if (!ok) { failed++; console.log(`${r.stdout.slice(-3000)}\n${(r.stderr || '').slice(-2000)}`); }
  return j || {};
}
function expect(what, yes, detail = '') { console.log(`${yes ? 'ok  ' : 'FAIL'} ${what}${yes ? '' : `: ${detail}`}`); if (!yes) failed++; }
function keep(file, name) { if (file && fs.existsSync(file)) fs.copyFileSync(file, path.join(report, name)); }

const start = studio('start', '--for', 'bakery', '--fresh');
expect('the tools are ready', start.ready === true, JSON.stringify(start.missing));
expect('it greets a new person', start.firstRun === true && start.ideas?.length === 3);

const brief = path.join(work, 'brief.json');
fs.writeFileSync(brief, JSON.stringify({
  settings: { type: 'ad', platform: 'reels', length: 9, lang: 'en', style: 'bold', voice: withVoice ? 'ai' : 'none', sounds: 'on' },
  brand: { name: 'Corner Bakery', colors: ['#FFD400'] },
  copy: { hookLine1: 'Warm bread', hookLine2: 'Every morning at 7', point1: 'Sourdough and rye', point2: 'Cinnamon rolls', point3: 'Coffee to go', ctaText: 'Visit us', ctaSub: '12 Mill Street' },
  brief: { claims: ['Open from 7', '12 Mill Street'] },
}));
const made = studio('new', 'Corner Bakery', '--brief', brief, '--out', work);
if (withVoice) {
  fs.writeFileSync(path.join(made.dir, 'SCRIPT.md'), '[hook] Warm bread, every morning at seven.\n[value] Sourdough, rye, and fresh cinnamon rolls.\n[cta] Visit us, at twelve Mill Street.\n');
  const v = studio('voice', made.dir);
  expect('the free voice speaks', v.provider === 'kokoro' && v.seconds > 4 && v.captions > 3, JSON.stringify(v).slice(0, 300));
}
const review = studio('review', made.dir);
expect('nothing to fix', review.errors === 0, JSON.stringify(review.layout?.findings || []).slice(0, 1500));
keep(review.sheet, 'review.png');
const looks = studio('looks', made.dir);
keep(looks.sheet, 'looks.png');

const film = studio('render', made.dir, '--quality', 'draft');
const mp4 = film.files?.[0]?.file;
const p = mp4 ? studio('probe', String(mp4)) : {};
expect('a vertical video with sound', p.width === 1080 && p.height === 1920 && p.hasAudio && p.duration > 5, JSON.stringify(p).slice(0, 300));
if (mp4) keep(studio('sheet', String(mp4)).sheet, 'film.png');

const change = studio('set', made.dir, 'hookLine1=Fresh bread', 'style=minimal', '--still');
keep(change.stills?.[0]?.file, 'changed.png');
expect('the change can be taken back', /Undone|ok/.test(JSON.stringify(studio('undo', made.dir))));
if (mp4) {
  const ex = studio('export', String(mp4), '--platform', 'feed,youtube', '--reframe', 'pad', '--fast');
  expect('two more sizes', ex.results?.length === 2, JSON.stringify(ex).slice(0, 300));
}
if (withVoice && mp4) {
  const heard = studio('transcript', String(mp4), '--lang', 'en');
  expect('it hears its own words', /bread/i.test(JSON.stringify(heard.lines)), JSON.stringify(heard.lines));
}
console.log(failed ? `\n${failed} problem(s)` : '\nEverything worked.');
process.exit(failed ? 1 : 0);
