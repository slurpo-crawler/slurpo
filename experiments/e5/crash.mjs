// Kills a busy writer with SIGKILL 20 times per synchronous setting and checks the database after each kill.
import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import * as L from './lib.mjs';
import { rng } from './data.mjs';

const KILLS = Number(process.env.KILLS ?? 20);
const writer = new URL('./crash-writer.mjs', import.meta.url).pathname;
const r = rng(Date.now() >>> 0);

for (const sync of ['NORMAL', 'FULL']) {
  const file = `${L.OUT}crash.db`;
  L.remove(file);
  copyFileSync(`${L.OUT}full.db`, file);
  let db = L.open(file);
  db.exec('CREATE TABLE crash_batches (n INTEGER PRIMARY KEY, urls INTEGER, links INTEGER, updates INTEGER, first_page INTEGER, last_page INTEGER)');
  db.close();
  let next = 1;
  for (let k = 1; k <= KILLS; k++) {
    const batch = k % 4 === 0 ? 100_000 : 1000;   // every fourth run: a transaction too big for the page cache
    const child = spawn(process.execPath, [writer, file, sync, String(batch), String(next)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let log = '';
    child.stdout.on('data', (x) => { log += x; });
    const exit = new Promise((res) => child.on('close', (code, signal) => res(signal ?? code)));
    // Count the delay from the first commit, so a kill never lands before the writer has started.
    await new Promise((res) => { const t = setInterval(() => { if (log.includes('commit') || child.exitCode !== null) { clearInterval(t); res(); } }, 5); });
    const delay = Math.round(r() * 3000);
    await new Promise((res) => setTimeout(res, delay));
    child.kill('SIGKILL');
    const signal = await exit;
    const last = (word) => Number([...log.matchAll(new RegExp(`${word} (\\d+)`, 'g'))].at(-1)?.[1] ?? 0);
    const acked = last('commit'), begun = last('begin');
    const walMB = +(L.size(file + '-wal') / 1e6).toFixed(1);

    const t = performance.now();
    db = L.open(file);
    const stored = db.prepare('SELECT coalesce(max(n), 0) v FROM crash_batches').get().v;
    const recoverMs = Math.round(performance.now() - t);
    if (process.env.SABOTAGE) db.exec("DELETE FROM links WHERE from_id = (SELECT max(from_id) FROM links) AND seq = 0");   // proves the check can fail
    const integrity = db.prepare('PRAGMA integrity_check').all().map((x) => x.integrity_check).join('; ');
    const fk = db.prepare('PRAGMA foreign_key_check').all().length;
    // Every batch from this database's life must match what its marker row says it wrote.
    const bad = db.prepare(`
      WITH u AS (SELECT discovered_at n, count(*) c FROM urls WHERE discovered_at BETWEEN 1 AND 1000000 GROUP BY 1),
           f AS (SELECT fetched_at n, count(*) c FROM urls WHERE fetched_at BETWEEN 1 AND 1000000 GROUP BY 1)
      SELECT b.n FROM crash_batches b LEFT JOIN u USING (n) LEFT JOIN f USING (n)
      WHERE coalesce(u.c, 0) <> b.urls OR coalesce(f.c, 0) <> b.updates
         OR (SELECT count(*) FROM links WHERE from_id BETWEEN b.first_page AND b.last_page) <> b.links`).all().map((x) => x.n);
    // And nothing may exist that no marker accounts for.
    const orphan = db.prepare(`SELECT
        (SELECT count(*) FROM urls WHERE discovered_at > :s AND discovered_at <= 1000000) +
        (SELECT count(*) FROM urls WHERE fetched_at > :s AND fetched_at <= 1000000) +
        (SELECT count(*) FROM links WHERE from_id > coalesce((SELECT max(last_page) FROM crash_batches), 400000)) v`).get({ s: stored }).v;
    const dangling = db.prepare('SELECT count(*) v FROM links l WHERE l.from_id > 400000 AND NOT EXISTS (SELECT 1 FROM urls WHERE id = l.to_id)').get().v;
    db.close();
    console.log(JSON.stringify({ sync, kill: k, batchRows: batch, delayMs: delay, signal, acked, begun, stored, lostCommitted: Math.max(0, acked - stored), inFlightLost: begun > stored ? 1 : 0, committedNotAcked: Math.max(0, stored - acked), walMB, recoverMs, integrity, fkViolations: fk, incompleteBatches: bad.length, orphanRows: orphan, danglingLinks: dangling }));
    next = stored + 1;
  }
  L.remove(file);
}
