// `slurpo config show` and `slurpo config schema`.

import { projectJsonSchema } from "../config/json-schema.ts";
import type { Context } from "../events.ts";
import { EXIT, type ExitCode } from "../exit-codes.ts";
import { openProject, type ProjectOptions } from "./open.ts";

export interface ConfigShowOptions extends ProjectOptions {
  /** Print every site with defaults and presets applied, not the files as written. */
  resolved?: boolean | undefined;
}

/**
 * Secret references are printed as written (`${env:NAME}`), never resolved,
 * so the output is safe to paste into an issue or a log.
 */
export function configShow(options: ConfigShowOptions, context: Context): ExitCode {
  const opened = openProject(options, context);
  if (!opened.ok) {
    context.emit({ type: "result", command: "config show", ok: false, exit_code: EXIT.usage, summary: "The project file is not valid." });
    return EXIT.usage;
  }
  const { project } = opened;
  if (options.resolved) {
    context.emit({ type: "config", resolved: true, config: project.resolved });
  } else {
    context.emit({
      type: "config",
      resolved: false,
      config: project.data,
      sources: project.files.map((file) => ({ file: file.file, text: file.text })),
    });
  }
  context.emit({ type: "result", command: "config show", ok: true, exit_code: EXIT.ok });
  return EXIT.ok;
}

export function configSchema(context: Context): ExitCode {
  context.emit({ type: "schema", schema: projectJsonSchema() });
  context.emit({ type: "result", command: "config schema", ok: true, exit_code: EXIT.ok });
  return EXIT.ok;
}
