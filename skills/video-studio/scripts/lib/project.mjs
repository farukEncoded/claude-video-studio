// Video projects: `new` (template -> HyperFrames project), `build` (project.json -> index.html timing, audio,
// captions, variables), `render` (check + render + variants), `clone` (language versions), `status`.
import fs from 'node:fs';
import path from 'node:path';
import {
  SKILL_DIR, readJson, writeJson, writeText, printResult, say, UserError, slugify, expandHome, loadPreset,
  escapeHtml, round, isFile, isDir, deepMerge,
} from './util.mjs';
import { effectiveDefaults, readConfig } from './config.mjs';
import { hyperframes, findHyperframes } from './tools.mjs';
import { probe } from './media.mjs';
import { downloadFont } from './fonts.mjs';
import { pickScenes, scenesFromWeights, scenesFromVoice, captionGroups } from './timing.mjs';

export const BUNDLED_FONTS = ['Inter', 'Montserrat', 'Outfit', 'Nunito', 'Oswald', 'League Gothic', 'Archivo Black', 'Space Mono', 'IBM Plex Mono',
  'JetBrains Mono', 'EB Garamond', 'Playfair Display', 'Source Code Pro', 'Noto Sans JP', 'Roboto', 'Open Sans', 'Lato', 'Poppins'];

const PLACEHOLDERS = ['Your big promise', 'in six words', 'First real benefit', 'Second real benefit', 'Third real benefit',
  'A real customer quote goes here.', 'Customer name', 'Special offer', 'Details of the offer', 'example.com', 'Your tagline here'];

// ---------------- look (style + brand) ----------------

export function resolveLook(styleId, brand = {}) {
  const styles = loadPreset('styles').styles;
  const st = styles[styleId] || styles.bold;
  const base = st.base ? styles[st.base] : st;
  const colors = { ...base.colors };
  const bc = brand.colors || [];
  if (Array.isArray(bc) && bc.length) {
    // brand colours: [accent, background?, text?]
    colors.accent = bc[0] || colors.accent;
    if (bc[1]) { colors.bg = bc[1]; colors.bg2 = shade(bc[1], isDark(bc[1]) ? 0.08 : -0.05); colors.ink = isDark(bc[1]) ? '#FFFFFF' : '#111111'; colors.muted = isDark(bc[1]) ? '#B8B8C6' : '#5E5E66'; }
    if (bc[2]) colors.ink = bc[2];
    colors.accentInk = isDark(colors.accent) ? '#FFFFFF' : '#0B0B0F';
  } else if (brand.colors && typeof brand.colors === 'object') Object.assign(colors, brand.colors);
  return {
    bg: colors.bg, bg2: colors.bg2, ink: colors.ink, muted: colors.muted, accent: colors.accent, accentInk: colors.accentInk,
    fontDisplay: brand.font || base.fonts.display, fontBody: brand.fontBody || base.fonts.body,
    textCase: base.case || 'none', radius: base.radius ?? 18, motionSpeed: base.motion?.speed ?? 1,
  };
}

function hexRgb(h) { const m = String(h).replace('#', '').match(/^([0-9a-f]{6})$/i); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function isDark(h) { const c = hexRgb(h); if (!c) return true; const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4; }
function shade(h, amt) { const c = hexRgb(h); if (!c) return h; return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt))).toString(16).padStart(2, '0')).join('').toUpperCase(); }

// ---------------- html patching ----------------

export function setAttr(tag, name, value) {
  const re = new RegExp(`\\s${name}="[^"]*"`);
  if (value === null || value === undefined) return tag.replace(re, '');
  const v = ` ${name}="${String(value).replace(/"/g, '&quot;')}"`;
  return re.test(tag) ? tag.replace(re, v) : tag.replace(/\s*(\/?)>$/, `${v}$1>`);
}

/** Patch attributes on the opening tag that has id="<id>". */
export function patchTag(html, id, attrs) {
  const re = new RegExp(`<[a-zA-Z][\\w-]*\\b[^>]*\\sid="${id}"[^>]*>`);
  const m = html.match(re);
  if (!m) return { html, found: false };
  let tag = m[0];
  for (const [k, v] of Object.entries(attrs)) tag = setAttr(tag, k, v);
  return { html: html.replace(m[0], tag), found: true };
}

export function replaceBlock(html, name, content, { css = false } = {}) {
  const open = css ? `/* vs:${name} */` : `<!-- vs:${name} -->`;
  const close = css ? `/* /vs:${name} */` : `<!-- /vs:${name} -->`;
  const i = html.indexOf(open); const j = html.indexOf(close);
  if (i < 0 || j < i) return { html, found: false };
  return { html: html.slice(0, i + open.length) + content + html.slice(j), found: true };
}

export function removeSceneBlock(html, id) {
  const re = new RegExp(`\\s*<!-- vs:scene ${id} -->[\\s\\S]*?<!-- /vs:scene ${id} -->`);
  return html.replace(re, '');
}

export function sceneBlock(html, id) {
  const open = '<!-- vs:scene ' + id + ' -->'; const close = '<!-- /vs:scene ' + id + ' -->';
  const i = html.indexOf(open); const j = html.indexOf(close);
  return i >= 0 && j > i ? html.slice(i, j + close.length) : null;
}

// project.json is the source of truth for scenes: drop blocks it does not list, restore listed ones from the
// skill template (in project order, before the captions block). Returns { html, removed, restored, missing }.
export function syncScenes(html, wanted, templateHtml) {
  const removed = []; const restored = []; const missing = [];
  for (const id of sceneIdsInHtml(html)) if (!wanted.includes(id)) { html = removeSceneBlock(html, id); removed.push(id); }
  for (const id of wanted) {
    if (sceneIdsInHtml(html).includes(id)) continue;
    const block = templateHtml ? sceneBlock(templateHtml, id) : null;
    if (!block) { missing.push(id); continue; }
    const after = wanted.slice(wanted.indexOf(id) + 1).find((x) => sceneIdsInHtml(html).includes(x));
    const at = after ? html.indexOf('<!-- vs:scene ' + after + ' -->') : html.indexOf('<!-- vs:captions -->');
    if (at < 0) { missing.push(id); continue; }
    html = html.slice(0, at) + block + '\n\n      ' + html.slice(at);
    restored.push(id);
  }
  return { html, removed, restored, missing };
}

