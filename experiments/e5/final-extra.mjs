// A 50,000-entry sitemap in one transaction, and the cost of a checkpoint with and without checkpoint_fullfsync.
import { copyFileSync } from 'node:fs';
import * as F from './final-lib.mjs';
const { L, d } = F;
const file = `${L.OUT}x.db`;
const fresh = () => { L.remove(file); copyFileSync(`${L.OUT}final.db`, file); };
const ms = (fn) => { const t = performance.now(); fn(); return Math.round(performance.now() - t); };

for (const ckfull of [1, 0]) for (const known of [false, true, false, true, false, true]) {
  fresh();
  const db = F.open(file, { ckfull });
  const c = new F.Crawler(db);
  const row = c.claimNext();
  const first = known ? 100_000 : c.known + 1;
  let walBefore = L.size(file + '-wal');
  const txnMs = ms(() => c.tx(() => {
    db.prepare("UPDATE urls SET state = 2, due = NULL, outcome = 'saved', links_key = 'k1' WHERE id = ?").run(row.id);
    c.s.unlink.run(row.id);
    for (let i = 0; i < 50_000; i++) c.s.link.run(row.id, i, c.discover(first + i, 1, row.id, 5), 8);
  }));
  const walMB = +(L.size(file + '-wal') / 1e6).toFixed(1);
  const nextCommitMs = ms(() => c.step());
  const truncateMs = ms(() => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'));
  console.log(JSON.stringify({ test: 'sitemap', ckfull, entries: known ? 'all known' : 'all new', newUrls: c.urls, txnMs, walBeforeMB: +(walBefore / 1e6).toFixed(1), walMB, nextUrlMs: nextCommitMs, truncateMs, walAfterMB: L.size(file + '-wal') / 1e6, peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024), load: L.load() }));
  db.close();
}

// Checkpoints of about 1,000 frames and of 60 s of a polite crawl (about 60 saved URLs), timed by hand.
for (const urlsPer of [1, 60, 100]) for (const ckfull of [1, 0, 1, 0]) {
  fresh();
  const db = F.open(file, { ckfull, autockpt: 0 });
  const c = new F.Crawler(db);
  const times = [], frames = [];
  for (let i = 0; i < 60; i++) {
    for (let k = 0; k < urlsPer; k++) c.step();
    const t = performance.now();
    const r = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
    times.push(performance.now() - t); frames.push(r.log - r.checkpointed === 0 ? r.log : -1);
  }
  times.sort((a, b) => a - b);
  console.log(JSON.stringify({ test: 'checkpoint', ckfull, urlsPer, medianMs: +times[30].toFixed(2), p90Ms: +times[54].toFixed(2), maxMs: +times[59].toFixed(2), medianFrames: frames.sort((a, b) => a - b)[30], load: L.load() }));
  db.close();
}
L.remove(file);
