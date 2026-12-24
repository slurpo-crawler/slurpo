// Applies the layers of settings: built-in defaults, `defaults`, presets in
// `use` order, then the site itself. See docs/spec/project-file.md, section 6.
// The result is what every later part of Slurpo works from.

import { defaultUserAgent } from "../version.ts";
import { isRecord } from "./load.ts";
import {
  type ProjectFile,
  type RoutineInput,
  type ScheduleInput,
  SITE_KEY_ORDER,
  type SiteDefaults,
  type SiteInput,
  type StepInput,
  type ToolInput,
} from "./schema.ts";

type Plain = Record<string, unknown>;
type Defaulted<T, K extends keyof T> = Omit<T, K> & { [P in K]-?: NonNullable<T[P]> };
type Sub<K extends keyof SiteInput> = NonNullable<SiteInput[K]>;

type SiteMaps = "limits" | "per_host" | "tls" | "revisit" | "naming" | "render" | "file_types" | "hooks";

type SiteScalarsWithDefault =
  | "use"
  | "output"
  | "scope"
  | "assets"
  | "rules"
  | "external_depth"
  | "user_agent"
  | "connections"
  | "timeout"
  | "attempts"
  | "robots"
  | "nofollow"
  | "refetch"
  | "prune"
  | "sitemaps"
  | "ambiguous_as_folder"
  | "modify"
  | "save_error_pages"
  | "log"
  | "tidy"
  | "attach"
  | "transforms"
  | "scan"
  | "scan_attributes";

/** A site with every layer applied. Keys with a default are always present. */
export type ResolvedSite = Defaulted<Omit<SiteInput, SiteMaps>, SiteScalarsWithDefault> & {
  limits: Defaulted<Sub<"limits">, "max_error_rate">;
  per_host: Defaulted<Sub<"per_host">, "connections" | "delay" | "jitter">;
  tls: Defaulted<Sub<"tls">, "insecure_hosts">;
  revisit: Required<Sub<"revisit">>;
  naming: Required<Sub<"naming">>;
  render: Defaulted<Sub<"render">, "mode" | "viewport" | "save_delay" | "materialize" | "scripts">;
  file_types: Required<Sub<"file_types">>;
  hooks: Defaulted<Sub<"hooks">, "timeout">;
};

export type ResolvedTool = Defaulted<ToolInput, "mode" | "concurrency" | "timeout" | "on_error">;

export type ResolvedStep = Defaulted<Omit<StepInput, "retry">, "id" | "if" | "continue_on_error"> & {
  retry?: Required<NonNullable<StepInput["retry"]>>;
};

export type ResolvedRoutine = Omit<RoutineInput, "steps" | "finally" | "lock_wait" | "env"> & {
  steps: ResolvedStep[];
  finally: ResolvedStep[];
  lock_wait: string;
  env: Record<string, string>;
};

export type ResolvedSchedule = Defaulted<ScheduleInput, "delay" | "run_as">;

export interface ResolvedProject {
  version: 1;
  state_dir: string;
  sites: Record<string, ResolvedSite>;
  tools: Record<string, ResolvedTool>;
  routines: Record<string, ResolvedRoutine>;
  schedules: Record<string, ResolvedSchedule>;
}

export const DEFAULT_STATE_DIR = ".slurpo";

/** Slurpo's own defaults: the first layer. The "Default" column of the specification. */
export function builtinSiteDefaults(): Plain {
  return {
    scope: "host",
    assets: "anywhere",
    rules: [],
    limits: { max_error_rate: "5%" },
    external_depth: 0,
    user_agent: defaultUserAgent(),
    connections: 4,
    per_host: { connections: 2, delay: "500ms", jitter: "50%" },
    timeout: "60s",
    attempts: 3,
    robots: "obey",
    nofollow: "obey",
    tls: { insecure_hosts: [] },
    refetch: "if-changed",
    revisit: { pages: "7d", assets: "never" },
    prune: false,
    sitemaps: false,
    ambiguous_as_folder: false,
    modify: "localize",
    save_error_pages: false,
    log: ["errors", "warnings", "summary"],
    naming: { content_disposition: "ignore", replace: [] },
    tidy: false,
    render: { mode: "http", viewport: "1280x800", save_delay: "0s", materialize: [], scripts: "keep" },
    attach: [],
    file_types: { mode: "allow-all", groups: [], custom: [], html: [], replace: [] },
    transforms: [],
    hooks: { timeout: "30s" },
    scan: [],
    scan_attributes: [],
  };
}

/** Maps whose keys are merged one by one. */
export const MERGED_MAPS: ReadonlySet<string> = new Set([
  "limits",
  "per_host",
  "revisit",
  "render",
  "naming",
  "file_types",
  "hooks",
  "tls",
]);