export function sceneIdsInHtml(html) {
  return [...html.matchAll(/<!-- vs:scene ([\w-]+) -->/g)].map((m) => m[1]);
}

function updateVariables(html, values) {
  const m = html.match(/data-composition-variables='([\s\S]*?)'/);
  if (!m) return { html, unknown: Object.keys(values) };
  let list;
  try { list = JSON.parse(m[1]); } catch { return { html, unknown: [], error: 'variables attribute is not valid JSON' }; }
  const known = new Set(list.map((v) => v.id));
  const unknown = [];
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) continue;
    if (!known.has(k)) { unknown.push(k); continue; }
    const item = list.find((x) => x.id === k);
    item.default = item.type === 'number' ? Number(v) : typeof v === 'string' ? v.replace(/'/g, '’') : v;
  }
  const json = '[\n' + list.map((v) => '    ' + JSON.stringify(v)).join(',\n') + '\n  ]';
  let out = html.replace(m[0], `data-composition-variables='${json}'`);
  // keep static fallbacks in step so tools that read HTML see the real copy
  for (const item of list) {
    const val = item.default;
    if (typeof val !== 'string') continue;
    const reText = new RegExp(`(<([a-zA-Z][\\w-]*)\\b[^>]*\\sdata-var-text="${item.id}"[^>]*>)([^<]*)(</\\2>)`, 'g');
    out = out.replace(reText, (_, a, _t, _old, d) => `${a}${escapeHtml(val)}${d}`);
    const reSrc = new RegExp(`<img\\b[^>]*\\sdata-var-src="${item.id}"[^>]*>`, 'g');
    out = out.replace(reSrc, (tag) => setAttr(tag, 'src', val ? val : null));
  }
  return { html: out, unknown };
}

/** Text defaults of variables that are actually shown (their element is still in the page). */
function usedDefaults(html) {
  const m = html.match(/data-composition-variables='([\s\S]*?)'/);
  if (!m) return [];
  try {
    const vars = JSON.parse(m[1]);
    const val = Object.fromEntries(vars.map((v) => [v.id, v.default]));
    // A line that only shows next to another one (quote source) is not "in use" when that one is empty.
    const shownWith = { proofSource: 'proofQuote', proofLabel: 'proofStat', ctaSub: 'ctaText' };
    return vars.filter((v) => typeof v.default === 'string' && v.default && html.includes(`data-var-text="${v.id}"`)
      && !(shownWith[v.id] && !String(val[shownWith[v.id]] || '').trim())).map((v) => v.default);
  } catch { return []; }
}

// ---------------- captions ----------------

function captionLayout(aspect, W, H) {
  switch (aspect) {
    case '9:16': return { bottom: Math.round(H * 0.35), size: Math.round(W * 0.059), maxW: Math.round(W * 0.74) };
    case '4:5': return { bottom: Math.round(H * 0.13), size: Math.round(W * 0.054), maxW: Math.round(W * 0.8) };
    case '1:1': return { bottom: Math.round(H * 0.11), size: Math.round(W * 0.052), maxW: Math.round(W * 0.8) };
    default: return { bottom: Math.round(H * 0.09), size: Math.round(H * 0.052), maxW: Math.round(W * 0.7) };
  }
}

export function captionsHtml({ groups, W, H, aspect, rtl, font, accent, fontCss = '' }) {
  const L = captionLayout(aspect, W, H);
  const groupHtml = groups.map((g, i) => {
    const words = g.words.map((w, j) => `<span class="cw" id="cap-${i}-w${j}">${escapeHtml(w.text)}</span>`).join(rtl ? ' ' : ' ');
    return `    <div id="cap-${i}" class="cap clip" data-start="${g.start}" data-duration="${round(g.end - g.start, 3)}" data-track-index="0"><span class="cap-inner" id="cap-${i}-in">${words}</span></div>`;
  }).join('\n');
  const data = JSON.stringify(groups.map((g) => [g.start, g.end, g.words.map((w) => w.start)]));
  return `<template>
  <style>
${fontCss}
    #root { position: absolute; inset: 0; pointer-events: none; }
    .cap { position: absolute; left: 0; right: 0; bottom: ${L.bottom}px; display: flex; justify-content: center; }
    .cap-inner {
      display: inline-block; max-width: ${L.maxW}px; text-align: center; direction: ${rtl ? 'rtl' : 'ltr'};
      font-family: ${font}; font-weight: 800; font-size: ${L.size}px; line-height: 1.18; color: #FFFFFF;
      background: rgba(10, 10, 14, 0.62); padding: 0.16em 0.5em 0.2em; border-radius: 0.32em; opacity: 0;
    }
    .cw { display: inline-block; white-space: pre; }
  </style>
  <div id="root" data-composition-id="captions" data-width="${W}" data-height="${H}" data-layout-allow-caption-zone>
${groupHtml}
  </div>
  <script>
    (function () {
      var G = ${data};
      var ACCENT = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "${accent}";
      var tl = gsap.timeline({ paused: true });
      G.forEach(function (g, i) {
        var inner = "#cap-" + i + "-in";
        tl.fromTo(inner, { opacity: 0, scale: 0.92, y: 10 }, { opacity: 1, scale: 1, y: 0, duration: 0.14, ease: "back.out(2)" }, g[0]);
        g[2].forEach(function (ws, j) {
          var w = "#cap-" + i + "-w" + j;
          tl.set(w, { color: ACCENT }, Math.max(g[0], ws));
          var next = g[2][j + 1];
          if (next !== undefined) tl.set(w, { color: "#FFFFFF" }, Math.max(g[0], next));
        });
        tl.to(inner, { opacity: 0, duration: 0.1, ease: "power2.in" }, Math.max(g[0] + 0.15, g[1] - 0.1));
        tl.set(inner, { opacity: 0 }, g[1]);
      });
      window.__timelines["captions"] = tl;
    })();
  </script>
</template>
`;
}

