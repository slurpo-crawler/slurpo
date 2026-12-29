import assert from "node:assert/strict";
import dns from "node:dns";
import net from "node:net";
import { after, before, describe, type TestContext, test } from "node:test";
import tls, { getCACertificates } from "node:tls";
import { Agent, request } from "undici";
import { createGuardedConnector, httpGet } from "../../src/core/http/client.ts";
import {
  assertHostAllowed,
  assertUrlAllowed,
  guardedLookup,
  isHostAllowedOffline,
  isLoopbackAddress,
  isTestHost,
  OfflineGuardError,
  TEST_DOMAINS,
  testCertificateAuthorities,
  testPort,
} from "../../src/core/http/guard.ts";
import { type LoggedRequest, startTestsite, TEST_CA_FILE, type Testsite } from "../../testsite/server.ts";
import { testGet } from "../helpers.ts";
import { bytesOf, failureOf, get, openClient } from "./helpers.ts";

const originals = new WeakMap<TestContext, Map<string, string | undefined>>();

/**
 * Sets environment variables for one test. `undefined` removes a variable.
 * When the test ends, each is put back to what it was before the test first
 * touched it, however often the test set it.
 */
function withEnv(t: TestContext, values: Record<string, string | undefined>): void {
  let before = originals.get(t);
  if (before === undefined) {
    const kept = new Map<string, string | undefined>();
    before = kept;
    originals.set(t, kept);
    t.after(() => {
      for (const [name, value] of kept) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });
  }
  for (const [name, value] of Object.entries(values)) {
    if (!before.has(name)) before.set(name, process.env[name]);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

/**
 * Runs `check` with SLURPO_TEST_OFFLINE set to something else, and puts "1"
 * back before it returns, whatever happens. `check` must not wait for
 * anything: the guard is never off while other code can run.
 */
function withGuardFlag(value: string | undefined, check: () => void): void {
  try {
    if (value === undefined) delete process.env.SLURPO_TEST_OFFLINE;
    else process.env.SLURPO_TEST_OFFLINE = value;
    check();
  } finally {
    process.env.SLURPO_TEST_OFFLINE = "1";
  }
}

/** The address a name resolves to under the guard, or the error. */
function lookup(hostname: string, options: unknown = {}): Promise<unknown> {
  return new Promise((resolve) => {
    guardedLookup(hostname, options, (failure, found) => resolve(failure ?? found));
  });
}

/** Hosts that are not this machine, however much they look like a test host. */
const OUTSIDE = [
  "example.com",
  "93.184.216.34",
  "192.168.1.1",
  "10.0.0.1",
  "0.0.0.0",
  "localhost.example.com",
  "slurpo.test.example.com",
  "slurpo-other.test.example.com",
  "notslurpo.test",
  "xslurpo-other.test",
  "slurpo-other.example",
  "slurpo.testing",
  "test",
  "other.test",
];

describe("offline guard", () => {
  test("the test runner switches the guard on", () => {
    assert.equal(process.env.SLURPO_TEST_OFFLINE, "1");
  });

  test("the HTTP module refuses https://example.com/", async () => {
    await assert.rejects(httpGet("https://example.com/"), (error: unknown) => {
      assert.ok(error instanceof OfflineGuardError);
      assert.equal(error.target, "example.com");
      assert.match(error.message, /SLURPO_TEST_OFFLINE=1/);
      return true;
    });
  });

  test("the HTTP module refuses addresses that are not this machine", async () => {
    for (const url of [
      "http://example.com/",
      "http://93.184.216.34/",
      "http://[2606:2800:220:1:248:1893:25c8:1946]/",
      "http://192.168.1.1/",
      "http://10.0.0.1:8080/x",
      "http://localhost.example.com/",
      "http://slurpo.test.example.com/",
      "http://notslurpo.test/",
    ]) {
      await assert.rejects(httpGet(url), OfflineGuardError, url);
    }
  });

  test("the lookup refuses a name that is not this machine, so a redirect cannot escape either", async () => {
    const error = await new Promise<Error | null>((resolve) => {
      guardedLookup("example.com", { all: true }, (failure) => resolve(failure));
    });
    assert.ok(error instanceof OfflineGuardError);
  });

  test("the lookup sends test hosts to the loopback address", async () => {
    const address = await new Promise((resolve, reject) => {
      guardedLookup("cdn.slurpo.test", {}, (failure, found) => (failure ? reject(failure) : resolve(found)));
    });
    assert.equal(address, "127.0.0.1");
  });

  test("which hosts count as this machine", () => {
    for (const host of ["127.0.0.1", "127.8.9.10", "[::1]", "::1", "localhost", "LOCALHOST", "slurpo.test", "www.slurpo.test", "a.b.slurpo.test"]) {
      assert.equal(isHostAllowedOffline(host), true, host);
    }
    for (const host of ["example.com", "128.0.0.1", "1.127.0.0", "0.0.0.0", "::", "[::2]", "slurpo.test.evil.example", "xslurpo.test"]) {
      assert.equal(isHostAllowedOffline(host), false, host);
    }
  });

  test("loopback addresses", () => {
    for (const address of ["127.0.0.1", "127.255.255.254", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) {
      assert.equal(isLoopbackAddress(address), true, address);
    }
    for (const address of ["126.0.0.1", "::ffff:8.8.8.8", "fe80::1", "localhost", ""]) {
      assert.equal(isLoopbackAddress(address), false, address);
    }
  });

  test("assertUrlAllowed passes loopback URLs", () => {
    assert.doesNotThrow(() => assertUrlAllowed("http://127.0.0.1:4700/_scenarios"));
    assert.doesNotThrow(() => assertUrlAllowed(new URL("http://basic.slurpo.test:4700/")));
    assert.throws(() => assertUrlAllowed("https://example.com/"), OfflineGuardError);
  });
});

describe("the HTTP module against the test website", () => {
  let site: Testsite;
  before(async () => {
    site = await startTestsite();
  });
  after(() => site.close());

  test("fetches from the loopback address", async () => {
    const response = await httpGet(`${site.url}/basic/`);
    assert.equal(response.status, 200);
    assert.match(response.body.toString("utf8"), /<h1>Basic scenario<\/h1>/);
  });

  test("fetches from a slurpo.test host through the test host map", async () => {
    const response = await httpGet(site.hostUrl("basic", "/css/site.css"));
    assert.equal(response.status, 200);
    assert.equal(response.headers["content-type"], "text/css; charset=utf-8");
  });
});

describe("the second test domain", () => {
  test("there are two test domains", () => {
    assert.deepEqual(TEST_DOMAINS, ["slurpo.test", "slurpo-other.test"]);
  });

  test("names at or under slurpo-other.test are test hosts", () => {
    for (const host of ["slurpo-other.test", "scope.slurpo-other.test", "cdn.scope.slurpo-other.test", "SCOPE.Slurpo-Other.TEST", "scope.slurpo-other.test."]) {
      assert.equal(isTestHost(host), true, host);
      assert.equal(isHostAllowedOffline(host), true, host);
    }
  });

  test("names that only look like it are not", () => {
    for (const host of OUTSIDE) {
      assert.equal(isTestHost(host), false, host);
      assert.equal(isHostAllowedOffline(host), false, host);
    }
  });

  test("the lookup sends them to the loopback address, whatever family is asked for", async () => {
    assert.equal(await lookup("scope.slurpo-other.test"), "127.0.0.1");
    assert.equal(await lookup("scope.slurpo-other.test", { family: 6 }), "127.0.0.1");
    assert.deepEqual(await lookup("cdn.scope.slurpo-other.test", { all: true }), [{ address: "127.0.0.1", family: 4 }]);
  });
});

describe("the test port map", () => {
  test("a test host on port 80 or 443 goes to the port of the test website", (t) => {
    withEnv(t, { SLURPO_TEST_HTTP_PORT: "51080", SLURPO_TEST_HTTPS_PORT: "51443" });
    for (const host of ["basic.slurpo.test", "www.scope.slurpo.test", "scope.slurpo-other.test", "slurpo.test", "BASIC.SLURPO.TEST"]) {
      assert.equal(testPort(host, 80), 51080, host);
      assert.equal(testPort(host, 443), 51443, host);
    }
  });

  test("any other port of a test host stays", (t) => {
    withEnv(t, { SLURPO_TEST_HTTP_PORT: "51080", SLURPO_TEST_HTTPS_PORT: "51443" });
    for (const port of [8080, 8443, 4700, 81, 444, 51080]) assert.equal(testPort("basic.slurpo.test", port), port);
  });

  test("a host that is not a test host keeps its port, so the map cannot redirect a real request", (t) => {
    withEnv(t, { SLURPO_TEST_HTTP_PORT: "51080", SLURPO_TEST_HTTPS_PORT: "51443" });
    for (const host of [...OUTSIDE, "localhost", "127.0.0.1", "::1", "[::1]"]) {
      assert.equal(testPort(host, 80), 80, host);
      assert.equal(testPort(host, 443), 443, host);
    }
  });

  test("without the variables nothing is mapped", (t) => {
    withEnv(t, { SLURPO_TEST_HTTP_PORT: undefined, SLURPO_TEST_HTTPS_PORT: undefined });
    assert.equal(testPort("basic.slurpo.test", 80), 80);
    assert.equal(testPort("basic.slurpo.test", 443), 443);
  });

  test("each variable maps its own port only", (t) => {
    withEnv(t, { SLURPO_TEST_HTTP_PORT: "51080", SLURPO_TEST_HTTPS_PORT: undefined });
    assert.equal(testPort("basic.slurpo.test", 80), 51080);
    assert.equal(testPort("basic.slurpo.test", 443), 443);
  });

  test("a value that is not a port is ignored", (t) => {
    for (const value of ["", "0", "65536", "99999", "-1", "80a", "8 0", "0x50", "1e3", "080", "example.com", "127.0.0.1:80"]) {
      withEnv(t, { SLURPO_TEST_HTTP_PORT: value, SLURPO_TEST_HTTPS_PORT: value });
      assert.equal(testPort("basic.slurpo.test", 80), 80, JSON.stringify(value));
      assert.equal(testPort("basic.slurpo.test", 443), 443, JSON.stringify(value));
    }
    withEnv(t, { SLURPO_TEST_HTTP_PORT: "65535" });
    assert.equal(testPort("basic.slurpo.test", 80), 65535);
  });

  test("without SLURPO_TEST_OFFLINE=1 the map and the authority are ignored", (t) => {
    withEnv(t, { SLURPO_TEST_HTTP_PORT: "51080", SLURPO_TEST_HTTPS_PORT: "51443", SLURPO_TEST_CA: TEST_CA_FILE });
    for (const value of [undefined, "", "0", "true", "yes"]) {
      withGuardFlag(value, () => {
        assert.equal(testPort("basic.slurpo.test", 80), 80, String(value));
        assert.equal(testPort("basic.slurpo.test", 443), 443, String(value));
        assert.equal(testCertificateAuthorities(), undefined, String(value));
      });
    }
    assert.equal(process.env.SLURPO_TEST_OFFLINE, "1");
    assert.equal(testPort("basic.slurpo.test", 80), 51080);
  });
});

describe("the test certificate authority", () => {
  test("without SLURPO_TEST_CA the answer is Node's defaults", (t) => {
    withEnv(t, { SLURPO_TEST_CA: undefined });
    assert.equal(testCertificateAuthorities(), undefined);
    withEnv(t, { SLURPO_TEST_CA: "" });
    assert.equal(testCertificateAuthorities(), undefined);
  });

  test("with it, the file's authority is trusted as well as Node's defaults", (t) => {
    withEnv(t, { SLURPO_TEST_CA: TEST_CA_FILE });
    const authorities = testCertificateAuthorities();
    assert.ok(authorities !== undefined);
    const defaults = getCACertificates("default");
    assert.equal(authorities.length, defaults.length + 1);
    assert.deepEqual(authorities.slice(0, -1), defaults);
    assert.match(authorities.at(-1) as string, /^-----BEGIN CERTIFICATE-----/);
  });

  test("a file that cannot be read is an error, not a silent return to the defaults", (t) => {
    withEnv(t, { SLURPO_TEST_CA: `${TEST_CA_FILE}.missing` });
    assert.throws(() => testCertificateAuthorities(), /ENOENT/);
  });
});

describe("with the port map and the authority set, the guard refuses as before", () => {
  let site: Testsite;
  before(async () => {
    site = await startTestsite();
    Object.assign(process.env, site.env);
  });
  after(async () => {
    for (const name of Object.keys(site.env)) delete process.env[name];
    await site.close();
  });

  test("no request leaves this machine, by either HTTP helper", async () => {
    for (const host of OUTSIDE) {
      for (const url of [`http://${host}/`, `https://${host}/`, `http://${host}:${site.port}/`, `https://${host}:${site.httpsPort}/x`]) {
        await assert.rejects(httpGet(url), OfflineGuardError, url);
        await assert.rejects(testGet(url), OfflineGuardError, url);
      }
    }
    assert.equal(site.log.length, 0, "and none was sent to the test website in its place");
  });

  test("assertHostAllowed refuses a host that is not this machine, also one written as an address", () => {
    for (const host of [...OUTSIDE, "192.0.2.1", "2001:db8::1", "[2001:db8::1]", "::ffff:8.8.8.8", "::", ""]) {
      assert.throws(() => assertHostAllowed(host), OfflineGuardError, host);
    }
    for (const host of ["127.0.0.1", "::1", "[::1]", "localhost", "basic.slurpo.test", "www.scope.slurpo-other.test"]) {
      assert.doesNotThrow(() => assertHostAllowed(host), host);
    }
  });

  test("the lookup refuses every name and address that is not this machine", async () => {
    for (const host of [...OUTSIDE, "2606:2800:220:1:248:1893:25c8:1946", "::ffff:8.8.8.8", "::"]) {
      for (const options of [{}, { all: true }, { family: 4 }, { family: 6 }]) {
        assert.ok((await lookup(host, options)) instanceof OfflineGuardError, `${host} ${JSON.stringify(options)}`);
      }
    }
  });

  test("a test host resolves to 127.0.0.1 and nowhere else", async () => {
    for (const host of ["basic.slurpo.test", "www.scope.slurpo.test", "scope.slurpo-other.test", "localhost"]) {
      assert.equal(await lookup(host), "127.0.0.1", host);
      assert.deepEqual(await lookup(host, { all: true }), [{ address: "127.0.0.1", family: 4 }], host);
    }
  });
});

/** An undici agent with the connector of the client and nothing else of it: without the check of the URL that comes first there. */
function guardedAgent(): Agent {
  return new Agent({ allowH2: false, pipelining: 1, connect: createGuardedConnector().connect });
}

/** URLs of hosts that are not this machine: names, addresses in every spelling, and names that only look like a test host. */
const OUTSIDE_URLS = [
  ...OUTSIDE.flatMap((host) => [`http://${host}/`, `https://${host}/x`, `http://${host}:8080/`]),
  "http://192.0.2.1/",
  "https://192.0.2.1:443/",
  "https://[2001:db8::1]/",
  "http://[2001:db8::1]:8080/",
  "http://[::ffff:8.8.8.8]/",
  "http://[::]/",
  // Other spellings of 192.0.2.1 and 8.8.8.8, which the URL parser turns into dotted form.
  "http://3221225985/",
  "http://0x8.0x8.0x8.0x8/",
];

describe("the HTTP client under the guard", () => {
  let site: Testsite;
  before(async () => {
    site = await startTestsite();
    Object.assign(process.env, site.env);
  });
  after(async () => {
    for (const name of Object.keys(site.env)) delete process.env[name];
    await site.close();
  });

  /** Counts every connection and every lookup that Node is asked for, and lets none of them happen. */
  const watchNetwork = (t: TestContext): (() => number) => {
    const forbidden = (): never => {
      throw new Error("The network was used.");
    };
    const mocks = [
      t.mock.method(net, "connect", forbidden),
      t.mock.method(net.Socket.prototype, "connect", forbidden),
      t.mock.method(tls, "connect", forbidden),
      t.mock.method(dns, "lookup", forbidden),
    ];
    return () => mocks.reduce((sum, mock) => sum + mock.mock.callCount(), 0);
  };

  test("refuses every host that is not this machine, and opens no connection and asks no name server for it", async (t) => {
    const client = openClient(t);
    const used = watchNetwork(t);
    for (const url of OUTSIDE_URLS) {
      const error = await failureOf(client.request(get(url)));
      assert.ok(error instanceof OfflineGuardError, `${url}: ${String(error)}`);
      // With the port, so it is the check of the URL that spoke, before undici was asked at all.
      assert.equal(error.target, new URL(url).host);
    }
    assert.equal(used(), 0);
    assert.equal(site.log.length, 0, "and none was sent to the test website in its place");
  });

  test("the connector refuses them by itself, without the check of the URL", async (t) => {
    const agent = guardedAgent();
    t.after(() => agent.destroy());
    const used = watchNetwork(t);
    for (const url of OUTSIDE_URLS) {
      const error = await failureOf(request(url, { dispatcher: agent }));
      assert.ok(error instanceof OfflineGuardError, `${url}: ${String(error)}`);
    }
    assert.equal(used(), 0);
  });

  test("a redirect to another machine is not followed, and its target is refused when it is asked for", async (t) => {
    const targets = ["http://192.0.2.1/", "https://example.com/", "//[2001:db8::1]/x"];
    const redirects = await startTestsite({
      scenarios: {
        probe: {
          description: "",
          handle: (_, response, { path }) => {
            response.writeHead(302, { location: targets[Number(path.slice(1))] as string, "content-length": 0 }).end();
            return true;
          },
        },
      },
    });
    t.after(() => redirects.close());
    const client = openClient(t);
    for (const [i, target] of targets.entries()) {
      const url = redirects.hostUrl("probe", `/${i}`);
      const answer = await client.request(get(url));
      assert.deepEqual([answer.status, answer.header("location")], [302, target]);
      answer.cancel();
      assert.ok((await failureOf(client.request(get(new URL(target, url).href)))) instanceof OfflineGuardError, target);
    }
    assert.equal(redirects.log.length, targets.length);
  });

  test("the guard is asked for every request, not once for a client", async (t) => {
    const client = openClient(t);
    for (let i = 0; i < 3; i++) {
      assert.equal((await bytesOf(await client.request(get("http://http.slurpo.test/status/200")))).toString(), "status 200");
      assert.ok((await failureOf(client.request(get("http://example.com/")))) instanceof OfflineGuardError);
    }
  });
});

describe("through the test maps to the test website", () => {
  let site: Testsite;
  before(async () => {
    site = await startTestsite();
    Object.assign(process.env, site.env);
  });
  after(async () => {
    for (const name of Object.keys(site.env)) delete process.env[name];
    await site.close();
  });
  const last = (): LoggedRequest => site.log.at(-1) as LoggedRequest;

  test("http://basic.slurpo.test/ needs no port, and the server sees the host name without one", async () => {
    const response = await testGet("http://basic.slurpo.test/");
    assert.equal(response.status, 200);
    assert.match(response.body.toString("utf8"), /<h1>Basic scenario<\/h1>/);
    assert.deepEqual([last().host, last().scheme, last().scenario], ["basic.slurpo.test", "http", "basic"]);
  });

  test("https://basic.slurpo.test/ is answered with a certificate the test authority signed", async () => {
    const response = await testGet("https://basic.slurpo.test/css/site.css");
    assert.equal(response.status, 200);
    assert.equal(response.headers["content-type"], "text/css; charset=utf-8");
    assert.deepEqual([last().host, last().scheme, last().url], ["basic.slurpo.test", "https", "/css/site.css"]);
  });

  test("the certificate covers more hosts of a scenario and the second domain", async () => {
    for (const host of ["www.scope.slurpo.test", "cdn.assets.slurpo.test", "scope.slurpo-other.test", "www.scope.slurpo-other.test", "slurpo.test"]) {
      const response = await testGet(`https://${host}/_scenarios?format=json`);
      assert.equal(response.status, 200, host);
    }
  });

  test("without SLURPO_TEST_CA the certificate is not trusted", async (t) => {
    withEnv(t, { SLURPO_TEST_CA: undefined });
    await assert.rejects(testGet("https://basic.slurpo.test/"), (error: NodeJS.ErrnoException) => {
      assert.match(String(error.code), /^(SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)$/);
      return true;
    });
  });

  test("a name outside the certificate is refused, so the name is really checked", async () => {
    // Two labels under a scenario: no wildcard of the certificate covers them.
    await assert.rejects(testGet("https://a.b.basic.slurpo.test/"), (error: NodeJS.ErrnoException) => {
      assert.equal(error.code, "ERR_TLS_CERT_ALTNAME_INVALID");
      return true;
    });
  });

  test("the connector of the client reaches it over both schemes", async (t) => {
    const agent = guardedAgent();
    t.after(() => agent.close());
    for (const url of ["http://basic.slurpo.test/about.html", "https://basic.slurpo.test/about.html", "https://www.scope.slurpo-other.test/_scenarios"]) {
      const target = new URL(url);
      const before = site.log.length;
      const response = await request(url, { dispatcher: agent });
      assert.equal(response.statusCode, 200, url);
      await response.body.dump();
      if (target.pathname === "/_scenarios") continue; // service pages are not logged
      assert.equal(site.log.length, before + 1);
      assert.deepEqual([last().host, last().scheme], [target.host, target.protocol.slice(0, -1)], url);
    }
  });

  test("the port in a URL is used as written when it is not 80 or 443", async () => {
    const response = await testGet(`http://basic.slurpo.test:${site.port}/about.html`);
    assert.equal(response.status, 200);
    assert.equal(last().host, `basic.slurpo.test:${site.port}`);
  });
});
