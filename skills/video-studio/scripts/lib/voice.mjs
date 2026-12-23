// `voice <project>`: one step from words to a voiced video. Speaks SCRIPT.md with the project's voice settings, or
// takes the person's own recording: cuts the pauses, hears where each script line is said, and wires it all in.
import fs from 'node:fs';
import path from 'node:path';
import { UserError, printResult, say, writeJson, writeText, isFile, expandHome, round, loadPreset, runCapture } from './util.mjs';
import { requireFfmpeg, toolEnv } from './tools.mjs';
import { probe, cutPauses } from './media.mjs';
import { transcribe, readTranscriptWords } from './edit.mjs';
import { parseScript, splitWords, wordsToLines, UNSPACED } from './timing.mjs';
import { speak } from './tts.mjs';
import { buildAny } from './project.mjs';
import { loadProject, saveHistory } from './revise.mjs';

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
/** What is compared: whole words, or single characters in languages written without spaces. */
const units = (s) => { const key = plain(s); return !key ? [] : UNSPACED.test(key) ? [...key] : [key]; };

/** 1 = the same word, about 0.6 = heard slightly differently ("Sunny" / "Sunnie"), 0 = another word. */
function alike(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const long = Math.max(a.length, b.length);
  if (long < 4 || Math.min(a.length, b.length) < long * 0.65) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  const same = 1 - row[b.length] / long;
  return same >= 0.65 ? same * 0.9 : 0;
}

/**
 * Finds where each script line is said in the recording. words: [{text, start, end}] as heard.
 * Lines keep the script's spelling when most of it was said; otherwise they show what was really said (`changed`).
 * Lines that were not said at all come back in `missing`.
 */
export function alignScript(words, lines) {
  const heard = words.flatMap((w) => {
    const keys = units(w.text); const start = Number(w.start); const each = (Number(w.end) - start) / (keys.length || 1);
    return keys.map((key, k) => ({ text: keys.length > 1 ? key : String(w.text).trim(), key, start: start + each * k, end: start + each * (k + 1) }));
  });
  const say1 = (range) => range.map((w) => w.text).join(UNSPACED.test(range[0]?.text || '') ? '' : ' ');
  const said = lines.flatMap((l, line) => splitWords(l.text).flatMap((text, word) => (units(text).length ? units(text) : ['']).map((key) => ({ text, word, line, key }))));
  const n = said.length; const m = heard.length;
  // Best order-keeping pairing of script words with heard words.
  const score = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const s = alike(said[i].key, heard[j].key);
    score[i][j] = Math.max(score[i + 1][j], score[i][j + 1], s ? s + score[i + 1][j + 1] : 0);
  }
  const pair = new Array(n).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    const s = alike(said[i].key, heard[j].key);
    if (s && score[i][j] === Math.fround(s + score[i + 1][j + 1])) { pair[i] = j; i++; j++; } else if (score[i + 1][j] >= score[i][j + 1]) i++; else j++;
  }
  const found = lines.map((l, k) => {
    const own = said.map((w, i) => ({ ...w, i })).filter((w) => w.line === k); const hits = own.filter((w) => pair[w.i] >= 0);
    return { ...l, own, share: own.length ? hits.length / own.length : 0, from: hits.length ? pair[hits[0].i] : -1, to: hits.length ? pair[hits[hits.length - 1].i] : -1 };
  });
  const missing = found.filter((l) => l.share < 0.34).map((l) => ({ scene: l.scene, text: l.text }));
  const kept = found.filter((l) => l.share >= 0.34);
  // Words heard between two lines belong to the nearer one.
  kept.forEach((l, k) => {
    const next = kept[k + 1];
    if (!k) l.from = 0;
    if (!next) { l.to = m - 1; return; }
    while (l.to + 1 < next.from) { if (heard[l.to + 1].start - heard[l.to].end <= heard[next.from].start - heard[next.from - 1].end) l.to++; else next.from--; }
  });
  const changed = [];
  const out = kept.map((l, i) => {
    const range = heard.slice(l.from, l.to + 1); const start = range[0].start; const end = range[range.length - 1].end;
    if (l.share < 0.6) { changed.push({ scene: l.scene, script: l.text, said: say1(range) }); return { i, scene: l.scene, text: say1(range), start: round(start), end: round(end), words: range.map(({ text, start: s, end: e }) => ({ text, start: round(s), end: round(e) })) }; }
    const ws = [];
    for (const w of l.own) {
      const h = heard[pair[w.i]]; let cur = ws[ws.length - 1];
      if (cur?.word !== w.word) ws.push(cur = { word: w.word, text: w.text });
      if (h) { cur.start ??= h.start; cur.end = h.end; }
    }
    for (let a = 0; a < ws.length; a++) {               // words that were heard differently share the time between their neighbours
      if (ws[a].start !== undefined) continue;
      let b = a; while (b < ws.length && ws[b].start === undefined) b++;
      const t0 = a ? ws[a - 1].end : start; const t1 = b < ws.length ? ws[b].start : Math.max(end, t0 + 0.12 * (b - a)); const step = Math.max(0.05, (t1 - t0) / (b - a));
      for (let c = a; c < b; c++) { ws[c].start = t0 + step * (c - a); ws[c].end = t0 + step * (c - a + 1); }
    }
    return { i, scene: l.scene, text: l.text, start: round(start), end: round(Math.max(end, ws[ws.length - 1].end)), words: ws.map((w) => ({ text: w.text, start: round(w.start), end: round(w.end) })) };
  });
  return { lines: out, missing, changed };
}

