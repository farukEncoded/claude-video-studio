// Gather context for a video: websites (facts, colours, images, optional full capture), folders and files
// (inventory with media details), and free text. Writes context.json + CONTEXT.md for the agent to read.
import fs from 'node:fs';
import path from 'node:path';
import { printResult, say, UserError, writeJson, writeText, isDir, isFile, expandHome, slugify } from './util.mjs';
import { findHyperframes, hyperframes, findFfprobe } from './tools.mjs';
import { probe } from './media.mjs';
import { whyNot } from './net.mjs';

const KINDS = {
  video: ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.mts', '.3gp'],
  audio: ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.aiff'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.heic', '.avif', '.bmp', '.tif', '.tiff'],
  font: ['.ttf', '.otf', '.woff', '.woff2'],
  doc: ['.txt', '.md', '.pdf', '.docx', '.doc', '.rtf', '.csv', '.json', '.pptx', '.xlsx', '.html', '.srt', '.vtt'],
};

export function kindOf(file) {
  const ext = path.extname(file).toLowerCase();
  for (const [k, list] of Object.entries(KINDS)) if (list.includes(ext)) return k;
  return 'other';
}

function walk(dir, { maxDepth = 4, maxFiles = 600 } = {}) {
  const out = [];
  const stack = [[dir, 0]];
  while (stack.length && out.length < maxFiles) {
    const [d, depth] = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < maxDepth) stack.push([p, depth + 1]); }
      else if (e.isFile()) out.push(p);
      if (out.length >= maxFiles) break;
    }
  }
  return out;
}

function describeFile(f, probeBudget) {
  const st = fs.statSync(f);
  const item = { path: f, name: path.basename(f), kind: kindOf(f), bytes: st.size, sizeMB: Math.round(st.size / 1e4) / 100 };
  if (/logo|brand|wordmark|mark\b|icon/i.test(item.name) && item.kind === 'image') item.likelyLogo = true;
  if (['video', 'audio', 'image'].includes(item.kind) && probeBudget.n > 0 && findFfprobe() && !/\.svg$/i.test(f)) {
    probeBudget.n--;
    try {
      const p = probe(f);
      Object.assign(item, { width: p.width || undefined, height: p.height || undefined, duration: p.kind === 'image' ? undefined : p.duration, hasAudio: p.kind === 'video' ? p.hasAudio : undefined, aspect: p.aspect || undefined, hdr: p.hdr || undefined });
    } catch { item.unreadable = true; }
  }
  if (item.kind === 'doc' && /\.(txt|md|csv|srt|vtt)$/i.test(f) && st.size < 200000) {
    item.preview = fs.readFileSync(f, 'utf8').slice(0, 1200);
  }
  return item;
}

// ---------------- website ----------------

const pick = (html, re) => { const m = html.match(re); return m ? decode(m[1].trim()) : null; };
function decode(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function meta(html, name) {
  const re1 = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, 'i');
  return pick(html, re1) || pick(html, re2);
}
function textOf(s) { return decode(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()); }

export function extractSite(html, baseUrl) {
  const abs = (u) => { try { return u ? new URL(u, baseUrl).href : null; } catch { return null; } };
  const headings = [...html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ level: Number(m[1]), text: textOf(m[2]) })).filter((h) => h.text && h.text.length < 160).slice(0, 25);
  const ctas = [...new Set([...html.matchAll(/<(?:a|button)[^>]*>([\s\S]*?)<\/(?:a|button)>/gi)].map((m) => textOf(m[1]))
    .filter((t) => t && t.length <= 32 && /\b(buy|shop|order|book|get|start|try|join|sign|subscribe|download|contact|call|learn|see|view|claim|save|reserve|apply|register|demo|free)\b/i.test(t)))].slice(0, 12);
  const body = textOf(html);
  const prices = [...new Set((body.match(/(?:[$€£₹¥৳]|USD|EUR|GBP|INR|BDT|Rs\.?)\s?\d[\d,.]*(?:\s?(?:\/|per)\s?\w+)?|\d[\d,.]*\s?(?:[$€£₹¥৳]|USD|EUR|INR|BDT|taka|৳)/g) || []))].slice(0, 15);
  const hex = {};
  for (const m of html.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    let h = m[1].toLowerCase(); if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    hex[`#${h}`] = (hex[`#${h}`] || 0) + 1;
  }
  const colors = Object.entries(hex).filter(([c]) => !['#ffffff', '#000000'].includes(c)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c]) => c);
  const icons = [...html.matchAll(/<link[^>]+rel=["'][^"']*(?:icon|apple-touch-icon)[^"']*["'][^>]*>/gi)].map((m) => abs((m[0].match(/href=["']([^"']+)["']/i) || [])[1])).filter(Boolean);
  const images = [...html.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)].map((m) => ({ src: abs(m[1]), alt: decode((m[0].match(/alt=["']([^"']*)["']/i) || [])[1] || '') }))
    .filter((i) => i.src && !/^data:/.test(i.src)).slice(0, 30);
  const logoImg = images.find((i) => /logo/i.test(i.src + ' ' + i.alt));
  const fonts = [...new Set([...html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&]+)/gi)].map((m) => decodeURIComponent(m[1]).split(':')[0].replace(/\+/g, ' ')))];
  return {
    url: baseUrl,
    title: pick(html, /<title[^>]*>([\s\S]*?)<\/title>/i),
    description: meta(html, 'description') || meta(html, 'og:description'),
    siteName: meta(html, 'og:site_name'),
    ogTitle: meta(html, 'og:title'),
    ogImage: abs(meta(html, 'og:image')),
    themeColor: meta(html, 'theme-color'),
    language: pick(html, /<html[^>]+lang=["']([^"']+)["']/i),
    headings, ctas, prices, colors, fonts,
    logo: logoImg?.src || icons.sort((a, b) => /apple|192|512|svg/i.test(b) - /apple|192|512|svg/i.test(a))[0] || null,
    images: images.slice(0, 20),
    textSample: body.slice(0, 2500),
  };
}

