// The `slurpo` command. It parses arguments, hands the work to the core, and
// renders the core's events. It holds no logic of its own, so the desktop
// app and plug-ins can call the same core functions.

import { Command, CommanderError } from "commander";
import type { Context, EventSink } from "../core/events.ts";
import { EXIT } from "../core/exit-codes.ts";
import { configSchema, configShow } from "../core/ops/config.ts";
import { doctor } from "../core/ops/doctor.ts";
import { init } from "../core/ops/init.ts";
import { validate } from "../core/ops/validate.ts";
import { VERSION } from "../core/version.ts";
import { createRenderer, type Output } from "./render.ts";

export interface Io {
  stdout: Output;
  stderr: Output;
  env: Readonly<Record<string, string | undefined>>;
  cwd: string;
}

interface GlobalOptions {
  project?: string;
  json?: boolean;
  quiet?: boolean;
  verbose?: boolean;
  color: boolean;
  stateDir?: string;
}

/**
 * Commands of docs/plan.md, section 6, that are not built yet. Each answers
 * with a clear "not available yet" and exit code 2 until its phase builds it
 * and removes its line here.
 */
const PLANNED_COMMANDS: readonly (readonly [name: string, phase: number, summary: string])[] = [
  ["mirror", 2, "Crawl one site and localize it"],
  ["get", 2, "Mirror URLs once, without a project file"],
  ["localize", 2, "Regenerate the browsable pages of a site"],
  ["serve", 2, "Serve a mirror on 127.0.0.1 for viewing"],
  ["status", 3, "Show counts, the last run and any run in progress"],
  ["ctl", 3, "Pause, resume or stop a run in progress"],
  ["report", 3, "Print the last crawl's errors and suggestions"],
  ["login", 4, "Log in to a site in a browser window and save the session"],
  ["session", 4, "Test or remove a saved session"],
  ["browser", 4, "Find a usable browser, or download one"],
  ["tool", 4, "Run a built-in tool: text, screenshot or pdf"],
  ["run", 5, "Run a routine"],
  ["runs", 5, "Read run history"],
  ["process", 6, "Run one tool over one site"],
  ["daemon", 8, "Run schedules in the foreground"],
  ["schedule", 8, "Put schedules into launchd, systemd or Task Scheduler"],
  ["service", 8, "Register the daemon to start at boot or login"],
  ["check-links", 9, "Test every link of a site without mirroring"],
  ["import", 10, "Convert SiteSucker settings into a site entry"],
  ["ui", 13, "Serve the local web UI"],
];

/** Runs the command line and returns the exit code. Nothing here ends the process. */
export async function main(argv: readonly string[], io: Partial<Io> = {}): Promise<number> {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const env = io.env ?? process.env;
  const cwd = io.cwd ?? process.cwd();

  let exitCode: number = EXIT.ok;
  let emit: EventSink = () => {};

  const program = new Command();
  program
    .name("slurpo")
    .description("Download whole websites for offline use.")
    .version(VERSION, "-V, --version", "Print the version")
    .helpOption("-h, --help", "Show help")
    .option("--project <folder or file>", "The project to use (default: the nearest slurpo.yaml at or above this folder)")
    .option("--json", "Print one JSON event per line")
    .option("--quiet", "Print only problems")
    .option("--verbose", "Print more detail")
    .option("--no-color", "Never use colour")
    .option("--state-dir <folder>", "Where state is kept (default: .slurpo in the project)")
    .showHelpAfterError("Run `slurpo --help` for usage.")
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        stdout.write(text);
      },
      writeErr: (text) => {
        stderr.write(text);
      },
    });

  /** Builds the context for a command from the global options. */
  const start = (command: Command): { context: Context; options: GlobalOptions } => {
    const options = command.optsWithGlobals<GlobalOptions>();
    emit = createRenderer(stdout, stderr, {
      json: options.json === true,
      quiet: options.quiet === true,
      verbose: options.verbose === true,
      color: options.color && (env.NO_COLOR ?? "") === "",
      cwd,
    });
    return { context: { emit, cwd, env }, options };
  };

  program
    .command("init")
    .description("Create a starter slurpo.yaml, .gitignore and editor schema")
    .argument("[folder]", "Where to create the project", ".")
    .action((folder: string, _options: unknown, command: Command) => {
      const { context } = start(command);
      exitCode = init({ folder }, context);
    });

  program
    .command("validate")
    .description("Check the project file")
    .option("--strict", "Also fail on keys whose feature is not built yet")
    .action((_options: unknown, command: Command) => {
      const { context, options } = start(command);
      exitCode = validate({ project: options.project, strict: command.opts<{ strict?: boolean }>().strict }, context);
    });

  const config = program.command("config").description("Show the project's settings or the file format");
  config
    .command("show")
    .description("Print the project file, or every site with defaults and presets applied")
    .option("--resolved", "Apply defaults and presets")
    .action((_options: unknown, command: Command) => {
      const { context, options } = start(command);
      exitCode = configShow({ project: options.project, resolved: command.opts<{ resolved?: boolean }>().resolved }, context);
    });
  config
    .command("schema")
    .description("Print the JSON Schema of the project file")
    .action((_options: unknown, command: Command) => {
      const { context } = start(command);
      exitCode = configSchema(context);
    });
  planned(config, "set", 10, "Edit the project file, keeping comments");

  program
    .command("doctor")
    .description("Check what Slurpo needs from this machine")
    .action((_options: unknown, command: Command) => {
      const { context, options } = start(command);
      exitCode = doctor({ project: options.project, stateDir: options.stateDir }, context);
    });

  for (const [name, phase, summary] of PLANNED_COMMANDS) planned(program, name, phase, summary);

  function planned(parent: Command, name: string, phase: number, summary: string): void {
    parent
      .command(name)
      .description(`${summary} (not available yet: phase ${phase})`)
      .allowUnknownOption()
      .allowExcessArguments()
      .helpOption(false)
      .action((...args: unknown[]) => {
        const command = args[args.length - 1] as Command;
        const { context } = start(command);
        const full = parent === program ? name : `${parent.name()} ${name}`;
        context.emit({
          type: "problem",
          severity: "error",
          code: "not-available-yet",
          message: `\`slurpo ${full}\` is not available yet. It is planned for phase ${phase} (docs/plan.md).`,
        });
        context.emit({ type: "result", command: full, ok: false, exit_code: EXIT.usage });
        exitCode = EXIT.usage;
      });
  }

  try {
    await program.parseAsync([...argv], { from: "user" });
  } catch (error) {
    if (!(error instanceof CommanderError)) throw error;
    // Help and --version end here with success; anything else is wrong usage.
    if (error.exitCode === 0) return EXIT.ok;
    if (argv.includes("--json")) {
      const message = error.message.replace(/^error: /, "");
      stdout.write(`${JSON.stringify({ type: "problem", severity: "error", code: "usage", message })}\n`);
      stdout.write(`${JSON.stringify({ type: "result", command: "", ok: false, exit_code: EXIT.usage })}\n`);
    }
    return EXIT.usage;
  }
  return exitCode;
}
