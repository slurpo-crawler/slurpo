// Reads the tables of docs/spec/naming.md, so that the specification itself is
// the fixture and the code cannot drift from it. Not a test file.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "../helpers.ts";

const text = readFileSync(path.join(repoRoot, "docs", "spec", "naming.md"), "utf8").replaceAll("\r\n", "\n");

/** The text from one heading to the next heading of the same level. */
function section(heading: string): string {
  const start = text.indexOf(`\n## ${heading}`);
  assert.ok(start >= 0, `docs/spec/naming.md has no section "${heading}"`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}

/** The cells of every table row whose first cell matches. `\|` inside a cell is a plain `|`. */
function rows(part: string, first: RegExp): string[][] {
  return part
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim().replaceAll("\\|", "|")),
    )
    .filter((cells) => first.test(cells[0] as string));
}

/** What a cell holds between backquotes, with `«x×n»` written out. */
function code(cell: string): string {
  const inner = /^`(.*)`$/s.exec(cell)?.[1];
  assert.ok(inner !== undefined, `not a code cell: ${cell}`);
  return inner.replace(/«(.+?)×([0-9]+)»/gu, (_, part: string, count: string) => part.repeat(Number(count)));
}

function setting(cell: string): boolean {
  assert.ok(cell === "–" || cell === "folder", `not a setting: ${cell}`);
  return cell === "folder";
}

export interface CaseRow {
  /** `1` to `123`, or `G1a` and so on. */
  number: string;
  url: string;
  mediaType: string | null;
  folder: boolean;
  path: string;
}

/** Section 13. */
export const caseRows: CaseRow[] = rows(section("13. Case table"), /^[0-9]+$/).map((cells) => {
  const [number, url, mediaType, folder, expected] = cells as [string, string, string, string, string];
  return { number, url: code(url), mediaType: mediaType === "none" ? null : code(mediaType), folder: setting(folder), path: code(expected) };
});

export interface CollisionGroup {
  number: string;
  title: string;
  folder: boolean;
  rows: CaseRow[];
}

/** Section 14. */
export const collisionGroups: CollisionGroup[] = [];
for (const cells of rows(section("14. Collision table"), /^G[0-9]+[a-z]$/)) {
  const [number, title, url, mediaType, folder, expected] = cells as [string, string, string, string, string, string];
  const name = number.slice(0, -1);
  let group = collisionGroups.at(-1);
  if (group?.number !== name) {
    group = { number: name, title, folder: setting(folder), rows: [] };
    collisionGroups.push(group);
  }
  assert.equal(setting(folder), group.folder, `${name} has two settings`);
  group.rows.push({ number, url: code(url), mediaType: code(mediaType), folder: group.folder, path: code(expected) });
}

const quoted = (cell: string): string[] => Array.from(cell.matchAll(/`([^`]+)`/g), (match) => match[1] as string);

const [typeTable, afterTypes] = section("4. Media types and extensions").split("Other spellings:") as [string, string];
const [spellingTable] = afterTypes.split("Types that are not in the first table:") as [string];

/** Section 4, first table: each usual type and the extensions that fit, the default first. */
export const mediaTypes: [type: string, extensions: string[]][] = rows(typeTable, /^`/).map(([type, extensions]) => [code(type as string), quoted(extensions as string)]);

/** Section 4, second table: each usual type and its other spellings. */
export const otherSpellings: [usual: string, others: string[]][] = rows(spellingTable, /^`/).map(([usual, others]) => [code(usual as string), quoted(others as string)]);

/** Section 3, step 4: what the specification says about the list of unassigned code points. */
export const unassignedFacts = (() => {
  const match = /it has ([0-9,]+) ranges and ([0-9,]+) code points, and its SHA-256 is `([0-9a-f]{64})`/.exec(section("3. The steps"));
  assert.ok(match, "step 4 no longer gives the facts of the unassigned code points");
  const number = (digits: string): number => Number(digits.replaceAll(",", ""));
  return { ranges: number(match[1] as string), codePoints: number(match[2] as string), sha256: match[3] as string };
})();
