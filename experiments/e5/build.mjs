// node build.mjs name sync batch [cacheKiB] [variant] [fraction] [fullfsync]
import { closeSync, openSync } from 'node:fs';
import * as L from './lib.mjs';
import { FETCHED, TOTAL } from './data.mjs';

const [name, sync, batch, cacheKiB = 0, variant = 'norowid', fraction = 1, fullfsync = 0] = process.argv.slice(2);
const file = `${L.OUT}${name}.db`;
const db = L.create(file, variant, { sync, cacheKiB: +cacheKiB, fullfsync: +fullfsync });
const t0 = process.hrtime.bigint();
const sec = () => Number(process.hrtime.bigint() - t0) / 1e9;
const w = new L.Writer(db, TOTAL * fraction);
const last = FETCHED * fraction;
const tenths = [];
let walMax = 0, txns = 0, mark = { t: 0, u: 0, r: 0 }, next = last / 10, maxCommitMs = 0;
while (w.page <= last) {
  const a = performance.now();
  w.batch(+batch, last);
  maxCommitMs = Math.max(maxCommitMs, performance.now() - a);
  txns++;
  if (txns % 20 === 0) walMax = Math.max(walMax, L.size(file + '-wal'));
  if (w.page > next) {
    const t = sec();
    tenths.push({ pages: w.page - 1, urls: w.urls, rowsPerSec: Math.round((w.rows - mark.r) / (t - mark.t)), urlsPerSec: Math.round((w.urls - mark.u) / (t - mark.t)) });
    mark = { t, u: w.urls, r: w.rows };
    next += last / 10;
  }
}
const seconds = sec();
const walEnd = L.size(file + '-wal');
const c = performance.now();
db.close();
const closeMs = performance.now() - c;
console.log(JSON.stringify({
  name, sync, batch: +batch, cacheKiB: +cacheKiB, variant, fraction: +fraction, fullfsync: +fullfsync,
  urls: w.urls, links: w.links, updates: w.updates, txns, seconds: +seconds.toFixed(1),
  urlsPerSec: Math.round(w.urls / seconds), linksPerSec: Math.round(w.links / seconds), rowsPerSec: Math.round(w.rows / seconds),
  slowestTxnMs: +maxCommitMs.toFixed(1), dbMB: +(L.size(file) / 1e6).toFixed(1), walMaxMB: +(walMax / 1e6).toFixed(1), walEndMB: +(walEnd / 1e6).toFixed(1),
  closeMs: Math.round(closeMs), peakRssMB: +(process.resourceUsage().maxRSS / 1024).toFixed(0), load: L.load(), tenths,
}));
