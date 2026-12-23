// Free music, sound effects and photos from the internet, limited to licences that allow ads and edits.
// Openverse needs no key, but answers only about 10 searches a day without one. So a search is one request, answers
// are remembered for 30 days, and other libraries stand in: catalog.mjs and ccMixter (music), Wikimedia Commons.
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { UserError, readJson, writeJson, writeText, isFile, round, studioHome } from './util.mjs';
import { noAnswer } from './net.mjs';

const UA = 'video-studio (+https://github.com/farukEncoded/claude-video-studio)';
const OPENVERSE = 'https://api.openverse.org/v1/';
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const CCMIXTER = 'https://ccmixter.org/api/query';
const CACHE_DAYS = 30;

/** Licence sets. All allow commercial use and changes (trim, crop, mix); NC and ND licences are never offered. */
export const LICENSE_SETS = {
  free: ['cc0', 'pdm'],                       // no credit needed
  credit: ['cc0', 'pdm', 'by'],               // default: CC BY needs a credit line
  sharealike: ['cc0', 'pdm', 'by', 'by-sa'],  // CC BY-SA: credit + the result may have to be shared under BY-SA too
};
export const ALLOWED = new Set(LICENSE_SETS.sharealike);
const LICENSE_NAMES = { cc0: 'CC0', pdm: 'Public Domain', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const SOURCE_NAMES = {
  incompetech: 'incompetech.com', jamendo: 'Jamendo', freesound: 'Freesound', ccmixter: 'ccMixter', wikimedia_audio: 'Wikimedia Commons', wikimedia: 'Wikimedia Commons',
  stocksnap: 'StockSnap', rawpixel: 'rawpixel', nappy: 'Nappy', flickr: 'Flickr', nasa: 'NASA',
};

export function licenseSet(name = 'credit') {
  const set = LICENSE_SETS[String(name).toLowerCase()];
  if (!set) throw new UserError(`Unknown licence choice "${name}".`, 'Use --license free (no credit needed), credit (default) or sharealike');
  return set;
}

/** "https://creativecommons.org/licenses/by/3.0/" or "cc-by-sa-4.0" -> { license, version } */
export function parseLicense(text) {
  const t = String(text || '').toLowerCase();
  if (/zero|cc-?0|publicdomain\/zero/.test(t)) return { license: 'cc0', version: '1.0' };
  if (/publicdomain|public domain|\bpd\b|^pd|pdm/.test(t)) return { license: 'pdm', version: '' };
  const m = t.match(/(?:licenses\/|cc[- ])((?:by|nc|nd|sa|sampling)(?:[-+ ](?:nc|nd|sa|by))*\+?)[/ -]*([0-9.]+)?/);
  return m ? { license: m[1].replace(/ /g, '-'), version: m[2] || '' } : { license: t || 'unknown', version: '' };
}

/** The fields every result shares, with the credit line written out. */
export function describe({ title, creator, license, version, licenseUrl, source, page }) {
  const lic = String(license || '').toLowerCase();
  const licenseName = `${LICENSE_NAMES[lic] || lic.toUpperCase()}${version && !['cc0', 'pdm'].includes(lic) ? ` ${version}` : ''}`;
  const t = String(title || 'Untitled').replace(/\s+/g, ' ').trim() || 'Untitled';
  const c = String(creator || '').replace(/\s+/g, ' ').trim();
  const s = SOURCE_NAMES[source] || source || 'Openverse';
  return {
    title: t, creator: c || 'Unknown', license: lic, licenseName, licenseUrl: licenseUrl || null, needsCredit: !['cc0', 'pdm'].includes(lic),
    shareAlike: /(^|-)sa$/.test(lic), source: s,
    credit: `"${t}"${c ? ` by ${c}` : ''}, ${licenseName}${licenseUrl ? ` (${licenseUrl})` : ''}, via ${s}${page ? `: ${page}` : ''}`,
  };
}

// ---------------- requests ----------------

const cacheFile = (key) => path.join(studioHome(), 'cache', 'library', `${createHash('sha1').update(key).digest('hex')}.json`);

/** JSON from a public library, remembered on disk. Errors carry `limit` (used up) or `busy` (try another library). */
/** An answer kept from before, or null. */
export const cachedJson = (url) => { const hit = readJson(cacheFile(url), null); return hit && Date.now() - hit.at < CACHE_DAYS * 86400e3 ? hit.data : null; };

export async function getJson(url, { cache = false, tries = 1, timeout = 20000 } = {}) {
  const hit = cache ? readJson(cacheFile(url), null) : null;
  if (hit && Date.now() - hit.at < CACHE_DAYS * 86400e3) return { data: hit.data, left: null, cached: true };
  try { return await requestJson(url, { cache, tries, timeout }); } catch (e) {
    if (hit) return { data: hit.data, left: null, cached: true };   // offline or busy: an older answer beats none
    throw e;
  }
}

/** GET that waits for a slow server: `fetch` gives up after 10 seconds without a connection and cannot be told otherwise. */
function patientGet(url, { headers = {}, timeout = 180000, maxBytes = 80 * 1024 * 1024, hops = 4 } = {}) {
  return new Promise((resolve, reject) => {
    const fail = (code) => reject(Object.assign(new Error(code), { code }));
    const req = https.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume(); const next = new URL(res.headers.location, url).href;
        return hops > 0 && next.startsWith('https:') ? resolve(patientGet(next, { headers, timeout, maxBytes, hops: hops - 1 })) : fail('too many redirects');
      }
      const parts = []; let size = 0;
      res.on('data', (d) => { size += d.length; if (size > maxBytes) { req.destroy(); fail('too large'); } else parts.push(d); });
      res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] || ''), buffer: Buffer.concat(parts) }));
      res.on('error', (e) => fail(e.code || 'interrupted'));
    });
    const timer = setTimeout(() => { req.destroy(); fail('timeout'); }, timeout);
    req.on('error', (e) => fail(e.code || 'no connection'));
    req.on('close', () => clearTimeout(timer));
  });
}
const slowStart = (e) => /CONNECT_TIMEOUT/.test(e?.cause?.code || '');

