// Loads a project from disk: read the files, check each against the schema,
// merge them, run the cross-key checks, apply the layers of settings and list
// the keys that are not available yet. This is the one way into the config
// code for every command.

import path from "node:path";
import type { NoticeEvent, Place, ProblemEvent } from "../events.ts";
import { VERSION } from "../version.ts";
import { checkPresetNames, checkProject } from "./check.ts";
import { isRecord, type KeyPath, readProjectFiles, type SourceFile } from "./load.ts";
import { findNotAvailable } from "./not-available.ts";
import { issuesToProblems, problem, sortProblems } from "./problems.ts";
import { DEFAULT_STATE_DIR, type ResolvedProject, resolveProject } from "./resolve.ts";
import { FORMAT_VERSION, type ProjectFile, ProjectFileSchema } from "./schema.ts";

/** A project that loaded without problems. */
export interface Project {
  /** The project folder, as an absolute path. */
  dir: string;
  /** The root file first, then included files. */
  files: SourceFile[];
  /** Every file merged, as written: no defaults applied. */
  data: ProjectFile;
  /** Every layer applied and every default filled in. */
  resolved: ResolvedProject;
  /** One notice per key in use whose feature is not built yet. */
  notices: NoticeEvent[];
  /** Where a key of `data` is written. */
  placeOf(keyPath: KeyPath, prefer?: "key" | "value"): Place;
}

export interface LoadOutcome {
  /** Absent when there are problems. */
  project?: Project;
  problems: ProblemEvent[];
  files: SourceFile[];
}

/** Sections whose entries are named and may each be defined in one file only. */
const NAMED_SECTIONS = ["presets", "sites", "tools", "routines", "schedules"] as const;

export function loadProject(projectDir: string, rootPath: string): LoadOutcome {
  const { files, problems } = readProjectFiles(projectDir, rootPath);
  const fileOrder = files.map((file) => file.file);
  const done = (project?: Project): LoadOutcome => ({
    ...(project ? { project } : {}),
    problems: sortProblems(problems, fileOrder),
    files,
  });

  // 1. Each file against the schema.
  for (const file of files) {
    if (file.data === undefined) continue; // YAML errors are already listed
    const version = isRecord(file.data) ? file.data.version : undefined;
    if (typeof version === "number" && Number.isInteger(version) && version > FORMAT_VERSION) {
      problems.push(
        problem(
          "newer-version",
          `This file is format version ${version}. Slurpo ${VERSION} reads version ${FORMAT_VERSION}. Update Slurpo to use this project.`,
          file,
          ["version"],
        ),
      );
      continue;
    }
    const parsed = ProjectFileSchema.safeParse(file.data);
    if (!parsed.success) problems.push(...issuesToProblems(parsed.error.issues, file));
    if (file !== files[0] && isRecord(file.data) && file.data.state_dir !== undefined) {
      problems.push(problem("misplaced-key", "state_dir is only allowed in the project's main file.", file, ["state_dir"], "key"));
    }
  }
  if (problems.length > 0) return done();

  // 2. Merge the files. Nothing is overridden: a second definition is an error.
  const root = files[0] as SourceFile;
  const owners = new Map<string, SourceFile>();
  const merged: Record<string, unknown> = { version: FORMAT_VERSION };
  const claim = (file: SourceFile, keyPath: [string, string], label: string): boolean => {
    const id = JSON.stringify(keyPath);
    const first = owners.get(id);
    if (first !== undefined) {
      const there = first.place(keyPath, "key");
      problems.push(
        problem(
          "defined-twice",
          `${label} is already defined in ${there.file} at line ${there.line}. It may be defined in one file only.`,
          file,
          keyPath,
          "key",
        ),
      );
      return false;
    }
    owners.set(id, file);
    return true;
  };

  for (const file of files) {
    const data = file.data as ProjectFile;
    if (file === root) {
      if (data.include !== undefined) merged.include = data.include;
      if (data.state_dir !== undefined) merged.state_dir = data.state_dir;
    }
    for (const [key, value] of Object.entries(data.defaults ?? {})) {
      if (!claim(file, ["defaults", key], `The default "${key}"`)) continue;
      merged.defaults = { ...(merged.defaults as object | undefined), [key]: value };
    }
    for (const section of NAMED_SECTIONS) {
      for (const [name, value] of Object.entries(data[section] ?? {})) {
        if (!claim(file, [section, name], `${section}.${name}`)) continue;
        merged[section] = { ...(merged[section] as object | undefined), [name]: value };
      }
    }
  }
  if (problems.length > 0) return done();

  const data = merged as ProjectFile;
  const placeOf = (keyPath: KeyPath, prefer: "key" | "value" = "value"): Place => {
    const owner = keyPath.length >= 2 ? owners.get(JSON.stringify(keyPath.slice(0, 2))) : undefined;
    return (owner ?? root).place(keyPath, prefer);
  };

  // 3. Checks across keys, then the layers.
  problems.push(...checkPresetNames(data, placeOf));
  if (problems.length > 0) return done();
  const resolved = resolveProject(data);
  problems.push(...checkProject(data, resolved, placeOf));
  if (problems.length > 0) return done();

  const notices = findNotAvailable(data, (keyPath) => placeOf(keyPath, "key"));
  return done({ dir: projectDir, files, data, resolved, notices, placeOf });
}

export interface StateDirSources {
  /** The value of --state-dir, if given. */
  option?: string | undefined;
  env: Readonly<Record<string, string | undefined>>;
  cwd: string;
}

/**
 * The state folder as an absolute path. `--state-dir` wins over
 * `SLURPO_STATE_DIR`, which wins over the `state_dir` key; the first two are
 * relative to the current folder, the key to the project folder.
 */
export function resolveStateDir(projectDir: string, stateDirKey: string | undefined, sources: StateDirSources): string {
  if (sources.option !== undefined && sources.option !== "") return path.resolve(sources.cwd, sources.option);
  const fromEnv = sources.env.SLURPO_STATE_DIR;
  if (fromEnv !== undefined && fromEnv !== "") return path.resolve(sources.cwd, fromEnv);
  return path.resolve(projectDir, stateDirKey ?? DEFAULT_STATE_DIR);
}
