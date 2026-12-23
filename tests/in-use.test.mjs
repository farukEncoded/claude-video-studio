// A folder in which a program still works cannot be deleted on Windows. The skill waits a moment, and never loses finished work over it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { dropFolder, putInPlace, readJson, UserError, writeJson } from '../skills/video-studio/scripts/lib/util.mjs';

/** A folder with a file in it, and a program that works in it for `ms`. */
async function busy(ms) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'busy-')); fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  const child = spawn(process.execPath, ['-e', `process.stdout.write('in'); setTimeout(() => {}, ${ms});`], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((ok) => child.stdout.once('data', ok));
  return { dir, end: () => new Promise((ok) => { if (child.exitCode !== null) return ok(); child.once('exit', ok); child.kill(); }) };
}

test('a folder that is in use for a moment is taken away as soon as it is free', async () => {
  const { dir, end } = await busy(500);
  assert.equal(dropFolder(dir, { patience: 8000 }), true); assert.equal(fs.existsSync(dir), false); await end();
  assert.equal(dropFolder(dir), true, 'nothing there: nothing to do');
});

test('a folder that stays in use does not stop the work, unless new files must go there', async () => {
  const { dir, end } = await busy(20000);
  try {
    if (process.platform !== 'win32') return assert.equal(dropFolder(dir, { must: true }), true);      // other systems let go at once
    assert.equal(dropFolder(dir, { patience: 300 }), false);
    assert.throws(() => dropFolder(dir, { must: true, patience: 300 }), (e) => e instanceof UserError && /still in use/.test(e.message) && Boolean(e.fix));
  } finally { await end(); dropFolder(dir); }
});

test('a file that another program is reading is replaced as soon as it is free', { skip: process.platform !== 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'read-')); const file = path.join(dir, 'project.json'); writeJson(file, { now: 'old' });
  const reader = (ms) => new Promise((ok) => { const p = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file}', 'Open', 'Read', 'Read'); 'in'; Start-Sleep -Milliseconds ${ms}; $f.Close()`], { stdio: ['ignore', 'pipe', 'ignore'] }); p.stdout.once('data', () => ok(p)); });
  const short = await reader(500); writeJson(file, { now: 'new' }); assert.equal(readJson(file).now, 'new'); short.kill();
  const long = await reader(20000);
  try { fs.writeFileSync(`${file}.new`, '{}'); assert.throws(() => putInPlace(`${file}.new`, file, { patience: 300 }), (e) => e instanceof UserError && /could not be changed/.test(e.message)); assert.equal(readJson(file).now, 'new'); assert.deepEqual(fs.readdirSync(dir), ['project.json'], 'nothing half-written is left'); }
  finally { await new Promise((ok) => { long.once('exit', ok); long.kill(); }); dropFolder(dir); }
});
