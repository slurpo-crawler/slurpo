// Ruling 5: does a partial index make a page of the file index cost the same
// whatever share of documents is localised? Scratch check, node:sqlite only.
import { DatabaseSync } from "node:sqlite";
import { rmSync } from "node:fs";
import { randomBytes } from "node:crypto";

const N = Number(process.argv[2] ?? 500000);
const D = Number(process.argv[3] ?? 5);      // one fetched URL in D is a direct file; 0 for none
const WITH_TYPE = process.argv[4] === "type";
const f = new URL("./files.db", import.meta.url).pathname;
for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
const db = new DatabaseSync(f);
for (const p of ["journal_mode = WAL", "synchronous = NORMAL", "cache_size = -65536"]) db.exec("PRAGMA " + p);

db.exec(`
CREATE TABLE urls (
  id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, host_id INTEGER NOT NULL, kinds INTEGER NOT NULL DEFAULT 0,
  state INTEGER NOT NULL, due INTEGER, redo INTEGER NOT NULL DEFAULT 0, depth INTEGER, chain INTEGER, hops INTEGER,
  via_id INTEGER, source INTEGER, reason TEXT, detail TEXT, rule INTEGER, outcome TEXT, status INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0, marks INTEGER NOT NULL DEFAULT 0, target_id INTEGER, etag TEXT, last_modified TEXT,
  sitemap_lastmod TEXT, sitemap_time INTEGER, media_type TEXT, charset TEXT, store INTEGER, hash BLOB, size INTEGER,
  path TEXT, links_key TEXT, out_hash BLOB, out_size INTEGER, discovered_at INTEGER NOT NULL, fetched_at INTEGER,
  localized_at INTEGER, run INTEGER
) STRICT;
CREATE INDEX urls_due ON urls(due, host_id, ((kinds & 2) = 0), depth, id) WHERE due IS NOT NULL;
CREATE TABLE moves (id INTEGER PRIMARY KEY, url_id INTEGER NOT NULL, old_path TEXT NOT NULL, new_path TEXT, hash BLOB) STRICT;

-- the view as the specification had it
CREATE VIEW files_old AS
SELECT u.id AS url_id, u.url AS url, u.kinds AS kinds, u.media_type AS media_type, u.charset AS charset, u.path AS path,
       CASE u.store WHEN 2 THEN u.out_hash ELSE u.hash END AS hash, CASE u.store WHEN 2 THEN u.out_size ELSE u.size END AS size,
       u.store AS store, u.hash AS source_hash, u.size AS source_size, u.fetched_at AS fetched_at, u.localized_at AS localized_at
FROM urls u
WHERE u.path IS NOT NULL
  AND ((u.store = 1 AND u.hash IS NOT NULL) OR (u.store = 2 AND u.out_hash IS NOT NULL))
  AND u.id NOT IN (SELECT url_id FROM moves);
`);

// Data shaped like E5's: 80% of the URLs fetched, one in five of those a direct file, the rest documents; 20% queued.
const rnd = (() => { let s = 12345; return () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff); })();
const word = (n) => randomBytes(n).toString("hex").slice(0, n);
const ins = db.prepare(`INSERT INTO urls(url, host_id, kinds, state, due, depth, chain, hops, media_type, charset, store, hash, size, path, links_key, discovered_at, fetched_at, run)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const t0 = Date.now();
db.exec("BEGIN");
const docs = [];
for (let i = 1; i <= N; i++) {
  const url = `https://host${i % 20}.example/` + word(40 + Math.floor(rnd() * 60));
  if (i % 5 === 0) { ins.run(url, i % 20 + 1, 1, 0, 1, 3, 0, 0, null, null, null, null, null, null, null, 1, null, null); continue; }  // queued
  const direct = D > 0 && i % D === 1;
  const path = `host${i % 20}.example/` + word(30 + Math.floor(rnd() * 60)) + (direct ? ".png" : ".html");
  ins.run(url, i % 20 + 1, direct ? 2 : 1, 1, null, 3, direct ? 1 : 0, 0, direct ? "image/png" : "text/html", direct ? null : "utf-8",
    direct ? 1 : 2, randomBytes(32), 20000, path, direct ? null : "1", 1, 2, 1);
  if (!direct) docs.push(i);
  if (i % 50000 === 0) { db.exec("COMMIT; BEGIN"); }
}
db.exec("COMMIT");
console.log(`built ${N} rows in ${((Date.now() - t0) / 1000).toFixed(1)} s; documents ${docs.length}`);

