// Pure timing helpers (tested): script parsing, word timing, silence alignment, caption groups, keep-segments.
import { round } from './util.mjs';

/**
 * Parse a voice script. Accepts:
 *   [hook] First line            (tag applies to this and following untagged lines)
 *   ## value                     (markdown heading sets the scene)
 *   plain lines                  (scene "main")
 * Lines starting with "#" (not "##"), "//" or "<!--" are comments. Blank lines are ignored.
 */
export function parseScript(text) {
  const lines = [];
  let scene = 'main';
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    const h = line.match(/^#{2,6}\s*([A-Za-z0-9_-]+)\s*$/);
    if (h) { scene = h[1].toLowerCase(); continue; }
    if (/^(#|\/\/|<!--)/.test(line)) continue;
    const t = line.match(/^\[([A-Za-z0-9_-]+)\]\s*(.*)$/);
    if (t) { scene = t[1].toLowerCase(); line = t[2].trim(); if (!line) continue; }
    line = line.replace(/^[-*]\s+/, '').replace(/\*\*|__/g, '');
    lines.push({ text: line, scene });
  }
  return lines;
}

export const UNSPACED = /[぀-ヿ㐀-鿿豈-﫿฀-๿]/;

/** Split a line into caption "words". Unspaced scripts (CJK, Thai) are chunked by characters. */
export function splitWords(text, { chunk = 4 } = {}) {
  const t = String(text).trim();
  if (!t) return [];
  if (UNSPACED.test(t) && !/\s/.test(t.replace(/[\s　]+/g, ' ').trim().slice(1, -1))) {
    const out = [];
    let cur = '';
    for (const ch of t) {
      cur += ch;
      if (/[、。，．！？!?,.\s]/.test(ch) || [...cur].length >= chunk) { if (cur.trim()) out.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  // Marks that stand alone ("Combien ?", "« Bonjour »", "10 %") stay with their word.
  const out = []; let open = '';
  for (const w of t.split(/\s+/).filter(Boolean)) {
    if (/^[«“„‹¿¡([]+$/.test(w)) open += `${w}\u00a0`;
    else if (out.length && !open && /^[^\p{L}\p{N}@#&+=]+$/u.test(w)) out[out.length - 1] += `\u00a0${w}`;
    else { out.push(open + w); open = ''; }
  }
  return open && out.length ? [...out.slice(0, -1), `${out[out.length - 1]}\u00a0${open.trim()}`] : out;
}

/** Spread words across [start, end] by character weight, with extra weight for pauses after punctuation. */
export function wordTimes(text, start, end) {
  const words = splitWords(text);
  if (!words.length) return [];
  const weights = words.map((w) => [...w.replace(/[^\p{L}\p{N}]/gu, '')].length + 1);
  const pauses = words.map((w, i) => (i === words.length - 1 ? 0 : /[.!?。！？]$/.test(w) ? 3 : /[,;:、，]$/.test(w) ? 1.5 : 0));
  const total = weights.reduce((a, b) => a + b, 0) + pauses.reduce((a, b) => a + b, 0);
  const unit = Math.max(0, end - start) / (total || 1);
  let t = start;
  return words.map((w, i) => {
    const s = t;
    const e = s + weights[i] * unit;
    t = e + pauses[i] * unit;
    return { text: w, start: round(s), end: round(e) };
  });
}

/**
 * Choose line boundaries in one continuous voice file.
 * silences: [{start, end}] from silencedetect; lines: [{text}]; speechStart/End: overall bounds.
 * Returns [{start, end}] per line. Picks, for each boundary, the unused silence nearest the
 * character-proportional estimate, keeping order; falls back to the estimate.
 */
export function alignLinesToSilences(lines, silences, speechStart, speechEnd) {
  const n = lines.length;
  if (n === 0) return [];
  if (n === 1) return [{ start: speechStart, end: speechEnd }];
  const chars = lines.map((l) => [...l.text].length || 1);
  const total = chars.reduce((a, b) => a + b, 0);
  const span = speechEnd - speechStart;
  const inner = silences.filter((s) => s.start > speechStart + 0.05 && s.end < speechEnd - 0.05);
  const bounds = [];
  let cum = 0;
  let minIdx = 0;
  for (let k = 0; k < n - 1; k++) {
    cum += chars[k];
    const est = speechStart + (span * cum) / total;
    let best = -1; let bestD = Infinity;
    for (let i = minIdx; i < inner.length; i++) {
      const mid = (inner[i].start + inner[i].end) / 2;
      const d = Math.abs(mid - est);
      // must leave enough silences for remaining boundaries
      if (inner.length - i < (n - 1 - k)) break;
      if (d < bestD) { bestD = d; best = i; }
    }
    const tolerance = Math.max(0.6, span / n * 0.6);
    if (best >= 0 && bestD <= tolerance) { bounds.push({ cut: inner[best].start, next: inner[best].end }); minIdx = best + 1; }
    else bounds.push({ cut: est, next: est });
  }
  const out = [];
  let s = speechStart;
  for (let k = 0; k < n; k++) {
    const e = k < n - 1 ? bounds[k].cut : speechEnd;
    out.push({ start: round(s), end: round(Math.max(e, s + 0.05)) });
    if (k < n - 1) s = bounds[k].next;
  }
  return out;
}

/** Parse ffmpeg silencedetect stderr into [{start, end}]. */
export function parseSilences(stderr, totalDuration) {
  const out = [];
  let cur = null;
  for (const line of String(stderr).split(/\r?\n/)) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    const e = line.match(/silence_end:\s*([\d.]+)/);
    if (s) cur = { start: Math.max(0, parseFloat(s[1])) };
    if (e && cur) { cur.end = parseFloat(e[1]); out.push(cur); cur = null; }
  }
  if (cur && Number.isFinite(totalDuration)) { cur.end = totalDuration; out.push(cur); }
  return out;
}

/**
 * Turn silences into the segments to keep. pad = speech kept around each cut; minKeep drops blips.
 */
export function keepSegments(silences, duration, { pad = 0.12, minKeep = 0.2, minSilence = 0 } = {}) {
  const cuts = silences
    .filter((s) => s.end - s.start >= minSilence)
    .map((s) => ({ start: s.start + pad, end: s.end - pad }))
    .filter((s) => s.end - s.start > 0.05);
  const keep = [];
  let t = 0;
  for (const c of cuts) {
    if (c.start > t) keep.push({ start: t, end: c.start });
    t = Math.max(t, c.end);
  }
  if (t < duration) keep.push({ start: t, end: duration });
  const merged = [];
  for (const k of keep) {
    if (k.end - k.start < minKeep) continue;
    const last = merged[merged.length - 1];
    if (last && k.start - last.end < 0.04) last.end = k.end; else merged.push({ ...k });
  }
  return merged.map((k) => ({ start: round(k.start), end: round(Math.min(k.end, duration)) }));
}

/**
 * Group timed words into caption groups.
 * maxWords: 2-3 high energy, 3-5 conversational. Breaks at line ends, punctuation and pauses >= 0.15 s.
 */
export function captionGroups(lines, { maxWords = 3, maxChars = 22, minDur = 0.45, lead = 0.04, tail = 0.12, unspacedMaxChars = 10 } = {}) {
  const groups = [];
  for (const line of lines) {
    const words = line.words || [];
    let cur = [];
    const flush = () => { if (cur.length) groups.push(cur); cur = []; };
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const unspaced = UNSPACED.test(w.text);
      const curChars = cur.map((x) => x.text).join(unspaced ? '' : ' ').length;
      const limitChars = unspaced ? unspacedMaxChars : maxChars;
      if (cur.length && (cur.length >= maxWords * (unspaced ? 3 : 1) || curChars + w.text.length + 1 > limitChars)) flush();
      cur.push(w);
      const next = words[i + 1];
      if (/[.!?,;:。！？、，]$/.test(w.text) || (next && next.start - w.end >= 0.15)) flush();
    }
    flush();
  }
  const out = groups.map((g, i) => ({
    id: `cap-${i}`,
    words: g.map((w) => ({ text: w.text, start: w.start, end: w.end })),
    start: Math.max(0.1, g[0].start - lead),
    end: g[g.length - 1].end + tail,
  }));
  for (let i = 0; i < out.length; i++) {
    const g = out[i];
    if (g.end - g.start < minDur) g.end = g.start + minDur;
    const nx = out[i + 1];
    if (nx && g.end > nx.start - 0.02) g.end = Math.max(g.start + 0.2, nx.start - 0.02);
    g.start = round(g.start); g.end = round(g.end);
  }
  return out;
}

/**
 * Scene slots from voice lines. scenes: ordered ids. lines: [{scene, start, end}].
 * A scene spans from its first line's start (first scene: 0) to the next scene's first line start.
 * Scenes with no line get `fallback` seconds. The last scene holds `tail` seconds after the voice.
 */
export function scenesFromVoice(scenes, lines, { tail = 1.6, fallback = 2, lead = 0.15, gap = 0.25, minSilent = 1.2 } = {}) {
  // The voice is one continuous file, so a voiced scene always starts with its first line. A scene without lines
  // only gets the gap the voice leaves before the next voiced scene (skipped when the gap is too short) or time
  // after the voice ends. Skipped scenes are left out of the result; the caller reports them.
  const first = {}; const last = {};
  for (const l of lines) {
    if (first[l.scene] === undefined) first[l.scene] = l.start;
    last[l.scene] = Math.max(last[l.scene] ?? 0, l.end);
  }
  const voiced = (s) => first[s] !== undefined;
  const voiceEnd = lines.length ? Math.max(...lines.map((l) => l.end)) : 0;
  const out = [];
  let t = 0;
  const push = (id, end) => { out.push({ id, start: round(t, 2), duration: round(end - t, 2) }); t = round(end, 2); };
  for (let i = 0; i < scenes.length; i++) {
    const id = scenes[i];
    const isLast = i === scenes.length - 1;
    const nextIdx = scenes.findIndex((s, j) => j > i && voiced(s));
    const nextStart = nextIdx >= 0 ? first[scenes[nextIdx]] - lead : null;
    if (voiced(id)) {
      let end;
      if (isLast) end = Math.max(voiceEnd + tail, t + fallback);
      else if (nextIdx < 0) end = Math.max(last[id] + gap, t + 0.8);       // silent scenes follow after the voice
      else {
        const silent = nextIdx - i - 1;                                      // silent scenes before the next voiced one
        const ownEnd = last[id] + gap;
        end = silent && nextStart - ownEnd >= minSilent * silent ? ownEnd : nextStart;
        end = Math.max(end, t + 0.8);
      }
      push(id, end);
    } else if (nextIdx >= 0) {
      const room = nextStart - t;
      const share = room / (nextIdx - i);
      if (share < minSilent) continue;                                       // no room: skipped
      push(id, t + share);
    } else {
      push(id, isLast ? Math.max(t + fallback, voiceEnd + tail) : t + fallback);
    }
  }
  return out;
}

const SCENE_LINES = {
  hook: ['hookKicker', 'hookLine1', 'hookLine2'], value: ['valueTitle', 'point1', 'point2', 'point3'],
  proof: ['proofStat', 'proofLabel', 'proofQuote', 'proofSource'], offer: ['offerKicker', 'offerMain', 'offerSub'], cta: ['brandName', 'tagline', 'ctaText', 'ctaSub'],
};

/** Seconds each scene needs so its words can be read: the longest line, and everything together. */
export function readingMinimums(copy = {}) {
  const count = (t) => (UNSPACED.test(String(t)) ? [...String(t)].length / 3 : String(t).trim().split(/\s+/).filter(Boolean).length);
  const out = {};
  for (const [scene, keys] of Object.entries(SCENE_LINES)) {
    const n = keys.map((k) => (copy[k] ? count(copy[k]) : 0));
    const all = n.reduce((a, b) => a + b, 0);
    if (all) out[scene] = Math.round(Math.max(0.95 + 0.27 * Math.max(...n), 0.6 + 0.2 * all) * 10) / 10;
  }
  return out;
}

/** The larger of two sets of minimums; when they do not fit in `total`, reading time gives way first. */
export function fitMinimums(scenes, base, reading, total, room = 0.92) {
  const need = (k) => scenes.reduce((s, id) => s + Math.max(Number(base[id]) || 0, (Number(reading[id]) || 0) * k), 0);
  let k = 1;
  while (k > 0 && need(k) > total * room) k = Math.round((k - 0.05) * 100) / 100;
  return { mins: Object.fromEntries(scenes.map((id) => [id, Math.max(Number(base[id]) || 0, Math.round((Number(reading[id]) || 0) * k * 10) / 10)])), tight: k < 0.85, needed: Math.ceil(need(1) / room) };
}

/** Split a total length across scenes by weight, with a floor, rounded to 0.1 s, summing exactly. */
export function scenesFromWeights(scenes, weights, total, { min = 1.5, mins = {} } = {}) {
  // Share `total` by weight, but never give a scene less than its minimum (closing lines need time to be read);
  // the time a minimum takes comes out of the other scenes in proportion to their weight.
  const w = scenes.map((s) => weights[s] ?? 1 / scenes.length);
  const floor = scenes.map((s) => Math.max(min, Number(mins[s]) || 0));
  const fixed = new Set();
  let durs = new Array(scenes.length).fill(0);
  for (let pass = 0; pass < scenes.length + 1; pass++) {
    const free = scenes.map((_, i) => i).filter((i) => !fixed.has(i));
    const left = total - [...fixed].reduce((acc, i) => acc + floor[i], 0);
    const wsum = free.reduce((acc, i) => acc + w[i], 0) || 1;
    let changed = false;
    for (const i of free) {
      durs[i] = (left * w[i]) / wsum;
      if (durs[i] < floor[i]) { fixed.add(i); changed = true; }
    }
    for (const i of fixed) durs[i] = floor[i];
    if (!changed) break;
  }
  durs = durs.map((d) => Math.round(d * 10) / 10);
  const diff = Math.round((total - durs.reduce((x, y) => x + y, 0)) * 10) / 10;
  const biggest = durs.indexOf(Math.max(...durs));
  durs[biggest] = Math.round((durs[biggest] + diff) * 10) / 10;
  let at = 0;
  return scenes.map((id, i) => { const s = { id, start: round(at, 2), duration: durs[i] }; at += durs[i]; return s; });
}

/** Pick which optional scenes ("value?") survive for a given length. */
export function pickScenes(spec, length) {
  const req = spec.filter((s) => !s.endsWith('?'));
  const opt = spec.filter((s) => s.endsWith('?')).map((s) => s.slice(0, -1));
  const keepOpt = length <= 8 ? 0 : length <= 15 ? 1 : length <= 22 ? 2 : opt.length;
  const keep = new Set([...req, ...opt.slice(0, keepOpt)]);
  return spec.map((s) => s.replace(/\?$/, '')).filter((s) => keep.has(s));
}

/**
 * Group ASR words ({ text, start, end }) into caption lines: a line ends at sentence punctuation, at a pause of
 * `maxPause` seconds or more, or after `maxWords` words. Returns lines shaped like TTS timing lines.
 */
export function wordsToLines(words, { maxPause = 0.6, maxWords = 14 } = {}) {
  const lines = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    lines.push({ i: lines.length, scene: 'video', text: cur.map((w) => w.text).join(' '), start: cur[0].start, end: cur[cur.length - 1].end, words: cur });
    cur = [];
  };
  // A subtitle file, or a correction by hand, has several words in one entry: each gets its own share of the time.
  const several = (t) => /\s/.test(t) || (UNSPACED.test(t) && [...t].length > 10);
  const list = (words || []).filter((w) => w && Number.isFinite(Number(w.start))).map((w) => ({ ...w, text: String(w.text || '').replace(/<\/?[a-z][^>]*>|\{\\[^}]*\}/gi, '').trim() })).filter((w) => w.text)
    .flatMap((w) => (several(w.text) ? wordTimes(w.text, Number(w.start), Math.max(Number(w.end) || 0, Number(w.start) + 0.05)) : [w]));
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    const start = round(Number(w.start), 3);
    const end = round(Math.max(Number(w.end) || 0, start + 0.05), 3);
    cur.push({ text: String(w.text).trim(), start, end });
    const next = list[i + 1];
    const pause = next ? Number(next.start) - end : Infinity;
    if (/[.!?…。！？]$/.test(cur[cur.length - 1].text) || pause >= maxPause || cur.length >= maxWords) flush();
  }
  flush();
  return lines;
}
