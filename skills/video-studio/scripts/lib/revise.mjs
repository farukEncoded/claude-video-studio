// Small changes without a full render: `set` changes project.json (with an undo copy), rebuilds and can show the
// one frame that changed; `still` shows any moment; `looks` puts the same frames in several styles on one sheet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  readJson, writeJson, printResult, say, UserError, loadPreset, isFile, isDir, expandHome, slugify, round, getPath, setPath,
  parseValue, escapeHtml, nearest, runCapture, dropFolder,
} from './util.mjs';
import { readState, patchState } from './update.mjs';
import { effectiveDefaults } from './config.mjs';
import { hyperframes } from './tools.mjs';
import { downloadFont } from './fonts.mjs';
import { contrast, inkOn, parseHex, readableOn, shade } from './colors.mjs';
import { BUNDLED_FONTS, buildAny, checkPage, focusOf, formatFindings, resolveLook, sceneOfCopy } from './project.mjs';

const LAYOUTS = ['poster', 'editorial', 'luxe', 'sticker', 'console', 'panel'];
const LOOK_KEYS = ['layout', 'bg', 'bg2', 'ink', 'muted', 'accent', 'accentInk', 'fontDisplay', 'fontBody', 'textCase', 'radius', 'motionSpeed'];
const MEDIA_KEYS = { logo: 'assets/brand', heroImage: 'assets/images', proofImage: 'assets/images', backgroundVideo: 'assets/video' };
const TOP_KEYS = ['title', 'effort', 'platforms', 'fps', 'sync', 'scenes', 'look', 'copy', 'media', 'voice', 'music', 'sounds', 'sfx', 'captions', 'variants', 'photos', 'end'];
const HISTORY_FILES = ['project.json', 'SCRIPT.md', 'transcript.json', 'index.html'];
const HISTORY_MAX = 30;

export function loadProject(dir) {
  dir = path.resolve(expandHome(dir || '.'));
  const pj = readJson(path.join(dir, 'project.json'), null);
  if (!pj) throw new UserError(`No project.json in ${dir}.`, 'Pass the project folder, for example: studio.mjs set <project> ctaText="Order now"');
  return { dir, pj };
}

/** Copy variables the page understands (from its own declaration), e.g. hookLine1, ctaText. */
export function copyKeys(dir, pj) {
  const html = isFile(path.join(dir, 'index.html')) ? fs.readFileSync(path.join(dir, 'index.html'), 'utf8') : '';
  const m = html.match(/data-composition-variables='([\s\S]*?)'/);
  let ids = [];
  try { ids = JSON.parse(m?.[1] || '[]').map((v) => v.id); } catch { /* keep going with project.json */ }
  return [...new Set([...ids, ...Object.keys(pj.copy || {})])].filter((k) => !LOOK_KEYS.includes(k) && !(k in MEDIA_KEYS));
}

const on = (v) => !/^(off|false|no|0|none)$/i.test(String(v));

const AD_SCENES = ['hook', 'value', 'proof', 'offer', 'cta'];
function addScene(pj, id, duration = 3) {
  const scenes = [...(pj.scenes || []), { id, duration }];
  pj.scenes = scenes.sort((a, b) => AD_SCENES.indexOf(a.id) - AD_SCENES.indexOf(b.id));
}

/**
 * Turn one key=value into changes on the project. Friendly keys: any copy line (hookLine1, ctaText), look parts
 * (accent, bg, font), style, captions=off, voice=off, music=off, pace=faster|slower, length=20, scene.hook=3,
 * photo3.text, logo=<file>. Dotted paths into project.json work too.
 */
