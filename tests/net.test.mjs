// What people read when an address does not answer, and what changes in a cloud session. Nothing here goes online.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inRepository, noAnswer, passing, whyNot } from '../skills/video-studio/scripts/lib/net.mjs';
import { effectiveDefaults } from '../skills/video-studio/scripts/lib/config.mjs';
import { canUseProxy, dropFolder } from '../skills/video-studio/scripts/lib/util.mjs';
import { rendersWith } from '../skills/video-studio/scripts/lib/tools.mjs';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'video-studio', 'scripts', 'studio.mjs');
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-net-')));
test.after(() => dropFolder(TMP, { patience: 8000 }));

test('any Chrome will do for checks, but rendering needs the small one or one that setup chose', () => {
  const chrome = '/usr/bin/google-chrome'; const always = process.platform === 'linux' && process.arch === 'arm64';
  assert.equal(rendersWith('/x/chrome-headless-shell', {}), true); assert.equal(rendersWith('/x/chrome-headless-shell.exe', {}), true);
  assert.equal(rendersWith(chrome, {}), always); assert.equal(rendersWith(chrome, { HYPERFRAMES_BROWSER_PATH: chrome }), true);
});

const failed = (cause) => Object.assign(new TypeError('fetch failed'), { cause });
const refused = failed(Object.assign(new Error('Request was cancelled.'), { cause: Object.assign(new Error('Proxy response (403) !== 200 when HTTP Tunneling'), { name: 'AbortError' }) }));
const PROXY = { HTTPS_PROXY: 'http://me:secret@proxy:3128', NODE_USE_ENV_PROXY: '1' };

test('a blocked address is called blocked, with the way to allow it', () => {
  const company = whyNot('https://incompetech.com/music?x=1', refused, { env: PROXY });
  assert.equal(company.blocked, true); assert.equal(company.why, 'the network settings here do not allow incompetech.com'); assert.match(company.fix, /looks after this network can allow incompetech\.com/);
  const cloud = whyNot('https://incompetech.com/', 'net::ERR_TUNNEL_CONNECTION_FAILED', { env: { ...PROXY, CLAUDE_CODE_REMOTE: 'true' } });
  assert.equal(cloud.blocked, true); assert.match(cloud.fix, /Edit environment.*Network access.*Allowed domains/);
  assert.ok(![company, cloud].some((x) => /secret|3128/.test(JSON.stringify(x))), 'the address of a proxy may hold a password');
});

