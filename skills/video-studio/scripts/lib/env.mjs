// API keys: where they live, how they are read. Values are never printed.
import fs from 'node:fs';
import path from 'node:path';
import { studioHome, writeText, IS_WIN } from './util.mjs';

/** Keys the studio knows about. `aliases` are read too (first set wins). */
export const KEY_SPECS = {
  GEMINI_API_KEY: {
    id: 'gemini',
    label: 'Google Gemini',
    aliases: ['GOOGLE_API_KEY'],
    unlocks: 'Natural AI voices in 25+ languages (Gemini TTS) and AI review of video frames. Free tier available.',
    getUrl: 'https://aistudio.google.com/apikey',
    steps: 'Sign in with a Google account -> "Create API key" -> copy it.',
  },
  ELEVENLABS_API_KEY: {
    id: 'elevenlabs',
    label: 'ElevenLabs',
    aliases: ['XI_API_KEY'],
    unlocks: 'Premium, very natural voices in 30+ languages with exact word timing. Free tier available.',
    getUrl: 'https://elevenlabs.io/app/settings/api-keys',
    steps: 'Sign in -> Developers / API keys -> "Create API key" (Text to Speech + Voices read access) -> copy it.',
  },
};

export function keyNameFromId(idOrName) {
  if (!idOrName) return null;
  const up = String(idOrName).toUpperCase();
  if (KEY_SPECS[up]) return up;
  for (const [name, spec] of Object.entries(KEY_SPECS)) {
    if (spec.id === String(idOrName).toLowerCase() || spec.aliases.includes(up)) return name;
  }
  return null;
}

export function envFilePath() { return path.join(studioHome(), '.env'); }

/** Parse dotenv text into an object. Supports quotes, `export`, comments. */
export function parseDotenv(text) {
  const out = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    const q = v.match(/^(["'])(.*)\1\s*(?:#.*)?$/);
    if (q) v = q[1] === '"' ? q[2].replace(/\\"/g, '"') : q[2];
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

/** Update or add keys in dotenv text, keeping other lines and comments. A null value removes the key. */
export function updateDotenv(text, updates) {
  const lines = String(text || '').split(/\r?\n/);
  const seen = new Set();
  const result = [];
  for (const line of lines) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m && Object.prototype.hasOwnProperty.call(updates, m[1])) {
      seen.add(m[1]);
      if (updates[m[1]] !== null) result.push(`${m[1]}=${quote(updates[m[1]])}`);
      continue;
    }
    result.push(line);
  }
  while (result.length && result[result.length - 1].trim() === '') result.pop();
  for (const [k, v] of Object.entries(updates)) {
    if (!seen.has(k) && v !== null) result.push(`${k}=${quote(v)}`);
  }
  return result.join('\n') + '\n';
}

function quote(v) { return /[\s#"']/.test(v) ? `"${String(v).replace(/"/g, '\\"')}"` : String(v); }

export function readEnvFile() {
  try { return parseDotenv(fs.readFileSync(envFilePath(), 'utf8')); } catch { return {}; }
}

export function writeEnvValues(updates) {
  const file = envFilePath();
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { text = '# Video Studio API keys. Keep this file private. Never commit it.\n'; }
  writeText(file, updateDotenv(text, updates), 0o600);
  if (!IS_WIN) { try { fs.chmodSync(file, 0o600); } catch { /* ignore */ } }
  return file;
}

/** Project .env in the current folder is also read, after the process env and before the studio file. */
function readCwdEnv() {
  try { return parseDotenv(fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8')); } catch { return {}; }
}

/** Resolve a key's value and where it came from. Never log the value. */
export function getKey(name) {
  const spec = KEY_SPECS[name];
  const names = [name, ...(spec ? spec.aliases : [])];
  for (const n of names) if (process.env[n]) return { value: process.env[n].trim(), source: `environment (${n})` };
  const cwd = readCwdEnv();
  for (const n of names) if (cwd[n]) return { value: cwd[n].trim(), source: `.env in ${process.cwd()}` };
  const file = readEnvFile();
  for (const n of names) if (file[n]) return { value: file[n].trim(), source: envFilePath() };
  return { value: null, source: null };
}

export function keyStatus() {
  return Object.entries(KEY_SPECS).map(([name, spec]) => {
    const { value, source } = getKey(name);
    return { name, id: spec.id, label: spec.label, set: Boolean(value), source, unlocks: spec.unlocks, getUrl: spec.getUrl };
  });
}

/** Mask for display: only shape, never content. */
export function maskKey(v) { return v ? `${'•'.repeat(6)} (${v.length} chars)` : '(not set)'; }