export function applyChange(pj, key, raw, { copy = [], brand = {} } = {}) {
  const value = parseValue(raw);
  const put = (p, v) => { const from = getPath(pj, p); setPath(pj, p, v); return { key: p, from: from ?? null, to: v }; };
  const sceneSet = key.match(/^scenes?\.([\w-]+)$/);
  const photoSet = key.match(/^photos?\.?(\d+)(?:\.(text|seconds|file|focus|fit))?$/);

  if (key === 'style') {
    const styles = loadPreset('styles').styles;
    if (!styles[value]) throw new UserError(`Unknown style "${value}".`, `Styles: ${Object.keys(styles).join(', ')}`);
    const from = pj.style;
    const keepFont = pj.look && !BUNDLED_FONTS.includes(pj.look.fontDisplay) && pj.language !== 'en' ? { fontDisplay: pj.look.fontDisplay, fontBody: pj.look.fontBody, textCase: 'none' } : {};
    pj.style = value;
    pj.look = { ...resolveLook(value, value === 'brand' ? brand : { colors: brand.colors?.length ? [brand.colors[0]] : [] }), ...keepFont };
    return { key: 'style', from, to: value };
  }
  if (key === 'captions') return put('captions.enabled', on(value));
  if ((key === 'voice' || key === 'music') && !on(value)) {
    const from = pj[key]?.file || null;
    if (pj[key]) { pj[key].file = ''; if (key === 'voice') pj[key].timing = ''; }
    return { key: `${key}.file`, from, to: '' };
  }
  if (key === 'voice') throw new UserError('To change the voice, use the voice command.', 'New AI voice: studio.mjs voice <project> --gender male. Own recording: studio.mjs voice <project> --file <recording>. No voice: voice=off');
  if (key === 'music') {
    const from = pj.music?.file || null; const { credit, start, ...rest } = pj.music || {};
    pj.music = { ...rest, file: String(value) };
    return { key: 'music.file', from, to: String(value) };
  }
  if (key === 'sounds') return put('sounds', on(value) ? 'on' : 'off');
  if (key === 'pace') {
    const f = { faster: 0.8, slower: 1.25, normal: 0 }[String(value).toLowerCase()];
    if (f === undefined) throw new UserError('pace is faster, slower or normal.');
    return put('look.motionSpeed', f ? round(Math.min(2, Math.max(0.5, (pj.look?.motionSpeed || 1) * f)), 2) : 1);
  }
  if (key === 'font') return put('look.fontDisplay', String(value));
  if (key === 'length') {
    const want = Number(value);
    if (!(want >= 2 && want <= 600)) throw new UserError('length is a number of seconds between 2 and 600.');
    if (pj.voice?.file && pj.voice?.timing) throw new UserError('This video follows its voice-over, so its length comes from the script.', 'Shorten or extend SCRIPT.md, then run voice again.');
    const list = pj.photos?.length ? pj.photos : pj.scenes || [];
    const k = pj.photos?.length ? 'seconds' : 'duration';
    const now = list.reduce((s, x) => s + (Number(x[k]) || 0), 0) + (pj.photos?.length ? (Number(pj.titleSeconds) || 0) + (Number(pj.end?.seconds) || 0) : 0);
    const fixed = now - list.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const ratio = (want - fixed) / Math.max(0.1, now - fixed);
    for (const x of list) x[k] = round(Math.max(1, (Number(x[k]) || 2) * ratio), 2);
    pj.length = want;
    return { key: 'length', from: round(now, 2), to: want };
  }
  if (sceneSet) {
    const s = (pj.scenes || []).find((x) => x.id === sceneSet[1]);
    if (!s && pj.template === 'ad' && AD_SCENES.includes(sceneSet[1]) && Number(value) > 0) { addScene(pj, sceneSet[1], Number(value)); return { key: `scenes.${sceneSet[1]}`, from: null, to: Number(value), scene: sceneSet[1] }; }
    if (!s) throw new UserError(`No scene "${sceneSet[1]}".`, `Scenes: ${(pj.scenes || []).map((x) => x.id).join(', ') || 'none'}`);
    if (!on(value)) {
      if (pj.scenes.length < 2) throw new UserError('This is the only scene, so it has to stay.');
      pj.scenes = pj.scenes.filter((x) => x !== s);
      return { key: `scenes.${s.id}`, from: s.duration, to: 'removed' };
    }
    const from = s.duration; s.duration = Number(value);
    if (!(s.duration > 0.3)) throw new UserError('A scene needs a number of seconds, e.g. scene.hook=3');
    if (pj.voice?.file) pj.sync = 'manual';
    return { key: `scenes.${s.id}`, from, to: s.duration, scene: s.id };
  }
  if (photoSet && pj.photos) {
    const i = Number(photoSet[1]) - 1;
    if (!pj.photos[i]) throw new UserError(`There is no photo ${photoSet[1]} (this video has ${pj.photos.length}).`);
    const part = photoSet[2] || 'text';
    const from = pj.photos[i][part] ?? null;
    if (part === 'fit' && !['cover', 'whole', 'auto'].includes(String(value))) throw new UserError(`"${value}" is not a way to fit a photo.`, 'cover fills the picture, whole shows all of the photo, auto decides by its shape.');
    pj.photos[i][part] = part === 'seconds' ? Number(value) : part === 'focus' ? focusOf(value) : String(value);
    return { key: `photo${i + 1}.${part}`, from, to: pj.photos[i][part], scene: `photo${i + 1}` };
  }
  if (key === 'layout' && !LAYOUTS.includes(value)) throw new UserError(`Unknown layout "${value}".`, `Layouts: ${LAYOUTS.join(', ')}`);
  if (LOOK_KEYS.includes(key)) return put(`look.${key}`, value);
  if (key === 'heroFocus' || key === 'proofFocus') return put(`media.${key}`, focusOf(raw));
  if (key in MEDIA_KEYS) { const f = key.replace('Image', 'Focus'); if (f !== key && pj.media?.[f]) pj.media[f] = ''; return put(`media.${key}`, String(value)); }   // a new picture starts in the middle again
  if (copy.includes(key)) {
    // Words for a scene the video does not have yet bring that scene in.
    const scene = pj.template === 'ad' ? sceneOfCopy(key) : null;
    const added = scene && String(raw).trim() && !(pj.scenes || []).some((x) => x.id === scene);
    if (added) addScene(pj, scene);
    return { ...put(`copy.${key}`, String(raw)), ...(added ? { addedScene: scene } : {}) };
  }
  if (key.includes('.') && TOP_KEYS.includes(key.split('.')[0])) return put(key, value);
  if (TOP_KEYS.includes(key) && typeof pj[key] !== 'object') return put(key, value);
  const known = [...copy, ...LOOK_KEYS, ...Object.keys(MEDIA_KEYS), 'heroFocus', 'proofFocus', 'style', 'font', 'pace', 'length', 'captions', 'music', 'voice', 'scene.<id>'];
  const near = nearest(key, known);
  throw new UserError(`"${key}" is not something this project can change.`, near.length ? `Did you mean: ${near.join(', ')}?` : `Try one of: ${known.slice(0, 24).join(', ')}`);
}

