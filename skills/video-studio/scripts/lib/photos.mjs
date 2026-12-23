// Free photos from the internet for people without their own, limited to licences that allow ads and edits.
// `search` finds candidates and puts them on one numbered sheet; `get` places the pick in the project with its credit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UserError, printResult, say, readJson, writeJson, isFile, slugify, expandHome, runCapture } from './util.mjs';
import { requireFfmpeg, toolEnv } from './tools.mjs';
import { effectiveDefaults } from './config.mjs';
import { ALLOWED, licenseSet, describe, getJson, fetchFile, openverseUrl, openverseItemUrl, openverseQueries, commonsUrl, commonsRecords, commonsLicenseFilter, wordScore, writeCredits } from './library.mjs';

const STOCK = ['stocksnap', 'rawpixel', 'nappy'];
const NOT_A_PHOTO = /\b(png|transparent|clip ?art|stickers?|vectors?|illustrat\w*|drawing|sketch|psd|mockups?|templates?|engraving|painting|lithograph|posters?|logos?|icons?|svg|cartoon|collage|border|frame|wallpaper|background removed|remix(ed)?|vintage)\b/i;
const SLOTS = { hero: 'heroImage', proof: 'proofImage' };

/** One Openverse image -> what the person and the flow need. */
export function normalizeImage(r) {
  const w = r.width || null; const h = r.height || null;
  return {
    id: r.id, ...describe({ title: r.title, creator: r.creator, license: r.license, version: r.license_version, licenseUrl: r.license_url, source: r.source || r.provider, page: r.foreign_landing_url }),
    page: r.foreign_landing_url || null, file: r.url || null, thumb: r.thumbnail || null, width: w, height: h,
    tags: (r.tags || []).map((t) => t?.name).filter(Boolean).slice(0, 12), category: r.category || null,
  };
}

export const shapeOf = (w, h) => (!w || !h ? null : h / w > 1.12 ? 'tall' : w / h > 1.12 ? 'wide' : 'square');

/** Real photos first, big enough, in the wanted shape, matching the most words. */
export function rankPhotos(list, { shape = null, q = '', any = false } = {}) {
  return list
    .filter((p) => p.file && ALLOWED.has(p.license) && !/\.(svg|gif|xcf|pdf|djvu|tiff?)(\?|$)/i.test(p.file))
    .filter((p) => any || !NOT_A_PHOTO.test(`${p.title} ${p.tags.slice(0, 6).join(' ')}`))
    .map((p, i) => {
      const small = p.width && p.height ? Math.min(p.width, p.height) < 700 : false;
      const s = shapeOf(p.width, p.height);
      const score = i - 3 * wordScore(q, p.title, p.tags) + (small ? 60 : 0) + (shape && s && s !== shape ? 5 : 0) + (p.shareAlike ? 10 : 0) + (p.source === 'Wikimedia Commons' && !/unsplash/i.test(p.title) ? 6 : 0);
      return { ...p, shape: s, small, score };
    })
    .sort((a, b) => a.score - b.score).map(({ score, category, ...p }) => p);
}

async function findPhotos({ q, licenses, count, shape, any }) {
  const found = new Map(); const notes = []; let left = null; let last = null; let failed = 0;
  const add = (list) => { for (const p of list) if (p.file && licenses.includes(p.license) && !found.has(p.id)) found.set(p.id, p); };
  const good = () => rankPhotos([...found.values()], { shape, q, any }).filter((p) => !p.small && wordScore(q, p.title, p.tags) > 0).length;
  const [first, second] = openverseQueries(q);
  const openverse = (words) => ['Openverse', async () => { const r = await getJson(openverseUrl('images', { q: words, licenses, sources: STOCK, extra: { size: 'large' } }), { cache: true }); if (r.left !== null) left = r.left; add((r.data.results || []).map(normalizeImage)); }];
  // Wikimedia keeps thousands of Unsplash photos from the years they were CC0: as good as stock, no key, no daily limit.
  const commons = (words, filter) => ['Wikimedia Commons', async () => add(commonsRecords((await getJson(commonsUrl({ q: words, type: 'bitmap', filter }), { cache: true, tries: 5 })).data))];
  const allowed = commonsLicenseFilter(licenses);
  const steps = [
    openverse(first),
    commons(first, 'unsplash haslicense:unrestricted'),
    ...(second ? [openverse(second), commons(second, 'unsplash haslicense:unrestricted')] : []),
    commons(q, `filew:>1500 ${allowed}`),
    ...(second ? [commons(first, `filew:>1500 ${allowed}`)] : []),
  ];
  for (const [name, run] of steps) {
    if (good() >= count) break;
    try { await run(); } catch (e) { failed++; last = e; notes.push(`${name}: ${e.limit ? 'daily limit reached' : 'not available right now'}`); }
  }
  if (failed === steps.length && !found.size) throw last;
  return { photos: [...found.values()], notes: [...new Set(notes)], left };
}

