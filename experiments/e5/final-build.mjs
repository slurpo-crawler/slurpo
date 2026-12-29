// node final-build.mjs name sync cacheKiB checkpointFullfsync [fraction]
import * as F from './final-lib.mjs';
const { L, d } = F;
const [name, sync = 'NORMAL', cacheKiB = 65536, ckfull = 1, fraction = 1] = process.argv.slice(2);
const file = `${L.OUT}${name}.db`;
const o = { sync, cacheKiB: +cacheKiB, ckfull: +ckfull };
const db = F.create(file, o);
const w = new F.Crawler(db, d.TOTAL * fraction);
const ck = F.checkpointer(db);
const last = d.FETCHED * fraction;
const t0 = performance.now();
const tenths = [];
let mark = { t: t0, u: 0, s: 0 }, walMax = 0, slowest = 0;
while (w.saved < last) {
  const a = performance.now();
  if (w.step() === null) throw new Error('queue ran empty');
  slowest = Math.max(slowest, performance.now() - a);
  ck.tick();
  if (w.saved % 500 === 0) walMax = Math.max(walMax, L.size(file + '-wal'));
  if (w.saved % (last / 10) === 0) {
    const t = performance.now();
    tenths.push({ saved: w.saved, urls: w.urls, urlsPerSec: Math.round((w.urls - mark.u) / (t - mark.t) * 1000), savedPerSec: Math.round((w.saved - mark.s) / (t - mark.t) * 1000) });
    mark = { t, u: w.urls, s: w.saved };
  }
}
const seconds = (performance.now() - t0) / 1000;
const walEnd = L.size(file + '-wal');
const c = performance.now();
db.close();
console.log(JSON.stringify({ name, ...o, fraction: +fraction, urls: w.urls, links: w.links, saved: w.saved, merged: w.merged, seconds: +seconds.toFixed(1),
  urlsPerSec: Math.round(w.urls / seconds), savedPerSec: Math.round(w.saved / seconds), txPerSec: Math.round(w.saved * 3 / seconds),
  claimS: Math.round(w.ms[0] / 1000), pathS: Math.round(w.ms[1] / 1000), saveS: Math.round(w.ms[2] / 1000), slowestUrlMs: +slowest.toFixed(1),
  dbMB: +(L.size(file) / 1e6).toFixed(1), walMaxMB: +(walMax / 1e6).toFixed(1), walEndMB: +(walEnd / 1e6).toFixed(1), closeMs: Math.round(performance.now() - c),
  checkpoints: ck.stats, peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024), load: L.load(), tenths }));
