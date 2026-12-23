// Free music and sound effects from the internet, limited to licences that allow ads and edits (see library.mjs).
// `search` lists what fits; `get` downloads the person's pick into the project, wires it in and records the credit.
import fs from 'node:fs';
import path from 'node:path';
import { UserError, printResult, say, readJson, writeJson, isFile, slugify, round, fmtSeconds, expandHome, runCapture } from './util.mjs';
import { findFfmpeg, findFfprobe, toolEnv } from './tools.mjs';
import {
  ALLOWED, LICENSE_SETS, licenseSet, describe, parseLicense, getJson, fetchFile, openverseUrl, openverseItemUrl, openverseQueries, ccmixterUrl, commonsUrl, commonsRecords, commonsLicenseFilter, wordScore, writeCredits,
} from './library.mjs';
import { findPieces, pieceById } from './catalog.mjs';
import { SOUNDS, findSounds, projectSound } from './sounds.mjs';

export const MUSIC_SOURCES = ['jamendo', 'ccmixter', 'wikimedia_audio'];

/** Openverse search URL: music from music libraries, sound effects from Freesound (categories are too sparse to filter on). */
export function searchUrl({ q, licenses = LICENSE_SETS.credit, sfx = false, sources = null }) {
  return openverseUrl('audio', { q, licenses, sources: sources?.length ? sources : sfx ? ['freesound'] : MUSIC_SOURCES });
}

/** One Openverse audio result -> what the person and the flow need. */
export function normalizeTrack(r) {
  const lic = String(r.license || '').toLowerCase();
  return {
    id: r.id, ...describe({ title: r.title, creator: r.creator || 'Unknown artist', license: lic, version: r.license_version, licenseUrl: r.license_url, source: r.source || r.provider, page: r.foreign_landing_url }),
    seconds: r.duration ? round(r.duration / 1000, 1) : null, listen: r.foreign_landing_url || null, file: r.url || null, filetype: r.filetype || null,
    tags: [...(r.genres || []), ...(r.tags || []).map((t) => t?.name)].filter(Boolean).slice(0, 6),
  };
}

/** One ccMixter upload -> the same shape. */
export function normalizeCcmixter(u) {
  const f = (u.files || []).find((x) => /mp3|ogg|flac|wav/i.test(x.file_format_info?.['default-ext'] || '')) || {};
  const { license, version } = parseLicense(u.license_url || u.license_name);
  const t = String(f.file_format_info?.ps || '').match(/^(?:(\d+):)?(\d+):(\d+)$/);
  return {
    id: `ccm-${u.upload_id}`, ...describe({ title: u.upload_name, creator: u.user_real_name || u.user_name, license, version, licenseUrl: u.license_url, source: 'ccmixter', page: u.file_page_url }),
    seconds: t ? (Number(t[1]) || 0) * 3600 + Number(t[2]) * 60 + Number(t[3]) : null, listen: u.file_page_url || null,
    file: String(f.download_url || '').replace(/^http:/, 'https:') || null, filetype: f.file_format_info?.['default-ext'] || null,
    tags: String(u.upload_tags || '').split(',').filter((x) => x && !/^(media|remix|trackback|in_|audio|mp3|44k|stereo|CBR|VBR|attribution|archive|editorial)/i.test(x)).slice(0, 6),
  };
}

const fromCommons = (r) => ({ ...r, listen: r.page, filetype: r.mime.split('/').pop() });

/** Keep usable results and put the best fits first, keeping the library's own order otherwise. */
export function rankTracks(tracks, { length = null, sfx = false, q = '' } = {}) {
  const usable = tracks.filter((t) => t.file && ALLOWED.has(t.license) && !/^midi?$/i.test(t.filetype || ''));
  const scored = usable.map((t, i) => {
    let score = i - 3 * (q ? wordScore(q, t.title, t.tags) : 0);
    let fits = true;
    if (t.seconds) {
      if (sfx) { if (t.seconds > 12) { score += 60; fits = false; } }
      else {
        if (length && t.seconds < length) { score += 50; fits = false; }
        if (t.seconds > 900) { score += 40; fits = false; }
        if (t.seconds < 15) { score += 30; fits = false; }
      }
    }
    if (t.shareAlike) score += 10;
    return { ...t, fits, score };
  });
  return scored.sort((a, b) => a.score - b.score).map(({ score, ...t }) => t);
}

/** Music comes from the catalogue on this computer, with a few from one Openverse search for variety. */
async function findMusic({ q, licenses, count, length, all }) {
  const own = (await findPieces(q, { length, count, all })).map((t) => ({ ...t, fits: !length || t.seconds >= length }));
  if (!own.length) return null;
  let more = { tracks: [], left: null };
  try { more = await findTracks({ q, licenses, sfx: false, sources: ['jamendo'], count: 1, length }); } catch { /* the catalogue alone is enough */ }
  const extra = rankTracks(more.tracks, { length, q }).filter((t) => t.fits).slice(0, Math.floor(count / 3));
  return { results: [...own.slice(0, count - extra.length), ...extra], notes: [], left: more.left };
}

