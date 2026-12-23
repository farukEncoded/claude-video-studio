import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, canUseProxy, deepMerge, getPath, proxyEnv, restart, setPath, unsetPath, parseValue, slugify, versionAtLeast, escapeHtml } from '../skills/video-studio/scripts/lib/util.mjs';
import { parseDotenv, updateDotenv, keyNameFromId, maskKey } from '../skills/video-studio/scripts/lib/env.mjs';
import { parseFontCss } from '../skills/video-studio/scripts/lib/fonts.mjs';

test('parseArgs: positionals, booleans, arrays, --no-x, values that look negative', () => {
  const a = parseArgs(['new', 'My ad', '--type', 'ad', '--platform', 'reels,feed', '--platform', 'youtube', '--json',
    '--no-fonts', '--threshold', '-35', '--per-line', '--length=20'], { booleans: ['json', 'fonts', 'per-line'], arrays: ['platform'] });
  assert.deepEqual(a._, ['new', 'My ad']);
  assert.equal(a.type, 'ad');
  assert.deepEqual(a.platform, ['reels', 'feed', 'youtube']);
  assert.equal(a.json, true);
  assert.equal(a.fonts, false);
  assert.equal(a.threshold, '-35');
  assert.equal(a.perLine, true);
  assert.equal(a.length, '20');
});

test('a company proxy is used where Node.js can, and never for this computer itself', () => {
  assert.equal(canUseProxy('22.15.0'), false); assert.equal(canUseProxy('22.21.0'), true); assert.equal(canUseProxy('23.9.0'), false); assert.equal(canUseProxy('24.4.1'), false, 'only for fetch, and HyperFrames uses more'); assert.equal(canUseProxy('24.5.0'), true); assert.equal(canUseProxy('25.0.0'), true);
  assert.equal(proxyEnv({}, '24.9.0'), null); assert.equal(proxyEnv({ HTTPS_PROXY: 'http://p:1' }, '22.15.0'), null);
  const e = proxyEnv({ HTTPS_PROXY: 'http://p:1', NO_PROXY: 'intern' }, '24.9.0'); assert.equal(e.NODE_USE_ENV_PROXY, '1'); assert.equal(e.NO_PROXY, 'intern,localhost,127.0.0.1,::1'); assert.equal(proxyEnv(e, '24.9.0'), null);
});

test('a Node.js that is too old hands over to a newer one, if there is one', () => {
  const proxy = { HTTPS_PROXY: 'http://p:1' }; const here = process.execPath; const mine = process.versions.node; const nodes = ['/not/there', here];
  assert.equal(restart({}, '22.15.0', nodes), null); assert.equal(restart({}, '20.1.0', []), null); assert.equal(restart(proxy, '22.15.0', []), null);
  assert.deepEqual([restart(proxy, '24.9.0', []).node, restart(proxy, '24.9.0', []).env.NODE_USE_ENV_PROXY], [here, '1']);
  assert.equal(restart({}, '20.1.0', nodes), null, 'the same program again would help nobody');
  if (canUseProxy(mine)) assert.equal(restart(proxy, '22.15.0', nodes).env.NODE_USE_ENV_PROXY, '1'); else assert.equal(restart(proxy, '22.15.0', nodes), null);
});

test('deepMerge merges objects, replaces arrays, drops $ keys', () => {
  const m = deepMerge({ a: 1, voice: { gender: 'female', tone: 'warm' }, list: [1, 2], $comment: 'x' }, { voice: { gender: 'male' }, list: [3] });
  assert.deepEqual(m, { a: 1, voice: { gender: 'male', tone: 'warm' }, list: [3] });
});

test('dotted paths and value parsing', () => {
  const o = {};
  setPath(o, 'brand.colors', ['#FF5A1F']);
  setPath(o, 'voice.gender', 'male');
  assert.deepEqual(getPath(o, 'brand.colors'), ['#FF5A1F']);
  unsetPath(o, 'voice.gender');
  assert.equal(getPath(o, 'voice.gender'), undefined);
  assert.deepEqual(parseValue('["a","b"]'), ['a', 'b']);
  assert.equal(parseValue('20'), 20);
  assert.equal(parseValue('true'), true);
  assert.equal(parseValue('es'), 'es');
});

test('slugify, versions, html escaping', () => {
  assert.equal(slugify('Sunny & Co — Summer Sale!'), 'sunny-co-summer-sale');
  assert.equal(slugify('Café Crème'), 'cafe-creme');
  assert.equal(slugify('বাংলা'), 'video');
  assert.ok(versionAtLeast('22.15.0', '22.0.0'));
  assert.ok(!versionAtLeast('20.11.1', '22.0.0'));
  assert.equal(escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});

test('dotenv parse and update keep comments and quote values safely', () => {
  const text = '# keys\nGEMINI_API_KEY=abc123\nexport OTHER="x y" # note\nBROKEN LINE\n';
  assert.deepEqual(parseDotenv(text), { GEMINI_API_KEY: 'abc123', OTHER: 'x y' });
  const next = updateDotenv(text, { GEMINI_API_KEY: null, ELEVENLABS_API_KEY: 'k#1' });
  assert.ok(next.startsWith('# keys\n'));
  assert.ok(!next.includes('GEMINI_API_KEY'));
  assert.ok(next.includes('ELEVENLABS_API_KEY="k#1"'));
  assert.equal(parseDotenv(next).ELEVENLABS_API_KEY, 'k#1');
});

test('key ids map to env names and masking never shows the value', () => {
  assert.equal(keyNameFromId('gemini'), 'GEMINI_API_KEY');
  assert.equal(keyNameFromId('elevenlabs'), 'ELEVENLABS_API_KEY');
  assert.equal(keyNameFromId('GOOGLE_API_KEY'), 'GEMINI_API_KEY');
  const masked = maskKey('secret-value-123');
  assert.ok(!masked.includes('secret'));
});

test('parseFontCss reads Google css2 @font-face blocks', () => {
  const css = `/* bengali */
@font-face {
  font-family: 'Hind Siliguri';
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/hindsiliguri/v1/abc.woff2) format('woff2');
  unicode-range: U+0951-0952, U+0964-0965;
}
/* latin */
@font-face {
  font-family: 'Hind Siliguri';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/hindsiliguri/v1/def.woff2) format('woff2');
}`;
  const f = parseFontCss(css);
  assert.equal(f.length, 2);
  assert.deepEqual([f[0].subset, f[0].family, f[0].weight, f[0].format], ['bengali', 'Hind Siliguri', '700', 'woff2']);
  assert.match(f[0].url, /abc\.woff2$/);
  assert.equal(f[1].unicodeRange, null);
});
