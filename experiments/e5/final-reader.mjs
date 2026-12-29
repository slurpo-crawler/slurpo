// node final-reader.mjs file seconds mode: a read-only process as `slurpo status` and `slurpo report` would be.
import { DatabaseSync } from 'node:sqlite';
import * as d from './data.mjs';
const [file, seconds, mode] = process.argv.slice(2);
const open = () => { const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 }); db.exec('PRAGMA query_only=ON'); return db; };
const db = open();
const q = (s) => db.prepare(s);
const point = {
  byUrl: [q('SELECT * FROM urls WHERE url = ?'), 'get', (r) => d.url(1 + Math.floor(r * 500000))],
  byId: [q('SELECT * FROM urls WHERE id = ?'), 'get', (r) => 1 + Math.floor(r * 500000)],
  linksOut: [q('SELECT seq, to_id FROM links WHERE from_id = ?'), 'all', (r) => 1 + Math.floor(r * 400000)],
  filesPage1000: [q('SELECT * FROM files WHERE url_id > ? ORDER BY url_id LIMIT 1000'), 'all', (r) => Math.floor(r * 350000)],
};
const counts = q('SELECT state, count(*) n FROM urls GROUP BY state');
const stats = {}; let busy = 0; const errors = [];
const timed = (name, fn) => {
  const s = (stats[name] ??= { n: 0, maxMs: 0, over1s: 0 });
  const t = performance.now();
  try { fn(); } catch (e) { busy += /busy|locked/i.test(e.message) ? 1 : 0; errors.push(`${name}: ${e.message}`); }
  const ms = performance.now() - t;
  s.n++; if (ms > s.maxMs) s.maxMs = +ms.toFixed(2); if (ms > 1000) s.over1s++;
};
const r = d.rng(7);
const end = performance.now() + seconds * 1000;
const every = mode === 'paced' ? 20 : 200;
for (let i = 0; performance.now() < end; i++) {
  for (const [name, [st, how, arg]] of Object.entries(point)) timed(name, () => st[how](arg(r())));
  if (i % every === 0) timed('counts', () => counts.all());
  if (i % every === every - 1) timed('openAndQuery', () => { const o = open(); o.prepare('SELECT max(id) FROM urls').get(); o.close(); });
  if (mode === 'paced') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
}
console.log(JSON.stringify({ mode, busyErrors: busy, errors: errors.slice(0, 5), stats }));
db.close();