/**
 * A new background or accent takes along what stands on it, so that words stay readable: "cream instead of green"
 * needs dark letters. Colours named in the same change are left alone. Returns what else changed.
 */
export function followColours(pj, changes) {
  const look = pj.look || {}; const named = new Set(changes.map((c) => c.key)); const also = [];
  const put = (k, v, follows) => { if (named.has(`look.${k}`) || look[k] === v) return; also.push({ key: `look.${k}`, from: look[k] ?? null, to: v, follows }); look[k] = v; };
  if (named.has('look.bg') && parseHex(look.bg)) {
    const ink = inkOn(look.bg, '#111111'); const light = ink === '#FFFFFF'; put('bg2', shade(look.bg, light ? 0.08 : -0.05), 'look.bg');
    if (contrast(look.ink, look.bg) < 4.5) put('ink', ink, 'look.bg');
    if (contrast(look.muted, look.bg) < 4.5) put('muted', readableOn(light ? '#B8B8C6' : '#5E5E66', look.bg), 'look.bg');
  }
  if (named.has('look.accent') && parseHex(look.accent) && contrast(look.accentInk, look.accent) < 4.5) put('accentInk', inkOn(look.accent), 'look.accent');
  return also;
}

/** Which scene shows a change best. */
export function sceneForKey(key, sceneIds) {
  const k = key.replace(/^(copy|look|media)\./, '');
  const pick = (...ids) => ids.find((id) => sceneIds.includes(id));
  if (/^(hook|hero)/i.test(k) || key.startsWith('look.') || key === 'style') return pick('hook', 'title', 'reveal') || sceneIds[0];
  if (/^(value|point)/i.test(k)) return pick('value') || sceneIds[0];
  if (/^proof/i.test(k)) return pick('proof') || sceneIds[0];
  if (/^offer/i.test(k)) return pick('offer') || sceneIds[0];
  if (/^(cta|brandName|tagline|logo)/i.test(k)) return pick('cta', 'end', 'reveal') || sceneIds[sceneIds.length - 1];
  const direct = key.match(/^(?:scenes\.)?([\w-]+?)(?:\.\w+)?$/)?.[1];
  return sceneIds.includes(direct) ? direct : sceneIds[0];
}

