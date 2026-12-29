// Shared test helpers. Nothing here contacts the network.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli/main.ts";
import { loadProject, type LoadOutcome } from "../src/core/config/project.ts";

export const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Runs the command line inside this process. The environment is empty unless
 * given, and the working folder is the repository root unless given, so
 * output does not depend on the machine.
 */
export async function runCli(args: string[], options: { cwd?: string; env?: Record<string, string> } = {}): Promise<CliResult> {
  let stdout = "";
  let stderr = "";
  const code = await main(args, {
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
    env: options.env ?? {},
    cwd: options.cwd ?? repoRoot,
  });
  return { code, stdout, stderr };
}

/** The events of a `--json` run. */
export function parseEvents(stdout: string): Record<string, unknown>[] {
  return stdout
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/**
 * Compares text with a file in test/snapshots/. `npm run snapshots:update`
 * rewrites the files; review that diff like code.
 */
export function matchSnapshot(t: TestContext, name: string, text: string): void {
  t.assert.fileSnapshot(text, path.join(repoRoot, "test", "snapshots", name), {
    serializers: [(value: unknown) => String(value)],
  });
}

/** A temporary folder that is removed when the test ends. */
export function tempDir(t: TestContext): string {
  const folder = mkdtempSync(path.join(tmpdir(), "slurpo-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** Writes files (path to content) into a new temporary project folder. */
export function tempProject(t: TestContext, files: Record<string, string>): string {
  const folder = tempDir(t);
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(folder, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return folder;
}

/** Loads a project made of the given files. `slurpo.yaml` is the main file. */
export function loadFiles(t: TestContext, files: Record<string, string>): LoadOutcome {
  const folder = tempProject(t, files);
  return loadProject(folder, path.join(folder, "slurpo.yaml"));
}

/** Loads a one-file project. */
export function loadText(t: TestContext, text: string): LoadOutcome {
  return loadFiles(t, { "slurpo.yaml": text });
}

/** `file:line:column code` for each problem: compact, and stable to compare. */
export function problemList(outcome: LoadOutcome): string[] {
  return outcome.problems.map((problem) => {
    const place = problem.place ? `${problem.place.file}:${problem.place.line}:${problem.place.column}` : "-";
    return `${place} ${problem.code}`;
  });
}
