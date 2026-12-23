// Edit existing footage: `caption <video>` makes an overlay project (the video + word-timed captions + an optional
// logo) from a local transcript, and `caption <project>` rebuilds it after transcript.json was corrected.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson, printResult, say, UserError, slugify, expandHome, loadPreset, round, isFile, isDir, escapeHtml } from './util.mjs';
import { effectiveDefaults } from './config.mjs';
import { hyperframes, modelsBlocked, requireHyperframes } from './tools.mjs';
import { probe } from './media.mjs';
import { downloadFont } from './fonts.mjs';
import { captionGroups, wordsToLines } from './timing.mjs';
import { BUNDLED_FONTS, captionsHtml, projectFontCss, resolveLook, uniqueDir } from './project.mjs';

const ASPECTS = [['9:16', 9 / 16], ['4:5', 4 / 5], ['1:1', 1], ['16:9', 16 / 9]];
const nearestAspect = (w, h) => ASPECTS.reduce((best, a) => (Math.abs(Math.log((w / h) / a[1])) < Math.abs(Math.log((w / h) / best[1])) ? a : best))[0];
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Composition size: the video's own size, scaled down so the long side is at most `maxSide`. */
export function overlaySize(w, h, maxSide = 1920) {
  const k = Math.min(1, maxSide / Math.max(w, h));
  return { W: even(w * k), H: even(h * k) };
}

export function overlayIndexHtml({ W, H, duration, video, logo, lang = 'en', rtl = false, captions = true, hasAudio = true }) {
  const D = round(duration, 3);
  const logoSize = Math.round(Math.min(W, H) * 0.14);
  const pad = Math.round(Math.min(W, H) * 0.045);
  return `<!doctype html>
<html lang="${escapeHtml(lang)}" dir="${rtl ? 'rtl' : 'ltr'}" data-resolution="${W > H ? 'landscape' : W < H ? 'portrait' : 'square'}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }
      #src-video { position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px; object-fit: cover; }
      #logo-bug { position: absolute; top: ${pad}px; ${rtl ? 'left' : 'right'}: ${pad}px; width: ${logoSize}px; height: ${logoSize}px; object-fit: contain; opacity: 0.92; z-index: 4; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}">
      <video id="src-video" class="clip" src="${escapeHtml(video)}" playsinline ${hasAudio ? 'data-has-audio="true"' : 'muted'} data-start="0" data-duration="${D}" data-track-index="0"></video>
${logo ? `      <img id="logo-bug" class="clip" src="${escapeHtml(logo)}" alt="" data-start="0" data-duration="${D}" data-track-index="2" data-layout-ignore />\n` : ''}${captions ? `      <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${D}" data-track-index="3" data-track-kind="captions" data-width="${W}" data-height="${H}" style="position:absolute;inset:0;z-index:6"></div>\n` : ''}    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({ paused: true });
${logo ? `      tl.fromTo("#logo-bug", { opacity: 0, scale: 0.8 }, { opacity: 0.92, scale: 1, duration: 0.5, ease: "power3.out" }, 0.3);\n` : ''}      tl.set({}, {}, ${D});
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

export function readTranscriptWords(file) {
  const j = readJson(file, null);
  const words = Array.isArray(j) ? j : Array.isArray(j?.words) ? j.words : null;
  if (!words) throw new UserError(`${file} is not a word list.`, 'Expected [{ "text": "Hello", "start": 0.1, "end": 0.4 }, ...]');
  return words;
}

/** Rebuild an overlay project from project.json + transcript.json. */
export function buildOverlay(dir) {
  dir = path.resolve(dir);
  const pj = readJson(path.join(dir, 'project.json'));
  const warnings = [];
  const langs = loadPreset('languages').languages;
  const lang = langs[pj.language] || langs[String(pj.language).split('-')[0]] || {};
  const W = pj.width; const H = pj.height;
  let groups = [];
  const capOn = pj.captions?.enabled !== false;
  if (capOn) {
    const tf = path.join(dir, pj.captions?.transcript || 'transcript.json');
    if (!isFile(tf)) throw new UserError(`No transcript at ${tf}.`, 'Run: studio.mjs caption <video> (it transcribes), or pass --transcript file.srt');
    const lines = wordsToLines(readTranscriptWords(tf), { maxPause: Number(pj.captions?.maxPause ?? 0.6) });
    groups = captionGroups(lines, { maxWords: pj.captions?.wordsPerGroup || 3 }).filter((g) => g.start < pj.duration);
    if (!groups.length) warnings.push('the transcript has no words, so there are no captions');
    const font = `"${lang.font && !BUNDLED_FONTS.includes(lang.font) ? lang.font : pj.look?.fontBody || 'Inter'}", "Inter", sans-serif`;
    fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'compositions', 'captions.html'),
      captionsHtml({ groups, W, H, aspect: pj.aspect, rtl: lang.rtl, font, accent: pj.look?.accent || '#FFD400', fontCss: projectFontCss(dir) }));
  }
  const logo = pj.media?.logo && isFile(path.join(dir, pj.media.logo)) ? pj.media.logo : '';
  if (pj.media?.logo && !logo) warnings.push(`logo not found: ${pj.media.logo}`);
  fs.writeFileSync(path.join(dir, 'index.html'), overlayIndexHtml({ W, H, duration: pj.duration, video: pj.source.file, logo, lang: pj.language, rtl: lang.rtl, captions: capOn && groups.length > 0, hasAudio: pj.source?.hasAudio !== false }));
  return { dir, kind: 'overlay', size: `${W}x${H}`, duration: pj.duration, captions: groups.length, scenes: [], audio: 1, warnings };
}

