// Work on finished footage: `transcript` (what is said, with times, so the best moments can be picked), `clip` (cut
// those moments out, reframed for a platform) and `join` (put videos together with matching size and sound).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCapture, printResult, say, UserError, round, slugify, expandHome, isFile, writeJson, loadPreset, fmtSeconds, dropFolder } from './util.mjs';
import { requireFfmpeg } from './tools.mjs';
import { probe, exportVideo, fitFilter, NO_TRACES } from './media.mjs';
import { transcribe, readTranscriptWords } from './edit.mjs';
import { wordsToLines } from './timing.mjs';
import { effectiveDefaults } from './config.mjs';

/** "75", "1:15", "0:01:15.5" -> seconds. */
export function parseTime(s) {
  const t = String(s).trim();
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return NaN;
  return t.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** "12-34.5" or "1:05-1:32" -> { start, end }. */
export function parseRange(s) {
  const [a, b] = String(s).split(/\s*(?:-|–|to)\s*/);
  const start = parseTime(a); const end = parseTime(b);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new UserError(`"${s}" is not a time range.`, 'Use start-end, for example 12-34.5 or 1:05-1:32');
  return { start, end };
}

/** Move cut points out of the middle of words, with a little air on both sides. */
export function snapRange(range, words, { before = 0.12, after = 0.25 } = {}) {
  const inside = words.filter((w) => Number(w.end) > range.start + 0.05 && Number(w.start) < range.end - 0.05);
  if (!inside.length) return range;
  const first = inside[0]; const last = inside[inside.length - 1];
  const prev = words[words.indexOf(first) - 1]; const next = words[words.indexOf(last) + 1];
  const start = Math.max(prev ? Number(prev.end) + 0.02 : 0, Number(first.start) - before);
  const end = Math.min(next ? Number(next.start) - 0.02 : Infinity, Number(last.end) + after);
  return { start: round(Math.max(0, start), 3), end: round(end, 3) };
}

const clock = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export async function cmdTranscript(args) {
  const input = args._[0] && path.resolve(expandHome(args._[0]));
  if (!input || !isFile(input)) throw new UserError('Usage: transcript <video or audio> [--lang en] [--out folder]');
  const p = probe(input);
  if (!p.hasAudio) throw new UserError('This file has no sound to transcribe.');
  const base = path.join(path.resolve(expandHome(args.out || path.dirname(input))), `${path.parse(input).name}_transcript`);
  const eff = effectiveDefaults();
  const language = String(args.lang || (eff.languages || ['en'])[0]).toLowerCase();
  const lang = loadPreset('languages').languages[language] || {};
  let words;
  if (isFile(`${base}.json`) && !args.fresh) words = readTranscriptWords(`${base}.json`);
  else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-transcript-'));
    try {
      await transcribe(tmp, input, { language: language.split('-')[0], model: args.model || (language.startsWith('en') ? null : lang.whisperModel), engine: args.engine });
      words = readTranscriptWords(path.join(tmp, 'transcript.json'));
      fs.mkdirSync(path.dirname(base), { recursive: true });
      writeJson(`${base}.json`, words);
    } finally { dropFolder(tmp); }
  }
  const lines = wordsToLines(words, { maxPause: 0.9, maxWords: 40 }).map((l) => ({ start: round(l.start, 2), end: round(l.end, 2), text: l.text }));
  fs.writeFileSync(`${base}.txt`, lines.map((l) => `[${l.start}-${l.end}] ${l.text}`).join('\n') + '\n');
  const max = Number(args.max) || 400;
  printResult({ input, duration: p.duration, language, words: words.length, files: { words: `${base}.json`, text: `${base}.txt` }, lines: lines.slice(0, max), more: Math.max(0, lines.length - max) }, args.json,
    (r) => `${r.lines.map((l) => `[${clock(l.start)}-${clock(l.end)}] ${l.text}`).join('\n')}${r.more ? `\n... ${r.more} more lines in ${r.files.text}` : ''}\n\nSaved: ${r.files.text}`);
}

