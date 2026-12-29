// Experiment E2: over every cached site A story page, count what the article block holds in the HTML
// the server sent. Prints totals only.
import fs from 'node:fs';
import { Fetcher, OUT } from '../e1/lib.mjs';
import { articleText, articleTags, normalize } from './text.mjs';
const f = new Fetcher('A');
const sample = JSON.parse(fs.readFileSync(OUT + '/sample-A.json', 'utf8')).pages;
const extra = JSON.parse(fs.readFileSync(new URL('./out/chapters-extra.json', import.meta.url), 'utf8')).map((x) => x.url);
const rows = [];
const total = {};
let pages = 0, withText = 0, chars = 0;
const imgs = [];
for (const url of [...sample, ...extra]) {
  const html = f.body(url).toString('utf8');
  const t = articleTags(html);
  pages++;
  const n = normalize(articleText(html) || '').length;
  if (!t || n === 0) continue;
  withText++; chars += n;
  for (const [k, v] of Object.entries(t.tags)) total[k] = (total[k] || 0) + v;
  for (const im of t.imgs) imgs.push({ scheme: (im.src || '').split(':')[0], path: (() => { try { return new URL(im.src).pathname.split('/').slice(1, 3).join('/'); } catch { return '?'; } })(), width: im.width, height: im.height });
}
console.log({ pages, withArticleText: withText, characters: chars, elementsInsideArticles: total, imgs });
