// Head of queue, claim, lookups and reader queries on the full database of the final schema (run on a copy).
import * as F from './final-lib.mjs';
const { L, d } = F;
const file = `${L.OUT}${process.argv[2] ?? 'q'}.db`;
const t0 = performance.now();
const db = F.open(file);
const openMs = performance.now() - t0;
const q = (s) => db.prepare(s);
q('SELECT id FROM urls WHERE url = ?').get(d.url(123456));
const firstQueryMs = performance.now() - t0;
const r = d.rng(42);
const total = q('SELECT max(id) v FROM urls').get().v;
const rid = () => 1 + Math.floor(r() * total);
const savedIds = q('SELECT id FROM urls WHERE state = 1').all().map((x) => x.id);
const rsaved = () => savedIds[Math.floor(r() * savedIds.length)];
const stats = (a) => { a.sort((x, y) => x - y); const p = (f) => +a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(4); return { n: a.length, medianMs: p(0.5), p99Ms: p(0.99), maxMs: p(1) }; };
const time = (n, arg, fn) => {
  const a = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = arg(i);
    const s = process.hrtime.bigint();
    const res = fn(x);
    a[i] = Number(process.hrtime.bigint() - s) / 1e6;
    if (res === undefined || res === null) throw new Error('empty result for ' + x);
  }
  return stats(a);
};
const res = { openMs: +openMs.toFixed(2), firstQueryMs: +firstQueryMs.toFixed(2) };
const byUrl = q('SELECT * FROM urls WHERE url = ?');
const byId = q('SELECT * FROM urls WHERE id = ?');
const byKey = q('SELECT u.* FROM paths p JOIN urls u ON u.id = p.url_id WHERE p.key = ?');
res.byUrl = time(100_000, () => d.url(rid()), (x) => byUrl.get(x));
res.byId = time(100_000, rid, (x) => byId.get(x));
res.byPathKey = time(100_000, () => d.path(rsaved()).toLowerCase(), (x) => byKey.get(x));
const out = q('SELECT seq, to_id, code, flags FROM links WHERE from_id = ? ORDER BY seq');
const into = q('SELECT from_id FROM links WHERE to_id = ?');
const into1k = q('SELECT from_id FROM links WHERE to_id = ? LIMIT 1000');
res.linksOut = time(10_000, rsaved, (x) => out.all(x));
const rare = [];
const n = q('SELECT count(*) n FROM links WHERE to_id = ?');
while (rare.length < 1000) { const id = Math.floor(total / 2) + Math.floor(r() * (total / 2)); const c = n.get(id).n; if (c > 0 && c < 5) rare.push(id); }
res.linksToRare = time(10_000, (i) => rare[i % rare.length], (x) => into.all(x));
res.linksToHottestFirst1000 = time(1000, () => 1, (x) => into1k.all(x));
res.hottestInLinks = n.get(1).n;
res.filesPage = time(200, () => Math.floor(r() * total * 0.7), (x) => q('SELECT * FROM files WHERE url_id > ? ORDER BY url_id LIMIT 1000').all(x));
const counts = q('SELECT state, count(*) n FROM urls GROUP BY state');
const due = q('SELECT due, count(*) n FROM urls WHERE due IS NOT NULL GROUP BY due');
res.countByState = time(50, () => 0, () => counts.all());
res.countDue = time(50, () => 0, () => due.all());
res.states = counts.all(); res.due = due.all();
// The frontier.
const c = new F.Crawler(db);
res.hosts = c.hosts.length;
const big = q('SELECT id FROM hosts WHERE host = ?').get(d.BIG_HOST).id;
res.waitingBigHost = q('SELECT count(*) n FROM urls WHERE due = 1 AND host_id = ?').get(big).n;
res.headBigHost = time(100_000, () => big, (h) => c.s.head.get(h));
res.headAnyHost = time(100_000, (i) => c.hosts[i % c.hosts.length], (h) => c.s.head.get(h));
res.nextHost = time(100_000, (i) => i % c.hosts.length, (h) => q('SELECT min(host_id) v FROM urls WHERE due = 1 AND host_id > ?').get(h));
res.headPlan = q('EXPLAIN QUERY PLAN SELECT id FROM urls WHERE due = 1 AND host_id = ? ORDER BY ((kinds & 2) = 0), depth, id LIMIT 1').all(1).map((x) => x.detail);
res.claim1Host = time(3000, () => [big], (h) => c.claimNext(h));
res.claimAllHosts = time(3000, () => c.hosts, (h) => c.claimNext(h));
for (const [key, sql] of [['quickCheckS', 'PRAGMA quick_check'], ['integrityCheckS', 'PRAGMA integrity_check'], ['fkCheckS', 'PRAGMA foreign_key_check']]) {
  res[key] = [];
  for (let i = 0; i < 3; i++) { const t = performance.now(); q(sql).all(); res[key].push(+((performance.now() - t) / 1000).toFixed(2)); }
}
res.tables = q('SELECT name, sum(pgsize) / 1e6 mb FROM dbstat GROUP BY name ORDER BY name').all();
res.dbMB = +(L.size(file) / 1e6).toFixed(1);
res.peakRssMB = Math.round(process.resourceUsage().maxRSS / 1024);
res.load = L.load();
console.log(JSON.stringify(res));
db.close();