async function fetchSite(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(25000), redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; video-studio/1.0)', Accept: 'text/html,*/*' } });
  const html = (await res.text()).slice(0, 5_000_000);
  return { ok: res.ok, status: res.status, finalUrl: res.url, html };
}

async function saveImage(url, dir, base) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; video-studio/1.0)' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    const ext = /svg/.test(type) ? '.svg' : /png/.test(type) ? '.png' : /webp/.test(type) ? '.webp' : /icon/.test(type) ? '.ico' : /jpe?g/.test(type) ? '.jpg' : path.extname(new URL(url).pathname) || '.img';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200 || buf.length > 25e6) return null;
    const f = path.join(dir, base + ext);
    fs.writeFileSync(f, buf);
    return f;
  } catch { return null; }
}

// ---------------- command ----------------

export async function cmdContext(args) {
  const sources = args._;
  if (!sources.length) throw new UserError('Usage: context <url | folder | file | "notes"> ... --out <project>/context [--capture]');
  const out = path.resolve(args.out || 'context');
  fs.mkdirSync(out, { recursive: true });
  const result = { out, websites: [], files: [], notes: [], warnings: [] };
  const budget = { n: 120 };

  for (const raw of sources) {
    const src = expandHome(raw.trim());
    if (/^https?:\/\//i.test(src) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(src) && !fs.existsSync(src)) {
      const url = /^https?:\/\//i.test(src) ? src : `https://${src}`;
      say(`> Reading website ${url}`);
      try {
        const r = await fetchSite(url);
        if (!r.ok) {              // an error page says nothing about the business
          result.warnings.push(`${url} was not read: it ${[401, 403, 429, 503].includes(r.status) ? 'refuses automatic visits' : 'has no such page'} (HTTP ${r.status}). Ask the person for the texts and photos, or for screenshots of the page.`);
          continue;
        }
        const site = extractSite(r.html, r.finalUrl || url);
        const host = slugify(new URL(r.finalUrl || url).hostname.replace(/^www\./, ''));
        const imgDir = path.join(out, `site-${host}`);
        fs.mkdirSync(imgDir, { recursive: true });
        if (site.logo) site.logoFile = await saveImage(site.logo, imgDir, 'logo');
        if (site.ogImage) site.ogImageFile = await saveImage(site.ogImage, imgDir, 'og-image');
        site.savedImages = [];
        for (const [i, im] of site.images.slice(0, Number(args.images || 8)).entries()) {
          const f = await saveImage(im.src, imgDir, `img-${i + 1}`);
          if (f) site.savedImages.push({ file: f, alt: im.alt });
        }
        if (args.capture && findHyperframes({ allowNpx: false })) {
          say('  full capture (screenshots, sections, assets); this can take a minute...');
          const cap = await hyperframes(['capture', r.finalUrl || url, '-o', path.join(out, `capture-${host}`), '--json', '--timeout', '60s', '--skip-vision'], { timeout: 300000 });
          site.capture = cap.code === 0 ? path.join(out, `capture-${host}`) : null;
          if (cap.code !== 0) result.warnings.push(`capture failed for ${url}: ${(cap.stderr || cap.stdout).trim().slice(-200)}`);
        }
        result.websites.push(site);
      } catch (e) { const w = whyNot(url, e); result.warnings.push(`${url} was not read: ${w.why}. ${w.fix}`); }
    } else if (isDir(src)) {
      say(`> Indexing folder ${src}`);
      for (const f of walk(path.resolve(src))) result.files.push(describeFile(f, budget));
    } else if (isFile(src)) {
      result.files.push(describeFile(path.resolve(src), budget));
    } else {
      result.notes.push(raw);
    }
  }
  writeJson(path.join(out, 'context.json'), result);
  writeText(path.join(out, 'CONTEXT.md'), toMarkdown(result));
  if (result.warnings.length && !result.websites.length && !result.files.length && !result.notes.length) throw new UserError(result.warnings.join('\n'));
  printResult({
    out, contextMd: path.join(out, 'CONTEXT.md'),
    websites: result.websites.map((w) => ({ url: w.url, title: w.title, logo: w.logoFile || null, colors: w.colors.slice(0, 4), images: w.savedImages.length, capture: w.capture || null })),
    files: Object.fromEntries(Object.keys(KINDS).concat('other').map((k) => [k, result.files.filter((f) => f.kind === k).length])),
    likelyLogos: result.files.filter((f) => f.likelyLogo).map((f) => f.path),
    notes: result.notes.length, warnings: result.warnings,
  }, args.json, (x) => [`Context saved: ${x.contextMd}`, ...x.warnings.map((w) => `Note: ${w}`)].join('\n'));
}

function toMarkdown(r) {
  const L = ['# Context', ''];
  for (const w of r.websites) {
    L.push(`## Website: ${w.url}`, '');
    if (w.title) L.push(`- Title: ${w.title}`);
    if (w.siteName) L.push(`- Site name: ${w.siteName}`);
    if (w.description) L.push(`- Description: ${w.description}`);
    if (w.language) L.push(`- Page language: ${w.language}`);
    if (w.themeColor) L.push(`- Theme colour: ${w.themeColor}`);
    if (w.colors.length) L.push(`- Frequent colours: ${w.colors.join(', ')}`);
    if (w.fonts.length) L.push(`- Web fonts: ${w.fonts.join(', ')}`);
    if (w.logoFile) L.push(`- Logo saved: ${w.logoFile}`);
    if (w.ogImageFile) L.push(`- Share image saved: ${w.ogImageFile}`);
    if (w.savedImages.length) L.push(`- Images saved: ${w.savedImages.map((i) => `${path.basename(i.file)}${i.alt ? ` (${i.alt})` : ''}`).join(', ')}`);
    if (w.capture) L.push(`- Full capture: ${w.capture}`);
    if (w.ctas.length) L.push(`- Calls to action on the site: ${w.ctas.join(' | ')}`);
    if (w.prices.length) L.push(`- Prices seen (verify before use): ${w.prices.join(' | ')}`);
    if (w.headings.length) { L.push('- Headings:'); for (const h of w.headings) L.push(`  ${'  '.repeat(h.level - 1)}- ${h.text}`); }
    L.push('', '<details><summary>Text sample</summary>', '', w.textSample, '', '</details>', '');
  }
  if (r.files.length) {
    L.push('## Files', '');
    for (const k of [...Object.keys(KINDS), 'other']) {
      const list = r.files.filter((f) => f.kind === k);
      if (!list.length) continue;
      L.push(`### ${k} (${list.length})`);
      for (const f of list.slice(0, 80)) {
        const d = [f.width && f.height ? `${f.width}x${f.height}` : null, f.aspect, f.duration ? `${f.duration}s` : null, f.hasAudio === false ? 'no audio' : null, f.hdr ? 'HDR' : null, f.likelyLogo ? 'LOGO?' : null, f.bytes < 1e5 ? `${Math.max(1, Math.round(f.bytes / 1024))} KB` : `${f.sizeMB} MB`].filter(Boolean).join(', ');
        L.push(`- ${f.path} (${d})`);
      }
      if (list.length > 80) L.push(`- ... ${list.length - 80} more`);
      L.push('');
    }
    const docs = r.files.filter((f) => f.preview);
    for (const f of docs.slice(0, 6)) L.push(`#### ${f.name}`, '', '```', f.preview, '```', '');
  }
  if (r.notes.length) { L.push('## Notes from the person', ''); for (const n of r.notes) L.push(`- ${n}`); L.push(''); }
  if (r.warnings.length) { L.push('## Warnings', ''); for (const w of r.warnings) L.push(`- ${w}`); }
  return L.join('\n') + '\n';
}
