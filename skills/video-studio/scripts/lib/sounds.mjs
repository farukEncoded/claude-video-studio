// Small sound effects made on this computer: no download, no licence, no credit line, and the same every time.
// `soundPlan` places them on what moves: a whoosh under a scene change, a pop per point, a hit on the offer.
import fs from 'node:fs';
import path from 'node:path';
import { isFile, round } from './util.mjs';

const RATE = 48000;

/** Repeatable noise, so building a project twice gives the same file. */
function noise(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (((t ^ (t >>> 14)) >>> 0) / 2147483648) - 1; };
}

/** A filter whose pitch can move while it runs (state variable filter). */
function filter() {
  let s1 = 0; let s2 = 0;
  return (x, freq, q = 1) => {
    const g = Math.tan(Math.PI * Math.min(freq, RATE * 0.45) / RATE); const k = 1 / q;
    const a1 = 1 / (1 + g * (g + k)); const a2 = g * a1; const a3 = g * a2;
    const v3 = x - s2; const v1 = a1 * s1 + a2 * v3; const v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    return { band: v1 * k, low: v2, high: x - k * v1 - v2 };
  };
}

const TAU = Math.PI * 2;
/** Mono sound from a function of time; `pan(t)` in -1..1 moves it between the speakers. */
function sound(seconds, at, pan = () => 0) {
  const n = Math.round(seconds * RATE); const left = new Float32Array(n); const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE; const v = at(t, i); const p = (pan(t) + 1) * Math.PI / 4;
    left[i] = v * Math.cos(p); right[i] = v * Math.sin(p);
  }
  return { left, right };
}
/** A tone whose pitch follows `freq(t)`. */
function tone(freq) { let phase = 0; return (t) => { phase += TAU * freq(t) / RATE; return Math.sin(phase); }; }
const bell = (partials) => (t) => partials.reduce((s, [f, level, decay]) => s + Math.sin(TAU * f * t) * level * Math.exp(-t / decay), 0);