/** A moment inside a scene when its text has arrived and nothing is leaving yet. */
export function settledTime(slot) {
  const d = Number(slot.duration) || 1;
  return round(Number(slot.start) + Math.max(Math.min(d * 0.72, d - 0.35), d * 0.5), 2);
}

// ---------------- history ----------------

export function saveHistory(dir, note) {
  const h = path.join(dir, '.history');
  fs.mkdirSync(h, { recursive: true });
  const files = {};
  for (const f of HISTORY_FILES) if (isFile(path.join(dir, f))) files[f] = fs.readFileSync(path.join(dir, f), 'utf8');
  const list = fs.readdirSync(h).filter((f) => /^\d{4}\.json$/.test(f)).sort();
  const n = list.length ? Number(list[list.length - 1].slice(0, 4)) + 1 : 1;
  writeJson(path.join(h, `${String(n).padStart(4, '0')}.json`), { at: new Date().toISOString(), note, files });
  for (const old of list.slice(0, Math.max(0, list.length + 1 - HISTORY_MAX))) fs.unlinkSync(path.join(h, old));
}

export async function cmdUndo(args) {
  const { dir } = loadProject(args._[0]);
  const h = path.join(dir, '.history');
  const list = isDir(h) ? fs.readdirSync(h).filter((f) => /^\d{4}\.json$/.test(f)).sort() : [];
  if (args.list) {
    return printResult({ dir, changes: list.map((f) => { const e = readJson(path.join(h, f)); return { at: e.at, note: e.note }; }).reverse() }, args.json, (r) => r.changes.map((c) => `${c.at}  ${c.note}`).join('\n') || 'No changes yet.');
  }
  if (!list.length) throw new UserError('Nothing to undo in this project.');
  const last = path.join(h, list[list.length - 1]);
  const e = readJson(last);
  for (const [f, text] of Object.entries(e.files)) fs.writeFileSync(path.join(dir, f), text);
  fs.unlinkSync(last);
  const built = await buildAny(dir);
  printResult({ ok: true, dir, undone: e.note, left: list.length - 1, duration: built.duration, warnings: built.warnings }, args.json, (r) => `Undone: ${r.undone}. ${r.left} earlier change(s) can still be undone.`);
}

// ---------------- stills ----------------

/** PNG of exact moments. items: [{ name, at }]. Returns [{ name, at, file }]. */
export async function takeStills(dir, items, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-stills-'));
  try {
    const at = [...new Set(items.map((i) => String(round(i.at, 2))))];
    const r = await hyperframes(['snapshot', dir, '--at', at.join(','), '--no-end', '--keep', '-o', tmp], { cwd: dir, timeout: 300000 });
    const files = fs.readdirSync(tmp).filter((f) => f.endsWith('.png'));
    if (!files.length) throw new UserError(`Could not take the picture: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ').slice(0, 300)}`, 'Run studio.mjs check on the project first.');
    return items.map((i) => {
      const src = files.find((f) => f === `at-${round(i.at, 2)}s.png`);
      const file = path.join(outDir, `${slugify(i.name)}.png`);
      if (src) fs.copyFileSync(path.join(tmp, src), file);
      return { name: i.name, at: round(i.at, 2), file: src ? file : null };
    });
  } finally { dropFolder(tmp); }
}

