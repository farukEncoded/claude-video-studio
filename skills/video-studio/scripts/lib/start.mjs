// One call for the start of a session: is this computer ready, what works, what would help most, the person's
// defaults, an update worth offering, recent projects and prompts to try. Also `ideas`: use cases with prompts.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, printResult, loadPreset, expandHome, isDir, isFile } from './util.mjs';
import { effectiveDefaults, readConfig } from './config.mjs';
import { doctorReport } from './doctor.mjs';
import { skillInfo, updateOffer, readState, patchState } from './update.mjs';
import { inCloud } from './net.mjs';

/** Languages the free voice cannot speak and Gemini can. */
const moreVoices = () => Object.values(loadPreset('languages').languages).filter((l) => !l.kokoro && l.gemini).length;

/** Plain sentences about what works right now, and at most two additions that would help most. */
export function capabilities(ready) {
  const can = []; const add = [];
  if (ready.core) can.push('Create videos and render them as MP4 on this computer', 'Edit videos: cut pauses, make clips, join, resize, fix loudness');
  if (ready.voice?.kokoro) can.push('Free AI voice in English, Spanish, French, Italian, Portuguese, Hindi, Japanese and Chinese');
  if (ready.voice?.gemini || ready.voice?.elevenlabs) can.push(`AI voice in many more languages (${[ready.voice.gemini && 'Gemini', ready.voice.elevenlabs && 'ElevenLabs'].filter(Boolean).join(' and ')} key is set)`);
  if (ready.captions?.whisper) can.push('Captions for recorded speech in about 99 languages');
  else if (ready.captions?.parakeet) can.push('Captions for recorded speech in 25 European languages');
  if (ready.core) can.push('Find free music that is allowed in ads');
  if (ready.core && !ready.anyVoice) add.push({ what: 'Free AI voice-over', why: 'Videos can talk; runs offline', cost: 'free, about 350 MB', run: 'setup --with voice --yes' });
  if (ready.core && !ready.captions?.parakeet && !ready.captions?.whisper) add.push({ what: 'Captions from recorded speech', why: 'Needed to caption or clip your own recordings', cost: 'free, about 600 MB', run: 'setup --with captions --yes' });
  if (ready.core && ready.anyVoice && !ready.voice?.gemini && !ready.voice?.elevenlabs) add.push({ what: `AI voice in ${moreVoices()} more languages`, why: 'For Arabic, Bengali, German, Urdu and others', cost: 'a free Gemini key, about 2 minutes', run: 'keys set gemini' });
  return { can, add: add.slice(0, 2) };
}

export function rankIdeas(cases, query = '') {
  const q = String(query).toLowerCase();
  const tokens = q.split(/[^\p{L}\p{N}/]+/u).filter((t) => t.length > 1);
  if (!tokens.length) return cases.map((c) => ({ ...c, score: 0 }));
  const score = (c) => {
    let s = 0;
    for (const w of c.words) {
      if (w.includes(' ') || w.includes('/')) { if (q.includes(w)) s += 3; continue; }
      if (tokens.some((t) => t === w || t === `${w}s` || `${t}s` === w)) s += 3;
      else if (w.length > 4 && tokens.some((t) => t.length > 4 && (t.startsWith(w) || w.startsWith(t)))) s += 1;
    }
    return s;
  };
  return cases.map((c) => ({ ...c, score: score(c) })).sort((a, b) => b.score - a.score);
}

const usable = (c, ready) => !(c.needs === 'voice' && !ready.anyVoice) && !(c.needs === 'captions' && !(ready.captions?.parakeet || ready.captions?.whisper));
const slim = (c) => ({ id: c.id, title: c.title, job: c.job, type: c.type, platforms: c.platforms, length: c.length, send: c.send, prompt: c.prompt });

export function recentProjects(outputDir, max = 3) {
  const root = path.resolve(expandHome(outputDir || '~/Videos/video-studio'));
  if (!isDir(root)) return [];
  const list = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const f = path.join(root, e.name, 'project.json');
    if (!isFile(f)) continue;
    const pj = readJson(f, null);
    if (!pj) continue;
    const renders = path.join(root, e.name, 'renders');
    list.push({ title: pj.title, dir: path.join(root, e.name), type: pj.type, language: pj.language, rendered: isDir(renders) && fs.readdirSync(renders).some((x) => x.endsWith('.mp4')), changed: fs.statSync(f).mtime.toISOString() });
  }
  return list.sort((a, b) => b.changed.localeCompare(a.changed)).slice(0, max);
}

