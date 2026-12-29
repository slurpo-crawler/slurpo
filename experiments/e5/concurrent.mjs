// Writer at full speed in this process, reader in another. Then WAL growth with a long-running reader.
import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import * as L from './lib.mjs';

const file = `${L.OUT}conc.db`;
const fresh = () => { L.remove(file); copyFileSync(`${L.OUT}full.db`, file); };
const yieldNow = () => new Promise((res) => setImmediate(res));

async function write(db, seconds, onTick) {
  const w = new L.Writer(db);
  const t0 = performance.now();
  let walMax = 0, maxTxnMs = 0, errors = 0;
  while (performance.now() - t0 < seconds * 1000) {
    const t = performance.now();
    try { w.batch(1000); } catch (e) { errors++; if (db.isTransaction) db.exec('ROLLBACK'); if (errors > 5) throw e; }
    maxTxnMs = Math.max(maxTxnMs, performance.now() - t);
    walMax = Math.max(walMax, L.size(file + '-wal'));
    onTick?.((performance.now() - t0) / 1000);
    await yieldNow();
  }
  return { rowsPerSec: Math.round(w.rows / ((performance.now() - t0) / 1000)), walMaxMB: +(walMax / 1e6).toFixed(1), maxTxnMs: Math.round(maxTxnMs), writerErrors: errors };
}

// 1. Reader in a second process. restartMB: the writer forces the WAL back to its start once it grows past this.
for (const [sync, mode, restartMB] of [['NORMAL', 'all', 0], ['FULL', 'all', 0], ['NORMAL', 'points', 0], ['NORMAL', 'paced', 0], ['NORMAL', 'all', 64]]) {
  fresh();
  const db = L.open(file, { sync, cacheKiB: 65536, jsl: 67108864 });
  let out = '';
  const child = spawn(process.execPath, [new URL('./reader.mjs', import.meta.url).pathname, file, '60', mode], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.on('data', (x) => { out += x; });
  const done = new Promise((res) => child.on('close', res));
  let restarts = 0, restartBusy = 0, maxRestartMs = 0;
  const writer = await write(db, 62, () => {
    if (!restartMB || L.size(file + '-wal') < restartMB * 1e6) return;
    const t = performance.now();
    const ck = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    maxRestartMs = Math.max(maxRestartMs, performance.now() - t);
    restarts++; restartBusy += ck.busy;
  });
  await done;
  console.log(JSON.stringify({ test: 'reader', sync, restartMB, restarts, restartBusy, maxRestartMs: Math.round(maxRestartMs), writer, reader: JSON.parse(out), load: L.load() }));
  db.close();
}

// 2. WAL growth. A read transaction is held from second 5 to second 25 of 40. Needs about 6 GB free.
// Set ONLY=reader to skip this part.
if (process.env.ONLY !== 'reader') for (const autockpt of [1000, 4000, 10000]) for (const jsl of [-1, 67108864]) for (const hold of [false, true]) {
  if (!hold && jsl !== -1) continue;
  fresh();
  const db = L.open(file, { cacheKiB: 65536, autockpt, jsl });
  const reader = L.open(file);
  let held = false, released = false, atRelease = 0;
  const writer = await write(db, 40, (s) => {
    if (hold && !held && s > 5) { held = true; reader.exec('BEGIN'); reader.prepare('SELECT max(id) FROM urls').get(); }
    if (held && !released && s > 25) { released = true; atRelease = L.size(file + '-wal'); reader.exec('COMMIT'); }
  });
  const walEnd = L.size(file + '-wal');
  const t = performance.now();
  const ck = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
  console.log(JSON.stringify({ test: 'wal', autockpt, jsl, longReader: hold, ...writer, walAtReleaseMB: +(atRelease / 1e6).toFixed(1), walEndMB: +(walEnd / 1e6).toFixed(1), truncateMs: Math.round(performance.now() - t), truncateBusy: ck.busy, walAfterTruncateMB: +(L.size(file + '-wal') / 1e6).toFixed(1), load: L.load() }));
  reader.close(); db.close();
}
L.remove(file);
