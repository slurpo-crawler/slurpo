// Two follow-ups to final-concurrent.mjs, which grew the WAL to gigabytes:
// policy "size": RESTART as soon as the WAL file passes the limit, looked at after every URL (not only every 60 s);
// rate 20: the writer held to 20 URLs a second (20 hosts at one request a second), with the specification's 60 s policy.
import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import * as F from './final-lib.mjs';
const { L } = F;
const file = `${L.OUT}conc.db`;
const SECONDS = 130;
for (const [mode, policy, rate] of [['saturate', 'size', 0], ['paced', 'size', 0], ['saturate', 'spec', 20], ['paced', 'spec', 20]]) {
  L.remove(file);
  copyFileSync(`${L.OUT}final.db`, file);
  const db = F.open(file);
  const c = new F.Crawler(db);
  const spec = F.checkpointer(db);
  const size = { restarts: 0, restartBusy: 0, restartMaxMs: 0 };
  let out = '';
  const child = spawn(process.execPath, [new URL('./final-reader.mjs', import.meta.url).pathname, file, String(SECONDS), mode], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.on('data', (x) => { out += x; });
  const done = new Promise((res) => child.on('close', res));
  const t0 = performance.now();
  let walMax = 0, maxUrlMs = 0, errors = 0, lastTry = 0;
  while (performance.now() - t0 < (SECONDS + 2) * 1000) {
    const t = performance.now();
    try { c.step(); } catch (e) { errors++; if (db.isTransaction) db.exec('ROLLBACK'); if (errors > 5) throw e; }
    let wal = L.size(file + '-wal');
    if (policy === 'spec') spec.tick();
    else if (wal > 70e6 && t - lastTry > 1000) {
      lastTry = t;
      const a = performance.now();
      db.exec('PRAGMA busy_timeout=1000');
      size.restartBusy += db.prepare('PRAGMA wal_checkpoint(RESTART)').get().busy;
      db.exec('PRAGMA busy_timeout=5000');
      size.restarts++;
      size.restartMaxMs = Math.max(size.restartMaxMs, Math.round(performance.now() - a));
    }
    maxUrlMs = Math.max(maxUrlMs, performance.now() - t);
    walMax = Math.max(walMax, wal);
    if (rate) await new Promise((res) => setTimeout(res, Math.max(0, t0 + c.saved * 1000 / rate - performance.now())));
  }
  await done;
  console.log(JSON.stringify({ mode, policy, rate, writer: { savedPerSec: Math.round(c.saved / (SECONDS + 2)), walMaxMB: +(walMax / 1e6).toFixed(1), slowestUrlMs: Math.round(maxUrlMs), errors, checkpoints: policy === 'spec' ? spec.stats : size }, reader: JSON.parse(out), load: L.load() }));
  db.close();
}
L.remove(file);