/** Search one library after the other until there are enough usable results. One request each. */
async function findTracks({ q, licenses, sfx, sources, count, length }) {
  const found = new Map(); const notes = []; let left = null;
  const key = (t) => `${t.title}|${t.creator}`.toLowerCase();   // the same track can sit in two libraries
  const add = (list) => { for (const t of list) if (t.file && licenses.includes(t.license) && !found.has(key(t))) found.set(key(t), t); };
  const enough = () => rankTracks([...found.values()], { length, sfx, q }).filter((t) => t.fits).length >= count;
  const [first, second] = openverseQueries(q);
  const openverse = (words) => ['Openverse', async () => { const r = await getJson(searchUrl({ q: words, licenses, sfx, sources }), { cache: true }); if (r.left !== null) left = r.left; add((r.data.results || []).map(normalizeTrack)); }];
  const steps = [
    openverse(first),
    ...(sfx || sources ? [] : [['ccMixter', async () => { for (const r of await Promise.all([0, 5].map((offset) => getJson(ccmixterUrl({ q, offset }), { cache: true, tries: 2 })))) add(r.data.map(normalizeCcmixter)); }]]),
    ...(second ? [openverse(second)] : []),
    ...(sources ? [] : [q, ...openverseQueries(q)].filter((w, i, all) => all.indexOf(w) === i).map((w) => ['Wikimedia Commons', async () => add(commonsRecords((await getJson(commonsUrl({ q: w, type: 'audio', filter: commonsLicenseFilter(licenses) }), { cache: true, tries: 5 })).data).map(fromCommons))])),
  ];
  let failed = 0; let last = null;
  for (const [name, run] of steps) {
    if (enough()) break;
    try { await run(); } catch (e) { failed++; last = e; notes.push(`${name}: ${e.limit ? 'daily limit reached' : 'not available right now'}`); }
  }
  if (failed === steps.length && !found.size) throw last;
  return { tracks: [...found.values()], notes: [...new Set(notes)], left };
}

function projectInfo(dir) {
  if (!dir) return null;
  const d = path.resolve(expandHome(String(dir)));
  const file = path.join(d, 'project.json');
  if (!isFile(file)) throw new UserError(`No project.json in ${d}.`, 'Pass the project folder made by `studio new`.');
  return { dir: d, file, pj: readJson(file, {}) };
}

