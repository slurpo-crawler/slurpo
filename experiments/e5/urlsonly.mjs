// URL discovery alone (insert or ignore, no links, no updates): 500,000 rows.
import * as L from './lib.mjs';
import { TOTAL } from './data.mjs';
for (const batch of [100, 1000, 10000]) for (const sync of ['NORMAL', 'FULL']) {
  const file = `${L.OUT}urls.db`;
  const db = L.create(file, 'norowid', { sync, cacheKiB: 65536 });
  const w = new L.Writer(db);
  const t = performance.now();
  let id = w.known;
  while (id < TOTAL) {
    db.exec('BEGIN IMMEDIATE');
    for (let i = 0; i < batch && id < TOTAL; i++) w.discover(++id);
    db.exec('COMMIT');
  }
  console.log(JSON.stringify({ sync, batch, urlsPerSec: Math.round(TOTAL / ((performance.now() - t) / 1000)), load: L.load() }));
  db.close(); L.remove(file);
}
