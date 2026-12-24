// The command line, run inside the test process. These are the acceptance
// checks of phase 1 (docs/plan.md, section 8) as tests.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { projectJsonSchemaText } from "../../src/core/config/json-schema.ts";
import { VERSION } from "../../src/core/version.ts";
import { matchSnapshot, parseEvents, repoRoot, runCli, tempDir, tempProject } from "../helpers.ts";

describe("slurpo validate", () => {
  test("examples/full is valid and gets one notice per key that is not built yet", async (t) => {
    const result = await runCli(["validate", "--project", "examples/full"]);
    assert.equal(result.code, 0);
    assert.match(result.stdout, /^slurpo\.yaml is valid: 2 sites, 5 tools, 1 routine, 2 schedules\. \d+ keys are not available yet; see the notices\.\n$/);
    matchSnapshot(t, "validate-full.stderr.txt", result.stderr);

    const events = parseEvents((await runCli(["validate", "--project", "examples/full", "--json"])).stdout);
    const notices = events.filter((event) => event.type === "notice");
    assert.equal(new Set(notices.map((notice) => `${notice.key}=${notice.value ?? ""}`)).size, notices.length, "one notice per key");
    assert.equal(result.stderr.match(/^notice: /gm)?.length, notices.length);
    assert.deepEqual(events.at(-1), {
      type: "result",
      command: "validate",
      ok: true,
      exit_code: 0,
      summary: `slurpo.yaml is valid: 2 sites, 5 tools, 1 routine, 2 schedules. ${notices.length} keys are not available yet; see the notices.`,
    });
  });

  test("--strict exits 2 while any key is not built yet", async () => {
    const result = await runCli(["validate", "--strict", "--project", "examples/full"]);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--strict treats that as an error\.\n$/);
    assert.equal(result.stdout, "");
  });

  test("--strict exits 0 for a project that uses only built keys", async (t) => {
    const folder = tempProject(t, { "slurpo.yaml": "version: 1\npresets:\n  empty: {}\n" });
    const result = await runCli(["validate", "--strict", "--project", folder]);
    assert.deepEqual([result.code, result.stderr], [0, ""]);
  });

  const invalid = readdirSync(path.join(repoRoot, "examples", "invalid")).filter((name) => name.endsWith(".yaml"));
  test("examples/invalid holds the seven cases of the plan", () => {
    assert.deepEqual(invalid.sort(), [
      "bad-duration.yaml",
      "bad-regex.yaml",
      "schedule-missing-routine.yaml",
      "scope-any-without-limit.yaml",
      "step-missing-site.yaml",
      "unknown-key.yaml",
      "wrong-type.yaml",
    ]);
  });
  for (const name of invalid) {
    test(`examples/invalid/${name} exits 2 and names the line and column`, async (t) => {
      const result = await runCli(["validate", "--project", `examples/invalid/${name}`]);
      assert.equal(result.code, 2);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, new RegExp(`^examples/invalid/${name.replace(".", "\\.")}:\\d+:\\d+: error: `));
      matchSnapshot(t, `validate-invalid-${name.replace(".yaml", "")}.stderr.txt`, result.stderr);

      const events = parseEvents((await runCli(["validate", "--json", "--project", `examples/invalid/${name}`])).stdout);
      const problems = events.filter((event) => event.type === "problem");
      assert.equal(problems.length, 1);
      const place = problems[0]?.place as { file: string; line: number; column: number };
      assert.equal(place.file, name);
      assert.ok(place.line > 1 && place.column >= 1);
    });
  }

  test("the place is the offending key or value, not the top of the file", async () => {
    const at = async (name: string): Promise<string> => {
      const { stderr } = await runCli(["validate", "--project", `examples/invalid/${name}.yaml`]);
      return /:(\d+:\d+): error/.exec(stderr)?.[1] ?? "";
    };
    assert.equal(await at("unknown-key"), "8:5"); // the key max_dept
    assert.equal(await at("wrong-type"), "5:16"); // the value "many"
    assert.equal(await at("bad-regex"), "9:27"); // the regex
    assert.equal(await at("bad-duration"), "8:14"); // the value "5 minutes"
    assert.equal(await at("scope-any-without-limit"), "8:12"); // the value "any"
    assert.equal(await at("schedule-missing-routine"), "15:27"); // the routine name
    assert.equal(await at("step-missing-site"), "12:30"); // the site name
  });

  test("no project file is wrong usage", async (t) => {
    const empty = tempDir(t);
    const result = await runCli(["validate"], { cwd: empty });
    assert.equal(result.code, 2);
    assert.match(result.stderr, /No slurpo\.yaml here or in any folder above/);
  });

  test("--quiet prints problems only", async () => {
    const ok = await runCli(["validate", "--quiet", "--project", "examples/full"]);
    assert.deepEqual([ok.code, ok.stdout, ok.stderr], [0, "", ""]);
    const bad = await runCli(["validate", "--quiet", "--project", "examples/invalid/unknown-key.yaml"]);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /Unknown key "max_dept"/);
  });
});

