// The "not available yet" table: every key of the format is either built or
// in the table, and a project that uses a table key hears about it.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type JsonSchema, projectJsonSchema } from "../../src/core/config/json-schema.ts";
import { canonicalKey, findNotAvailable, NOT_AVAILABLE_YET, rowCovers } from "../../src/core/config/not-available.ts";
import { loadText } from "../helpers.ts";

/**
 * Keys that work today. When a phase builds a feature it deletes the rows of
 * src/core/config/not-available.ts and adds the keys here; the test below
 * then proves nothing fell through the gap.
 */
const BUILT = ["include", "sites.<name>.use", "state_dir", "version"];

/** Every key path of the format, in the notation of the specification. */
function schemaKeys(): { all: Set<string>; leaves: Set<string> } {
  const all = new Set<string>();
  const leaves = new Set<string>();
  const isObject = (value: unknown): value is JsonSchema => typeof value === "object" && value !== null && !Array.isArray(value);

  /** True when a value of this schema has named keys somewhere inside it. */
  const hasKeys = (node: unknown): boolean =>
    isObject(node) &&
    (isObject(node.properties) || hasKeys(node.items) || (Array.isArray(node.anyOf) && node.anyOf.some((branch) => hasKeys(branch))));

  // Maps with free keys (header names, option names, variable names) end the path.
  const walk = (node: JsonSchema, key: string): void => {
    if (!hasKeys(node)) {
      if (key !== "" && !key.endsWith("[]")) leaves.add(key);
      return;
    }
    if (isObject(node.properties)) {
      for (const [name, child] of Object.entries(node.properties)) {
        if (!isObject(child)) continue;
        const childKey = key === "" ? name : `${key}.${name}`;
        all.add(childKey);
        walk(child, childKey);
      }
    }
    if (hasKeys(node.items)) walk(node.items as JsonSchema, `${key}[]`);
    for (const branch of Array.isArray(node.anyOf) ? node.anyOf : []) {
      if (hasKeys(branch)) walk(branch as JsonSchema, key);
    }
  };

  const root = projectJsonSchema();
  const top = root.properties as Record<string, JsonSchema>;
  for (const name of ["version", "include", "state_dir"]) {
    all.add(name);
    leaves.add(name);
  }
  const named = (section: string, as: string): void => {
    const entry = (top[section] as JsonSchema).additionalProperties as JsonSchema;
    all.add(as);
    walk(entry, as);
  };
  walk(top.defaults as JsonSchema, "sites.<name>");
  named("presets", "sites.<name>");
  named("sites", "sites.<name>");
  named("tools", "tools.<name>");
  named("routines", "routines.<name>");
  named("schedules", "schedules.<name>");
  // `finally` holds steps and is written as `steps` in the table.
  for (const set of [all, leaves]) {
    for (const key of [...set]) {
      if (key.startsWith("routines.<name>.finally")) set.delete(key);
    }
  }
  return { all, leaves };
}

describe("the not-available-yet table", () => {
  test("every key of the format is either built or in the table", () => {
    const { leaves } = schemaKeys();
    const uncovered = [...leaves].filter((key) => !NOT_AVAILABLE_YET.some((row) => rowCovers(row, key))).sort();
    assert.deepEqual(uncovered, BUILT);
  });

  test("every row names a key that exists in the format", () => {
    const { all } = schemaKeys();
    for (const row of NOT_AVAILABLE_YET) {
      assert.ok(all.has(row.key), `${row.key} is in the table but not in the schema`);
      assert.ok(row.phase >= 2 && row.phase <= 13, row.key);
      assert.ok(row.feature.length > 0, row.key);
    }
  });

  test("a key has one row, unless its rows are for different values", () => {
    const byKey = new Map<string, number>();
    for (const row of NOT_AVAILABLE_YET) {
      if (row.values === undefined && row.pattern === undefined) byKey.set(row.key, (byKey.get(row.key) ?? 0) + 1);
    }
    for (const [key, count] of byKey) assert.equal(count, 1, key);
    const valueRows = NOT_AVAILABLE_YET.filter((row) => row.values !== undefined);
    for (const row of valueRows) {
      for (const other of valueRows) {
        if (row === other || row.key !== other.key) continue;
        assert.deepEqual(
          (row.values ?? []).filter((value) => other.values?.includes(value)),
          [],
          row.key,
        );
      }
    }
  });

  test("keys are written the way the specification writes them", () => {
    assert.equal(canonicalKey(["defaults", "render", "mode"]), "sites.<name>.render.mode");
    assert.equal(canonicalKey(["presets", "wordpress", "rules", 0, "exclude"]), "sites.<name>.rules[].exclude");
    assert.equal(canonicalKey(["sites", "docs", "limits", "max_files"]), "sites.<name>.limits.max_files");
    assert.equal(canonicalKey(["sites", "docs"]), "sites.<name>");
    assert.equal(canonicalKey(["sites"]), "sites");
    assert.equal(canonicalKey(["tools", "ocr", "select", "path"]), "tools.<name>.select.path");
    assert.equal(canonicalKey(["routines", "nightly", "steps", 3, "process"]), "routines.<name>.steps[].process");
    assert.equal(canonicalKey(["routines", "nightly", "finally", 0, "run"]), "routines.<name>.steps[].run");
    assert.equal(canonicalKey(["schedules", "at-login", "trigger"]), "schedules.<name>.trigger");
    assert.equal(canonicalKey(["state_dir"]), "state_dir");
  });
});

