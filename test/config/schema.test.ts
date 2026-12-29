// What the project file accepts and refuses, key by key. Each case is a small
// file; a refused one must name the right place.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { projectJsonSchema, projectJsonSchemaText } from "../../src/core/config/json-schema.ts";
import { loadText, problemList, repoRoot } from "../helpers.ts";

/** Wraps site keys into a complete one-site project. */
function site(body: string): string {
  const indented = body
    .trim()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
  return `version: 1\nsites:\n  docs:\n    start_urls: [https://docs.example.com/]\n${indented}\n`;
}

describe("the project file schema", () => {
  test("the smallest valid file", (t) => {
    const outcome = loadText(t, "version: 1\n");
    assert.deepEqual(outcome.problems, []);
    assert.deepEqual(outcome.project?.resolved, { version: 1, state_dir: ".slurpo", sites: {}, tools: {}, routines: {}, schedules: {} });
  });

  test("version is required and must be 1", (t) => {
    assert.deepEqual(problemList(loadText(t, "sites: {}\n")), ["slurpo.yaml:1:1 missing-key"]);
    assert.deepEqual(problemList(loadText(t, "version: 0\n")), ["slurpo.yaml:1:10 invalid-value"]);
    assert.deepEqual(problemList(loadText(t, 'version: "1"\n')), ["slurpo.yaml:1:10 invalid-value"]);
  });

  test("a newer format version is refused with advice to update", (t) => {
    const outcome = loadText(t, "version: 2\nfuture_key: true\n");
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:1:10 newer-version"]);
    assert.match(outcome.problems[0]?.message ?? "", /format version 2.*reads version 1.*Update Slurpo/);
  });

  test("unknown keys are errors at every level, with a hint", (t) => {
    const outcome = loadText(
      t,
      [
        "version: 1",
        "site: {}", //                          line 2
        "defaults:",
        "  max_files: 10", //                   line 4: belongs under limits
        "sites:",
        "  docs:",
        "    start_urls: [https://docs.example.com/]",
        "    per_host: { delays: 1s }", //      line 8
        "    rules:",
        "      - exclude: { regexp: 'x' }", //  line 10
        "",
      ].join("\n"),
    );
    assert.deepEqual(problemList(outcome), [
      "slurpo.yaml:2:1 unknown-key",
      "slurpo.yaml:4:3 unknown-key",
      "slurpo.yaml:8:17 unknown-key",
      "slurpo.yaml:10:18 invalid-value", // the matcher now has neither prefix nor regex
      "slurpo.yaml:10:20 unknown-key",
    ]);
    const messages = outcome.problems.map((problem) => problem.message);
    assert.ok(messages.includes('Unknown key "site". Did you mean "sites"?'), messages.join("\n"));
    assert.ok(messages.includes('Unknown key "max_files" in defaults. "max_files" belongs under "limits".'), messages.join("\n"));
    assert.ok(messages.includes('Unknown key "delays" in sites.docs.per_host. Did you mean "delay"?'), messages.join("\n"));
    assert.ok(messages.includes('Unknown key "regexp" in sites.docs.rules[0].exclude. Did you mean "regex"?'), messages.join("\n"));
  });

  test("an empty value is an error, not a default", (t) => {
    const outcome = loadText(t, site("timeout:\nrules:"));
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:5:5 empty-value", "slurpo.yaml:6:5 empty-value"]);
    assert.match(outcome.problems[0]?.message ?? "", /"timeout" has no value/);
  });

  test("site values that are accepted", (t) => {
    const outcome = loadText(
      t,
      site(`
output: /data/mirrors/docs
scope: subdomains
assets: in-scope
max_depth: 0
limits: { max_files: 1, max_file_size: 0B, max_error_rate: 0%, min_file_size: 1KB, min_image_size: 32x32 }
external_depth: 1
user_agent: "Example/1"
connections: 1
per_host: { connections: 1, delay: 0ms, jitter: 100%, applies_to: [example.com, "*.example.com"] }
timeout: 1d
attempts: 1
robots: ignore
nofollow: ignore
proxy: http://\${env:PROXY_USER}:\${env:PROXY_PASSWORD}@proxy.example.com:8080
tls: { ca_file: certs/ca.pem, insecure_hosts: [old.example.com] }
refetch: never
revisit: { pages: never, assets: 30d }
prune: true
sitemaps: true
ambiguous_as_folder: true
modify: delete-after-analysis
save_error_pages: true
log: [history]
naming:
  content_disposition: use
  replace:
    - { text: "/old/", with: "/new/" }
    - { regex: '\\.php$', with: ".html" }
encoding: windows-1258
tidy: true
render: { mode: browser, only: [{ prefix: "https://docs.example.com/app/" }], viewport: 800x600, save_delay: 2s, script: scripts/page.js, materialize: [canvas, blob, data], scripts: remove }
auth:
  headers: { Authorization: "Bearer \${env:TOKEN}", X-Api-Key: "\${file:secrets/key.txt}" }
  check: { url: "https://docs.example.com/account", status: 200, contains: "Log out", not_contains: "Log in" }
file_types:
  mode: disallow
  groups: [video, custom]
  custom: [application/x-shockwave-flash]
  html: [application/xhtml+xml]
  replace: [{ regex: '\\.dat$', media_type: text/plain }]
transforms:
  - { action: substitute-early, regex: 'foo', with: bar }
  - { action: extract-url, regex: 'data-href="([^"]+)"' }
  - { action: exclude-url, regex: '/tmp/' }
hooks: { before_analysis: [./scripts/before.sh], after_analysis: [node, scripts/after.js], timeout: 10s }
scan: [comments, pdf]
scan_attributes: [data-full, data-bg]
`),
    );
    assert.deepEqual(outcome.problems, []);
  });

  const refusedSiteValues: [name: string, body: string, code: string][] = [
    ["scope", "scope: everything", "invalid-value"],
    ["robots value", "robots: pages", "invalid-value"],
    ["pages-only for nofollow", "nofollow: pages-only", "invalid-value"],
    ["max_depth negative", "max_depth: -1", "invalid-value"],
    ["max_depth fraction", "max_depth: 1.5", "wrong-type"],
    ["max_files zero", "limits: { max_files: 0 }", "invalid-value"],
    ["size without unit", "limits: { max_file_size: 50 }", "wrong-type"],
    ["size with lower-case unit", "limits: { max_file_size: 50mb }", "invalid-value"],
    ["percent over 100", "limits: { max_error_rate: 150% }", "invalid-value"],
    ["duration as a number", "timeout: 60", "wrong-type"],
    ["duration with a space", "timeout: 5 minutes", "invalid-value"],
    ["revisit word", "revisit: { pages: sometimes }", "invalid-value"],
    ["boolean as text", 'prune: "yes"', "wrong-type"],
    ["list as a scalar", "log: errors", "wrong-type"],
    ["unknown log kind", "log: [errors, everything]", "invalid-value"],
    ["rule with both", "rules: [{ include: { prefix: 'a' }, exclude: { prefix: 'b' } }]", "invalid-value"],
    ["rule with neither", "rules: [{}]", "invalid-value"],
    ["matcher with both", "rules: [{ exclude: { prefix: 'a', regex: 'b' } }]", "invalid-value"],
    ["bad regex", "rules: [{ exclude: { regex: '[' } }]", "invalid-value"],
    ["viewport", "render: { viewport: 1280 }", "wrong-type"],
    ["viewport form", "render: { viewport: 1280*800 }", "invalid-value"],
    ["auth with two methods", "auth: { session: docs, cookies_file: cookies.txt }", "invalid-value"],
    ["auth with no method", "auth: { check: { url: 'https://docs.example.com/' } }", "invalid-value"],
    ["password written out", "auth: { basic: { username: me, password: hunter2 } }", "invalid-value"],
    ["password with text around the reference", "auth: { basic: { username: me, password: 'x${env:P}' } }", "invalid-value"],
    ["header without a reference", "auth: { headers: { Authorization: 'Bearer abc123' } }", "invalid-value"],
    ["malformed reference", "auth: { basic: { username: me, password: '${env:P' } }", "invalid-value"],
    ["unknown secret provider", "auth: { basic: { username: me, password: '${vault:p}' } }", "invalid-value"],
    ["reference outside a secret key", "user_agent: 'Bot ${env:NAME}'", "invalid-value"],
    ["reference in output", "output: 'mirrors/${env:NAME}'", "invalid-value"],
    ["backslash path", "output: 'mirrors\\docs'", "invalid-value"],
    ["attach kind", "attach: [{ from: ocr, as: tooltip }]", "invalid-value"],
    ["substitute without with", "transforms: [{ action: substitute-late, regex: 'x' }]", "invalid-value"],
    ["exclude-url with with", "transforms: [{ action: exclude-url, regex: 'x', with: y }]", "invalid-value"],
    ["hook with a placeholder", "hooks: { before_analysis: [./a.sh, '{input}'] }", "invalid-value"],
    ["hook as a string", "hooks: { before_analysis: ./a.sh }", "wrong-type"],
    ["use in the wrong type", "use: wordpress", "wrong-type"],
    ["media type", "file_types: { html: [xhtml] }", "invalid-value"],
  ];
  for (const [name, body, code] of refusedSiteValues) {
    test(`refuses: ${name}`, (t) => {
      const outcome = loadText(t, site(body));
      assert.equal(outcome.project, undefined);
      assert.equal(outcome.problems.length, 1, JSON.stringify(outcome.problems, null, 2));
      assert.equal(outcome.problems[0]?.code, code, outcome.problems[0]?.message);
      assert.equal(outcome.problems[0]?.place?.line, 5);
    });
  }

  test("robots takes obey, pages-only and ignore", (t) => {
    for (const value of ["obey", "pages-only", "ignore"]) {
      const outcome = loadText(t, site(`robots: ${value}`));
      assert.deepEqual(outcome.problems, [], value);
      assert.equal(outcome.project?.resolved.sites.docs?.robots, value);
    }
    const preset = loadText(
      t,
      "version: 1\ndefaults:\n  robots: ignore\npresets:\n  polite-pages: { robots: pages-only }\nsites:\n  docs:\n    use: [polite-pages]\n    start_urls: [https://docs.example.com/]\n",
    );
    assert.equal(preset.project?.resolved.sites.docs?.robots, "pages-only");

    const typo = loadText(t, site("robots: page-only"));
    assert.equal(typo.problems[0]?.message, 'Expected one of: obey, pages-only, ignore. Found text ("page-only"). Did you mean pages-only?');
  });

  test("start URLs", (t) => {
    assert.deepEqual(loadText(t, "version: 1\nsites:\n  a:\n    start_urls: [https://a.example/, 'http://a.example/x?y=1', 'file:links.html']\n").problems, []);
    for (const bad of ["[]", "[a.example]", "['ftp://a.example/']", "['https://u:p@a.example/']", "['file://host/x']", "https://a.example/"]) {
      const outcome = loadText(t, `version: 1\nsites:\n  a:\n    start_urls: ${bad}\n`);
      assert.equal(outcome.problems.length, 1, bad);
    }
    assert.deepEqual(problemList(loadText(t, "version: 1\nsites:\n  a: {}\n")), ["slurpo.yaml:3:3 missing-key"]);
  });

  test("names of sites, presets, tools, routines and schedules", (t) => {
    const outcome = loadText(
      t,
      [
        "version: 1",
        "presets:",
        "  WordPress: {}", //                               line 3
        "sites:",
        "  my site: { start_urls: [https://a.example/] }", // line 5
        "  con: { start_urls: [https://b.example/] }", //    line 6
        "",
      ].join("\n"),
    );
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:3:3 invalid-name", "slurpo.yaml:5:3 invalid-name", "slurpo.yaml:6:3 invalid-name"]);
    assert.match(outcome.problems[2]?.message ?? "", /reserved file name on Windows/);
  });

  test("defaults and presets take no start_urls, output or use", (t) => {
    const outcome = loadText(
      t,
      "version: 1\ndefaults:\n  output: x\npresets:\n  p:\n    start_urls: [https://a.example/]\n    use: [q]\n",
    );
    assert.deepEqual(problemList(outcome), ["slurpo.yaml:3:3 unknown-key", "slurpo.yaml:6:5 unknown-key", "slurpo.yaml:7:5 unknown-key"]);
  });

  test("tools", (t) => {
    const ok = loadText(
      t,
      `version: 1
tools:
  shots: { builtin: screenshot, options: { full_page: true, format: png, quality: 80 }, output: "{path}.png" }
  ocr:
    command: [tesseract, "{input}", "{output_base}", -l, vie+eng, "{{literal}}"]
    version_command: [tesseract, --version]
    select: { media_type: [image/png], path: ["**/a/**", "**/b/**"], url: '/chapter/', min_size: 1KB, max_size: 5MB }
    output: "{path}.txt"
    mode: batch
    concurrency: 2
    timeout: 2m
    max_items: 10
    on_error: skip
`,
    );
    assert.deepEqual(ok.problems, []);

    const cases: [string, string][] = [
      ["neither command nor builtin", 'x: { output: "{path}.txt" }'],
      ["both", 'x: { command: [a], builtin: text, output: "{path}.txt" }'],
      ["no output", "x: { command: [a] }"],
      ["empty command", 'x: { command: [], output: "{path}.txt" }'],
      ["command as a string", 'x: { command: "a b", output: "{path}.txt" }'],
      ["unknown placeholder", 'x: { command: [a, "{file}"], output: "{path}.txt" }'],
      ["placeholder in version_command", 'x: { command: [a], version_command: [a, "{input}"], output: "{path}.txt" }'],
      ["input placeholder in output", 'x: { command: [a], output: "{input}.txt" }'],
      ["options without builtin", 'x: { command: [a], options: { a: 1 }, output: "{path}.txt" }'],
      ["version_command with builtin", 'x: { builtin: text, version_command: [a], output: "{path}.txt" }'],
      ["unknown builtin", 'x: { builtin: ocr, output: "{path}.txt" }'],
      ["concurrency zero", 'x: { command: [a], concurrency: 0, output: "{path}.txt" }'],
      ["nested option", 'x: { builtin: pdf, options: { margin: { top: 1 } }, output: "{path}.pdf" }'],
      ["select.path as a number", 'x: { command: [a], select: { path: 5 }, output: "{path}.txt" }'],
    ];
    for (const [name, body] of cases) {
      const outcome = loadText(t, `version: 1\ntools:\n  ${body}\n`);
      assert.equal(outcome.problems.length, 1, `${name}: ${JSON.stringify(outcome.problems)}`);
      assert.equal(outcome.problems[0]?.place?.line, 3, name);
    }
  });

  test("routines and steps", (t) => {
    const cases: [string, string][] = [
      ["no steps", "steps: []"],
      ["step with no action", "steps: [{ id: a }]"],
      ["step with two actions", "steps: [{ mirror: docs, wait: 5s }]"],
      ["process without input", "steps: [{ process: ocr }]"],
      ["input without process", "steps: [{ mirror: docs, input: docs }]"],
      ["bad if", "steps: [{ mirror: docs, if: sometimes }]"],
      ["if changed without a step", "steps: [{ mirror: docs, if: 'changed()' }]"],
      ["bad wait", "steps: [{ wait: soon }]"],
      ["empty run list", "steps: [{ run: [] }]"],
      ["run with an unknown placeholder", "steps: [{ run: [echo, '{site}'] }]"],
      ["run as a number", "steps: [{ run: 5 }]"],
      ["bad platform", "steps: [{ mirror: docs, platforms: [solaris] }]"],
      ["retry as a number", "steps: [{ mirror: docs, retry: 3 }]"],
      ["bad env name", "steps: [{ mirror: docs }]\n    env: { 'MY-VAR': x }"],
      ["bad lock name", "steps: [{ mirror: docs }]\n    lock: My Lock"],
    ];
    for (const [name, body] of cases) {
      const outcome = loadText(
        t,
        `version: 1\nsites:\n  docs: { start_urls: [https://a.example/] }\ntools:\n  ocr: { command: [a], output: "{path}.txt" }\nroutines:\n  nightly:\n    ${body}\n`,
      );
      assert.equal(outcome.problems.length, 1, `${name}: ${JSON.stringify(outcome.problems)}`);
    }

    const ok = loadText(
      t,
      `version: 1
sites:
  docs: { start_urls: [https://a.example/] }
routines:
  nightly:
    env: { GREETING: hello, TOKEN: "\${env:TOKEN}" }
    steps:
      - { mirror: docs, retry: { attempts: 3, delay: 1m }, platforms: [linux, macos] }
      - { run: "echo $SLURPO_STATUS | tee log.txt" }
      - { run: [./scripts/publish.sh, "{project_dir}", "{run_id}", "{routine}", "{step}", "{status}"], if: always }
`,
    );
    assert.deepEqual(ok.problems, []);
  });

  test("schedules", (t) => {
    const cases: [string, string][] = [
      ["neither cron nor trigger", "{ routine: nightly }"],
      ["both", '{ routine: nightly, cron: "0 0 * * *", trigger: login }'],
      ["six fields", '{ routine: nightly, cron: "0 0 0 * * *" }'],
      ["bad trigger", "{ routine: nightly, trigger: wake }"],
      ["timezone with a trigger", "{ routine: nightly, trigger: login, timezone: UTC }"],
      ["missed with a trigger", "{ routine: nightly, trigger: startup, missed: run_once }"],
      ["unknown time zone", '{ routine: nightly, cron: "0 0 * * *", timezone: Mars/Olympus }'],
      ["bad run_as", '{ routine: nightly, cron: "0 0 * * *", run_as: root }'],
      ["no routine", '{ cron: "0 0 * * *" }'],
    ];
    for (const [name, body] of cases) {
      const outcome = loadText(
        t,
        `version: 1\nsites:\n  docs: { start_urls: [https://a.example/] }\nroutines:\n  nightly: { steps: [{ mirror: docs }] }\nschedules:\n  s: ${body}\n`,
      );
      assert.equal(outcome.problems.length, 1, `${name}: ${JSON.stringify(outcome.problems)}`);
      assert.equal(outcome.problems[0]?.place?.line, 7, name);
    }
  });
});

