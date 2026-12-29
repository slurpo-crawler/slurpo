// Folder trees for tests: list one, and compare one with a committed golden
// tree. See docs/spec/engine.md, section 4.7, and docs/plan.md, section 9.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const GOLDEN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "golden");

export interface TreeEntry {
  /** Relative to the folder, with `/`, in Unicode form NFC. */
  path: string;
  /** SHA-256 of the file's bytes, in lower-case hex. */
  sha256: string;
  /** In bytes. */
  size: number;
}

export interface ListTreeOptions {
  /** Leaves out a file, or a folder with everything in it, when this returns true. The path is as in `TreeEntry`; a folder's ends with `/`. */
  skip?: (path: string) => boolean;
}

const byPath = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** As `listTree`, and for each entry the file as the system names it. */
function walkTree(dir: string, options: ListTreeOptions): (TreeEntry & { file: string })[] {
  const entries: (TreeEntry & { file: string })[] = [];
  const walk = (folder: string, prefix: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const relative = `${prefix}${entry.name.normalize("NFC")}`;
      const file = path.join(folder, entry.name);
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          isFile = statSync(file).isFile();
        } catch {
          isFile = false; // a link to nothing
        }
      }
      if (entry.isDirectory()) {
        if (!options.skip?.(`${relative}/`)) walk(file, `${relative}/`);
      } else if (isFile && !options.skip?.(relative)) {
        const bytes = readFileSync(file);
        entries.push({ path: relative, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length, file });
      }
    }
  };
  if (existsSync(dir)) walk(dir, "");
  return entries.sort(byPath);
}

/**
 * Every file under a folder with its SHA-256, in one fixed order on every
 * system: by path, compared by UTF-16 code units. A folder that does not exist
 * gives an empty list. Folders themselves are not listed, so an empty folder
 * leaves no trace. A link to a file is listed as that file; a link to a folder
 * is not followed.
 */
export function listTree(dir: string, options: ListTreeOptions = {}): TreeEntry[] {
  return walkTree(dir, options).map(({ path: relative, sha256, size }) => ({ path: relative, sha256, size }));
}

export interface TreeDifference {
  path: string;
  /** `missing`: in the expected tree only. `unexpected`: in the actual tree only. `differs`: in both, with other bytes. */
  kind: "missing" | "unexpected" | "differs";
}

/** What differs between two listings, in path order. */
export function compareTrees(expected: TreeEntry[], actual: TreeEntry[]): TreeDifference[] {
  const differences: TreeDifference[] = [];
  const wanted = new Set(expected.map((entry) => entry.path));
  const found = new Map(actual.map((entry) => [entry.path, entry]));
  for (const entry of expected) {
    const other = found.get(entry.path);
    if (other === undefined) differences.push({ path: entry.path, kind: "missing" });
    else if (other.sha256 !== entry.sha256) differences.push({ path: entry.path, kind: "differs" });
  }
  for (const entry of actual) {
    if (!wanted.has(entry.path)) differences.push({ path: entry.path, kind: "unexpected" });
  }
  return differences.sort(byPath);
}

export interface GoldenOptions extends ListTreeOptions {
  /** The folder that holds the golden trees. Default: `test/golden/`. Only the tests of this helper pass another. */
  root?: string;
}

/** The folder of a golden tree: `test/golden/<name>/`. A name may hold `/` for a tree in a sub-folder. */
export function goldenDir(name: string, root: string = GOLDEN_DIR): string {
  if (!/^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/.test(name)) {
    throw new TypeError(`Not a name for a golden tree: ${JSON.stringify(name)}. Use lower-case letters, digits, - and _, with / between folders.`);
  }
  return path.join(root, ...name.split("/"));
}

/** True while `npm run golden:update` runs the tests. */
export function updatingGolden(): boolean {
  return process.env.SLURPO_GOLDEN_UPDATE === "1";
}

/** Where the first difference between two files is, for the failure message. */
function firstDifference(expectedFile: string, actualFile: string): string {
  const expected = readFileSync(expectedFile);
  const actual = readFileSync(actualFile);
  let at = 0;
  while (at < expected.length && at < actual.length && expected[at] === actual[at]) at += 1;
  const show = (bytes: Buffer): string => JSON.stringify(bytes.subarray(Math.max(0, at - 20), at + 40).toString("latin1"));
  return `first difference at byte ${at} (${expected.length} bytes expected, ${actual.length} found)\n      expected ${show(expected)}\n      found    ${show(actual)}`;
}

/**
 * Compares a folder with the golden tree `test/golden/<name>/`, file by file
 * and byte for byte. `npm run golden:update` makes the golden tree a copy of
 * the folder instead; review that diff like code.
 *
 * `options.skip` leaves files out on both sides, for example a state folder
 * inside the mirror.
 */
export function matchGolden(t: TestContext, name: string, dir: string, options: GoldenOptions = {}): void {
  const golden = goldenDir(name, options.root);
  const actual = walkTree(dir, options);
  if (updatingGolden()) {
    assert.ok(actual.length > 0, `${dir} holds no file, so test/golden/${name}/ is left as it is. An empty golden tree would pass for nothing.`);
    rmSync(golden, { recursive: true, force: true });
    for (const entry of actual) {
      const target = path.join(golden, ...entry.path.split("/"));
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(entry.file, target);
    }
    if (options.root === undefined) t.diagnostic(`test/golden/${name}/ was written again: ${actual.length} files.`);
    return;
  }
  const expected = walkTree(golden, options);
  assert.ok(expected.length > 0, `There is no golden tree test/golden/${name}/. Run \`npm run golden:update\` and review what it writes.`);
  const differences = compareTrees(expected, actual);
  if (differences.length === 0) return;
  const expectedFiles = new Map(expected.map((entry) => [entry.path, entry.file]));
  const actualFiles = new Map(actual.map((entry) => [entry.path, entry.file]));
  const shown = differences.slice(0, 20).map((difference) => {
    if (difference.kind !== "differs") return `  ${difference.kind}: ${difference.path}`;
    return `  differs: ${difference.path}\n      ${firstDifference(expectedFiles.get(difference.path) as string, actualFiles.get(difference.path) as string)}`;
  });
  if (differences.length > shown.length) shown.push(`  and ${differences.length - shown.length} more`);
  assert.fail(
    `${dir} is not the golden tree test/golden/${name}/ (${differences.length} differences, ${expected.length} files expected):\n${shown.join("\n")}\nIf the new tree is right, run \`npm run golden:update\` and review the diff.`,
  );
}
