// Finds a project, reads `slurpo.yaml` and every file it includes, and keeps
// the line and column of every key and value so that later checks can point
// at the right place. No validation of meaning happens here.

import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isAlias, isMap, isScalar, isSeq, LineCounter, type Node, parseDocument } from "yaml";
import type { Place, ProblemEvent } from "../events.ts";

export const PROJECT_FILE_NAME = "slurpo.yaml";

export type PathSegment = string | number;
export type KeyPath = readonly PathSegment[];

interface Where {
  line: number;
  column: number;
}

/** `["sites", "docs", "rules", 0]` to `sites.docs.rules[0]`. */
export function formatPath(keyPath: KeyPath): string {
  let text = "";
  for (const segment of keyPath) {
    if (typeof segment === "number") {
      text += `[${segment}]`;
    } else if (/^[A-Za-z0-9_-]+$/.test(segment)) {
      text += text === "" ? segment : `.${segment}`;
    } else {
      text += `[${JSON.stringify(segment)}]`;
    }
  }
  return text === "" ? "(top of file)" : text;
}

/** One YAML file of a project. */
export class SourceFile {
  /** Path relative to the project folder, with `/`. */
  readonly file: string;
  readonly absolutePath: string;
  readonly text: string;
  /** The file's content as plain data. Undefined when it could not be parsed. */
  data: unknown = undefined;
  readonly #keys = new Map<string, Where>();
  readonly #values = new Map<string, Where>();

  constructor(file: string, absolutePath: string, text: string) {
    this.file = file;
    this.absolutePath = absolutePath;
    this.text = text;
  }

  record(keyPath: KeyPath, kind: "key" | "value", where: Where): void {
    const map = kind === "key" ? this.#keys : this.#values;
    const id = JSON.stringify(keyPath);
    if (!map.has(id)) map.set(id, where);
  }