describe("the generated JSON Schema", () => {
  test("schema/project-v1.json is up to date (run `npm run schema` if this fails)", () => {
    const committed = readFileSync(path.join(repoRoot, "schema", "project-v1.json"), "utf8");
    assert.equal(committed, projectJsonSchemaText());
  });

  test("is draft-07, closed to unknown keys, and requires only version", () => {
    const schema = projectJsonSchema() as {
      $schema: string;
      required: string[];
      additionalProperties: boolean;
      properties: Record<string, { description?: string; const?: number }>;
    };
    assert.equal(schema.$schema, "http://json-schema.org/draft-07/schema#");
    assert.deepEqual(schema.required, ["version"]);
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.version?.const, 1);
    assert.deepEqual(Object.keys(schema.properties), [
      "version",
      "include",
      "state_dir",
      "defaults",
      "presets",
      "sites",
      "tools",
      "routines",
      "schedules",
    ]);
    for (const [key, value] of Object.entries(schema.properties)) {
      assert.ok(value.description, `${key} needs a description for editor hovers`);
    }
  });

  test("carries defaults, patterns and one-of rules for editors", () => {
    const text = projectJsonSchemaText();
    const schema = JSON.parse(text) as { properties: { sites: { additionalProperties: { properties: Record<string, Record<string, unknown>> } } } };
    const siteKeys = schema.properties.sites.additionalProperties.properties;
    assert.equal(siteKeys.scope?.default, "host");
    assert.deepEqual(siteKeys.scope?.enum, ["host", "subdomains", "directory", "any", "rules-only"]);
    assert.deepEqual(siteKeys.robots?.enum, ["obey", "pages-only", "ignore"]);
    assert.equal(siteKeys.robots?.default, "obey");
    assert.deepEqual(siteKeys.nofollow?.enum, ["obey", "ignore"]);
    assert.equal(typeof siteKeys.timeout?.pattern, "string");
    assert.deepEqual((siteKeys.auth as { oneOf: unknown }).oneOf, [
      { required: ["basic"] },
      { required: ["headers"] },
      { required: ["cookies_file"] },
      { required: ["session"] },
    ]);
    assert.ok(!text.includes(String(Number.MAX_SAFE_INTEGER)), "safe-integer limits should be stripped");
  });
});