describe("notices for a project", () => {
  test("a project that uses only built keys has none", (t) => {
    const outcome = loadText(t, "version: 1\nstate_dir: state\npresets:\n  empty: {}\n");
    assert.deepEqual(outcome.project?.notices, []);
  });

  test("one notice per key in use, with every place it is used", (t) => {
    const outcome = loadText(
      t,
      `version: 1
defaults:
  timeout: 30s
presets:
  slow: { timeout: 90s }
sites:
  a:
    start_urls: [https://a.example/]
    timeout: 10s
    render: { mode: browser, viewport: 800x600 }
  b:
    use: [slow]
    start_urls: [https://b.example/]
`,
    );
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.project?.notices, [
      {
        type: "notice",
        code: "not-available-yet",
        key: "sites.<name>.start_urls",
        phase: 2,
        feature: "mirroring",
        places: [
          { path: "sites.a.start_urls", file: "slurpo.yaml", line: 8, column: 5 },
          { path: "sites.b.start_urls", file: "slurpo.yaml", line: 13, column: 5 },
        ],
      },
      {
        type: "notice",
        code: "not-available-yet",
        key: "sites.<name>.timeout",
        phase: 2,
        feature: "mirroring",
        places: [
          { path: "defaults.timeout", file: "slurpo.yaml", line: 3, column: 3 },
          { path: "presets.slow.timeout", file: "slurpo.yaml", line: 5, column: 11 },
          { path: "sites.a.timeout", file: "slurpo.yaml", line: 9, column: 5 },
        ],
      },
      {
        type: "notice",
        code: "not-available-yet",
        key: "sites.<name>.render",
        phase: 4,
        feature: "browser rendering",
        places: [{ path: "sites.a.render", file: "slurpo.yaml", line: 10, column: 5 }],
      },
    ]);
  });

  test("rows for certain values only", (t) => {
    const keysFor = (body: string): string[] => {
      const outcome = loadText(t, `version: 1\nsites:\n  a:\n    start_urls: [https://a.example/]\n    ${body}\n`);
      assert.deepEqual(outcome.problems, []);
      return (outcome.project?.notices ?? [])
        .filter((notice) => notice.key !== "sites.<name>.start_urls")
        .map((notice) => `${notice.key}=${notice.value ?? ""} phase ${notice.phase}`);
    };
    assert.deepEqual(keysFor("refetch: never"), ["sites.<name>.refetch=never phase 2"]);
    assert.deepEqual(keysFor("refetch: if-changed"), ["sites.<name>.refetch=if-changed phase 3"]);
    assert.deepEqual(keysFor("modify: localize"), ["sites.<name>.modify=localize phase 2"]);
    assert.deepEqual(keysFor("modify: none"), ["sites.<name>.modify=none phase 9"]);
    // Every value of robots arrives with mirroring, pages-only included.
    for (const value of ["obey", "pages-only", "ignore"]) {
      assert.deepEqual(keysFor(`robots: ${value}`), ["sites.<name>.robots= phase 2"]);
    }

    const fileStart = loadText(t, "version: 1\nsites:\n  a:\n    start_urls: ['file:links.html']\n");
    assert.deepEqual(
      fileStart.project?.notices.map((notice) => [notice.key, notice.phase]),
      [["sites.<name>.start_urls", 9]],
    );
  });

  test("a deeper row is reported beside the row above it", (t) => {
    const outcome = loadText(
      t,
      `version: 1
sites:
  docs: { start_urls: [https://a.example/] }
tools:
  ocr: { command: [ocr, "{input}"], output: "{path}.txt" }
routines:
  nightly:
    steps:
      - { mirror: docs }
      - { process: ocr, input: docs }
    finally:
      - { process: ocr, input: docs }
`,
    );
    assert.deepEqual(
      outcome.project?.notices.map((notice) => [notice.key, notice.phase, notice.places.map((place) => place.path)]),
      [
        ["sites.<name>.start_urls", 2, ["sites.docs.start_urls"]],
        ["routines.<name>", 5, ["routines.nightly"]],
        ["tools.<name>", 6, ["tools.ocr"]],
        ["routines.<name>.steps[].process", 6, ["routines.nightly.steps[1].process", "routines.nightly.finally[0].process"]],
        ["routines.<name>.steps[].input", 6, ["routines.nightly.steps[1].input", "routines.nightly.finally[0].input"]],
      ],
    );
  });

  test("the table can be replaced, so later phases can test with a shorter one", () => {
    const data = { sites: { a: { start_urls: ["https://a.example/"], prune: true } } };
    const place = (keyPath: readonly (string | number)[]) => ({ path: keyPath.join("."), file: "x.yaml", line: 1, column: 1 });
    assert.deepEqual(findNotAvailable(data, place, []), []);
    assert.deepEqual(
      findNotAvailable(data, place, [{ key: "sites.<name>.prune", phase: 3, feature: "updating a mirror" }]).map((notice) => notice.key),
      ["sites.<name>.prune"],
    );
  });
});
