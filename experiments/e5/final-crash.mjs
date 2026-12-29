// Kills the crawl writer with SIGKILL 20 times per synchronous setting and checks the database after each kill.
import { spawn } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import * as F from './final-lib.mjs';
const { L, d } = F;
const KILLS = Number(process.env.KILLS ?? 20);
const writer = new URL('./final-crash-writer.mjs', import.meta.url).pathname;
const r = d.rng(Date.now() >>> 0);
// The invariants of section 4, and "an answer and all that follows from it are one transaction". Each counts broken rows.
const CHECKS = {
  dueOnEnded: 'SELECT count(*) v FROM urls WHERE due IS NOT NULL AND state IN (4, 7, 8)',
  savedWithoutCopy: 'SELECT count(*) v FROM urls WHERE (state = 1) <> (store IS NOT NULL) OR (store IS NOT NULL AND (hash IS NULL OR size IS NULL OR path IS NULL))',
  pathMismatch: 'SELECT (SELECT count(*) FROM urls u LEFT JOIN paths p ON p.url_id = u.id WHERE u.path IS NOT NULL AND (p.path IS NULL OR p.path <> u.path)) + (SELECT count(*) FROM paths p LEFT JOIN urls u ON u.id = p.url_id WHERE u.path IS NOT p.path) v',
  linksWithoutKey: 'SELECT count(*) v FROM (SELECT DISTINCT from_id FROM links) l LEFT JOIN urls u ON u.id = l.from_id WHERE u.links_key IS NULL',
  linkToNothing: 'SELECT count(*) v FROM links l WHERE NOT EXISTS (SELECT 1 FROM urls WHERE id = l.to_id)',
  noHost: 'SELECT count(*) v FROM urls u WHERE NOT EXISTS (SELECT 1 FROM hosts WHERE id = u.host_id)',
  halfSavedDocument: 'SELECT count(*) v FROM urls u WHERE u.state = 1 AND (SELECT count(*) FROM links WHERE from_id = u.id) <> 12 + (u.id & 1)',
  halfSitemap: 'SELECT count(*) v FROM urls u WHERE u.state = 2 AND (SELECT count(*) FROM links WHERE from_id = u.id) <> 50000',
};
for (const sync of ['NORMAL', 'FULL']) {
  const file = `${L.OUT}crash.db`;
  L.remove(file);
  copyFileSync(`${L.OUT}final.db`, file);
  for (let k = 1; k <= KILLS; k++) {
    const sitemap = k % 4 === 0 ? 1 : 0;
    let db = F.open(file);
    const before = db.prepare('SELECT count(*) v FROM urls WHERE state = 1').get().v;
    db.close();
    const child = spawn(process.execPath, [writer, file, sync, String(sitemap)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let log = '';
    child.stdout.on('data', (x) => { log += x; });
    const exit = new Promise((res) => child.on('close', (code, signal) => res(signal ?? code)));
    // Count the delay from the first sign of work, so a kill never lands before the writer has started.
    await new Promise((res) => { const t = setInterval(() => { if (log.length || child.exitCode !== null) { clearInterval(t); res(); } }, 5); });
    const delay = Math.round(r() * (sitemap ? 1500 : 3000));
    await new Promise((res) => setTimeout(res, delay));
    child.kill('SIGKILL');
    const signal = await exit;
    const acked = [...log.matchAll(/^saved (\d+)$/gm)].map((m) => +m[1]);
    const mapBegun = /^map-begin/m.test(log), mapAcked = /^map-commit (\d+)$/m.exec(log);
    const walMB = +(L.size(file + '-wal') / 1e6).toFixed(1);

    let t = performance.now();
    db = F.open(file);
    const fetching = db.prepare('SELECT count(*) v FROM urls WHERE due = 2').get().v;
    const recoverMs = Math.round(performance.now() - t);
    t = performance.now();
    const quick = db.prepare('PRAGMA quick_check').all().map((x) => x.quick_check).join('; ');
    const quickMs = Math.round(performance.now() - t);
    const integrity = db.prepare('PRAGMA integrity_check').all().map((x) => x.integrity_check).join('; ');
    const fk = db.prepare('PRAGMA foreign_key_check').all().length;
    if (process.env.SABOTAGE) db.exec('DELETE FROM links WHERE from_id = (SELECT max(id) FROM urls WHERE state = 1) AND seq = 0'); // proves the checks can fail
    const broken = Object.fromEntries(Object.entries(CHECKS).map(([n, sql]) => [n, db.prepare(sql).get().v]).filter(([, v]) => v !== 0));
    const isSaved = db.prepare('SELECT state FROM urls WHERE id = ?');
    let lost = acked.filter((id) => isSaved.get(id)?.state !== 1).length;
    let mapState = null;
    if (mapBegun) {
      mapState = isSaved.get(+/^map-begin (\d+)$/m.exec(log)[1]).state === 2 ? 'whole' : 'absent';
      if (mapAcked && mapState !== 'whole') lost++;
    }
    const after = db.prepare('SELECT count(*) v FROM urls WHERE state = 1').get().v;
    db.exec('UPDATE urls SET due = 1 WHERE due = 2');   // what startRun does
    db.close();
    console.log(JSON.stringify({ sync, kill: k, sitemap: mapState, delayMs: delay, signal, savedAcked: acked.length, savedStored: after - before, committedNotAcked: after - before - acked.length, lostCommitted: lost, fetchingLeft: fetching, walMB, recoverMs, quickMs, quick, integrity, fkViolations: fk, broken }));
  }
  L.remove(file);
}
