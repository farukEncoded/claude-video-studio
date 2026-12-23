// Kevin MacLeod's music catalogue (incompetech.com): over 1,400 tracks, all CC BY 4.0, described by mood, instruments,
// tempo and length. The site publishes the list for tools as one file (see its .well-known/openapi.yaml). A shortlist
// comes with this skill (presets/music-picks.json), so a search is instant and never meets a daily limit; the full
// list is loaded only when the shortlist has too little, and kept for 30 days.
import { describe, getJson, cachedJson } from './library.mjs';
import { loadPreset, say } from './util.mjs';

const SITE = 'https://incompetech.com/music/royalty-free';
const GENRES = {
  2: 'African', 3: 'Blues', 4: 'Classical', 5: 'Contemporary', 6: 'Disco', 7: 'Electronica', 8: 'Funk', 9: 'Holiday', 10: 'Horror', 11: 'Jazz', 12: 'Latin', 13: 'Modern',
  14: 'Musical', 15: 'Polka', 16: 'Pop', 18: 'Reggae', 19: 'Rock', 20: 'Silent Film Score', 21: 'Ska', 22: 'Soundtrack', 23: 'Stings', 24: 'Unclassifiable', 25: 'World', 26: 'Urban',
};
const SPECIAL = ['Horror', 'Polka', 'Holiday', 'Silent Film Score', 'Musical', 'Unclassifiable'];   // only when asked for
const HEAVY = ['Dark', 'Eerie', 'Unnerving', 'Aggressive', 'Somber', 'Suspenseful', 'Intense'];     // spoil a friendly ad

// Words people use -> the catalogue's own mood words, best match first.
const MOODS = [
  [/^(upbeat|happy|cheerful|joyful|positive|feelgood|summer|bright|optimistic)$/, ['Bright', 'Bouncy', 'Uplifting']],
  [/^(fun|playful|kids?|children|cute|birthday|party|bouncy)$/, ['Bouncy', 'Bright', 'Humorous']],
  [/^(funny|comedy|silly|quirky|humou?r(ous)?)$/, ['Humorous', 'Bouncy']],
  [/^(energetic|energy|fast|dynamic|driving|motivating)$/, ['Driving', 'Grooving', 'Bright']],
  [/^(sports?|workout|gym|fitness|action|race|racing)$/, ['Action', 'Driving', 'Grooving']],
  [/^(calm|calming|soft|gentle|peaceful|quiet|ambient|relax(ed|ing)?|meditation|yoga|spa|sleep|soothing|slow)$/, ['Calming', 'Relaxed']],
  [/^(warm|cozy|cosy|friendly|acoustic|home|family|bakery|cafe|coffee|folk|natural)$/, ['Relaxed', 'Bright', 'Calming']],
  [/^(inspir\w*|motivational|corporate|business|success|hope(ful)?|uplifting|proud|achievement)$/, ['Uplifting', 'Bright', 'Driving']],
  [/^(emotional|touching|heartfelt|nostalgic|story)$/, ['Uplifting', 'Relaxed', 'Somber']],
  [/^(sad|melancholic|melancholy|somber|sombre|loss)$/, ['Somber', 'Relaxed']],
  [/^(epic|heroic|trailer|powerful|impact|strong|bold|big)$/, ['Epic', 'Intense', 'Uplifting']],
  [/^(cinematic|film|documentary)$/, ['Epic', 'Uplifting', 'Mysterious']],
  [/^(dramatic|tense|tension|suspense(ful)?|thriller|urgent)$/, ['Suspenseful', 'Intense', 'Driving']],
  [/^(myster(y|ious)|curious|investigat\w*)$/, ['Mysterious', 'Mystical']],
  [/^(magic(al)?|fantasy|dreamy|dream|wonder|mystical)$/, ['Mystical', 'Calming']],
  [/^(scary|horror|spooky|creepy|halloween)$/, ['Eerie', 'Unnerving', 'Dark']],
  [/^dark$/, ['Dark']],
  [/^(luxury|elegant|premium|classy|stylish|fashion|beauty|jewel\w*|sophisticated)$/, ['Relaxed', 'Calming', 'Grooving']],
  [/^(romantic|love|wedding|romance)$/, ['Relaxed', 'Uplifting', 'Calming']],
  [/^(chill|lo-?fi|laid-?back|lounge|smooth|easy)$/, ['Relaxed', 'Grooving']],
  [/^(groovy|funky|cool|urban|street|dance)$/, ['Grooving', 'Bouncy']],
  [/^(modern|tech\w*|digital|futuristic|innovation|startup|software|app|electronic|electro|synth\w*)$/, ['Driving', 'Grooving', 'Bright']],
];
const GENRE_WORDS = [
  [/^(jazz|jazzy|swing)$/, 'Jazz'], [/^(electronic|electronica|electro|edm|tech\w*|digital|futuristic|synth\w*|startup|software)$/, 'Electronica'], [/^(hip-?hop|rap|urban|street|trap)$/, 'Urban'],
  [/^rock$/, 'Rock'], [/^pop$/, 'Pop'], [/^(latin|salsa|bossa)$/, 'Latin'], [/^(african|afro)$/, 'African'], [/^(classical|orchestral|orchestra|baroque)$/, 'Classical'], [/^reggae$/, 'Reggae'],
  [/^blues$/, 'Blues'], [/^(funk|funky)$/, 'Funk'], [/^(disco|dance)$/, 'Disco'], [/^(christmas|xmas|holiday|holidays|winter)$/, 'Holiday'], [/^(world|ethnic|arabic|indian|asian|celtic|oriental)$/, 'World'],
  [/^(sting|logo|jingle|intro|impact)$/, 'Stings'], [/^(luxury|elegant|classy|lounge|smooth)$/, 'Jazz'], [/^(horror|halloween|scary)$/, 'Horror'],
];
const INSTRUMENT_WORDS = { acoustic: ['guitar', 'ukulele'], orchestra: ['strings', 'violins'], orchestral: ['strings', 'violins'], elegant: ['piano', 'strings'], romantic: ['piano', 'strings'], wedding: ['piano', 'strings'], drum: ['drums', 'percussion', 'drum kit'], beat: ['drum kit'], beats: ['drum kit'] };
const FILLER = /^(music|song|track|background|instrumental|for|the|and|with|a|an|ad|ads|video|free|something|some|like|style|very|auto)$/;

