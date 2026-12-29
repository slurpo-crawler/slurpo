import { DatabaseSync } from "node:sqlite";
import { readFileSync, rmSync } from "node:fs";
const f = new URL("./t1.db", import.meta.url).pathname;
for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
const db = new DatabaseSync(f);
for (const p of ["journal_mode = WAL", "synchronous = NORMAL", "busy_timeout = 5000", "cache_size = -65536", "wal_autocheckpoint = 1000", "journal_size_limit = 67108864", "checkpoint_fullfsync = ON", "foreign_keys = OFF", "application_id = 1397511504"]) {
  const r = db.prepare("PRAGMA " + p).all();
  console.log("PRAGMA", p, "->", JSON.stringify(r));
}
db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
console.log("schema ok; sqlite", db.prepare("select sqlite_version() v").get().v);
const plan = (sql, ...a) => console.log(sql.replace(/\s+/g, " ").trim(), "\n   =>", db.prepare("EXPLAIN QUERY PLAN " + sql).all(...a).map(r => r.detail).join(" | "));
// fill
const N = 200000;
db.exec("BEGIN");
const insH = db.prepare("INSERT INTO hosts(host) VALUES (?)");
for (let h = 0; h < 50; h++) insH.run(`h${h}.example`);
const ins = db.prepare("INSERT INTO urls(url, host_id, kind, state, due, depth, discovered_at) VALUES (?,?,?,?,?,?,?)");
for (let i = 0; i < N; i++) {
  const host = 1 + (i % 50 === 0 ? (i / 50) % 50 : 0) ; // most on host 1
  const due = i % 3 === 0 ? 1 : null;
  ins.run(`https://h${host - 1}.example/p/${i}`, host, 1, due ? 0 : 6, due, 1 + (i % 5), Date.now());
}
db.exec("COMMIT");
db.exec("ANALYZE");
plan("UPDATE urls SET due = 2 WHERE id = (SELECT id FROM urls WHERE due = 1 AND host_id = ? ORDER BY depth, id LIMIT 1) RETURNING id, url, depth", 1);
plan("SELECT id FROM urls WHERE due = 1 AND host_id = ? ORDER BY depth, id LIMIT 1", 1);
plan("SELECT min(host_id) AS h FROM urls WHERE due = 1 AND host_id > ?", 0);
plan("SELECT due, count(*) FROM urls WHERE due IS NOT NULL GROUP BY due");
plan("UPDATE urls SET due = 1 WHERE due = 2");
plan("SELECT state, count(*) FROM urls GROUP BY state");
plan("SELECT 1 FROM urls WHERE due = 1 LIMIT 1");
plan("SELECT id FROM urls WHERE target_id = ?", 5);
plan("SELECT id, url FROM urls WHERE state = ? AND id > ? ORDER BY id LIMIT 500", 4, 0);
plan("SELECT * FROM files WHERE url_id > ? ORDER BY url_id LIMIT 1000", 0);
plan("SELECT key FROM paths WHERE key > ? AND key < ? LIMIT 1", "a/b/", "a/b0");
plan("SELECT l.seq, l.kind, l.to_id, t.state, t.target_id, t.path, t.hash IS NOT NULL AS held, t.url FROM links l JOIN urls t ON t.id = l.to_id WHERE l.from_id = ? ORDER BY l.seq", 1);
plan("SELECT DISTINCT from_id FROM links WHERE to_id = ?", 1);
// timing
const claim = db.prepare("UPDATE urls SET due = 2 WHERE id = (SELECT id FROM urls WHERE due = 1 AND host_id = ? ORDER BY depth, id LIMIT 1) RETURNING id, url, depth");
let t = process.hrtime.bigint();
let got = 0, last;
for (let i = 0; i < 20000; i++) { const r = claim.get(1); if (r) { got++; last = r; } }
console.log("claimNext x20000:", Number(process.hrtime.bigint() - t) / 1e6, "ms; got", got, "last", JSON.stringify(last));
const nh = db.prepare("SELECT min(host_id) AS h FROM urls WHERE due = 1 AND host_id > ?");
t = process.hrtime.bigint(); let hs = []; let c = 0; for (;;) { const r = nh.get(c); if (r.h == null) break; hs.push(r.h); c = r.h; }
console.log("nextHosts loose scan:", hs.length, "hosts in", Number(process.hrtime.bigint() - t) / 1e6, "ms");
t = process.hrtime.bigint();
console.log(JSON.stringify(db.prepare("SELECT state, count(*) n FROM urls GROUP BY state").all()), Number(process.hrtime.bigint() - t) / 1e6, "ms");
t = process.hrtime.bigint();
console.log(JSON.stringify(db.prepare("SELECT due, count(*) n FROM urls WHERE due IS NOT NULL GROUP BY due").all()), Number(process.hrtime.bigint() - t) / 1e6, "ms");
// upsert pattern
const up = db.prepare("INSERT INTO urls(url, host_id, kind, state, due, depth, discovered_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(url) DO NOTHING RETURNING id");
console.log("insert new ->", JSON.stringify(up.get("https://h0.example/new", 1, 1, 0, 1, 2, 1)), " insert existing ->", JSON.stringify(up.get("https://h0.example/new", 1, 1, 0, 1, 2, 1)));
// strict typing check
try { db.prepare("INSERT INTO urls(url, host_id, kind, state, depth, discovered_at) VALUES (?,?,?,?,?,?)").run("https://x/", "abc", 1, 0, 0, 1); console.log("STRICT did not reject"); } catch (e) { console.log("STRICT rejects text in INTEGER:", e.message); }
try { db.prepare("INSERT INTO urls(url, host_id, kind, state, depth, discovered_at) VALUES (?,?,?,?,?,?)").run("https://y/", 1, 1, 0, 0, 1.5); console.log("STRICT did not reject 1.5"); } catch (e) { console.log("STRICT rejects 1.5 in INTEGER:", e.message); }
console.log("checkpoint:", JSON.stringify(db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get()));
console.log("truncate:", JSON.stringify(db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get()));
db.close();