function projectLength(pj) {
  const n = Number(pj?.duration || pj?.length);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function search(args) {
  const sfx = Boolean(args.sfx);
  const proj = args.project ? projectInfo(args.project) : null;
  let q = args._.slice(1).join(' ').trim();
  if (!q && proj) q = [proj.pj.music?.mood, 'instrumental'].filter((x) => x && x !== 'auto').join(' ');
  if (!q) throw new UserError('What should the music sound like?', 'Example: studio music search "upbeat corporate" --length 20');
  const count = Math.min(Math.max(Number(args.count) || 6, 1), 15);
  const licenses = licenseSet(args.license || 'credit');
  const length = Number(args.length) || projectLength(proj?.pj) || null;
  const sources = args.source ? String(args.source).split(',').map((s) => s.trim()).filter(Boolean) : null;

  const own = sfx && !sources && !args.more ? findSounds(q).slice(0, count) : [];
  let found = own.length ? { results: own, notes: ['These sounds are made on this computer: no download, no credit. Add --more to search Freesound as well.'], left: null } : null;
  if (!found) found = !sfx && !sources && licenses.includes('by') ? await findMusic({ q, licenses, count, length, all: Boolean(args.more) }) : null;
  if (!found) {
    const r = await findTracks({ q, licenses, sfx, sources, count, length });
    found = { results: rankTracks(r.tracks, { length, sfx, q }).slice(0, count), notes: r.notes, left: r.left };
  }
  const { results, notes, left } = found;
  const result = {
    query: q, kind: sfx ? 'sound effect' : 'music', length, license: args.license || 'credit', results, searchesLeftToday: left, notes,
    note: results.length ? 'Pick one by id: studio music get <id> --project <dir>. Open "listen" to hear it first.'
      : (args.license === 'free' ? 'Nothing found with no-credit licences. Try --license credit (CC BY: only a credit line in the post), other words, or send your own track.'
        : 'Nothing usable found. Try other words (mood, genre, instrument), or send your own track.'),
  };
  const slim = ({ id, title, creator, seconds, licenseName, needsCredit, source, listen, tags, bpm, about, fits }) => ({ id, title, creator, seconds, licenseName, needsCredit, source, listen, tags: (tags || []).slice(0, 5), bpm, about: about || undefined, fits });
  printResult({ ...result, results: result.results.map(slim) }, args.json, (r) => [
    `Free ${r.kind} for "${r.query}"${r.length ? ` (video ${r.length}s)` : ''}, licences that allow ads:`,
    ...r.results.map((t, i) => `${i + 1}. ${t.title} - ${t.creator} · ${t.seconds ? fmtSeconds(t.seconds) : '?'} · ${t.licenseName}${t.needsCredit ? ' (credit needed)' : ''} · ${t.source}${t.fits ? '' : ' · may not fit'}${t.about ? `\n   ${t.about}` : ''}\n   id ${t.id}\n   listen: ${t.listen || '-'}`),
    ...r.notes, r.note,
  ].join('\n'));
}

export function extFor(contentType, filetype) {
  const ct = String(contentType || '').toLowerCase();
  if (/mpeg|mp3/.test(ct)) return '.mp3';
  if (/ogg|vorbis|opus/.test(ct)) return '.ogg';
  if (/wav|wave/.test(ct)) return '.wav';
  if (/flac/.test(ct)) return '.flac';
  if (/mp4|m4a|aac/.test(ct)) return '.m4a';
  const ft = String(filetype || '').toLowerCase();
  if (/^mp3/.test(ft)) return '.mp3';
  if (['ogg', 'oga', 'opus'].includes(ft)) return '.ogg';
  if (['wav', 'flac', 'm4a', 'aac'].includes(ft)) return `.${ft}`;
  return '.mp3';
}

/** Duration via ffprobe when available; null if not installed. Throws if the file is not audio. */
function audioSeconds(file) {
  const ffprobe = findFfprobe(findFfmpeg());
  if (!ffprobe) return null;
  const r = runCapture(ffprobe, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', file], { timeout: 30000, env: toolEnv() });
  let j = null;
  try { j = JSON.parse(r.stdout); } catch { /* handled below */ }
  if (r.code !== 0 || !j?.streams?.length) {
    try { fs.rmSync(file); } catch { /* ignore */ }
    throw new UserError('The downloaded file is not playable audio.', 'Pick another track.');
  }
  return j.format?.duration ? round(Number(j.format.duration), 2) : null;
}

/** FLAC and odd formats -> MP3 so every browser and FFmpeg build plays it. */
function toMp3(file) {
  if (/\.(mp3|wav|m4a|ogg)$/i.test(file)) return file;
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return file;
  const out = file.replace(/\.[^.]+$/, '.mp3');
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', file, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', out], { timeout: 300000, env: toolEnv() });
  if (r.code === 0 && isFile(out)) { fs.rmSync(file); return out; }
  return file;
}

async function trackById(id) {
  if (/^inc-/i.test(id)) { const p = await pieceById(id); if (!p) throw new UserError('That track is no longer in the catalogue.', 'Search again.'); return p; }
  if (/^ccm-\d+$/.test(id)) return normalizeCcmixter((await getJson(ccmixterUrl({ id: id.slice(4) }))).data?.[0] || {});
  if (/^wm-\d+$/.test(id)) return fromCommons(commonsRecords((await getJson(commonsUrl({ id: id.slice(3), type: 'audio' }), { tries: 3 })).data)[0] || { mime: '' });
  return normalizeTrack((await getJson(openverseItemUrl('audio', id))).data);
}

const placeOf = (at) => (at === undefined ? 0 : Number.isFinite(Number(at)) ? Number(at) : String(at));

/** A built-in sound: written straight into the project. */
function addOwnSound(id, args) {
  const s = SOUNDS[id];
  if (!s) throw new UserError(`No built-in sound "${id}".`, `Built-in sounds: ${Object.keys(SOUNDS).join(', ')}`);
  if (!args.project) throw new UserError('Which project should the sound go in?', `studio music get own-${id} --project <dir> --at <scene id or seconds>`);
  const proj = projectInfo(args.project); const pj = proj.pj; const file = projectSound(proj.dir, id); const at = placeOf(args.at);
  pj.sfx = (Array.isArray(pj.sfx) ? pj.sfx : []).filter((x) => !(x.file === file && x.at === at));
  pj.sfx.push({ file, at, volume: args.volume !== undefined ? Number(args.volume) : 0.6 });
  writeJson(proj.file, pj);
  const result = { file, seconds: s.seconds, title: s.title, at, needsCredit: false, project: proj.dir, warnings: [], next: `studio review "${proj.dir}"` };
  printResult(result, args.json, (r) => `Added "${r.title}" at ${typeof r.at === 'number' ? `${r.at} s` : `the ${r.at} scene`}. No credit needed.\nNext: ${r.next}`);
}