const ADDRESSES = 'All addresses that music, sounds and photos come from: references/setup-and-keys.md, "In the cloud".';

async function requestJson(url, { cache, tries, timeout }) {
  const file = cacheFile(url);
  const host = new URL(url).host;
  for (let i = 1; ; i++) {
    let res; let data = null;
    try { res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeout) }).catch(async (e) => {
      if (!slowStart(e) || timeout <= 20000) throw e;
      const r = await patientGet(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, timeout });
      return new Response(r.buffer, { status: r.status, headers: { 'content-type': r.type } });
    }); }
    catch (e) { throw Object.assign(noAnswer('Could not reach the free library', url, e, 'Or send your own file.', ADDRESSES), { busy: true }); }
    if (res.status === 429) throw Object.assign(new UserError(`The free library at ${host} has reached its limit for now.`, 'Try again tomorrow, or send your own file.'), { limit: true });
    if (res.status === 404) throw new UserError('That item was not found in the library.', 'Search again and use an id from the results.');
    if (res.ok) data = await res.json().catch(() => null);
    const busy = !data || /too-busy|maxlag|ratelimited/.test(data?.error?.code || '');
    if (!busy) {
      const left = Number(res.headers.get('x-ratelimit-available-anon_search') ?? NaN);
      if (cache) { try { writeJson(file, { at: Date.now(), url, data }); } catch { /* the cache is only a help */ } }
      return { data, left: Number.isFinite(left) ? left : null, cached: false };
    }
    if (i >= tries) throw Object.assign(new UserError(`The free library at ${host} is busy (${data?.error?.code || res.status}).`, 'Try again in a minute, or send your own file.'), { busy: true });
    await new Promise((r) => setTimeout(r, 700 * i));
  }
}

/** Download a file; refuses web pages and anything over the size limit. Returns { buffer, type }. */
export async function fetchFile(url, { maxBytes = 60 * 1024 * 1024, what = 'file' } = {}) {
  if (!/^https:\/\//i.test(url || '')) throw new UserError(`The ${what} has no secure download link.`, 'Pick another one.');
  let res;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(180000) }).catch(async (e) => {
      if (!slowStart(e)) throw e;
      const r = await patientGet(url, { headers: { 'User-Agent': UA }, maxBytes });
      return new Response(r.buffer, { status: r.status, headers: { 'content-type': r.type } });
    });
  } catch (e) { throw noAnswer('Download failed', url, e, 'Or pick another one.', ADDRESSES); }
  if (!res.ok) throw new UserError(`Download failed (${res.status}).`, 'The file may have moved: pick another one.');
  const type = res.headers.get('content-type') || '';
  if (/text\/html|application\/json/i.test(type)) throw new UserError(`The link gave a web page, not a ${what}.`, 'Pick another one, or download it from its page and send me the file.');
  if (Number(res.headers.get('content-length') || 0) > maxBytes) throw new UserError(`The ${what} is too large.`, 'Pick another one.');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > maxBytes) throw new UserError(`The ${what} is too large.`, 'Pick another one.');
  if (buffer.length < 2000) throw new UserError('The download was empty.', 'Pick another one.');
  return { buffer, type };
}

// ---------------- search words ----------------

const words = (q) => [...new Set(String(q).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2))];

const FILLER = new Set(['music', 'song', 'track', 'instrumental', 'background', 'sound', 'effect', 'photo', 'picture', 'image', 'the', 'and', 'for', 'with']);

/** Openverse wants every word to match, so ask for the two that say most, then for the first one alone. */
export function openverseQueries(q) {
  const w = words(q).filter((x) => !FILLER.has(x));
  const best = w.length ? w : words(q);
  return [...new Set([best.slice(0, 2).join(' '), best[0]].filter(Boolean))];
}