// ---------------- fonts css ----------------

export function projectFontCss(dir) {
  const fontsDir = path.join(dir, 'assets', 'fonts');
  if (!isDir(fontsDir)) return '';
  const parts = [];
  for (const d of fs.readdirSync(fontsDir)) {
    const f = path.join(fontsDir, d, 'fonts.css');
    if (isFile(f)) parts.push(fs.readFileSync(f, 'utf8').trim());
  }
  return parts.length ? '\n' + parts.join('\n') + '\n' : '';
}

// ---------------- build ----------------

export function buildProject(dir) {
  dir = path.resolve(dir);
  const pjFile = path.join(dir, 'project.json');
  if (!isFile(pjFile)) throw new UserError(`No project.json in ${dir}.`, 'Create a project first: studio.mjs new "<title>"');
  const pj = readJson(pjFile);
  const indexFile = path.join(dir, 'index.html');
  let html = fs.readFileSync(indexFile, 'utf8');
  const warnings = [];
  const W = pj.width; const H = pj.height;
  const langs = loadPreset('languages').languages;
  const lang = langs[pj.language] || langs[String(pj.language).split('-')[0]] || {};

  // size, language, direction
  html = replaceBlock(html, 'size', `width: ${W}px; height: ${H}px;`, { css: true }).html;
  html = html.replace(/<meta name="viewport" content="[^"]*"\s*\/?>/, `<meta name="viewport" content="width=${W}, height=${H}" />`);
  html = html.replace(/<html\b[^>]*?>/, (tag) => {
    let t = setAttr(tag, 'lang', pj.language || 'en');
    t = setAttr(t, 'dir', lang.rtl ? 'rtl' : 'ltr');
    return setAttr(t, 'data-resolution', W > H ? 'landscape' : W < H ? 'portrait' : 'square');
  });

  // scene timing
  const tplFile = path.join(SKILL_DIR, 'templates', pj.template || 'ad', 'index.html');
  const sync = syncScenes(html, (pj.scenes || []).map((s) => s.id), isFile(tplFile) ? fs.readFileSync(tplFile, 'utf8') : '');
  html = sync.html;
  if (sync.removed.length) say(`  scenes removed (not in project.json): ${sync.removed.join(', ')}`);
  if (sync.restored.length) say(`  scenes restored from the template: ${sync.restored.join(', ')}`);
  for (const id of sync.missing) warnings.push(`scene "${id}" is in project.json but has no block in index.html or the template`);
  const present = sceneIdsInHtml(html);
  const sceneList = (pj.scenes || []).filter((s) => present.includes(s.id));
  let timing = null;
  const voiceOffset = Number(pj.voice?.offset ?? 0.2);
  if (pj.voice?.file && pj.voice?.timing && isFile(path.join(dir, pj.voice.timing))) {
    timing = readJson(path.join(dir, pj.voice.timing));
    for (const l of timing.lines) { l.start += voiceOffset; l.end += voiceOffset; for (const w of l.words || []) { w.start = round(w.start + voiceOffset); w.end = round(w.end + voiceOffset); } }
  }
  let slots;
  if (timing && pj.sync !== 'manual') {
    const ids = sceneList.map((s) => s.id);
    const unknownScenes = [...new Set(timing.lines.map((l) => l.scene))].filter((s) => !ids.includes(s));
    if (unknownScenes.length) {
      warnings.push(`voice lines tagged ${unknownScenes.join(', ')} match no scene; they are folded into the scene before them`);
      let last = ids[0];
      for (const l of timing.lines) { if (ids.includes(l.scene)) last = l.scene; else l.scene = last; }
    }
    slots = scenesFromVoice(ids, timing.lines, { tail: Number(pj.voice?.tail ?? 1.8), fallback: 2 });
    const skipped = ids.filter((id) => !slots.some((s) => s.id === id));
    for (const id of skipped) html = removeSceneBlock(html, id);
    if (skipped.length) warnings.push(`no room in the voice for scene(s) ${skipped.join(', ')}: add a [${skipped[0]}] line to SCRIPT.md (then tts + build), or remove the scene from project.json`);
  } else {
    let t = 0;
    slots = sceneList.map((s) => { const x = { id: s.id, start: round(t, 2), duration: Number(s.duration) || 2 }; t += x.duration; return x; });
  }
  for (const s of slots) {
    const r = patchTag(html, `s-${s.id}`, { 'data-start': s.start, 'data-duration': s.duration });
    html = r.html;
  }
  const total = round(slots.reduce((m, s) => Math.max(m, s.start + s.duration), 0), 2) || Number(pj.duration) || 10;
  pj.scenes = (pj.scenes || []).map((s) => { const sl = slots.find((x) => x.id === s.id); return sl ? { ...s, start: sl.start, duration: sl.duration } : s; });
  pj.duration = total;

  // background video
  let mediaBlock = '\n';
  const rootClasses = [];
  if (pj.media?.backgroundVideo) {
    const v = pj.media.backgroundVideo;
    const span = slots.filter((s) => (pj.media.videoScenes || ['hook', 'value']).includes(s.id));
    if (span.length && isFile(path.join(dir, v))) {
      const vs = span[0].start; const ve = span[span.length - 1].start + span[span.length - 1].duration;
      const vp = probe(path.join(dir, v));
      const mediaStart = Number(pj.media.videoStart || 0);
      const dur = round(Math.min(ve - vs, (vp.duration || ve - vs) - mediaStart), 3);
      mediaBlock = `\n      <video id="bgvideo" class="clip" src="${v}" muted playsinline data-start="${vs}" data-duration="${dur}" data-media-start="${mediaStart}" data-track-index="1" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;object-fit:cover;z-index:0"></video>\n` +
        `      <div id="bgvideo-scrim" class="clip" data-start="${vs}" data-duration="${dur}" data-track-index="2" data-layout-ignore style="position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(0,0,0,0.30) 0%,rgba(0,0,0,0.12) 40%,rgba(0,0,0,0.70) 100%)"></div>\n      `;
      rootClasses.push('has-bgvideo');
      if (dur < ve - vs - 0.05) warnings.push(`background video is shorter than the scenes it covers (${dur}s < ${round(ve - vs, 2)}s)`);
    } else warnings.push(`background video not found: ${v}`);
  }
  html = replaceBlock(html, 'media', mediaBlock).html;

  // audio
  const audio = [];
  let track = 5;
  if (pj.voice?.file) {
    const f = path.join(dir, pj.voice.file);
    if (isFile(f)) {
      const d = probe(f).duration || total;
      audio.push(`<audio id="voiceover" class="clip" src="${pj.voice.file}" data-start="${voiceOffset}" data-duration="${round(Math.min(d, total - voiceOffset), 3)}" data-track-index="${track++}" data-volume="${pj.voice.volume ?? 1}"></audio>`);
    } else warnings.push(`voice file not found: ${pj.voice.file}`);
  }
  if (pj.music?.file) {
    const f = path.join(dir, pj.music.file);
    if (isFile(f)) {
      const ms = Number(pj.music.start || 0);
      const d = (probe(f).duration || total) - ms;
      if (d < total - 0.5) warnings.push(`music (${round(d, 1)}s) is shorter than the video (${total}s)`);
      const vol = pj.music.volume ?? (pj.voice?.file ? 0.2 : 0.7);
      audio.push(`<audio id="music" class="clip" src="${pj.music.file}" data-start="0" data-duration="${round(Math.min(d, total), 3)}" data-media-start="${ms}" data-track-index="${track++}" data-volume="${vol}" data-fade-in="${pj.music.fadeIn ?? 0.3}" data-fade-out="${pj.music.fadeOut ?? 1.5}"></audio>`);
    } else warnings.push(`music file not found: ${pj.music.file}`);
  }
  (pj.sfx || []).forEach((s, i) => {
    const f = path.join(dir, s.file || '');
    if (!isFile(f)) { warnings.push(`sound effect not found: ${s.file}`); return; }
    const at = typeof s.at === 'string' && slots.find((x) => x.id === s.at) ? slots.find((x) => x.id === s.at).start : Number(s.at || 0);
    const d = probe(f).duration || 1;
    audio.push(`<audio id="sfx-${i}" class="clip" src="${s.file}" data-start="${round(at, 3)}" data-duration="${round(Math.min(d, total - at), 3)}" data-track-index="${track}" data-volume="${s.volume ?? 0.6}"></audio>`);
  });
  html = replaceBlock(html, 'audio', audio.length ? `\n      ${audio.join('\n      ')}\n      ` : '\n      ').html;

  // captions
  const capOn = pj.captions?.enabled !== false && timing && timing.lines.some((l) => (l.words || []).length);
  let capCount = 0;
  if (capOn) {
    const groups = captionGroups(timing.lines, { maxWords: pj.captions?.wordsPerGroup || 3 });
    capCount = groups.length;
    const vars = { ...(pj.look || {}) };
    const font = `"${lang.font && !BUNDLED_FONTS.includes(lang.font) ? lang.font : vars.fontBody || 'Inter'}", "Inter", sans-serif`;
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'compositions', 'captions.html'), captionsHtml({ groups, W, H, aspect: pj.aspect, rtl: lang.rtl, font, accent: vars.accent || '#FFD400', fontCss: projectFontCss(dir) }));
    html = replaceBlock(html, 'captions', `\n      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${total}" data-track-index="3" data-track-kind="captions" data-width="${W}" data-height="${H}" style="position:absolute;inset:0;z-index:6"></div>\n      `).html;
  } else {
    html = replaceBlock(html, 'captions', '\n      ').html;
    if (pj.captions?.enabled !== false && pj.voice?.file && !timing) warnings.push('captions are on but there is no voice timing yet (run tts, or transcribe a recording)');
  }

  // root
  html = patchTag(html, 'root', {
    'data-duration': total, 'data-width': W, 'data-height': H, 'data-aspect': pj.aspect,
    'data-orient': W > H ? 'landscape' : W < H ? 'portrait' : 'square', 'data-captions': capOn ? 'on' : 'off',
    class: rootClasses.length ? rootClasses.join(' ') : null,
  }).html;

  // fonts
  html = replaceBlock(html, 'fonts', projectFontCss(dir), { css: true }).html;

  // variables
  const values = { ...(pj.look || {}), ...(pj.copy || {}) };
  for (const k of ['heroImage', 'proofImage', 'logo']) if (pj.media && pj.media[k] !== undefined) values[k] = pj.media[k];
  for (const k of ['heroImage', 'proofImage', 'logo']) if (values[k] && !isFile(path.join(dir, values[k]))) warnings.push(`${k} file not found: ${values[k]}`);
  const v = updateVariables(html, values);
  html = v.html;
  if (v.unknown?.length) warnings.push(`not template variables (ignored): ${v.unknown.join(', ')}`);

  const placeholders = PLACEHOLDERS.filter((p) => usedDefaults(html).includes(p));
  if (placeholders.length) warnings.push(`placeholder copy still in use: ${placeholders.map((p) => `"${p}"`).join(', ')}`);

  fs.writeFileSync(indexFile, html);
  writeJson(pjFile, pj);
  return { dir, duration: total, size: `${W}x${H}`, scenes: slots, captions: capCount, audio: audio.length, warnings };
}

