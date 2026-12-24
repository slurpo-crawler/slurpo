#!/usr/bin/env node
// Launcher. It uses only syntax that an old Node.js can still parse, so the
// version check below can run and explain itself.
//
// In a source checkout it runs the TypeScript sources directly (Node strips
// the types). In an installed package there is no src/, so it runs dist/.
import { existsSync } from "fs";
import { fileURLToPath } from "url";

var MIN_MAJOR = 24;
var MIN_MINOR = 15;

var parts = process.versions.node.split(".");
var major = Number(parts[0]);
var minor = Number(parts[1]);
if (major < MIN_MAJOR || (major === MIN_MAJOR && minor < MIN_MINOR)) {
  process.stderr.write(
    "slurpo needs Node.js " + MIN_MAJOR + "." + MIN_MINOR + " or later. This is Node.js " + process.versions.node + ".\n",
  );
  process.exit(6);
}

var source = new URL("../src/cli/main.ts", import.meta.url);
var built = new URL("../dist/cli/main.js", import.meta.url);
var entry = existsSync(fileURLToPath(source)) ? source : built;

import(entry.href)
  .then(function (mod) {
    return mod.main(process.argv.slice(2));
  })
  .then(
    function (code) {
      process.exitCode = code;
    },
    function (error) {
      process.stderr.write("slurpo: unexpected error: " + (error && error.stack ? error.stack : String(error)) + "\n");
      process.exitCode = 1;
    },
  );
