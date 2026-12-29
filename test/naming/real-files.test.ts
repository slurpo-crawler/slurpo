// Property 7 of docs/spec/naming.md, section 12: the names work on the disk of
// the system the test runs on. CI runs it on Linux, macOS and Windows. The
// output folder is so deep that the longest path passes the 260 characters
// that classic Windows programs stop at (section 9).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { listTree } from "../helpers.ts";
import { claimAll } from "./memory-claims.ts";
import { Random, randomSite } from "./random-urls.ts";
import { caseRows, collisionGroups } from "./spec-tables.ts";

let base = "";
before(() => {
  base = mkdtempSync(path.join(tmpdir(), "slurpo-naming-"));
});
after(async () => {
  await rm(base, { recursive: true, force: true, maxRetries: 3 });
});

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/**
 * Writes one file for each URL, with the URL as its content, and expects the
 * listing to give exactly these paths and contents. `wx` refuses a name that
 * the file system takes for one that is there already.
 */
function writeAndList(folder: string, paths: Record<string, string>): number {
  const root = path.join(base, "an output folder with a long name, as deep as people make them", folder);
  let longest = 0;
  for (const [url, relative] of Object.entries(paths)) {
    const file = path.join(root, ...relative.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, url, { flag: "wx" });
    longest = Math.max(longest, file.length);
  }
  const found = Object.fromEntries(listTree(root).map((entry) => [entry.path, entry.sha256]));
  assert.deepEqual(found, Object.fromEntries(Object.entries(paths).map(([url, relative]) => [relative, sha256(url)])));
  return longest;
}

describe("names on a real disk", () => {
  test("each row of the case table", () => {
    let longest = 0;
    for (const row of caseRows) longest = Math.max(longest, writeAndList(`row ${row.number}`, { [row.url]: row.path }));
    assert.ok(longest > 260, `the longest path has only ${longest} characters`);
  });

  test("each group of the collision table", () => {
    for (const group of collisionGroups) writeAndList(group.number, Object.fromEntries(group.rows.map((row) => [row.url, row.path])));
  });

  test("the URLs of both tables saved into one mirror", () => {
    // One answer for each naming id: some URLs are in several rows.
    const byId = new Map([...caseRows, ...collisionGroups.flatMap((group) => group.rows)].map((row) => [row.url.replace(/^https?:\/\//, ""), row]));
    const claims = claimAll([...byId.values()]);
    assert.ok(claims.holders().some((holder) => holder.wanted !== null));
    writeAndList("both tables", claims.paths());
  });

  test("random sites", () => {
    const random = new Random(9);
    for (let i = 0; i < 10; i++) writeAndList(`site ${i}`, claimAll(randomSite(random, 60, i % 2 === 1), i % 4 > 1).paths());
  });
});
