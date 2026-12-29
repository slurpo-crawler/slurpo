// Mechanics of the WAL rule: a reader that holds a read transaction, a writer that looks at the file size.
import { DatabaseSync } from "node:sqlite";
import { rmSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
const f = new URL("./wal.db", import.meta.url).pathname;
if (process.argv[2] === "reader") {
  const db = new DatabaseSync(f, { readOnly: true }); db.exec("PRAGMA busy_timeout = 5000");
  db.exec("BEGIN"); db.prepare("SELECT count(*) FROM t").get(); console.log("reader: holding"); 
  setTimeout(() => { db.exec("COMMIT"); db.close(); console.log("reader: let go"); }, Number(process.argv[3]));
} else {
  for (const s of ["", "-wal", "-shm"]) rmSync(f + s, { force: true });
  const db = new DatabaseSync(f);
  for (const p of ["journal_mode = WAL", "synchronous = NORMAL", "checkpoint_fullfsync = ON", "wal_autocheckpoint = 1000", "journal_size_limit = 67108864", "busy_timeout = 1000"]) db.exec("PRAGMA " + p);
  db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, b BLOB)"); db.exec("INSERT INTO t(b) VALUES (x'00')");
  const ins = db.prepare("INSERT INTO t(b) VALUES (?)"); const size = () => { try { return statSync(f + "-wal").size; } catch { return 0; } };
  const mb = (n) => (n / 1048576).toFixed(1) + " MiB";
  const child = spawn(process.execPath, [new URL(import.meta.url).pathname, "reader", "6000"], { stdio: "inherit" });
  await new Promise((r) => setTimeout(r, 800));
  const SOFT = 16 * 1048576;       // small numbers so the check is quick; the rule is the same
  const t0 = Date.now(); let lastTry = 0, tries = 0, busy = 0, longest = 0;
  while (Date.now() - t0 < 9000) {
    db.exec("BEGIN IMMEDIATE"); for (let i = 0; i < 30; i++) ins.run(randomBytes(3000)); db.exec("COMMIT");   // about 30 frames, as one saved URL
    if (Date.now() - lastTry >= 1000 && size() > SOFT) {
      lastTry = Date.now(); tries++;
      const r = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get(); const took = Date.now() - lastTry; longest = Math.max(longest, took);
      if (r.busy) busy++;
      console.log(`  t=${((Date.now() - t0) / 1000).toFixed(1)} s  truncate: busy=${r.busy} log=${r.log} done=${r.checkpointed}  took ${took} ms  WAL now ${mb(size())}`);
    }
  }
  console.log(`tries ${tries}, busy ${busy}, longest call ${longest} ms, WAL at the end ${mb(size())}`);
  db.close();
}
