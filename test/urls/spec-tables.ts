// Reads the tables of docs/spec/urls-and-rules.md, so the tests of this folder
// check the code against the document and the two cannot drift apart.

import { readFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "../helpers.ts";

const LINES = readFileSync(path.join(repoRoot, "docs/spec/urls-and-rules.md"), "utf8").split(/\r?\n/);

/** The text from a heading, written as it stands in the document, to the next heading of any level. */
export function specSection(heading: string): string {
  const from = LINES.indexOf(heading);
  if (from === -1) throw new Error(`The specification has no heading "${heading}"`);
  const length = LINES.slice(from + 1).findIndex((line) => /^#{1,6} /.test(line));
  return LINES.slice(from + 1, length === -1 ? undefined : from + 1 + length).join("\n");
}

/** The cells of a table row. `\|` is a `|` inside a cell. */
function cells(line: string): string[] {
  return line
    .slice(1, line.lastIndexOf("|"))
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll("\\|", "|"));
}

/**
 * The rows of every table below a heading that has exactly these columns. Each
 * row is a map from column name to the text of the cell.
 */
export function specTable(heading: string, columns: readonly string[]): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  let inTable = false;
  for (const line of specSection(heading).split("\n")) {
    if (!line.startsWith("|")) {
      inTable = false;
      continue;
    }
    const row = cells(line);
    if (row.join("|") === columns.join("|")) inTable = true;
    else if (inTable && !row.every((cell) => /^-+$/.test(cell))) {
      if (row.length !== columns.length) throw new Error(`${row.length} cells instead of ${columns.length}: ${line}`);
      rows.push(Object.fromEntries(columns.map((column, index) => [column, row[index] as string])));
    }
  }
  return rows;
}

/** The text of a cell that is one piece of code: `…`. */
export function code(cell: string | undefined): string {
  const match = /^`([^`]*)`$/.exec(cell ?? "");
  if (!match) throw new Error(`Not one piece of code: ${cell}`);
  return match[1] as string;
}

/** Undoes the notation of the case table: `␣`, `⏎`, `\u0323` and `«x×n»`. */
export function specText(text: string): string {
  return text
    .replaceAll("␣", " ")
    .replaceAll("⏎", "\n")
    .replace(/\\u([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/«([^×]*)×(\d+)»/g, (_, part: string, count: string) => part.repeat(Number(count)));
}