export async function cmdStart(args) {
  const info = skillInfo();
  const update = await updateOffer();                       // first: the computer check blocks, which would time this out
  const doctor = await doctorReport({ fresh: args.fresh });
  const state = readState();
  const eff = effectiveDefaults(args.preset);
  const recent = recentProjects(eff.outputDir);
  // The installer already saves tool paths, so a settings file alone does not mean they have been here before.
  const mine = readConfig();
  const firstRun = Boolean(args.welcome) || (!state.welcomedAt && !recent.length && !Object.keys(mine.defaults || {}).length && !Object.keys(mine.presets || {}).length);
  const cap = capabilities(doctor.ready);
  const cases = loadPreset('use-cases').cases.filter((c) => usable(c, doctor.ready));
  const starter = ['local-offer', 'product-page', 'photo-montage', 'clean-talking-head', 'youtube-intro'];
  const ideas = args.for ? rankIdeas(cases, args.for).slice(0, 3) : starter.map((id) => cases.find((c) => c.id === id)).filter(Boolean).slice(0, 3);
  if (!state.welcomedAt) patchState({ welcomedAt: new Date().toISOString() });
  const result = {
    version: info.version, firstRun, ready: doctor.ok,
    missing: doctor.checks.filter((c) => c.level === 'core' && c.status === 'missing').map((c) => ({ what: c.label, fix: c.fix })),
    canDo: cap.can, couldAdd: cap.add, anyVoice: doctor.ready.anyVoice, voice: doctor.ready.voice, captions: doctor.ready.captions,
    defaults: {
      type: eff.type, platforms: eff.platforms, length: eff.length, languages: eff.languages, style: eff.style, effort: eff.effort, mode: eff.mode,
      captions: eff.captions, voice: eff.voice, music: eff.music, brand: eff.brand, outputDir: eff.outputDir,
    },
    update, recent, ideas: ideas.map(slim),
    ...(inCloud() ? { cloud: 'This session runs on a computer that is taken away afterwards. New projects go into the repository; what should last must be committed and pushed. Read references/setup-and-keys.md, "In the cloud".' } : {}),
  };
  printResult(result, args.json, (r) => {
    const l = [];
    if (r.update) l.push(`Update available: ${r.update.latest} (you have ${r.update.installed})`, ...r.update.notes.map((n) => `  - ${n}`), '');
    l.push(r.firstRun ? `Welcome to Video Studio ${r.version}.` : `Video Studio ${r.version}`);
    if (r.ready) l.push('Works on this computer now:', ...r.canDo.map((c) => `  - ${c}`));
    else l.push('Not ready yet. Missing:', ...r.missing.map((m) => `  - ${m.what}`), 'Next: studio.mjs setup');
    if (r.cloud) l.push(r.cloud);
    if (r.couldAdd.length) l.push('Could add:', ...r.couldAdd.map((a) => `  - ${a.what} (${a.cost}): ${a.why}`));
    if (r.recent.length) l.push('Recent projects:', ...r.recent.map((p) => `  - ${p.title}: ${p.dir}`));
    l.push('Try:', ...r.ideas.map((i) => `  "${i.prompt}"`));
    return l.join('\n');
  });
}

export async function cmdIdeas(args) {
  const doctor = await doctorReport({});
  const query = args.for || args._.join(' ');
  const all = loadPreset('use-cases').cases;
  let list = rankIdeas(all, query);
  if (query && list.some((c) => c.score > 0)) list = list.filter((c) => c.score > 0);
  const max = args.all ? list.length : Number(args.max) || (query ? 4 : 8);
  const result = {
    query: query || null, matched: !query || list[0].score > 0,
    ideas: list.slice(0, max).map((c) => ({ ...slim(c), readyNow: usable(c, doctor.ready) })),
  };
  printResult(result, args.json, (r) => r.ideas.map((i) => `${i.title}${i.readyNow ? '' : '  (needs one more tool)'}\n  "${i.prompt}"\n  Send: ${i.send.join('; ')}`).join('\n\n'));
}

