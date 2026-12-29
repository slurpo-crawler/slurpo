// The helpers of crawl tests (docs/spec/engine.md, section 4.7): trees and
// golden trees, the command line as a child process, and a crawl of a scenario.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, type TestContext, test } from "node:test";
import { parse } from "yaml";
import type { SlurpoEvent } from "../../src/core/events.ts";
import { VERSION } from "../../src/core/version.ts";
import {
  childEnv,
  compareTrees,
  eventsOfType,
  goldenDir,
  isNightly,
  listTree,
  type MirrorOp,
  matchGolden,
  mirrorScenario,
  overlay,
  repoRoot,
  spawnCli,
  spawnNode,
  tempDir,
  testGet,
  updatingGolden,
} from "../helpers.ts";

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

function write(folder: string, files: Record<string, string | Uint8Array>): void {
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(folder, ...name.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

describe("listTree", () => {
  test("gives every file with its SHA-256 and size, by path, with / on every system", (t) => {
    const folder = tempDir(t);
    write(folder, { "b.txt": "b", "a/z.txt": "z", "a/b/c.bin": new Uint8Array([0, 255, 10, 13]), "a.txt": "", "A.md": "upper" });
    mkdirSync(path.join(folder, "empty", "folder"), { recursive: true });
    assert.deepEqual(listTree(folder), [
      { path: "A.md", sha256: sha256("upper"), size: 5 },
      { path: "a.txt", sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", size: 0 },
      { path: "a/b/c.bin", sha256: createHash("sha256").update(new Uint8Array([0, 255, 10, 13])).digest("hex"), size: 4 },
      { path: "a/z.txt", sha256: sha256("z"), size: 1 },
      { path: "b.txt", sha256: sha256("b"), size: 1 },
    ]);
  });

  test("the order is by code unit, not by the language of the machine", (t) => {
    const folder = tempDir(t);
    // No two names here differ by letter case only: on macOS and Windows they would be one file.
    write(folder, { "é.txt": "1", "z.txt": "2", "Y.txt": "3", "e.txt": "4", "_x.txt": "5", "10.txt": "6", "9.txt": "7", "truyện/a.txt": "8" });
    assert.deepEqual(
      listTree(folder).map((entry) => entry.path),
      ["10.txt", "9.txt", "Y.txt", "_x.txt", "e.txt", "truyện/a.txt", "z.txt", "é.txt"],
    );
  });

  test("paths are in NFC, however the name was written", (t) => {
    const folder = tempDir(t);
    write(folder, { "truye\u0323\u0302n/nha\u0300.txt": "x" });
    const [entry] = listTree(folder);
    assert.equal(entry?.path, "truy\u1EC7n/nh\u00E0.txt");
    assert.equal(entry?.sha256, sha256("x"));
  });

  test("skip leaves out a file, or a folder with everything in it", (t) => {
    const folder = tempDir(t);
    write(folder, { "example.com/index.html": "1", "_slurpo/_state/crawl.db": "2", "_slurpo/_tmp/1.part": "3", "example.com/skip.me": "4" });
    const asked: string[] = [];
    const tree = listTree(folder, {
      skip: (relative) => {
        asked.push(relative);
        return relative === "_slurpo/" || relative.endsWith(".me");
      },
    });
    assert.deepEqual(
      tree.map((entry) => entry.path),
      ["example.com/index.html"],
    );
    assert.deepEqual(asked.sort(), ["_slurpo/", "example.com/", "example.com/index.html", "example.com/skip.me"]);
  });

  test("a folder that does not exist is an empty tree", (t) => {
    assert.deepEqual(listTree(path.join(tempDir(t), "nothing")), []);
  });

  test("a link to a file is listed as the file, and a link to a folder is not followed", (t) => {
    const folder = tempDir(t);
    write(folder, { "real/a.txt": "a" });
    try {
      symlinkSync(path.join(folder, "real", "a.txt"), path.join(folder, "link.txt"));
      symlinkSync(path.join(folder, "real"), path.join(folder, "loop"), "dir");
      symlinkSync(path.join(folder, "gone"), path.join(folder, "broken"));
    } catch {
      t.skip("this system does not let the test make links");
      return;
    }
    assert.deepEqual(
      listTree(folder).map((entry) => entry.path),
      ["link.txt", "real/a.txt"],
    );
  });
});

describe("compareTrees", () => {
  test("names what is missing, what is unexpected and what differs", () => {
    const expected = [
      { path: "a", sha256: "1", size: 1 },
      { path: "b", sha256: "2", size: 1 },
      { path: "c", sha256: "3", size: 1 },
    ];
    const actual = [
      { path: "b", sha256: "2", size: 1 },
      { path: "c", sha256: "x", size: 1 },
      { path: "d", sha256: "4", size: 1 },
    ];
    assert.deepEqual(compareTrees(expected, actual), [
      { path: "a", kind: "missing" },
      { path: "c", kind: "differs" },
      { path: "d", kind: "unexpected" },
    ]);
    assert.deepEqual(compareTrees(expected, expected), []);
  });
});

describe("matchGolden", () => {
  /** Runs `check` with the switch of `npm run golden:update` on or off, and puts the environment back. */
  function withUpdate(on: boolean, check: () => void): void {
    const before = process.env.SLURPO_GOLDEN_UPDATE;
    if (on) process.env.SLURPO_GOLDEN_UPDATE = "1";
    else delete process.env.SLURPO_GOLDEN_UPDATE;
    try {
      check();
    } finally {
      if (before === undefined) delete process.env.SLURPO_GOLDEN_UPDATE;
      else process.env.SLURPO_GOLDEN_UPDATE = before;
    }
  }
  /** As `npm run golden:update` would. */
  const updating = (check: () => void): void => withUpdate(true, check);
  /** As `npm test` would, also while these tests themselves run under `npm run golden:update`. */
  const comparing = (check: () => void): void => withUpdate(false, check);
  const setUp = (t: TestContext): { root: string; dir: string } => {
    const base = tempDir(t);
    const root = path.join(base, "golden");
    const dir = path.join(base, "mirror");
    write(dir, { "example.com/index.html": "<h1>Home</h1>\r\n", "example.com/images/logo.png": new Uint8Array([137, 80, 78, 71]) });
    write(path.join(root, "sample"), { "example.com/index.html": "<h1>Home</h1>\r\n", "example.com/images/logo.png": new Uint8Array([137, 80, 78, 71]) });
    return { root, dir };
  };

  test("the golden trees are under test/golden/", () => {
    assert.equal(goldenDir("basic"), path.join(repoRoot, "test", "golden", "basic"));
    assert.equal(goldenDir("scope/subdomains"), path.join(repoRoot, "test", "golden", "scope", "subdomains"));
    for (const name of ["", "../x", "/abs", "a//b", "Basic", "a/../b", "a b"]) assert.throws(() => goldenDir(name), TypeError, name);
  });

  test("passes when the folder is the golden tree, byte for byte", (t) => {
    const { root, dir } = setUp(t);
    comparing(() => matchGolden(t, "sample", dir, { root }));
  });

  test("fails and names every difference", (t) => {
    const { root, dir } = setUp(t);
    write(dir, { "example.com/index.html": "<h1>Home</h1>\n", "example.com/extra.css": "a{}" });
    write(path.join(root, "sample"), { "example.com/about.html": "about" });
    assert.throws(
      () => comparing(() => matchGolden(t, "sample", dir, { root })),
      (error: Error) => {
        assert.match(error.message, /is not the golden tree test\/golden\/sample\/ \(3 differences, 3 files expected\)/);
        assert.match(error.message, /missing: example\.com\/about\.html/);
        assert.match(error.message, /unexpected: example\.com\/extra\.css/);
        assert.match(error.message, /differs: example\.com\/index\.html\n\s+first difference at byte 13 \(15 bytes expected, 14 found\)/);
        assert.match(error.message, /npm run golden:update/);
        return true;
      },
    );
  });

  test("a line ending is a difference: nothing is converted", (t) => {
    const { root, dir } = setUp(t);
    write(dir, { "example.com/index.html": "<h1>Home</h1>\n" });
    assert.throws(() => comparing(() => matchGolden(t, "sample", dir, { root })), /differs: example\.com\/index\.html/);
  });

  test("fails when there is no golden tree yet, and says how to make one", (t) => {
    const { root, dir } = setUp(t);
    assert.throws(() => comparing(() => matchGolden(t, "other", dir, { root })), /There is no golden tree test\/golden\/other\/\. Run `npm run golden:update`/);
  });

  test("skip leaves files out on both sides", (t) => {
    const { root, dir } = setUp(t);
    write(dir, { "_slurpo/_state/crawl.db": "changes every run" });
    assert.throws(() => comparing(() => matchGolden(t, "sample", dir, { root })), /unexpected: _slurpo\/_state\/crawl\.db/);
    comparing(() => matchGolden(t, "sample", dir, { root, skip: (relative) => relative === "_slurpo/" }));
  });

  test("npm run golden:update makes the golden tree a copy of the folder", (t) => {
    const { root, dir } = setUp(t);
    write(dir, { "example.com/index.html": "<h1>New</h1>", "example.com/new.html": "new" });
    write(path.join(root, "sample"), { "example.com/stale.html": "gone from the site" });
    comparing(() => assert.equal(updatingGolden(), false));
    updating(() => {
      assert.equal(updatingGolden(), true);
      matchGolden(t, "sample", dir, { root });
      matchGolden(t, "made/new", dir, { root });
    });
    assert.deepEqual(listTree(path.join(root, "sample")), listTree(dir));
    assert.deepEqual(listTree(path.join(root, "made", "new")), listTree(dir));
    assert.equal(existsSync(path.join(root, "sample", "example.com", "stale.html")), false);
    comparing(() => matchGolden(t, "sample", dir, { root }));
  });

  test("an update refuses to write an empty golden tree", (t) => {
    const { root } = setUp(t);
    const empty = path.join(tempDir(t), "empty");
    updating(() => {
      assert.throws(() => matchGolden(t, "sample", empty, { root }), /holds no file/);
    });
    assert.equal(listTree(path.join(root, "sample")).length, 2, "and the old tree is still there");
  });
});

describe("spawnCli and spawnNode", () => {
  test("runs the command line as a child and gives its output and exit code", async () => {
    const run = spawnCli(["--version"]);
    assert.ok(run.pid > 0);
    const end = await run.ended;
    assert.deepEqual(end, { code: 0, signal: null, stdout: `${VERSION}\n`, stderr: "" });
    assert.equal(run.stdout(), `${VERSION}\n`);
  });

  test("an exit code other than 0 comes back as it is, with what was printed", async (t) => {
    const folder = tempDir(t);
    const end = await spawnCli(["validate", "--json"], {}, { cwd: folder }).ended;
    assert.equal(end.code, 2);
    assert.match(end.stdout, /"code":"no-project"/);
  });

  test("a child is offline whatever the caller passes, and gets the caller's variables", async () => {
    assert.equal(childEnv({ SLURPO_TEST_OFFLINE: "0" }).SLURPO_TEST_OFFLINE, "1");
    assert.equal(childEnv().SLURPO_TEST_OFFLINE, "1");
    const script = "console.log(JSON.stringify([process.env.SLURPO_TEST_OFFLINE, process.env.SLURPO_TEST_HTTP_PORT, process.env.NO_COLOR]))";
    const end = await spawnNode(["-e", script], { SLURPO_TEST_OFFLINE: "0", SLURPO_TEST_HTTP_PORT: "51080" }).ended;
    assert.deepEqual(JSON.parse(end.stdout), ["1", "51080", "1"]);
  });

  test("a child can be killed in the middle of its work, as kill -9 does", async () => {
    const run = spawnNode(["-e", "console.log('ready'); setInterval(() => {}, 1000);"]);
    const match = await run.waitForOutput(/^ready$/m);
    assert.equal(match[0], "ready");
    run.kill();
    const end = await run.ended;
    assert.equal(end.stdout, "ready\n");
    if (process.platform === "win32") {
      assert.notEqual(end.code, 0); // Windows has no signals: the process is ended, with a code
    } else {
      assert.deepEqual([end.code, end.signal], [null, "SIGKILL"]);
    }
  });

  test("waitForOutput fails when the child ends without the output, or does not print it in time", async () => {
    const quick = spawnNode(["-e", "console.log('something else')"]);
    await assert.rejects(quick.waitForOutput(/ready/), /ended before its output matched \/ready\/[\s\S]*something else/);
    const slow = spawnNode(["-e", "setInterval(() => {}, 1000);"]);
    await assert.rejects(slow.waitForOutput(/ready/, 200), /did not print \/ready\/ within 200 ms/);
    slow.kill();
    await slow.ended;
  });
});

describe("mirrorScenario", () => {
  /** Stands in for `mirror` of src/core/ops/mirror.ts: it asks for the start page and saves it. */
  const calls: { options: Parameters<MirrorOp>[0]; env: Record<string, string | undefined>; ports: (string | undefined)[] }[] = [];
  const mirror: MirrorOp = async (options, context) => {
    calls.push({ options, env: { ...context.env }, ports: [process.env.SLURPO_TEST_HTTP_PORT, process.env.SLURPO_TEST_HTTPS_PORT, process.env.SLURPO_TEST_CA] });
    const project = parse(readFileSync(path.join(options.project as string, "slurpo.yaml"), "utf8")) as { sites: Record<string, { start_urls: string[]; output?: string }> };
    const site = project.sites[options.site];
    assert.ok(site, "the site is in the project file");
    const start = site.start_urls[0] as string;
    context.emit({ type: "crawl", site: options.site, command: "mirror", run: calls.length, start_urls: site.start_urls, mirror_dir: "", resumed: calls.length > 1 });
    const response = await testGet(start);
    const secure = await testGet(start.replace(/^http:/, "https:"));
    const target = path.join(options.project as string, site.output ?? `mirrors/${options.site}`, new URL(start).host, "index.html");
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, response.body);
    context.emit({ type: "fetch", url: start, code: "saved", status: response.status, media_type: "text/html", bytes: response.body.length, path: `${new URL(start).host}/index.html`, attempts: 1, ms: 1 });
    context.emit({ type: "result", command: "mirror", ok: secure.status === 200, exit_code: options.maxFiles ?? 0 });
    return options.maxFiles ?? 0;
  };

  test("runs a crawl against the test website and says what happened", async (t) => {
    calls.length = 0;
    const run = await mirrorScenario(t, "basic", { mirror });
    assert.equal(run.code, 0);
    assert.deepEqual([run.scenario, run.siteName], ["basic", "basic"]);
    assert.equal(run.mirrorDir, path.join(run.projectDir, "mirrors", "basic"));
    assert.equal(run.stateDir, path.join(run.projectDir, ".slurpo"));

    // The command got the project, and nothing that was not asked for.
    assert.equal(calls.length, 1);
    assert.deepEqual(Object.keys(calls[0]?.options ?? {}).sort(), ["project", "site", "stop"]);
    assert.deepEqual([calls[0]?.options.project, calls[0]?.options.site, calls[0]?.options.stop.aborted], [run.projectDir, "basic", false]);
    assert.deepEqual(calls[0]?.env, {});

    // The three variables pointed at this run's test website while the command ran.
    assert.deepEqual(calls[0]?.ports, [String(run.testsite.port), String(run.testsite.httpsPort), run.testsite.env.SLURPO_TEST_CA]);

    // Events, in order, with their types known.
    assert.deepEqual(
      run.events.map((event) => event.type),
      ["crawl", "fetch", "result"],
    );
    const [fetched] = eventsOfType(run.events, "fetch");
    assert.equal(fetched?.code, "saved");
    assert.equal(fetched?.url, "http://basic.slurpo.test/");

    // The request log of this run: the stable host name, no port, both schemes.
    assert.deepEqual(
      run.log.map((entry) => [entry.scheme, entry.host, entry.url, entry.status]),
      [
        ["http", "basic.slurpo.test", "/", 200],
        ["https", "basic.slurpo.test", "/", 200],
      ],
    );
    assert.deepEqual(
      listTree(run.mirrorDir).map((entry) => entry.path),
      ["basic.slurpo.test/index.html"],
    );
  });

  test("the variables are put back and the website is closed when the test ends", async (t) => {
    let run: Awaited<ReturnType<typeof mirrorScenario>> | undefined;
    await t.test("inner", async (inner) => {
      run = await mirrorScenario(inner, "basic", { mirror });
      assert.equal(process.env.SLURPO_TEST_HTTP_PORT, String(run.testsite.port));
    });
    assert.ok(run);
    assert.deepEqual([process.env.SLURPO_TEST_HTTP_PORT, process.env.SLURPO_TEST_HTTPS_PORT, process.env.SLURPO_TEST_CA], [undefined, undefined, undefined]);
    assert.equal(existsSync(run.projectDir), false);
    await assert.rejects(testGet(`${run.testsite.url}/_scenarios`), /ECONNREFUSED/);
  });

  test("overrides are laid over the site, and the options reach the command", async (t) => {
    calls.length = 0;
    const controller = new AbortController();
    const run = await mirrorScenario(t, "basic", {
      mirror,
      site: { max_depth: 1, output: "out", per_host: { delay: "0ms" }, rules: [{ exclude: { prefix: "http://basic.slurpo.test/guide/" } }] },
      maxFiles: 3,
      fresh: true,
      dryRun: false,
      stop: controller.signal,
      env: { SITE_PASSWORD: "not a real one" },
      files: { "secrets/cookies.txt": "# Netscape HTTP Cookie File\n" },
    });
    assert.equal(run.code, 3);
    assert.equal(run.mirrorDir, path.join(run.projectDir, "out"));
    assert.deepEqual(parse(readFileSync(path.join(run.projectDir, "slurpo.yaml"), "utf8")), {
      version: 1,
      sites: {
        basic: {
          start_urls: ["http://basic.slurpo.test/"],
          max_depth: 1,
          output: "out",
          per_host: { delay: "0ms" },
          rules: [{ exclude: { prefix: "http://basic.slurpo.test/guide/" } }],
        },
      },
    });
    assert.equal(readFileSync(path.join(run.projectDir, "secrets", "cookies.txt"), "utf8"), "# Netscape HTTP Cookie File\n");
    const { stop, ...options } = calls[0]?.options ?? { stop: undefined };
    assert.equal(stop, controller.signal);
    assert.deepEqual(options, { project: run.projectDir, site: "basic", maxFiles: 3, fresh: true, dryRun: false });
    assert.deepEqual(calls[0]?.env, { SITE_PASSWORD: "not a real one" });
  });

  test("again continues in the same folders against the same website, with a log of its own", async (t) => {
    calls.length = 0;
    const first = await mirrorScenario(t, "basic", { mirror, site: { max_depth: 2 } });
    const second = await first.again();
    assert.equal(second.projectDir, first.projectDir);
    assert.equal(second.mirrorDir, first.mirrorDir);
    assert.equal(second.testsite, first.testsite);
    assert.equal(first.log.length, 2);
    assert.equal(second.log.length, 2);
    assert.equal(first.testsite.log.length, 4);
    assert.deepEqual(eventsOfType(second.events, "crawl")[0]?.resumed, true);
    assert.equal((parse(readFileSync(path.join(second.projectDir, "slurpo.yaml"), "utf8")) as { sites: { basic: { max_depth?: number } } }).sites.basic.max_depth, 2);

    // A changed setting is written into the same project, over the settings of the runs before.
    const third = await second.again({ site: { per_host: { delay: "0ms" } }, maxFiles: 7 });
    assert.equal(third.code, 7);
    const fourth = await third.again({ site: { max_depth: 0 } });
    assert.deepEqual((parse(readFileSync(path.join(fourth.projectDir, "slurpo.yaml"), "utf8")) as { sites: { basic: unknown } }).sites.basic, {
      start_urls: ["http://basic.slurpo.test/"],
      max_depth: 0,
      per_host: { delay: "0ms" },
    });
    assert.equal(calls.length, 4);
  });

  test("a scenario's own code gets the settings of the test", async (t) => {
    const run = await mirrorScenario(t, "basic", { mirror, settings: { pages: 50_000 }, testsite: { scenarios: { probe: { description: "" } } } });
    assert.ok(run.testsite.scenarios.includes("probe"));
  });

  test("one scenario at a time in a process, because the port map is the process's", async (t) => {
    await mirrorScenario(t, "basic", { mirror });
    await assert.rejects(mirrorScenario(t, "basic", { mirror }), /still running in this process/);
  });

  test("says what is missing: the scenario's project file, the site, a valid project", async (t) => {
    await assert.rejects(mirrorScenario(t, "no-such-scenario", { mirror }), /has no testsite\/scenarios\/no-such-scenario\/project\.yaml/);
    await t.test("site", async (inner) => {
      await assert.rejects(mirrorScenario(inner, "basic", { mirror, siteName: "other" }), /has no site named "other"/);
    });
    await t.test("project", async (inner) => {
      await assert.rejects(mirrorScenario(inner, "basic", { mirror, site: { max_depht: 1 } }), /The project of scenario "basic" is not valid:\n\s+slurpo\.yaml:\d+: /);
    });
  });

  test("overlay merges maps key by key and replaces everything else", () => {
    const base = { a: 1, map: { x: 1, y: { z: 1 } }, list: [1, 2], gone: "stays" };
    assert.deepEqual(overlay(base, { a: 2, map: { y: { w: 2 } }, list: [3], more: null, skipped: undefined }), {
      a: 2,
      map: { x: 1, y: { z: 1, w: 2 } },
      list: [3],
      gone: "stays",
      more: null,
    });
    assert.deepEqual(base, { a: 1, map: { x: 1, y: { z: 1 } }, list: [1, 2], gone: "stays" }, "the base is not changed");
  });

  test("eventsOfType keeps the order and narrows the type", () => {
    const events: SlurpoEvent[] = [
      { type: "wait", host: "a.example", ms: 1, cause: "retry" },
      { type: "message", level: "info", text: "x" },
      { type: "wait", host: "b.example", ms: 2, cause: "crawl-delay" },
    ];
    assert.deepEqual(
      eventsOfType(events, "wait").map((event) => event.host),
      ["a.example", "b.example"],
    );
    assert.deepEqual(eventsOfType(events, "fetch"), []);
  });
});

describe("the scripts and settings that go with the helpers", () => {
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { scripts: Record<string, string> };

  test("npm run golden:update and npm run test:nightly load the file that switches them on", async () => {
    assert.match(manifest.scripts["golden:update"] ?? "", /--import \.\/test\/setup\.ts --import \.\/test\/helpers\/set-golden-update\.ts --test "test\/\*\*\/\*\.test\.ts"$/);
    assert.match(manifest.scripts["test:nightly"] ?? "", /--import \.\/test\/setup\.ts --import \.\/test\/helpers\/set-nightly\.ts --test "test\/\*\*\/\*\.nightly\.ts"$/);
    const show = "console.log(JSON.stringify([process.env.SLURPO_GOLDEN_UPDATE, process.env.SLURPO_TEST_NIGHTLY, process.env.SLURPO_TEST_OFFLINE]))";
    const run = async (...imports: string[]): Promise<unknown> => {
      const args = imports.flatMap((file) => ["--import", `./test/${file}`]);
      // The child must start without the two switches, also when this test runs under one of them.
      const before = [process.env.SLURPO_GOLDEN_UPDATE, process.env.SLURPO_TEST_NIGHTLY];
      delete process.env.SLURPO_GOLDEN_UPDATE;
      delete process.env.SLURPO_TEST_NIGHTLY;
      let child: ReturnType<typeof spawnNode>;
      try {
        child = spawnNode([...args, "-e", show], {}, { cwd: repoRoot });
      } finally {
        if (before[0] !== undefined) process.env.SLURPO_GOLDEN_UPDATE = before[0];
        if (before[1] !== undefined) process.env.SLURPO_TEST_NIGHTLY = before[1];
      }
      return JSON.parse((await child.ended).stdout);
    };
    assert.deepEqual(await run("setup.ts", "helpers/set-golden-update.ts"), ["1", null, "1"]);
    assert.deepEqual(await run("setup.ts", "helpers/set-nightly.ts"), [null, "1", "1"]);
    assert.deepEqual(await run("setup.ts"), [null, null, "1"]);
  });

  test("an ordinary test run is neither", () => {
    if (process.env.SLURPO_GOLDEN_UPDATE === "1" || process.env.SLURPO_TEST_NIGHTLY === "1") return; // this is one of the two
    assert.deepEqual([updatingGolden(), isNightly()], [false, false]);
  });

  test("git converts no line ending in a golden tree or in a scenario's files", (t) => {
    const paths = ["test/golden/basic/basic.slurpo.test/index.html", "test/golden/names/a/b.txt", "testsite/scenarios/encoding/files/crlf.html", "src/core/types.ts"];
    const git = spawnSync("git", ["check-attr", "text", "eol", "--", ...paths], { cwd: repoRoot, encoding: "utf8" });
    if (git.status !== 0) {
      t.skip("git is not here, or this is not a checkout");
      return;
    }
    const attributes = Object.fromEntries(git.stdout.split("\n").filter(Boolean).map((line) => {
      const [file, name, value] = line.split(": ");
      return [`${file} ${name}`, value];
    }));
    for (const file of paths.slice(0, 3)) assert.equal(attributes[`${file} text`], "unset", file);
    assert.equal(attributes["src/core/types.ts text"], "auto");
    assert.equal(attributes["src/core/types.ts eol"], "lf");
  });

  test("git ignores nothing in a golden tree or in a scenario's files, whatever a folder there is called", (t) => {
    // Each of these folder names is ignored everywhere else in the repository, and each is a name a site can have.
    const kept = [
      "test/golden/basic/basic.slurpo.test/dist/app.js",
      "test/golden/names/names.slurpo.test/node_modules/x/index.js",
      "test/golden/scope/scope.slurpo.test/mirrors/index.html",
      "test/golden/scope/scope.slurpo.test/derived/a.txt",
      "test/golden/names/names.slurpo.test/.slurpo/a.html",
      "test/golden/names/names.slurpo.test/site.local.yaml",
      "test/golden/names/names.slurpo.test/.claude/a.html",
      "testsite/scenarios/assets/files/dist/app.js",
      "testsite/scenarios/names/files/node_modules/x.js",
    ];
    const ignored = ["dist/cli/main.js", "node_modules/yaml/package.json", "mirrors/docs/index.html", ".slurpo/sites/docs/crawl.db", ".claude/worktrees/x/package.json"];
    const git = spawnSync("git", ["check-ignore", "--no-index", "--", ...kept, ...ignored], { cwd: repoRoot, encoding: "utf8" });
    if (git.error !== undefined || (git.status !== 0 && git.status !== 1)) {
      t.skip("git is not here, or this is not a checkout");
      return;
    }
    assert.deepEqual(git.stdout.split("\n").filter(Boolean), ignored);
  });
});