/** Lists of rules read in order. Layers are joined, earlier layer first. */
export const JOINED_LISTS: ReadonlySet<string> = new Set(["rules", "attach", "transforms", "naming.replace", "file_types.replace"]);

/** Puts one layer on top of another. Neither argument is changed. */
export function mergeLayer(base: Plain, layer: Plain, prefix = ""): Plain {
  const result: Plain = { ...base };
  for (const [key, value] of Object.entries(layer)) {
    if (value === undefined) continue;
    const id = prefix + key;
    const below = base[key];
    if (MERGED_MAPS.has(id) && isRecord(value)) {
      result[key] = mergeLayer(isRecord(below) ? below : {}, value, `${id}.`);
    } else if (JOINED_LISTS.has(id) && Array.isArray(value)) {
      result[key] = [...(Array.isArray(below) ? below : []), ...structuredClone(value)];
    } else {
      result[key] = structuredClone(value);
    }
  }
  return result;
}

function ordered(value: Plain, mapName = ""): Plain {
  const order = SITE_KEY_ORDER[mapName] ?? [];
  const result: Plain = {};
  for (const key of order) {
    if (value[key] === undefined) continue;
    const child = value[key];
    result[key] = mapName === "" && MERGED_MAPS.has(key) && isRecord(child) ? ordered(child, key) : child;
  }
  for (const key of Object.keys(value)) {
    if (!(key in result) && value[key] !== undefined) result[key] = value[key];
  }
  return result;
}

/** One site with every layer applied. Presets named in `use` must exist. */
export function resolveSite(name: string, site: SiteInput, defaults: SiteDefaults, presets: Record<string, SiteDefaults>): ResolvedSite {
  let merged = mergeLayer(builtinSiteDefaults(), defaults as Plain);
  for (const preset of site.use ?? []) {
    merged = mergeLayer(merged, (presets[preset] ?? {}) as Plain);
  }
  merged = mergeLayer(merged, site as Plain);
  merged.use = [...(site.use ?? [])];
  merged.output ??= `mirrors/${name}`;
  return ordered(merged) as ResolvedSite;
}

function resolveTool(tool: ToolInput): ResolvedTool {
  const { mode, concurrency, timeout, max_items, on_error, ...rest } = tool;
  return {
    ...structuredClone(rest),
    mode: mode ?? "each",
    concurrency: concurrency ?? 1,
    timeout: timeout ?? "5m",
    ...(max_items === undefined ? {} : { max_items }),
    on_error: on_error ?? "fail",
  };
}

function resolveSteps(steps: readonly StepInput[], section: "steps" | "finally"): ResolvedStep[] {
  return steps.map((step, index) => {
    const { id, if: condition, retry, continue_on_error, ...rest } = step;
    return {
      id: id ?? `${section === "steps" ? "step" : "finally"}-${index + 1}`,
      ...structuredClone(rest),
      if: condition ?? (section === "steps" ? "success" : "always"),
      ...(retry === undefined ? {} : { retry: { attempts: retry.attempts ?? 1, delay: retry.delay ?? "30s" } }),
      continue_on_error: continue_on_error ?? false,
    };
  });
}

function resolveRoutine(routine: RoutineInput): ResolvedRoutine {
  return {
    ...(routine.lock === undefined ? {} : { lock: routine.lock }),
    lock_wait: routine.lock_wait ?? "0s",
    ...(routine.timeout === undefined ? {} : { timeout: routine.timeout }),
    env: { ...(routine.env ?? {}) },
    steps: resolveSteps(routine.steps, "steps"),
    finally: resolveSteps(routine.finally ?? [], "finally"),
  };
}

function resolveSchedule(schedule: ScheduleInput): ResolvedSchedule {
  const { missed, delay, run_as, ...rest } = schedule;
  return {
    ...rest,
    ...(schedule.cron === undefined ? {} : { missed: missed ?? "skip" }),
    delay: delay ?? "0s",
    run_as: run_as ?? "user",
  };
}

function mapValues<T, R>(input: Record<string, T> | undefined, convert: (value: T, name: string) => R): Record<string, R> {
  const result: Record<string, R> = {};
  for (const [name, value] of Object.entries(input ?? {})) result[name] = convert(value, name);
  return result;
}

/** The whole project with every layer applied and every default filled in. */
export function resolveProject(data: ProjectFile): ResolvedProject {
  const defaults = data.defaults ?? {};
  const presets = data.presets ?? {};
  return {
    version: 1,
    state_dir: data.state_dir ?? DEFAULT_STATE_DIR,
    sites: mapValues(data.sites, (site, name) => resolveSite(name, site, defaults, presets)),
    tools: mapValues(data.tools, resolveTool),
    routines: mapValues(data.routines, resolveRoutine),
    schedules: mapValues(data.schedules, resolveSchedule),
  };
}
