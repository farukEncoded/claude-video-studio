// API key flow. The key is typed into a separate local terminal window with hidden input, so it never passes
// through the chat. The agent runs `keys set <NAME> --wait` and gets back only "saved/valid".
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { IS_WIN, IS_MAC, STUDIO_JS, which, printResult, say, studioHome, readJson, writeJson, UserError } from './util.mjs';
import { KEY_SPECS, keyNameFromId, getKey, keyStatus, writeEnvValues, envFilePath } from './env.mjs';
import { clearDoctorCache } from './doctor.mjs';
import { whyNot } from './net.mjs';

const statusFile = (name) => path.join(studioHome(), `.key-${name}.status.json`);

/** Live check with the cheapest read-only call each provider has. Never logs the key. */
export async function checkKey(name, value) {
  const v = value ?? getKey(name).value;
  if (!v) return { name, valid: false, reason: 'not set' };
  const [url, headers] = {
    GEMINI_API_KEY: ['https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { 'x-goog-api-key': v }],
    ELEVENLABS_API_KEY: ['https://api.elevenlabs.io/v1/models', { 'xi-api-key': v }],
  }[name] || [];
  if (!url) return { name, valid: null, reason: 'no online check for this key' };
  try {
    const res = await fetch(url, { headers });
    if (res.ok) return { name, valid: true };
    let reason = `HTTP ${res.status}`;
    try { const j = await res.json(); reason += `: ${j.error?.message || j.detail?.message || j.detail?.status || JSON.stringify(j).slice(0, 160)}`; } catch { /* no body */ }
    return { name, valid: res.status === 429 ? true : false, reason };
  } catch (e) {
    const w = whyNot(url, e);
    return { name, valid: null, reason: `could not be checked: ${w.why}`, fix: w.fix };
  }
}

function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) return reject(new Error('not a terminal'));
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    let inEsc = false;
    const cleanup = () => { stdin.removeListener('data', onData); stdin.setRawMode(false); stdin.pause(); };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (inEsc) { if (/[A-Za-z~]/.test(ch)) inEsc = false; continue; }
        if (ch === '\u001b') { inEsc = true; continue; }
        if (ch === '\r' || ch === '\n') { cleanup(); process.stdout.write('\n'); return resolve(value.trim()); }
        if (ch === '\u0003') { cleanup(); process.stdout.write('\n'); return reject(new Error('cancelled')); }
        if (ch === '\u007f' || ch === '\b') { if (value.length) { value = value.slice(0, -1); process.stdout.write('\b \b'); } continue; }
        if (ch < ' ') continue;
        value += ch;
        process.stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function readStdinAll() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8').trim();
}

/** Runs inside the separate window: hidden prompt, save, check, report. */
async function setHere(name) {
  const spec = KEY_SPECS[name];
  const write = (s) => process.stdout.write(s + '\n');
  write(`\n  Video Studio - ${spec.label} API key\n`);
  write(`  Unlocks: ${spec.unlocks}`);
  write(`  Get one: ${spec.getUrl}`);
  write(`  ${spec.steps}\n`);
  write(`  Paste the key below (Ctrl+V or right-click) and press Enter. It shows as ***.`);
  write(`  It is saved only on this computer: ${envFilePath()}\n`);
  for (let attempt = 1; attempt <= 3; attempt++) {
    let value;
    try { value = await promptHidden('  Key: '); }
    catch { writeJson(statusFile(name), { status: 'cancelled', at: Date.now() }); write('  Cancelled.'); await sleep(1500); return; }
    if (!value) { write('  Nothing pasted. Try again (Ctrl+C to cancel).'); continue; }
    write('  Checking the key...');
    const c = await checkKey(name, value);
    if (c.valid === false) { write(`  That key was rejected (${c.reason}). Try again or press Ctrl+C.`); continue; }
    writeEnvValues({ [name]: value });
    clearDoctorCache();
    writeJson(statusFile(name), { status: 'saved', valid: c.valid, reason: c.reason || null, at: Date.now() });
    write(c.valid ? '  Saved and working. You can close this window and go back to Claude.' : `  Saved (could not verify online: ${c.reason}).`);
    await sleep(2500);
    return;
  }
  writeJson(statusFile(name), { status: 'failed', at: Date.now() });
  write('  Not saved. Close this window and ask Claude to try again.');
  await sleep(4000);
}