export async function transcribe(dir, input, { language, model, engine }) {
  const args = ['transcribe', input, '-d', dir, '--json'];
  if (language) args.push('--language', language);
  if (model) args.push('--model', model);
  if (engine) args.push('--engine', engine);
  say(`> Transcribing ${path.basename(input)} (local, ${engine || 'auto'} engine)...`);
  const r = await hyperframes(args, { cwd: dir, timeout: 3600000 });
  const out = (() => { try { return JSON.parse(r.stdout.trim().split('\n').pop()); } catch { return null; } })();
  const tf = out?.transcriptPath || path.join(dir, 'transcript.json');
  if (r.code !== 0 || !isFile(tf)) {
    const far = await modelsBlocked();
    if (far) throw new UserError(`Transcription failed: ${far.why}.`, `${far.fix} Or pass --transcript <file.srt|.vtt|.json>`);
    throw new UserError(`Transcription failed: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ').slice(0, 400)}`,
      'Install local captions with: studio.mjs setup --with captions --yes, or pass --transcript <file.srt|.vtt|.json>');
  }
  if (path.resolve(tf) !== path.join(dir, 'transcript.json')) fs.copyFileSync(tf, path.join(dir, 'transcript.json'));
  return { engine: out?.engine || engine || 'auto', words: out?.wordCount ?? null };
}