/** Any downloaded picture -> an upright JPEG no larger than needed. The file's real type is read, not its name. */
function toJpeg(buffer, out, maxSide = 2400) {
  const { ffmpeg } = requireFfmpeg();
  const tmp = path.join(os.tmpdir(), `vs-photo-${process.pid}-${Date.now()}`);
  fs.writeFileSync(tmp, buffer);
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', tmp, '-vf', `scale='if(gt(iw,ih),min(${maxSide},iw),-2)':'if(gt(iw,ih),-2,min(${maxSide},ih))'`, '-frames:v', '1', '-q:v', '2', out], { timeout: 90000, env: toolEnv() });
    if (r.code !== 0 || !isFile(out)) throw new UserError('That picture could not be opened.', 'Pick another one.');
  } finally { fs.rmSync(tmp, { force: true }); }
  return out;
}

async function makeSheet(results, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-photos-'));
  try {
    const files = await Promise.all(results.map(async (p, i) => {
      try { return toJpeg((await fetchFile(p.thumb || p.file, { what: 'preview' })).buffer, path.join(tmp, `${i}.jpg`), 700); } catch { return null; }
    }));
    const { pictureSheet } = await import('./revise.mjs');
    const cells = results.map((p, i) => ({ label: `${p.title.slice(0, 26)}`, images: files[i] ? [files[i]] : [] }));
    return await pictureSheet({ columns: cells, cellW: 420, cellH: 420, out, title: 'Photos', perRow: 4 });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

const PEOPLE = 'The licence covers the photo, not the people or brands in it: for an ad, avoid recognisable faces and other companies\' logos.';

async function search(args) {
  const q = args._.slice(1).join(' ').trim();
  if (!q) throw new UserError('What should the photo show?', 'Example: studio photos search "fresh bread" --shape tall --project <dir>');
  const dir = args.project ? path.resolve(expandHome(String(args.project))) : null;
  const pj = dir ? readJson(path.join(dir, 'project.json'), null) : null;
  if (dir && !pj) throw new UserError(`No project.json in ${dir}.`, 'Pass the project folder made by `studio new`.');
  const count = Math.min(Math.max(Number(args.count) || 8, 1), 12);
  const shape = args.shape ? String(args.shape) : pj ? shapeOf(pj.width, pj.height) : null;
  if (shape && !['tall', 'wide', 'square'].includes(shape)) throw new UserError(`Unknown shape "${shape}".`, 'Use --shape tall, wide or square');
  const licenses = licenseSet(args.license || 'credit');
  const { photos, notes, left } = await findPhotos({ q, licenses, count, shape, any: Boolean(args.any) });
  const ranked = rankPhotos(photos, { shape, q, any: Boolean(args.any) });
  const big = ranked.filter((p) => !p.small);
  const results = (big.length ? big : ranked).slice(0, count);
  let sheet = null;
  if (results.length && args.sheet !== false) {
    const out = path.join(dir ? path.join(dir, 'stills') : path.join(path.resolve(expandHome(effectiveDefaults().outputDir)), '_staging'), `photos-${slugify(q, 30)}.png`);
    try { say(`> Putting ${results.length} photos on one sheet...`); sheet = await makeSheet(results, args.out ? path.resolve(expandHome(String(args.out))).replace(/(?<!\.(?:png|jpe?g))$/i, '.png') : out); } catch (e) { notes.push(`no picture sheet (${e.message.slice(0, 120)}); open the links instead`); }
  }
  const result = {
    query: q, shape, license: args.license || 'credit', sheet,
    results: results.map((p, i) => ({ number: i + 1, id: p.id, title: p.title, creator: p.creator, licenseName: p.licenseName, needsCredit: p.needsCredit, width: p.width, height: p.height, source: p.source, page: p.page })), searchesLeftToday: left, notes,
    note: results.length ? `Pick by number on the sheet, then: studio photos get <id> --project <dir> --as hero. ${PEOPLE}` : 'Nothing usable found. Try simpler English words (one thing you can see), or use your own photo.',
  };
  printResult(result, args.json, (r) => [
    `Free photos for "${r.query}", licences that allow ads:`,
    ...r.results.map((p) => `${p.number}. ${p.title} - ${p.creator} · ${p.width || '?'}x${p.height || '?'} · ${p.licenseName}${p.needsCredit ? ' (credit needed)' : ''} · ${p.source}\n   id ${p.id}\n   page: ${p.page || '-'}`),
    r.sheet ? `Sheet: ${r.sheet}` : '', ...r.notes, r.note,
  ].filter(Boolean).join('\n'));
}

async function photoById(id) {
  if (/^wm-\d+$/.test(id)) return commonsRecords((await getJson(commonsUrl({ id: id.slice(3), type: 'bitmap' }), { tries: 3 })).data)[0] || {};
  return normalizeImage((await getJson(openverseItemUrl('images', id))).data);
}

async function get(args) {
  const id = args._[1];
  if (!id || !/^(wm-\d+|[0-9a-f-]{20,})$/i.test(id)) throw new UserError('Which photo? Give its id from `studio photos search`.', 'Example: studio photos get <id> --project <dir> --as hero');
  const dir = args.project ? path.resolve(expandHome(String(args.project))) : null;
  const pj = dir ? readJson(path.join(dir, 'project.json'), null) : null;
  if (dir && !pj) throw new UserError(`No project.json in ${dir}.`, 'Pass the project folder made by `studio new`.');
  const as = args.as ? String(args.as) : pj?.photos ? 'photo' : pj ? 'hero' : null;
  if (pj && !(as in SLOTS) && as !== 'photo') throw new UserError(`"${as}" is not a place for a photo.`, 'Use --as hero, --as proof, or --as photo in a montage');
  if (as === 'photo' && pj && !pj.photos) throw new UserError('Only a montage takes a list of photos.', 'Use --as hero or --as proof in this project');
  const p = await photoById(id);
  if (!p.file) throw new UserError('That photo has no download link.', 'Pick another one.');
  if (!ALLOWED.has(p.license)) throw new UserError(`"${p.title}" is ${p.licenseName}, which does not allow use in ads or edits.`, 'Pick a CC0, Public Domain or CC BY photo.');
  say(`> Downloading "${p.title}" (${p.licenseName}, ${p.source})`);
  const { buffer } = await fetchFile(p.file, { what: 'photo', maxBytes: 40 * 1024 * 1024 });
  const name = `${slugify(p.title, 36)}-${id.replace(/^wm-/, '').slice(0, 6)}.jpg`;
  const file = toJpeg(buffer, dir ? path.join(dir, 'assets', 'images', name) : path.resolve(expandHome(String(args.out || name))));
  const warnings = [];
  if (p.shareAlike) warnings.push('CC BY-SA: credit the photographer, and the video may have to be shared under CC BY-SA too. Check this is fine for the client.');
  if (/trademark|personality/i.test(p.restrictions || '')) warnings.push(`The library notes a restriction on this photo: ${p.restrictions}.`);
  let rel = file; let credits = null;
  if (pj) {
    rel = path.relative(dir, file).split(path.sep).join('/');
    const credit = { file: rel, title: p.title, creator: p.creator, license: p.licenseName, licenseUrl: p.licenseUrl, source: p.source, url: p.page, needsCredit: p.needsCredit, line: p.credit };
    if (as === 'photo') pj.photos.push({ file: rel, text: args.text ? String(args.text) : '', seconds: Number(args.seconds) || 2.6, credit });
    else { pj.media = { ...(pj.media || {}), [SLOTS[as]]: rel, ...(pj.media?.[`${as}Focus`] ? { [`${as}Focus`]: '' } : {}) }; pj.mediaCredits = { ...(pj.mediaCredits || {}), [SLOTS[as]]: credit }; }
    writeJson(path.join(dir, 'project.json'), pj);
    credits = writeCredits(dir, pj);
  }
  const result = { file: rel, as, title: p.title, creator: p.creator, license: p.licenseName, source: p.source, needsCredit: p.needsCredit, credit: p.credit, page: p.page, credits, warnings, note: PEOPLE, next: pj ? `studio still "${dir}"` : null };
  printResult(result, args.json, (r) => [
    `Saved ${r.file}: "${r.title}", ${r.license}, ${r.source}.`,
    r.needsCredit ? `Credit needed where the video is posted:\n  ${r.credit}` : 'No credit needed.', ...r.warnings.map((w) => `Warning: ${w}`), r.note, r.next ? `Next: ${r.next}` : '',
  ].filter(Boolean).join('\n'));
}

export async function cmdPhotos(args) {
  const sub = args._[0];
  switch (sub) {
    case 'search': case 'find': return search(args);
    case 'get': case 'download': case 'use': return get(args);
    default:
      throw new UserError(sub ? `Unknown photos command "${sub}".` : 'Say what to do: search or get.',
        'studio photos search "fresh bread" [--shape tall|wide|square] [--license free|credit|sharealike] · studio photos get <id> --project <dir> [--as hero|proof|photo]');
  }
}
