import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
const md = readFileSync("../../docs/spec/state-store.md", "utf8");
const blocks = [...md.matchAll(/```sql\n([\s\S]*?)```/g)].map(m => m[1]);
console.log("sql blocks:", blocks.length);
const db = new DatabaseSync(":memory:");
db.exec(blocks[0]);
console.log("schema block ok. objects:", db.prepare("SELECT type, name FROM sqlite_master ORDER BY type, name").all().map(r => r.type[0] + ":" + r.name).join(" "));
const plan = (sql, ...a) => console.log(sql.replace(/\s+/g, " ").trim().slice(0, 110), "\n   =>", db.prepare("EXPLAIN QUERY PLAN " + sql).all(...a).map(r => r.detail).join(" | "));
for (const b of blocks.slice(1)) {
  for (const stmt of b.split(";").map(s => s.trim()).filter(Boolean)) {
    const n = (stmt.match(/\?/g) || []).length;
    plan(stmt, ...Array(n).fill(1));
  }
}
plan("SELECT DISTINCT hash FROM urls WHERE store = 2 ORDER BY hash");
plan("SELECT id FROM urls WHERE redo = 1 AND id > ? ORDER BY id LIMIT 100", 0);
plan("UPDATE urls SET due = 1 WHERE due = 2");
// a tiny end-to-end sanity of the view
db.exec(`INSERT INTO hosts(host) VALUES ('example.com');
INSERT INTO urls(url, host_id, kinds, state, due, depth, chain, hops, discovered_at, store, hash, size, path, out_hash, out_size) VALUES
 ('https://example.com/', 1, 1, 1, NULL, 0, 0, 0, 1, 2, x'aa', 10, 'example.com/index.html', x'bb', 12),
 ('https://example.com/a.png', 1, 2, 1, NULL, 0, 1, 0, 1, 1, x'cc', 99, 'example.com/a.png', NULL, NULL),
 ('https://example.com/b', 1, 1, 1, NULL, 1, 0, 0, 1, 2, x'dd', 20, 'example.com/b.html', NULL, NULL),
 ('https://example.com/c.png', 1, 2, 1, NULL, 1, 1, 0, 1, 1, x'ee', 5, 'example.com/c.png', NULL, NULL);
INSERT INTO moves(url_id, old_path, new_path, hash) VALUES (4, 'example.com/c.png', 'example.com/c~1.png', x'ee');`);
console.log(JSON.stringify(db.prepare("SELECT url_id, path, hex(hash) h, size, store, hex(source_hash) sh FROM files ORDER BY url_id").all()));