export async function cmdStill(args) {
  const { dir } = loadProject(args._[0]);
  const built = await buildAny(dir);
  const slots = built.scenes || [];
  const wanted = args.at ? String(args.at).split(',').map((s) => s.trim()).filter(Boolean) : slots.length ? slots.map((s) => s.id) : [String(round(built.duration / 2, 2))];
  const items = wanted.map((w) => {
    const slot = slots.find((s) => s.id === w);
    if (slot) return { name: w, at: settledTime(slot) };
    const t = Number(w);
    if (!Number.isFinite(t) || t < 0 || t > built.duration) throw new UserError(`"${w}" is not a scene or a second in this video (0-${built.duration}).`, `Scenes: ${slots.map((s) => s.id).join(', ') || 'none'}`);
    return { name: `at-${w}s`, at: Math.min(t, built.duration - 0.05) };
  });
  const stills = await takeStills(dir, items, path.join(dir, 'stills'));
  printResult({ dir, stills, warnings: built.warnings }, args.json, (r) => r.stills.map((s) => `${s.name} (${s.at}s): ${s.file}`).join('\n'));
}

// ---------------- review ----------------

/** Seconds at which something is being said, so the pictures show the captions too. */
function spokenMoments(dir, pj) {
  if (pj.captions?.enabled === false) return [];
  const timing = pj.voice?.timing ? readJson(path.join(dir, pj.voice.timing), null) : null; const offset = Number(pj.voice?.offset ?? 0.2);
  if (timing) return (timing.lines || []).map((l) => (l.start + l.end) / 2 + offset);
  const tf = path.join(dir, pj.captions?.transcript || 'transcript.json'); const heard = pj.template === 'overlay' && isFile(tf) ? readJson(tf, []) : [];
  return (Array.isArray(heard) ? heard : heard.words || []).filter((w) => w.end > w.start).map((w) => (w.start + w.end) / 2);
}

/** Everything to look at before rendering, in one call: the words, the layout check and one picture of every scene. */
export async function cmdReview(args) {
  const { dir } = loadProject(args._[0]);
  const built = await buildAny(dir); const { pj } = loadProject(dir);
  const { wordsReport } = await import('./words.mjs');
  const spoken = spokenMoments(dir, pj); const near = (t) => spoken.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), spoken[0] ?? t);
  const items = [{ name: 'first frame', at: 0 }, ...(built.scenes || []).map((s) => ({ name: s.id, at: spoken.filter((t) => t > s.start + s.duration * 0.45 && t < s.start + s.duration - 0.2).pop() ?? settledTime(s) }))];
  if (items.length === 1) {                                                // captions over a film: moments with words, each only once
    for (const [name, f] of [['early', 0.2], ['middle', 0.5], ['late', 0.8]]) { const at = near(built.duration * f); items.push({ name, at: items.some((x) => Math.abs(x.at - at) < 0.2) ? built.duration * f : at }); }
    items.push({ name: 'end', at: built.duration - 0.3 });
  }
  const [check, stills, words] = await Promise.all([checkPage(dir, pj), takeStills(dir, items, path.join(dir, 'stills')), wordsReport(dir, pj)]);
  const shots = stills.filter((s) => s.file); const wide = (pj.width || 1080) > (pj.height || 1920); const cellW = wide ? 520 : 300;
  const sheet = shots.length ? await pictureSheet({ columns: shots.map((s) => ({ label: `${s.name} · ${s.at} s`, images: [s.file] })), cellW, cellH: Math.round(cellW * pj.height / pj.width), perRow: wide ? 3 : 6, out: path.join(dir, 'stills', 'review.png'), title: pj.title || 'Review' }) : null;
  const findings = check.findings || [];
  const result = {
    ok: !check.errors && !words.errors, dir, seconds: built.duration, sheet, errors: check.errors + words.errors, layout: { errors: check.errors, warnings: check.warnings, findings, ...(check.parsed ? {} : { text: check.text }) },
    words: { errors: words.errors, warnings: words.warnings, issues: words.issues }, warnings: built.warnings, next: check.errors || words.errors ? 'Fix the errors, then review again.' : `studio.mjs render "${dir}"`,
  };
  printResult(result, args.json, (r) => [
    r.ok ? `Ready to render (${r.seconds} s).` : `${r.errors} thing(s) to fix before rendering.`, `Pictures: ${r.sheet}`,
    ...r.words.issues.filter((i) => i.level !== 'note').map((i) => `  [words] ${i.where}: ${i.problem} ${i.fix}`), formatFindings(r.layout.findings), ...r.warnings.map((w) => `  ! ${w}`), `Next: ${r.next}`,
  ].filter(Boolean).join('\n'));
  if (!result.ok) process.exitCode = 4;
}

