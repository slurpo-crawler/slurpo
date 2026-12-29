import { DatabaseSync } from "node:sqlite";
import { readFileSync, rmSync, statSync } from "node:fs";
const ms = (t) => (Number(process.hrtime.bigint() - t) / 1e6).toFixed(1) + " ms";
for (const withState of [true, false]) {
  const f = new URL(`./t2-${withState}.db`, import.meta.url).pathname;
  for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
  const db = new DatabaseSync(f);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -65536;");
  let sql = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
  if (!withState) sql = sql.replace("CREATE INDEX urls_state  ON urls(state);", "");
  db.exec(sql);
  const N = 300000;
  const ins = db.prepare("INSERT INTO urls(url, host_id, kind, state, due, depth, via_id, reason, discovered_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(url) DO NOTHING RETURNING id");
  let t = process.hrtime.bigint();
  for (let b = 0; b < N; b += 150) {
    db.exec("BEGIN IMMEDIATE");
    for (let i = b; i < b + 150; i++) {
      const due = i % 4 === 0 ? 1 : null;
      ins.get(`https://www.example.com/truyen/${(i * 2654435761 % 4294967296).toString(36)}/chuong-${i}/`, 1 + (i % 7), 1, due ? 0 : 6, due, 1 + (i % 5), b || null, due ? "scope" : "out-of-scope", 1767000000000);
    }
    db.exec("COMMIT");
  }
  console.log(`index urls_state=${withState}: insert ${N} rows, 150 per txn:`, ms(t), `(${Math.round(N / (Number(process.hrtime.bigint() - t) / 1e9))} rows/s)`);
  // state changes: claim then save, one txn each
  const claim = db.prepare("UPDATE urls SET due = 2 WHERE id = (SELECT id FROM urls WHERE due = 1 AND host_id = ? ORDER BY depth, id LIMIT 1) RETURNING id");
  const save = db.prepare("UPDATE urls SET state = 1, due = NULL, status = 200, media_type = 'image/png', store = 1, hash = ?, size = ?, path = ?, fetched_at = ?, run = 1 WHERE id = ?");
  const pth = db.prepare("INSERT INTO paths(key, path, url_id, attempt) VALUES (?,?,?,0)");
  const h = new Uint8Array(32);
  t = process.hrtime.bigint();
  const M = 20000;
  for (let i = 0; i < M; i++) {
    const r = claim.get(1 + (i % 7));
    db.exec("BEGIN IMMEDIATE");
    const p = `www.example.com/img/${r.id}.png`;
    pth.run(p, p, r.id);
    save.run(h, 1234, p, 1767000000000, r.id);
    db.exec("COMMIT");
  }
  console.log(`  claim + save (2 txns) x${M}:`, ms(t), `(${Math.round(M / (Number(process.hrtime.bigint() - t) / 1e9))} URLs/s)`);
  for (let k = 0; k < 2; k++) { t = process.hrtime.bigint(); const r = db.prepare("SELECT state, count(*) n FROM urls GROUP BY state").all(); console.log("  counts by state:", ms(t), JSON.stringify(r)); }
  t = process.hrtime.bigint(); db.prepare("SELECT max(fetched_at) m FROM urls").get(); console.log("  max(fetched_at) full scan:", ms(t));
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  console.log("  file size MB:", (statSync(f).size / 1048576).toFixed(1));
  db.close();
}
