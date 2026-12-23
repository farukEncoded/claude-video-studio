// Maintainers only: writes skills/video-studio/presets/music-picks.json, the shortlist that makes a music search instant.
// Usage: node tools/music-picks.mjs <pieces.json> [--check]   (pieces.json = https://incompetech.com/music/royalty-free/pieces.json)
// --check asks the site for each file with one small HEAD request, two at a time, and leaves out the missing ones.
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchPieces } from '../skills/video-studio/scripts/lib/catalog.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio', 'presets', 'music-picks.json');
const [file, ...flags] = process.argv.slice(2);
const pieces = JSON.parse(fs.readFileSync(file, 'utf8')).filter((p) => !/\(\d+ second\)|loop|\bbum\b|fart/i.test(p.title));

const MOODS = ['upbeat', 'fun', 'funny', 'energetic', 'sport', 'calm', 'warm acoustic', 'inspiring', 'corporate', 'emotional', 'sad', 'epic', 'cinematic', 'dramatic', 'mystery', 'magic', 'horror', 'luxury', 'romantic piano', 'chill', 'groovy', 'modern tech', 'jazz', 'rock', 'pop', 'latin', 'classical', 'christmas', 'world', 'urban', 'ukulele', 'piano', 'guitar', 'calm piano', 'strings'];
const KNOWN = ['Carefree', 'Sneaky Snitch', 'Monkeys Spinning Monkeys', 'Fluffing a Duck', 'Scheming Weasel', 'Inspired', 'Local Forecast - Elevator', 'Wallpaper', 'Cipher', 'Investigations', 'Life of Riley', 'Happy Boy End Theme', 'Merry Go', 'Quirky Dog', 'The Builder', 'Airport Lounge', 'Bossa Antigua', 'George Street Shuffle', 'Lobby Time', 'Deliberate Thought', 'Dreamer', 'Easy Lemon', 'Ascending the Vale', 'Impact Prelude', 'Impact Moderato', 'Volatile Reaction', 'Movement Proposition', 'Five Armies', 'Gymnopedie No 1', 'Wholesome', 'Bright Wish', 'Peaceful Desolation', 'Windswept', 'Daily Beetle', 'Hyperfun', 'Pamgaea', 'Pinball Spring', 'Beachfront Celebration', 'Acoustic Breeze', 'Perspectives', 'Almost in F - Tranquillity', 'Long Stroll', 'Porch Swing Days - slower', 'Village Consort', 'Study And Relax', 'Late Night Radio'];
const pick = new Map();
const add = (id) => { const p = pieces.find((x) => `inc-${x.isrc}` === id); if (p) pick.set(id, p); };
for (const m of MOODS) for (const t of searchPieces(pieces, m, { length: 20, count: 7 })) add(t.id);
for (const m of ['impact', 'upbeat sting', 'magic sting', 'funny sting', 'logo']) for (const t of searchPieces(pieces, m, { length: 5, count: 6 })) add(t.id);
for (const k of KNOWN) { const p = pieces.find((x) => x.title.toLowerCase() === k.toLowerCase()); if (p) pick.set(`inc-${p.isrc}`, p); }

const head = (name) => new Promise((resolve) => {
  const req = https.request(`https://incompetech.com/music/royalty-free/mp3-royaltyfree/${encodeURIComponent(name)}`, { method: 'HEAD', headers: { 'User-Agent': 'video-studio (+https://github.com/farukEncoded/claude-video-studio)' }, timeout: 60000 }, (r) => { r.resume(); resolve(r.statusCode); });
  req.on('timeout', () => req.destroy()); req.on('error', () => resolve(0)); req.end();
});
let list = [...pick.values()];
if (flags.includes('--check')) {
  const status = new Map(); const queue = [...list];
  await Promise.all([1, 2].map(async () => { while (queue.length) { const p = queue.shift(); const s = await head(p.filename); status.set(p.isrc, s); if (s !== 200) console.log(s, p.title); } }));
  list = list.filter((p) => status.get(p.isrc) !== 404);
}
list.sort((a, b) => a.title.localeCompare(b.title, 'en'));
const slim = list.map((p) => ({ title: p.title, filename: p.filename, length: p.length.replace(/^00:/, ''), bpm: Number(p.bpm) || 0, feel: p.feel, instruments: String(p.instruments || '').split(',').slice(0, 5).join(',').trim(), genre: p.genre, isrc: p.isrc }));
const text = `{
  "about": "Facts about ${slim.length} tracks by Kevin MacLeod (incompetech.com), so a music search is instant. The music is his, licensed CC BY 4.0: keep the credit line. The full list is loaded from his site when needed. Made with tools/music-picks.mjs.",
  "source": "https://incompetech.com/music/royalty-free/pieces.json",
  "pieces": [
${slim.map((p) => `    ${JSON.stringify(p)}`).join(',\n')}
  ]
}
`;
fs.writeFileSync(OUT, text);
console.log(`${slim.length} tracks, ${(text.length / 1024).toFixed(0)} kB -> ${OUT}`);