function shQuote(s) { return `'${String(s).replace(/'/g, `'\\''`)}'`; }

/** Open a new terminal window that runs `studio.mjs keys set <name> --here`. */
function openKeyWindow(name) {
  const node = process.execPath;
  if (IS_WIN) {
    const q = (s) => `"${s}"`;
    const line = `/d /s /c "start "Video Studio - API key" ${q(node)} ${q(STUDIO_JS)} keys set ${name} --here"`;
    const child = spawn('cmd.exe', [line], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    return 'window';
  }
  const cmd = `${shQuote(node)} ${shQuote(STUDIO_JS)} keys set ${name} --here`;
  if (IS_MAC) {
    const as = cmd.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const child = spawn('osascript', ['-e', 'tell application "Terminal" to activate', '-e', `tell application "Terminal" to do script "${as}; exit"`], { detached: true, stdio: 'ignore' });
    child.unref();
    return 'window';
  }
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return null;
  const terms = [
    ['x-terminal-emulator', ['-e', 'sh', '-c', cmd]],
    ['gnome-terminal', ['--', 'sh', '-c', cmd]],
    ['konsole', ['-e', 'sh', '-c', cmd]],
    ['xfce4-terminal', ['-x', 'sh', '-c', cmd]],
    ['kitty', ['sh', '-c', cmd]],
    ['alacritty', ['-e', 'sh', '-c', cmd]],
    ['xterm', ['-e', 'sh', '-c', cmd]],
  ];
  for (const [bin, a] of terms) {
    if (which(bin)) { const c = spawn(bin, a, { detached: true, stdio: 'ignore' }); c.unref(); return 'window'; }
  }
  return null;
}

export async function cmdKeys(args) {
  const [sub = 'status', id] = args._;
  if (sub === 'status' || sub === 'list') {
    const s = keyStatus();
    return printResult({ file: envFilePath(), keys: s }, args.json, (r) => [
      `Keys file: ${r.file}`,
      ...r.keys.map((k) => `  ${k.set ? '[set]    ' : '[not set]'} ${k.name.padEnd(20)} ${k.set ? `(${k.source})` : `get it at ${k.getUrl}`}\n            unlocks: ${k.unlocks}`),
    ].join('\n'));
  }
  if (sub === 'path') return printResult({ file: envFilePath() }, args.json, (r) => r.file);

  const name = keyNameFromId(id);
  if (!name) throw new UserError(`Unknown key "${id || ''}".`, `Known keys: ${Object.keys(KEY_SPECS).join(', ')} (or: ${Object.values(KEY_SPECS).map((s) => s.id).join(', ')})`);

  if (sub === 'check') {
    const r = await checkKey(name);
    printResult(r, args.json, (x) => x.valid ? `${name}: valid` : x.valid === null ? `${name}: could not verify (${x.reason})` : `${name}: NOT valid (${x.reason})`);
    if (r.valid === false) process.exitCode = 3;
    return;
  }
  if (sub === 'unset' || sub === 'remove') {
    writeEnvValues({ [name]: null });
    clearDoctorCache();
    return printResult({ ok: true, removed: name, note: getKey(name).value ? 'still set in your environment or a project .env' : null }, args.json);
  }
  if (sub !== 'set') throw new UserError(`Unknown keys command "${sub}".`, 'Use: keys status | set <name> [--wait 300] | check <name> | unset <name> | path');

  if (args.here) return setHere(name);
  if (args.stdin) {
    const value = await readStdinAll();
    if (!value) throw new UserError('No key on stdin.');
    const c = await checkKey(name, value);
    if (c.valid === false && !args.force) throw new UserError(`The key was rejected (${c.reason}). Nothing saved.`, 'Check the key, or pass --force to save anyway.');
    writeEnvValues({ [name]: value });
    clearDoctorCache();
    return printResult({ ok: true, name, valid: c.valid, file: envFilePath() }, args.json, (r) => `Saved ${r.name} (${r.valid ? 'valid' : 'not verified'}) in ${r.file}`);
  }
  if (process.stdin.isTTY && process.stdout.isTTY && !args.window) return setHere(name);

  try { fs.unlinkSync(statusFile(name)); } catch { /* none */ }
  const opened = openKeyWindow(name);
  const spec = KEY_SPECS[name];
  if (!opened) {
    return printResult({ ok: false, opened: false, name, getUrl: spec.getUrl,
      manual: [`Run this in your own terminal: node "${STUDIO_JS}" keys set ${name}`, `or add a line ${name}=... to ${envFilePath()}`] }, args.json);
  }
  const waitSec = args.wait === undefined ? 0 : Number(args.wait === true ? 300 : args.wait);
  if (!waitSec) {
    return printResult({ ok: true, opened: true, name, getUrl: spec.getUrl, next: `Ask the person to paste the key into the window, then run: keys check ${spec.id}` }, args.json,
      (r) => `Opened a window to enter ${r.name}. Get a key at ${r.getUrl}`);
  }
  say(`Opened a window for ${name}. Waiting up to ${waitSec}s for the key...`);
  const start = Date.now();
  while (Date.now() - start < waitSec * 1000) {
    await sleep(1000);
    const st = readJson(statusFile(name), null);
    if (st && st.at >= start - 1000) {
      try { fs.unlinkSync(statusFile(name)); } catch { /* ignore */ }
      return printResult({ ok: st.status === 'saved', name, status: st.status, valid: st.valid ?? null, reason: st.reason || null }, args.json,
        (r) => r.ok ? `${r.name} saved${r.valid ? ' and verified' : ''}.` : `${r.name}: ${r.status}.`);
    }
  }
  return printResult({ ok: false, name, status: 'timeout', note: 'No key entered yet. The window may still be open; run keys check later.' }, args.json);
}