/** Build any project kind: template projects here, caption (overlay) projects in edit.mjs. */
export async function buildAny(dir) {
  const pj = readJson(path.join(path.resolve(dir), 'project.json'), null);
  if (pj?.template === 'overlay') return (await import('./edit.mjs')).buildOverlay(dir);
  return buildProject(dir);
}

export async function cmdBuild(args) {
  const dir = path.resolve(args._[0] || '.');
  const r = await buildAny(dir);
  printResult(r, args.json, (x) => [
    `Built ${x.dir} (${x.size}, ${x.duration}s)`,
    ...x.scenes.map((s) => `  ${s.id.padEnd(8)} ${String(s.start).padStart(6)}s  +${s.duration}s`),
    `  captions: ${x.captions} groups, audio tracks: ${x.audio}`,
    ...x.warnings.map((w) => `  ! ${w}`),
  ].join('\n'));
}

// ---------------- new ----------------

function copyDir(src, dst, { skip = [] } = {}) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip.includes(e.name)) continue;
    const s = path.join(src, e.name); const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, { skip }); else fs.copyFileSync(s, d);
  }
}

export function uniqueDir(parent, slug) {
  let d = path.join(parent, slug); let i = 2;
  while (fs.existsSync(d)) d = path.join(parent, `${slug}-${i++}`);
  return d;
}