test('other reasons in plain words', () => {
  const why = (e, o) => whyNot('https://shop.example/x', e, { env: {}, ...o }).why;
  assert.match(why(failed({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND shop.example' })), /shop\.example was not found/);
  assert.match(why('net::ERR_NAME_NOT_RESOLVED'), /was not found/);
  assert.match(why(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), /did not answer in time/);
  assert.match(why(failed({ code: 'UND_ERR_CONNECT_TIMEOUT' })), /did not answer in time/);
  assert.match(why(failed({ code: 'ECONNRESET' })), /was cut/);
  assert.match(why(failed({ code: 'CERT_HAS_EXPIRED' })), /has expired/); assert.match(why('net::ERR_CERT_DATE_INVALID'), /has expired/);
  assert.match(whyNot('https://shop.example', failed({ code: 'SELF_SIGNED_CERT_IN_CHAIN' }), { env: {} }).fix, /NODE_USE_SYSTEM_CA=1/);
  assert.match(whyNot('http://localhost:3000/', 'net::ERR_CONNECTION_REFUSED', { env: {} }).fix, /server on this computer/);
  assert.match(why(failed({ code: 'ETIMEDOUT' }), { env: { HTTPS_PROXY: 'http://p:1' }, node: '22.15.0' }), /has a proxy, and this Node\.js \(22\.15\.0\) is too old/);
  assert.match(why(failed({ code: 'ECONNREFUSED' }), { env: PROXY, node: '24.1.0' }), /proxy of this network does not answer/);
  assert.equal(why(new Error('HTTP 404')), 'HTTP 404');
});

test('the list of addresses is only named where it helps', () => {
  const blocked = noAnswer('Download failed', 'https://a.example/f.mp3', refused, 'Or pick another one.', 'All addresses: guide.md.');
  assert.equal(blocked.message, 'Download failed: the network settings here do not allow a.example.'); assert.match(blocked.fix, /All addresses: guide\.md\. Or pick another one\.$/);
  assert.doesNotMatch(noAnswer('Download failed', 'https://a.example/', failed({ code: 'ENOTFOUND' }), 'Or pick another one.', 'All addresses: guide.md.').fix, /All addresses/);
});

test('only passing troubles are looked at again', () => {
  for (const t of ['Failed to load a.wav: net::ERR_NO_BUFFER_SPACE', 'net::ERR_CONNECTION_RESET', 'net::ERR_NETWORK_CHANGED']) assert.equal(passing(t), true, t);
  for (const t of ['net::ERR_FILE_NOT_FOUND', 'net::ERR_CONNECTION_REFUSED', 'HTTP 404', undefined]) assert.equal(passing(t), false, String(t));
});

test('in the cloud, new projects go into the repository, unless the person chose a folder', () => {
  const before = { home: process.env.VIDEO_STUDIO_HOME, cloud: process.env.CLAUDE_CODE_REMOTE, cwd: process.cwd() };
  const repo = path.join(TMP, 'repo'); fs.mkdirSync(path.join(repo, '.git'), { recursive: true }); fs.mkdirSync(path.join(repo, 'a', 'b'), { recursive: true });
  assert.equal(inRepository('new', path.join(repo, 'a', 'b')), path.join(repo, 'new'));
  try {
    process.env.VIDEO_STUDIO_HOME = path.join(TMP, 'home'); process.chdir(path.join(repo, 'a')); delete process.env.CLAUDE_CODE_REMOTE;
    assert.equal(effectiveDefaults().outputDir, '~/Videos/video-studio');
    process.env.CLAUDE_CODE_REMOTE = 'true'; assert.equal(fs.realpathSync(path.dirname(effectiveDefaults().outputDir)), repo); assert.equal(path.basename(effectiveDefaults().outputDir), 'videos');
    fs.mkdirSync(path.join(TMP, 'home'), { recursive: true }); fs.writeFileSync(path.join(TMP, 'home', 'config.json'), '{"defaults":{"outputDir":"/work"}}'); assert.equal(effectiveDefaults().outputDir, '/work');
  } finally { process.chdir(before.cwd); for (const [k, v] of [['VIDEO_STUDIO_HOME', before.home], ['CLAUDE_CODE_REMOTE', before.cloud]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

test('a website that could not be read is an error, not an empty success', async () => {
  const web = http.createServer((q, r) => { r.writeHead(q.url === '/shop' ? 200 : 403, { 'Content-Type': 'text/html' }); r.end(q.url === '/shop' ? '<title>Bread shop</title><h1>Bread every day</h1>' : '<title>Just a moment...</title>'); }); await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${web.address().port}`; const read = (...a) => new Promise((done) => { const c = spawn(process.execPath, [CLI, 'context', ...a, '--out', path.join(TMP, 'ctx'), '--json'], { env: { ...process.env, VIDEO_STUDIO_HOME: path.join(TMP, 'home3') } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (status) => done({ status, ...JSON.parse(out) })); });
  try {
    const none = await read(`${at}/closed`); assert.equal(none.status, 1); assert.match(none.error, /refuses automatic visits \(HTTP 403\)/);
    const one = await read(`${at}/closed`, `${at}/shop`); assert.equal(one.status, 0); assert.deepEqual(one.websites.map((x) => x.title), ['Bread shop']); assert.match(one.warnings.join(), /closed was not read/); assert.ok(!/Just a moment/.test(fs.readFileSync(one.contextMd, 'utf8')));
  } finally { web.close(); web.closeAllConnections(); }
});

// The real thing: this Node.js behind a proxy that lets nothing through.
const NODE = process.env.STUDIO_TEST_NODE || process.execPath; const version = spawnSync(NODE, ['-p', 'process.versions.node'], { encoding: 'utf8' }).stdout.trim();
test('behind a proxy that allows nothing, the message says so', { skip: canUseProxy(version) ? false : `Node.js ${version} cannot use a proxy` }, async () => {
  const asked = []; const proxy = http.createServer((q, r) => { asked.push(q.url); r.writeHead(403); r.end(); }); proxy.on('connect', (q, s) => { asked.push(q.url); s.end('HTTP/1.1 403 Forbidden\r\n\r\n'); });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${proxy.address().port}`;
  try {
    const r = await new Promise((done) => { const c = spawn(NODE, [CLI, 'update', '--json'], { env: { ...process.env, VIDEO_STUDIO_HOME: path.join(TMP, 'home2'), HTTPS_PROXY: url, HTTP_PROXY: url, NODE_USE_ENV_PROXY: '', STUDIO_UPDATE_BASE: '', CLAUDE_CODE_REMOTE: 'true' } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', () => done(JSON.parse(out))); });
    assert.deepEqual(asked, ['raw.githubusercontent.com:443']); assert.match(r.error, /network settings here do not allow raw\.githubusercontent\.com/); assert.match(r.fix, /Allowed domains/);
  } finally { proxy.close(); }
});