  /**
   * The place of a key or value. When the exact path has no position (a
   * missing key, say) the nearest enclosing one is used.
   */
  place(keyPath: KeyPath, prefer: "key" | "value" = "value"): Place {
    const [first, second] = prefer === "key" ? [this.#keys, this.#values] : [this.#values, this.#keys];
    for (let length = keyPath.length; length >= 0; length--) {
      const id = JSON.stringify(keyPath.slice(0, length));
      const where = first.get(id) ?? second.get(id);
      if (where) return { path: formatPath(keyPath), file: this.file, line: where.line, column: where.column };
    }
    return { path: formatPath(keyPath), file: this.file, line: 1, column: 1 };
  }
}

export type Located =
  | { ok: true; projectDir: string; rootPath: string }
  | { ok: false; message: string };

/**
 * Finds the project. `option` is the value of --project: a folder that holds
 * `slurpo.yaml`, or a project file by any name. Without it, the nearest
 * `slurpo.yaml` at or above `cwd` is used.
 */
export function locateProject(option: string | undefined, cwd: string): Located {
  if (option !== undefined) {
    const target = path.resolve(cwd, option);
    let stats: ReturnType<typeof statSync>;
    try {
      stats = statSync(target);
    } catch {
      return { ok: false, message: `No such file or folder: ${option}` };
    }
    if (stats.isDirectory()) {
      const rootPath = path.join(target, PROJECT_FILE_NAME);
      if (!existsSync(rootPath)) {
        return { ok: false, message: `No ${PROJECT_FILE_NAME} in ${option}. Run \`slurpo init ${option}\` to create one.` };
      }
      return { ok: true, projectDir: target, rootPath };
    }
    return { ok: true, projectDir: path.dirname(target), rootPath: target };
  }
  let folder = path.resolve(cwd);
  for (;;) {
    const candidate = path.join(folder, PROJECT_FILE_NAME);
    if (existsSync(candidate)) return { ok: true, projectDir: folder, rootPath: candidate };
    const parent = path.dirname(folder);
    if (parent === folder) break;
    folder = parent;
  }
  return {
    ok: false,
    message: `No ${PROJECT_FILE_NAME} here or in any folder above. Run \`slurpo init\` to create one, or pass --project.`,
  };
}

/** A path relative to the project folder, written with `/` on every system. */
export function toProjectPath(projectDir: string, absolutePath: string): string {
  const relative = path.relative(projectDir, absolutePath);
  return relative.split(path.sep).join("/");
}

export interface ReadResult {
  /** The root file first, then included files in the order they were reached. */
  files: SourceFile[];
  problems: ProblemEvent[];
}

/** Reads the root file and everything reachable through `include`. */
export function readProjectFiles(projectDir: string, rootPath: string): ReadResult {
  const files: SourceFile[] = [];
  const problems: ProblemEvent[] = [];
  const seen = new Map<string, string>();

  const queue: { absolutePath: string; from?: { file: SourceFile; keyPath: KeyPath } }[] = [{ absolutePath: rootPath }];
  while (queue.length > 0) {
    const next = queue.shift() as (typeof queue)[number];
    const file = toProjectPath(projectDir, next.absolutePath);
    const id = path.resolve(next.absolutePath);

    if (seen.has(id)) {
      if (next.from) {
        problems.push({
          type: "problem",
          severity: "error",
          code: "included-twice",
          message: `${file} is already part of the project (first reached from ${seen.get(id)}). A file is included once.`,
          place: next.from.file.place(next.from.keyPath),
        });
      }
      continue;
    }

    let text: string;
    try {
      text = readFileSync(next.absolutePath, "utf8");
    } catch (error) {
      const reason = (error as NodeJS.ErrnoException).code === "ENOENT" ? "the file does not exist" : "the file cannot be read";
      problems.push({
        type: "problem",
        severity: "error",
        code: "unreadable-file",
        message: `Cannot read ${file}: ${reason}.`,
        ...(next.from ? { place: next.from.file.place(next.from.keyPath) } : {}),
      });
      continue;
    }
    seen.set(id, next.from ? next.from.file.file : file);

    const source = new SourceFile(file, next.absolutePath, text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    problems.push(...parseYaml(source));
    files.push(source);

    const include = isRecord(source.data) ? source.data.include : undefined;
    if (Array.isArray(include)) {
      include.forEach((entry, index) => {
        if (typeof entry !== "string" || entry === "" || entry.includes("\\") || path.isAbsolute(entry)) return; // reported by the schema
        queue.push({
          absolutePath: path.resolve(projectDir, entry),
          from: { file: source, keyPath: ["include", index] },
        });
      });
    }
  }
  return { files, problems };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parses one file into plain data and records where everything is. */
function parseYaml(source: SourceFile): ProblemEvent[] {
  const problems: ProblemEvent[] = [];
  const lineCounter = new LineCounter();
  const document = parseDocument(source.text, {
    lineCounter,
    version: "1.2",
    prettyErrors: false,
    uniqueKeys: true,
    merge: false,
    strict: true,
  });

  const whereOf = (offset: number): Where => {
    const { line, col } = lineCounter.linePos(offset);
    return { line: Math.max(line, 1), column: Math.max(col, 1) };
  };
  const fail = (code: string, message: string, where: Where, keyPath: KeyPath = []): void => {
    problems.push({
      type: "problem",
      severity: "error",
      code,
      message,
      place: { path: formatPath(keyPath), file: source.file, ...where },
    });
  };

  for (const error of document.errors) {
    const message = error.code === "DUPLICATE_KEY" ? "This key is already set in the same map." : `Not valid YAML: ${error.message}`;
    fail(error.code === "DUPLICATE_KEY" ? "duplicate-key" : "yaml", message, whereOf(error.pos[0]));
  }
  if (document.errors.length > 0) return problems;

  const root = document.contents;
  if (root === null) {
    fail("empty-file", "The file is empty. A project file needs at least `version: 1`.", { line: 1, column: 1 });
    return problems;
  }
  if (!isMap(root)) {
    fail("wrong-type", "A project file is a map of keys, starting with `version: 1`.", whereOf(root.range?.[0] ?? 0));
    return problems;
  }

  const convert = (node: Node | null, keyPath: PathSegment[], depth: number): unknown => {
    if (node === null) return null;
    const where = whereOf(node.range?.[0] ?? 0);
    source.record(keyPath, "value", where);
    if (depth > 64) {
      fail("yaml", "The file nests too deeply.", where, keyPath);
      return null;
    }
    if (isAlias(node)) {
      const target = node.resolve(document);
      if (!target) {
        fail("yaml", `The alias *${node.source} points at nothing.`, where, keyPath);
        return null;
      }
      return convert(target, keyPath, depth + 1);
    }
    if (isScalar(node)) {
      const value = node.value;
      if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
      fail("yaml", "This kind of YAML value is not used in a project file.", where, keyPath);
      return null;
    }
    if (isSeq(node)) {
      return node.items.map((item, index) => convert(item as Node | null, [...keyPath, index], depth + 1));
    }
    if (isMap(node)) {
      const result: Record<string, unknown> = {};
      for (const pair of node.items) {
        const keyNode = pair.key as Node | null;
        const keyWhere = whereOf(keyNode?.range?.[0] ?? node.range?.[0] ?? 0);
        if (!isScalar(keyNode) || keyNode.value === null || typeof keyNode.value === "object") {
          fail("yaml", "A key must be plain text.", keyWhere, keyPath);
          continue;
        }
        const key = String(keyNode.value);
        const childPath = [...keyPath, key];
        source.record(childPath, "key", keyWhere);
        const child = pair.value as Node | null;
        if (child === null) source.record(childPath, "value", keyWhere);
        result[key] = convert(child, childPath, depth + 1);
      }
      return result;
    }
    fail("yaml", "This kind of YAML value is not used in a project file.", where, keyPath);
    return null;
  };

  source.data = convert(root, [], 0);
  return problems;
}

/** Reads a value out of plain data by path. */
export function getIn(data: unknown, keyPath: KeyPath): unknown {
  let current = data;
  for (const segment of keyPath) {
    if (Array.isArray(current) && typeof segment === "number") {
      current = current[segment];
    } else if (isRecord(current) && Object.hasOwn(current, String(segment))) {
      current = current[String(segment)];
    } else {
      return undefined;
    }
  }
  return current;
}