// ---------------- set ----------------

export async function cmdSet(args) {
  const { dir, pj } = loadProject(args._[0]);
  const pairs = args._.slice(1);
  if (!pairs.length) {
    const copy = copyKeys(dir, pj);
    return printResult({ dir, copy: Object.fromEntries(copy.map((k) => [k, pj.copy?.[k] ?? ''])), look: pj.look, style: pj.style, scenes: pj.scenes, photos: pj.photos, music: pj.music, captions: pj.captions }, args.json,
      (r) => `What you can change:\n${Object.entries(r.copy).map(([k, v]) => `  ${k} = ${v}`).join('\n')}\n  style = ${r.style}\nExample: studio.mjs set "${dir}" ctaText="Order now" --still`);
  }
  const bad = pairs.find((p) => !/^[\w.-]+=/.test(p));
  if (bad) throw new UserError(`"${bad}" is not key=value.`, 'Example: studio.mjs set <project> hookLine1="Fresh at 7" accent=#E4572E');
  const eff = effectiveDefaults(args.preset);
  const copy = copyKeys(dir, pj);
  const changes = pairs.map((p) => { const i = p.indexOf('='); return applyChange(pj, p.slice(0, i), p.slice(i + 1), { copy, brand: { ...(eff.brand || {}), ...(pj.brand || {}) } }); });
  changes.push(...followColours(pj, changes));
  saveHistory(dir, pairs.join('  ').slice(0, 200));

  const warnings = [];
  const files = [...Object.entries(MEDIA_KEYS).map(([k, folder]) => [k, folder, pj.media]), ['file', 'assets/audio', pj.music]];
  for (const [k, folder, box] of files) {
    const v = box?.[k];
    if (!v || isFile(path.join(dir, v))) continue;
    const src = path.resolve(expandHome(v));
    if (!isFile(src)) { warnings.push(`${k}: no file at ${v}`); continue; }
    const rel = `${folder}/${slugify(path.basename(src, path.extname(src)))}${path.extname(src).toLowerCase()}`;
    fs.mkdirSync(path.join(dir, folder), { recursive: true });
    fs.copyFileSync(src, path.join(dir, rel));
    box[k] = rel;
  }
  for (const f of [pj.look?.fontDisplay, pj.look?.fontBody]) {
    if (!f || BUNDLED_FONTS.includes(f) || isDir(path.join(dir, 'assets', 'fonts', slugify(f)))) continue;
    try { say(`> Downloading the ${f} font...`); await downloadFont(f, dir); } catch (e) { warnings.push(`font ${f} not downloaded (${e.message})`); }
  }
  writeJson(path.join(dir, 'project.json'), pj);
  const built = await buildAny(dir);
  const ids = (built.scenes || []).map((s) => s.id);
  const shows = [...new Set(changes.map((c) => c.scene || sceneForKey(c.key, ids)))].filter((id) => ids.includes(id)).slice(0, 4);
  let stills = null;
  if (args.still) stills = await takeStills(dir, shows.length ? shows.map((id) => ({ name: id, at: settledTime(built.scenes.find((s) => s.id === id)) })) : [{ name: 'middle', at: built.duration / 2 }], path.join(dir, 'stills'));
  printResult({ ok: true, dir, changes, shows, duration: built.duration, stills, warnings: [...warnings, ...built.warnings], undo: `undo "${dir}"` }, args.json, (r) => [
    ...r.changes.map((c) => `${c.key}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`),
    ...(r.stills || []).map((s) => `Look: ${s.file}`), ...r.warnings.map((w) => `  ! ${w}`),
  ].join('\n'));
}

