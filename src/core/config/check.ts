// Checks that span keys: a step that names a site, a schedule that names a
// routine, and so on. They run after every file passed the schema.
// See docs/spec/project-file.md, section 11.

import type { Place, ProblemEvent } from "../events.ts";
import type { KeyPath, PathSegment } from "./load.ts";
import type { ResolvedProject } from "./resolve.ts";
import { type ProjectFile, STEP_ACTIONS, type SiteDefaults, type StepInput } from "./schema.ts";

type PlaceOf = (keyPath: KeyPath, prefer?: "key" | "value") => Place;

function error(code: string, message: string, place: Place): ProblemEvent {
  return { type: "problem", severity: "error", code, message, place };
}

function listNames(names: readonly string[]): string {
  return names.length === 0 ? "none are defined" : names.join(", ");
}

/** `use` must name presets. This runs before layers are merged, which needs it to hold. */
export function checkPresetNames(data: ProjectFile, placeOf: PlaceOf): ProblemEvent[] {
  const problems: ProblemEvent[] = [];
  const presets = Object.keys(data.presets ?? {});
  for (const [name, site] of Object.entries(data.sites ?? {})) {
    (site.use ?? []).forEach((preset, index) => {
      if (!presets.includes(preset)) {
        problems.push(
          error(
            "unknown-preset",
            `Site "${name}" uses the preset "${preset}", which is not defined. Presets: ${listNames(presets)}.`,
            placeOf(["sites", name, "use", index]),
          ),
        );
      }
    });
  }
  return problems;
}