export async function cmdClip(args) {
  const input = args._[0] && path.resolve(expandHome(args._[0]));
  if (!input || !isFile(input)) throw new UserError('Usage: clip <video> --range 12-34.5 [--range 1:05-1:32] [--platform reels] [--names first,second]');
  if (!args.range?.length) throw new UserError('Which part?', 'Add --range start-end, for example --range 12-34.5 (run `transcript` first to find good moments)');
  const p = probe(input);
  if (p.kind !== 'video') throw new UserError('This is not a video file.');
  const { ffmpeg } = requireFfmpeg();
  const guess = path.join(path.dirname(input), `${path.parse(input).name}_transcript.json`);
  const tf = args.transcript ? path.resolve(expandHome(args.transcript)) : isFile(guess) ? guess : null;
  const words = tf ? readTranscriptWords(tf) : null;
  const outDir = path.resolve(expandHome(args.outDir || path.join(path.dirname(input), 'clips')));
  fs.mkdirSync(outDir, { recursive: true });
  const names = args.names || [];
  const clips = [];
  for (let i = 0; i < args.range.length; i++) {
    let r = parseRange(args.range[i]);
    if (r.start >= p.duration) throw new UserError(`${args.range[i]} starts after the video ends (${fmtSeconds(p.duration)}).`);
    r.end = Math.min(r.end, p.duration);
    if (words && !args.exact) r = snapRange(r, words);
    r.end = Math.min(r.end, p.duration);
    const name = slugify(names[i] || `${path.parse(input).name}-${i + 1}`);
    const trim = { start: round(r.start, 3), duration: round(r.end - r.start, 3) };
    say(`> Clip ${i + 1}: ${clock(r.start)}-${clock(r.end)}`);
    let files;
    if (args.platform?.length) {
      const x = await exportVideo({ _: [input], platform: args.platform, reframe: args.reframe, focusX: args.focusX, focusY: args.focusY, outDir, name, trim, fast: args.fast });
      files = x.results.map((o) => ({ platform: o.platform, file: o.file }));
    } else {
      const out = path.join(outDir, `${name}.mp4`);
      const c = runCapture(ffmpeg, ['-y', '-v', 'error', '-ss', String(trim.start), '-t', String(trim.duration), '-i', input, '-c:v', 'libx264', '-crf', '17', '-preset', args.fast ? 'veryfast' : 'medium', '-pix_fmt', 'yuv420p', ...(p.hasAudio ? ['-c:a', 'aac', '-b:a', '192k'] : ['-an']), ...NO_TRACES, '-movflags', '+faststart', out], { timeout: 3600000 });
      if (c.code !== 0) throw new UserError(`Could not cut the clip: ${c.stderr.trim().slice(-300)}`);
      files = [{ platform: null, file: out }];
    }
    let transcript = null;
    if (words) {
      transcript = path.join(outDir, `${name}_transcript.json`);
      writeJson(transcript, words.filter((w) => Number(w.start) >= r.start - 0.02 && Number(w.end) <= r.end + 0.05).map((w) => ({ text: w.text, start: round(Number(w.start) - r.start, 3), end: round(Number(w.end) - r.start, 3) })));
    }
    clips.push({ name, start: trim.start, end: round(r.end, 3), seconds: trim.duration, files, transcript });
  }
  printResult({ input, outDir, clips, next: clips[0].transcript ? `caption "${clips[0].files[0].file}" --transcript "${clips[0].transcript}"` : null }, args.json,
    (r) => r.clips.map((c) => `${c.name} (${c.seconds}s): ${c.files.map((f) => f.file).join(', ')}`).join('\n'));
}

