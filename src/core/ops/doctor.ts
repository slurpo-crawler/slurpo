// `slurpo doctor`: check what Slurpo needs from this machine. Phase 1 checks
// Node.js, the project file and write access to the state folder. Later
// phases add browsers, tools and the PATH that scheduled runs see.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { EDITOR_SCHEMA_FILE, projectJsonSchemaText } from "../config/json-schema.ts";
import { locateProject, toProjectPath } from "../config/load.ts";
import { loadProject, resolveStateDir } from "../config/project.ts";
import { DEFAULT_STATE_DIR } from "../config/resolve.ts";
import type { CheckEvent, Context } from "../events.ts";
import { EXIT, type ExitCode } from "../exit-codes.ts";
import { MIN_NODE, VERSION } from "../version.ts";
import type { ProjectOptions } from "./open.ts";

export interface DoctorOptions extends ProjectOptions {
  /** The value of --state-dir. */
  stateDir?: string | undefined;
  /** For tests: the Node.js version to judge. Default: the running one. */
  nodeVersion?: string | undefined;
}

export function doctor(options: DoctorOptions, context: Context): ExitCode {
  let failed = 0;
  const check = (name: string, status: CheckEvent["status"], detail: string): void => {
    if (status === "failed") failed += 1;
    context.emit({ type: "check", name, status, detail });
  };
  const display = (file: string): string => file.split(path.sep).join("/");

  check("Slurpo", "ok", VERSION);

  const nodeVersion = options.nodeVersion ?? process.versions.node;
  const [major = 0, minor = 0] = nodeVersion.split(".").map(Number);
  const needs = `${MIN_NODE.major}.${MIN_NODE.minor}`;
  if (major > MIN_NODE.major || (major === MIN_NODE.major && minor >= MIN_NODE.minor)) {
    check("Node.js", "ok", `${nodeVersion} (needs ${needs} or later)`);
  } else {
    check("Node.js", "failed", `${nodeVersion} is too old. Slurpo needs ${needs} or later.`);
  }

  check("System", "ok", `${process.platform} ${process.arch}`);

  // The project file.
  const located = locateProject(options.project, context.cwd);
  let stateDirKey: string | undefined;
  if (!located.ok) {
    if (options.project === undefined) {
      check("Project", "ok", "None in this folder or above. Run `slurpo init` to create one.");
    } else {
      check("Project", "failed", located.message);
    }
  } else {
    const outcome = loadProject(located.projectDir, located.rootPath);
    const file = display(located.rootPath);
    if (outcome.project) {
      stateDirKey = outcome.project.resolved.state_dir;
      const unbuilt = outcome.project.notices.length;
      check(
        "Project",
        "ok",
        unbuilt === 0 ? `${file} is valid.` : `${file} is valid. ${unbuilt} of its keys are not available yet; run \`slurpo validate\`.`,
      );
    } else {
      check("Project", "failed", `${file} has ${outcome.problems.length} problem(s). Run \`slurpo validate\` to see them.`);
    }

    // The schema that gives editors completion. It sits where the starter file points.
    const schemaFile = path.join(located.projectDir, DEFAULT_STATE_DIR, EDITOR_SCHEMA_FILE);
    const projectArgument = toProjectPath(context.cwd, located.projectDir) || ".";
    if (!existsSync(schemaFile)) {
      check("Editor schema", "warning", `${display(schemaFile)} is missing. Run \`slurpo init ${projectArgument}\` to restore it.`);
    } else if (readFileSync(schemaFile, "utf8") !== projectJsonSchemaText()) {
      check("Editor schema", "warning", `${display(schemaFile)} is from another Slurpo version. Run \`slurpo init ${projectArgument}\` to refresh it.`);
    } else {
      check("Editor schema", "ok", display(schemaFile));
    }
  }

  // Write access to the state folder.
  const stateDirChosen = options.stateDir !== undefined || (context.env.SLURPO_STATE_DIR ?? "") !== "";
  if (located.ok || stateDirChosen) {
    const stateDir = resolveStateDir(located.ok ? located.projectDir : context.cwd, stateDirKey, {
      option: options.stateDir,
      env: context.env,
      cwd: context.cwd,
    });
    const probe = path.join(stateDir, `.doctor-${process.pid}`);
    try {
      mkdirSync(stateDir, { recursive: true });
      writeFileSync(probe, "");
      rmSync(probe);
      check("State folder", "ok", `${display(stateDir)} is writable.`);
    } catch (error) {
      const reason = (error as NodeJS.ErrnoException).code ?? "unknown error";
      check("State folder", "failed", `${display(stateDir)} is not writable (${reason}).`);
    }
  }

  const code = failed === 0 ? EXIT.ok : EXIT.failed;
  context.emit({
    type: "result",
    command: "doctor",
    ok: failed === 0,
    exit_code: code,
    summary: failed === 0 ? "Nothing is wrong." : `${failed} check${failed === 1 ? "" : "s"} failed.`,
  });
  return code;
}
