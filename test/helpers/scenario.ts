// A crawl of one scenario of the test website, inside the test process.
// See docs/spec/engine.md, section 4.7.
//
// PROVISIONAL: `mirrorScenario` runs the `mirror` operation of
// src/core/ops/mirror.ts, which work package 10 builds. Until that file
// exists it is written against the signature of engine.md, section 1 (`MirrorOp`
// below) and loads the module by name when it is called. A test can also pass
// its own `mirror` function. When ops/mirror.ts is in place, `loadMirror` can
// become an ordinary import.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse, stringify } from "yaml";
import { loadProject, resolveStateDir } from "../../src/core/config/project.ts";
import type { Context, SlurpoEvent } from "../../src/core/events.ts";
import { type LoggedRequest, type StartOptions, startTestsite, type Testsite } from "../../testsite/server.ts";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCENARIOS_DIR = path.join(REPO, "testsite", "scenarios");
const MIRROR_MODULE = path.join(REPO, "src", "core", "ops", "mirror.ts");

/** The options of `mirror` in docs/spec/engine.md, section 1. */
export interface MirrorOptions {
  project?: string;
  stateDir?: string;
  site: string;
  maxFiles?: number;
  fresh?: boolean;
  dryRun?: boolean;
  stop: AbortSignal;
}

/** `mirror` of src/core/ops/mirror.ts: it returns the exit code. */
export type MirrorOp = (o: MirrorOptions, c: Context) => Promise<number>;

export interface ScenarioOverrides {
  /**
   * Settings laid over the site's entry in the scenario's `project.yaml`:
   * `{ max_depth: 1, per_host: { delay: "0ms" } }`. Maps are merged key by key;
   * a list or a single value replaces what the file has. A run that continues
   * another (`again`) keeps that run's settings and lays these over them.
   */
  site?: Record<string, unknown>;
  /** The name under `sites:` to mirror. Default: the scenario's name. */
  siteName?: string;
  /** `--max-files`, `--fresh` and `--dry-run` of `slurpo mirror`. */
  maxFiles?: number;
  fresh?: boolean;
  dryRun?: boolean;
  /** Stops the crawl when it fires, as SIGINT does on the command line. */
  stop?: AbortSignal;
  /** The environment the command sees, for secret references such as `${env:NAME}`. Empty unless given. */
  env?: Record<string, string>;
  /** More files to write into the temporary project, path to content. */
  files?: Record<string, string>;
  /** Values for the scenario's own code: `context.settings` in its `scenario.ts`. */
  settings?: Record<string, unknown>;
  /** Other options of the test website. */
  testsite?: StartOptions;
  /** Continue an earlier run: the same project, state, mirror and test website. */
  from?: ScenarioRun;
  /** The operation to run in place of `mirror` of src/core/ops/mirror.ts. */
  mirror?: MirrorOp;
}

export interface ScenarioRun {
  /** The exit code of the command. */
  code: number;
  /** Every event the command sent, in order. */
  events: SlurpoEvent[];
  /** The requests the test website received during this run, in order. */
  log: LoggedRequest[];
  /** The test website. Its `log` holds the requests of every run since it started. */
  testsite: Testsite;
  /** The scenario's name. */
  scenario: string;
  /** The name under `sites:` that was mirrored. */
  siteName: string;
  /** The temporary project folder. Its project file is `slurpo.yaml`. */
  projectDir: string;
  /** The site's output folder, as an absolute path. */
  mirrorDir: string;
  /** The state folder, as an absolute path. */
  stateDir: string;
  /** Runs the scenario again in the same folders and against the same test website. */
  again(overrides?: Omit<ScenarioOverrides, "from" | "settings" | "testsite">): Promise<ScenarioRun>;
}

/** The events of one type, with their type known to the compiler. */
export function eventsOfType<T extends SlurpoEvent["type"]>(events: readonly SlurpoEvent[], type: T): Extract<SlurpoEvent, { type: T }>[] {
  return events.filter((event): event is Extract<SlurpoEvent, { type: T }> => event.type === type);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Lays `over` on `base`: maps are merged key by key, anything else replaces. Neither argument is changed. */
export function overlay(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    const below = result[key];
    result[key] = isPlainObject(value) && isPlainObject(below) ? overlay(below, value) : structuredClone(value);
  }
  return result;
}

async function loadMirror(): Promise<MirrorOp> {
  if (!existsSync(MIRROR_MODULE)) {
    throw new Error(
      "mirrorScenario needs src/core/ops/mirror.ts, which work package 10 builds (docs/spec/engine.md, section 5). Until then, pass `mirror` in the overrides.",
    );
  }
  const loaded = (await import(pathToFileURL(MIRROR_MODULE).href)) as { mirror?: unknown };
  if (typeof loaded.mirror !== "function") throw new Error("src/core/ops/mirror.ts does not export a function `mirror`.");
  return loaded.mirror as MirrorOp;
}

/** The operation each run used, so that `again` uses it too. */
const mirrorOps = new WeakMap<ScenarioRun, MirrorOp>();

/** The settings each run laid over the site, so that `again` adds to them. */
const siteOverrides = new WeakMap<ScenarioRun, Record<string, unknown>>();

