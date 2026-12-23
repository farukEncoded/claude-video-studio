// Photo montage: a folder of photos becomes a video with a title, slow camera moves, optional captions, an end card
// and music. index.html is written again from project.json on every build, so all changes go through project.json.
import fs from 'node:fs';
import path from 'node:path';
import {
  readJson, writeJson, writeText, printResult, say, UserError, slugify, expandHome, loadPreset, escapeHtml, round, isFile, isDir, runCapture,
} from './util.mjs';
import { requireFfmpeg } from './tools.mjs';
import { probe } from './media.mjs';
import { downloadFont } from './fonts.mjs';
import { BUNDLED_FONTS, audioTags, briefMd, copyDir, projectFontCss, uniqueDir } from './project.mjs';

const PHOTO_EXT = /\.(jpe?g|png|webp|avif|bmp|tiff?|heic|heif)$/i;
const FADE = 0.6;                 // seconds two photos overlap
const MIN_PLAIN = 1.6;            // shortest photo without text
const MIN_TEXT = 2.6;             // shortest photo with a caption, so it can be read
const TRANSITIONS = { bold: 'slide', playful: 'slide', tech: 'wipe', corporate: 'wipe', minimal: 'fade', luxury: 'fade', brand: 'fade' };

/** Photo files from folders, files and comma lists, in natural order (photo2 before photo10). */
export function collectPhotos(inputs, base = process.cwd()) {
  const out = [];
  for (const raw of [].concat(inputs).flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean)) {
    const p = path.resolve(base, expandHome(raw));
    if (isDir(p)) out.push(...fs.readdirSync(p).filter((f) => PHOTO_EXT.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })).map((f) => path.join(p, f)));
    else if (isFile(p)) out.push(p);
    else throw new UserError(`No photo or folder at ${p}.`);
  }
  return out;
}

