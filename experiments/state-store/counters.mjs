// Ruling 4: what do maintained counters, and the file-index partial index, cost the writer?
// A save in the pattern of E5's final run: three transactions a URL. Scratch check.
import { DatabaseSync } from "node:sqlite";
import { rmSync, copyFileSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
const N = 300000, SAVES = 30000;
const dir = new URL("./", import.meta.url).pathname;
const base = dir + "base.db";
const open = (f) => { const db = new DatabaseSync(f); for (const p of ["journal_mode = WAL", "synchronous = NORMAL", "checkpoint_fullfsync = ON", "cache_size = -65536", "wal_autocheckpoint = 1000", "journal_size_limit = 67108864"]) db.exec("PRAGMA " + p); return db; };
const word = (n) => randomBytes(n).toString("hex").slice(0, n);

for (const s of ["", "-wal", "-shm"]) rmSync(base + s, { force: true });
{
  const db = open(base);
  db.exec(`
  CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, host_id INTEGER NOT NULL, kinds INTEGER NOT NULL DEFAULT 0,
    state INTEGER NOT NULL, due INTEGER, redo INTEGER NOT NULL DEFAULT 0, depth INTEGER, chain INTEGER, hops INTEGER, via_id INTEGER, source INTEGER,
    reason TEXT, detail TEXT, rule INTEGER, outcome TEXT, status INTEGER, attempts INTEGER NOT NULL DEFAULT 0, marks INTEGER NOT NULL DEFAULT 0,
    target_id INTEGER, etag TEXT, last_modified TEXT, sitemap_lastmod TEXT, sitemap_time INTEGER, media_type TEXT, charset TEXT, store INTEGER,
    hash BLOB, size INTEGER, path TEXT, links_key TEXT, out_hash BLOB, out_size INTEGER, discovered_at INTEGER NOT NULL, fetched_at INTEGER,
    localized_at INTEGER, run INTEGER) STRICT;
  CREATE INDEX urls_due ON urls(due, host_id, ((kinds & 2) = 0), depth, id) WHERE due IS NOT NULL;
  CREATE INDEX urls_redo ON urls(id) WHERE redo = 1;
  CREATE INDEX urls_target ON urls(target_id) WHERE target_id IS NOT NULL;
  CREATE TABLE links (from_id INTEGER NOT NULL, seq INTEGER NOT NULL, to_id INTEGER NOT NULL, code INTEGER NOT NULL, flags INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (from_id, seq)) STRICT, WITHOUT ROWID;
  CREATE INDEX links_to ON links(to_id);
  CREATE TABLE paths (key TEXT PRIMARY KEY, path TEXT NOT NULL, url_id INTEGER NOT NULL, candidate INTEGER NOT NULL, media_type TEXT, page INTEGER NOT NULL, run INTEGER NOT NULL, wanted TEXT) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX paths_url ON paths(url_id);
  CREATE TABLE counts (name TEXT PRIMARY KEY, n INTEGER NOT NULL) STRICT, WITHOUT ROWID;
  `);
  const ins = db.prepare("INSERT INTO urls(url, host_id, kinds, state, due, depth, chain, hops, discovered_at) VALUES (?,?,?,0,1,2,0,0,1)");
  db.exec("BEGIN");
  for (let i = 1; i <= N; i++) ins.run(`https://host${i % 20}.example/` + word(40 + (i % 60)), i % 20 + 1, i % 5 === 1 ? 2 : 1);
  for (const n of ["state:0", "state:1", "state:2", "state:3", "state:4", "state:5", "state:6", "state:7", "state:8", "copies"]) db.prepare("INSERT INTO counts VALUES (?, ?)").run(n, n === "state:0" ? N : 0);
  db.exec("COMMIT"); db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); db.close();
}

