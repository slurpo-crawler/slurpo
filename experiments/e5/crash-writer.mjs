// node crash-writer.mjs file sync batch firstBatchNumber: writes until killed.
import { writeSync } from 'node:fs';
import * as L from './lib.mjs';
const [file, sync, batch, first] = process.argv.slice(2);
const db = L.open(file, { sync, cacheKiB: 65536 });
const w = new L.Writer(db);
const note = db.prepare('INSERT INTO crash_batches VALUES (?, ?, ?, ?, ?, ?)');
for (let n = +first; ; n++) {
  const before = { urls: w.urls, links: w.links, updates: w.updates, page: w.page };
  w.tag = n;   // stored in discovered_at and fetched_at of every row this batch writes
  db.exec('BEGIN IMMEDIATE');
  writeSync(1, `begin ${n}\n`);
  const start = w.rows;
  while (w.rows - start < +batch) w.doPage();
  note.run(n, w.urls - before.urls, w.links - before.links, w.updates - before.updates, before.page, w.page - 1);
  db.exec('COMMIT');
  writeSync(1, `commit ${n}\n`);
}
