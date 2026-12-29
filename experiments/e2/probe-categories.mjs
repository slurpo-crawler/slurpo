// Experiment E2: does the article markup differ between categories of site A? Fetches a category listing
// and its first N stories through the E1 fetcher (robots, cache, slow pace) and prints structure only.
// Usage: SLURPO_E1_DELAY_MS=3000 node probe-categories.mjs <category path> [stories=2]
import { Fetcher, loadSites } from '../e1/lib.mjs';
import { scanHtml } from '../e1/extract.mjs';
import fs from 'node:fs';
const [cat, n = '2'] = process.argv.slice(2);
const base = loadSites().A;
const f = new Fetcher('A');
// Story-page pattern for site A, kept with the other site-specific rules in the git-ignored rules file.
const storyPage = new RegExp(JSON.parse(fs.readFileSync(new URL('../e1/sample-rules.local.yaml', import.meta.url), 'utf8')).A.page);
const list = await f.get(new URL(cat, base).href, { tag: 'e2-probe' });
const links = [...new Set(scanHtml(f.body(list.rec.url), list.finalUrl).urls.filter((u) => u.kind === 'link' && new URL(u.abs).host === new URL(base).host).map((u) => u.abs))]
  .filter((u) => storyPage.test(new URL(u).pathname));
const out = [];
for (const url of links.slice(0, Number(n))) {
  const r = await f.get(url, { tag: 'e2-probe', referer: list.finalUrl });
  const html = f.body(r.rec.url).toString('utf8');
  const i = html.indexOf('<div class="entry-content">');
  const j = html.indexOf('chapter-nav-wrap--bottom', i);
  const body = i > 0 ? html.slice(i, j > i ? j : i + 200000) : '';
  const count = (s, re) => (s.match(re) || []).length;
  const imgs = [...body.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  out.push({
    status: r.rec.status, bytes: html.length, contentBytes: body.length, contentText: body.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').length,
    p: count(body, /<p\b/g), img: imgs.length, canvas: count(body, /<canvas\b/g), svg: count(body, /<svg\b/g), span: count(body, /<span\b/g), script: count(body, /<script\b/g), style: count(body, /<style\b/g), dataAttrs: [...new Set((body.match(/\sdata-[a-z-]+=/g) || []))].slice(0, 12),
    imgSample: imgs.slice(0, 3).map((t) => t.replace(/(src|data-src|alt|title)="([^"]{0,60})[^"]*"/g, '$1="$2…"').slice(0, 260)),
    classesInContent: [...new Set([...body.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)))].slice(0, 25),
    pageScripts: [...html.matchAll(/<script[^>]*\bsrc=["']?([^"' >]+)/g)].map((m) => m[1].replace(/^https?:\/\/[^/]+/, '').slice(0, 60)),
    inlineScriptSizes: [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1].length),
  });
}
console.log(JSON.stringify({ category: cat, listing: list.rec.status, stories: out }, null, 1));
