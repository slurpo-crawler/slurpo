// Experiment E2: does site B hold the same chapters as site A as plain text? Compares the article text
// of the chapters both sites have, from the E1 spike caches. Prints numbers only.
import fs from 'node:fs';
import { Fetcher } from '../e1/lib.mjs';
import { articleText, normalize, editDistance } from './text.mjs';
const chapters = JSON.parse(fs.readFileSync(new URL('./out/chapters.json', import.meta.url), 'utf8'));
const A = new Fetcher('A'), B = new Fetcher('B');
const rows = [];
for (const ch of chapters) {
  const ha = A.body(ch.url).toString('utf8'), hb = B.body(ch.urlB).toString('utf8');
  const ta = articleText(ha), tb = articleText(hb) ?? articleText(hb, 'chapter-content') ?? articleText(hb, 'content');
  const count = (h, re) => (h.match(re) || []).length;
  const row = { id: ch.id, aChars: ta ? normalize(ta).length : null, bChars: tb ? normalize(tb).length : null, bImgsInPage: count(hb, /<img\b/g), bCanvas: count(hb, /<canvas\b/g), bScripts: count(hb, /<script\b/g), aPagesLinked: count(ha, /class="chapter-nav__/g) };
  if (ta && tb) { const a = normalize(ta), b = normalize(tb); row.distance = editDistance(a, b); row.sameText = a === b; row.aIsPrefixOfB = b.startsWith(a.slice(0, Math.min(a.length, 500))); }
  rows.push(row);
}
console.table(rows);
