// `npm run licences`: fail when an installed dependency is not permissively
// licensed. Slurpo is Apache-2.0 and Pro builds on the same core, so a GPL or
// AGPL dependency (or one whose licence cannot be read) must never slip in.
// See docs/plan.md, section 1, "Boundaries".
//
// It reads the `license` field of every package.json under node_modules.
// No dependency is needed to run it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** SPDX identifiers that are fine to depend on. Add one only after reading the licence. */
const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "Unlicense",
]);

interface Found {
  name: string;
  version: string;
  licence: string;
  folder: string;
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function collect(modulesDir: string, out: Found[]): void {
  if (!existsSync(modulesDir)) return;
  for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const folder = path.join(modulesDir, entry.name);
    if (entry.name.startsWith("@")) {
      collect(folder, out); // a scope: its packages are one level down
      continue;
    }
    const manifestFile = path.join(folder, "package.json");
    if (!existsSync(manifestFile)) continue;
    const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as {
      name?: string;
      version?: string;
      license?: unknown;
      licenses?: unknown;
    };
    let licence = "";
    if (typeof manifest.license === "string") licence = manifest.license;
    else if (typeof manifest.license === "object" && manifest.license !== null) {
      licence = String((manifest.license as { type?: unknown }).type ?? "");
    } else if (Array.isArray(manifest.licenses)) {
      licence = manifest.licenses.map((item) => String((item as { type?: unknown }).type ?? "")).join(" OR ");
    }
    out.push({
      name: manifest.name ?? entry.name,
      version: manifest.version ?? "?",
      licence,
      folder: path.relative(root, folder).split(path.sep).join("/"),
    });
    collect(path.join(folder, "node_modules"), out);
  }
}

/**
 * Judges an SPDX expression. `A OR B` is fine when either side is; `A AND B`
 * only when both are. Anything this cannot parse is not allowed.
 */
export function isAllowed(expression: string): boolean {
  const text = expression.trim().replace(/^\((.*)\)$/, "$1").trim();
  if (text === "") return false;
  if (/\s+OR\s+/.test(text)) return text.split(/\s+OR\s+/).some(isAllowed);
  if (/\s+AND\s+/.test(text)) return text.split(/\s+AND\s+/).every(isAllowed);
  return ALLOWED.has(text);
}

function main(): void {
  const found: Found[] = [];
  collect(path.join(root, "node_modules"), found);
  if (found.length === 0) {
    console.error("No packages found. Run `npm ci` first.");
    process.exit(2);
  }
  const refused = found.filter((item) => !isAllowed(item.licence));
  const byLicence = new Map<string, number>();
  for (const item of found) byLicence.set(item.licence, (byLicence.get(item.licence) ?? 0) + 1);
  const summary = [...byLicence.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([licence, count]) => `${licence || "(none)"} x${count}`)
    .join(", ");

  if (refused.length > 0) {
    console.error(`${refused.length} of ${found.length} packages have a licence that is not on the allowed list:`);
    for (const item of refused) console.error(`  ${item.name}@${item.version}: ${item.licence || "(no licence field)"}  [${item.folder}]`);
    console.error(`Allowed: ${[...ALLOWED].join(", ")}.`);
    process.exit(1);
  }
  console.log(`${found.length} packages, all permissively licensed: ${summary}.`);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
