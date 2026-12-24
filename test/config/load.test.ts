// Reading YAML, finding the project, `include`, and where problems point.

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { formatPath, locateProject } from "../../src/core/config/load.ts";
import { resolveStateDir } from "../../src/core/config/project.ts";
import { loadFiles, loadText, problemList, tempProject } from "../helpers.ts";

describe("reading YAML", () => {
  test("syntax errors carry a line and column", (t) => {
    const outcome = loadText(t, "version: 1\nsites:\n  docs: [unclosed\n");
    assert.equal(outcome.project, undefined);
    assert.equal(outcome.problems[0]?.code, "yaml");
    assert.equal(outcome.problems[0]?.place?.file, "slurpo.yaml");
    assert.ok((outcome.problems[0]?.place?.line ?? 0) >= 3);
  });

  test("a key written twice in one map is an error", (t) => {
    const outcome = loadText(t, "version: 1\nsites:\n  docs:\n    start_urls: [https://a.example/]\n    timeout: 5s\n    timeout: 6s\n");
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:6:5 duplicate-key"]);
  });

  test("an empty file, and a file that is not a map", (t) => {
    assert.deepEqual(problemList(loadText(t, "")), ["slurpo.yaml:1:1 empty-file"]);
    assert.deepEqual(problemList(loadText(t, "# only a comment\n")), ["slurpo.yaml:1:1 empty-file"]);
    assert.deepEqual(problemList(loadText(t, "- version: 1\n")), ["slurpo.yaml:1:1 wrong-type"]);
  });

  test("YAML 1.2: yes and no are text, not true and false", (t) => {
    const outcome = loadText(t, "version: 1\nsites:\n  docs:\n    start_urls: [https://a.example/]\n    prune: yes\n");
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:5:12 wrong-type"]);
    assert.match(outcome.problems[0]?.message ?? "", /Expected true or false, found text \("yes"\)/);
  });

  test("anchors and aliases work; merge keys do not", (t) => {
    const ok = loadText(
      t,
      "version: 1\nsites:\n  a:\n    start_urls: [https://a.example/]\n    rules: &shared\n      - exclude: { prefix: 'https://a.example/x' }\n  b:\n    start_urls: [https://b.example/]\n    rules: *shared\n",
    );
    assert.deepEqual(ok.problems, []);
    assert.deepEqual(ok.project?.resolved.sites.b?.rules, [{ exclude: { prefix: "https://a.example/x" } }]);

    const merge = loadText(t, "version: 1\npresets:\n  p: &p { timeout: 5s }\n  q:\n    <<: *p\n");
    assert.deepEqual(problemList(merge), ["slurpo.yaml:5:5 unknown-key"]);
  });

  test("a byte-order mark and Windows line endings are fine", (t) => {
    const outcome = loadText(t, "\ufeffversion: 1\r\nsites:\r\n  docs:\r\n    start_urls: [https://a.example/]\r\n    timeout: soon\r\n");
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:5:14 invalid-value"]);
  });

  test("problems are listed in reading order", (t) => {
    const outcome = loadText(t, "version: 1\ntools:\n  x: { command: 5, output: 7 }\nsites:\n  a: { start_urls: [nope] }\nextra: 1\n");
    const lines = outcome.problems.map((problem) => problem.place?.line);
    assert.deepEqual(lines, [...lines].sort((a, b) => (a ?? 0) - (b ?? 0)));
    assert.equal(lines.length, 4);
  });

  test("paths in messages", () => {
    assert.equal(formatPath(["sites", "docs", "rules", 0, "exclude", "regex"]), "sites.docs.rules[0].exclude.regex");
    assert.equal(formatPath(["sites", "docs", "auth", "headers", "X Token"]), 'sites.docs.auth.headers["X Token"]');
    assert.equal(formatPath([]), "(top of file)");
  });
});

describe("finding the project", () => {
  test("--project takes a folder or a file", (t) => {
    const folder = tempProject(t, { "slurpo.yaml": "version: 1\n", "other/custom.yaml": "version: 1\n" });
    assert.deepEqual(locateProject(folder, "/"), { ok: true, projectDir: folder, rootPath: path.join(folder, "slurpo.yaml") });
    assert.deepEqual(locateProject("other/custom.yaml", folder), {
      ok: true,
      projectDir: path.join(folder, "other"),
      rootPath: path.join(folder, "other", "custom.yaml"),
    });
    assert.equal(locateProject("other", folder).ok, false);
    assert.equal(locateProject("missing", folder).ok, false);
  });

  test("without --project the nearest slurpo.yaml at or above the folder is used", (t) => {
    const folder = tempProject(t, { "slurpo.yaml": "version: 1\n" });
    const deep = path.join(folder, "a", "b");
    mkdirSync(deep, { recursive: true });
    assert.deepEqual(locateProject(undefined, deep), { ok: true, projectDir: folder, rootPath: path.join(folder, "slurpo.yaml") });
  });

  test("the state folder: option, then environment, then key, then .slurpo", () => {
    const project = path.resolve("/work/project");
    const cwd = path.resolve("/work/elsewhere");
    assert.equal(resolveStateDir(project, undefined, { env: {}, cwd }), path.join(project, ".slurpo"));
    assert.equal(resolveStateDir(project, "state", { env: {}, cwd }), path.join(project, "state"));
    assert.equal(resolveStateDir(project, "state", { env: { SLURPO_STATE_DIR: "from-env" }, cwd }), path.join(cwd, "from-env"));
    assert.equal(
      resolveStateDir(project, "state", { option: "from-option", env: { SLURPO_STATE_DIR: "from-env" }, cwd }),
      path.join(cwd, "from-option"),
    );
  });
});