function briefMd(pj, brief) {
  const b = brief || {};
  const plat = loadPreset('platforms');
  const lines = [
    `# Brief - ${pj.title}`, '',
    `- Type: ${pj.typeLabel} (${pj.length}s)`,
    `- Platforms: ${pj.platforms.map((p) => plat.platforms[p]?.label || p).join(', ')}; master ${pj.aspect} ${pj.width}x${pj.height}`,
    `- Language: ${pj.languageName} (${pj.language})${pj.languages.length > 1 ? `; versions: ${pj.languages.join(', ')}` : ''}`,
    `- Style: ${pj.style} · Voice: ${pj.voice?.source || 'ai'}${pj.voice?.provider ? ` (${pj.voice.provider})` : ''} · Music: ${pj.music?.mood || 'auto'} · Captions: ${pj.captions?.enabled === false ? 'off' : 'on'}`,
    `- Effort: ${pj.effort}`, '',
    '## Goal and offer', b.goal || b.offer || '_What should the viewer do or feel? What is the offer?_', '',
    '## Audience', b.audience || '_Who is this for?_', '',
    '## One key message', b.message || '_One sentence._', '',
    '## Call to action', b.cta || '_Must match the ad button, e.g. "Shop now", "Book a call"._', '',
    '## Context sources', ...(b.context ? [].concat(b.context).map((c) => `- ${c}`) : ['- _website / script / folder_']), '',
    '## Approved claims, prices and numbers', '_Only what is written here (or on the client\'s own site) may appear in the video._', ...(b.claims ? [].concat(b.claims).map((c) => `- ${c}`) : []), '',
    '## Notes', b.notes || '',
  ];
  return lines.join('\n') + '\n';
}

function scriptSkeleton(scenes, typeId) {
  const hints = {
    hook: 'Stop the scroll: the promise or the problem, 4-8 words.',
    value: 'One to three short lines: the benefit or how it works.',
    proof: 'One real proof: a result, a number, a review (real only).',
    offer: 'The offer in one line: price, discount, deadline.',
    cta: 'Say exactly what to do: "Tap Shop Now", "Book your free call".',
    reveal: 'Usually no voice for an intro.',
  };
  const lines = ['# Voice script - one line per sentence; keep the [scene] tags. Lines starting with # are notes.',
    `# Type: ${typeId}. Speak about 2.5 words per second (English).`, ''];
  for (const s of scenes) lines.push(`# ${hints[s] || ''}`, `[${s}] `, '');
  return lines.join('\n');
}

