// User config (~/.video-studio/config.json): defaults (the user's own preset), named presets, tool paths.
import path from 'node:path';
import { inCloud, inRepository } from './net.mjs';
import {
  studioHome, readJson, writeJson, deepMerge, getPath, setPath, unsetPath, parseValue,
  loadPreset, isPlainObject, UserError, printResult,
} from './util.mjs';

export function configPath() { return path.join(studioHome(), 'config.json'); }

export function readConfig() {
  const c = readJson(configPath(), {});
  return { version: 1, defaults: {}, presets: {}, tools: {}, ...c };
}

export function writeConfig(cfg) {
  cfg.updatedAt = new Date().toISOString();
  writeJson(configPath(), cfg);
}

/** Effective defaults: shipped presets/default.json <- user defaults <- named preset. */
export function effectiveDefaults(presetName) {
  const shipped = loadPreset('default');
  const cfg = readConfig();
  let eff = deepMerge(shipped, cfg.defaults || {});
  if (presetName) {
    const p = cfg.presets?.[presetName];
    if (!p) throw new UserError(`No preset named "${presetName}".`, `List them with: studio.mjs preset list`);
    eff = deepMerge(eff, p);
  }
  return inCloud() && eff.outputDir === shipped.outputDir ? { ...eff, outputDir: inRepository('videos') } : eff;
}

const ARRAY_KEYS = new Set(['platforms', 'languages', 'brand.colors']);
const ALIASES = { language: 'languages', lang: 'languages', platform: 'platforms', format: 'platforms', output: 'outputDir', 'output-dir': 'outputDir', dir: 'outputDir' };

/** Normalize a user-facing key ("language", "voice.provider") to a defaults path. */
export function normalizeKey(key) {
  let k = String(key).replace(/^defaults\./, '');
  const head = k.split('.')[0];
  if (ALIASES[head]) k = [ALIASES[head], ...k.split('.').slice(1)].join('.');
  return k;
}

export function coerce(key, raw) {
  if (ARRAY_KEYS.has(key) && typeof raw === 'string' && !raw.trim().startsWith('[')) {
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }
  const v = parseValue(raw);
  if (ARRAY_KEYS.has(key) && !Array.isArray(v)) return [v];
  return v;
}

export async function cmdConfig(args) {
  const [sub = 'show', key, ...rest] = args._;
  const cfg = readConfig();
  const shipped = loadPreset('default');
  switch (sub) {
    case 'show': {
      const eff = effectiveDefaults(args.preset);
      return printResult({ file: configPath(), defaults: eff, presets: Object.keys(cfg.presets || {}), tools: cfg.tools }, args.json, (r) =>
        `Defaults (${r.file}):\n${JSON.stringify(r.defaults, null, 2)}\nSaved presets: ${r.presets.join(', ') || '(none)'}`);
    }
    case 'path': return printResult({ file: configPath() }, args.json, (r) => r.file);
    case 'get': {
      if (!key) throw new UserError('Which key?', 'studio.mjs config get languages');
      const k = normalizeKey(key);
      const v = getPath(effectiveDefaults(args.preset), k);
      return printResult({ key: k, value: v }, args.json, (r) => JSON.stringify(r.value));
    }
    case 'set': {
      if (!key || rest.length === 0) throw new UserError('Usage: config set <key> <value>', 'studio.mjs config set languages en,es');
      const k = normalizeKey(key);
      const top = k.split('.')[0];
      const known = Object.prototype.hasOwnProperty.call(shipped, top);
      const value = coerce(k, rest.join(' '));
      cfg.defaults = cfg.defaults || {};
      setPath(cfg.defaults, k, value);
      writeConfig(cfg);
      return printResult({ ok: true, key: k, value, known, file: configPath() }, args.json, (r) =>
        `Saved default ${r.key} = ${JSON.stringify(r.value)}${r.known ? '' : '  (note: not a standard key; kept anyway)'}`);
    }
    case 'unset':
    case 'reset': {
      if (key) { unsetPath(cfg.defaults || {}, normalizeKey(key)); }
      else { cfg.defaults = {}; }
      writeConfig(cfg);
      return printResult({ ok: true, reset: key ? normalizeKey(key) : 'all' }, args.json, (r) => `Reset ${r.reset} to the shipped default.`);
    }
    case 'set-tool': {
      if (!key || !rest[0]) throw new UserError('Usage: config set-tool <ffmpeg|ffprobe|python|whisper|browser> <path>');
      cfg.tools = { ...(cfg.tools || {}), [key]: rest.join(' ') };
      writeConfig(cfg);
      return printResult({ ok: true, tool: key, path: cfg.tools[key] }, args.json);
    }
    default:
      throw new UserError(`Unknown config command "${sub}".`, 'Use: config show | get <key> | set <key> <value> | reset [key] | path');
  }
}

