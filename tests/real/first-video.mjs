// Uses an installed skill like a person would: start, new video, look, review, render, change, export.
//   node tests/real/first-video.mjs <skill folder> <work folder> [--voice | --speak]
// --voice: with the free voice, which speech recognition must understand; --speak: only the voice.
// Needs the video tools (install.sh / install.ps1), so it is not part of the unit tests.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [skill, work] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const withEars = process.argv.includes('--voice'); const withVoice = withEars || process.argv.includes('--speak');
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
// A film as a phone writes it, with the place where it was made; and a subtitle file with a long word and a code in it.
const phone = path.join(work, 'phone.mov'); const subs = path.join(work, 'subs.srt');
const raw = (...args) => spawnSync(process.execPath, [path.join(skill, 'scripts', 'studio.mjs'), ...args], { encoding: 'utf8', timeout: 300000 });
raw('ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=5', '-f', 'lavfi', '-i', 'sine=f=300:d=5', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', '-metadata', 'location=+48.8584+002.2945/', '-metadata', 'comment=private note', phone);
const told = (file) => (raw('ffprobe', '-v', 'error', '-show_entries', 'format_tags', '-of', 'json', String(file)).stdout.match(/48\.8584|private note/g) || []).length;
expect('the phone film tells the place', told(phone) >= 2);
const out = [studio('clip', phone, '--range', '0.5-3', '--fast').clips?.[0]?.files?.[0]?.file, studio('join', phone, phone, '--out', path.join(work, 'joined.mp4'), '--fast').file, studio('mix', phone, '--music', phone, '--replace', '--out', path.join(work, 'mixed.mp4')).file,
  studio('cut-silence', phone, '--out', path.join(work, 'cut.mp4')).output, studio('export', phone, '--platform', 'reels', '--fast').results?.[0]?.file];
expect('finished files do not', out.every((f) => f && fs.existsSync(f) && !told(f)), JSON.stringify(out.map((f) => [f, f && told(f)])));
fs.writeFileSync(subs, '1\n00:00:00,300 --> 00:00:02,300\n<i>Warm bread every morning,</i>\nbaked in Mill Street\n\n2\n00:00:02,400 --> 00:00:04,600\n{\\an8}Geschwindigkeitsbegrenzung aufgehoben\n');
const captions = studio('caption', phone, '--transcript', subs, '--out', work); const seen = captions.dir ? studio('review', captions.dir) : {}; keep(seen.sheet, 'captions.png');
expect('captions from a subtitle file', captions.captions >= 4 && seen.errors === 0, JSON.stringify([captions.captions, seen.errors, seen.layout?.findings || seen]).slice(0, 1500));
if (withEars && mp4) {
  const heard = studio('transcript', String(mp4), '--lang', 'en');
  expect('it hears its own words', /bread/i.test(JSON.stringify(heard.lines)), JSON.stringify(heard.lines));
}
console.log(failed ? `\n${failed} problem(s)` : '\nEverything worked.');
process.exit(failed ? 1 : 0);