export async function cmdNew(args) {
  const title = (args._.join(' ') || args.title || 'Untitled video').trim();
  const cfg = readConfig();
  const eff = effectiveDefaults(args.preset);
  const brief = args.brief ? readJson(path.resolve(args.brief)) : null;
  const a = { ...(brief?.settings || {}), ...args };
  const types = loadPreset('video-types').types;
  const typeId = a.type || eff.type;
  const type = types[typeId];
  if (!type) throw new UserError(`Unknown video type "${typeId}".`, `Types: ${Object.keys(types).join(', ')}`);
  const plat = loadPreset('platforms');
  const userPlatforms = cfg.defaults?.platforms;
  let platforms = [].concat(a.platform || a.platforms || (args.preset ? eff.platforms : null) || userPlatforms || type.platforms || eff.platforms);
  platforms = platforms.flatMap((p) => String(p).split(',')).map((p) => p.trim()).filter(Boolean);
  for (const p of platforms) if (!plat.platforms[p] && !plat.aspects[p]) throw new UserError(`Unknown platform "${p}".`, `Platforms: ${Object.keys(plat.platforms).join(', ')}`);
  const master = platforms[0];
  const aspect = a.aspect || plat.platforms[master]?.aspect || master;
  const A = plat.aspects[aspect];
  if (!A) throw new UserError(`Unknown aspect "${aspect}".`, 'Use 9:16, 16:9, 4:5 or 1:1');
  const length = Number(a.length) || (eff.length !== 'auto' && cfg.defaults?.length ? Number(eff.length) : type.defaultLength);
  const languages = [].concat(a.lang || a.languages || eff.languages).flatMap((l) => String(l).split(',')).map((l) => l.trim().toLowerCase()).filter(Boolean);
  const language = languages[0] || 'en';
  const langs = loadPreset('languages').languages;
  const lang = langs[language] || langs[language.split('-')[0]] || { name: language };
  const styleId = a.style || eff.style;
  const brand = deepMerge(eff.brand || {}, brief?.brand || {});
  const look = resolveLook(styleId, brand);
  if (lang.font) { look.fontDisplay = lang.font; look.fontBody = lang.font; if (lang.script !== 'latin') look.textCase = 'none'; }
  const outDir = path.resolve(expandHome(a.out || eff.outputDir));
  fs.mkdirSync(outDir, { recursive: true });
  const dir = uniqueDir(outDir, slugify(`${title}`));
  const slug = path.basename(dir);
  const template = a.template || type.template;
  const tdir = path.join(SKILL_DIR, 'templates', template);
  if (!isDir(tdir)) throw new UserError(`No template "${template}".`, `Templates: ${fs.readdirSync(path.join(SKILL_DIR, 'templates')).join(', ')}`);

  // Scaffold with HyperFrames (project metadata), then lay the template over it.
  let scaffold = 'hyperframes';
  if (findHyperframes({ allowNpx: false })) {
    const r = await hyperframes(['init', slug, '--example', 'blank', '--resolution', A.hfResolution, '--non-interactive', '--skip-skills'], { cwd: outDir, timeout: 180000 });
    if (r.code !== 0 || !isDir(dir)) { scaffold = 'manual'; say(`  (hyperframes init failed: ${(r.stderr || r.stdout).trim().slice(-200)}; creating the folder directly)`); }
  } else scaffold = 'manual';
  fs.mkdirSync(dir, { recursive: true });
  copyDir(tdir, dir);
  if (!isFile(path.join(dir, 'hyperframes.json'))) {
    writeJson(path.join(dir, 'hyperframes.json'), { $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: true } });
  }
  for (const d of ['assets/images', 'assets/video', 'assets/audio', 'assets/brand', 'assets/fonts', 'context', 'renders', 'exports']) fs.mkdirSync(path.join(dir, d), { recursive: true });

  // Scenes for this length.
  let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const all = sceneIdsInHtml(html);
  const scenes = template === 'ad' ? pickScenes(type.scenes, length).filter((s) => all.includes(s)) : all;
  for (const s of all) if (!scenes.includes(s)) html = removeSceneBlock(html, s);
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  const vt = loadPreset('video-types');
  const slots = scenesFromWeights(scenes, type.weights, length, { min: template === 'intro' ? 1 : 1.5, mins: { ...(vt.minSeconds || {}), ...(type.minSeconds || {}) } });

  const warnings = [];
  if (lang.font && !BUNDLED_FONTS.includes(lang.font) && !args.noFonts) {
    try { say(`> Downloading the ${lang.font} font for ${lang.name}...`); await downloadFont(lang.font, dir); }
    catch (e) { warnings.push(`font ${lang.font} not downloaded (${e.message}); run: studio.mjs fonts "${lang.font}" --project "${dir}"`); }
  }

  const voiceSource = a.voice || (typeof eff.voice === 'object' ? (type.voice === 'none' && !cfg.defaults?.voice ? 'none' : eff.voice.source) : eff.voice) || type.voice;
  const pj = {
    version: 1, title, slug, template, type: typeId, typeLabel: type.label, effort: a.effort || eff.effort, mode: a.mode || eff.mode,
    platforms, aspect, width: A.width, height: A.height, fps: Number(a.fps || eff.fps || 30), length,
    language, languageName: lang.name, languages, style: styleId,
    scenes: slots.map((s) => ({ id: s.id, duration: s.duration })),
    sync: 'voice',
    look,
    copy: { brandName: brand.name || (brief?.copy?.brandName) || 'Brand', ...(brief?.copy || {}), ...(brand.cta ? { ctaText: brand.cta } : {}), ...(brand.website ? { ctaSub: brand.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') } : {}) },
    media: { logo: brand.logo || '', heroImage: '', proofImage: '' },
    voice: voiceSource === 'none' ? null : { source: voiceSource, provider: a.voiceProvider || eff.voice?.provider || 'auto', gender: a.gender || eff.voice?.gender || 'female', tone: a.tone || eff.voice?.tone, file: '', timing: '', offset: 0.2, tail: 1.8 },
    music: { mood: a.music || type.music || eff.music?.mood, file: eff.music?.file || '', volume: null },
    sfx: [],
    captions: { enabled: a.captions !== undefined ? !/^(off|false|no|0)$/i.test(String(a.captions)) : (type.captions === false ? false : eff.captions !== false), wordsPerGroup: 3 },
    variants: [],
    createdAt: new Date().toISOString(),
  };
  // Brief extras: look overrides, media files (copied into the project), the gathered context folder.
  if (brief?.look && typeof brief.look === 'object') Object.assign(pj.look, brief.look);
  Object.assign(pj.media, brief?.media || {});
  const briefDir = args.brief ? path.dirname(path.resolve(args.brief)) : process.cwd();
  const MEDIA_DIRS = { logo: 'assets/brand', heroImage: 'assets/images', proofImage: 'assets/images', backgroundVideo: 'assets/video' };
  for (const [key, value] of Object.entries(pj.media)) {
    if (!value || typeof value !== 'string' || !MEDIA_DIRS[key] || isFile(path.join(dir, value))) continue;
    const src = [expandHome(value), path.resolve(briefDir, value)].find((p) => isFile(p));
    if (src) {
      const dst = `${MEDIA_DIRS[key]}/${key === 'logo' ? 'logo' : slugify(path.basename(src, path.extname(src))) || key}${path.extname(src).toLowerCase()}`;
      fs.copyFileSync(src, path.join(dir, dst)); pj.media[key] = dst;
    } else { warnings.push(`${key} not found: ${value}`); pj.media[key] = ''; }
  }
  if (args.context) {
    const cdir = path.resolve(expandHome(String(args.context)));
    if (isDir(cdir)) copyDir(cdir, path.join(dir, 'context'));
    else warnings.push(`context folder not found: ${cdir}`);
  }
  writeJson(path.join(dir, 'project.json'), pj);
  writeText(path.join(dir, 'BRIEF.md'), briefMd(pj, brief?.brief || brief));
  if (pj.voice) writeText(path.join(dir, 'SCRIPT.md'), scriptSkeleton(scenes, typeId));
  const built = buildProject(dir);
  const result = {
    dir, slug, template, scaffold, type: typeId, aspect, size: `${A.width}x${A.height}`, length, language, style: styleId,
    platforms, scenes: built.scenes, files: { project: path.join(dir, 'project.json'), brief: path.join(dir, 'BRIEF.md'), script: pj.voice ? path.join(dir, 'SCRIPT.md') : null, index: path.join(dir, 'index.html') },
    warnings: [...warnings, ...built.warnings.filter((w) => !w.startsWith('placeholder'))],
    next: [
      'Fill project.json copy/media (real claims only) and SCRIPT.md',
      pj.voice ? `studio.mjs tts --script "${path.join(dir, 'SCRIPT.md')}" --lang ${language} --out "${path.join(dir, 'assets', 'audio', 'voice.wav')}" then set voice.file/timing in project.json` : null,
      `studio.mjs build "${dir}"`, `studio.mjs hf check (in ${dir})`, `studio.mjs render "${dir}"`,
    ].filter(Boolean),
  };
  printResult(result, args.json, (r) => `Created ${r.dir}\n  ${r.type} · ${r.size} · ${r.length}s · ${r.language} · style ${r.style}\n  scenes: ${r.scenes.map((s) => `${s.id} ${s.duration}s`).join(', ')}${r.warnings.length ? '\n' + r.warnings.map((w) => `  ! ${w}`).join('\n') : ''}`);
}

// ---------------- render ----------------

// Parse `hyperframes check --json`: sections (lint, runtime, layout, motion, contrast, craft, audio...)
// each with errorCount / warningCount and findings [{ code, severity, message, fixHint, time, selector }].
export function parseJsonLoose(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* not json */ } }
  return null;
}