const cols = "url_id, url, kinds, media_type, charset, path, hash, size, store, source_hash, source_size, fetched_at, localized_at";
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
function bench(label, view, extra = "", args = []) {
  const q = db.prepare(`SELECT ${cols} FROM ${view} WHERE url_id > ? ${extra} ORDER BY url_id LIMIT 1000`);
  const times = []; let rows = 0;
  for (let k = 0; k < 200; k++) {
    const after = Math.floor((k / 200) * N);
    const t = process.hrtime.bigint();
    const r = q.all(after, ...args);
    times.push(Number(process.hrtime.bigint() - t) / 1e6); rows += r.length;
  }
  times.sort((a, b) => a - b);
  console.log(`${label.padEnd(46)} median ${pct(times, 0.5).toFixed(2)} ms  p99 ${pct(times, 0.99).toFixed(2)}  max ${times.at(-1).toFixed(2)}  rows/page ${(rows / 200).toFixed(0)}`);
}
const plan = (label, sql, ...a) => console.log(label, "\n   =>", db.prepare("EXPLAIN QUERY PLAN " + sql).all(...a).map((r) => r.detail).join(" | "));

function localise(share) {
  db.exec("BEGIN");
  db.exec("UPDATE urls SET out_hash = NULL, out_size = NULL, localized_at = NULL WHERE out_hash IS NOT NULL");
  const up = db.prepare("UPDATE urls SET out_hash = ?, out_size = 21000, localized_at = 3 WHERE id = ?");
  const n = Math.floor(docs.length * share);
  for (let i = 0; i < n; i++) up.run(randomBytes(32), docs[i]);       // the first share of the documents, as a pass that was stopped
  db.exec("COMMIT");
}

console.log("\n== the old view, no index");
for (const share of [0, 0.5, 1]) { localise(share); bench(`old view, ${share * 100}% localised`, "files_old"); }
plan("old plan:", `SELECT ${cols} FROM files_old WHERE url_id > ? ORDER BY url_id LIMIT 1000`, 0);

console.log("\n== the new index and view");
let t = Date.now();
db.exec(`CREATE INDEX urls_files ON urls(id${WITH_TYPE ? ", media_type" : ""}) WHERE store = 1 OR out_hash IS NOT NULL;`);
console.log(`index built in ${Date.now() - t} ms (100% localised)`);
db.exec(`
CREATE VIEW files AS
SELECT u.id AS url_id, u.url AS url, u.kinds AS kinds, u.media_type AS media_type, u.charset AS charset, u.path AS path,
       CASE u.store WHEN 2 THEN u.out_hash ELSE u.hash END AS hash, CASE u.store WHEN 2 THEN u.out_size ELSE u.size END AS size,
       u.store AS store, u.hash AS source_hash, u.size AS source_size, u.fetched_at AS fetched_at, u.localized_at AS localized_at
FROM urls u INDEXED BY urls_files
WHERE (u.store = 1 OR u.out_hash IS NOT NULL)
  AND u.id NOT IN (SELECT url_id FROM moves);
CREATE VIEW files_free AS
SELECT u.id AS url_id, u.url AS url, u.kinds AS kinds, u.media_type AS media_type, u.charset AS charset, u.path AS path,
       CASE u.store WHEN 2 THEN u.out_hash ELSE u.hash END AS hash, CASE u.store WHEN 2 THEN u.out_size ELSE u.size END AS size,
       u.store AS store, u.hash AS source_hash, u.size AS source_size, u.fetched_at AS fetched_at, u.localized_at AS localized_at
FROM urls u
WHERE (u.store = 1 OR u.out_hash IS NOT NULL)
  AND u.id NOT IN (SELECT url_id FROM moves);
`);
plan("new plan:", `SELECT ${cols} FROM files WHERE url_id > ? ORDER BY url_id LIMIT 1000`, 0);
plan("new plan, planner left free (no INDEXED BY):", `SELECT ${cols} FROM files_free WHERE url_id > ? ORDER BY url_id LIMIT 1000`, 0);
plan("new plan with a media-type filter:", `SELECT ${cols} FROM files WHERE url_id > ? AND media_type IN (?, ?) ORDER BY url_id LIMIT 1000`, 0, "a", "b");
for (const share of [1, 0.5, 0]) {
  localise(share);
  if (share === 1) console.log("size at 100%:", db.prepare("SELECT name, sum(pgsize) AS bytes FROM dbstat WHERE name IN ('urls','urls_files') GROUP BY name").all().map((r) => `${r.name} ${(r.bytes / 1e6).toFixed(1)} MB`).join(", "));
  bench(`new view, ${share * 100}% localised`, "files");
  bench(`  same, planner left free`, "files_free");
  bench(`  same, media type text/html only`, "files", "AND media_type IN (?)", ["text/html"]);
  bench(`  same, a media type nothing has`, "files", "AND media_type IN (?)", ["application/pdf"]);
}
const sz = db.prepare("SELECT name, sum(pgsize) AS bytes FROM dbstat WHERE name IN ('urls','urls_files') GROUP BY name").all();
console.log(sz.map((r) => `${r.name} ${(r.bytes / 1e6).toFixed(1)} MB`).join(", "));
db.close();