/** How many of the asked words a result mentions (title counts double). */
export function wordScore(q, title, tags = []) {
  const t = String(title).toLowerCase(); const all = tags.join(' ').toLowerCase();
  return words(q).reduce((s, w) => s + (t.includes(w) ? 2 : 0) + (all.includes(w) ? 1 : 0), 0);
}

// ---------------- Openverse, ccMixter, Wikimedia ----------------

export function openverseUrl(kind, { q, licenses, sources, extra = {}, pageSize = 20 }) {
  const u = new URL(`${kind}/`, OPENVERSE);
  const set = { q, license: licenses.join(','), source: sources.join(','), mature: 'false', page_size: String(pageSize), ...extra };
  for (const [k, v] of Object.entries(set)) u.searchParams.set(k, v);
  return u.toString();
}
export const openverseItemUrl = (kind, id) => new URL(`${kind}/${encodeURIComponent(id)}/`, OPENVERSE).toString();

/** ccMixter fails on long answers, so ask for five at a time. */
export function ccmixterUrl({ q, id, offset = 0 }) {
  const u = new URL(CCMIXTER);
  const set = id ? { f: 'json', ids: id } : { f: 'json', limit: '5', offset: String(offset), search: words(q).filter((x) => !FILLER.has(x)).slice(0, 3).join(' ') || q, search_type: 'any', sort: 'rank', lic: 'open' };
  for (const [k, v] of Object.entries(set)) u.searchParams.set(k, v);
  return u.toString();
}

export function commonsUrl({ q, id, type, filter = '', limit = 30, thumb = 500 }) {
  const u = new URL(COMMONS);
  const pick = id ? { pageids: id } : { generator: 'search', gsrsearch: [`filetype:${type}`, words(q).slice(0, 4).join(' '), filter].filter(Boolean).join(' '), gsrnamespace: '6', gsrlimit: String(limit) };
  const set = { action: 'query', format: 'json', formatversion: '2', ...pick, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(thumb) };
  for (const [k, v] of Object.entries(set)) u.searchParams.set(k, v);
  return u.toString();
}

/** Wikimedia search filter for the licences we may use, so all results count. */
export const commonsLicenseFilter = (licenses) => `haslicense:${['unrestricted', ...(licenses.includes('by') ? ['attribution'] : []), ...(licenses.includes('by-sa') ? ['sharealike'] : [])].join('|')}`;

const plain = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&quot;/g, "'").replace(/\s+/g, ' ').trim();

/** Wikimedia pages -> plain records { id, title, creator, license, ... , info }. */
export function commonsRecords(data) {
  return (data?.query?.pages || []).filter((p) => p.imageinfo?.[0]).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => {
    const i = p.imageinfo[0]; const m = i.extmetadata || {};
    const { license, version } = parseLicense(m.License?.value || m.LicenseShortName?.value);
    const page = i.descriptionurl || null;
    return {
      id: `wm-${p.pageid}`, ...describe({ title: plain(m.ObjectName?.value) || String(p.title).replace(/^File:|\.\w+$/g, ''), creator: plain(m.Artist?.value).slice(0, 80), license, version, licenseUrl: m.LicenseUrl?.value, source: 'wikimedia', page }),
      page, file: i.url, thumb: i.thumburl || null, mime: i.mime || '', width: i.width || null, height: i.height || null,
      seconds: i.duration ? round(i.duration, 1) : null, tags: plain(m.Categories?.value).split('|').slice(0, 8), restrictions: plain(m.Restrictions?.value),
    };
  });
}

// ---------------- credits ----------------

const CREDIT_HEAD = '# Credits\n\nMusic, sounds and photos used in this video. Keep these lines with the video; CC BY and CC BY-SA need the\ncredit shown where the video is posted (caption, description or end card).\n\n';
const MANAGED = /^- (Music|Sound effect|Photo): /;

/** Credit lines for what the project uses now. */
export function creditLines(pj) {
  const out = [];
  if (pj.music?.file && pj.music.credit?.line) out.push(`- Music: ${pj.music.credit.line}`);
  for (const s of pj.sfx || []) if (s.credit?.line) out.push(`- Sound effect: ${s.credit.line}`);
  for (const [k, c] of Object.entries(pj.mediaCredits || {})) if (c?.line && pj.media?.[k] === c.file) out.push(`- Photo: ${c.line}`);
  for (const p of pj.photos || []) if (p.credit?.line) out.push(`- Photo: ${p.credit.line}`);
  return [...new Set(out)];
}

/** CREDITS.md text: our lines follow the project, lines people added themselves stay. */
export function creditsMarkdown(existing, lines) {
  const own = String(existing || '').split(/\r?\n/).filter((l) => /^- /.test(l) && !MANAGED.test(l));
  return `${CREDIT_HEAD}${[...lines, ...own].join('\n')}\n`;
}

export function writeCredits(dir, pj) {
  const file = path.join(dir, 'CREDITS.md');
  const lines = creditLines(pj);
  const old = isFile(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!lines.length && !old) return null;
  writeText(file, creditsMarkdown(old, lines));
  return file;
}
