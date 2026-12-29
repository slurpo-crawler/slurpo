// The final schema with the baseline's kind of batching (about 1,000 rows a transaction), to separate the cost of
// the schema from the cost of three transactions per URL. Not a pattern the specification allows.
// Also prints the plan of the file-index page query.
import * as F from './final-lib.mjs';
const { L, d } = F;
const file = `${L.OUT}b.db`;
const db = F.create(file, { ckfull: Number(process.argv[2] ?? 1) });
const c = new F.Crawler(db, d.TOTAL);
c.tx = (fn) => fn();
const t0 = performance.now();
while (c.saved < d.FETCHED) {
  const start = c.urls + c.links + c.saved;
  db.exec('BEGIN IMMEDIATE');
  while (c.saved < d.FETCHED && c.urls + c.links + c.saved - start < 1000) c.step();
  db.exec('COMMIT');
}
const s = (performance.now() - t0) / 1000;
console.log(JSON.stringify({ urls: c.urls, links: c.links, seconds: +s.toFixed(1), urlsPerSec: Math.round(c.urls / s), savedPerSec: Math.round(c.saved / s), load: L.load() }));
console.log(JSON.stringify(db.prepare('EXPLAIN QUERY PLAN SELECT * FROM files WHERE url_id > ? ORDER BY url_id LIMIT 1000').all(1).map((x) => x.detail)));
db.close();
L.remove(file);
