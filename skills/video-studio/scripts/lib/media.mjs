// FFmpeg helpers: probe, contact sheet, platform export (two-pass loudness), silence cut, WAV writer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCapture, printResult, say, UserError, round, loadPreset, fmtSeconds } from './util.mjs';
import { requireFfmpeg, toolVersion } from './tools.mjs';
import { parseSilences, keepSegments } from './timing.mjs';

export function probe(file) {
  const { ffprobe } = requireFfmpeg();
  if (!fs.existsSync(file)) throw new UserError(`File not found: ${file}`);
  const r = runCapture(ffprobe, ['-v', 'error', '-show_entries',
    'format=format_name,duration,size,bit_rate:stream=index,codec_type,codec_name,width,height,r_frame_rate,color_transfer,sample_rate,channels:stream_disposition=attached_pic:stream_tags=rotate:stream_side_data=rotation',
    '-of', 'json', file], { timeout: 60000 });
  if (r.code !== 0) throw new UserError(`ffprobe could not read ${path.basename(file)}: ${r.stderr.trim().slice(-300)}`);
  return mediaInfo(JSON.parse(r.stdout), file);
}

/** What ffprobe answered, in the words the commands use. The cover picture inside a song or a film is not its video. */
export function mediaInfo(j, file) {
  const v = (j.streams || []).find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  const [fn, fd] = String(v?.r_frame_rate || '0/1').split('/').map(Number);
  let rotation = Number(v?.tags?.rotate || 0);
  const sd = (v?.side_data_list || []).find((d) => d.rotation !== undefined);
  if (sd) rotation = Number(sd.rotation);
  let width = v?.width || 0; let height = v?.height || 0;
  if (Math.abs(rotation) === 90 || Math.abs(rotation) === 270) [width, height] = [height, width];
  const isImage = v && !a && (!Number(j.format?.duration) || /image2|_pipe|^gif$/.test(j.format?.format_name || ''));
  return {
    file: path.resolve(file),
    kind: v ? (isImage ? 'image' : 'video') : a ? 'audio' : 'other',
    duration: j.format?.duration ? round(Number(j.format.duration), 3) : null,
    sizeMB: j.format?.size ? round(Number(j.format.size) / 1e6, 2) : null,
    width, height, rotation,
    fps: fd ? round(fn / fd, 3) : null,
    vcodec: v?.codec_name || null,
    acodec: a?.codec_name || null,
    hasAudio: Boolean(a),
    sampleRate: a?.sample_rate ? Number(a.sample_rate) : null,
    hdr: ['arib-std-b67', 'smpte2084'].includes(v?.color_transfer),
    aspect: width && height ? aspectName(width, height) : null,
  };
}

export function aspectName(w, h) {
  const r = w / h;
  const known = [['9:16', 9 / 16], ['4:5', 4 / 5], ['1:1', 1], ['16:9', 16 / 9], ['4:3', 4 / 3], ['3:4', 3 / 4], ['21:9', 21 / 9]];
  let best = known[0]; let bd = Infinity;
  for (const k of known) { const d = Math.abs(Math.log(r / k[1])); if (d < bd) { bd = d; best = k; } }
  return bd < 0.03 ? best[0] : `${w}x${h}`;
}

export async function cmdProbe(args) {
  const files = args._;
  if (!files.length) throw new UserError('Usage: probe <file> [more files]');
  const out = files.map((f) => { try { return probe(f); } catch (e) { return { file: f, error: e.message }; } });
  printResult(out.length === 1 ? out[0] : out, true);
}

/** Contact sheet so the agent can look at a video: one PNG of evenly spaced frames. */
export async function cmdSheet(args) {
  const [input] = args._;
  if (!input) throw new UserError('Usage: sheet <video> [--out sheet.png] [--frames 24] [--cols 6] [--width 320]');
  const { ffmpeg } = requireFfmpeg();
  const p = probe(input);
  if (!p.duration) throw new UserError('Not a video with a duration.');
  const frames = Math.max(1, Math.min(60, Number(args.frames || 24)));
  // Even rows with no empty cells: up to 8 per row for portrait, 6 for landscape.
  const maxCols = p.width < p.height ? 8 : 6;
  const cols = Math.max(1, Number(args.cols) || Math.ceil(frames / Math.ceil(frames / maxCols)));
  const rows = Math.ceil(frames / cols);
  const width = Number(args.width || (p.width < p.height ? 200 : 320));
  const every = p.duration / frames;
  const out = path.resolve(args.out || path.join(path.dirname(input), `${path.parse(input).name}_sheet.png`));
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', input, '-vf', `fps=1/${every.toFixed(4)},scale=${width}:-2,tile=${cols}x${rows}:padding=4:color=black`, '-frames:v', '1', out], { timeout: 600000 });
  if (r.code !== 0) throw new UserError(`Could not make the sheet: ${r.stderr.trim().slice(-300)}`);
  const times = Array.from({ length: frames }, (_, i) => round(i * every + every / 2, 2));
  printResult({ sheet: out, frames, cols, rows, secondsPerFrame: round(every, 2), times, source: p }, args.json, (x) =>
    `Contact sheet: ${x.sheet}\n${x.frames} frames, ${x.cols} per row, one every ${x.secondsPerFrame}s (read left to right, top to bottom).`);
}

