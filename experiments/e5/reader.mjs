// node reader.mjs file seconds mode: runs the engine's read queries in a loop and reports the longest wait.
// mode: all = every query back to back; points = without the two heavy queries; paced = all, with a 10 ms rest per round.
import * as L from './lib.mjs';
import * as d from './data.mjs';
const [file, seconds, mode = 'all'] = process.argv.slice(2);
const db = L.open(file, { busy: 5000 });
const queries = () => {
  const q = (s) => db.prepare(s);
  return {
    byUrl: [q('SELECT * FROM urls WHERE url = ?'), 'get', (r) => d.url(1 + Math.floor(r * 500000))],
    byId: [q('SELECT * FROM urls WHERE id = ?'), 'get', (r) => 1 + Math.floor(r * 500000)],
    byPath: [q('SELECT * FROM urls WHERE path = ?'), 'get', (r) => d.path(1 + Math.floor(r * 400000))],
    next100: [q('SELECT id, url FROM urls WHERE state = 0 AND host = ? ORDER BY id LIMIT 100'), 'all', () => d.BIG_HOST],
    linksOut: [q('SELECT seq, to_id FROM links WHERE from_id = ?'), 'all', (r) => 1 + Math.floor(r * 400000)],
    linksToRare: [q('SELECT from_id FROM links WHERE to_id = ?'), 'all', (r) => 300000 + Math.floor(r * 200000)],
  };
};
const slow = () => ({
  countByState: db.prepare('SELECT state, count(*) FROM urls GROUP BY state'),
  linksToHottest: db.prepare('SELECT from_id FROM links WHERE to_id = 1'),
});
const stats = {};
let busy = 0;
const errors = [];
const timed = (name, fn) => {
  const s = (stats[name] ??= { n: 0, maxMs: 0, over100ms: 0 });
  const t = performance.now();
  try { fn(); } catch (e) { busy += /busy|locked/i.test(e.message) ? 1 : 0; errors.push(`${name}: ${e.message}`); }
  const ms = performance.now() - t;
  s.n++; if (ms > s.maxMs) s.maxMs = +ms.toFixed(2); if (ms > 100) s.over100ms++;
};
const r = d.rng(7);
let q = queries(), big = slow();
const end = performance.now() + seconds * 1000;
for (let i = 0; performance.now() < end; i++) {
  for (const [name, [st, how, arg]] of Object.entries(q)) timed(name, () => st[how](arg(r())));
  if (mode !== 'points' && i % (mode === 'paced' ? 100 : 500) === 0) for (const [name, st] of Object.entries(big)) timed(name, () => st.all());
  // A fresh connection now and then, as `slurpo status` would open one.
  if (mode === 'paced') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  if (i % (mode === 'paced' ? 100 : 1000) === 99) timed('openAndQuery', () => { const o = L.open(file, { busy: 5000 }); o.prepare('SELECT max(id) FROM urls').get(); o.close(); });
}
console.log(JSON.stringify({ mode, busyErrors: busy, errors: errors.slice(0, 5), stats }));
db.close();