export function summarizeCheck(stdout, stderr = '') {
  const j = parseJsonLoose(stdout) || parseJsonLoose(stderr);
  if (!j) {
    const all = `${stdout}\n${stderr}`;
    return { parsed: false, errors: /✗|\berror\b/i.test(all) ? 1 : 0, warnings: null, findings: [], text: all.slice(-1500) };
  }
  const findings = []; const sections = {};
  let errors = 0; let warnings = 0; let counted = false;
  for (const [name, sec] of Object.entries(j)) {
    if (!sec || typeof sec !== 'object' || Array.isArray(sec)) continue;
    if (typeof sec.errorCount === 'number' || Array.isArray(sec.findings)) {
      const list = Array.isArray(sec.findings) ? sec.findings : [];
      const e = typeof sec.errorCount === 'number' ? sec.errorCount : list.filter((x) => /error/i.test(x.severity)).length;
      const w = typeof sec.warningCount === 'number' ? sec.warningCount : list.filter((x) => /warn/i.test(x.severity)).length;
      sections[name] = { ok: sec.ok ?? e === 0, errors: e, warnings: w };
      errors += e; warnings += w; counted = true;
      for (const x of list) {
        findings.push({ section: name, severity: String(x.severity || x.level || 'info').toLowerCase(), code: x.code || x.rule || x.id || '',
          message: x.message || '', fix: x.fixHint || x.fix || x.hint || null, at: typeof x.time === 'number' ? x.time : null, selector: x.selector || null });
      }
    }
  }
  if (!counted) {
    const walk = (o) => {
      if (Array.isArray(o)) o.forEach(walk);
      else if (o && typeof o === 'object') {
        if ((o.severity || o.level) && (o.message || o.code)) findings.push({ section: '', severity: String(o.severity || o.level).toLowerCase(), code: o.code || o.rule || '', message: o.message || '', fix: o.fixHint || o.fix || null, at: o.time ?? null, selector: o.selector || null });
        else Object.values(o).forEach(walk);
      }
    };
    walk(j);
    errors = findings.filter((f) => /error/.test(f.severity)).length;
    warnings = findings.filter((f) => /warn/.test(f.severity)).length;
  }
  const rank = (f) => (/error/.test(f.severity) ? 0 : /warn/.test(f.severity) ? 1 : 2);
  findings.sort((a, b) => rank(a) - rank(b));
  return { parsed: true, ok: errors === 0, errors, warnings, sections, findings: findings.slice(0, 40) };
}

function formatFindings(list, max = 25) {
  return (list || []).slice(0, max).map((f) => `  [${f.severity}] ${f.section ? f.section + '/' : ''}${f.code}${f.at != null ? ` @${f.at}s` : ''}: ${f.message}${f.fix ? `\n     fix: ${f.fix}` : ''}`).join('\n');
}

export async function cmdCheck(args) {
  const dir = path.resolve(args._[0] || '.');
  if (!isFile(path.join(dir, 'index.html'))) throw new UserError(`No index.html in ${dir}.`, 'Pass the project folder: studio.mjs check <project>');
  const r = await hyperframes(['check', '--json'], { cwd: dir, timeout: 900000 });
  const s = summarizeCheck(r.stdout, r.stderr);
  printResult({ dir, exitCode: r.code, ...s }, args.json, (x) => `${x.errors ? 'FAIL' : 'OK'}: ${x.errors} errors, ${x.warnings ?? '?'} warnings\n` +
    (x.parsed ? formatFindings(x.findings) : x.text));
  if (s.errors) process.exitCode = 4;
}