const toSeconds = (hms) => String(hms || '').split(':').reduce((s, p) => s * 60 + (Number(p) || 0), 0);
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

/** One catalogue entry -> the same shape as every other track. */
export function normalizePiece(p) {
  const page = `${SITE}/index.html?isrc=${encodeURIComponent(p.isrc)}`;
  const base = describe({ title: p.title, creator: 'Kevin MacLeod', license: 'by', version: '4.0', licenseUrl: 'http://creativecommons.org/licenses/by/4.0/', source: 'incompetech', page });
  return {
    id: `inc-${p.isrc}`, ...base, credit: `"${base.title}" Kevin MacLeod (incompetech.com), licensed under Creative Commons: By Attribution 4.0, http://creativecommons.org/licenses/by/4.0/`,
    seconds: toSeconds(p.length), listen: page, file: `${SITE}/mp3-royaltyfree/${encodeURIComponent(p.filename)}`, filetype: 'mp3',
    tags: [...list(p.feel), GENRES[p.genre]].filter(Boolean), about: String(p.description || '').replace(/\s+/g, ' ').trim().slice(0, 140), bpm: Number(p.bpm) || null,
    instruments: list(p.instruments).slice(0, 6),
  };
}

/** Best tracks for a few mood, genre or instrument words. */
export function searchPieces(pieces, q, { length = null, count = 6 } = {}) {
  const words = String(q).toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter((w) => w && !FILLER.test(w));
  const feels = new Map(); const genres = new Set(); const instruments = new Set();
  const plain = [];
  for (const w of words) {
    let known = false;
    for (const [re, m] of MOODS) if (re.test(w)) { known = true; m.forEach((f, i) => feels.set(f, Math.max(feels.get(f) || 0, 4 - i))); }
    for (const [re, g] of GENRE_WORDS) if (re.test(w)) { known = true; genres.add(g); }
    for (const i of INSTRUMENT_WORDS[w] || []) { known = true; instruments.add(i); }
    if (!known) plain.push(w);
  }
  const heavyOk = HEAVY.some((h) => feels.has(h));
  const calm = feels.get('Calming') >= 3 || feels.get('Relaxed') >= 4;
  const scored = [];
  for (const p of pieces) {
    if (!p.isrc || !p.filename) continue;
    const f = list(p.feel); const g = GENRES[p.genre]; const ins = list(p.instruments).map((x) => x.toLowerCase()); const secs = toSeconds(p.length);
    let s = f.reduce((n, x) => n + (feels.get(x) || 0), 0);
    if (genres.has(g)) s += 4;
    for (const i of instruments) if (ins.some((x) => x.includes(i))) { s += 2; }
    const text = `${p.title} ${p.description}`.toLowerCase();
    for (const w of plain) { if (ins.some((x) => x.includes(w.replace(/s$/, '')))) s += 4; else if (f.some((x) => x.toLowerCase() === w)) s += 4; else if (text.includes(w)) s += 2; }
    if (s <= 0) continue;
    if (!heavyOk) s -= 3 * f.filter((x) => HEAVY.includes(x)).length;
    if (SPECIAL.includes(g) && !genres.has(g)) s -= 5;
    if (p.bpm && feels.size) s += calm ? (Number(p.bpm) <= 100 ? 1 : 0) : (Number(p.bpm) >= 105 ? 1 : 0);
    if (length) {
      if (secs < length) s -= 8;
      else if (length <= 12 && secs <= 40) s += 2;
      if (g === 'Stings' && length > 12) s -= 8;
    } else if (secs < 45) s -= 4;
    if (secs > 600) s -= 3;
    scored.push({ p, s });
  }
  return scored.sort((a, b) => b.s - a.s || String(b.p.uploaded).localeCompare(String(a.p.uploaded))).filter((x) => x.s > 0).slice(0, count).map((x) => normalizePiece(x.p));
}

const ALL = `${SITE}/pieces.json`;
async function fullCatalog() {
  if (!cachedJson(ALL)) say('> Loading the full music catalogue (once a month, up to a minute)...');
  const { data } = await getJson(ALL, { cache: true, timeout: 90000 });
  return Array.isArray(data) ? data : [];
}

/** Best tracks for the words: from the shortlist, or from the full list when that has too little (or `all` is set). */
export async function findPieces(q, { length = null, count = 6, all = false } = {}) {
  const have = cachedJson(ALL);
  const first = searchPieces(have || loadPreset('music-picks').pieces, q, { length, count });
  if (have || (!all && first.length >= Math.min(3, count))) return first;
  try { return searchPieces(await fullCatalog(), q, { length, count }); } catch { return first; }
}

export async function pieceById(id) {
  const same = (x) => `inc-${x.isrc}`.toLowerCase() === String(id).toLowerCase();
  const p = loadPreset('music-picks').pieces.find(same) || (await fullCatalog()).find(same);
  return p ? normalizePiece(p) : null;
}
