// Video projects: `new` (template -> HyperFrames project), `build` (project.json -> index.html timing, audio,
// captions, variables), `render` (check + render + variants), `clone` (language versions), `status`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  SKILL_DIR, readJson, writeJson, writeText, printResult, say, UserError, slugify, expandHome, loadPreset,
  escapeHtml, round, isFile, isDir, deepMerge, runCapture,
} from './util.mjs';
import { effectiveDefaults, readConfig } from './config.mjs';
import { hyperframes, findHyperframes, findFfmpeg, toolEnv } from './tools.mjs';
import { probe } from './media.mjs';
import { downloadFont } from './fonts.mjs';
import { passing } from './net.mjs';
import { inkOn, isDark, readableOn, shade } from './colors.mjs';
import { pickScenes, scenesFromWeights, scenesFromVoice, captionGroups, readingMinimums, fitMinimums } from './timing.mjs';
import { SOUNDS, soundPlan, projectSound } from './sounds.mjs';

export const BUNDLED_FONTS = ['Inter', 'Montserrat', 'Outfit', 'Nunito', 'Oswald', 'League Gothic', 'Archivo Black', 'Space Mono', 'IBM Plex Mono',
  'JetBrains Mono', 'EB Garamond', 'Playfair Display', 'Source Code Pro', 'Noto Sans JP', 'Roboto', 'Open Sans', 'Lato', 'Poppins'];

export const PLACEHOLDERS = ['Your big promise', 'in six words', 'First real benefit', 'Second real benefit', 'Third real benefit',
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
    colors.accentInk = inkOn(colors.accent);
  } else if (brand.colors && typeof brand.colors === 'object') Object.assign(colors, brand.colors);
  return {
    bg: colors.bg, bg2: colors.bg2, ink: colors.ink, muted: colors.muted, accent: colors.accent, accentInk: colors.accentInk,
    fontDisplay: brand.font || base.fonts.display, fontBody: brand.fontBody || base.fonts.body,
    textCase: base.case || 'none', radius: base.radius ?? 18, motionSpeed: base.motion?.speed ?? 1, layout: brand.layout || base.layout || 'poster',
  };
}

