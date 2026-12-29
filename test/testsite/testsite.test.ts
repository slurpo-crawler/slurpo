import assert from "node:assert/strict";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { httpGet } from "../../src/core/http/client.ts";
import {
  hostNameOf,
  type LoggedRequest,
  type ScenarioContext,
  type ScenarioModule,
  scenarioOfHost,
  startTestsite,
  TEST_CA_FILE,
  type Testsite,
} from "../../testsite/server.ts";
import { TLS_DOMAINS, TLS_SCENARIOS, tlsNames } from "../../testsite/tls/names.ts";
import { repoRoot, testGet } from "../helpers.ts";

describe("test website", () => {
  let site: Testsite;
  before(async () => {
    site = await startTestsite();
  });
  after(() => site.close());

  const text = async (url: string): Promise<string> => (await httpGet(url)).body.toString("utf8");

  test("listens on the loopback address only", () => {
    assert.match(site.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  });

  test("/_scenarios lists basic", async () => {
    const page = await text(`${site.url}/_scenarios`);
    assert.match(page, /<a href="\/basic\/">basic<\/a>/);
    const list = JSON.parse(await text(`${site.url}/_scenarios?format=json`)) as { name: string; description: string }[];
    assert.deepEqual(
      list.find((entry) => entry.name === "basic"),
      { name: "basic", description: "A few linked pages with an image and a stylesheet" },
    );
  });

  test("serves a scenario under its path, with the right media types", async () => {
    const home = await httpGet(`${site.url}/basic/`);
    assert.equal(home.status, 200);
    assert.equal(home.headers["content-type"], "text/html; charset=utf-8");

    const image = await httpGet(`${site.url}/basic/images/logo.png`);
    assert.equal(image.headers["content-type"], "image/png");
    assert.deepEqual([...image.body.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

    const css = await httpGet(`${site.url}/basic/css/site.css`);
    assert.equal(css.headers["content-type"], "text/css; charset=utf-8");
  });

  test("serves the same scenario at the root of its own host", async () => {
    const byPath = await text(`${site.url}/basic/guide/part-2.html`);
    const byHost = await text(site.hostUrl("basic", "/guide/part-2.html"));
    assert.equal(byHost, byPath);
  });

  test("every local link of the basic scenario resolves", async () => {
    const seen = new Set<string>();
    const queue = [site.hostUrl("basic", "/")];
    while (queue.length > 0) {
      const url = queue.pop() as string;
      if (seen.has(url)) continue;
      seen.add(url);
      const response = await httpGet(url);
      assert.equal(response.status, 200, url);
      if (!String(response.headers["content-type"]).startsWith("text/html")) continue;
      for (const match of response.body.toString("utf8").matchAll(/(?:href|src)="([^"]+)"/g)) {
        queue.push(new URL(match[1] as string, url).href);
      }
    }
    assert.deepEqual(
      [...seen].map((url) => new URL(url).pathname).sort(),
      ["/", "/about.html", "/css/site.css", "/guide/", "/guide/part-2.html", "/images/logo.png", "/index.html"],
    );
  });

  test("redirects a folder to its address with a slash", async () => {
    const response = await httpGet(site.hostUrl("basic", "/guide"));
    assert.equal(response.status, 301);
    assert.equal(response.headers.location, "guide/");
  });

  test("answers 404 for what is not there, and never serves files outside a scenario", async () => {
    assert.equal((await httpGet(`${site.url}/basic/missing.html`)).status, 404);
    assert.equal((await httpGet(`${site.url}/no-such-scenario/`)).status, 404);
    assert.equal((await httpGet(`${site.url}/basic/..%2Fscenario.ts`)).status, 404);
    assert.equal((await httpGet(`${site.url}/basic/%2e%2e/%2e%2e/server.ts`)).status, 404);
  });

  test("/_log records requests to scenarios, and DELETE clears it", async () => {
    await httpGet(`${site.url}/_log`, {}); // not logged itself
    const before = site.log.length;
    await httpGet(site.hostUrl("basic", "/about.html?x=1"), { headers: { "user-agent": "Slurpo-test/1" } });
    const log = JSON.parse(await text(`${site.url}/_log`)) as LoggedRequest[];
    assert.equal(log.length, before + 1);
    const last = log[log.length - 1] as LoggedRequest;
    assert.equal(last.method, "GET");
    assert.equal(last.scenario, "basic");
    assert.equal(last.url, "/about.html?x=1");
    assert.equal(last.status, 200);
    assert.equal(last.headers["user-agent"], "Slurpo-test/1");
    assert.equal(last.host, `basic.slurpo.test:${site.port}`);

    const cleared = await new Promise<number>((resolve, reject) => {
      const request = new URL(`${site.url}/_log`);
      import("node:http").then(({ request: send }) => {
        send(request, { method: "DELETE" }, (response) => {
          response.resume();
          response.on("end", () => resolve(site.log.length));
        })
          .on("error", reject)
          .end();
      }, reject);
    });
    assert.equal(cleared, 0);
  });
});

/** A scenario that answers with what it was told about the request. */
const echo: ScenarioModule = {
  description: "Says what the scenario sees",
  handle(_request, response, context) {
    if (context.path === "/hang") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.write("the rest never comes");
      return true;
    }
    if (context.path !== "/seen") return false;
    const count = ((context.state.get("count") as number | undefined) ?? 0) + 1;
    context.state.set("count", count);
    const seen: Omit<ScenarioContext, "query" | "state"> & { query: string; count: number } = {
      scenario: context.scenario,
      path: context.path,
      query: context.query.toString(),
      host: context.host,
      scheme: context.scheme,
      settings: context.settings,
      count,
    };
    const body = JSON.stringify(seen);
    response.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
    response.end(body);
    return true;
  },
};

describe("test website: host names, TLS and what a scenario sees", () => {
  let site: Testsite;
  before(async () => {
    // `scope` is in the certificate with its own wildcard, so it can have more hosts over https.
    site = await startTestsite({ scenarios: { scope: echo, probe: echo }, settings: { scope: { pages: 3 } } });
    Object.assign(process.env, site.env);
  });
  after(async () => {
    for (const name of Object.keys(site.env)) delete process.env[name];
    await site.close();
  });

  const seen = async (url: string): Promise<Record<string, unknown>> => {
    const response = await testGet(url);
    assert.equal(response.status, 200, url);
    return JSON.parse(response.body.toString("utf8")) as Record<string, unknown>;
  };

  test("listens twice, on the loopback address only, and says how to reach it", () => {
    assert.notEqual(site.port, site.httpsPort);
    assert.deepEqual(site.env, {
      SLURPO_TEST_HTTP_PORT: String(site.port),
      SLURPO_TEST_HTTPS_PORT: String(site.httpsPort),
      SLURPO_TEST_CA: TEST_CA_FILE,
    });
    assert.deepEqual(Object.keys(site.env).sort(), ["SLURPO_TEST_CA", "SLURPO_TEST_HTTPS_PORT", "SLURPO_TEST_HTTP_PORT"]);
  });

  test("which scenario a host name belongs to", () => {
    const rows: [string, string | null][] = [
      ["basic.slurpo.test", "basic"],
      ["www.scope.slurpo.test", "scope"],
      ["a.b.scope.slurpo.test", "scope"],
      ["scope.slurpo-other.test", "scope"],
      ["cdn.scope.slurpo-other.test", "scope"],
      ["slurpo.test", null],
      ["slurpo-other.test", null],
      ["127.0.0.1", null],
      ["localhost", null],
      ["scope.example.com", null],
      ["scopeslurpo.test", null],
    ];
    for (const [host, scenario] of rows) assert.equal(scenarioOfHost(host), scenario, host);
    assert.equal(hostNameOf("Basic.Slurpo.Test:4700"), "basic.slurpo.test");
    assert.equal(hostNameOf("basic.slurpo.test."), "basic.slurpo.test");
    assert.equal(hostNameOf("[::1]:4700"), "[::1]");
    assert.equal(hostNameOf(""), "");
  });

  test("a scenario is told the host and the scheme, on every host of both domains", async () => {
    for (const scheme of ["http", "https"]) {
      for (const host of ["scope.slurpo.test", "www.scope.slurpo.test", "scope.slurpo-other.test", "cdn.scope.slurpo-other.test"]) {
        const told = await seen(`${scheme}://${host}/seen?x=1`);
        assert.deepEqual(
          { scenario: told.scenario, path: told.path, query: told.query, host: told.host, scheme: told.scheme },
          { scenario: "scope", path: "/seen", query: "x=1", host, scheme },
        );
      }
    }
  });

  test("the host is in lower case and without a port, also when the URL has the real port", async () => {
    const told = await seen(`http://WWW.Scope.Slurpo.Test:${site.port}/seen`);
    assert.equal(told.host, "www.scope.slurpo.test");
    assert.equal(site.log.at(-1)?.host, `www.scope.slurpo.test:${site.port}`);
  });

  test("a scenario gets its settings, and one without any gets an empty object", async () => {
    assert.deepEqual((await seen("http://scope.slurpo.test/seen")).settings, { pages: 3 });
    assert.deepEqual((await seen("http://probe.slurpo.test/seen")).settings, {});
  });

  test("a scenario's state is its own, and a new test website starts from nothing", async () => {
    const first = (await seen("http://probe.slurpo.test/seen")).count as number;
    assert.equal((await seen("http://probe.slurpo.test/seen")).count, first + 1);

    const other = await startTestsite({ scenarios: { probe: echo } });
    try {
      const response = await httpGet(other.hostUrl("probe", "/seen"));
      assert.equal((JSON.parse(response.body.toString("utf8")) as { count: number }).count, 1);
    } finally {
      await other.close();
    }
    assert.equal((await seen("http://probe.slurpo.test/seen")).count, first + 2);
  });

  test("a scenario given to one website is not a folder, and takes the place of a folder of its name", async () => {
    assert.ok(site.scenarios.includes("probe") && site.scenarios.includes("scope") && site.scenarios.includes("basic"));
    assert.equal((await testGet("http://probe.slurpo.test/missing.html")).status, 404);
    await assert.rejects(startTestsite({ scenarios: { "Bad_Name": echo } }), /Not a scenario name/);
  });

  test("service pages answer on every host and are not logged", async () => {
    const before = site.log.length;
    for (const url of ["http://basic.slurpo.test/_scenarios", "https://basic.slurpo.test/_log", "http://slurpo.test/", "https://slurpo-other.test/_scenarios?format=json"]) {
      assert.equal((await testGet(url)).status, 200, url);
    }
    assert.equal(site.log.length, before);
  });

  test("an unknown scenario under a test domain is 404, not the list", async () => {
    assert.equal((await testGet("http://no-such-scenario.slurpo.test/")).status, 404);
    assert.equal(site.log.at(-1)?.scenario, null);
  });

  test("the log says the scheme, the connection and when each request started and ended", async () => {
    const first = site.log.length;
    const kept = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const secure = new https.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      await testGet("http://basic.slurpo.test/", { agent: kept });
      await testGet("http://basic.slurpo.test/about.html", { agent: kept });
      await testGet("https://basic.slurpo.test/", { agent: secure });
      await testGet("https://basic.slurpo.test/about.html", { agent: secure });
      await testGet("http://basic.slurpo.test/guide/"); // a connection of its own
    } finally {
      kept.destroy();
      secure.destroy();
    }
    const entries = site.log.slice(first);
    assert.deepEqual(
      entries.map((entry) => [entry.scheme, entry.url, entry.status]),
      [
        ["http", "/", 200],
        ["http", "/about.html", 200],
        ["https", "/", 200],
        ["https", "/about.html", 200],
        ["http", "/guide/", 200],
      ],
    );
    const [a, b, c, d, e] = entries.map((entry) => entry.connection) as [number, number, number, number, number];
    assert.equal(a, b, "two requests on one kept connection share its number");
    assert.equal(c, d);
    assert.equal(new Set([a, c, e]).size, 3, "each socket has its own number");
    assert.ok([a, c, e].every((n) => Number.isInteger(n) && n >= 1));

    let previous = 0;
    for (const entry of entries) {
      assert.ok(entry.started >= previous, "requests are logged in the order they started");
      assert.ok(entry.ended !== null && entry.ended >= entry.started, "a response ends after its request started");
      assert.equal(entry.time, Math.round(entry.started));
      previous = entry.started;
    }
    assert.deepEqual(
      entries.map((entry) => entry.n),
      entries.map((_, index) => first + index + 1),
    );
  });

  test("a response that the client gives up on still gets an end time, and keeps the status 0", async () => {
    await new Promise<void>((resolve, reject) => {
      const request = http.get(`${site.url}/probe/hang`, (response) => {
        response.once("data", () => request.destroy());
        response.on("error", () => {});
      });
      request.on("error", () => {});
      request.on("close", () => resolve());
      setTimeout(() => reject(new Error("the request did not close")), 5000).unref();
    });
    const entry = site.log.at(-1) as LoggedRequest;
    assert.equal(entry.url, "/hang");
    for (let tries = 0; entry.ended === null && tries < 100; tries += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(entry.ended !== null && entry.ended >= entry.started);
    assert.equal(entry.status, 0);
  });

  test("/_log gives the same entries as JSON", async () => {
    const log = JSON.parse((await testGet("http://basic.slurpo.test/_log")).body.toString("utf8")) as LoggedRequest[];
    assert.deepEqual(log, JSON.parse(JSON.stringify(site.log)));
    assert.deepEqual(Object.keys(log[0] as LoggedRequest).sort(), [
      "connection",
      "ended",
      "headers",
      "host",
      "method",
      "n",
      "scenario",
      "scheme",
      "started",
      "status",
      "time",
      "url",
    ]);
  });
});

describe("the test certificate", () => {
  const tlsDir = path.join(repoRoot, "testsite", "tls");
  const authority = new X509Certificate(readFileSync(path.join(tlsDir, "ca.pem")));
  const certificate = new X509Certificate(readFileSync(path.join(tlsDir, "cert.pem")));

  test("holds exactly the names of testsite/tls/names.ts", () => {
    const names = (certificate.subjectAltName ?? "").split(", ").map((name) => name.replace(/^DNS:/, ""));
    assert.deepEqual(names, tlsNames(), "Run `node scripts/make-test-certificate.ts` after changing testsite/tls/names.ts.");
    assert.deepEqual(TLS_DOMAINS, ["slurpo.test", "slurpo-other.test"]);
  });

  test("covers every scenario folder with a wildcard of its own", () => {
    const folders = readdirSync(path.join(repoRoot, "testsite", "scenarios"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    for (const folder of folders) {
      assert.ok(
        TLS_SCENARIOS.includes(folder),
        `The scenario "${folder}" is not in testsite/tls/names.ts. Add it there and run \`node scripts/make-test-certificate.ts\`.`,
      );
    }
  });

  test("is signed by the committed authority, and its key is the committed key", () => {
    assert.equal(certificate.checkIssued(authority), true);
    assert.equal(certificate.verify(authority.publicKey), true);
    assert.equal(authority.ca, true);
    assert.equal(certificate.ca, false);
    assert.equal(certificate.checkPrivateKey(createPrivateKey(readFileSync(path.join(tlsDir, "cert-key.pem")))), true);
    assert.equal(authority.checkPrivateKey(createPrivateKey(readFileSync(path.join(tlsDir, "ca-key.pem")))), true);
  });

  test("does not expire while the tests are in use, and is valid on a machine whose clock is behind", () => {
    for (const each of [authority, certificate]) {
      assert.equal(each.validFromDate.toISOString(), "2025-01-01T00:00:00.000Z");
      assert.equal(each.validToDate.toISOString(), "2125-01-01T00:00:00.000Z");
      assert.deepEqual([each.publicKey.asymmetricKeyType, each.publicKey.asymmetricKeyDetails?.namedCurve], ["ec", "prime256v1"]);
    }
  });

  test("the authority can sign for the two test domains only", () => {
    assert.match(certificate.checkHost("www.scope.slurpo.test") ?? "", /\*\.scope\.slurpo\.test/);
    assert.equal(certificate.checkHost("example.com"), undefined);
    // Node has no reader for the name constraint, so look for it in the bytes:
    // the extension 2.5.29.30, marked critical, with the two domains and nothing else.
    const der = authority.raw;
    const at = der.indexOf(Buffer.from([0x06, 0x03, 0x55, 0x1d, 0x1e, 0x01, 0x01, 0xff]));
    assert.notEqual(at, -1, "the authority has a critical name constraint");
    // Its value is an OCTET STRING (tag 4, then a length); a DNS name in it is tag 0x82, a length, the name.
    assert.equal(der[at + 8], 0x04);
    const value = der.subarray(at + 10, at + 10 + (der[at + 9] as number));
    const names: string[] = [];
    for (let i = 0; i < value.length - 1; i += 1) {
      if (value[i] !== 0x82) continue;
      const length = value[i + 1] as number;
      names.push(value.subarray(i + 2, i + 2 + length).toString("latin1"));
      i += 1 + length;
    }
    assert.deepEqual(names, ["slurpo.test", "slurpo-other.test"]);
  });
});