export async function cmdCaption(args) {
  const input = args._[0];
  if (!input) throw new UserError('Usage: caption <video> [--lang en] [--logo logo.png] [--transcript file.srt] [--out dir] | caption <project>');
  const src = path.resolve(expandHome(input));

  // Rebuild an existing overlay project.
  if (isDir(src)) {
    const pj = readJson(path.join(src, 'project.json'), null);
    if (pj?.template !== 'overlay') throw new UserError(`${src} is not a caption project.`, 'Pass a video file to make one.');
    if (args.retranscribe) {
      const langs = loadPreset('languages').languages;
      const lang = langs[pj.language] || {};
      await transcribe(src, pj.source.file, { language: pj.language.split('-')[0], model: args.model || (pj.language === 'en' ? null : lang.whisperModel), engine: args.engine });
    }
    const r = buildOverlay(src);
    return printResult(r, args.json, (x) => `Rebuilt ${x.dir} (${x.size}, ${x.duration}s, ${x.captions} caption groups)${x.warnings.map((w) => `\n  ! ${w}`).join('')}`);
  }
  if (!isFile(src)) throw new UserError(`No file at ${src}.`);
  requireHyperframes();
  const p = probe(src);
  if (p.kind !== 'video' || !p.width) throw new UserError(`${path.basename(src)} has no video stream.`, 'For audio only, make a new video with: studio.mjs new ... and use it as the voice.');

  const eff = effectiveDefaults(args.preset);
  const langs = loadPreset('languages').languages;
  const language = String(args.lang || (eff.languages || ['en'])[0] || 'en').toLowerCase();
  const lang = langs[language] || langs[language.split('-')[0]] || { name: language };
  const look = resolveLook(args.style || eff.style, eff.brand || {});
  const { W, H } = overlaySize(p.width, p.height, Number(args.maxSide) || 1920);
  const aspect = nearestAspect(W, H);
  const outDir = path.resolve(expandHome(args.out || eff.outputDir));
  fs.mkdirSync(outDir, { recursive: true });
  const title = args.title || `${path.basename(src, path.extname(src))} captions`;
  const dir = uniqueDir(outDir, slugify(title));
  for (const d of ['assets/video', 'assets/brand', 'assets/fonts', 'compositions', 'renders', 'exports']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const videoRel = `assets/video/${slugify(path.basename(src, path.extname(src))) || 'source'}${path.extname(src).toLowerCase()}`;
  say(`> Copying the video into ${dir}`);
  fs.copyFileSync(src, path.join(dir, videoRel));
  let logoRel = '';
  const logoSrc = args.logo || eff.brand?.logo;
  if (logoSrc && isFile(path.resolve(expandHome(logoSrc)))) {
    logoRel = `assets/brand/${path.basename(logoSrc)}`;
    fs.copyFileSync(path.resolve(expandHome(logoSrc)), path.join(dir, logoRel));
  }
  writeJson(path.join(dir, 'hyperframes.json'), { $schema: 'https://hyperframes.heygen.com/schema/hyperframes.json', paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: true } });

  const warnings = [];
  if (lang.font && !BUNDLED_FONTS.includes(lang.font)) {
    try { say(`> Downloading the ${lang.font} font for ${lang.name}...`); await downloadFont(lang.font, dir); }
    catch (e) { warnings.push(`font ${lang.font} not downloaded (${e.message})`); }
  }

  // Transcript: imported (.srt / .vtt / .json) or made locally from the video's audio.
  let tx;
  if (args.transcript) {
    const t = path.resolve(expandHome(args.transcript));
    if (!isFile(t)) throw new UserError(`No transcript at ${t}.`);
    tx = await transcribe(dir, t, {});
    tx.engine = 'imported';
  } else {
    if (!p.hasAudio) throw new UserError('The video has no audio to transcribe.', 'Pass --transcript file.srt, or add captions from a script with: studio.mjs new ...');
    tx = await transcribe(dir, videoRel, { language: language.split('-')[0], model: args.model || (language.startsWith('en') ? null : lang.whisperModel), engine: args.engine });
  }

  const pj = {
    version: 1, title, slug: path.basename(dir), template: 'overlay', type: 'captions', typeLabel: 'Captions on a video',
    aspect, width: W, height: H, fps: Math.min(60, Math.max(24, Math.round(p.fps || 30))), duration: round(p.duration, 3),
    language, languageName: lang.name, languages: [language],
    source: { file: videoRel, original: src, width: p.width, height: p.height, hasAudio: Boolean(p.hasAudio) },
    look: { accent: look.accent, fontBody: look.fontBody },
    media: { logo: logoRel },
    captions: { enabled: true, wordsPerGroup: Number(args.words) || 3, maxPause: 0.6, transcript: 'transcript.json', engine: tx.engine },
    createdAt: new Date().toISOString(),
  };
  writeJson(path.join(dir, 'project.json'), pj);
  const built = buildOverlay(dir);
  const result = { ...built, transcript: path.join(dir, 'transcript.json'), engine: tx.engine, words: tx.words, warnings: [...warnings, ...built.warnings],
    next: [`Read ${path.join(dir, 'transcript.json')} and fix misheard words (brand names, numbers), then: studio.mjs caption "${dir}"`, `studio.mjs check "${dir}"`, `studio.mjs render "${dir}"`] };
  printResult(result, args.json, (x) => [
    `Caption project: ${x.dir}`,
    `  ${x.size} · ${x.duration}s · ${x.captions} caption groups (${x.engine})`,
    ...x.warnings.map((w) => `  ! ${w}`),
    'Next:', ...x.next.map((n) => `  ${n}`),
  ].join('\n'));
}