async function get(args) {
  const id = args._[1];
  if (/^own-/.test(id || '')) return addOwnSound(id.slice(4), args);
  if (!id || !/^(inc-[a-z0-9]+|ccm-\d+|wm-\d+|[0-9a-f-]{20,})$/i.test(id)) throw new UserError('Which track? Give its id from `studio music search`.', 'Example: studio music get 3b4580e1-1454-4b4c-a03a-e03bf4af0849 --project <dir>');
  const sfx = args.as === 'sfx' || Boolean(args.sfx);
  const proj = args.project ? projectInfo(args.project) : null;
  const t = await trackById(id);
  if (!t.file) throw new UserError('That track has no download link.', 'Pick another track.');
  if (!ALLOWED.has(t.license)) throw new UserError(`"${t.title}" is ${t.licenseName}, which does not allow use in ads or edits.`, 'Pick a CC0, Public Domain or CC BY track.');

  const name = `${sfx ? 'sfx' : 'music'}-${slugify(t.title, 40)}`;
  let destBase;
  if (proj) destBase = path.join(proj.dir, 'assets', 'audio', name);
  else if (args.out) destBase = path.resolve(expandHome(String(args.out))).replace(/\.[a-z0-9]{2,4}$/i, '');
  else destBase = path.join(process.cwd(), name);

  say(`> Downloading "${t.title}" by ${t.creator} (${t.licenseName}, ${t.source})...${/^inc-/.test(id) ? ' This site can take a minute.' : ''}`);
  const { buffer, type } = await fetchFile(t.file, { what: 'track' });
  let file = destBase + extFor(type, t.filetype);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  file = toMp3(file);
  const seconds = audioSeconds(file) ?? t.seconds;
  const warnings = [];
  if (t.shareAlike) warnings.push('CC BY-SA: credit the artist, and the video may have to be shared under CC BY-SA too. Check this is fine for the client.');

  const credit = { title: t.title, creator: t.creator, license: t.licenseName, licenseUrl: t.licenseUrl, source: t.source, url: t.listen, needsCredit: t.needsCredit, line: t.credit };
  let rel = file; let credits = null;
  if (proj) {
    rel = path.relative(proj.dir, file).split(path.sep).join('/');
    const pj = proj.pj;
    if (sfx) {
      const at = placeOf(args.at);
      pj.sfx = Array.isArray(pj.sfx) ? pj.sfx.filter((s) => !(s.file === rel && s.at === at)) : [];
      pj.sfx.push({ file: rel, at, volume: args.volume !== undefined ? Number(args.volume) : 0.6, credit });
    } else {
      const old = pj.music || {};
      pj.music = { ...old, file: rel, start: args.start !== undefined ? Number(args.start) : 0, volume: args.volume !== undefined ? Number(args.volume) : (old.volume ?? null), credit };
      const len = projectLength(pj);
      if (len && seconds && seconds - (pj.music.start || 0) < len - 0.5) warnings.push(`The track (${fmtSeconds(seconds)}) is shorter than the video (${fmtSeconds(len)}); pick a longer one or shorten the video.`);
    }
    writeJson(proj.file, pj);
    credits = writeCredits(proj.dir, pj);
  }

  const result = {
    file: proj ? rel : file, seconds, title: t.title, creator: t.creator, license: t.licenseName, source: t.source,
    needsCredit: t.needsCredit, credit: t.credit, listen: t.listen, project: proj ? proj.dir : null, credits, warnings,
    next: proj ? `studio review "${proj.dir}"` : `studio mix <video> --music "${file}"`,
  };
  printResult(result, args.json, (r) => [
    `Saved ${r.file}${r.seconds ? ` (${fmtSeconds(r.seconds)})` : ''}: "${r.title}" by ${r.creator}, ${r.license}, ${r.source}.`,
    r.needsCredit ? `Credit needed where the video is posted:\n  ${r.credit}` : 'No credit needed (public domain), though crediting the artist is kind.',
    ...r.warnings.map((w) => `Warning: ${w}`),
    r.credits ? `Credits saved to ${r.credits}` : '',
    `Next: ${r.next}`,
  ].filter(Boolean).join('\n'));
}

export async function cmdMusic(args) {
  const sub = args._[0];
  switch (sub) {
    case 'search': case 'find': return search(args);
    case 'get': case 'download': case 'use': return get(args);
    default:
      throw new UserError(sub ? `Unknown music command "${sub}".` : 'Say what to do: search or get.',
        'studio music search "upbeat corporate" [--length 20] [--sfx] [--license free|credit|sharealike] · studio music get <id> --project <dir> [--as sfx --at 2.5] [--start 4]');
  }
}
