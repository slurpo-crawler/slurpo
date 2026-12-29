// `slurpo init [folder]`: create a starter project. Safe to run again on an
// existing project: it never changes `slurpo.yaml`, and only restores the
// editor schema and any missing `.gitignore` lines.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EDITOR_SCHEMA_FILE, projectJsonSchemaText } from "../config/json-schema.ts";
import { PROJECT_FILE_NAME } from "../config/load.ts";
import { DEFAULT_STATE_DIR } from "../config/resolve.ts";
import type { Context, FileEvent } from "../events.ts";
import { EXIT, type ExitCode } from "../exit-codes.ts";

export interface InitOptions {
  /** Where to create the project. Default: the current folder. */
  folder?: string | undefined;
}

export const STARTER_PROJECT = `# yaml-language-server: $schema=${DEFAULT_STATE_DIR}/${EDITOR_SCHEMA_FILE}
# A Slurpo project. Check this file with: slurpo validate
version: 1

sites:
  example:
    start_urls:
      - https://example.com/
`;

/** What a project keeps out of git: state, mirrors and files made by tools. */
export const GITIGNORE_LINES = [`${DEFAULT_STATE_DIR}/`, "mirrors/", "derived/"];

export function init(options: InitOptions, context: Context): ExitCode {
  const folder = path.resolve(context.cwd, options.folder ?? ".");
  const shown = (file: string): string => {
    const relative = path.relative(context.cwd, file).split(path.sep).join("/");
    return relative === "" ? "." : relative.startsWith("..") ? file.split(path.sep).join("/") : relative;
  };
  const report = (action: FileEvent["action"], file: string): void => {
    context.emit({ type: "file", action, path: shown(file) });
  };

  try {
    mkdirSync(folder, { recursive: true });

    const projectFile = path.join(folder, PROJECT_FILE_NAME);
    if (existsSync(projectFile)) {
      report("unchanged", projectFile);
    } else {
      writeFileSync(projectFile, STARTER_PROJECT);
      report("created", projectFile);
    }

    const gitignore = path.join(folder, ".gitignore");
    if (existsSync(gitignore)) {
      const current = readFileSync(gitignore, "utf8");
      const present = new Set(current.split(/\r?\n/).map((line) => line.trim()));
      const missing = GITIGNORE_LINES.filter((line) => !present.has(line) && !present.has(line.replace(/\/$/, "")));
      if (missing.length === 0) {
        report("unchanged", gitignore);
      } else {
        const separator = current === "" || current.endsWith("\n") ? "" : "\n";
        writeFileSync(gitignore, `${current}${separator}${missing.join("\n")}\n`);
        report("updated", gitignore);
      }
    } else {
      writeFileSync(gitignore, `# Slurpo state and output\n${GITIGNORE_LINES.join("\n")}\n`);
      report("created", gitignore);
    }

    // The schema lives where the starter file's first line points.
    const schemaFile = path.join(folder, DEFAULT_STATE_DIR, EDITOR_SCHEMA_FILE);
    const schemaText = projectJsonSchemaText();
    if (!existsSync(schemaFile)) {
      mkdirSync(path.dirname(schemaFile), { recursive: true });
      writeFileSync(schemaFile, schemaText);
      report("created", schemaFile);
    } else if (readFileSync(schemaFile, "utf8") !== schemaText) {
      writeFileSync(schemaFile, schemaText);
      report("updated", schemaFile);
    } else {
      report("unchanged", schemaFile);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    context.emit({ type: "problem", severity: "error", code: "cannot-write", message: `Cannot set up the project in ${shown(folder)}: ${reason}` });
    context.emit({ type: "result", command: "init", ok: false, exit_code: EXIT.failed, summary: "The project was not set up." });
    return EXIT.failed;
  }

  const where = shown(folder);
  const projectArgument = where === "." ? "" : ` --project ${where}`;
  context.emit({
    type: "result",
    command: "init",
    ok: true,
    exit_code: EXIT.ok,
    summary: `Project ready in ${where === "." ? "this folder" : where}. Edit ${shown(path.join(folder, PROJECT_FILE_NAME))}, then run: slurpo validate${projectArgument}`,
  });
  return EXIT.ok;
}