/** No script? First sentence opens, last one closes, the rest is spread over the scenes between. */
export function guessScenes(lines, scenes) {
  if (scenes.length < 2) return lines.map((l) => ({ ...l, scene: scenes[0] || 'main' }));
  const middle = scenes.slice(1, -1); const last = lines.length - 1;
  return lines.map((l, i) => ({ ...l, scene: i === 0 ? scenes[0] : i === last ? scenes[scenes.length - 1] : middle.length ? middle[Math.min(middle.length - 1, Math.floor((i - 1) / Math.max(1, last - 1) * middle.length))] : scenes[0] }));
}

const AUDIO = 'assets/audio';

export async function cmdVoice(args) {
  const { dir, pj } = loadProject(args._[0]);
  if (pj.template === 'overlay') throw new UserError('Caption projects keep the sound of their own video.', 'Make a new video with a voice: studio.mjs new "<title>" ...');
  if (pj.template === 'montage') throw new UserError('Photo videos have music and short texts, no voice.', 'For a spoken video with photos: studio.mjs new "<title>" --type promo ...');
  const file = args.file || args._[1]; const scriptFile = path.join(dir, 'SCRIPT.md');
  const script = isFile(scriptFile) ? parseScript(fs.readFileSync(scriptFile, 'utf8')) : [];
  const sceneIds = (pj.scenes || []).map((s) => s.id);
  const v = pj.voice || {};
  let result;

  if (!file && !args.retime) {
    if (!script.length) throw new UserError('SCRIPT.md has no spoken lines yet.', `Write one sentence per line with its scene, for example "[hook] Fresh bread at seven." Scenes: ${sceneIds.join(', ')}`);
    const want = { provider: args.provider || v.provider || 'auto', gender: args.gender || v.gender, tone: args.tone || v.tone, voice: args.voice || (args.provider || args.gender || args.tone ? null : v.voice), speed: args.speed || v.speed };
    const r = await speak({ _: [], script: scriptFile, lang: args.lang || pj.language, out: path.join(dir, AUDIO, 'voice.wav'), perLine: args.perLine, model: args.model, ...Object.fromEntries(Object.entries(want).filter(([, x]) => x)) });
    saveHistory(dir, 'new voice-over');
    pj.voice = { ...v, source: 'ai', provider: want.provider, ...(want.gender ? { gender: want.gender } : {}), ...(want.tone ? { tone: want.tone } : {}), ...(args.voice ? { voice: args.voice } : {}), ...(want.speed ? { speed: Number(want.speed) } : {}), file: `${AUDIO}/voice.wav`, timing: `${AUDIO}/voice.timing.json` };
    if (!args.voice && (args.provider || args.gender || args.tone)) delete pj.voice.voice;
    result = { source: 'ai', provider: r.provider, voice: r.voice, seconds: r.duration, lines: r.lines };
  } else {
    const out = path.join(dir, AUDIO, 'voice.wav'); const wordsFile = path.join(dir, AUDIO, 'voice.words.json');
    let cut = null;
    if (!args.retime) {
      const src = path.resolve(expandHome(String(file)));
      if (!isFile(src)) throw new UserError(`No file at ${src}.`);
      if (!probe(src).hasAudio) throw new UserError('That file has no sound.');
      const { ffmpeg } = requireFfmpeg(); fs.mkdirSync(path.dirname(out), { recursive: true });
      const raw = path.join(dir, AUDIO, 'recording.wav');
      const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '48000', '-af', 'highpass=f=70,loudnorm=I=-18:TP=-2:LRA=11', '-ar', '48000', raw], { timeout: 1800000, env: toolEnv() });
      if (r.code !== 0) throw new UserError(`Could not read the recording: ${r.stderr.trim().slice(-200)}`);
      if (args.keepPauses) fs.copyFileSync(raw, out);
      else cut = cutPauses({ _: [raw], out, minSilence: args.minSilence, threshold: args.threshold, pad: args.pad });
      if (!isFile(out)) fs.copyFileSync(raw, out);
      const language = String(args.lang || pj.language || 'en').toLowerCase(); const lang = loadPreset('languages').languages[language] || {};
      const tmp = fs.mkdtempSync(path.join(dir, AUDIO, '.words-'));
      try {
        await transcribe(tmp, out, { language: language.split('-')[0], model: args.model || (language.startsWith('en') ? null : lang.whisperModel), engine: args.engine });
        writeJson(wordsFile, readTranscriptWords(path.join(tmp, 'transcript.json')));
      } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    } else if (!isFile(wordsFile)) throw new UserError('There is no recording in this project yet.', `studio.mjs voice "${dir}" --file <recording>`);

    const words = readTranscriptWords(wordsFile);
    if (!words.length) throw new UserError('I could not hear any words in the recording.', 'Check that it is the right file, or try --engine whisper.');
    let found = { lines: [], missing: [], changed: [] }; let wrote = false;
    if (script.length) found = alignScript(words, script);
    if (!found.lines.length) {
      found = { lines: guessScenes(wordsToLines(words), sceneIds), missing: [], changed: [] };
      if (isFile(scriptFile) && script.length) fs.copyFileSync(scriptFile, path.join(dir, 'SCRIPT.before-recording.md'));
      writeText(scriptFile, `# What the recording says. Check names and numbers, and the [scene] each line belongs to (${sceneIds.join(', ')}).\n# After changing it: studio.mjs voice "<project>" --retime\n\n${found.lines.map((l) => `[${l.scene}] ${l.text}`).join('\n')}\n`);
      wrote = true;
    }
    const duration = probe(out).duration;
    writeJson(path.join(dir, AUDIO, 'voice.timing.json'), { version: 1, audio: 'voice.wav', duration, provider: 'recording', voice: null, model: null, language: pj.language, wordTiming: 'heard', lines: found.lines });
    saveHistory(dir, args.retime ? 'recording lined up again' : 'own recording');
    pj.voice = { ...v, source: 'recorded', file: `${AUDIO}/voice.wav`, timing: `${AUDIO}/voice.timing.json` };
    result = { source: 'recorded', seconds: duration, pausesRemoved: cut?.removedSeconds ?? null, lines: found.lines.length, notSaid: found.missing, saidDifferently: found.changed, wroteScript: wrote, script: found.lines.map((l) => `[${l.scene}] ${l.text}`) };
    if (wrote) say('  no script to follow, so SCRIPT.md now holds what was said');
  }

  writeJson(path.join(dir, 'project.json'), pj);
  const built = await buildAny(dir);
  const warnings = [...built.warnings];
  if (result.notSaid?.length) warnings.push(`${result.notSaid.length} script line(s) were not said in the recording, so they have no voice`);
  printResult({ dir, ...result, videoSeconds: built.duration, scenes: built.scenes, captions: built.captions, warnings, next: `studio.mjs review "${dir}"` }, args.json, (r) => [
    `Voice added: ${r.lines} lines, ${r.seconds} s (${r.source === 'ai' ? `${r.provider}/${r.voice}` : 'your recording'}). The video is now ${r.videoSeconds} s.`,
    ...(r.saidDifferently || []).map((c) => `  said differently: "${c.said}" (script: "${c.script}")`),
    ...r.warnings.map((w) => `  ! ${w}`), `Next: ${r.next}`,
  ].join('\n'));
}
