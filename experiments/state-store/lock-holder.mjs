import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2]);
db.exec("PRAGMA busy_timeout = 0");
db.exec("BEGIN EXCLUSIVE");
console.log("held");
setInterval(() => {}, 1000);
