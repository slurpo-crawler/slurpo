// The merge order of docs/spec/project-file.md, section 6: built-in defaults,
// `defaults`, presets in `use` order, the site itself.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { builtinSiteDefaults, mergeLayer } from "../../src/core/config/resolve.ts";
import { SITE_KEY_ORDER } from "../../src/core/config/schema.ts";
import { loadText } from "../helpers.ts";

describe("merging layers of settings", () => {
  test("a site with nothing set gets the built-in defaults", (t) => {
    const outcome = loadText(t, "version: 1\nsites:\n  docs:\n    start_urls: [https://docs.example.com/]\n");
    assert.deepEqual(outcome.problems, []);
    const site = outcome.project?.resolved.sites.docs;
    assert.deepEqual(site, {
      use: [],
      start_urls: ["https://docs.example.com/"],
      output: "mirrors/docs",
      ...builtinSiteDefaults(),
    });
    // The defaults the plan fixes (section 13, "Smaller decisions already made").
    assert.equal(site?.connections, 4);
    assert.deepEqual(site?.per_host, { connections: 2, delay: "500ms", jitter: "50%" });
    assert.equal(site?.timeout, "60s");
    assert.equal(site?.attempts, 3);
    assert.equal(site?.robots, "obey");
    assert.equal(site?.prune, false);
    assert.match(site?.user_agent ?? "", /^Slurpo\/\d+\.\d+$/);
  });

  test("later layers win: defaults, then presets in use order, then the site", (t) => {
    const outcome = loadText(
      t,
      `version: 1
defaults:
  timeout: 10s
  attempts: 5
  connections: 8
  scope: subdomains
presets:
  first: { attempts: 6, connections: 9, robots: ignore }
  second: { connections: 10, robots: obey, max_depth: 3 }
sites:
  both:
    use: [first, second]
    start_urls: [https://a.example/]
    max_depth: 7
  reversed:
    use: [second, first]
    start_urls: [https://b.example/]
  plain:
    start_urls: [https://c.example/]
`,
    );
    assert.deepEqual(outcome.problems, []);
    const sites = outcome.project?.resolved.sites;
    assert.deepEqual(
      [sites?.both?.timeout, sites?.both?.attempts, sites?.both?.connections, sites?.both?.robots, sites?.both?.max_depth, sites?.both?.scope],
      ["10s", 6, 10, "obey", 7, "subdomains"],
    );
    assert.deepEqual([sites?.reversed?.connections, sites?.reversed?.robots, sites?.reversed?.max_depth], [9, "ignore", 3]);
    assert.deepEqual([sites?.plain?.attempts, sites?.plain?.connections, sites?.plain?.max_depth], [5, 8, undefined]);
    assert.deepEqual(sites?.both?.use, ["first", "second"]);
  });

  test("lists of rules are joined: defaults, presets in use order, then the site", (t) => {
    const outcome = loadText(
      t,
      `version: 1
defaults:
  rules: [{ exclude: { prefix: "d" } }]
  attach: [{ from: ocr, as: alt-text }]
presets:
  one: { rules: [{ exclude: { prefix: "p1" } }] }
  two:
    rules: [{ include: { prefix: "p2" } }]
    naming: { replace: [{ text: a, with: b }] }
sites:
  docs:
    use: [one, two]
    start_urls: [https://a.example/]
    rules: [{ include: { prefix: "s" } }]
    attach: [{ from: ocr, as: link }]
    naming: { replace: [{ text: c, with: d }] }
tools:
  ocr: { command: [ocr, "{input}"], output: "{path}.txt" }
`,
    );
    assert.deepEqual(outcome.problems, []);
    const site = outcome.project?.resolved.sites.docs;
    assert.deepEqual(site?.rules, [
      { exclude: { prefix: "d" } },
      { exclude: { prefix: "p1" } },
      { include: { prefix: "p2" } },
      { include: { prefix: "s" } },
    ]);
    assert.deepEqual(
      site?.attach.map((rule) => rule.as),
      ["alt-text", "link"],
    );
    assert.deepEqual(site?.naming.replace, [
      { text: "a", with: "b" },
      { text: "c", with: "d" },
    ]);
  });

  test("maps are merged key by key; lists that are one value are replaced", (t) => {
    const outcome = loadText(
      t,
      `version: 1
defaults:
  per_host: { delay: 2s }
  limits: { max_files: 100 }
  log: [errors, history]
  render: { mode: browser, materialize: [canvas, blob], only: [{ regex: 'a' }] }
sites:
  docs:
    start_urls: [https://a.example/]
    per_host: { connections: 1 }
    limits: { max_file_size: 1MB }
    log: [summary]
    render: { materialize: [data], only: [{ regex: 'b' }] }
`,
    );
    assert.deepEqual(outcome.problems, []);
    const site = outcome.project?.resolved.sites.docs;
    assert.deepEqual(site?.per_host, { connections: 1, delay: "2s", jitter: "50%" });
    assert.deepEqual(site?.limits, { max_files: 100, max_file_size: "1MB", max_error_rate: "5%" });
    assert.deepEqual(site?.log, ["summary"]);
    assert.deepEqual(site?.render, {
      mode: "browser",
      only: [{ regex: "b" }],
      viewport: "1280x800",
      save_delay: "0s",
      materialize: ["data"],
      scripts: "keep",
    });
  });

  test("auth is replaced whole, never mixed", (t) => {
    const outcome = loadText(
      t,
      `version: 1
defaults:
  auth:
    session: shared
    check: { url: "https://a.example/me" }
sites:
  own:
    start_urls: [https://a.example/]
    auth: { cookies_file: cookies.txt }
  inherits:
    start_urls: [https://b.example/]
`,
    );
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.project?.resolved.sites.own?.auth, { cookies_file: "cookies.txt" });
    assert.deepEqual(outcome.project?.resolved.sites.inherits?.auth, { session: "shared", check: { url: "https://a.example/me" } });
  });

  test("merging changes neither layer", () => {
    const base = { rules: [{ exclude: { prefix: "a" } }], per_host: { delay: "1s" } };
    const layer = { rules: [{ include: { prefix: "b" } }], per_host: { connections: 3 } };
    const before = JSON.stringify([base, layer]);
    const merged = mergeLayer(base, layer) as { rules: { include?: { prefix: string } }[] };
    assert.equal(JSON.stringify([base, layer]), before);
    assert.equal(merged.rules.length, 2);
    (merged.rules[1]?.include as { prefix: string }).prefix = "changed";
    assert.equal(JSON.stringify([base, layer]), before);
  });

  test("resolved keys come in the order the specification lists them", (t) => {
    const outcome = loadText(
      t,
      "version: 1\nsites:\n  docs:\n    tidy: true\n    max_depth: 2\n    start_urls: [https://a.example/]\n    auth: { session: s }\n    limits: { min_file_size: 1KB, max_files: 5 }\n",
    );
    const site = outcome.project?.resolved.sites.docs as Record<string, unknown>;
    const keys = Object.keys(site);
    assert.deepEqual(
      keys,
      (SITE_KEY_ORDER[""] as string[]).filter((key) => keys.includes(key)),
    );
    assert.deepEqual(Object.keys(site.limits as object), ["max_files", "max_error_rate", "min_file_size"]);
  });

  test("tools, routines and schedules get their defaults", (t) => {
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
      - { id: text, process: ocr, input: docs, retry: {} }
      - { wait: 5s }
    finally:
      - { run: [echo, done] }
schedules:
  timed: { routine: nightly, cron: "0 3 * * *" }
  at-start: { routine: nightly, trigger: startup }
`,
    );
    assert.deepEqual(outcome.problems, []);
    const resolved = outcome.project?.resolved;
    assert.deepEqual(resolved?.tools.ocr, {
      command: ["ocr", "{input}"],
      output: "{path}.txt",
      mode: "each",
      concurrency: 1,
      timeout: "5m",
      on_error: "fail",
    });
    assert.deepEqual(resolved?.routines.nightly, {
      lock_wait: "0s",
      env: {},
      steps: [
        { id: "step-1", mirror: "docs", if: "success", continue_on_error: false },
        { id: "text", process: "ocr", input: "docs", if: "success", retry: { attempts: 1, delay: "30s" }, continue_on_error: false },
        { id: "step-3", wait: "5s", if: "success", continue_on_error: false },
      ],
      finally: [{ id: "finally-1", run: ["echo", "done"], if: "always", continue_on_error: false }],
    });
    assert.deepEqual(resolved?.schedules.timed, { routine: "nightly", cron: "0 3 * * *", missed: "skip", delay: "0s", run_as: "user" });
    assert.deepEqual(resolved?.schedules["at-start"], { routine: "nightly", trigger: "startup", delay: "0s", run_as: "user" });
  });
});

describe("checks across keys", () => {
  const base = `version: 1
sites:
  docs: { start_urls: [https://a.example/] }
tools:
  ocr: { command: [ocr, "{input}"], output: "{path}.txt" }
`;
  const cases: [name: string, text: string, code: string, line: number][] = [
    ["a preset that does not exist", "version: 1\nsites:\n  docs:\n    use: [wordpres]\n    start_urls: [https://a.example/]\n", "unknown-preset", 4],
    ["scope: any without a limit", "version: 1\nsites:\n  docs:\n    start_urls: [https://a.example/]\n    scope: any\n", "unlimited-scope", 5],
    [
      "scope: any from defaults points at defaults",
      "version: 1\ndefaults:\n  scope: any\nsites:\n  docs:\n    start_urls: [https://a.example/]\n",
      "unlimited-scope",
      3,
    ],
    ["attach from an unknown tool", `${base}defaults:\n  attach: [{ from: narrate, as: link }]\n`, "unknown-tool", 7],
    ["mirror of an unknown site", `${base}routines:\n  r:\n    steps:\n      - { mirror: dosc }\n`, "unknown-site", 9],
    ["localize of an unknown site", `${base}routines:\n  r:\n    steps:\n      - { localize: dosc }\n`, "unknown-site", 9],
    ["process with an unknown tool", `${base}routines:\n  r:\n    steps:\n      - { process: orc, input: docs }\n`, "unknown-tool", 9],
    ["input that is nothing", `${base}routines:\n  r:\n    steps:\n      - { process: ocr, input: nothing }\n`, "unknown-input", 9],
    [
      "input from a later step",
      `${base}routines:\n  r:\n    steps:\n      - { id: a, process: ocr, input: b }\n      - { id: b, process: ocr, input: docs }\n`,
      "unknown-input",
      9,
    ],
    [
      "input from a wait step",
      `${base}routines:\n  r:\n    steps:\n      - { id: pause, wait: 1s }\n      - { process: ocr, input: pause }\n`,
      "invalid-input",
      10,
    ],
    ["changed() of an unknown step", `${base}routines:\n  r:\n    steps:\n      - { mirror: docs, if: "changed(docs)" }\n`, "unknown-step", 9],
    [
      "a step id used twice",
      `${base}routines:\n  r:\n    steps:\n      - { id: a, mirror: docs }\n    finally:\n      - { id: a, localize: docs }\n`,
      "duplicate-step",
      11,
    ],
    [
      "an id that collides with an automatic one",
      `${base}routines:\n  r:\n    steps:\n      - { id: step-2, mirror: docs }\n      - { localize: docs }\n`,
      "duplicate-step",
      10,
    ],
    ["a schedule for an unknown routine", `${base}schedules:\n  s: { routine: nightly, trigger: login }\n`, "unknown-routine", 7],
    [
      "two sites with one output folder",
      "version: 1\nsites:\n  a: { start_urls: [https://a.example/], output: mirrors/shared }\n  b: { start_urls: [https://b.example/], output: ./mirrors/Shared/ }\n",
      "shared-output",
      4,
    ],
  ];
  for (const [name, text, code, line] of cases) {
    test(`refuses ${name}`, (t) => {
      const outcome = loadText(t, text);
      assert.equal(outcome.project, undefined);
      assert.deepEqual(
        outcome.problems.map((problem) => [problem.code, problem.place?.line]),
        [[code, line]],
        JSON.stringify(outcome.problems, null, 2),
      );
    });
  }

  test("scope: any is fine with max_depth or limits.max_files, from any layer", (t) => {
    const outcome = loadText(
      t,
      "version: 1\ndefaults:\n  limits: { max_files: 100 }\nsites:\n  a: { start_urls: [https://a.example/], scope: any }\n  b: { start_urls: [https://b.example/], scope: any, max_depth: 2 }\n",
    );
    assert.deepEqual(outcome.problems, []);
  });

  test("input finds an earlier step before a site of the same name", (t) => {
    const outcome = loadText(
      t,
      `${base}routines:\n  r:\n    steps:\n      - { id: docs, mirror: docs }\n      - { id: text, process: ocr, input: docs }\n      - { process: ocr, input: text, if: "changed(text)" }\n`,
    );
    assert.deepEqual(outcome.problems, []);
  });
});