export async function cmdJoin(args) {
  const inputs = args._.map((f) => path.resolve(expandHome(f)));
  if (inputs.length < 2) throw new UserError('Usage: join <first.mp4> <second.mp4> [...] [--out joined.mp4] [--platform reels] [--fade 0.4] [--reframe pad|crop|fit]');
  const info = inputs.map((f) => { const p = probe(f); if (p.kind !== 'video' || !p.duration) throw new UserError(`${path.basename(f)} is not a video.`); return p; });
  const { ffmpeg } = requireFfmpeg();
  const presets = loadPreset('platforms');
  const plat = args.platform?.[0];
  const main = info.reduce((a, b) => (b.duration > a.duration ? b : a));
  const size = plat ? presets.aspects[presets.platforms[plat]?.aspect || plat] : { width: Math.round(main.width / 2) * 2, height: Math.round(main.height / 2) * 2 };
  if (!size) throw new UserError(`Unknown platform "${plat}".`, `Platforms: ${Object.keys(presets.platforms).join(', ')}`);
  const W = size.width; const H = size.height; const fps = Math.min(60, Math.round(main.fps || 30));
  const fade = Math.max(0, Math.min(1.5, Number(args.fade ?? 0)));
  if (fade && info.some((p) => p.duration < fade * 2 + 0.2)) throw new UserError(`A part is too short for a ${fade}s fade.`, 'Use a shorter --fade, or leave it out for straight cuts.');
  const mode = args.reframe || 'pad';
  if (!['pad', 'crop', 'fit'].includes(mode)) throw new UserError(`Unknown reframe "${mode}".`, 'Use pad (whole picture on a blurred background), crop (fills the frame) or fit (bars)');
  const sameShape = (p) => Math.abs(p.width / p.height - W / H) < 0.02;
  const parts = [];
  info.forEach((p, i) => {
    parts.push(`[${i}:v]${fitFilter(W, H, sameShape(p) ? 'crop' : mode, { tag: i })},fps=${fps},format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v${i}]`);
    parts.push(p.hasAudio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${p.duration},asetpts=PTS-STARTPTS[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${p.duration},asetpts=PTS-STARTPTS[a${i}]`);
  });
  let v = 'v0'; let a = 'a0'; let at = info[0].duration;
  if (fade) {
    for (let i = 1; i < info.length; i++) {
      parts.push(`[${v}][v${i}]xfade=transition=fade:duration=${fade}:offset=${round(at - fade, 3)}[xv${i}]`, `[${a}][a${i}]acrossfade=d=${fade}[xa${i}]`);
      v = `xv${i}`; a = `xa${i}`; at += info[i].duration - fade;
    }
  } else {
    parts.push(`${info.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${info.length}:v=1:a=1[jv][ja]`);
    v = 'jv'; a = 'ja'; at = info.reduce((s, p) => s + p.duration, 0);
  }
  const out = path.resolve(expandHome(args.out || path.join(path.dirname(inputs[0]), `${path.parse(inputs[0]).name}_joined.mp4`)));
  if (inputs.includes(out)) throw new UserError('The output file is also one of the inputs.', 'Choose another name with --out');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  say(`> Joining ${inputs.length} videos at ${W}x${H}...`);
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', ...inputs.flatMap((f) => ['-i', f]), '-filter_complex', parts.join(';'), '-map', `[${v}]`, '-map', `[${a}]`, '-c:v', 'libx264', '-crf', '18', '-preset', args.fast ? 'veryfast' : 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...NO_TRACES, '-movflags', '+faststart', out], { timeout: 7200000 });
  if (r.code !== 0) throw new UserError(`Could not join the videos: ${r.stderr.trim().slice(-400)}`);
  const q = probe(out);
  printResult({ file: out, size: `${W}x${H}`, duration: q.duration, expected: round(at, 2), parts: info.map((p) => ({ file: p.file, duration: p.duration, reframed: sameShape(p) ? 'no' : mode })) }, args.json,
    (x) => `Joined: ${x.file} (${x.size}, ${fmtSeconds(x.duration)})`);
}

/** Filter for music under a video: the track is levelled, faded, and turned down by itself while someone speaks. */
export function mixFilter({ seconds, speech, volume }) {
  const out = round(Math.min(2, seconds / 4), 2);
  const tune = `[1:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${seconds},asetpts=PTS-STARTPTS,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,volume=${volume},afade=t=in:d=0.6,afade=t=out:st=${round(seconds - out, 2)}:d=${out}`;
  if (!speech) return `${tune}[a]`;
  return `${tune}[m];[0:a]aresample=48000,aformat=channel_layouts=stereo,asplit=2[v][k];[m][k]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[d];[v][d]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]`;
}

export async function cmdMix(args) {
  const [input, music] = [args._[0], args.music].map((f) => f && path.resolve(expandHome(String(f))));
  if (!input || !music) throw new UserError('Usage: mix <video> --music <file> [--volume 0.3] [--start 4] [--replace] [--out x.mp4]', 'No track yet? studio.mjs music search "calm piano", then: music get <id> --out <folder>');
  for (const f of [input, music]) if (!isFile(f)) throw new UserError(`No file at ${f}.`);
  const p = probe(input); const m = probe(music);
  if (p.kind !== 'video') throw new UserError('The first file is not a video.');
  if (!m.hasAudio) throw new UserError(`${path.basename(music)} has no sound.`);
  const { ffmpeg } = requireFfmpeg();
  const speech = p.hasAudio && !args.replace; const seconds = p.duration;
  const volume = Math.max(0, Math.min(2, Number(args.volume ?? (speech ? 0.3 : 0.9))));
  const out = path.resolve(expandHome(args.out || path.join(path.dirname(input), `${path.parse(input).name}_music.mp4`)));
  if (out === input) throw new UserError('The output file is also the input.', 'Choose another name with --out');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  say(`> Adding ${path.basename(music)}${speech ? ' under the speech' : ''}...`);
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', input, '-stream_loop', '-1', '-ss', String(Number(args.start) || 0), '-i', music, '-filter_complex', mixFilter({ seconds, speech, volume }),
    '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(seconds), ...NO_TRACES, '-movflags', '+faststart', out], { timeout: 3600000 });
  if (r.code !== 0) throw new UserError(`Could not add the music: ${r.stderr.trim().slice(-300)}`);
  printResult({ file: out, duration: probe(out).duration, under: speech ? 'speech' : 'nothing (music only)', volume, looped: m.duration - (Number(args.start) || 0) < seconds, next: `export "${out}" --platform reels` }, args.json,
    (x) => `Saved ${x.file} (${fmtSeconds(x.duration)}). Export it for the right loudness: studio.mjs ${x.next}`);
}