// ---------------- looks ----------------

/** One page with labelled pictures, photographed with the same browser that renders the videos. */
/** Photograph a plain local page with the render browser: about a second, where a video snapshot takes over ten. */
async function pageShot(dir, W, H, out) {
  let bin = readState().browser;
  if (!bin || !isFile(bin)) {
    const r = await hyperframes(['browser', 'path'], { timeout: 60000 });
    bin = r.stdout.trim().split(/\r?\n/).pop();
    if (!bin || !isFile(bin)) return false;
    patchState({ browser: bin });
  }
  const profile = path.join(dir, 'profile');
  runCapture(bin, ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--no-first-run', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    `--user-data-dir=${profile}`, `--window-size=${W},${H}`, `--screenshot=${out}`, pathToFileURL(path.join(dir, 'index.html')).href], { timeout: 45000 });
  return isFile(out);
}

export async function pictureSheet({ columns, cellW, cellH, out, title = '', perRow = columns.length }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-sheet-'));
  try {
    const gap = 28; const head = 76; const rows = Math.max(1, ...columns.map((c) => c.images.length));
    const across = Math.min(perRow, columns.length); const block = head + rows * (cellH + gap);
    const W = across * cellW + (across + 1) * gap; const H = Math.ceil(columns.length / across) * block + gap;
    const cols = columns.map((c, i) => {
      const x = gap + (i % across) * (cellW + gap); const y = Math.floor(i / across) * block;
      return `<div class="h" style="left:${x}px;top:${y + 18}px;width:${cellW}px"><b>${i + 1}</b> ${escapeHtml(c.label)}</div>` + c.images.map((img, j) => {
        const rel = `c${i}-${j}${path.extname(img)}`;
        fs.copyFileSync(img, path.join(tmp, rel));
        return `<img src="${rel}" style="left:${x}px;top:${y + head + j * (cellH + gap)}px;width:${cellW}px;height:${cellH}px">`;
      }).join('');
    }).join('\n');
    fs.writeFileSync(path.join(tmp, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>*{margin:0;box-sizing:border-box}html,body{width:${W}px;height:${H}px;background:#15161a;overflow:hidden}#root{position:relative;width:${W}px;height:${H}px;font-family:"Inter",Arial,sans-serif}
.h{position:absolute;color:#fff;font-size:26px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.h b{display:inline-block;min-width:40px;height:40px;line-height:40px;text-align:center;border-radius:20px;background:#fff;color:#15161a;margin-right:8px}
img{position:absolute;object-fit:cover;border-radius:10px;background:#000}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="${W}" data-height="${H}">${cols}</div>
<script>window.__timelines=window.__timelines||{};var tl=gsap.timeline({paused:true});tl.set({},{},1);window.__timelines["main"]=tl;</script></body></html>`);
    writeJson(path.join(tmp, 'hyperframes.json'), { paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' } });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const quick = path.join(tmp, 'sheet.png');
    if (await pageShot(tmp, W, H, quick)) { fs.copyFileSync(quick, out); return out; }
    const shot = path.join(tmp, 'out');
    const r = await hyperframes(['snapshot', tmp, '--at', '0', '--no-end', '--keep', '-o', shot], { cwd: tmp, timeout: 180000 });
    const f = isDir(shot) && fs.readdirSync(shot).find((x) => x.endsWith('.png'));
    if (!f) throw new UserError(`Could not make the comparison sheet: ${(r.stderr || r.stdout).trim().slice(-200)}`);
    fs.copyFileSync(path.join(shot, f), out);
    return out;
  } finally { dropFolder(tmp); }
}

function copyProject(src, dst) {
  fs.cpSync(src, dst, { recursive: true, filter: (s) => !/[\\/](renders|exports|stills|\.history|\.hyperframes|node_modules)([\\/]|$)/.test(s.slice(src.length)) });
}

export async function cmdLooks(args) {
  const { dir, pj } = loadProject(args._[0]);
  if (pj.template === 'overlay') throw new UserError('Caption projects show your own footage, so there are no looks to compare.', 'Change the caption colour instead: studio.mjs set <project> accent=#FFD400 --still');
  const styles = loadPreset('styles').styles;
  const eff = effectiveDefaults(args.preset);
  const brand = { ...(eff.brand || {}), ...(pj.brand || {}) };
  const accent = brand.colors?.[0] || (pj.style === 'brand' ? pj.look?.accent : null);
  const others = { bold: ['bold', 'minimal', 'luxury'], minimal: ['minimal', 'bold', 'corporate'], luxury: ['luxury', 'minimal', 'bold'], playful: ['playful', 'bold', 'minimal'], tech: ['tech', 'minimal', 'bold'], corporate: ['corporate', 'minimal', 'bold'], brand: ['brand', 'minimal', 'luxury'] };
  const list = (args.styles ? String(args.styles).split(',') : others[pj.style] || others.bold).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  for (const s of list) if (!styles[s]) throw new UserError(`Unknown style "${s}".`, `Styles: ${Object.keys(styles).join(', ')}`);
  await buildAny(dir);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-looks-'));
  try {
    say(`> Making the same frames in ${list.length} looks...`);
    const columns = await Promise.all(list.map(async (style) => {
      const d = path.join(work, style);
      copyProject(dir, d);
      const p = readJson(path.join(d, 'project.json'));
      if (style !== pj.style) {
        const keep = { fontDisplay: p.look.fontDisplay, fontBody: p.look.fontBody, textCase: 'none' };
        p.look = { ...resolveLook(style, style === 'brand' ? brand : { colors: accent ? [accent] : [] }), ...(!BUNDLED_FONTS.includes(p.look.fontDisplay) && p.language !== 'en' ? keep : {}) };
        p.style = style;
      }
      writeJson(path.join(d, 'project.json'), p);
      const built = await buildAny(d);
      const slots = built.scenes || [];
      const pick = [slots[0], slots.find((s) => ['value', 'offer'].includes(s.id)) || slots[slots.length - 1]].filter(Boolean);
      const uniq = [...new Map(pick.map((s) => [s.id, s])).values()];
      const shots = await takeStills(d, uniq.map((s) => ({ name: s.id, at: settledTime(s) })), path.join(d, 'stills'));
      return { style, label: styles[style].label, summary: styles[style].summary, images: shots.map((s) => s.file).filter(Boolean) };
    }));
    const cellW = pj.width < pj.height ? 360 : pj.width === pj.height ? 420 : 640;
    const out = path.join(dir, 'stills', 'looks.png');
    await pictureSheet({ columns, cellW, cellH: Math.round(cellW * (pj.height / pj.width)), out, title: 'Looks' });
    printResult({ dir, sheet: out, current: pj.style, looks: columns.map((c, i) => ({ number: i + 1, style: c.style, label: c.label, summary: c.summary })), choose: `set "${dir}" style=<style>` }, args.json,
      (r) => `Sheet: ${r.sheet}\n${r.looks.map((l) => `  ${l.number}. ${l.label} (${l.style}): ${l.summary}`).join('\n')}\nPick one: studio.mjs ${r.choose}`);
  } finally { dropFolder(work); }
}
