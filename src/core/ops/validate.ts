// `slurpo validate`: check the project file and say what is wrong with it.

import type { Context } from "../events.ts";
import { EXIT, type ExitCode } from "../exit-codes.ts";
import { openProject, type ProjectOptions } from "./open.ts";

export interface ValidateOptions extends ProjectOptions {
  /** Also fail on keys whose feature is not built yet. */
  strict?: boolean | undefined;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function validate(options: ValidateOptions, context: Context): ExitCode {
  const finish = (code: ExitCode, summary: string): ExitCode => {
    context.emit({ type: "result", command: "validate", ok: code === EXIT.ok, exit_code: code, summary });
    return code;
  };

  const opened = openProject(options, context);
  if (!opened.ok) {
    return finish(
      EXIT.usage,
      opened.file === undefined ? "No project file was checked." : `${count(opened.problems, "problem", "problems")} in ${opened.file}.`,
    );
  }

  const { project } = opened;
  for (const notice of project.notices) context.emit(notice);

  const file = project.files[0]?.file ?? "slurpo.yaml";
  const parts = [
    count(Object.keys(project.resolved.sites).length, "site", "sites"),
    count(Object.keys(project.resolved.tools).length, "tool", "tools"),
    count(Object.keys(project.resolved.routines).length, "routine", "routines"),
    count(Object.keys(project.resolved.schedules).length, "schedule", "schedules"),
  ].join(", ");
  const unbuilt = project.notices.length;

  if (unbuilt > 0 && options.strict) {
    return finish(
      EXIT.usage,
      `${file} is well formed, but uses ${count(unbuilt, "key that is", "keys that are")} not available yet. --strict treats that as an error.`,
    );
  }
  const note = unbuilt === 0 ? "" : ` ${count(unbuilt, "key is", "keys are")} not available yet; see the notices.`;
  return finish(EXIT.ok, `${file} is valid: ${parts}.${note}`);
}
