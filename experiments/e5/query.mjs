// node query.mjs <db name> [cacheKiB]: lookups and engine queries on a full database.
import * as L from './lib.mjs';
import * as d from './data.mjs';

const t0 = performance.now();
const [name = 'full', cacheKiB = 0] = process.argv.slice(2);
const file = `${L.OUT}${name}.db`;
const db = L.open(file, { cacheKiB: +cacheKiB });
const openMs = performance.now() - t0;
db.prepare('SELECT id FROM urls WHERE url = ?').get(d.url(123456));
const firstQueryMs = performance.now() - t0;
const uptimeMs = process.uptime() * 1000;

const r = d.rng(42);
const total = db.prepare('SELECT max(id) v FROM urls').get().v;
const rid = () => 1 + Math.floor(r() * total);
const fetched = db.prepare('SELECT max(from_id) v FROM links').get().v;
const stats = (a) => { a.sort((x, y) => x - y); const q = (p) => +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(4); return { n: a.length, medianMs: q(0.5), p99Ms: q(0.99), maxMs: q(1) }; };
const time = (n, arg, fn) => {
  const a = new Array(n);
  let rows = 0;
  for (let i = 0; i < n; i++) {
    const x = arg(i);
    const s = process.hrtime.bigint();
    const res = fn(x);
    a[i] = Number(process.hrtime.bigint() - s) / 1e6;
    rows += Array.isArray(res) ? res.length : 1;
    if (!res || (Array.isArray(res) && res.length === 0)) throw new Error('empty result for ' + x);
  }
  return { ...stats(a), rows: Math.round(rows / n) };
};
const q = (sql) => db.prepare(sql);
const byUrl = q('SELECT * FROM urls WHERE url = ?');
const byId = q('SELECT * FROM urls WHERE id = ?');
const byPath = q('SELECT * FROM urls WHERE path = ?');
const next = q('SELECT id, url, kind, depth, attempts FROM urls WHERE state = ? AND host = ? ORDER BY id LIMIT 100');
const mark = q('UPDATE urls SET state = ?, status = 200, attempts = attempts + 1, hash = ?, size = ?, fetched_at = ?, path = ? WHERE id = ?');
const out = q('SELECT seq, to_id, kind FROM links WHERE from_id = ? ORDER BY seq');
const into = q('SELECT from_id, seq, kind FROM links WHERE to_id = ?');
const into1k = q('SELECT from_id, seq, kind FROM links WHERE to_id = ? LIMIT 1000');
const counts = q('SELECT state, count(*) n FROM urls GROUP BY state');

const res = { name, cacheKiB: +cacheKiB, openMs: +openMs.toFixed(2), firstQueryMs: +firstQueryMs.toFixed(2), processToFirstQueryMs: Math.round(uptimeMs) };
res.byUrl = time(100_000, () => d.url(rid()), (x) => byUrl.get(x));
res.byId = time(100_000, rid, (x) => byId.get(x));
res.byPath = time(100_000, () => d.path(1 + Math.floor(r() * fetched)), (x) => byPath.get(x));
res.linksOut = time(10_000, () => 1 + Math.floor(r() * fetched), (x) => out.all(x));
// A rarely linked target: fewer than 5 incoming links.
const few = q('SELECT count(*) n FROM links WHERE to_id = ?');
const rare = [];
while (rare.length < 1000) { const id = Math.floor(total / 2) + Math.floor(r() * (total / 2)); const n = few.get(id).n; if (n > 0 && n < 5) rare.push(id); }
res.linksToRare = time(10_000, (i) => rare[i % rare.length], (x) => into.all(x));
res.peakRssBeforeHottestMB = +(process.resourceUsage().maxRSS / 1024).toFixed(0);
res.linksToHottest = time(10, () => 1, (x) => into.all(x));
res.linksToHottestFirst1000 = time(1000, () => 1, (x) => into1k.all(x));
res.next100BigHost = time(10_000, () => d.BIG_HOST, (h) => next.all(d.QUEUED, h));
const small = db.prepare('SELECT host FROM urls WHERE state = 0 GROUP BY host ORDER BY count(*) LIMIT 1').get().host;
res.next100SmallHost = time(10_000, () => small, (h) => next.all(d.QUEUED, h));
res.countByState = time(50, () => 0, () => counts.all());
// Mark fetched, one transaction each, on queued rows. Rolled back state does not matter: this database is scratch.
const queued = db.prepare('SELECT id FROM urls WHERE state = 0 ORDER BY id DESC LIMIT 6000').all().map((x) => x.id);
for (const sync of ['NORMAL', 'FULL']) {
  db.exec(`PRAGMA synchronous=${sync}`);
  res[`markFetched_${sync}`] = time(3000, () => queued.pop(), (id) => mark.run(d.DONE, d.hash(id), 1234, 1, d.path(id), id));
}
res.queuedForBigHost = db.prepare('SELECT count(*) n FROM urls WHERE state = 0 AND host = ?').get(d.BIG_HOST).n;
res.hottestInLinks = few.get(1).n;
res.counts = counts.all();
try { res.tables = db.prepare('SELECT name, sum(pgsize) / 1e6 mb FROM dbstat GROUP BY name ORDER BY name').all(); } catch (e) { res.tables = String(e.message); }
res.dbMB = +(L.size(file) / 1e6).toFixed(1);
res.peakRssMB = +(process.resourceUsage().maxRSS / 1024).toFixed(0);
res.load = L.load();
console.log(JSON.stringify(res));
db.close();