/** A temporary folder that is removed when the test ends. */
function tempDir(t: TestContext): string {
  const folder = mkdtempSync(path.join(tmpdir(), "slurpo-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** The test website that the port map of this process points at, if any. One at a time: the map is read from the process environment. */
let current: Testsite | null = null;

async function startFor(t: TestContext, name: string, overrides: ScenarioOverrides): Promise<Testsite> {
  if (current !== null) {
    throw new Error(
      "mirrorScenario: a scenario of an earlier call is still running in this process. The test port map is one for the whole process, so run scenarios one after the other, each in its own test, or continue a run with `again`.",
    );
  }
  const site = await startTestsite({
    ...overrides.testsite,
    settings: { ...overrides.testsite?.settings, ...(overrides.settings ? { [name]: overrides.settings } : {}) },
  });
  current = site;
  const names = Object.keys(site.env) as (keyof Testsite["env"])[];
  const before = names.map((key) => process.env[key]);
  Object.assign(process.env, site.env);
  t.after(async () => {
    names.forEach((key, index) => {
      const value = before[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    current = null;
    await site.close();
  });
  return site;
}

/**
 * Mirrors a scenario of the test website and says what happened.
 *
 * It starts the test website, points the test port map and the test
 * certificate authority at it (the three `SLURPO_TEST_` variables, for as long
 * as the test runs), writes the scenario's `project.yaml` as `slurpo.yaml`
 * into a temporary project with the overrides laid over it, and runs `mirror`
 * inside this process. The website is closed and the folders are removed when
 * the test ends.
 */
export async function mirrorScenario(t: TestContext, name: string, overrides: ScenarioOverrides = {}): Promise<ScenarioRun> {
  const projectFile = path.join(SCENARIOS_DIR, name, "project.yaml");
  if (!existsSync(projectFile)) {
    throw new Error(`The scenario "${name}" has no testsite/scenarios/${name}/project.yaml to mirror it with.`);
  }
  const earlier = overrides.from;
  if (earlier !== undefined && earlier.scenario !== name) {
    throw new Error(`mirrorScenario: \`from\` is a run of "${earlier.scenario}", not of "${name}".`);
  }
  const siteName = overrides.siteName ?? earlier?.siteName ?? name;
  const testsite = earlier?.testsite ?? (await startFor(t, name, overrides));
  const projectDir = earlier?.projectDir ?? tempDir(t);

  // The project file: the scenario's own, with the overrides on the site. A
  // run that continues another keeps that run's overrides and adds its own.
  const laidOver = overlay((earlier ? siteOverrides.get(earlier) : undefined) ?? {}, overrides.site ?? {});
  const mainFile = path.join(projectDir, "slurpo.yaml");
  if (earlier === undefined || overrides.site !== undefined) {
    const data: unknown = parse(readFileSync(projectFile, "utf8"));
    const sites = isPlainObject(data) && isPlainObject(data.sites) ? data.sites : undefined;
    const entry = sites?.[siteName];
    if (!isPlainObject(data) || sites === undefined || !isPlainObject(entry)) {
      throw new Error(`testsite/scenarios/${name}/project.yaml has no site named "${siteName}".`);
    }
    sites[siteName] = overlay(entry, laidOver);
    writeFileSync(mainFile, stringify(data, { lineWidth: 0 }));
  }
  for (const [file, content] of Object.entries(overrides.files ?? {})) {
    const target = path.join(projectDir, ...file.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }

  const env = overrides.env ?? {};
  const outcome = loadProject(projectDir, mainFile);
  if (outcome.project === undefined) {
    const problems = outcome.problems.map((problem) => `  ${problem.place ? `${problem.place.file}:${problem.place.line}: ` : ""}${problem.message}`);
    throw new Error(`The project of scenario "${name}" is not valid:\n${problems.join("\n")}`);
  }
  const resolved = outcome.project.resolved;
  const site = resolved.sites[siteName];
  if (site === undefined) throw new Error(`The project of scenario "${name}" has no site named "${siteName}".`);
  const mirrorDir = path.resolve(projectDir, site.output);
  const stateDir = resolveStateDir(projectDir, outcome.project.data.state_dir, { env, cwd: projectDir });

  const mirror = overrides.mirror ?? (earlier ? mirrorOps.get(earlier) : undefined) ?? (await loadMirror());
  const events: SlurpoEvent[] = [];
  const firstRequest = testsite.log.length;
  const code = await mirror(
    {
      project: projectDir,
      site: siteName,
      ...(overrides.maxFiles !== undefined ? { maxFiles: overrides.maxFiles } : {}),
      ...(overrides.fresh !== undefined ? { fresh: overrides.fresh } : {}),
      ...(overrides.dryRun !== undefined ? { dryRun: overrides.dryRun } : {}),
      stop: overrides.stop ?? new AbortController().signal,
    },
    { emit: (event) => events.push(event), cwd: projectDir, env },
  );

  const run: ScenarioRun = {
    code,
    events,
    log: testsite.log.slice(firstRequest),
    testsite,
    scenario: name,
    siteName,
    projectDir,
    mirrorDir,
    stateDir,
    again: (more = {}) => mirrorScenario(t, name, { ...more, from: run }),
  };
  mirrorOps.set(run, mirror);
  siteOverrides.set(run, laidOver);
  return run;
}