/** Copy one photo into the project as a JPEG that is upright and no larger than needed. */
function importPhoto(src, dir, index, maxSide) {
  const { ffmpeg } = requireFfmpeg();
  const rel = `assets/images/${String(index + 1).padStart(2, '0')}-${slugify(path.basename(src, path.extname(src)), 32)}.jpg`;
  const out = path.join(dir, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', src, '-vf', `scale='if(gt(iw,ih),min(${maxSide},iw),-2)':'if(gt(iw,ih),-2,min(${maxSide},ih))'`, '-frames:v', '1', '-q:v', '2', out], { timeout: 120000 });
  if (r.code !== 0 || !isFile(out)) return { error: `${path.basename(src)} could not be read${/\.hei[cf]$/i.test(src) ? ' (iPhone HEIC): save it as JPG' : ''}` };
  const p = probe(out);
  return { file: rel, w: p.width, h: p.height };
}

/** Seconds per photo so the whole video lands on `length` (never too short to see or read). */
export function photoSeconds(photos, length, titleSeconds = 0, endSeconds = 0) {
  const floor = photos.map((p) => (p.text ? MIN_TEXT : MIN_PLAIN));
  const room = length - titleSeconds - endSeconds;
  const even = room / Math.max(1, photos.length);
  const fixed = photos.map((_, i) => even < floor[i]);
  const used = floor.reduce((s, f, i) => s + (fixed[i] ? f : 0), 0);
  const free = fixed.filter((f) => !f).length;
  const each = free ? Math.max(MIN_PLAIN, (room - used) / free) : 0;
  return photos.map((_, i) => round(Math.min(7, fixed[i] ? floor[i] : Math.max(floor[i], each)), 2));
}

/** A title needs time to be read: half a second plus a third of a second per word. */
export function titleTime(copy = {}) {
  const words = [copy.title, copy.subtitle].filter(Boolean).join(' ').split(/\s+/).filter(Boolean).length;
  return round(Math.max(2.6, Math.min(6, 1 + words * 0.32)), 1);
}

/** Slots on the timeline. The title sits on the first photo and the end card on the last one. */
export function montageSlots(pj) {
  const T = pj.copy?.title ? Number(pj.titleSeconds ?? titleTime(pj.copy)) : 0;
  const hasEnd = Boolean(pj.copy?.brandName || pj.copy?.ctaText || pj.copy?.ctaSub);
  const E = hasEnd ? Number(pj.end?.seconds ?? 3) : 0;
  const photos = []; let t = 0;
  pj.photos.forEach((p, i) => {
    const own = Math.max(0.8, Number(p.seconds) || 2.5);
    const dur = own + (i === 0 ? T : 0) + (i === pj.photos.length - 1 ? E : 0);
    photos.push({ id: `photo${i + 1}`, start: round(t, 2), duration: round(dur, 2), textStart: round(t + (i === 0 ? T : 0), 2), textEnd: round(t + (i === 0 ? T : 0) + own, 2) });
    t += dur;
  });
  const total = round(t, 2);
  return { photos, total, title: T ? { id: 'title', start: 0, duration: round(T, 2) } : null, end: E ? { id: 'end', start: round(total - E, 2), duration: round(E, 2) } : null };
}

/** cover fills the frame; a photo whose shape is too different is shown whole on a blurred copy of itself. */
export function fitMode(photo, W, H) {
  if (photo.fit === 'cover' || photo.fit === 'whole') return photo.fit;
  const r = (photo.w / photo.h) / (W / H);
  return r > 0.6 && r < 1.65 ? 'cover' : 'whole';
}

function montageHtml(pj, S, { lang, fontCss, audio }) {
  const W = pj.width; const H = pj.height; const L = pj.look; const D = S.total;
  const K = Math.max(0.5, Math.min(2, Number(L.motionSpeed) || 1));
  const n = pj.photos.length;
  const amount = { still: 0.02, gentle: 0.07, lively: 0.13 }[pj.move] ?? 0.07;
  const transition = pj.transition || TRANSITIONS[pj.style] || 'fade';
  const font = (f) => `"${String(f).replace(/"/g, '')}"`;
  const photos = pj.photos.map((p, i) => {
    const s = S.photos[i]; const last = i === n - 1;
    const mode = fitMode(p, W, H);
    const src = escapeHtml(p.file);
    return `      <section id="p${i}" class="photo clip" data-start="${s.start}" data-duration="${round(s.duration + (last ? 0 : FADE), 3)}" data-track-index="${i % 2}" style="z-index:${i + 1}">
        <div id="p${i}-in" class="photo-in">${mode === 'whole' ? `<img class="back" src="${src}" alt="" data-layout-ignore />` : ''}<img id="p${i}-img" class="${mode}" data-layout-ignore src="${src}" alt="${escapeHtml(p.text || '')}" style="object-position:${escapeHtml(p.focus || '50% 50%')}" />${p.text ? '<div class="shade" data-layout-ignore></div>' : ''}</div>
      </section>${p.text ? `
      <div id="c${i}" class="cap-wrap clip" data-start="${s.textStart}" data-duration="${round(s.textEnd - s.textStart, 3)}" data-track-index="3"><p id="c${i}-t" class="cap">${escapeHtml(p.text)}</p></div>` : ''}`;
  }).join('\n');
  const title = S.title ? `
      <section id="title" class="over clip" data-start="0" data-duration="${S.title.duration}" data-track-index="4"><div id="title-shade" class="dim" data-layout-ignore></div>
        <div class="frame" id="title-frame"><h1 id="title-main" class="display">${escapeHtml(pj.copy.title)}</h1>${pj.copy.subtitle ? `<p id="title-sub" class="sub">${escapeHtml(pj.copy.subtitle)}</p>` : ''}</div>
      </section>` : '';
  const logo = pj.media?.logo ? `<img id="end-logo" src="${escapeHtml(pj.media.logo)}" alt="${escapeHtml(pj.copy.brandName || '')}" />` : '';
  const end = S.end ? `
      <section id="end" class="over clip" data-start="${S.end.start}" data-duration="${S.end.duration}" data-track-index="5"><div id="end-shade" class="solid" data-layout-ignore></div>
        <div class="frame" id="end-frame" data-hold>${logo || (pj.copy.brandName ? `<div id="end-brand" class="display">${escapeHtml(pj.copy.brandName)}</div>` : '')}${pj.copy.ctaText ? `<div id="end-cta" class="cta">${escapeHtml(pj.copy.ctaText)}</div>` : ''}${pj.copy.ctaSub ? `<div id="end-sub" class="sub">${escapeHtml(pj.copy.ctaSub)}</div>` : ''}</div>
      </section>` : '';

  const js = [];
  pj.photos.forEach((p, i) => {
    const s = S.photos[i]; const len = round(s.duration + (i === n - 1 ? 0 : FADE), 3);
    const dirs = [[1, 1 + amount, 0, 0], [1 + amount, 1, 0, 0], [1 + amount * 0.8, 1 + amount * 0.8, -amount * 22, amount * 22], [1 + amount * 0.8, 1 + amount * 0.8, amount * 22, -amount * 22]];
    const whole = fitMode(p, W, H) === 'whole';
    const m = whole ? [1, 1 + amount * 0.6, 0, 0] : dirs[i % dirs.length];
    js.push(`tl.fromTo("#p${i}-img", { scale: ${round(m[0], 3)}, xPercent: ${round(m[2], 2)} }, { scale: ${round(m[1], 3)}, xPercent: ${round(m[3], 2)}, duration: ${len}, ease: "none" }, ${s.start});`);
    if (i > 0) {
      const d = round(FADE * Math.min(1.2, K), 2);
      if (transition === 'slide') js.push(`tl.fromTo("#p${i}-in", { xPercent: ${lang.rtl ? -100 : 100} }, { xPercent: 0, duration: ${d}, ease: "expo.inOut" }, ${s.start});`);
      else if (transition === 'wipe') js.push(`tl.fromTo("#p${i}-in", { clipPath: "inset(0% 0% 0% 100%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: ${d}, ease: "power3.inOut" }, ${s.start});`);
      else js.push(`tl.fromTo("#p${i}-in", { opacity: 0 }, { opacity: 1, duration: ${d}, ease: "power1.inOut" }, ${s.start});`);
    }
    if (p.text) {
      const at = round(s.textStart + (i > 0 ? 0.3 : 0.1), 2);
      js.push(`tl.fromTo("#c${i}-t", { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: ${round(0.45 * K, 2)}, ease: "power3.out" }, ${at});`);
      js.push(`tl.to("#c${i}-t", { opacity: 0, duration: 0.22, ease: "power2.in" }, ${round(s.textEnd - 0.24, 2)});`);
    }
  });
  if (S.title) {
    const T = S.title.duration;
    // Settles quickly, then keeps growing a little, so a long title never looks frozen (and never leaves its frame).
    const settle = round(Math.min(0.9 * K, T * 0.4), 2);
    js.push(`tl.fromTo("#title-main", { scale: 0.92 }, { scale: 0.97, duration: ${settle}, ease: "power3.out" }, 0);`);
    js.push(`tl.to("#title-main", { scale: 1, duration: ${round(Math.max(0.2, T - 0.4 - settle), 2)}, ease: "none" }, ${settle});`);
    if (pj.copy.subtitle) js.push(`tl.fromTo("#title-sub", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: ${round(0.5 * K, 2)}, ease: "power3.out" }, 0.3);`);
    js.push(`tl.to("#title-frame", { opacity: 0, y: -20, duration: 0.35, ease: "power2.in" }, ${round(T - 0.4, 2)});`, `tl.to("#title-shade", { opacity: 0, duration: 0.4, ease: "power1.inOut" }, ${round(T - 0.42, 2)});`);
  }
  if (S.end) {
    const s = S.end.start;
    js.push(`tl.fromTo("#end-shade", { opacity: 0 }, { opacity: 0.9, duration: 0.45, ease: "power1.inOut" }, ${s});`);
    const parts = [logo ? '#end-logo' : pj.copy.brandName ? '#end-brand' : null, pj.copy.ctaText ? '#end-cta' : null, pj.copy.ctaSub ? '#end-sub' : null].filter(Boolean);
    parts.forEach((id, i) => js.push(`tl.fromTo("${id}", { opacity: 0, y: 34 }, { opacity: 1, y: 0, duration: ${round(0.5 * K, 2)}, ease: "power3.out" }, ${round(s + 0.2 + i * 0.16, 2)});`));
  }
  // [top, bottom, start, end] margins that stay clear of the apps' own buttons and texts.
  const safe = { '9:16': [302, 676, 122, (pj.platforms || []).includes('tiktok') ? 302 : 194], '4:5': [110, 130, 90, 90], '1:1': [90, 90, 90, 90] }[pj.aspect] || [90, 90, 140, 140];
  const land = W > H;
  const tall = !['latin', 'cyrillic', undefined].includes(lang.script);   // Arabic, Bengali, Hindi… need more room above and below
  return `<!doctype html>
<html lang="${escapeHtml(pj.language || 'en')}" dir="${lang.rtl ? 'rtl' : 'ltr'}" data-resolution="${land ? 'landscape' : W < H ? 'portrait' : 'square'}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>${fontCss}
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${L.bg}; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: ${L.bg}; color: #fff; font-family: ${font(L.fontBody)}, "Inter", sans-serif; font-synthesis: none; }
      .photo, .photo-in, .over, .dim, .solid, .shade, .cap-wrap { position: absolute; inset: 0; overflow: hidden; }
      .photo img { position: absolute; inset: 0; width: 100%; height: 100%; }
      .photo img.cover { object-fit: cover; }
      .photo img.whole { object-fit: contain; }
      .photo img.back { object-fit: cover; filter: blur(36px) brightness(0.62) saturate(1.1); transform: scale(1.14); }
      .shade { background: linear-gradient(180deg, rgba(0,0,0,0) 38%, rgba(0,0,0,0.62) 78%, rgba(0,0,0,0.7) 100%); }
      .cap-wrap { z-index: ${n + 5}; }
      .cap { position: absolute; left: ${lang.rtl ? Math.max(safe[2], safe[3]) : safe[2]}px; right: ${safe[3]}px; bottom: ${safe[1]}px; font-size: ${Math.round(Math.min(W, H) * (land ? 0.05 : 0.056))}px; line-height: ${tall ? 1.5 : 1.18};${tall ? ' padding-bottom: 0.3em;' : ''} font-weight: 700; text-wrap: balance; text-shadow: 0 2px 18px rgba(0,0,0,0.45); }
      .over { z-index: ${n + 10}; }
      .dim { background: rgba(0,0,0,0.5); }
      .solid { background: ${L.bg}; }
      .frame { position: absolute; left: ${pj.aspect === '9:16' ? safe[3] : safe[2]}px; right: ${pj.aspect === '9:16' ? safe[3] : safe[2]}px; top: ${safe[0]}px; bottom: ${safe[1]}px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: ${Math.round(Math.min(W, H) * 0.03)}px; }
      .display { font-family: ${font(L.fontDisplay)}, ${font(L.fontBody)}, sans-serif; font-weight: 800; text-transform: ${L.textCase === 'uppercase' ? 'uppercase' : 'none'}; line-height: ${tall ? 1.32 : 1.04}; text-wrap: balance; max-width: 100%; }
      #title-main { font-size: ${Math.round(Math.min(W, H) * (land ? 0.135 : 0.115))}px; text-shadow: 0 4px 40px rgba(0,0,0,0.35); }
      .sub { font-size: ${Math.round(Math.min(W, H) * 0.044)}px; line-height: 1.3; font-weight: 600; max-width: 100%; }
      #end { color: ${L.ink}; }
      #end-brand { font-size: ${Math.round(Math.min(W, H) * 0.1)}px; }
      #end-logo { max-width: 56%; max-height: 30%; object-fit: contain; }
      .cta { display: inline-block; white-space: nowrap; padding: 0.55em 1.3em; border-radius: ${Math.min(60, Number(L.radius) * 2 || 18)}px; background: ${L.accent}; color: ${L.accentInk}; font-size: ${Math.round(Math.min(W, H) * 0.056)}px; font-weight: 800; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}">
${photos}${title}${end}
      ${audio.join('\n      ')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      (function () {
        function fit(id, min) {
          var el = document.getElementById(id); if (!el) return;
          var size = parseFloat(getComputedStyle(el).fontSize), g = 0, box = el.parentElement;
          while (g++ < 60 && size > min && (el.offsetWidth > box.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > box.clientHeight * 0.7)) { size *= 0.94; el.style.fontSize = size.toFixed(1) + "px"; }
        }
        function build() {
          fit("title-main", 40); fit("end-brand", 36); fit("end-cta", 26);
          var tl = gsap.timeline({ paused: true });
          ${js.join('\n          ')}
          tl.set({}, {}, ${D});
          window.__timelines["main"] = tl;
        }
        build();
      })();
    </script>
  </body>
</html>
`;
}

export function buildMontage(dir) {
  dir = path.resolve(dir);
  const pjFile = path.join(dir, 'project.json');
  const pj = readJson(pjFile);
  const warnings = [];
  if (!pj.photos?.length) throw new UserError('This montage has no photos.', 'Add them: studio.mjs new "<title>" --type montage --photos <folder>');
  const langs = loadPreset('languages').languages;
  const lang = langs[pj.language] || langs[String(pj.language).split('-')[0]] || {};
  const maxSide = Math.round(Math.max(pj.width, pj.height) * 1.25);
  pj.photos = pj.photos.filter((p, i) => {
    const inside = p.file && isFile(path.join(dir, p.file)) && !path.isAbsolute(p.file);
    if (inside && p.w && p.h) return true;
    const src = inside ? path.join(dir, p.file) : path.resolve(expandHome(String(p.file || '')));
    if (!isFile(src)) { warnings.push(`photo ${i + 1} not found: ${p.file}`); return false; }
    const r = importPhoto(src, dir, i, maxSide);
    if (r.error) { warnings.push(r.error); return false; }
    Object.assign(p, r);
    return true;
  });
  if (!pj.photos.length) throw new UserError('None of the photos could be read.', warnings.join('; '));
  const S = montageSlots(pj);
  pj.photos.forEach((p, i) => { if (p.text && Number(p.seconds) < MIN_TEXT - 0.4) warnings.push(`photo ${i + 1} is on screen for ${p.seconds}s: too short to read its caption (use ${MIN_TEXT}s or more)`); });
  const slots = [S.title, ...S.photos, S.end].filter(Boolean);
  const audio = audioTags({ dir, pj, slots, total: S.total, voiceOffset: Number(pj.voice?.offset ?? 0.2), warnings, track: 7 });
  if (!pj.music?.file && !pj.voice?.file) warnings.push('no music yet: a montage without sound feels unfinished');
  fs.writeFileSync(path.join(dir, 'index.html'), montageHtml(pj, S, { lang, fontCss: projectFontCss(dir), audio }));
  pj.duration = S.total;
  writeJson(pjFile, pj);
  // Stills of a photo should show its own caption, not the title card that sits on it.
  const scenes = [S.title, ...S.photos.map((p) => ({ id: p.id, start: p.textStart, duration: round(p.textEnd - p.textStart, 2) })), S.end].filter(Boolean);
  return { dir, kind: 'montage', size: `${pj.width}x${pj.height}`, duration: S.total, photos: pj.photos.length, scenes, captions: 0, audio: audio.length, warnings };
}

export async function newMontage({ title, args, json, type, typeId, platforms, aspect, size, length, language, languages, lang, styleId, brand, look, outDir, eff, brief }) {
  const given = args.photos || brief?.photos;
  if (!given || given === true) throw new UserError('A montage needs photos.', 'studio.mjs new "<title>" --type montage --photos <folder>');
  const baseDir = args.brief ? path.dirname(path.resolve(args.brief)) : process.cwd();
  const items = Array.isArray(given) && typeof given[0] === 'object' ? given.map((p) => ({ ...p, file: path.resolve(baseDir, expandHome(p.file)) })) : collectPhotos(given, baseDir).map((file) => ({ file, text: '' }));
  if (!items.length) throw new UserError('No photos found there.', 'Use JPG, PNG or WebP files.');
  const warnings = [];
  const max = Math.min(60, Number(args.max) || 40);
  if (items.length > max) warnings.push(`using the first ${max} of ${items.length} photos (change with --max)`);
  const photos = items.slice(0, max);
  fs.mkdirSync(outDir, { recursive: true });
  const dir = uniqueDir(outDir, slugify(title));
  for (const d of ['assets/images', 'assets/audio', 'assets/brand', 'assets/fonts', 'context', 'renders', 'exports']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  writeJson(path.join(dir, 'hyperframes.json'), { $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: true } });
  if (lang.font && !BUNDLED_FONTS.includes(lang.font)) {
    try { say(`> Downloading the ${lang.font} font for ${lang.name}...`); await downloadFont(lang.font, dir); } catch (e) { warnings.push(`font ${lang.font} not downloaded (${e.message})`); }
  }
  const copy = {
    title: brief?.copy?.title ?? title, subtitle: args.subtitle || brief?.copy?.subtitle || '',
    brandName: brief?.copy?.brandName ?? brand.name ?? '', ctaText: brief?.copy?.ctaText ?? args.cta ?? '', ctaSub: brief?.copy?.ctaSub ?? '',
  };
  const titleSeconds = titleTime(copy);
  const endSeconds = copy.brandName || copy.ctaText || copy.ctaSub ? 3 : 0;
  const secs = photoSeconds(photos, length, copy.title ? titleSeconds : 0, endSeconds);
  let logo = '';
  if (brand.logo && isFile(path.resolve(expandHome(brand.logo)))) { logo = `assets/brand/logo${path.extname(brand.logo).toLowerCase()}`; fs.copyFileSync(path.resolve(expandHome(brand.logo)), path.join(dir, logo)); }
  const pj = {
    version: 1, title, slug: path.basename(dir), template: 'montage', type: typeId, typeLabel: type.label, effort: args.effort || eff.effort, mode: args.mode || eff.mode,
    platforms, aspect, width: size.width, height: size.height, fps: Number(args.fps || eff.fps || 30), length,
    language, languageName: lang.name, languages, style: styleId, look, copy, titleSeconds, end: { seconds: 3 },
    move: args.move || 'gentle', transition: args.transition || TRANSITIONS[styleId] || 'fade',
    photos: photos.map((p, i) => ({ file: p.file, text: p.text || '', seconds: Number(p.seconds) || secs[i], ...(p.focus ? { focus: p.focus } : {}), ...(p.fit ? { fit: p.fit } : {}) })),
    media: { logo }, voice: null, music: { mood: args.music || type.music, file: '', volume: null }, sfx: [], captions: { enabled: false }, variants: [], createdAt: new Date().toISOString(),
  };
  if (args.context) { const c = path.resolve(expandHome(String(args.context))); if (isDir(c)) copyDir(c, path.join(dir, 'context')); }
  writeJson(path.join(dir, 'project.json'), pj);
  writeText(path.join(dir, 'BRIEF.md'), briefMd(pj, brief?.brief || brief));
  say(`> Preparing ${photos.length} photos...`);
  const built = buildMontage(dir);
  if (Math.abs(built.duration - length) > 1.5) warnings.push(`${photos.length} photos need ${built.duration}s to be seen properly (you asked for ${length}s); use fewer photos for a shorter video`);
  printResult({ dir, slug: pj.slug, template: 'montage', type: typeId, aspect, size: built.size, length: built.duration, language, style: styleId, platforms, photos: built.photos, scenes: built.scenes, files: { project: path.join(dir, 'project.json'), brief: path.join(dir, 'BRIEF.md') }, warnings: [...warnings, ...built.warnings],
    next: [`studio.mjs music search "<mood>" --project "${dir}" --length ${Math.round(built.duration)}`, `studio.mjs set "${dir}" photo1.text="..." --still`, `studio.mjs review "${dir}"`, `studio.mjs render "${dir}"`] }, json,
  (r) => `Created ${r.dir}\n  ${r.photos} photos · ${r.size} · ${r.length}s · style ${r.style}${r.warnings.map((w) => `\n  ! ${w}`).join('')}`);
}