export async function cmdRender(args) {
  const dir = path.resolve(args._[0] || '.');
  const pj = readJson(path.join(dir, 'project.json'), null);
  if (pj && !args.noBuild) await buildAny(dir);
  const quality = args.quality || ({ quick: 'draft', standard: 'looks', polished: 'delivery' }[pj?.effort] || 'looks');
  if (!args.noCheck) {
    const c = await hyperframes(['check', '--json'], { cwd: dir, timeout: 900000 });
    const s = summarizeCheck(c.stdout, c.stderr);
    if (s.errors && !args.force) {
      printResult({ ok: false, stage: 'check', ...s }, args.json, (x) => `Check failed with ${x.errors} errors; fix them or pass --force.\n` + formatFindings((x.findings || []).filter((f) => /error/.test(f.severity))));
      process.exitCode = 4;
      return;
    }
  }
  const name = args.name || pj?.slug || path.basename(dir);
  fs.mkdirSync(path.join(dir, 'renders'), { recursive: true });
  const variants = args.variants && pj?.variants?.length ? pj.variants : null;
  let outputs = [];
  if (variants) {
    const base = { ...(pj.look || {}), ...(pj.copy || {}), ...(pj.media || {}) };
    const rows = variants.map((v) => ({ name: `${name}-${slugify(v.name)}`, ...base, ...(v.copy || {}), ...(v.look || {}), ...(v.media || {}) }));
    const batch = path.join(dir, 'renders', 'variants.json');
    writeJson(batch, rows);
    say(`> Rendering ${rows.length} variants...`);
    const r = await hyperframes(['render', '--batch', batch, '-o', 'renders/{name}.mp4', '--quality', quality, '--fps', String(pj?.fps || 30)], { cwd: dir, live: true });
    if (r.code !== 0) throw new UserError('Variant render failed (see output above).');
    outputs = rows.map((r) => path.join(dir, 'renders', `${r.name}.mp4`));
  } else {
    const out = path.join('renders', `${name}.mp4`);
    say(`> Rendering ${out} (${quality})...`);
    const r = await hyperframes(['render', '-o', out, '--quality', quality, '--fps', String(pj?.fps || 30)], { cwd: dir, live: true });
    if (r.code !== 0) throw new UserError('Render failed (see output above).', 'Run studio.mjs check <dir> and fix the errors.');
    outputs = [path.join(dir, out)];
  }
  const files = outputs.filter(isFile).map((f) => { const p = probe(f); return { file: f, duration: p.duration, size: `${p.width}x${p.height}`, sizeMB: p.sizeMB }; });
  const expected = pj?.duration;
  const mismatch = files.filter((f) => expected && Math.abs(f.duration - expected) > 0.2);
  printResult({ ok: files.length === outputs.length, quality, files, warnings: mismatch.map((m) => `duration ${m.duration}s differs from project ${expected}s`) }, args.json,
    (x) => x.files.map((f) => `Rendered ${f.file} (${f.size}, ${f.duration}s, ${f.sizeMB} MB)`).join('\n'));
}

// ---------------- clone (language / platform versions) ----------------

export async function cmdClone(args) {
  const src = path.resolve(args._[0] || '.');
  const pj = readJson(path.join(src, 'project.json'));
  if (pj.template === 'overlay') throw new UserError('Caption projects are not cloned.', `For captions in another language, run: studio.mjs caption "${pj.source?.original || '<video>'}" --lang <code>`);
  const language = args.lang ? String(args.lang).toLowerCase() : pj.language;
  const suffix = args.suffix || (args.lang ? language : args.platform ? String(args.platform) : 'copy');
  const dst = uniqueDir(path.dirname(src), `${pj.slug}-${slugify(suffix)}`);
  copyDir(src, dst, { skip: ['renders', 'exports', '.hyperframes', 'node_modules'] });
  const np = readJson(path.join(dst, 'project.json'));
  np.slug = path.basename(dst);
  const warnings = [];
  if (args.lang) {
    const langs = loadPreset('languages').languages;
    const lang = langs[language] || langs[language.split('-')[0]] || { name: language };
    np.language = language; np.languageName = lang.name;
    if (np.voice) { np.voice.file = ''; np.voice.timing = ''; }
    if (lang.font) {
      np.look.fontDisplay = lang.font; np.look.fontBody = lang.font; if (lang.script !== 'latin') np.look.textCase = 'none';
      if (!BUNDLED_FONTS.includes(lang.font)) { try { await downloadFont(lang.font, dst); } catch (e) { warnings.push(`font not downloaded: ${e.message}`); } }
    }
    warnings.push(`translate project.json "copy" and SCRIPT.md into ${lang.name}, then run tts and build`);
  }
  if (args.platform) {
    const plat = loadPreset('platforms');
    const p = plat.platforms[args.platform];
    const A = p ? plat.aspects[p.aspect] : plat.aspects[args.platform];
    if (!A) throw new UserError(`Unknown platform "${args.platform}".`);
    np.aspect = p ? p.aspect : args.platform; np.width = A.width; np.height = A.height; np.platforms = [args.platform];
  }
  writeJson(path.join(dst, 'project.json'), np);
  const built = buildProject(dst);
  printResult({ dir: dst, language: np.language, size: built.size, warnings: [...warnings, ...built.warnings] }, args.json, (r) => `Cloned to ${r.dir}\n${r.warnings.map((w) => `  ! ${w}`).join('\n')}`);
}

export async function cmdStatus(args) {
  const dir = path.resolve(args._[0] || '.');
  const pj = readJson(path.join(dir, 'project.json'));
  const renders = isDir(path.join(dir, 'renders')) ? fs.readdirSync(path.join(dir, 'renders')).filter((f) => f.endsWith('.mp4')) : [];
  const exportsDir = path.join(dir, 'exports');
  const exp = isDir(exportsDir) ? fs.readdirSync(exportsDir).filter((f) => f.endsWith('.mp4')) : [];
  const built = await buildAny(dir);
  printResult({ dir, title: pj.title, type: pj.type, size: built.size, duration: built.duration, language: pj.language, scenes: built.scenes, voice: pj.voice?.file || null, music: pj.music?.file || null, captions: built.captions, renders, exports: exp, warnings: built.warnings }, args.json);
}