const cssText = (v) => String(v ?? '').replace(/[;{}<>\\"]/g, '');
/** The look as plain CSS values. HyperFrames reads font names from CSS, so they must stand there literally. */
export function lookCss(look) {
  const plain = ['bg', 'bg2', 'ink', 'muted', 'accent', 'accentInk', 'textCase', 'radius'].filter((k) => look?.[k] !== undefined).map((k) => `--${k}: ${cssText(look[k])};`);
  const fonts = ['fontDisplay', 'fontBody'].filter((k) => look?.[k]).map((k) => `--${k}: "${cssText(look[k])}";`);
  return `\n      :root { ${[...plain, ...fonts].join(' ')} }\n      `;
}

// ---------------- html patching ----------------

export function setAttr(tag, name, value) {
  const re = new RegExp(`\\s${name}="[^"]*"`);
  if (value === null || value === undefined) return tag.replace(re, '');
  const v = ` ${name}="${String(value).replace(/"/g, '&quot;')}"`;
  return re.test(tag) ? tag.replace(re, v) : tag.replace(/\s*(\/?)>$/, `${v}$1>`);
}

/** Which part of a cropped picture stays visible: words ("top", "left bottom") or two percentages ("50% 20%"), as a CSS position. */
export function focusOf(value) {
  const words = String(value).trim().toLowerCase().replace(/cent(re|er)|middle/g, '50%').split(/[\s,]+/).filter(Boolean);
  const X = { left: '0%', right: '100%' }; const Y = { top: '0%', bottom: '100%' };
  const fine = (w) => w in X || w in Y || (/^\d{1,3}(\.\d+)?%$/.test(w) && parseFloat(w) <= 100);
  const [a, b] = words; let at = null;
  if (words.length === 1 && fine(a) && (a in X || a in Y || a === '50%')) at = [X[a] || '50%', Y[a] || '50%'];
  else if (words.length === 2 && words.every(fine) && !(a in X && b in X) && !(a in Y && b in Y)) { const [x, y] = a in Y || b in X ? [b, a] : [a, b]; at = [X[x] || x, Y[y] || y]; }
  if (!at) throw new UserError(`"${value}" does not say which part of the picture should stay visible.`, 'Use top, bottom, left, right, center, two of them ("left top"), or two percentages from the left and from the top ("50% 20%").');
  return at.join(' ');
}
const FOCUS = { 'hook-img': 'heroFocus', 'value-img': 'heroFocus', 'proof-img': 'proofFocus' };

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
    if (!known.has(k)) { if (String(values[k] ?? '').trim()) unknown.push(k); continue; }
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

/** About how wide bold letters are, in small Latin letters: capitals, Indian and East Asian letters take more, marks above or below nothing. */
const wideAs = (text) => [...text].reduce((n, c) => n + (/\p{Mn}/u.test(c) ? 0 : /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(c) ? 1.7 : /[\p{Lu}\u0900-\u0dff]/u.test(c) ? 1.25 : 1), 0);

export function captionsHtml({ groups, W, H, aspect, rtl, font, accent, fontCss = '' }) {
  const L = captionLayout(aspect, W, H);
  const room = (L.maxW - L.size) / (L.size * 0.6);      // a longer word (German has many) gets smaller letters instead of leaving the frame
  const groupHtml = groups.map((g, i) => {
    const longest = Math.max(...g.words.map((w) => wideAs(w.text))); const small = longest > room ? ` style="font-size: ${Math.floor((L.size * room) / longest)}px"` : '';
    const words = g.words.map((w, j) => `<span class="cw" id="cap-${i}-w${j}">${escapeHtml(w.text)}</span>`).join(rtl ? ' ' : ' ');
    return `    <div id="cap-${i}" class="cap clip" data-start="${g.start}" data-duration="${round(g.end - g.start, 3)}" data-track-index="0"><span class="cap-inner" id="cap-${i}-in"${small}>${words}</span></div>`;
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
      background: rgba(12, 12, 16, 0.84); padding: 0.16em 0.5em 0.2em; border-radius: 0.32em; opacity: 0;
    }
    .cw { display: inline-block; white-space: pre; }
  </style>
  <div id="root" data-composition-id="captions" data-width="${W}" data-height="${H}" data-layout-allow-caption-zone>
${groupHtml}
  </div>
  <script>
    (function () {
      var G = ${data};
      var ACCENT = "${accent}";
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

/** <audio> tags for voice, music and sound effects. Problems go into `warnings`. */
/** A background clip that is shorter than its scenes plays again with a soft join, instead of leaving an empty picture. */
function longEnough(dir, rel, from, need) {
  const src = path.join(dir, rel); const have = round((probe(src).duration || need) - from, 3);
  if (have >= need - 0.05 || have < 0.4) return { file: rel, start: from };
  const out = `assets/video/${slugify(path.basename(rel, path.extname(rel)))}-loop-${Math.round(from * 10)}-${Math.ceil(need * 10)}.mp4`; const dst = path.join(dir, out);
  if (isFile(dst) && fs.statSync(dst).mtimeMs >= fs.statSync(src).mtimeMs) return { file: out, start: 0 };
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return { file: rel, start: from };
  const fade = Math.min(0.5, have / 4); const n = Math.min(12, Math.ceil((need - fade) / (have - fade)));
  const inputs = Array.from({ length: n }, () => ['-ss', String(from), '-t', String(have), '-i', src]).flat();
  const same = Array.from({ length: n }, (_, i) => `[${i}:v]fps=30,format=yuv420p,setsar=1,settb=AVTB[v${i}]`);
  const joins = Array.from({ length: n - 1 }, (_, i) => `[${i ? `x${i}` : 'v0'}][v${i + 1}]xfade=transition=fade:duration=${fade}:offset=${round((i + 1) * (have - fade), 3)}[x${i + 1}]`);
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', ...inputs, '-filter_complex', [...same, ...joins].join(';'), '-map', `[x${n - 1}]`, '-an', '-t', String(round(need + 0.1, 2)), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-movflags', '+faststart', dst], { timeout: 300000, env: toolEnv() });
  return r.code === 0 && isFile(dst) ? { file: out, start: 0 } : { file: rel, start: from };
}

export function audioTags({ dir, pj, slots, total, voiceOffset = 0.2, warnings, track = 5 }) {
  const audio = [];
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
  const made = /^(on|true|yes|soft|auto)$/i.test(String(pj.sounds ?? '')) ? soundPlan(pj, slots).map((s) => ({ file: projectSound(dir, s.id), at: s.at, volume: s.volume, seconds: SOUNDS[s.id].seconds })) : [];
  const lanes = [];                                              // sounds that overlap need their own track
  [...(pj.sfx || []), ...made].forEach((s, i) => {
    const f = path.join(dir, s.file || '');
    if (!isFile(f)) { warnings.push(`sound effect not found: ${s.file}`); return; }
    const at = typeof s.at === 'string' && slots.find((x) => x.id === s.at) ? slots.find((x) => x.id === s.at).start : Number(s.at || 0);
    if (at >= total - 0.05) { warnings.push(`sound effect ${s.file} starts after the video ends`); return; }
    const d = Math.min(s.seconds || probe(f).duration || 1, total - at);
    let lane = lanes.findIndex((end) => end <= at);
    if (lane < 0) lane = lanes.push(0) - 1;
    lanes[lane] = at + d;
    audio.push(`<audio id="sfx-${i}" class="clip" src="${s.file}" data-start="${round(at, 3)}" data-duration="${round(d, 3)}" data-track-index="${track + lane}" data-volume="${s.volume ?? 0.6}"></audio>`);
  });
  return audio;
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
    if (skipped.length) warnings.push(`no room in the voice for scene(s) ${skipped.join(', ')}: add a [${skipped[0]}] line to SCRIPT.md (then run voice again), or remove the scene from project.json`);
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
      const clip = longEnough(dir, v, Number(pj.media.videoStart || 0), ve - vs);
      const mediaStart = clip.start;
      const dur = round(Math.min(ve - vs, (probe(path.join(dir, clip.file)).duration || ve - vs) - mediaStart), 3);
      mediaBlock = `\n      <video id="bgvideo" class="clip" src="${clip.file}" muted playsinline data-start="${vs}" data-duration="${dur}" data-media-start="${mediaStart}" data-track-index="1" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;object-fit:cover;z-index:0"></video>\n` +
        `      <div id="bgvideo-scrim" class="clip" data-start="${vs}" data-duration="${dur}" data-track-index="2" data-layout-ignore style="position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(0,0,0,0.46) 0%,rgba(0,0,0,0.52) 30%,rgba(0,0,0,0.52) 65%,rgba(0,0,0,0.72) 100%)"></div>\n      `;
      rootClasses.push('has-bgvideo');
      if (dur < ve - vs - 0.05) warnings.push(`background video is shorter than the scenes it covers (${dur}s < ${round(ve - vs, 2)}s)`);
    } else warnings.push(`background video not found: ${v}`);
  }
  html = replaceBlock(html, 'media', mediaBlock).html;

  const audio = audioTags({ dir, pj, slots, total, voiceOffset, warnings });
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
    fs.writeFileSync(path.join(dir, 'compositions', 'captions.html'), captionsHtml({ groups, W, H, aspect: pj.aspect, rtl: lang.rtl, font, accent: readableOn(vars.accent || '#FFD400', '#15151A', 5), fontCss: projectFontCss(dir) }));
    html = replaceBlock(html, 'captions', `\n      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${total}" data-track-index="3" data-track-kind="captions" data-width="${W}" data-height="${H}" style="position:absolute;inset:0;z-index:6"></div>\n      `).html;
  } else {
    html = replaceBlock(html, 'captions', '\n      ').html;
    if (pj.captions?.enabled !== false && pj.voice?.file && !timing) warnings.push('captions are on but there is no voice timing yet (run: studio.mjs voice <project>)');
  }

  // root
  html = patchTag(html, 'root', {
    'data-duration': total, 'data-width': W, 'data-height': H, 'data-aspect': pj.aspect,
    'data-orient': W > H ? 'landscape' : W < H ? 'portrait' : 'square', 'data-captions': capOn ? 'on' : 'off',
    'data-layout': pj.look?.layout || null, 'data-tiktok': [].concat(pj.platforms || []).includes('tiktok') ? 'on' : null, 'data-script': ['latin', 'cyrillic', undefined].includes(lang.script) ? 'latin' : 'tall',
    class: rootClasses.length ? rootClasses.join(' ') : null,
  }).html;
  html = patchTag(html, 'persist', { 'data-duration': total }).html;

  // fonts
  html = replaceBlock(html, 'fonts', projectFontCss(dir), { css: true }).html;
  html = replaceBlock(html, 'look', lookCss(pj.look), { css: true }).html;

  // variables
  const values = { ...(pj.look || {}), ...(pj.copy || {}) };
  if (values.layout && !html.includes('"id":"layout"')) delete values.layout; // templates and older projects with one layout
  for (const k of ['heroImage', 'proofImage', 'logo']) if (pj.media && pj.media[k] !== undefined) values[k] = pj.media[k];
  for (const k of ['heroImage', 'proofImage', 'logo']) if (values[k] && !isFile(path.join(dir, values[k]))) warnings.push(`${k} file not found: ${values[k]}`);
  for (const [id, key] of Object.entries(FOCUS)) if (pj.media?.[key] !== undefined) html = patchTag(html, id, { style: pj.media[key] ? `object-position: ${focusOf(pj.media[key])}` : null }).html;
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
  if (pj?.template === 'montage') return (await import('./montage.mjs')).buildMontage(dir);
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

export function copyDir(src, dst, { skip = [] } = {}) {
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

export function briefMd(pj, brief) {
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

const SCENE_COPY = { value: /^(value|point)/, proof: /^proof/, offer: /^offer/ };
export const sceneOfCopy = (key) => Object.keys(SCENE_COPY).find((s) => SCENE_COPY[s].test(key)) || null;

/**
 * Which scenes a new video gets. Without words yet: what fits the length. With real words: exactly the scenes that
 * have some, so a placeholder quote or offer never slips in; the least important ones go when time is too short.
 */
export function scenesFor(spec, length, copy = {}, media = {}) {
  const given = Object.entries(copy).filter(([, v]) => v && String(v).trim()).map(([k]) => k);
  if (!given.some((k) => sceneOfCopy(k) || /^hook/.test(k))) return pickScenes(spec, length);
  let kept = spec.map((s) => s.replace(/\?$/, '')).filter((s) => !SCENE_COPY[s] || given.some((k) => SCENE_COPY[s].test(k)) || (s === 'proof' && media.proofImage));
  const most = Math.max(2, Math.floor(length / 2.4));
  for (const drop of ['proof', 'value', 'offer']) if (kept.length > most) kept = kept.filter((s) => s !== drop);
  return kept;
}

/** Lines nobody wrote stay empty: sample text such as "Limited time" would be a claim the person never made. */
export function emptyLines(html, template, given = {}, brandName = '') {
  const words = Object.entries(given || {}).filter(([, v]) => v && String(v).trim()).map(([k]) => k);
  const real = template === 'intro' ? words.length > 0 || Boolean(brandName) : words.some((k) => sceneOfCopy(k) || /^hook/.test(k));
  if (!real) return null;
  let vars = [];
  try { vars = JSON.parse(html.match(/data-composition-variables='([\s\S]*?)'/)?.[1] || '[]'); } catch { /* a template without variables */ }
  return Object.fromEntries(vars.filter((v) => v.type === 'string' && !/^(font|logo|heroImage|proofImage|ctaText$)/.test(v.id)).map((v) => [v.id, '']));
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
  if (type.template === 'montage') return (await import('./montage.mjs')).newMontage({ title, args: a, json: args.json, type, typeId, platforms, aspect, size: A, length, language, languages, lang, styleId, brand, look, outDir, eff, brief });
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
  const wanted = a.scenes ? [].concat(a.scenes).flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean) : null;
  for (const s of wanted || []) if (!all.includes(s)) throw new UserError(`Unknown scene "${s}".`, `Scenes: ${all.join(', ')}`);
  const scenes = template !== 'ad' ? all : wanted ? all.filter((s) => wanted.includes(s)) : scenesFor(type.scenes, length, brief?.copy, brief?.media).filter((s) => all.includes(s));
  for (const s of all) if (!scenes.includes(s)) html = removeSceneBlock(html, s);
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  const vt = loadPreset('video-types');
  const base = { ...(vt.minSeconds || {}), ...(type.minSeconds || {}) };
  const fit = template === 'ad' ? fitMinimums(scenes, base, readingMinimums({ ...(brief?.copy || {}), brandName: '' }), length) : { mins: base };
  const slots = scenesFromWeights(scenes, type.weights, length, { min: template === 'intro' ? 1 : 1.5, mins: fit.mins });

  const warnings = [];
  if (fit.tight) warnings.push(`That is a lot of text for ${length} seconds. Shorten it, or make the video about ${fit.needed} seconds long.`);
  if (lang.font && !BUNDLED_FONTS.includes(lang.font) && !args.noFonts) {
    try { say(`> Downloading the ${lang.font} font for ${lang.name}...`); await downloadFont(lang.font, dir); }
    catch (e) { warnings.push(`font ${lang.font} not downloaded (${e.message}); run: studio.mjs fonts "${lang.font}" --project "${dir}"`); }
  }

  if (brand.font && !lang.font && !BUNDLED_FONTS.includes(brand.font) && !args.noFonts) {
    try { say(`> Downloading the ${brand.font} font...`); await downloadFont(brand.font, dir); }
    catch (e) { warnings.push(`brand font: ${e.message} ${e.fix || ''} Or pick a similar one with: set "${dir}" font="..."`); }
  }

  const empty = emptyLines(html, template, brief?.copy, brand.name);
  const voiceSource = a.voice || (typeof eff.voice === 'object' ? (type.voice === 'none' && !cfg.defaults?.voice ? 'none' : eff.voice.source) : eff.voice) || type.voice;
  const pj = {
    version: 1, title, slug, template, type: typeId, typeLabel: type.label, effort: a.effort || eff.effort, mode: a.mode || eff.mode,
    platforms, aspect, width: A.width, height: A.height, fps: Number(a.fps || eff.fps || 30), length,
    language, languageName: lang.name, languages, style: styleId,
    scenes: slots.map((s) => ({ id: s.id, duration: s.duration })),
    sync: 'voice',
    look,
    copy: { ...(empty || {}), brandName: brand.name || (empty ? '' : 'Brand'), ...(brand.cta ? { ctaText: brand.cta } : {}), ...(brand.website ? { ctaSub: brand.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') } : {}), ...(brief?.copy || {}) },
    brand: { name: brand.name || '', website: brand.website || '', colors: [].concat(brand.colors || []), font: brand.font || '' },
    media: { logo: brand.logo || '', heroImage: '', proofImage: '' },
    voice: voiceSource === 'none' ? null : { source: voiceSource, provider: a.voiceProvider || eff.voice?.provider || 'auto', gender: a.gender || eff.voice?.gender || 'female', tone: a.tone || eff.voice?.tone, file: '', timing: '', offset: 0.2, tail: 1.8 },
    music: { mood: a.music || type.music || eff.music?.mood, file: eff.music?.file || '', volume: null },
    sounds: String(a.sounds ?? cfg.defaults?.sounds ?? type.sounds ?? eff.sounds ?? 'off').toLowerCase(),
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
  if (!isFile(path.join(dir, '.gitignore'))) writeText(path.join(dir, '.gitignore'), '.history/\n.hyperframes/\nstills/\n.env\n');
  writeText(path.join(dir, 'BRIEF.md'), briefMd(pj, brief?.brief || brief));
  if (pj.voice) writeText(path.join(dir, 'SCRIPT.md'), scriptSkeleton(scenes, typeId));
  const built = buildProject(dir);
  const result = {
    dir, slug, template, scaffold, type: typeId, aspect, size: `${A.width}x${A.height}`, length, language, style: styleId,
    platforms, scenes: built.scenes, files: { project: path.join(dir, 'project.json'), brief: path.join(dir, 'BRIEF.md'), script: pj.voice ? path.join(dir, 'SCRIPT.md') : null, index: path.join(dir, 'index.html') },
    warnings: [...warnings, ...built.warnings.filter((w) => !w.startsWith('placeholder'))],
    next: [
      'Fill project.json copy/media (real claims only) and SCRIPT.md',
      pj.voice ? `studio.mjs voice "${dir}"` : null, `studio.mjs review "${dir}"`, `studio.mjs render "${dir}"`,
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
    // No readable answer is never a pass: the page was simply not checked.
    const text = `${stdout}\n${stderr}`.trim().slice(-1500);
    return { parsed: false, ok: false, errors: 1, warnings: 0, findings: [{ section: '', severity: 'error', code: 'check_not_finished', message: 'The layout check did not finish, so nothing is known about this page yet.', fix: 'Run it again. If it keeps happening: studio.mjs doctor --fresh', at: null, selector: null }], text };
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
  return { parsed: true, ok: errors === 0, errors, warnings, sections, findings: findings.slice(0, 200) };
}

/** Notes that say nothing useful about this video: how our templates are built, and the safe areas of apps it isn't made for. */
const BY_DESIGN = new Set(['nested_structure_needs_subcomposition', 'timeline_track_too_dense', 'duplicate_media_discovery_risk', 'composition_file_too_large', 'audio_none']);
const APP_NAMES = { tiktok: 'TikTok', shorts: 'Shorts', reels: 'Reels', stories: 'Reels', whatsapp: 'Reels' };
export function relevantFindings(summary, pj, starts = []) {
  if (!summary.parsed || !pj?.template) return { ...summary, findings: summary.findings.slice(0, 40) };
  const apps = new Set([].concat(pj.platforms || []).map((p) => APP_NAMES[p]).filter(Boolean));
  const skip = (f) => {
    if (/error/.test(f.severity)) return false;
    if (BY_DESIGN.has(f.code) || (f.code === 'container_overflow' && f.severity === 'info')) return true;
    // Text that is still coming in has no contrast yet; the settled text is measured at other moments.
    if (f.code === 'contrast_aa_failure' && Number(f.message.match(/Contrast is ([\d.]+)/)?.[1]) < 1.5 && starts.some((s) => f.at >= s && f.at < s + 0.5)) return true;
    const zones = f.code === 'outside_safe_zone' ? (f.message.split('outside the safe area:')[1] || '').match(/TikTok|Shorts|Reels/g) || [] : [];
    return zones.length > 0 && !zones.some((z) => apps.has(z));
  };
  const hidden = summary.findings.filter(skip);
  return {
    ...summary, warnings: Math.max(0, summary.warnings - hidden.filter((f) => /warn/.test(f.severity)).length),
    findings: summary.findings.filter((f) => !skip(f)).slice(0, 40).map((f) => ({ ...f, message: f.message.replace(/;? see references\/[\w-]+\.md/, '') })),
    sections: summary.errors ? summary.sections : undefined,
    hidden: hidden.length ? { count: hidden.length, codes: [...new Set(hidden.map((f) => f.code))] } : null,
  };
}

/** The same page with the same files needs no second check, so `render` can start right after a passed `check`. */
function pageStamp(dir) {
  const h = crypto.createHash('sha1');
  h.update(fs.readFileSync(path.join(dir, 'index.html')));
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const s = fs.statSync(f); h.update(`${path.relative(dir, f)}:${s.size}:${Math.round(s.mtimeMs)}`); } } };
  if (isDir(path.join(dir, 'assets'))) walk(path.join(dir, 'assets'));
  return h.digest('hex');
}
const stampFile = (dir) => path.join(dir, '.history', 'checked.json');
/** A file that is there but could not be loaded for a moment (a busy computer runs out of connections). */
const lostOne = (sum) => sum.findings?.some((f) => /error/.test(f.severity) && passing(f.message));
export async function checkPage(dir, pj, { reuse = false } = {}) {
  const stamp = pageStamp(dir);
  if (reuse && readJson(stampFile(dir), null)?.stamp === stamp) return { parsed: true, ok: true, errors: 0, warnings: 0, findings: [], reused: true };
  let r = await hyperframes(['check', '--json'], { cwd: dir, timeout: 900000 });
  let sum = summarizeCheck(r.stdout, r.stderr);
  if (!sum.parsed || lostOne(sum)) { say(sum.parsed ? '> A file did not load for a moment; looking once more...' : '> The layout check gave no answer; trying once more...'); r = await hyperframes(['check', '--json'], { cwd: dir, timeout: 900000 }); sum = summarizeCheck(r.stdout, r.stderr); }
  const starts = [...fs.readFileSync(path.join(dir, 'index.html'), 'utf8').matchAll(/<section id="s-[\w-]+"[^>]*data-start="([\d.]+)"/g)].map((m) => Number(m[1]));
  const s = relevantFindings(sum, pj, starts);
  if (s.parsed && !s.errors) { fs.mkdirSync(path.join(dir, '.history'), { recursive: true }); writeJson(stampFile(dir), { stamp, at: new Date().toISOString() }); }
  return { exitCode: r.code, ...s };
}

export function formatFindings(list, max = 25) {
  return (list || []).slice(0, max).map((f) => `  [${f.severity}] ${f.section ? f.section + '/' : ''}${f.code}${f.at != null ? ` @${f.at}s` : ''}: ${f.message}${f.fix ? `\n     fix: ${f.fix}` : ''}`).join('\n');
}

export async function cmdCheck(args) {
  const dir = path.resolve(args._[0] || '.');
  if (!isFile(path.join(dir, 'index.html'))) throw new UserError(`No index.html in ${dir}.`, 'Pass the project folder: studio.mjs check <project>');
  const s = await checkPage(dir, readJson(path.join(dir, 'project.json'), null));
  printResult({ dir, ...s }, args.json, (x) => `${x.errors ? 'FAIL' : 'OK'}: ${x.errors} errors, ${x.warnings} warnings\n` +
    formatFindings(x.findings) + (x.parsed ? '' : `\n${x.text}`));
  if (s.errors) process.exitCode = 4;
}

export async function cmdRender(args) {
  const dir = path.resolve(args._[0] || '.');
  const pj = readJson(path.join(dir, 'project.json'), null);
  if (pj && !args.noBuild) await buildAny(dir);
  const quality = args.quality || ({ quick: 'draft', standard: 'looks', polished: 'delivery' }[pj?.effort] || 'looks');
  if (!args.noCheck) {
    const s = await checkPage(dir, pj, { reuse: true });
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
  copyDir(src, dst, { skip: ['renders', 'exports', 'stills', '.history', '.hyperframes', 'node_modules'] });
  const np = readJson(path.join(dst, 'project.json'));
  np.slug = path.basename(dst);
  const warnings = [];
  if (args.lang) {
    const langs = loadPreset('languages').languages;
    const lang = langs[language] || langs[language.split('-')[0]] || { name: language };
    np.language = language; np.languageName = lang.name;
    if (np.voice) { np.voice = { ...np.voice, source: 'ai', file: '', timing: '' }; delete np.voice.voice; }
    if (lang.font) {
      np.look.fontDisplay = lang.font; np.look.fontBody = lang.font; if (lang.script !== 'latin') np.look.textCase = 'none';
      if (!BUNDLED_FONTS.includes(lang.font)) { try { await downloadFont(lang.font, dst); } catch (e) { warnings.push(`font not downloaded: ${e.message}`); } }
    }
    warnings.push(`translate project.json "copy" and SCRIPT.md into ${lang.name}, then ${np.voice ? 'run voice' : 'build'} and review`);
  }
  if (args.platform) {
    const plat = loadPreset('platforms');
    const p = plat.platforms[args.platform];
    const A = p ? plat.aspects[p.aspect] : plat.aspects[args.platform];
    if (!A) throw new UserError(`Unknown platform "${args.platform}".`);
    np.aspect = p ? p.aspect : args.platform; np.width = A.width; np.height = A.height; np.platforms = [args.platform];
  }
  writeJson(path.join(dst, 'project.json'), np);
  const built = await buildAny(dst);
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