describe("include", () => {
  const main = `version: 1
include:
  - shared/presets.yaml
  - sites/docs.yaml
defaults:
  timeout: 30s
`;
  const presets = `version: 1
defaults:
  attempts: 5
presets:
  wordpress:
    sitemaps: true
`;
  const docs = `version: 1
sites:
  docs:
    use: [wordpress]
    start_urls: [https://docs.example.com/]
`;

  test("merges files into one project", (t) => {
    const outcome = loadFiles(t, { "slurpo.yaml": main, "shared/presets.yaml": presets, "sites/docs.yaml": docs });
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(
      outcome.files.map((file) => file.file),
      ["slurpo.yaml", "shared/presets.yaml", "sites/docs.yaml"],
    );
    const site = outcome.project?.resolved.sites.docs;
    assert.deepEqual([site?.timeout, site?.attempts, site?.sitemaps], ["30s", 5, true]);
  });

  test("places name the file a key is written in", (t) => {
    const outcome = loadFiles(t, { "slurpo.yaml": main, "shared/presets.yaml": presets, "sites/docs.yaml": docs });
    const project = outcome.project;
    assert.deepEqual(project?.placeOf(["sites", "docs", "use", 0]), { path: "sites.docs.use[0]", file: "sites/docs.yaml", line: 4, column: 11 });
    assert.deepEqual(project?.placeOf(["defaults", "attempts"], "key"), { path: "defaults.attempts", file: "shared/presets.yaml", line: 3, column: 3 });
    assert.deepEqual(project?.placeOf(["defaults", "timeout"]), { path: "defaults.timeout", file: "slurpo.yaml", line: 6, column: 12 });
  });

  test("a problem in an included file points into that file", (t) => {
    const outcome = loadFiles(t, {
      "slurpo.yaml": main,
      "shared/presets.yaml": presets,
      "sites/docs.yaml": docs.replace("use: [wordpress]", "use: [wordpres]"),
    });
    assert.deepEqual(problemList(outcome), ["sites/docs.yaml:4:11 unknown-preset"]);
  });

  test("nothing is overridden between files: a second definition is an error", (t) => {
    const outcome = loadFiles(t, {
      "slurpo.yaml": `${main}presets:\n  wordpress: { sitemaps: false }\n`,
      "shared/presets.yaml": `${presets}  other: {}\ndefaults_typo_guard: 1\n`.replace("defaults_typo_guard: 1\n", ""),
      "sites/docs.yaml": `${docs}defaults:\n  timeout: 1s\n`,
    });
    assert.deepEqual(problemList(outcome), ["shared/presets.yaml:5:3 defined-twice", "sites/docs.yaml:7:3 defined-twice"]);
    assert.match(outcome.problems[0]?.message ?? "", /presets\.wordpress is already defined in slurpo\.yaml at line 8/);
    assert.match(outcome.problems[1]?.message ?? "", /The default "timeout" is already defined in slurpo\.yaml at line 6/);
  });

  test("included files may include more; paths stay relative to the project folder", (t) => {
    const outcome = loadFiles(t, {
      "slurpo.yaml": "version: 1\ninclude: [parts/a.yaml]\n",
      "parts/a.yaml": "version: 1\ninclude: [parts/b.yaml]\npresets:\n  a: {}\n",
      "parts/b.yaml": "version: 1\npresets:\n  b: {}\n",
    });
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(Object.keys(outcome.project?.data.presets ?? {}), ["a", "b"]);
  });

  test("a missing file, a loop and a double inclusion are errors at the include entry", (t) => {
    const missing = loadFiles(t, { "slurpo.yaml": "version: 1\ninclude:\n  - nowhere.yaml\n" });
    assert.deepEqual(problemList(missing), ["slurpo.yaml:3:5 unreadable-file"]);

    const loop = loadFiles(t, {
      "slurpo.yaml": "version: 1\ninclude: [a.yaml]\n",
      "a.yaml": "version: 1\ninclude: [slurpo.yaml]\n",
    });
    assert.deepEqual(problemList(loop), ["a.yaml:2:11 included-twice"]);

    const twice = loadFiles(t, {
      "slurpo.yaml": "version: 1\ninclude: [a.yaml, b.yaml]\n",
      "a.yaml": "version: 1\ninclude: [b.yaml]\n",
      "b.yaml": "version: 1\n",
    });
    assert.deepEqual(problemList(twice), ["a.yaml:2:11 included-twice"]);
  });

  test("an included file needs version: 1 and may not set state_dir", (t) => {
    const outcome = loadFiles(t, {
      "slurpo.yaml": "version: 1\ninclude: [a.yaml, b.yaml]\n",
      "a.yaml": "presets: {}\n",
      "b.yaml": "version: 1\nstate_dir: elsewhere\n",
    });
    assert.deepEqual(problemList(outcome), ["a.yaml:1:1 missing-key", "b.yaml:2:1 misplaced-key"]);
  });

  test("include entries must be relative paths with forward slashes", (t) => {
    const outcome = loadFiles(t, { "slurpo.yaml": "version: 1\ninclude:\n  - /etc/slurpo.yaml\n  - 'parts\\a.yaml'\n" });
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:3:5 invalid-value", "slurpo.yaml:4:5 invalid-value"]);
  });
});