export const SOUNDS = {
  whoosh: {
    title: 'Whoosh', seconds: 0.62, level: 0.5, words: ['whoosh', 'woosh', 'swoosh', 'swish', 'transition', 'wipe', 'slide', 'sweep', 'swipe', 'fly', 'air', 'wind', 'fast'], use: 'a scene change',
    make: (T) => { const n = noise(11); const f = filter(); const b = filter(); return sound(T, (t) => { const p = t / T; const e = Math.sin(Math.PI * p ** 0.85) ** 2.2; const hz = p < 0.55 ? 260 * (2900 / 260) ** (p / 0.55) : 2900 * (520 / 2900) ** ((p - 0.55) / 0.45); const x = n(); return e * (f(x, hz, 1.3).band + 0.5 * b(x, hz * 0.35, 0.8).low); }, (t) => -0.45 + 0.9 * (t / T)); },
  },
  swish: {
    title: 'Short swish', seconds: 0.3, level: 0.42, words: ['swish', 'quick', 'flick', 'short whoosh', 'text'], use: 'text flying in',
    make: (T) => { const n = noise(23); const f = filter(); return sound(T, (t) => { const p = t / T; return Math.sin(Math.PI * p ** 0.7) ** 2.4 * f(n(), 1200 * (5200 / 1200) ** p, 1.5).band; }, (t) => 0.35 - 0.7 * (t / T)); },
  },
  pop: {
    title: 'Pop', seconds: 0.14, level: 0.5, words: ['pop', 'bubble', 'appear', 'blip', 'plop', 'point', 'bullet'], use: 'something small appearing',
    make: (T) => { const o = tone((t) => 300 + 620 * Math.min(1, t / 0.045) ** 0.7); return sound(T, (t) => o(t) * Math.min(1, t / 0.002) * Math.exp(-t / 0.028)); },
  },
  click: {
    title: 'Click', seconds: 0.12, level: 0.45, words: ['click', 'mouse', 'button', 'tap', 'press', 'tick', 'select'], use: 'a button being pressed',
    make: (T) => { const n = noise(5); const f = filter(); const g = filter(); return sound(T, (t) => { const one = Math.exp(-t / 0.0035); const u = t - 0.062; const two = u > 0 ? 0.6 * Math.exp(-u / 0.004) : 0; const x = n(); return one * f(x, 3400, 2.2).band + two * g(x, 2300, 2.2).band; }); },
  },
  hit: {
    title: 'Soft hit', seconds: 0.7, level: 0.72, words: ['hit', 'impact', 'boom', 'thud', 'punch', 'drop', 'bass', 'logo', 'slam'], use: 'the offer, a number or a logo landing',
    make: (T) => { const n = noise(7); const f = filter(); const o = tone((t) => 46 + 120 * Math.exp(-t / 0.035)); return sound(T, (t) => Math.tanh(1.6 * (o(t) * Math.exp(-t / 0.2) + 0.5 * f(n(), 1400, 0.7).low * Math.exp(-t / 0.014)))); },
  },
  riser: {
    title: 'Riser', seconds: 1.1, level: 0.42, words: ['riser', 'rise', 'build', 'buildup', 'build up', 'tension', 'suspense', 'before'], use: 'the moment before a reveal',
    make: (T) => { const n = noise(31); const f = filter(); const o = tone((t) => 130 * 2 ** (1.1 * t / T)); return sound(T, (t) => { const p = t / T; return p ** 2.4 * Math.min(1, (T - t) / 0.03) * (f(n(), 420 * (6200 / 420) ** p, 1.4).band + 0.22 * o(t)); }, (t) => 0.3 * Math.sin(TAU * 1.4 * t)); },
  },
  ding: {
    title: 'Ding', seconds: 1.2, level: 0.4, words: ['ding', 'bell', 'chime', 'notification', 'alert', 'message', 'reminder'], use: 'a message or a tip',
    make: (T) => { const b = bell([[988, 1, 0.34], [1976, 0.32, 0.2], [2726, 0.2, 0.13], [5335, 0.07, 0.05]]); return sound(T, (t) => Math.min(1, t / 0.002) * b(t)); },
  },
  success: {
    title: 'Success', seconds: 1.2, level: 0.4, words: ['success', 'correct', 'win', 'done', 'check', 'complete', 'positive', 'yes', 'reward'], use: 'a result or a tick appearing',
    make: (T) => { const a = bell([[659, 1, 0.24], [1318, 0.3, 0.14]]); const b = bell([[988, 1, 0.36], [1976, 0.3, 0.2]]); return sound(T, (t) => Math.min(1, t / 0.002) * a(t) * 0.8 + (t > 0.13 ? Math.min(1, (t - 0.13) / 0.002) * b(t - 0.13) : 0)); },
  },
  shutter: {
    title: 'Camera shutter', seconds: 0.2, level: 0.5, words: ['shutter', 'camera click', 'camera', 'photo', 'picture', 'snapshot', 'flash'], use: 'a photo appearing',
    make: (T) => { const n = noise(41); const f = filter(); const g = filter(); return sound(T, (t) => { const u = t - 0.075; const x = n(); return Math.exp(-t / 0.009) * f(x, 2600, 1.1).band + (u > 0 ? 0.85 * Math.exp(-u / 0.016) * g(x, 1700, 1).band : 0); }); },
  },
  typing: {
    title: 'Typing', seconds: 1.4, level: 0.4, words: ['typing', 'keyboard', 'keys', 'type', 'typewriter', 'writing'], use: 'text being typed',
    make: (T) => {
      const r = noise(53); const keys = []; let t0 = 0.02;
      while (t0 < T - 0.08) { keys.push([t0, 1700 + 900 * Math.abs(r()), 0.6 + 0.4 * Math.abs(r())]); t0 += 0.085 + 0.06 * Math.abs(r()); }
      const n = noise(59); const f = filter();
      return sound(T, (t) => { let k = null; for (const x of keys) if (t >= x[0]) k = x; const x = n(); return k ? k[2] * Math.exp(-(t - k[0]) / 0.0075) * f(x, k[1], 1.6).band : 0 * f(x, 1800, 1.6).band; });
    },
  },
};

