// Turns core events into what the terminal shows: readable text, or one JSON
// object per line with --json. This is the only place that formats output.
//
// Text mode: what was asked for (a config, a schema, a report) goes to
// standard output; problems and notices go to standard error.
// JSON mode: every event goes to standard output, one per line.

import path from "node:path";
import { stringify } from "yaml";
import type { EventSink, Place, SlurpoEvent } from "../core/events.ts";

export interface Output {
  write(text: string): unknown;
  isTTY?: boolean | undefined;
}

export interface RenderOptions {
  json: boolean;
  quiet: boolean;
  verbose: boolean;
  /** False with --no-color or when NO_COLOR is set. Colour also needs a terminal. */
  color: boolean;
  /** The folder the command was started in; file names are shown relative to it. */
  cwd: string;
}

const CODES = { red: 31, green: 32, yellow: 33, dim: 2 } as const;

export function createRenderer(stdout: Output, stderr: Output, options: RenderOptions): EventSink {
  if (options.json) {
    return (event) => {
      stdout.write(`${JSON.stringify(event)}\n`);
    };
  }

  let projectDir: string | undefined;
  const paint = (stream: Output, code: keyof typeof CODES, text: string): string =>
    options.color && stream.isTTY ? `\u001b[${CODES[code]}m${text}\u001b[0m` : text;

  /** `examples/full/slurpo.yaml:36:5`, relative to where the command was started. */
  const location = (place: Place): string => {
    const absolute = path.resolve(projectDir ?? options.cwd, place.file);
    const relative = path.relative(options.cwd, absolute);
    const shown = relative === "" || relative.startsWith("..") ? absolute : relative;
    return `${shown.split(path.sep).join("/")}:${place.line}:${place.column}`;
  };

  return (event: SlurpoEvent) => {
    switch (event.type) {
      case "project":
        projectDir = event.dir;
        return;
      case "problem": {
        const label = paint(stderr, event.severity === "error" ? "red" : "yellow", event.severity);
        const where = event.place ? `${location(event.place)}: ` : "slurpo: ";
        stderr.write(`${where}${label}: ${event.message}\n`);
        return;
      }
      case "notice": {
        if (options.quiet) return;
        const value = event.value === undefined ? "" : `: ${event.value}`;
        stderr.write(
          `${paint(stderr, "yellow", "notice")}: ${event.key}${value} is not available yet (${event.feature}, phase ${event.phase}).\n`,
        );
        const shown = options.verbose ? event.places : event.places.slice(0, 3);
        for (const place of shown) stderr.write(`        ${place.path} at ${location(place)}\n`);
        if (shown.length < event.places.length) stderr.write(`        and ${event.places.length - shown.length} more\n`);
        return;
      }
      case "message":
        if (options.quiet || (event.level === "detail" && !options.verbose)) return;
        stdout.write(`${event.text}\n`);
        return;
      case "config":
        if (event.resolved || !event.sources) {
          stdout.write(stringify(event.config, { lineWidth: 0 }));
        } else if (event.sources.length === 1) {
          stdout.write(withFinalNewline(event.sources[0]?.text ?? ""));
        } else {
          for (const source of event.sources) {
            stdout.write(`# ----- ${source.file} -----\n${withFinalNewline(source.text)}`);
          }
        }
        return;
      case "schema":
        stdout.write(`${JSON.stringify(event.schema, null, 2)}\n`);
        return;
      case "check": {
        const color = event.status === "ok" ? "green" : event.status === "warning" ? "yellow" : "red";
        stdout.write(`${paint(stdout, color, event.status.padEnd(8))}${event.name.padEnd(15)}${event.detail}\n`);
        return;
      }
      case "file":
        if (options.quiet) return;
        stdout.write(`${event.action.padEnd(10)}${event.path}\n`);
        return;
      case "result":
        if (event.summary === undefined) return;
        if (event.ok) {
          if (!options.quiet) stdout.write(`${event.summary}\n`);
        } else {
          stderr.write(`${event.summary}\n`);
        }
        return;
    }
  };
}

function withFinalNewline(text: string): string {
  return text === "" || text.endsWith("\n") ? text : `${text}\n`;
}
