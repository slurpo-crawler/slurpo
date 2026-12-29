import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2]);
db.exec("PRAGMA busy_timeout = 0");
try { db.exec("BEGIN EXCLUSIVE"); console.log("try: got the lock"); db.exec("ROLLBACK"); }
catch (e) { console.log("try: refused:", e.code, e.errcode, e.message); }
db.close();