/** Every other cross-key check. `resolved` is the project with layers merged. */
export function checkProject(data: ProjectFile, resolved: ResolvedProject, placeOf: PlaceOf): ProblemEvent[] {
  const problems: ProblemEvent[] = [];
  const sites = Object.keys(data.sites ?? {});
  const tools = Object.keys(data.tools ?? {});
  const routines = Object.keys(data.routines ?? {});

  // scope: any needs a limit, judged on the merged site.
  for (const [name, site] of Object.entries(resolved.sites)) {
    if (site.scope === "any" && site.max_depth === undefined && site.limits.max_files === undefined) {
      problems.push(
        error(
          "unlimited-scope",
          `Site "${name}" has scope: any with no limit, so the crawl would never end. Set max_depth or limits.max_files.`,
          placeOf(originOf(data, name, "scope")),
        ),
      );
    }
  }

  // attach rules name tools, wherever they are written.
  const attachLists: { keyPath: PathSegment[]; settings: SiteDefaults }[] = [
    { keyPath: ["defaults"], settings: data.defaults ?? {} },
    ...Object.entries(data.presets ?? {}).map(([name, settings]) => ({ keyPath: ["presets", name], settings })),
    ...Object.entries(data.sites ?? {}).map(([name, settings]) => ({ keyPath: ["sites", name], settings })),
  ];
  for (const { keyPath, settings } of attachLists) {
    (settings.attach ?? []).forEach((rule, index) => {
      if (!tools.includes(rule.from)) {
        problems.push(
          error(
            "unknown-tool",
            `This attach rule takes results from the tool "${rule.from}", which is not defined. Tools: ${listNames(tools)}.`,
            placeOf([...keyPath, "attach", index, "from"]),
          ),
        );
      }
    });
  }

  // Two sites writing into one folder would overwrite each other.
  const outputs = new Map<string, string>();
  for (const [name, site] of Object.entries(resolved.sites)) {
    const folder = normalizeFolder(site.output);
    const other = outputs.get(folder);
    if (other !== undefined) {
      const written = data.sites?.[name]?.output !== undefined;
      problems.push(
        error(
          "shared-output",
          `Sites "${other}" and "${name}" both write to ${site.output}. Each site needs its own output folder.`,
          placeOf(written ? ["sites", name, "output"] : ["sites", name], written ? "value" : "key"),
        ),
      );
    } else {
      outputs.set(folder, name);
    }
  }

  for (const [routineName, routine] of Object.entries(data.routines ?? {})) {
    const known = new Map<string, StepInput>();
    const sections: ["steps" | "finally", readonly StepInput[]][] = [
      ["steps", routine.steps],
      ["finally", routine.finally ?? []],
    ];
    for (const [section, steps] of sections) {
      steps.forEach((step, index) => {
        const base: PathSegment[] = ["routines", routineName, section, index];
        const id = step.id ?? `${section === "steps" ? "step" : "finally"}-${index + 1}`;

        for (const action of ["mirror", "localize"] as const) {
          const target = step[action];
          if (target !== undefined && !sites.includes(target)) {
            problems.push(
              error(
                "unknown-site",
                `This step would ${action} the site "${target}", which is not defined. Sites: ${listNames(sites)}.`,
                placeOf([...base, action]),
              ),
            );
          }
        }
        if (step.process !== undefined && !tools.includes(step.process)) {
          problems.push(
            error(
              "unknown-tool",
              `This step runs the tool "${step.process}", which is not defined. Tools: ${listNames(tools)}.`,
              placeOf([...base, "process"]),
            ),
          );
        }
        if (step.input !== undefined) {
          const earlier = known.get(step.input);
          if (earlier !== undefined) {
            if (earlier.mirror === undefined && earlier.process === undefined) {
              const kind = STEP_ACTIONS.find((action) => earlier[action] !== undefined) ?? "other";
              problems.push(
                error(
                  "invalid-input",
                  `input names the step "${step.input}", a ${kind} step. Input comes from a mirror or process step, or from a site.`,
                  placeOf([...base, "input"]),
                ),
              );
            }
          } else if (!sites.includes(step.input)) {
            problems.push(
              error(
                "unknown-input",
                `input "${step.input}" is neither an earlier step of this routine nor a site. Earlier steps: ${listNames([...known.keys()])}. Sites: ${listNames(sites)}.`,
                placeOf([...base, "input"]),
              ),
            );
          }
        }
        const changed = /^changed\((.+)\)$/.exec(step.if ?? "");
        if (changed && !known.has(changed[1] as string)) {
          problems.push(
            error(
              "unknown-step",
              `changed(${changed[1]}) names a step that does not come earlier in this routine. Earlier steps: ${listNames([...known.keys()])}.`,
              placeOf([...base, "if"]),
            ),
          );
        }
        if (known.has(id)) {
          problems.push(
            error(
              "duplicate-step",
              `The step id "${id}" is used twice in this routine. Give each step its own id.`,
              step.id === undefined ? placeOf(base) : placeOf([...base, "id"]),
            ),
          );
        } else {
          known.set(id, step);
        }
      });
    }
  }

  for (const [name, schedule] of Object.entries(data.schedules ?? {})) {
    if (!routines.includes(schedule.routine)) {
      problems.push(
        error(
          "unknown-routine",
          `Schedule "${name}" runs the routine "${schedule.routine}", which is not defined. Routines: ${listNames(routines)}.`,
          placeOf(["schedules", name, "routine"]),
        ),
      );
    }
  }

  return problems;
}

/** Where a site's merged value for a top-level key was written: the site, a preset, or `defaults`. */
function originOf(data: ProjectFile, siteName: string, key: keyof SiteDefaults): PathSegment[] {
  const site = data.sites?.[siteName];
  if (site?.[key] !== undefined) return ["sites", siteName, key];
  for (const preset of [...(site?.use ?? [])].reverse()) {
    if (data.presets?.[preset]?.[key] !== undefined) return ["presets", preset, key];
  }
  if (data.defaults?.[key] !== undefined) return ["defaults", key];
  return ["sites", siteName];
}

function normalizeFolder(folder: string): string {
  const parts: string[] = [];
  for (const part of folder.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(part);
  }
  return (folder.startsWith("/") ? "/" : "") + parts.join("/").toLowerCase();
}
