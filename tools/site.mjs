#!/usr/bin/env node
// Builds the public page of this skill, https://farukencoded.github.io/claude-video-studio/, from the folder site/.
//   node tools/site.mjs [_site] [--studio <folder>] [--media <folder>] [--check]
// --studio  the skill that builds it, Website Studio (default: ../claude-website-studio/skills/website-studio, or $WEBSITE_STUDIO)
// --media   the films and pictures: a folder with files/ and photos/. Default: what site/ already has, else the branch site-media.
//           They live on that branch so that nobody who installs the skill has to download them.
// --check   opens every page on phone, tablet and computer and stops with exit 1 when something is wrong
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const SITE = path.join(ROOT, 'site');
const args = process.argv.slice(2); const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const studio = path.resolve(flag('--studio') || process.env.WEBSITE_STUDIO || path.join(ROOT, '..', 'claude-website-studio', 'skills', 'website-studio')); const media = flag('--media');
const check = args.includes('--check'); const out = path.resolve(args.find((a) => !a.startsWith('--')) || '_site');
const say = (s) => process.stdout.write(`${s}\n`); const stop = (s) => { process.stderr.write(`${s}\n`); process.exit(1); };
if (!fs.existsSync(path.join(studio, 'SKILL.md'))) stop(`Website Studio is not in ${studio}. Get it: git clone --depth 1 https://github.com/farukEncoded/claude-website-studio`);

// ---- films and pictures ----
const has = (d) => fs.existsSync(d) && fs.readdirSync(d).length > 0;
if (media) for (const d of ['files', 'photos']) fs.cpSync(path.resolve(media, d), path.join(SITE, d), { recursive: true });
else if (!has(path.join(SITE, 'files'))) {
  const git = (...a) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }); const ref = ['origin/site-media', 'site-media'].find((r) => git('rev-parse', '--verify', '--quiet', r).status === 0);
  if (!ref) stop('The films are on the branch site-media. Get them: git fetch origin site-media:refs/remotes/origin/site-media');
  const tar = path.join(os.tmpdir(), `site-media-${process.pid}.tar`); const a = git('archive', '--format=tar', `--output=${tar}`, ref, 'files', 'photos'); const b = a.status === 0 && spawnSync('tar', ['-xf', path.basename(tar), '-C', path.relative(path.dirname(tar), SITE) || '.'], { cwd: path.dirname(tar), encoding: 'utf8' });
  fs.rmSync(tar, { force: true }); if (!b || b.status) stop(`The films could not be unpacked: ${a.stderr || b.stderr}`);
}

// ---- the page ----
const lib = (f) => import(pathToFileURL(path.join(studio, 'scripts', 'lib', f)).href);
const { withBrowser } = await lib('browser.mjs'); const { buildSite } = await lib('build.mjs'); const { serve } = await lib('serve.mjs'); const { checkPages, countOf, findingLines } = await lib('check.mjs');
const started = Date.now(); const since = () => `${((Date.now() - started) / 1000).toFixed(0)} s`; let wrong = 0; let pages = [];
fs.rmSync(out, { recursive: true, force: true });
await withBrowser(async (browser) => {
  // The picture for shared links is the headline, the screen and the street of the page itself, so it is built twice.
  await buildSite(SITE, { out, browser, light: true }); const site = await serve(out); const p = await browser.page({ width: 1200, height: 630 }); await p.goto(`${site.url}index.html`);
  await p.evaluate(() => { document.head.insertAdjacentHTML('beforeend', '<style>.note-bar, .top nav, .say .ld, .begin, .marq, .lb2:not(.in-h) { display: none !important } #street > .in { padding-top: 4px !important; align-items: center } .quay { margin-top: -46px !important }</style>'); document.querySelector('#reel')?.pause(); }); await p.loadAll();
  fs.writeFileSync(path.join(SITE, 'photos', 'share.png'), await p.screenshot()); await p.close();
  const r = await buildSite(SITE, { out, browser }); const bad = r.problems.filter((x) => x.level === 'error'); wrong += bad.length; for (const x of r.problems) say(`${x.level === 'error' ? 'FAIL' : 'note'} ${x.where}: ${x.what}`);
  pages = r.pages.filter((x) => x.slug !== '404').map((x) => x.file); say(`> ${pages.length} pages built (${since()})`);
  if (check) {
    const x = await checkPages(browser, pages.map((f) => ({ url: site.url + f, name: f.replace('.html', '') })), { own: true, sample: true }); const n = countOf(x.findings); if (n.errors || x.unfinished.length) wrong += 1;
    say(`${n.errors || x.unfinished.length ? 'FAIL' : 'ok  '} ${n.errors} errors, ${n.warnings} warnings${x.unfinished.length ? `, not finished: ${JSON.stringify(x.unfinished).slice(0, 300)}` : ''}${n.errors || n.warnings ? `\n${findingLines(x.findings.filter((f) => f.level !== 'idea'), 8)}` : ''}`);
  }
  await site.close();
});
const size = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
say(`${wrong ? 'Something is wrong, see above.' : 'Done.'} ${(size(out) / 1e6).toFixed(1)} MB in ${out} (${since()})`); process.exitCode = wrong ? 1 : 0;
