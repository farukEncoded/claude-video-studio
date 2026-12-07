// Free music and sound effects from the internet, limited to licences that allow ads and edits.
// Search: Openverse (openly licensed audio from Jamendo, Freesound, ccMixter and Wikimedia; no key needed).
// `get` downloads the person's pick into the project, wires it into project.json and records the credit.
import fs from 'node:fs';
import path from 'node:path';
import { UserError, printResult, say, readJson, writeJson, writeText, isFile, slugify, round, fmtSeconds, expandHome, runCapture } from './util.mjs';
import { findFfmpeg, findFfprobe, toolEnv } from './tools.mjs';

const API = 'https://api.openverse.org/v1/audio/';
const UA = 'video-studio (+https://github.com/farukEncoded/claude-video-studio)';
const MAX_BYTES = 60 * 1024 * 1024;

/** Licence sets. All allow commercial use and changes (trim, fade, mix); NC and ND licences are never offered. */
export const LICENSE_SETS = {
  free: ['cc0', 'pdm'],                       // no credit needed
  credit: ['cc0', 'pdm', 'by'],               // default: CC BY needs a credit line
  sharealike: ['cc0', 'pdm', 'by', 'by-sa'],  // CC BY-SA: credit + the video may have to be shared under BY-SA too
};
const ALLOWED = new Set(LICENSE_SETS.sharealike);
const LICENSE_NAMES = { cc0: 'CC0', pdm: 'Public Domain', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const SOURCE_NAMES = { jamendo: 'Jamendo', freesound: 'Freesound', ccmixter: 'ccMixter', wikimedia_audio: 'Wikimedia Commons' };

export function licenseSet(name = 'credit') {
  const set = LICENSE_SETS[String(name).toLowerCase()];
  if (!set) throw new UserError(`Unknown licence choice "${name}".`, 'Use --license free (no credit needed), credit (default) or sharealike');
  return set;
}

export const MUSIC_SOURCES = ['jamendo', 'ccmixter', 'wikimedia_audio'];

/** Openverse search URL: music from music libraries, sound effects from Freesound (categories are too sparse to filter on). */
export function searchUrl({ q, licenses = LICENSE_SETS.credit, sfx = false, sources = null, pageSize = 20 }) {
  const u = new URL(API);
  u.searchParams.set('q', q);
  u.searchParams.set('license', licenses.join(','));
  const src = sources && sources.length ? sources : sfx ? ['freesound'] : MUSIC_SOURCES;
  u.searchParams.set('source', src.join(','));
  u.searchParams.set('mature', 'false');
  u.searchParams.set('page_size', String(pageSize));
  return u.toString();
}

/** One Openverse result -> what the person and the flow need. */
export function normalizeTrack(r) {
  const lic = String(r.license || '').toLowerCase();
  const ver = r.license_version && !['cc0', 'pdm'].includes(lic) ? ` ${r.license_version}` : '';
  const licenseName = `${LICENSE_NAMES[lic] || lic.toUpperCase()}${ver}`;
  const sourceName = SOURCE_NAMES[r.source] || SOURCE_NAMES[r.provider] || r.source || r.provider || 'Openverse';
  const title = String(r.title || 'Untitled').trim();
  const creator = String(r.creator || 'Unknown artist').trim();
  return {
    id: r.id,
    title,
    creator,
    seconds: r.duration ? round(r.duration / 1000, 1) : null,
    license: lic,
    licenseName,
    licenseUrl: r.license_url || null,
    needsCredit: !['cc0', 'pdm'].includes(lic),
    shareAlike: /(^|-)sa$/.test(lic),
    source: sourceName,
    listen: r.foreign_landing_url || null,
    file: r.url || null,
    filetype: r.filetype || null,
    tags: [...(r.genres || []), ...(r.tags || []).map((t) => t?.name)].filter(Boolean).slice(0, 6),
    credit: `"${title}" by ${creator}, ${licenseName}${r.license_url ? ` (${r.license_url})` : ''}, via ${sourceName}${r.foreign_landing_url ? `: ${r.foreign_landing_url}` : ''}`,
  };
}

/** Keep usable results and put the best fits first, keeping the search's own order otherwise. */
export function rankTracks(tracks, { length = null, sfx = false } = {}) {
  const usable = tracks.filter((t) => t.file && ALLOWED.has(t.license) && !/^midi?$/i.test(t.filetype || ''));
  const scored = usable.map((t, i) => {
    let score = i;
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

/** Broader queries to try when the exact words find too little. */
export function fallbackQueries(q, sfx = false) {
  const words = String(q).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const out = [String(q).trim()];
  if (words.length > 2) out.push(words.slice(0, 2).join(' '));
  for (const w of words.slice(0, 2)) out.push(w);
  if (!sfx) out.push(`${words[0] || 'upbeat'} instrumental`);
  return [...new Set(out.filter(Boolean))];
}

async function getJson(url) {
  let res;
  try { res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) }); }
  catch (e) { throw new UserError(`Could not reach the free music library (${e.cause?.code || e.message}).`, 'Check the internet connection, or send your own track.'); }
  if (res.status === 429) throw new UserError('The free music library is busy (rate limit).', 'Wait a minute and search again, or send your own track.');
  if (res.status === 404) throw new UserError('That track was not found in the library.', 'Search again and use an id from the results.');
  if (!res.ok) throw new UserError(`The free music library answered ${res.status}.`, 'Try again in a minute, or send your own track.');
  return res.json();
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

export async function search(args) {
  const sfx = Boolean(args.sfx);
  const proj = args.project ? projectInfo(args.project) : null;
  let q = args._.slice(1).join(' ').trim();
  if (!q && proj) q = [proj.pj.music?.mood, proj.pj.style !== 'brand' ? proj.pj.style : '', 'instrumental'].filter((x) => x && x !== 'auto').join(' ');
  if (!q) throw new UserError('What should the music sound like?', 'Example: studio music search "upbeat corporate" --length 20');
  const count = Math.min(Math.max(Number(args.count) || 6, 1), 15);
  const licenses = licenseSet(args.license || 'credit');
  const length = Number(args.length) || projectLength(proj?.pj) || null;
  const sources = args.source ? String(args.source).split(',').map((s) => s.trim()).filter(Boolean) : null;

  const seen = new Map();
  const tried = [];
  for (const query of fallbackQueries(q, sfx)) {
    const fitting = rankTracks([...seen.values()], { length, sfx }).filter((t) => t.fits);
    if (fitting.length >= count) break;
    tried.push(query);
    const data = await getJson(searchUrl({ q: query, licenses, sfx, sources }));
    for (const r of data.results || []) if (!seen.has(r.id)) seen.set(r.id, normalizeTrack(r));
  }
  const results = rankTracks([...seen.values()], { length, sfx }).slice(0, count);
  const result = {
    query: q, kind: sfx ? 'sound effect' : 'music', length, license: args.license || 'credit', tried, results,
    note: results.length ? 'Pick one by id: studio music get <id> --project <dir>. Open "listen" to hear it first.'
      : (args.license === 'free' ? 'Nothing found with no-credit licences. Try --license credit (CC BY: only a credit line in the post), other words, or send your own track.'
        : 'Nothing usable found. Try other words (mood, genre, instrument), or send your own track.'),
  };
  printResult(result, args.json, (r) => [
    `Free ${r.kind} for "${r.query}"${r.length ? ` (video ${r.length}s)` : ''}, licences that allow ads:`,
    ...r.results.map((t, i) => `${i + 1}. ${t.title} - ${t.creator} · ${t.seconds ? fmtSeconds(t.seconds) : '?'} · ${t.licenseName}${t.needsCredit ? ' (credit needed)' : ''} · ${t.source}${t.fits ? '' : ' · may not fit'}\n   id ${t.id}\n   listen: ${t.listen || '-'}`),
    r.note,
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

async function download(url, destBase, filetype) {
  if (!/^https:\/\//i.test(url)) throw new UserError('The track has no secure download link.', 'Pick another track.');
  let res;
  try { res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(120000) }); }
  catch (e) { throw new UserError(`Download failed (${e.cause?.code || e.message}).`, 'Try again, or pick another track.'); }
  if (!res.ok) throw new UserError(`Download failed (${res.status}).`, 'The file may have moved: pick another track.');
  const ct = res.headers.get('content-type') || '';
  if (/text\/html|application\/json/i.test(ct)) throw new UserError('The link gave a web page, not an audio file.', 'Pick another track, or download it from its "listen" page and send me the file.');
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new UserError(`The file is too large (${Math.round(len / 1e6)} MB).`, 'Pick a shorter track.');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new UserError('The file is too large.', 'Pick a shorter track.');
  if (buf.length < 2000) throw new UserError('The download was empty.', 'Pick another track.');
  const file = destBase + extFor(ct, filetype);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return file;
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

export function creditsMarkdown(existing, entry) {
  const head = '# Credits\n\nMusic and sounds used in this video. Keep these lines with the video; CC BY and CC BY-SA need the\ncredit shown where the video is posted (caption, description or end card).\n\n';
  const text = existing && existing.trim() ? existing.replace(/\s*$/, '\n') : head;
  const line = `- ${entry.role}: ${entry.credit}`;
  return text.includes(line) ? text : `${text}${line}\n`;
}

export async function get(args) {
  const id = args._[1];
  if (!id || !/^[0-9a-f-]{20,}$/i.test(id)) throw new UserError('Which track? Give its id from `studio music search`.', 'Example: studio music get 3b4580e1-1454-4b4c-a03a-e03bf4af0849 --project <dir>');
  const sfx = args.as === 'sfx' || Boolean(args.sfx);
  const proj = args.project ? projectInfo(args.project) : null;
  const t = normalizeTrack(await getJson(`${API}${encodeURIComponent(id)}/`));
  if (!ALLOWED.has(t.license)) throw new UserError(`"${t.title}" is ${t.licenseName}, which does not allow use in ads or edits.`, 'Pick a CC0, Public Domain or CC BY track.');
  if (!t.file) throw new UserError(`"${t.title}" has no download link.`, 'Pick another track.');

  const role = sfx ? 'Sound effect' : 'Music';
  const name = `${sfx ? 'sfx' : 'music'}-${slugify(t.title, 40)}`;
  let destBase;
  if (proj) destBase = path.join(proj.dir, 'assets', 'audio', name);
  else if (args.out) destBase = path.resolve(expandHome(String(args.out))).replace(/\.[a-z0-9]{2,4}$/i, '');
  else destBase = path.join(process.cwd(), name);

  say(`> Downloading "${t.title}" by ${t.creator} (${t.licenseName}, ${t.source})`);
  let file = await download(t.file, destBase, t.filetype);
  file = toMp3(file);
  const seconds = audioSeconds(file) ?? t.seconds;
  const warnings = [];
  if (t.shareAlike) warnings.push('CC BY-SA: credit the artist, and the video may have to be shared under CC BY-SA too. Check this is fine for the client.');

  const creditEntry = { role, credit: t.credit };
  const credit = { title: t.title, creator: t.creator, license: t.licenseName, licenseUrl: t.licenseUrl, source: t.source, url: t.listen, needsCredit: t.needsCredit, line: t.credit };
  let rel = file;
  if (proj) {
    rel = path.relative(proj.dir, file).split(path.sep).join('/');
    const pj = proj.pj;
    if (sfx) {
      pj.sfx = Array.isArray(pj.sfx) ? pj.sfx.filter((s) => s.file !== rel) : [];
      const at = args.at === undefined ? 0 : (Number.isFinite(Number(args.at)) ? Number(args.at) : String(args.at));
      pj.sfx.push({ file: rel, at, volume: args.volume !== undefined ? Number(args.volume) : 0.6, credit });
    } else {
      const old = pj.music || {};
      pj.music = { ...old, file: rel, start: args.start !== undefined ? Number(args.start) : 0, volume: args.volume !== undefined ? Number(args.volume) : (old.volume ?? null), credit };
      const len = projectLength(pj);
      if (len && seconds && seconds - (pj.music.start || 0) < len - 0.5) warnings.push(`The track (${fmtSeconds(seconds)}) is shorter than the video (${fmtSeconds(len)}); pick a longer one or shorten the video.`);
    }
    writeJson(proj.file, pj);
    const cf = path.join(proj.dir, 'CREDITS.md');
    writeText(cf, creditsMarkdown(isFile(cf) ? fs.readFileSync(cf, 'utf8') : '', creditEntry));
  }

  const result = {
    file: proj ? rel : file, seconds, title: t.title, creator: t.creator, license: t.licenseName, source: t.source,
    needsCredit: t.needsCredit, credit: t.credit, listen: t.listen, project: proj ? proj.dir : null,
    credits: proj ? path.join(proj.dir, 'CREDITS.md') : null, warnings,
    next: proj ? `studio build "${proj.dir}"` : 'Use the file in your edit (see ffmpeg-recipes.md for music under a voice).',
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

