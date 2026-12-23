import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  setAttr, patchTag, replaceBlock, removeSceneBlock, sceneIdsInHtml, sceneBlock, syncScenes, resolveLook,
  summarizeCheck, relevantFindings, parseJsonLoose, captionsHtml,
} from '../skills/video-studio/scripts/lib/project.mjs';
import { overlaySize, overlayIndexHtml } from '../skills/video-studio/scripts/lib/edit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AD = fs.readFileSync(path.join(ROOT, 'skills/video-studio/templates/ad/index.html'), 'utf8');

test('setAttr and patchTag change attributes without touching the rest', () => {
  assert.equal(setAttr('<div id="a" class="x">', 'data-start', 2), '<div id="a" class="x" data-start="2">');
  assert.equal(setAttr('<div id="a" data-start="1">', 'data-start', 3.5), '<div id="a" data-start="3.5">');
  const r = patchTag('<p>x</p><section id="s-hook" class="scene clip" data-start="0" data-duration="4">', 's-hook', { 'data-duration': 2.5 });
  assert.ok(r.found);
  assert.match(r.html, /id="s-hook"[^>]*data-duration="2.5"/);
});

test('replaceBlock fills HTML and CSS markers', () => {
  const html = '<style>/* vs:size */width: 1px;/* /vs:size */</style><!-- vs:audio -->old<!-- /vs:audio -->';
  let r = replaceBlock(html, 'size', 'width: 1080px;', { css: true });
  assert.ok(r.html.includes('/* vs:size */width: 1080px;/* /vs:size */'));
  r = replaceBlock(r.html, 'audio', '<audio></audio>');
  assert.ok(r.html.includes('<!-- vs:audio --><audio></audio><!-- /vs:audio -->'));
  assert.equal(replaceBlock(html, 'missing', 'x').found, false);
});

test('ad template: scene blocks can be removed and restored in project order', () => {
  const all = sceneIdsInHtml(AD);
  assert.deepEqual(all, ['hook', 'value', 'proof', 'offer', 'cta']);
  let html = removeSceneBlock(removeSceneBlock(AD, 'proof'), 'offer');
  assert.deepEqual(sceneIdsInHtml(html), ['hook', 'value', 'cta']);
  const r = syncScenes(html, ['hook', 'value', 'offer', 'cta'], AD);
  assert.deepEqual(r.restored, ['offer']);
  assert.deepEqual(sceneIdsInHtml(r.html), ['hook', 'value', 'offer', 'cta']);
  const r2 = syncScenes(r.html, ['hook', 'cta', 'nope'], AD);
  assert.deepEqual(r2.removed, ['value', 'offer']);
  assert.deepEqual(r2.missing, ['nope']);
  assert.ok(sceneBlock(AD, 'cta').includes('id="s-cta"'));
});

test('resolveLook applies brand colours and keeps text readable', () => {
  const look = resolveLook('brand', { colors: ['#FF5A1F'] });
  assert.equal(look.accent.toUpperCase(), '#FF5A1F');
  for (const k of ['bg', 'ink', 'accentInk', 'fontDisplay', 'fontBody']) assert.ok(look[k], `look.${k}`);
  const lux = resolveLook('luxury');
  assert.equal(lux.fontDisplay, 'Playfair Display');
});

test('summarizeCheck parses hyperframes check JSON, even with log noise around it', () => {
  const report = {
    ok: false,
    lint: { ok: false, errorCount: 1, warningCount: 1, findings: [
      { code: 'nested_structure_needs_subcomposition', severity: 'warning', message: 'nested', fixHint: 'split' },
      { code: 'gsap_non_transform_motion', severity: 'error', message: 'letterSpacing', fixHint: 'use transforms', time: 0 }] },
    craft: { ok: true, errorCount: 0, warningCount: 1, findings: [{ code: 'dead_stretch', severity: 'warning', message: 'still', time: 6.9 }] },
  };
  const s = summarizeCheck(`noise\n${JSON.stringify(report)}\n`, 'stderr text');
  assert.equal(s.parsed, true);
  assert.equal(s.errors, 1);
  assert.equal(s.warnings, 2);
  assert.equal(s.findings[0].code, 'gsap_non_transform_motion');
  assert.equal(s.findings[0].fix, 'use transforms');
  assert.equal(s.sections.craft.warnings, 1);
  const bad = summarizeCheck('not json at all', 'Error: something failed');
  assert.equal(bad.parsed, false);
  const cut = summarizeCheck('{"layout":{"errorCount":0,', '');
  assert.equal(cut.errors, 1, 'an answer that was cut off is never a pass');
  assert.equal(cut.findings[0].code, 'check_not_finished');
  assert.equal(bad.errors, 1);
  assert.deepEqual(parseJsonLoose('x {"a":1} y'), { a: 1 });
});