function run(label, { index, counters }) {
  const f = dir + "run.db";
  for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
  copyFileSync(base, f);
  const db = open(f);
  if (index) db.exec("CREATE INDEX urls_files ON urls(id, media_type) WHERE store = 1 OR out_hash IS NOT NULL");
  const claim = db.prepare("UPDATE urls SET due = 2 WHERE id = ? AND due = 1");
  const takePath = db.prepare("INSERT INTO paths(key, path, url_id, candidate, media_type, page, run) VALUES (?,?,?,0,?,?,1)");
  const setPath = db.prepare("UPDATE urls SET path = ? WHERE id = ?");
  const save = db.prepare("UPDATE urls SET state = 1, due = NULL, store = ?, hash = ?, size = 20000, media_type = ?, charset = ?, outcome = 'saved', status = 200, attempts = 1, links_key = ?, fetched_at = 2, run = 1 WHERE id = ?");
  const find = db.prepare("SELECT id, depth, kinds FROM urls WHERE url = ?");
  const urlOf = db.prepare("SELECT url FROM urls WHERE id = ?");
  const add = db.prepare("INSERT INTO urls(url, host_id, kinds, state, due, depth, chain, hops, via_id, source, reason, discovered_at) VALUES (?,?,1,0,1,3,0,0,?,2,'in-scope',2) RETURNING id");
  const link = db.prepare("INSERT INTO links(from_id, seq, to_id, code, flags) VALUES (?,?,?,1,0)");
  const count = db.prepare("UPDATE counts SET n = n + ? WHERE name = ?");
  const localise = db.prepare("UPDATE urls SET out_hash = ?, out_size = 21000, localized_at = 3 WHERE id = ?");
  let seed = 7; const rnd = (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % n);
  let slow = 0;
  const t0 = process.hrtime.bigint();
  for (let id = 1; id <= SAVES; id++) {
    const t = process.hrtime.bigint();
    const direct = id % 5 === 1;
    db.exec("BEGIN IMMEDIATE"); claim.run(id); db.exec("COMMIT");
    const path = `host${id % 20}.example/` + word(40) + (direct ? ".png" : ".html");
    db.exec("BEGIN IMMEDIATE"); takePath.run(path.toLowerCase(), path, id, direct ? "image/png" : "text/html", direct ? 0 : 1); setPath.run(path, id); db.exec("COMMIT");
    db.exec("BEGIN IMMEDIATE");
    save.run(direct ? 1 : 2, randomBytes(32), direct ? "image/png" : "text/html", direct ? null : "utf-8", direct ? null : "1", id);
    let created = 0;
    if (!direct) for (let s = 0; s < 12; s++) {
      let to;
      if (s === 11 || (s === 10 && id % 2 === 0)) { to = add.get(`https://host${id % 20}.example/new/` + word(50), id % 20 + 1, id).id; created++; }   // 1.5 new URLs a page
      else to = find.get(urlOf.get(s < 5 ? s + 1 : 1 + rnd(N)).url).id;                                                                  // a lookup by URL, as the merge does
      link.run(id, s, to);
    }
    if (counters) { count.run(-1 + created, "state:0"); count.run(1, "state:1"); count.run(1, "copies"); }
    db.exec("COMMIT");
    slow = Math.max(slow, Number(process.hrtime.bigint() - t) / 1e6);
  }
  const saveSecs = Number(process.hrtime.bigint() - t0) / 1e9;
  // the localize pass: one small transaction a document
  const t1 = process.hrtime.bigint(); let docs = 0;
  for (let id = 1; id <= SAVES; id++) { if (id % 5 === 1) continue; db.exec("BEGIN IMMEDIATE"); localise.run(randomBytes(32), id); db.exec("COMMIT"); docs++; }
  const locSecs = Number(process.hrtime.bigint() - t1) / 1e9;
  // reading the counts
  const scan = db.prepare("SELECT state, count(*) AS n FROM urls GROUP BY state"), copies = db.prepare("SELECT count(*) AS n FROM urls WHERE store IS NOT NULL"), read = db.prepare("SELECT name, n FROM counts");
  const time = (fn) => { const a = []; for (let k = 0; k < 30; k++) { const t = process.hrtime.bigint(); fn(); a.push(Number(process.hrtime.bigint() - t) / 1e6); } a.sort((x, y) => x - y); return `${a[15].toFixed(3)} / ${a[29].toFixed(3)}`; };
  const scanMs = time(() => { scan.all(); copies.get(); }), readMs = time(() => read.all());
  let ok = "";
  if (counters) {
    const truth = Object.fromEntries(scan.all().map((r) => ["state:" + r.state, r.n])); truth.copies = copies.get().n;
    const kept = Object.fromEntries(read.all().map((r) => [r.name, r.n]));
    ok = Object.keys(truth).every((k) => truth[k] === kept[k]) ? " counters equal a scan" : " COUNTERS WRONG";
  }
  console.log(`${label.padEnd(34)} ${(SAVES / saveSecs).toFixed(0).padStart(5)} saves/s  slowest URL ${slow.toFixed(0)} ms  localise ${(docs / locSecs).toFixed(0)} docs/s  counts by scan ${scanMs} ms, from the table ${readMs} ms (median / max)${ok}  rows ${db.prepare("SELECT count(*) n FROM urls").get().n}`);
  db.close();
}
for (let round = 1; round <= 2; round++) {
  run("neither", { index: false, counters: false });
  run("urls_files index", { index: true, counters: false });
  run("urls_files index and counters", { index: true, counters: true });
}