/** 16-bit stereo WAV with the peak at `level` (0..1) and tiny fades, so nothing clicks. */
export function soundWav(id) {
  const s = SOUNDS[id];
  const { left, right } = s.make(s.seconds);
  const n = left.length; const fade = Math.round(0.004 * RATE);
  let peak = 1e-6;
  for (let i = 0; i < n; i++) { const g = Math.min(1, (n - 1 - i) / fade); left[i] *= g; right[i] *= g; peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i])); }
  const k = s.level / peak * 32767;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(left[i] * k), 44 + i * 4); b.writeInt16LE(Math.round(right[i] * k), 46 + i * 4); }
  return b;
}

/** Writes the sound into the project once and returns its path there. */
export function projectSound(dir, id) {
  const rel = `assets/audio/sounds/${id}.wav`; const file = path.join(dir, rel);
  if (!isFile(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, soundWav(id)); }
  return rel;
}

/** Built-in sounds that fit the words, best first; none when nothing fits. */
export function findSounds(query) {
  const q = String(query || '').toLowerCase(); const tokens = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return Object.entries(SOUNDS)
    .map(([id, s]) => ({ id, s, score: s.words.reduce((n, w, i) => n + (tokens.includes(w) || tokens.includes(`${w}s`) || (w.includes(' ') && q.includes(w)) ? 3 - Math.min(2, i * 0.2) : 0), 0) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
    .map(({ id, s }) => ({
      id: `own-${id}`, title: s.title, creator: 'made on this computer', seconds: s.seconds, license: 'cc0', licenseName: 'no licence needed', needsCredit: false, shareAlike: false,
      source: 'Video Studio', about: `Good for ${s.use}.`, listen: null, fits: true, credit: null,
    }));
}

/** Where sounds belong in a video made from a template. Quieter under a voice. */
export function soundPlan(pj, slots) {
  const out = []; const under = pj.voice?.file ? 0.55 : 1;
  const add = (id, at, volume) => out.push({ id, at: round(Math.max(0, at), 2), volume: round(volume * under, 2) });
  const has = (k) => Boolean(String(pj.copy?.[k] || '').trim());
  if (pj.template === 'intro') {
    const s = slots[0]; if (!s) return out;
    const hit = s.start + Math.min(1.4, s.duration * 0.3) * Math.max(0.5, Math.min(2, Number(pj.look?.motionSpeed) || 1));   // as in the template
    if (hit > 0.5) add('riser', hit - SOUNDS.riser.seconds + 0.03, 0.5);
    add('hit', hit, 0.8);
    return out;
  }
  if (pj.template !== 'ad') return out;
  const calm = pj.look?.layout === 'luxe';                       // slow fades: no pops, a softer air
  slots.forEach((s, i) => {
    if (i > 0) add('whoosh', s.start - 0.15, calm ? 0.24 : 0.42);
    if (s.id === 'hook' && has('hookLine2') && !calm) add('swish', s.start + 0.26, 0.34);
    if (s.id === 'value') {
      const rows = ['point1', 'point2', 'point3'].filter(has).length;
      const gap = Math.min(2.2, Math.max(0.25, (s.duration * 0.72 - 0.35) / Math.max(1, rows)));   // as in the template
      if (rows > 1 && !calm) for (let r = 0; r < rows; r++) add('pop', s.start + 0.36 + r * gap, 0.42);
    }
    if ((s.id === 'offer' && has('offerMain')) || (s.id === 'proof' && has('proofStat'))) add('hit', s.start + 0.3, calm ? 0.35 : 0.6);
    // the button is pressed in these layouts
    if (s.id === 'cta' && has('ctaText') && s.duration > 1.8 && ['editorial', 'sticker', 'panel'].includes(pj.look?.layout)) add('click', s.start + 1.3, 0.5);
  });
  return out;
}