describe("slurpo config", () => {
  test("show --resolved --json matches its snapshot", async (t) => {
    const result = await runCli(["config", "show", "--resolved", "--json", "--project", "examples/full"]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    const lines = result.stdout.trimEnd().split("\n");
    const events = lines.map((line) => JSON.parse(line) as { type: string; resolved?: boolean; config?: unknown });
    assert.deepEqual(
      events.map((event) => event.type),
      ["project", "config", "result"],
    );
    assert.equal(events[1]?.resolved, true);
    // Pretty-printed so a change shows up as a readable diff.
    matchSnapshot(t, "config-resolved-full.json", `${JSON.stringify(events[1]?.config, null, 2)}\n`);

    const config = events[1]?.config as { sites: { docs: { rules: unknown[] } } };
    assert.deepEqual(
      config.sites.docs.rules,
      [
        { exclude: { regex: "/wp-(admin|login|json)\\b" } },
        { exclude: { regex: "[?&](replytocom|share)=" } },
        { exclude: { prefix: "https://docs.example.com/feed/" } },
        { exclude: { regex: "/logout\\b" } },
        { include: { prefix: "https://cdn.example.com/docs/" } },
      ],
      "preset rules come before the site's own",
    );
  });

  test("show --resolved prints YAML that is itself a readable project", async (t) => {
    const result = await runCli(["config", "show", "--resolved", "--project", "examples/full"]);
    assert.equal(result.code, 0);
    matchSnapshot(t, "config-resolved-full.yaml", result.stdout);
  });

  test("a secret in the environment never reaches the output", async () => {
    const env = { COPY_USER: "reader", COPY_PASSWORD: "hunter2" };
    for (const args of [
      ["config", "show", "--resolved"],
      ["config", "show", "--resolved", "--json"],
      ["config", "show"],
      ["config", "show", "--json"],
      ["validate", "--verbose"],
      ["validate", "--json"],
      ["doctor", "--json"],
    ]) {
      const result = await runCli([...args, "--project", "examples/full"], { env });
      assert.equal(result.code, 0, args.join(" "));
      assert.ok(!(result.stdout + result.stderr).includes("hunter2"), args.join(" "));
      assert.ok(!(result.stdout + result.stderr).includes("reader"), args.join(" "));
    }
    const resolved = await runCli(["config", "show", "--resolved", "--project", "examples/full"], { env });
    assert.match(resolved.stdout, /password: \$\{env:COPY_PASSWORD\}/);
  });

  test("show prints the file as written", async () => {
    const result = await runCli(["config", "show", "--project", "examples/full"]);
    assert.equal(result.stdout, readFileSync(path.join(repoRoot, "examples", "full", "slurpo.yaml"), "utf8"));
  });

  test("show exits 2 for an invalid project", async () => {
    const result = await runCli(["config", "show", "--resolved", "--project", "examples/invalid/bad-regex.yaml"]);
    assert.equal(result.code, 2);
    assert.equal(result.stdout, "");
  });

  test("schema prints the JSON Schema", async () => {
    const result = await runCli(["config", "schema"]);
    assert.equal(result.code, 0);
    assert.equal(result.stdout, projectJsonSchemaText());
    const json = parseEvents((await runCli(["config", "schema", "--json"])).stdout);
    assert.deepEqual(json[0]?.schema, JSON.parse(projectJsonSchemaText()));
  });
});

describe("slurpo init", () => {
  test("init demo, then validate, exits 0", async (t) => {
    const cwd = tempDir(t);
    const created = await runCli(["init", "demo"], { cwd });
    assert.equal(created.code, 0);
    assert.equal(
      created.stdout,
      [
        "created   demo/slurpo.yaml",
        "created   demo/.gitignore",
        "created   demo/.slurpo/project-v1.schema.json",
        "Project ready in demo. Edit demo/slurpo.yaml, then run: slurpo validate --project demo",
        "",
      ].join("\n"),
    );
    assert.equal(readFileSync(path.join(cwd, "demo", ".gitignore"), "utf8"), "# Slurpo state and output\n.slurpo/\nmirrors/\nderived/\n");
    assert.equal(readFileSync(path.join(cwd, "demo", ".slurpo", "project-v1.schema.json"), "utf8"), projectJsonSchemaText());
    assert.match(readFileSync(path.join(cwd, "demo", "slurpo.yaml"), "utf8"), /^# yaml-language-server: \$schema=\.slurpo\/project-v1\.schema\.json\n/);

    const validated = await runCli(["validate", "--project", "demo"], { cwd });
    assert.equal(validated.code, 0);
    assert.match(validated.stdout, /^slurpo\.yaml is valid: 1 site, /);
  });

  test("running it again changes nothing, and never touches an existing slurpo.yaml", async (t) => {
    const cwd = tempProject(t, { "slurpo.yaml": "version: 1\n# mine\n", ".gitignore": "node_modules/\nmirrors\n" });
    const first = await runCli(["init"], { cwd });
    assert.equal(first.code, 0);
    assert.match(first.stdout, /^unchanged slurpo\.yaml\nupdated {3}\.gitignore\ncreated {3}\.slurpo\/project-v1\.schema\.json\nProject ready in this folder\. Edit slurpo\.yaml, then run: slurpo validate\n$/);
    assert.equal(readFileSync(path.join(cwd, "slurpo.yaml"), "utf8"), "version: 1\n# mine\n");
    assert.equal(readFileSync(path.join(cwd, ".gitignore"), "utf8"), "node_modules/\nmirrors\n.slurpo/\nderived/\n");

    const second = await runCli(["init", "."], { cwd });
    assert.match(second.stdout, /^unchanged slurpo\.yaml\nunchanged \.gitignore\nunchanged \.slurpo\/project-v1\.schema\.json\n/);
  });

  test("it restores an out-of-date editor schema", async (t) => {
    const cwd = tempProject(t, { "slurpo.yaml": "version: 1\n", ".slurpo/project-v1.schema.json": "{}\n" });
    const result = await runCli(["init", "--json"], { cwd });
    const files = parseEvents(result.stdout).filter((event) => event.type === "file");
    assert.deepEqual(files.at(-1), { type: "file", action: "updated", path: ".slurpo/project-v1.schema.json" });
    assert.equal(readFileSync(path.join(cwd, ".slurpo", "project-v1.schema.json"), "utf8"), projectJsonSchemaText());
  });
});

describe("slurpo doctor", () => {
  test("reports Node.js, the project and write access to the state folder", async (t) => {
    const cwd = tempDir(t);
    await runCli(["init", "demo"], { cwd });
    const result = await runCli(["doctor", "--project", "demo", "--json"], { cwd });
    assert.equal(result.code, 0);
    const checks = parseEvents(result.stdout).filter((event) => event.type === "check");
    assert.deepEqual(
      checks.map((check) => [check.name, check.status]),
      [
        ["Slurpo", "ok"],
        ["Node.js", "ok"],
        ["System", "ok"],
        ["Project", "ok"],
        ["Editor schema", "ok"],
        ["State folder", "ok"],
      ],
    );
    assert.match(String(checks[1]?.detail), /needs 24\.15 or later/);
    assert.deepEqual(readdirSync(path.join(cwd, "demo", ".slurpo")), ["project-v1.schema.json"], "the probe file is removed");
  });

  test("without a project it still checks Node.js and exits 0", async (t) => {
    const result = await runCli(["doctor"], { cwd: tempDir(t) });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /^ok {6}Node\.js/m);
    assert.match(result.stdout, /^ok {6}Project {8}None in this folder or above/m);
    assert.doesNotMatch(result.stdout, /State folder/);
  });

  test("--state-dir and SLURPO_STATE_DIR choose the folder that is checked", async (t) => {
    const cwd = tempProject(t, { "slurpo.yaml": "version: 1\nstate_dir: from-key\n" });
    const byKey = await runCli(["doctor"], { cwd });
    assert.match(byKey.stdout, /State folder {3}.*\/from-key is writable/);
    const byEnv = await runCli(["doctor"], { cwd, env: { SLURPO_STATE_DIR: "from-env" } });
    assert.match(byEnv.stdout, /State folder {3}.*\/from-env is writable/);
    const byOption = await runCli(["doctor", "--state-dir", "from-option"], { cwd, env: { SLURPO_STATE_DIR: "from-env" } });
    assert.match(byOption.stdout, /State folder {3}.*\/from-option is writable/);
    assert.ok(existsSync(path.join(cwd, "from-option")));
  });

  test("a state folder that cannot be written fails with exit 1", async (t) => {
    const cwd = tempProject(t, { "slurpo.yaml": "version: 1\n", blocker: "a file where a folder is needed\n" });
    const result = await runCli(["doctor", "--state-dir", "blocker/state"], { cwd });
    assert.equal(result.code, 1);
    assert.match(result.stdout, /^failed {2}State folder/m);
    assert.match(result.stderr, /1 check failed\./);
  });

  test("an invalid project fails the project check", async (t) => {
    const cwd = tempProject(t, { "slurpo.yaml": "version: 1\nnope: 1\n" });
    const result = await runCli(["doctor"], { cwd });
    assert.equal(result.code, 1);
    assert.match(result.stdout, /^failed {2}Project {8}.*has 1 problem/m);
  });
});

describe("the command line itself", () => {
  test("--version prints the version", async () => {
    assert.deepEqual(await runCli(["--version"]), { code: 0, stdout: `${VERSION}\n`, stderr: "" });
  });

  test("--help exits 0 and lists the commands", async () => {
    const result = await runCli(["--help"]);
    assert.equal(result.code, 0);
    for (const word of ["init", "validate", "config", "doctor", "--project", "--json", "--quiet", "--verbose", "--no-color", "--state-dir"]) {
      assert.ok(result.stdout.includes(word), word);
    }
  });

  test("wrong usage exits 2", async () => {
    for (const args of [["frobnicate"], ["validate", "--no-such-option"], ["config"], ["config", "show", "extra"], ["--project"]]) {
      const result = await runCli(args);
      assert.equal(result.code, 2, args.join(" "));
    }
    const json = await runCli(["frobnicate", "--json"]);
    assert.equal(json.code, 2);
    assert.deepEqual(parseEvents(json.stdout).at(-1), { type: "result", command: "", ok: false, exit_code: 2 });
  });

  test("a command that is planned but not built says so and exits 2", async () => {
    const mirror = await runCli(["mirror", "docs", "--max-files", "10"]);
    assert.equal(mirror.code, 2);
    assert.equal(mirror.stderr, "slurpo: error: `slurpo mirror` is not available yet. It is planned for phase 2 (docs/plan.md).\n");
    const set = await runCli(["config", "set", "sites.docs.max_depth", "5"]);
    assert.equal(set.code, 2);
    assert.match(set.stderr, /`slurpo config set` is not available yet\. It is planned for phase 10/);
    const run = await runCli(["run", "nightly", "--json"]);
    assert.equal(run.code, 2);
    assert.equal(parseEvents(run.stdout)[0]?.code, "not-available-yet");
  });

  test("global options work before and after the command", async () => {
    const before = await runCli(["--json", "--project", "examples/full", "validate"]);
    const after = await runCli(["validate", "--project", "examples/full", "--json"]);
    assert.equal(before.code, 0);
    assert.equal(before.stdout, after.stdout);
  });

  test("--json prints one JSON object per line and nothing else", async () => {
    const result = await runCli(["validate", "--json", "--project", "examples/invalid/wrong-type.yaml"]);
    assert.equal(result.stderr, "");
    const events = parseEvents(result.stdout);
    assert.deepEqual(
      events.map((event) => event.type),
      ["project", "problem", "result"],
    );
    assert.equal(events[0]?.file, "wrong-type.yaml");
    assert.deepEqual(events[1], {
      type: "problem",
      severity: "error",
      code: "wrong-type",
      message: 'Expected a whole number, found text ("many").',
      place: { path: "defaults.connections", file: "wrong-type.yaml", line: 5, column: 16 },
    });
  });

  test("colour is used only on a terminal, and never with --no-color or NO_COLOR", async () => {
    const run = async (args: string[], env: Record<string, string>, isTTY: boolean): Promise<string> => {
      const { main } = await import("../../src/cli/main.ts");
      let stderr = "";
      await main([...args, "validate", "--project", "examples/invalid/unknown-key.yaml"], {
        stdout: { write: () => true },
        stderr: { write: (text) => (stderr += text), isTTY },
        env,
        cwd: repoRoot,
      });
      return stderr;
    };
    assert.ok((await run([], {}, true)).includes("\u001b[31merror\u001b[0m"));
    assert.ok(!(await run([], {}, false)).includes("\u001b["));
    assert.ok(!(await run(["--no-color"], {}, true)).includes("\u001b["));
    assert.ok(!(await run([], { NO_COLOR: "1" }, true)).includes("\u001b["));
  });
});

describe("the launcher", () => {
  const launcher = path.join(repoRoot, "bin", "slurpo.js");

  test("bin/slurpo.js runs the command as its own process", () => {
    const version = spawnSync(process.execPath, [launcher, "--version"], { encoding: "utf8" });
    assert.deepEqual([version.status, version.stdout, version.stderr], [0, `${VERSION}\n`, ""]);

    const invalid = spawnSync(process.execPath, [launcher, "validate", "--project", "examples/invalid/bad-duration.yaml"], {
      encoding: "utf8",
      cwd: repoRoot,
    });
    assert.equal(invalid.status, 2);
    assert.match(invalid.stderr, /bad-duration\.yaml:8:14: error: Not a duration/);
  });

  test("the secret check holds for the real process too", (t) => {
    const cwd = tempDir(t);
    writeFileSync(path.join(cwd, "slurpo.yaml"), readFileSync(path.join(repoRoot, "examples", "full", "slurpo.yaml")));
    const result = spawnSync(process.execPath, [launcher, "config", "show", "--resolved"], {
      encoding: "utf8",
      cwd,
      env: { ...process.env, COPY_PASSWORD: "hunter2" },
    });
    assert.equal(result.status, 0);
    assert.ok(result.stdout.includes("private-copy"));
    assert.ok(!(result.stdout + result.stderr).includes("hunter2"));
  });
});