export async function cmdPreset(args) {
  const [sub = 'list', name, ...rest] = args._;
  const cfg = readConfig();
  cfg.presets = cfg.presets || {};
  switch (sub) {
    case 'list':
      return printResult({ presets: Object.entries(cfg.presets).map(([n, p]) => ({ name: n, summary: summarize(p) })) }, args.json, (r) =>
        r.presets.length ? r.presets.map((p) => `- ${p.name}: ${p.summary}`).join('\n') : 'No saved presets yet.');
    case 'show':
      if (!cfg.presets[name]) throw new UserError(`No preset named "${name}".`);
      return printResult({ name, preset: cfg.presets[name], effective: effectiveDefaults(name) }, args.json);
    case 'save': {
      if (!name) throw new UserError('Usage: preset save <name> [--from brief.json] [key=value ...]');
      let p = cfg.presets[name] || {};
      if (args.from) {
        const src = readJson(path.resolve(args.from));
        p = deepMerge(p, pickPresetFields(src.settings || src));
      }
      for (const kv of rest) {
        const i = kv.indexOf('=');
        if (i < 1) throw new UserError(`"${kv}" is not key=value.`);
        const k = normalizeKey(kv.slice(0, i));
        setPath(p, k, coerce(k, kv.slice(i + 1)));
      }
      cfg.presets[name] = p;
      writeConfig(cfg);
      return printResult({ ok: true, name, preset: p }, args.json, () => `Saved preset "${name}": ${summarize(p)}`);
    }
    case 'use': {
      if (!cfg.presets[name]) throw new UserError(`No preset named "${name}".`);
      cfg.defaults = deepMerge(cfg.defaults || {}, cfg.presets[name]);
      writeConfig(cfg);
      return printResult({ ok: true, name, defaults: cfg.defaults }, args.json, () => `Preset "${name}" is now your default.`);
    }
    case 'delete':
      if (!cfg.presets[name]) throw new UserError(`No preset named "${name}".`);
      delete cfg.presets[name];
      writeConfig(cfg);
      return printResult({ ok: true, deleted: name }, args.json, () => `Deleted preset "${name}".`);
    default:
      throw new UserError(`Unknown preset command "${sub}".`, 'Use: preset list | show <n> | save <n> [k=v..] [--from brief.json] | use <n> | delete <n>');
  }
}

const PRESET_FIELDS = ['mode', 'effort', 'type', 'platforms', 'length', 'languages', 'voice', 'music', 'captions', 'style', 'brand', 'outputDir', 'fps'];
function pickPresetFields(o) {
  const out = {};
  for (const k of PRESET_FIELDS) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

function summarize(p) {
  const parts = [];
  if (p.type) parts.push(p.type);
  if (p.platforms) parts.push([].concat(p.platforms).join('+'));
  if (p.languages) parts.push([].concat(p.languages).join('/'));
  if (p.style) parts.push(`style ${p.style}`);
  if (isPlainObject(p.brand) && p.brand.name) parts.push(`brand ${p.brand.name}`);
  return parts.join(', ') || JSON.stringify(p);
}
