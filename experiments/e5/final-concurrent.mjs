// The crawl writer at full speed, with the checkpoint policy of section 14, and a reader in a second process.
import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import * as F from './final-lib.mjs';
const { L } = F;
const file = `${L.OUT}conc.db`;
const SECONDS = 150;   // long enough for two of the 60 s checkpoints
for (const [mode, ckfull] of [['paced', 1], ['saturate', 1], ['saturate', 0]]) {
  L.remove(file);
  copyFileSync(`${L.OUT}final.db`, file);
  const db = F.open(file, { ckfull });
  const c = new F.Crawler(db);
  const ck = F.checkpointer(db);
  let out = '';
  const child = spawn(process.execPath, [new URL('./final-reader.mjs', import.meta.url).pathname, file, String(SECONDS), mode], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.on('data', (x) => { out += x; });
  const done = new Promise((res) => child.on('close', res));
  const t0 = performance.now();
  let walMax = 0, maxUrlMs = 0, errors = 0;
  while (performance.now() - t0 < (SECONDS + 2) * 1000) {
    const t = performance.now();
    try { c.step(); } catch (e) { errors++; if (db.isTransaction) db.exec('ROLLBACK'); if (errors > 5) throw e; }
    ck.tick();
    maxUrlMs = Math.max(maxUrlMs, performance.now() - t);
    if (c.saved % 50 === 0) { walMax = Math.max(walMax, L.size(file + '-wal')); await new Promise((res) => setImmediate(res)); }
  }
  await done;
  console.log(JSON.stringify({ mode, ckfull, writer: { savedPerSec: Math.round(c.saved / (SECONDS + 2)), urlsPerSec: Math.round(c.urls / (SECONDS + 2)), walMaxMB: +(walMax / 1e6).toFixed(1), slowestUrlMs: Math.round(maxUrlMs), errors, checkpoints: ck.stats }, reader: JSON.parse(out), load: L.load() }));
  db.close();
}
L.remove(file);
