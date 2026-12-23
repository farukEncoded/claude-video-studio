// Voice-over with timing. Providers: kokoro (free, local), gemini (key), elevenlabs (key).
// Output: <out>.wav (48 kHz) + <out>.timing.json (lines and words with start/end), used for scene sync and captions.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  runCapture, printResult, say, UserError, round, readJson, writeJson, loadPreset, studioHome, isFile, SCRIPTS_DIR, dropFolder,
} from './util.mjs';
import { requireFfmpeg, hyperframes, findPython, toolEnv, findHyperframes } from './tools.mjs';
import { getKey } from './env.mjs';
import { probe, wavFromPcm16 } from './media.mjs';
import { noAnswer } from './net.mjs';
import { parseScript, wordTimes, parseSilences, alignLinesToSilences } from './timing.mjs';

const LINE_GAP = 0.28;
const SCENE_GAP = 0.45;

function langInfo(code) {
  const langs = loadPreset('languages');
  const c = String(code || 'en').toLowerCase();
  return { code: c, ...(langs.languages[c] || langs.languages[c.split('-')[0]] || { name: c }) };
}

export function chooseProvider(requested, lang) {
  if (requested && requested !== 'auto') return requested;
  const gem = Boolean(getKey('GEMINI_API_KEY').value);
  const el = Boolean(getKey('ELEVENLABS_API_KEY').value);
  if (el && lang.elevenlabs === true) return 'elevenlabs';
  if (gem && lang.gemini) return 'gemini';
  if (lang.kokoro && findPython({ needKokoro: true })) return 'kokoro';
  if (el && lang.elevenlabs) return 'elevenlabs';
  if (gem) return 'gemini';
  return null;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ---------------- audio utils ----------------

function trimSilence(ffmpeg, inFile, outFile) {
  const f = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,areverse,aresample=48000';
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', inFile, '-af', f, '-ac', '1', '-c:a', 'pcm_s16le', outFile], { timeout: 300000 });
  if (r.code !== 0) throw new UserError(`ffmpeg could not process ${path.basename(inFile)}: ${r.stderr.trim().slice(-300)}`);
}

/** Concatenate clips with given silence gaps after each; returns the output path. */
function concatWithGaps(ffmpeg, files, gaps, outFile) {
  const inputs = files.flatMap((f) => ['-i', f]);
  const chains = files.map((_, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=mono,apad=pad_dur=${(gaps[i] || 0).toFixed(3)}[a${i}]`);
  const graph = `${chains.join(';')};${files.map((_, i) => `[a${i}]`).join('')}concat=n=${files.length}:v=0:a=1[out]`;
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', ...inputs, '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', '-ar', '48000', outFile], { timeout: 600000 });
  if (r.code !== 0) throw new UserError(`Could not join the voice lines: ${r.stderr.trim().slice(-300)}`);
}

function toWav48(ffmpeg, inFile, outFile) {
  const r = runCapture(ffmpeg, ['-y', '-v', 'error', '-i', inFile, '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', outFile], { timeout: 300000 });
  if (r.code !== 0) throw new UserError(`Could not convert the voice to WAV: ${r.stderr.trim().slice(-300)}`);
}

function speechBounds(ffmpeg, file, duration) {
  const r = runCapture(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', 'silencedetect=noise=-38dB:d=0.16', '-f', 'null', '-'], { timeout: 300000 });
  const sil = parseSilences(r.stderr, duration);
  let start = 0; let end = duration;
  if (sil.length && sil[0].start <= 0.02) start = sil[0].end;
  const last = sil[sil.length - 1];
  if (last && Math.abs(last.end - duration) < 0.05) end = last.start;
  return { start, end, silences: sil };
}

// ---------------- providers ----------------

async function kokoroLines(lines, opts, work) {
  const { ffmpeg } = requireFfmpeg();
  if (!findHyperframes({ allowNpx: false })) throw new UserError('HyperFrames is not installed.', 'studio.mjs setup --yes');
  const py = findPython({ needKokoro: true });
  if (!py) throw new UserError('The free Kokoro voice is not installed.', 'studio.mjs setup --with voice --yes');
  const env = toolEnv({ HYPERFRAMES_PYTHON: py.path });
  const files = lines.map((_, i) => path.join(work, `line-${i}.wav`));
  const a = [opts.speed ? ['-s', String(opts.speed)] : [], opts.kokoroLang ? ['-l', opts.kokoroLang] : []].flat();
  const raw = lines.map((_, i) => path.join(work, `line-${i}.raw.wav`));
  const show = (i) => say(`  line ${i + 1}/${lines.length}: ${lines[i].text.slice(0, 60)}`);
  const speakOne = async (i) => {
    show(i);
    const r = await hyperframes(['tts', lines[i].text, '-v', opts.voice, ...a, '-o', raw[i]], { env, timeout: 600000 });
    if (r.code !== 0 || !isFile(raw[i])) throw new UserError(`Kokoro failed on line ${i + 1}: ${(r.stderr || r.stdout).trim().slice(-400)}`);
  };
  // Loading the voice takes longer than speaking, so all lines share one load. HyperFrames speaks the first line on
  // a new computer (it downloads and checks the voice files) and any line the shared run could not do.
  if (!voiceFiles() && lines.length) await speakOne(0);
  const shared = voiceFiles();
  const rest = lines.map((_, i) => i).filter((i) => !isFile(raw[i]));
  if (shared && rest.length) await speakTogether(py.path, { ...shared, voice: opts.voice, speed: Number(opts.speed) || 1, lang: opts.kokoroLang === 'zh' ? 'cmn' : opts.kokoroLang || '', lines: rest.map((i) => ({ text: lines[i].text, out: raw[i] })) }, work, env, (n) => show(rest[n - 1]));
  for (const i of rest) if (!isFile(raw[i])) await speakOne(i);
  lines.forEach((_, i) => trimSilence(ffmpeg, raw[i], files[i]));
  return files;
}

/** The Kokoro files HyperFrames has downloaded, or null. */
function voiceFiles() {
  const base = path.join(process.env.HYPERFRAMES_CACHE_DIR || path.join(os.homedir(), '.cache', 'hyperframes'), 'tts');
  const model = path.join(base, 'models', 'kokoro-v1.0.onnx'); const voices = path.join(base, 'voices', 'voices-v1.0.bin');
  return isFile(model) && isFile(voices) ? { model, voices } : null;
}

/** Speak many lines in one Python run. A failure is not an error here: missing files are spoken one by one afterwards. */
function speakTogether(python, job, work, env, done) {
  const file = path.join(work, 'kokoro-job.json');
  writeJson(file, job);
  return new Promise((resolve) => {
    const child = spawn(python, [path.join(SCRIPTS_DIR, 'kokoro_lines.py'), file], { env: { ...env, PYTHONIOENCODING: 'utf-8', ORT_DISABLE_TELEMETRY: '1' }, windowsHide: true });
    const timer = setTimeout(() => child.kill(), 120000 + job.lines.length * 60000);
    let out = '';
    child.stdout.on('data', (d) => { out += d; let nl; while ((nl = out.indexOf('\n')) >= 0) { const n = Number(out.slice(0, nl)); out = out.slice(nl + 1); if (n) done(n); } });
    child.stderr.resume();
    child.on('error', () => { clearTimeout(timer); resolve(false); });
    child.on('close', (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}

/** fetch, with a reason people understand when nothing answers. */
const ask = (who, url, opts) => fetch(url, opts).catch((e) => { throw noAnswer(`${who} could not be reached`, url, e); });

async function geminiModels(key) {
  const cache = path.join(studioHome(), 'gemini-tts-models.json');
  const c = readJson(cache, null);
  if (c && Date.now() - c.at < 24 * 3600e3 && c.models?.length) return c.models;
  const models = [];
  let pageToken = '';
  for (let page = 0; page < 5; page++) {
    const res = await ask('Gemini', `https://generativelanguage.googleapis.com/v1beta/models?pageSize=200${pageToken ? `&pageToken=${pageToken}` : ''}`, { headers: { 'x-goog-api-key': key } });
    if (!res.ok) break;
    const j = await res.json();
    for (const m of j.models || []) {
      const id = String(m.name || '').replace(/^models\//, '');
      if (/tts/i.test(id) && (m.supportedGenerationMethods || []).includes('generateContent')) models.push(id);
    }
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  const score = (id) => {
    const v = Number((id.match(/gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    return v * 10 + (/flash/.test(id) ? 3 : 0) + (/pro/.test(id) ? 2 : 0) - (/lite/.test(id) ? 2 : 0) - (/preview|exp/.test(id) ? 0.5 : 0);
  };
  models.sort((a, b) => score(b) - score(a));
  if (models.length) { try { writeJson(cache, { at: Date.now(), models }); } catch { /* ignore */ } }
  return models;
}

async function geminiSpeak(text, opts, key) {
  const candidates = [...new Set([opts.model, ...(await geminiModels(key)), 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts'].filter(Boolean))];
  const body = {
    contents: [{ parts: [{ text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice } } } },
  };
  let lastErr = '';
  for (const model of candidates) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await ask('Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (res.ok) {
        const j = await res.json();
        const part = (j.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
        if (!part) { lastErr = `${model}: no audio in response (${j.candidates?.[0]?.finishReason || 'unknown'})`; break; }
        const rate = Number((part.inlineData.mimeType || '').match(/rate=(\d+)/)?.[1] || 24000);
        return { pcm: Buffer.from(part.inlineData.data, 'base64'), rate, model };
      }
      const errText = await res.text();
      lastErr = `${model}: HTTP ${res.status} ${errText.slice(0, 300)}`;
      if (res.status === 404 || res.status === 400) break; // try the next model
      if (res.status === 401 || res.status === 403) throw new UserError(`Gemini refused the key (${res.status}).`, 'Run: studio.mjs keys set gemini');
      const retry = Number((errText.match(/"retryDelay":\s*"(\d+)/) || [])[1]) || 2 ** attempt * 4;
      say(`  Gemini busy (${res.status}); retrying in ${retry}s...`);
      await sleep(retry * 1000);
    }
  }
  throw new UserError(`Gemini TTS failed: ${lastErr}`, 'Try again later, pass --model <id>, or use --provider kokoro / elevenlabs.');
}

function geminiPrompt(lines, opts) {
  const tone = opts.tone || 'warm, confident, conversational';
  return `Read this ${opts.langName || ''} advertisement voice-over in a ${tone} voice, like a professional voice actor. ` +
    `Speak naturally and leave a short pause at the end of each line.\n\n${lines.map((l) => l.text).join('\n')}`;
}

async function elevenSpeak(text, opts, key) {
  const model = opts.model || (opts.elevenModel) || 'eleven_multilingual_v2';
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(opts.voice)}/with-timestamps?output_format=mp3_44100_128`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await ask('ElevenLabs', url, {
      method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true } }),
    });
    if (res.ok) return res.json();
    const t = await res.text();
    if (res.status === 401) throw new UserError('ElevenLabs refused the key.', 'Run: studio.mjs keys set elevenlabs');
    if (res.status === 429 || res.status >= 500) { say(`  ElevenLabs busy (${res.status}); retrying...`); await sleep((attempt + 1) * 4000); continue; }
    throw new UserError(`ElevenLabs TTS failed: HTTP ${res.status} ${t.slice(0, 300)}`, model === 'eleven_multilingual_v2' ? 'For languages outside its list try --model eleven_v3' : null);
  }
  throw new UserError('ElevenLabs is busy. Try again in a minute.');
}

/** Map ElevenLabs character alignment back to our lines and words. */
export function linesFromAlignment(lines, text, al) {
  const chars = al.characters || [];
  const st = al.character_start_times_seconds || [];
  const en = al.character_end_times_seconds || [];
  const out = lines.map((l) => ({ ...l, words: [], start: null, end: null }));
  let li = 0; let word = null;
  const pushWord = () => { if (word && word.text.trim()) out[li].words.push({ text: word.text, start: round(word.start), end: round(word.end) }); word = null; };
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '\n') { pushWord(); if (li < out.length - 1) li++; continue; }
    if (/\s/.test(ch)) { pushWord(); continue; }
    if (!word) word = { text: '', start: st[i], end: en[i] };
    word.text += ch; word.end = en[i];
  }
  pushWord();
  for (const l of out) {
    if (l.words.length) { l.start = l.words[0].start; l.end = l.words[l.words.length - 1].end; }
  }
  return out;
}

// ---------------- command ----------------

export async function cmdTts(args) {
  if (args.listVoices) return listVoices(args);
  printResult(await speak(args), args.json, (r) => `Voice: ${r.audio} (${r.duration}s, ${r.provider}/${r.voice})\nTiming: ${r.timing}`);
}

/** Speaks a script and returns where the sound and its timing are. */
export async function speak(args) {
  let lines;
  if (args.script) lines = parseScript(fs.readFileSync(path.resolve(args.script), 'utf8'));
  else if (args.text) lines = parseScript(String(args.text));
  else if (args._.length) lines = parseScript(args._.join(' '));
  else throw new UserError('Give the words: --script SCRIPT.md or --text "..."', 'Script lines can be tagged with scenes: [hook] Stop scrolling.');
  if (!lines.length) throw new UserError('The script has no spoken lines.');

  const lang = langInfo(args.lang || 'en');
  const provider = chooseProvider(args.provider, lang);
  if (!provider) {
    throw new UserError(`No voice available for ${lang.name || lang.code}.`,
      lang.kokoro ? 'Install the free voice: studio.mjs setup --with voice --yes  (or add a Gemini key: studio.mjs keys set gemini)' : 'Add a Gemini key (free tier): studio.mjs keys set gemini  — or ElevenLabs: studio.mjs keys set elevenlabs');
  }
  const gender = args.gender || 'female';
  const voices = loadPreset('languages');
  let voice = args.voice;
  if (!voice) {
    if (provider === 'kokoro') {
      voice = lang.kokoro?.[gender] || lang.kokoro?.female || lang.kokoro?.male;
      if (!voice) throw new UserError(`Kokoro has no ${lang.name} voice.`, 'Use --provider gemini or elevenlabs (needs a key).');
    } else if (provider === 'gemini') {
      const byTone = voices.geminiVoices.byTone;
      const toneKey = Object.keys(byTone).find((k) => String(args.tone || '').toLowerCase().includes(k));
      voice = toneKey ? byTone[toneKey] : gender === 'male' ? 'Puck' : 'Kore';
    } else voice = Object.values(voices.elevenlabsVoices[gender === 'male' ? 'male' : 'female'])[0];
  }

  const out = path.resolve(args.out || 'voice.wav');
  const outWav = out.replace(/\.[a-z0-9]+$/i, '') + '.wav';
  const timingFile = outWav.replace(/\.wav$/i, '.timing.json');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-tts-'));
  const { ffmpeg } = requireFfmpeg();
  say(`> Voice: ${provider} / ${voice} / ${lang.name || lang.code} (${lines.length} lines)`);
  let timedLines;
  let model = null;

  if (provider === 'kokoro') {
    const files = await kokoroLines(lines, { voice, speed: args.speed, kokoroLang: lang.kokoro?.lang }, work);
    const gaps = lines.map((l, i) => (i === lines.length - 1 ? 0.3 : lines[i + 1].scene !== l.scene ? SCENE_GAP : LINE_GAP));
    concatWithGaps(ffmpeg, files, gaps, outWav);
    let t = 0.0;
    timedLines = lines.map((l, i) => {
      const d = probe(files[i]).duration || 0;
      const line = { ...l, start: round(t), end: round(t + d) };
      line.words = wordTimes(l.text, line.start, line.end);
      t += d + gaps[i];
      return line;
    });
  } else if (provider === 'gemini') {
    const key = getKey('GEMINI_API_KEY').value;
    if (args.perLine) {
      const files = [];
      for (let i = 0; i < lines.length; i++) {
        say(`  line ${i + 1}/${lines.length}`);
        const r = await geminiSpeak(geminiPrompt([lines[i]], { tone: args.tone, langName: lang.name }), { voice, model: args.model }, key);
        model = r.model;
        const raw = path.join(work, `g-${i}.wav`); const clean = path.join(work, `g-${i}.clean.wav`);
        fs.writeFileSync(raw, wavFromPcm16(r.pcm, r.rate));
        trimSilence(ffmpeg, raw, clean);
        files.push(clean);
      }
      const gaps = lines.map((l, i) => (i === lines.length - 1 ? 0.3 : lines[i + 1].scene !== l.scene ? SCENE_GAP : LINE_GAP));
      concatWithGaps(ffmpeg, files, gaps, outWav);
      let t = 0;
      timedLines = lines.map((l, i) => { const d = probe(files[i]).duration || 0; const x = { ...l, start: round(t), end: round(t + d) }; x.words = wordTimes(l.text, x.start, x.end); t += d + gaps[i]; return x; });
    } else {
      const r = await geminiSpeak(geminiPrompt(lines, { tone: args.tone, langName: lang.name }), { voice, model: args.model }, key);
      model = r.model;
      const raw = path.join(work, 'gemini.wav');
      fs.writeFileSync(raw, wavFromPcm16(r.pcm, r.rate));
      toWav48(ffmpeg, raw, outWav);
      const dur = probe(outWav).duration;
      const b = speechBounds(ffmpeg, outWav, dur);
      const spans = alignLinesToSilences(lines, b.silences, b.start, b.end);
      timedLines = lines.map((l, i) => ({ ...l, ...spans[i], words: wordTimes(l.text, spans[i].start, spans[i].end) }));
    }
  } else if (provider === 'elevenlabs') {
    const key = getKey('ELEVENLABS_API_KEY').value;
    const text = lines.map((l) => l.text).join('\n');
    const j = await elevenSpeak(text, { voice, model: args.model, elevenModel: lang.elevenlabs === true ? null : 'eleven_v3' }, key);
    model = args.model || (lang.elevenlabs === true ? 'eleven_multilingual_v2' : 'eleven_v3');
    const mp3 = path.join(work, 'eleven.mp3');
    fs.writeFileSync(mp3, Buffer.from(j.audio_base64, 'base64'));
    toWav48(ffmpeg, mp3, outWav);
    timedLines = linesFromAlignment(lines, text, j.alignment || j.normalized_alignment || {});
    for (const l of timedLines) if (l.start === null) { l.start = 0; l.end = 0; }
  } else {
    throw new UserError(`Unknown provider "${provider}".`, 'Use kokoro, gemini or elevenlabs.');
  }

  const duration = probe(outWav).duration;
  const timing = {
    version: 1, audio: path.basename(outWav), duration, provider, voice, model, language: lang.code,
    wordTiming: provider === 'elevenlabs' ? 'aligned' : 'estimated',
    lines: timedLines.map((l, i) => ({ i, scene: l.scene, text: l.text, start: l.start, end: l.end, words: l.words })),
  };
  writeJson(timingFile, timing);
  dropFolder(work);
  return { audio: outWav, timing: timingFile, duration, provider, voice, model, language: lang.code, lines: timedLines.length };
}

async function listVoices(args) {
  const provider = args.provider || 'kokoro';
  if (provider === 'elevenlabs') {
    const key = getKey('ELEVENLABS_API_KEY').value;
    if (!key) throw new UserError('No ElevenLabs key.', 'studio.mjs keys set elevenlabs');
    const res = await ask('ElevenLabs', 'https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
    if (!res.ok) throw new UserError(`ElevenLabs: HTTP ${res.status}`);
    const j = await res.json();
    return printResult({ provider, voices: (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name, labels: v.labels })) }, args.json);
  }
  const langs = loadPreset('languages');
  if (provider === 'gemini') return printResult({ provider, voices: langs.geminiVoices }, true);
  const kokoro = Object.fromEntries(Object.entries(langs.languages).filter(([, l]) => l.kokoro).map(([c, l]) => [c, l.kokoro]));
  return printResult({ provider: 'kokoro', voices: kokoro, note: 'All 54 voices: https://github.com/thewh1teagle/kokoro-onnx' }, true);
}
