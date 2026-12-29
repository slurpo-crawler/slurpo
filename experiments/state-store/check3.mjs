import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(":memory:");
db.exec(`
CREATE TABLE urls (
  id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, host_id INTEGER NOT NULL, kinds INTEGER NOT NULL,
  state INTEGER NOT NULL, due INTEGER, redo INTEGER NOT NULL DEFAULT 0, depth INTEGER, chain INTEGER, hops INTEGER,
  status INTEGER, reason TEXT, links_key TEXT, target_id INTEGER
) STRICT;
CREATE INDEX urls_due  ON urls(due, host_id, (kinds & 2 = 0), depth, id) WHERE due IS NOT NULL;
CREATE INDEX urls_redo ON urls(id) WHERE redo = 1;
`);
const ins = db.prepare("INSERT INTO urls(url, host_id, kinds, state, due, depth, chain, hops) VALUES (?,?,?,?,?,?,0,0)");
db.exec("BEGIN");
for (let i = 0; i < 100000; i++) ins.run("https://h/" + i, 1 + (i % 5), 1 + (i % 3 === 0 ? 2 : 0) - (i % 9 === 0 ? 1 : 0), 0, i % 2 ? 1 : null, 1 + (i % 4));
db.exec("COMMIT"); db.exec("ANALYZE");
const plan = (sql, ...a) => console.log(sql.replace(/\s+/g, " ").trim(), "\n   =>", db.prepare("EXPLAIN QUERY PLAN " + sql).all(...a).map(r => r.detail).join(" | "));
const head = "SELECT id, (kinds & 2 = 0) AS page_only, depth FROM urls WHERE due = 1 AND host_id = ? ORDER BY (kinds & 2 = 0), depth, id LIMIT 1";
plan(head, 1);
plan("UPDATE urls SET due = 2 WHERE id = ? AND due = 1 RETURNING *", 1);
plan("SELECT min(host_id) FROM urls WHERE due = 1 AND host_id > ?", 0);
plan("SELECT id FROM urls WHERE redo = 1 AND id > ? ORDER BY id LIMIT 100", 0);
plan("UPDATE urls SET state = 5, due = NULL WHERE due = 1 AND host_id = ? AND url >= ? AND url < ?", 1, "https://h/", "https://h0");
const h = db.prepare(head);
let t = process.hrtime.bigint(); let r;
for (let i = 0; i < 20000; i++) r = h.get(1 + (i % 5));
console.log("head x20000:", (Number(process.hrtime.bigint() - t) / 1e6).toFixed(1), "ms", JSON.stringify(r));
console.log(JSON.stringify(db.prepare("SELECT id, kinds, depth FROM urls WHERE due = 1 AND host_id = 1 ORDER BY (kinds & 2 = 0), depth, id LIMIT 4").all()));
// min-merge statement
db.exec("UPDATE urls SET depth = NULL, chain = NULL, hops = NULL WHERE id = 7");
const merge = db.prepare(`UPDATE urls SET depth = min(ifnull(depth, ?1), ?1), chain = min(ifnull(chain, ?2), ?2), hops = min(ifnull(hops, ?3), ?3), kinds = kinds | ?4 WHERE id = ?5 RETURNING depth, chain, hops, kinds`);
console.log("merge into NULL:", JSON.stringify(merge.get(3, 1, 0, 2, 7)), " merge lower:", JSON.stringify(merge.get(2, 5, 4, 1, 7)));
