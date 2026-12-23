// Download a Google Fonts family (SIL OFL / Apache) into a project so text in any script renders offline.
import fs from 'node:fs';
import path from 'node:path';
import { printResult, say, UserError, slugify } from './util.mjs';
import { noAnswer } from './net.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** Parse Google Fonts css2 output into faces. */
export function parseFontCss(css) {
  const faces = [];
  const re = /(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const body = m[2];
    const get = (k) => (body.match(new RegExp(`${k}\\s*:\\s*([^;]+);`)) || [])[1]?.trim();
    const src = (body.match(/url\(([^)]+)\)\s*format\(['"]?(\w+)['"]?\)/) || []);
    if (!src[1]) continue;
    faces.push({
      subset: m[1] || 'all',
      family: (get('font-family') || '').replace(/['"]/g, ''),
      style: get('font-style') || 'normal',
      weight: get('font-weight') || '400',
      url: src[1].replace(/['"]/g, ''),
      format: src[2] || 'woff2',
      unicodeRange: get('unicode-range') || null,
    });
  }
  return faces;
}

const get = (url, family) => fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }).catch((e) => { throw noAnswer(`The font ${family} could not be fetched`, url, e); });

async function fetchCss(family, weights) {
  const fam = encodeURIComponent(family).replace(/%20/g, '+');
  const url = `https://fonts.googleapis.com/css2?family=${fam}:wght@${weights.join(';')}&display=swap`;
  const res = await get(url, family);
  return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : '' };
}

/**
 * Download `family` into `<projectDir>/assets/fonts/<slug>/` and return @font-face CSS with project-relative URLs.
 */
export async function downloadFont(family, projectDir, { weights = [400, 700, 900] } = {}) {
  let css = null;
  for (const w of [weights, [400, 700], [400]]) {
    const r = await fetchCss(family, w);
    if (r.ok && r.text.includes('@font-face')) { css = r.text; break; }
  }
  if (!css) throw new UserError(`Google Fonts has no family named "${family}".`, 'Check the name on https://fonts.google.com');
  const faces = parseFontCss(css);
  const slug = slugify(family);
  const rel = `assets/fonts/${slug}`;
  const dir = path.join(projectDir, rel);
  fs.mkdirSync(dir, { recursive: true });
  let i = 0;
  const queue = [...faces];
  const worker = async () => {
    while (queue.length) {
      const f = queue.shift();
      const name = `${slug}-${f.weight}-${f.style}-${f.subset}-${i++}.${f.format === 'truetype' ? 'ttf' : 'woff2'}`;
      const res = await get(f.url, family);
      if (!res.ok) throw new Error(`font download failed (${res.status})`);
      fs.writeFileSync(path.join(dir, name), Buffer.from(await res.arrayBuffer()));
      f.file = `${rel}/${name}`;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const out = faces.map((f) => [
    '@font-face {',
    `  font-family: '${f.family}';`,
    `  font-style: ${f.style};`,
    `  font-weight: ${f.weight};`,
    '  font-display: block;',
    `  src: url('${f.file}') format('${f.format}');`,
    f.unicodeRange ? `  unicode-range: ${f.unicodeRange};` : null,
    '}',
  ].filter(Boolean).join('\n')).join('\n');
  fs.writeFileSync(path.join(dir, 'fonts.css'), out + '\n');
  fs.writeFileSync(path.join(dir, 'LICENSE.txt'), `${family} from Google Fonts (https://fonts.google.com/specimen/${family.replace(/ /g, '+')}). Open-source licence (SIL OFL 1.1 or Apache 2.0); see the specimen page.\n`);
  return { family, dir, css: path.join(dir, 'fonts.css'), faces: faces.length };
}

export async function cmdFonts(args) {
  const family = args._.join(' ').trim();
  if (!family) throw new UserError('Usage: fonts "<Google Font family>" --project <dir>', 'e.g. fonts "Noto Sans Bengali" --project ./my-ad');
  const project = path.resolve(args.project || '.');
  say(`> Downloading ${family}...`);
  const r = await downloadFont(family, project, { weights: args.weights ? String(args.weights).split(',').map(Number) : undefined });
  printResult(r, args.json, (x) => `Saved ${x.faces} font files for "${x.family}" in ${x.dir}. Run: studio.mjs build ${project}`);
}