test('a very long word in the captions gets smaller letters, others do not', () => {
  const at = (aspect, W, H, text) => captionsHtml({ groups: [{ start: 0, end: 1, words: [{ text, start: 0, end: 1 }] }], W, H, aspect, font: 'Inter', accent: '#FFD400' }).match(/class="cap-inner" id="cap-0-in"(?: style="font-size: (\d+)px")?/)[1];
  assert.equal(at('9:16', 1080, 1920, 'Qualität'), undefined);
  const small = Number(at('9:16', 1080, 1920, 'Geschwindigkeitsbegrenzung')); assert.ok(small > 36 && small < 56, String(small));
  assert.ok(Number(at('9:16', 1080, 1920, 'GESCHWINDIGKEITSBEGRENZUNG')) < small);
  assert.equal(at('16:9', 1920, 1080, 'Geschwindigkeitsbegrenzung'), undefined, 'a wide frame has room');
});

test('captionsHtml makes timed, word-highlight caption clips', () => {
  const html = captionsHtml({ groups: [{ start: 0.2, end: 1, words: [{ text: 'Tap', start: 0.2, end: 0.5 }, { text: '<Shop>', start: 0.5, end: 1 }] }],
    W: 1080, H: 1920, aspect: '9:16', rtl: false, font: '"Inter", sans-serif', accent: '#FF5A1F' });
  assert.match(html, /class="cap clip" data-start="0.2" data-duration="0.8"/);
  assert.ok(html.includes('&lt;Shop&gt;'));
  assert.ok(html.includes('#FF5A1F'));
});

test('overlay: size caps the long side, video audio flags follow the source', () => {
  assert.deepEqual(overlaySize(2160, 3840), { W: 1080, H: 1920 });
  assert.deepEqual(overlaySize(1280, 720), { W: 1280, H: 720 });
  const withSound = overlayIndexHtml({ W: 1080, H: 1920, duration: 12.5, video: 'assets/video/a.mp4', logo: 'assets/brand/logo.png' });
  assert.match(withSound, /data-has-audio="true"/);
  assert.match(withSound, /id="logo-bug"/);
  assert.match(withSound, /window.__timelines\["main"\]/);
  const silent = overlayIndexHtml({ W: 1920, H: 1080, duration: 5, video: 'a.mp4', hasAudio: false, captions: false });
  assert.match(silent, /<video[^>]* muted /);
  assert.ok(!silent.includes('compositions/captions.html'));
});

test('the check report leaves out what does not concern this video, never an error', () => {
  const zone = (apps, severity = 'warning') => ({ code: 'outside_safe_zone', severity, message: `<h1> "Made for TikTok" is outside the safe area: ${apps}.` });
  const s = summarizeCheck(JSON.stringify({ layout: { errorCount: 1, warningCount: 4, findings: [
    zone('TikTok (right edge)'), zone('TikTok (right edge), Reels (bottom edge)'), { code: 'audio_none', severity: 'info', message: 'no sound' },
    { code: 'timeline_track_too_dense', severity: 'warning', message: 'x' }, { code: 'nested_structure_needs_subcomposition', severity: 'error', message: 'real' },
  ] } }));
  const r = relevantFindings(s, { template: 'ad', platforms: ['reels'] });
  assert.deepEqual(r.findings.map((f) => f.code), ['nested_structure_needs_subcomposition', 'outside_safe_zone']);
  assert.equal(r.errors, 1);
  assert.equal(r.warnings, 2);
  assert.equal(r.hidden.count, 3);
  assert.equal(relevantFindings(s, { template: 'ad', platforms: ['tiktok'] }).findings.length, 3);
  assert.equal(relevantFindings(s, null).findings.length, 5, 'a page we did not build is reported in full');
});

test('contrast is only reported for text that has arrived', () => {
  const low = (at, ratio) => ({ section: 'contrast', severity: 'warning', code: 'contrast_aa_failure', message: `Contrast is ${ratio}:1; WCAG AA requires 3:1.`, at });
  const s = { parsed: true, errors: 0, warnings: 3, findings: [low(6.92, 1), low(6.9, 2.4), low(8.5, 1)] };
  const r = relevantFindings(s, { template: 'ad', platforms: ['reels'] }, [0, 2.21, 6.77]);
  assert.deepEqual(r.findings.map((f) => f.at), [6.9, 8.5]);
  assert.equal(r.warnings, 2);
});
