import { readFileSync } from "node:fs";

// package.json sits two folders above this file in a source checkout
// (src/core/) and in a built package (dist/core/) alike.
const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
  version: string;
};

/** The version of the running program, for example `0.1.0`. */
export const VERSION: string = manifest.version;

/** The lowest Node.js version Slurpo runs on. `node:sqlite` needs it. */
export const MIN_NODE = { major: 24, minor: 15 } as const;

/** The default `User-Agent`: honest, and without the patch number so it changes rarely. */
export function defaultUserAgent(): string {
  const [major = "0", minor = "0"] = VERSION.split(".");
  return `Slurpo/${major}.${minor}`;
}
