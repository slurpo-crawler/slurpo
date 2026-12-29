import { mkdirSync, rmSync, openSync, writeSync, fsyncSync, closeSync, renameSync, statSync } from "node:fs";
const dir = new URL("./fs/", import.meta.url).pathname;
const buf = Buffer.alloc(20000, 97);
for (const sync of [false, true]) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir + "tmp", { recursive: true }); mkdirSync(dir + "out");
  const n = sync ? 300 : 3000;
  const t = process.hrtime.bigint();
  for (let i = 0; i < n; i++) {
    const fd = openSync(`${dir}tmp/${i}.part`, "w"); writeSync(fd, buf); if (sync) fsyncSync(fd); closeSync(fd);
    renameSync(`${dir}tmp/${i}.part`, `${dir}out/${i}.bin`);
  }
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  console.log(`fsync=${sync}: ${n} files of 20 KB, write + rename: ${ms.toFixed(0)} ms, ${(ms / n).toFixed(3)} ms per file`);
}
// stat cost
let t = process.hrtime.bigint(); for (let i = 0; i < 300; i++) statSync(`${dir}out/${i}.bin`);
console.log("stat x300:", (Number(process.hrtime.bigint() - t) / 1e6).toFixed(2), "ms");
rmSync(dir, { recursive: true, force: true });
