// Shared first step of every command that works on a project: find it, load
// it, and report what is wrong with it.

import { locateProject, toProjectPath } from "../config/load.ts";
import { loadProject, type Project } from "../config/project.ts";
import type { Context } from "../events.ts";

export interface ProjectOptions {
  /** The value of --project: a folder or a project file. */
  project?: string | undefined;
}

export type Opened =
  | { ok: true; project: Project }
  /** `problems` is 0 when the project could not even be found. */
  | { ok: false; problems: number; file?: string };

/** Emits a `project` event, then any problems. Notices are left to the caller. */
export function openProject(options: ProjectOptions, context: Context): Opened {
  const located = locateProject(options.project, context.cwd);
  if (!located.ok) {
    context.emit({ type: "problem", severity: "error", code: "no-project", message: located.message });
    return { ok: false, problems: 0 };
  }
  const file = toProjectPath(located.projectDir, located.rootPath);
  context.emit({ type: "project", dir: located.projectDir.split("\\").join("/"), file });

  const outcome = loadProject(located.projectDir, located.rootPath);
  for (const problem of outcome.problems) context.emit(problem);
  if (!outcome.project) return { ok: false, problems: outcome.problems.length, file };
  return { ok: true, project: outcome.project };
}