function ffMajor(ffmpeg) {
  const v = toolVersion(ffmpeg) || '';
  const m = v.match(/^(\d+)/);
  return m ? Number(m[1]) : 6;
}

function filterArgs(ffmpeg, graph, tmpDir) {
  if (graph.length < 6000) return ['-filter_complex', graph];
  const f = path.join(tmpDir, `graph-${process.pid}.txt`);
  fs.writeFileSync(f, graph);
  return ffMajor(ffmpeg) >= 7 ? ['-/filter_complex', f] : ['-filter_complex_script', f];
}

const trimArgs = (trim) => (trim ? ['-ss', String(trim.start), '-t', String(trim.duration)] : []);

function measureLoudness(ffmpeg, file, target, trim) {
  const r = runCapture(ffmpeg, ['-hide_banner', '-nostats', ...trimArgs(trim), '-i', file, '-vn', '-af', `loudnorm=I=${target.I}:TP=${target.TP}:LRA=${target.LRA}:print_format=json`, '-f', 'null', '-'], { timeout: 900000 });
  const m = r.stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

function integratedLoudness(ffmpeg, file) {
  const r = runCapture(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { timeout: 900000 });
  const i = r.stderr.match(/I:\s+(-?[\d.]+)\s+LUFS/g);
  const tp = r.stderr.match(/Peak:\s+(-?[\d.]+)\s+dBFS/g);
  return {
    lufs: i ? Number(i[i.length - 1].match(/-?[\d.]+/)[0]) : null,
    truePeak: tp ? Number(tp[tp.length - 1].match(/-?[\d.]+/)[0]) : null,
  };
}

/** FFmpeg steps that bring a picture to W x H. crop fills the frame, pad shows it whole on a blurred copy, fit adds bars. */
export function fitFilter(W, H, mode = 'crop', { fx = 0.5, fy = 0.5, tag = '' } = {}) {
  if (mode === 'fit') return `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
  if (mode === 'pad') return `split[a${tag}][b${tag}];[a${tag}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=40,eq=brightness=-0.08[bg${tag}];[b${tag}]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg${tag}];[bg${tag}][fg${tag}]overlay=(W-w)/2:(H-h)/2,setsar=1`;
  return `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}:(iw-${W})*${fx}:(ih-${H})*${fy},setsar=1`;
}

/**
 * Export for platforms. Reframe when aspects differ: crop (centre, or --focus x/y 0..1), pad (blurred fill) or fit (bars).
 */
export async function cmdExport(args) {
  const x = await exportVideo(args);
  printResult(x, args.json, (r) => r.results.map((o) =>
    `${o.platform}: ${o.file}${o.loudness ? `  (${o.loudness.lufs} LUFS, peak ${o.loudness.truePeak} dBFS)` : ''}${o.reframed && o.reframed !== 'no' ? `  [reframed: ${o.reframed}; check nothing important is cut]` : ''}`).join('\n'));
}

/** Phones note in every film where it was made, with which phone and more. Finished files go to the public: without it. */
export const NO_TRACES = ['-map_metadata', '-1'];

/** args as for `export`; args.trim = { start, duration } exports only that part. */
export async function exportVideo(args) {
  const [input] = args._;
  if (!input) throw new UserError('Usage: export <video> --platform reels[,feed,youtube] [--out-dir exports] [--name NAME] [--reframe crop|pad|fit]');
  const { ffmpeg } = requireFfmpeg();
  const presets = loadPreset('platforms');
  const p = probe(input);
  const platforms = (args.platform && args.platform.length ? args.platform : ['reels']);
  // A project render (…/renders/x.mp4) exports to the project's exports/; any other file to exports/ beside it.
  const inDir = path.dirname(path.resolve(input));
  const outDir = path.resolve(args.outDir || (path.basename(inDir) === 'renders' ? path.join(inDir, '..', 'exports') : path.join(inDir, 'exports')));
  fs.mkdirSync(outDir, { recursive: true });
  const name = args.name || path.parse(input).name;
  const target = presets.encode.loudness;
  const fps = Number(args.fps || (p.fps && p.fps <= 60 ? Math.round(p.fps) : 30)) || 30;
  const loud = p.hasAudio ? measureLoudness(ffmpeg, input, target, args.trim) : null;
  const results = [];
  const done = new Map();
  // HDR (HLG / PQ) phone footage: tone-map to SDR BT.709 so colours don't look washed out.
  let hdrChain = '';
  if (p.hdr) {
    const filters = runCapture(ffmpeg, ['-hide_banner', '-filters'], { timeout: 30000 }).stdout;
    if (/\szscale\s/.test(filters) && /\stonemap\s/.test(filters)) hdrChain = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,';
    else say('  ! HDR source and this FFmpeg has no zscale/tonemap: colours may look flat. Install a full FFmpeg build.');
  }
  for (const plat of platforms) {
    const spec = presets.platforms[plat] || (presets.aspects[plat] ? { label: plat, aspect: plat } : null);
    if (!spec) throw new UserError(`Unknown platform "${plat}".`, `Known: ${Object.keys(presets.platforms).join(', ')} or an aspect (9:16, 16:9, 4:5, 1:1)`);
    const a = presets.aspects[spec.aspect];
    const key = `${a.width}x${a.height}`;
    const out = path.join(outDir, `${name}_${plat.replace(':', 'x')}_${key}.mp4`);
    if (done.has(key) && !args.duplicate) {
      fs.copyFileSync(done.get(key), out);
      results.push({ platform: plat, file: out, copiedFrom: done.get(key) });
      continue;
    }
    const W = a.width; const H = a.height;
    const mode = args.reframe || 'crop';
    const fx = Math.min(1, Math.max(0, Number(args.focusX ?? 0.5)));
    const fy = Math.min(1, Math.max(0, Number(args.focusY ?? 0.5)));
    if (!['crop', 'pad', 'fit'].includes(mode)) throw new UserError(`Unknown reframe "${mode}".`, 'Use crop (fills the frame), pad (whole picture on a blurred background) or fit (bars)');
    const vf = !p.width ? null : fitFilter(W, H, p.aspect === spec.aspect ? 'fit' : mode, { fx, fy });
    const enc = presets.encode;
    const argv = ['-y', '-hide_banner', '-v', 'error', '-stats', ...trimArgs(args.trim), '-i', input];
    if (vf) argv.push('-vf', `${hdrChain}${vf},fps=${fps},format=${enc.video.pixfmt}`);
    argv.push('-c:v', enc.video.codec, '-profile:v', enc.video.profile, '-pix_fmt', enc.video.pixfmt, '-crf', String(args.crf || enc.video.crf), '-preset', args.fast ? 'veryfast' : enc.video.preset);
    if (hdrChain) argv.push('-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709');
    if (p.hasAudio) {
      const af = loud
        ? `loudnorm=I=${target.I}:TP=${target.TP}:LRA=${target.LRA}:measured_I=${loud.input_i}:measured_TP=${loud.input_tp}:measured_LRA=${loud.input_lra}:measured_thresh=${loud.input_thresh}:offset=${loud.target_offset}:linear=true`
        : `loudnorm=I=${target.I}:TP=${target.TP}:LRA=${target.LRA}`;
      argv.push('-af', `${af},aresample=${enc.audio.rate}`, '-c:a', enc.audio.codec, '-b:a', enc.audio.bitrate, '-ar', String(enc.audio.rate));
    } else argv.push('-an');
    argv.push(...NO_TRACES, '-movflags', '+faststart', out);
    say(`> ${plat}: ${W}x${H} -> ${out}`);
    const r = runCapture(ffmpeg, argv, { timeout: 3600000 });
    if (r.code !== 0) throw new UserError(`Export for ${plat} failed: ${r.stderr.trim().slice(-500)}`);
    const q = p.hasAudio ? integratedLoudness(ffmpeg, out) : null;
    done.set(key, out);
    results.push({ platform: plat, label: spec.label, file: out, width: W, height: H, fps, reframed: p.aspect !== spec.aspect ? mode : 'no', loudness: q, recommendedSeconds: spec.recommended || null, duration: args.trim ? args.trim.duration : p.duration });
  }
  return { input: p.file, outDir, results };
}

/** Remove silences and long pauses. Works for video (keeps lip-sync) and audio-only files. */
export async function cmdCutSilence(args) {
  printResult(cutPauses(args), args.json, (x) => (x.output ? `Saved ${x.output}: ${fmtSeconds(x.duration)} -> ${fmtSeconds(x.newDuration)} (${x.segments} segments, ${fmtSeconds(x.removedSeconds)} of pauses removed).`
    : `${fmtSeconds(x.duration)} -> ${fmtSeconds(x.newDuration)}: ${x.silencesFound} pauses, ${fmtSeconds(x.removedSeconds)} would go. Nothing was written.`));
}

/** Removes the pauses and returns what was done (or would be, with dryRun). */
export function cutPauses(args) {
  const [input] = args._;
  if (!input) throw new UserError('Usage: cut-silence <file> [--out out.mp4] [--threshold -35] [--min-silence 0.45] [--pad 0.12] [--dry-run]');
  const { ffmpeg } = requireFfmpeg();
  const p = probe(input);
  if (!p.hasAudio) throw new UserError('This file has no audio track, so there is no silence to detect.');
  const th = Number(args.threshold ?? -35);
  const minSil = Number(args.minSilence ?? 0.45);
  const pad = Number(args.pad ?? 0.12);
  const det = runCapture(ffmpeg, ['-hide_banner', '-nostats', '-i', input, '-vn', '-af', `silencedetect=noise=${th}dB:d=${minSil}`, '-f', 'null', '-'], { timeout: 1800000 });
  const silences = parseSilences(det.stderr, p.duration);
  const keep = keepSegments(silences, p.duration, { pad, minKeep: 0.15 });
  const kept = keep.reduce((s, k) => s + (k.end - k.start), 0);
  const plan = { input: p.file, duration: p.duration, silencesFound: silences.length, segments: keep.length, newDuration: round(kept, 2), removedSeconds: round(p.duration - kept, 2) };
  if (args.dryRun || keep.length === 0) return { ...plan, dryRun: true, keep };
  const audio = { '.wav': 'pcm_s16le', '.mp3': 'libmp3lame', '.flac': 'flac', '.m4a': 'aac', '.aac': 'aac' };
  const isVideo = p.kind === 'video' && !audio[path.extname(args.out || '').toLowerCase()];      // a sound file wanted from a video: only its sound
  const out = path.resolve(args.out || path.join(path.dirname(input), `${path.parse(input).name}_cut${isVideo ? '.mp4' : '.wav'}`));
  const parts = [];
  const labels = [];
  keep.forEach((k, i) => {
    const d = round(k.end - k.start, 3);
    const fo = Math.max(0, d - 0.012).toFixed(3);
    if (isVideo) { parts.push(`[0:v]trim=start=${k.start}:end=${k.end},setpts=PTS-STARTPTS[v${i}]`); labels.push(`[v${i}]`); }
    parts.push(`[0:a]atrim=start=${k.start}:end=${k.end},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st=${fo}:d=0.012[a${i}]`);
    labels.push(`[a${i}]`);
  });
  const graph = `${parts.join(';')};${labels.join('')}concat=n=${keep.length}:v=${isVideo ? 1 : 0}:a=1${isVideo ? '[v][a]' : '[a]'}`;
  const argv = ['-y', '-hide_banner', '-v', 'error', '-stats', '-i', input, ...filterArgs(ffmpeg, graph, os.tmpdir())];
  if (isVideo) argv.push('-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart');
  else argv.push('-map', '[a]', '-c:a', audio[path.extname(out).toLowerCase()] || 'aac', '-ar', '48000');
  argv.push(...NO_TRACES, out);
  say(`> Cutting ${keep.length} segments (removing ${fmtSeconds(plan.removedSeconds)})...`);
  const r = runCapture(ffmpeg, argv, { timeout: 7200000 });
  if (r.code !== 0) throw new UserError(`Cut failed: ${r.stderr.trim().slice(-500)}`);
  return { ...plan, output: out };
}

/** 16-bit PCM WAV bytes from raw little-endian samples. */
export function wavFromPcm16(pcm, sampleRate = 24000, channels = 1) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * 2;
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(byteRate, 28); header.writeUInt16LE(channels * 2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}
