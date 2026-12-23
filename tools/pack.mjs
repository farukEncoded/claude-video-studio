// Packs a skill folder into <name>.zip (the skill folder is the root of the archive, as the Claude app expects) and
// writes the release notes for the current version. No dependencies; the same input always gives the same file.
//   node tools/pack.mjs [out folder, default dist] [--tag v1.2.3]
//   node tools/pack.mjs --list     after adding or removing a file: writes files.txt, for places that take the files one by one
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** ZIP from [{ name, data, executable }]. */
export function zip(files) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const body = []; const index = []; let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'); const packed = zlib.deflateRawSync(f.data, { level: 9 });
    const small = packed.length < f.data.length; const data = small ? packed : f.data;
    const head = Buffer.alloc(26);                       // shared by the local and the central header
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(small ? 8 : 0, 4);
    head.writeUInt16LE(0, 6); head.writeUInt16LE(0x5a21, 8);   // fixed time stamp: 2025-01-01
    head.writeUInt32LE(crc(f.data), 10); head.writeUInt32LE(data.length, 14); head.writeUInt32LE(f.data.length, 18); head.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), head, name, data]);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x0314, 4); head.copy(c, 6);
    c.writeUInt32LE(((f.executable ? 0o100755 : 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(at, 42);
    index.push(Buffer.concat([c, name])); body.push(local); at += local.length;
  }
  const dir = Buffer.concat(index); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, dir, end]);
}

export function skillFiles(dir, name = path.basename(dir)) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (/^(\.DS_Store|Thumbs\.db|node_modules|__pycache__|\.git)$/.test(e.name) || /\.pyc$/.test(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, `${rel}/${e.name}`);
      else out.push({ name: `${rel}/${e.name}`, data: fs.readFileSync(p), executable: /\.(sh|mjs)$/.test(e.name) });
    }
  };
  walk(dir, name);
  return out;
}

/** The names in the skill folder, one per line. */
export const fileList = (dir) => `${[...new Set([...skillFiles(dir, 'x').map((f) => f.name.slice(2)), 'files.txt'])].sort().join('\n')}\n`;

export function releaseNotes(changelog, version) {
  const part = changelog.replace(/\r/g, '').split(/^## /m).find((s) => s.startsWith(`${version} `) || s.startsWith(`${version}\n`));
  return part ? part.slice(part.indexOf('\n')).trim() : '';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); const t = args.indexOf('--tag'); const tag = t >= 0 ? args.splice(t, 2)[1] : null;
  const out = path.resolve(args[0] || path.join(ROOT, 'dist'));
  const skill = fs.readdirSync(path.join(ROOT, 'skills')).map((n) => path.join(ROOT, 'skills', n)).find((d) => fs.existsSync(path.join(d, 'version.json')));
  if (args.includes('--list')) { fs.writeFileSync(path.join(skill, 'files.txt'), fileList(skill)); console.log(`${path.join(skill, 'files.txt')}: ${fileList(skill).trim().split('\n').length} files`); process.exit(0); }
  const info = JSON.parse(fs.readFileSync(path.join(skill, 'version.json'), 'utf8'));
  if (tag && tag !== `v${info.version}`) { console.error(`The tag is ${tag} but the skill is version ${info.version}.`); process.exit(1); }
  const notes = releaseNotes(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), info.version);
  if (!notes) { console.error(`CHANGELOG.md has no entry for ${info.version}.`); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  const files = skillFiles(skill, info.name); const file = path.join(out, `${info.name}.zip`);
  fs.writeFileSync(file, zip(files));
  fs.writeFileSync(path.join(out, 'notes.md'), `${notes}\n\n**Install:** tell Claude Code \`Install the ${info.name} skill from https://github.com/${info.repo} and start it.\` · Claude app: upload \`${info.name}.zip\`.\n`);
  console.log(`${file}: ${files.length} files, ${(fs.statSync(file).size / 1024).toFixed(0)} KB, version ${info.version}`);
}
