// The HTTP client against the `http` scenario of the test website
// (docs/spec/engine.md, section 4.1). The offline guard is tested in
// guard.test.ts, and that nothing stays open in exit.test.ts.

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { readFileSync } from "node:fs";
import http2 from "node:http2";
import net, { type AddressInfo, type Socket } from "node:net";
import path from "node:path";
import { after, before, describe, type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { type HttpAnswer, HttpError } from "../../src/core/http/api.ts";
import { httpGet, toHttpError } from "../../src/core/http/client.ts";
import { normalise, readLocation } from "../../src/core/urls/normalise.ts";
import { ENCODING_TEXT, LOCATIONS } from "../../testsite/scenarios/http/scenario.ts";
import { type LoggedRequest, startTestsite, type Testsite } from "../../testsite/server.ts";
import { repoRoot } from "../helpers.ts";
import { bytesOf, failureOf, get, httpErrorOf, openClient, until } from "./helpers.ts";

const BASE = "http://http.slurpo.test";
const MIB = 1024 * 1024;

let site: Testsite;
/** What `/large` has handed to the system so far. */
let sent = 0;
before(async () => {
  site = await startTestsite({
    settings: {
      http: {
        onSent: (bytes: number) => {
          sent = bytes;
        },
      },
    },
  });
  Object.assign(process.env, site.env);
});
after(async () => {
  for (const name of Object.keys(site.env)) delete process.env[name];
  await site.close();
});

const last = (): LoggedRequest => site.log.at(-1) as LoggedRequest;
const text = async (answer: HttpAnswer): Promise<string> => (await bytesOf(answer)).toString("utf8");

/** A TCP server on the loopback address that hands each connection to `onConnection`. */
async function tcpServer(t: TestContext, onConnection: (socket: Socket) => void): Promise<{ port: number; sockets: Socket[] }> {
  const sockets: Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on("error", () => {});
    // A socket that nobody reads does not notice that the other side has closed.
    socket.resume();
    onConnection(socket);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  return { port: (server.address() as AddressInfo).port, sockets };
}

/** A port of this machine that nothing listens on. */
async function closedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe("one request", () => {
  test("gives the status, the headers and the body, over both schemes", async (t) => {
    const client = openClient(t);
    for (const scheme of ["http", "https"]) {
      const answer = await client.request(get(`${scheme}://http.slurpo.test/encoding/none`));
      assert.equal(answer.status, 200);
      assert.equal(answer.header("content-type"), "text/plain; charset=utf-8");
      assert.equal(answer.header("x-robots-tag"), null);
      assert.deepEqual(answer.headerAll("set-cookie"), []);
      assert.equal(await text(answer), ENCODING_TEXT);
      assert.equal(last().scheme, scheme);
    }
  });

  test("sends the given headers, Host and Connection, and nothing else", async (t) => {
    const client = openClient(t);
    const answer = await client.request(get(`${BASE}/headers`, { headers: { "User-Agent": "Slurpo/0.1", Accept: "*/*", "X-Cafe": "caf\u00e9" } }));
    const lines = JSON.parse(await text(answer)) as string[];
    const pairs = Object.fromEntries(Array.from({ length: lines.length / 2 }, (_, i) => [lines[2 * i]?.toLowerCase(), lines[2 * i + 1]]));
    assert.deepEqual(pairs, { host: "http.slurpo.test", connection: "keep-alive", "user-agent": "Slurpo/0.1", accept: "*/*", "x-cafe": "caf\u00e9" });
  });

  test("a header given in two letter cases is sent once, with the later value", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/headers`, { headers: { Accept: "*/*", accept: "text/html" } }));
    const lines = JSON.parse(await text(answer)) as string[];
    assert.deepEqual(lines.filter((_, i) => lines[i - 1]?.toLowerCase() === "accept"), ["text/html"]);
  });

  test("a header that comes several times: the first value, and every line", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/cookies`));
    assert.equal(answer.header("set-cookie"), "a=1; Path=/");
    assert.deepEqual(answer.headerAll("set-cookie"), ["a=1; Path=/", "b=2; Path=/; Expires=Wed, 01 Jan 2098 00:00:00 GMT"]);
    assert.deepEqual(answer.headerAll("x-robots-tag"), ["noindex", "slurpo: nofollow"]);
    answer.cancel();
  });

  test("the URL goes to the server exactly as it is normalised", async (t) => {
    const client = openClient(t);
    for (const target of ["/a%2Fb/%C3%A9%5E|x?q=%27%22&&=%23", "/a//b/;p'", "/%25zz?a=[1]{2}`", "/a/%7B..x/%5C"]) {
      assert.deepEqual(normalise(`${BASE}${target}`), { url: `${BASE}${target}` });
      const answer = await client.request(get(`${BASE}${target}`));
      answer.cancel();
      assert.equal(last().url, target);
    }
  });

  test("a redirect is an answer and is never followed", async (t) => {
    const client = openClient(t);
    const asked = site.log.length;
    const answer = await client.request(get(`${BASE}/location/relative`));
    assert.deepEqual([answer.status, answer.header("location")], [302, "../a/b?c=d"]);
    answer.cancel();
    await delay(20);
    assert.equal(site.log.length, asked + 1);
  });

  test("an error status is an answer too, and so is one after a 103", async (t) => {
    const client = openClient(t);
    for (const status of [204, 401, 404, 429, 500, 503]) {
      const answer = await client.request(get(`${BASE}/status/${status}`));
      assert.equal(answer.status, status);
      assert.equal(await text(answer), status === 204 ? "" : `status ${status}`);
    }
    const hinted = await client.request(get(`${BASE}/raw/early-hints`));
    assert.deepEqual([hinted.status, hinted.header("link"), await text(hinted)], [200, null, "after the hints"]);
  });

  test("proxies of the environment are not used", async (t) => {
    const proxy = await tcpServer(t, (socket) => socket.end("HTTP/1.1 502 Bad Gateway\r\ncontent-length: 0\r\n\r\n"));
    const names = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY"];
    const kept = names.map((name) => process.env[name]);
    try {
      for (const name of names) process.env[name] = `http://127.0.0.1:${proxy.port}`;
      const answer = await openClient(t).request(get(`${BASE}/status/200`));
      assert.equal(await text(answer), "status 200");
      assert.equal(proxy.sockets.length, 0);
    } finally {
      names.forEach((name, i) => {
        if (kept[i] === undefined) delete process.env[name];
        else process.env[name] = kept[i];
      });
    }
  });

  test("without the test switch a name is looked up, and every address it has is tried", async (t) => {
    // `localhost` never leaves this machine. The website listens on 127.0.0.1 only, and the name may give ::1 first.
    const client = openClient(t);
    try {
      delete process.env.SLURPO_TEST_OFFLINE;
      const answer = await client.request(get(`http://localhost:${site.port}/http/status/200`));
      assert.equal(await text(answer), "status 200");
    } finally {
      process.env.SLURPO_TEST_OFFLINE = "1";
    }
  });

  test("HTTP/2 is not offered, also to a server that prefers it", async (t) => {
    const tls = path.join(repoRoot, "testsite", "tls");
    const seen: string[] = [];
    const server = http2.createSecureServer(
      { key: readFileSync(path.join(tls, "cert-key.pem")), cert: readFileSync(path.join(tls, "cert.pem")), allowHTTP1: true },
      (request, response) => {
        seen.push(`${request.httpVersion} ${(request.socket as { alpnProtocol?: unknown }).alpnProtocol}`);
        response.end("ok");
      },
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const client = openClient(t);
    // After the client is closed: the server waits for its connections to end.
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const answer = await client.request(get(`https://http.slurpo.test:${(server.address() as AddressInfo).port}/`));
    assert.equal(await text(answer), "ok");
    assert.deepEqual(seen, ["1.1 http/1.1"]);
  });
});

describe("connections", () => {
  test("one connection carries one request at a time, and is used again", async (t) => {
    const client = openClient(t, 1);
    const from = site.log.length;
    await Promise.all(Array.from({ length: 4 }, async (_, i) => bytesOf(await client.request(get(`${BASE}/slow/steady?pieces=3&gap=5&n=${i}`)))));
    const entries = site.log.slice(from);
    assert.equal(entries.length, 4);
    assert.equal(new Set(entries.map((entry) => entry.connection)).size, 1);
    for (let i = 1; i < entries.length; i++) {
      assert.ok((entries[i] as LoggedRequest).started >= ((entries[i - 1] as LoggedRequest).ended as number), "a request starts after the one before has ended");
    }
  });

  test("connectionsPerOrigin is the most that are open at once", async (t) => {
    const client = openClient(t, 2);
    const from = site.log.length;
    await Promise.all(Array.from({ length: 6 }, async (_, i) => bytesOf(await client.request(get(`${BASE}/slow/steady?pieces=3&gap=5&n=${i}`)))));
    assert.equal(new Set(site.log.slice(from).map((entry) => entry.connection)).size, 2);
  });
});

describe("Content-Encoding", () => {
  test("every encoding Slurpo asks for is undone, also several and in every spelling", async (t) => {
    const client = openClient(t);
    for (const name of ["none", "identity", "gzip", "x-gzip", "upper-case", "gzip-two-members", "deflate", "deflate-raw", "br", "gzip-then-br", "deflate-then-gzip"]) {
      const answer = await client.request(get(`${BASE}/encoding/${name}`));
      assert.equal(await text(answer), ENCODING_TEXT, name);
    }
  });

  test("bytes after the end of a deflate stream are ignored, and the connection does not hang", async (t) => {
    const client = openClient(t);
    assert.equal(await text(await client.request(get(`${BASE}/encoding/deflate-and-more`))), ENCODING_TEXT);
    assert.equal(await text(await client.request(get(`${BASE}/status/200`))), "status 200");
  });

  test("one that was not asked for is a network-error that is not tried again, when the body is read", async (t) => {
    const client = openClient(t);
    for (const [name, encoding] of [["zstd", "zstd"], ["gzip-then-zstd", "zstd"]]) {
      const answer = await client.request(get(`${BASE}/encoding/${name}`));
      assert.equal(answer.status, 200);
      const failure = await httpErrorOf(bytesOf(answer));
      assert.deepEqual(failure, { code: "network-error", retry: false, detail: `Content-Encoding "${encoding}" was not asked for` });
    }
  });

  test("data that is not in the encoding it claims is a network-error that is tried again", async (t) => {
    const client = openClient(t);
    for (const [name, coding] of [["not-gzip", "gzip"], ["not-br", "br"], ["not-deflate", "deflate"]]) {
      const failure = await httpErrorOf(client.request(get(`${BASE}/encoding/${name}`)).then(bytesOf));
      assert.deepEqual([failure.code, failure.retry], ["network-error", true], name);
      assert.match(failure.detail, new RegExp(`^Content-Encoding ${coding} cannot be undone: `));
    }
  });

  test("an empty body is empty whatever the header says", async (t) => {
    const client = openClient(t);
    for (const status of [200, 204, 304]) {
      assert.equal((await bytesOf(await client.request(get(`${BASE}/empty/${status}`)))).length, 0, String(status));
    }
  });
});

describe("the failure table", () => {
  const cases: { name: string; url: () => string | Promise<string>; code: string; retry: boolean; detail: RegExp; timeoutMs?: number }[] = [
    { name: "no headers in time", url: () => `${BASE}/slow/headers`, code: "timeout", retry: true, detail: /^no response headers within 200 ms$/, timeoutMs: 200 },
    { name: "a body that stops arriving", url: () => `${BASE}/slow/body`, code: "timeout", retry: true, detail: /^UND_ERR_BODY_TIMEOUT: /, timeoutMs: 200 },
    { name: "nothing listens on the port", url: async () => `${BASE}:${await closedPort()}/`, code: "network-error", retry: true, detail: /^ECONNREFUSED: connect ECONNREFUSED 127\.0\.0\.1:/ },
    { name: "closed without an answer", url: () => `${BASE}/raw/close`, code: "network-error", retry: true, detail: /^(UND_ERR_SOCKET|ECONNRESET): / },
    { name: "a body shorter than Content-Length", url: () => `${BASE}/cut/length`, code: "network-error", retry: true, detail: /^(UND_ERR_RES_CONTENT_LENGTH_MISMATCH|UND_ERR_SOCKET|ECONNRESET): / },
    { name: "a chunked body without its end", url: () => `${BASE}/cut/chunked`, code: "network-error", retry: true, detail: /^(HPE_|UND_ERR_SOCKET|ECONNRESET)/ },
    { name: "a connection reset in the middle of a body", url: () => `${BASE}/cut/reset`, code: "network-error", retry: true, detail: /^(ECONNRESET|UND_ERR_SOCKET|UND_ERR_RES_CONTENT_LENGTH_MISMATCH): / },
    { name: "an answer that is not HTTP", url: () => `${BASE}/raw/not-http`, code: "network-error", retry: true, detail: /^(HPE_\w+: )?Response does not match the HTTP\/1\.1 protocol/ },
    { name: "headers over 64 KiB", url: () => `${BASE}/raw/headers?bytes=70000`, code: "network-error", retry: true, detail: /^UND_ERR_HEADERS_OVERFLOW: / },
    { name: "gzip data that ends early", url: () => `${BASE}/cut/gzip`, code: "network-error", retry: true, detail: /^Content-Encoding gzip cannot be undone: Z_BUF_ERROR: / },
    { name: "deflate data that ends early", url: () => `${BASE}/cut/deflate`, code: "network-error", retry: true, detail: /^Content-Encoding deflate cannot be undone: Z_BUF_ERROR: / },
    { name: "Brotli data that ends early", url: () => `${BASE}/cut/br`, code: "network-error", retry: true, detail: /^Content-Encoding br cannot be undone: Z_BUF_ERROR: / },
    { name: "a certificate for another name", url: () => "https://a.b.http.slurpo.test/", code: "tls-error", retry: false, detail: /^ERR_TLS_CERT_ALTNAME_INVALID: / },
    { name: "a server that does not speak TLS", url: () => `https://http.slurpo.test:${site.port}/`, code: "tls-error", retry: false, detail: /^(EPROTO|ERR_SSL_)/ },
  ];
  for (const { name, url, code, retry, detail, timeoutMs } of cases) {
    test(`${name}: ${code}`, async (t) => {
      const failure = await httpErrorOf(openClient(t).request(get(await url(), timeoutMs === undefined ? {} : { timeoutMs })).then(bytesOf));
      assert.deepEqual([failure.code, failure.retry], [code, retry], failure.detail);
      assert.match(failure.detail, detail);
    });
  }

  test("a certificate nobody trusts: tls-error", async (t) => {
    const kept = process.env.SLURPO_TEST_CA;
    try {
      delete process.env.SLURPO_TEST_CA;
      const failure = await httpErrorOf(openClient(t).request(get("https://http.slurpo.test/status/200")));
      assert.deepEqual([failure.code, failure.retry], ["tls-error", false]);
      assert.match(failure.detail, /^(SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY): /);
    } finally {
      process.env.SLURPO_TEST_CA = kept;
    }
  });

  test("headers under 64 KiB are fine", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/raw/headers?bytes=60000`));
    assert.equal(await text(answer), "ok");
  });

  test("the codes a test cannot provoke", () => {
    const failure = (code: string): Error => Object.assign(new Error("what happened"), { code });
    const table: Record<string, string[]> = {
      timeout: ["UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "ETIMEDOUT"],
      "network-error": [
        "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "EPIPE", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_SOCKET",
        "UND_ERR_RES_CONTENT_LENGTH_MISMATCH", "HPE_INVALID_CONSTANT", "UND_ERR_HEADERS_OVERFLOW", "UND_ERR_DESTROYED", "E_ANYTHING_ELSE",
      ],
      "tls-error": [
        "CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID", "CERT_REVOKED", "CERT_UNTRUSTED", "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN",
        "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "ERR_TLS_CERT_ALTNAME_INVALID", "EPROTO", "ERR_SSL_WRONG_VERSION_NUMBER",
      ],
    };
    for (const [code, causes] of Object.entries(table)) {
      for (const cause of causes) {
        const error = toHttpError(failure(cause));
        assert.deepEqual([error.code, error.retry, error.detail], [code, code !== "tls-error", `${cause}: what happened`]);
      }
    }
    assert.deepEqual([toHttpError("odd").code, toHttpError("odd").detail], ["network-error", "odd"]);
    const several = Object.assign(new AggregateError([failure("ECONNREFUSED"), new Error("and this")], ""), { code: "ECONNREFUSED" });
    assert.equal(toHttpError(several).detail, "ECONNREFUSED: what happened; and this");
  });

  test("a failure that comes before the body is read is not lost", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/cut/length`));
    await delay(100);
    assert.equal((await httpErrorOf(bytesOf(answer))).code, "network-error");
    assert.equal((await httpErrorOf(bytesOf(answer))).code, "network-error", "and it stays a failure when it is read again");
  });
});

describe("timeouts", () => {
  test("the time for the connection counts: a TLS handshake that never ends", async (t) => {
    const silent = await tcpServer(t, () => {});
    const failure = await httpErrorOf(openClient(t).request(get(`https://http.slurpo.test:${silent.port}/`, { timeoutMs: 200 })));
    assert.deepEqual(failure, { code: "timeout", retry: true, detail: "no response headers within 200 ms" });
    await until(() => silent.sockets.length === 1 && (silent.sockets[0] as Socket).destroyed, "the connection attempt is given up");
  });

  test("the time spent waiting for a free connection counts too", async (t) => {
    const client = openClient(t, 1);
    const first = await client.request(get(`${BASE}/slow/body`));
    const failure = await httpErrorOf(client.request(get(`${BASE}/status/200`, { timeoutMs: 100 })));
    assert.equal(failure.code, "timeout");
    first.cancel();
  });

  test("a body that keeps arriving is never cut off, however long it takes", async (t) => {
    const started = performance.now();
    const answer = await openClient(t).request(get(`${BASE}/slow/steady?pieces=16&gap=50`, { timeoutMs: 400 }));
    assert.equal((await text(answer)).split("\n").length, 17);
    assert.ok(performance.now() - started > 700);
  });

  test("a reader that is slow is not a timeout", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/large?bytes=${4 * MIB}`, { timeoutMs: 500 }));
    let size = 0;
    for await (const chunk of answer.body) {
      if (size === 0) await delay(1_500);
      size += chunk.length;
    }
    assert.equal(size, 4 * MIB);
  });

  test("a timeout longer than a timer can be is not a timeout of 1 ms", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/slow/steady?pieces=2&gap=20`, { timeoutMs: 40 * 86_400_000 }));
    assert.match(await text(answer), /piece 1/);
  });
});

describe("streaming", () => {
  test("a large body goes to a slow sink piece by piece: the server waits for the reader", async (t) => {
    sent = 0;
    const answer = await openClient(t).request(get(`${BASE}/large?bytes=${512 * MIB}`));
    const iterator = answer.body[Symbol.asyncIterator]();
    await iterator.next();
    // Time enough to send all of it, if nothing held it back.
    let before = -1;
    while (sent !== before) {
      before = sent;
      await delay(300);
    }
    assert.ok(sent < 64 * MIB, `the server could send ${sent} bytes to a reader that took one piece`);
    answer.cancel();
  });

  test("every byte arrives, in order", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/large?bytes=${32 * MIB + 5}`));
    let size = 0;
    let largest = 0;
    for await (const chunk of answer.body) {
      assert.equal(chunk[0], "0123456789abcdef".charCodeAt(size % 16));
      size += chunk.length;
      largest = Math.max(largest, chunk.length);
    }
    assert.equal(size, 32 * MIB + 5);
    assert.ok(largest <= MIB, `one piece held ${largest} bytes`);
  });

  test("a small answer that unpacks to a gigabyte is unpacked only as far as it is read", async (t) => {
    const client = openClient(t);
    const answer = await client.request(get(`${BASE}/bomb?bytes=${1024 * MIB}`));
    let size = 0;
    for await (const chunk of answer.body) {
      assert.ok(chunk.length <= MIB);
      size += chunk.length;
      if (size > 2 * MIB) break; // the caller's limit
    }
    assert.ok(size < 4 * MIB);
    await until(() => last().ended !== null, "the server sees the connection close");
  });
});

/** Every way to end a request early must free the same things. */
describe("aborts and cancelling", () => {
  /** A signal of its own, and a check that nothing listens to it any more. */
  const abortable = (): { controller: AbortController; reason: Error; listeners(): number } => {
    const controller = new AbortController();
    return { controller, reason: new Error("stopped by the test"), listeners: () => getEventListeners(controller.signal, "abort").length };
  };

  test("a signal that has fired already: no request is made", async (t) => {
    const asked = site.log.length;
    const { controller, reason, listeners } = abortable();
    controller.abort(reason);
    assert.equal(await failureOf(openClient(t).request(get(`${BASE}/status/200`, { signal: controller.signal }))), reason);
    assert.deepEqual([site.log.length, listeners()], [asked, 0]);
  });

  test("while connecting: the attempt is given up, and the next request makes a new one", async (t) => {
    for (const connections of [1, 3]) {
      let silent = true;
      // The first connection gets no TLS handshake. The later ones reach the test website.
      const server = await tcpServer(t, (socket) => {
        if (silent) return;
        const website = net.connect(site.httpsPort, "127.0.0.1");
        website.on("error", () => {});
        socket.pipe(website).pipe(socket);
        socket.on("close", () => website.destroy());
      });
      const client = openClient(t, connections);
      const { controller, reason, listeners } = abortable();
      const url = `https://http.slurpo.test:${server.port}/status/200`;
      const failure = failureOf(client.request(get(url, { signal: controller.signal })));
      await until(() => server.sockets.length === 1, "the client connects");
      controller.abort(reason);
      assert.equal(await failure, reason);
      assert.equal(listeners(), 0);
      await until(() => (server.sockets[0] as Socket).destroyed, "the socket is closed");
      silent = false;
      assert.equal(await text(await client.request(get(url))), "status 200");
    }
  });

  test("while waiting for a free connection: the request never reaches the server", async (t) => {
    const client = openClient(t, 1);
    const first = await client.request(get(`${BASE}/slow/body`));
    const asked = site.log.length;
    const { controller, reason, listeners } = abortable();
    const failure = failureOf(client.request(get(`${BASE}/status/200?queued`, { signal: controller.signal })));
    controller.abort(reason);
    assert.equal(await failure, reason);
    first.cancel();
    assert.equal(await text(await client.request(get(`${BASE}/status/200?next`))), "status 200");
    assert.deepEqual(site.log.slice(asked).map((entry) => entry.url), ["/status/200?next"]);
    assert.equal(listeners(), 0);
  });

  test("while waiting for the headers: the connection is closed", async (t) => {
    const { controller, reason, listeners } = abortable();
    const asked = site.log.length;
    const failure = failureOf(openClient(t).request(get(`${BASE}/slow/headers`, { signal: controller.signal })));
    await until(() => site.log.length === asked + 1, "the server has the request");
    controller.abort(reason);
    assert.equal(await failure, reason);
    assert.equal(listeners(), 0);
    await until(() => last().ended !== null, "the server sees the connection close");
  });

  test("while waiting for a piece of the body, plain and packed: the reader gets the signal's reason", async (t) => {
    const client = openClient(t);
    for (const path of ["/slow/body", `/bomb?bytes=${1024 * MIB}`]) {
      const { controller, reason, listeners } = abortable();
      const answer = await client.request(get(`${BASE}${path}`, { signal: controller.signal }));
      setTimeout(() => controller.abort(reason), 30);
      assert.equal(await failureOf(bytesOf(answer)), reason, path);
      assert.equal(listeners(), 0);
      await until(() => last().ended !== null, "the server sees the connection close");
    }
  });

  test("between the headers and the first read", async (t) => {
    const { controller, reason, listeners } = abortable();
    const answer = await openClient(t).request(get(`${BASE}/large?bytes=${64 * MIB}`, { signal: controller.signal }));
    controller.abort(reason);
    assert.equal(await failureOf(bytesOf(answer)), reason);
    assert.equal(listeners(), 0);
  });

  test("while a body that has arrived in full is still being unpacked", async (t) => {
    const client = openClient(t);
    for (const end of ["abort", "cancel"]) {
      const { controller, reason, listeners } = abortable();
      const answer = await client.request(get(`${BASE}/bomb?bytes=${20 * MIB}`, { signal: controller.signal }));
      const iterator = answer.body[Symbol.asyncIterator]();
      await iterator.next();
      await until(() => last().ended !== null, "the server has sent everything");
      await delay(50);
      if (end === "abort") controller.abort(reason);
      else answer.cancel();
      const error = (await failureOf(iterator.next())) as Error;
      assert.equal(end === "abort" ? error === reason : error.name === "AbortError", true, `${end}: ${String(error)}`);
      assert.equal(listeners(), 0);
    }
  });

  test("a reason that is not an Error is handed on as it is", async (t) => {
    const controller = new AbortController();
    const answer = await openClient(t).request(get(`${BASE}/slow/body`, { signal: controller.signal }));
    controller.abort("SIGINT");
    assert.equal(await failureOf(bytesOf(answer)), "SIGINT");
  });

  test("after the end of a body the signal has no listener left and no effect", async (t) => {
    const client = openClient(t);
    const { controller, reason, listeners } = abortable();
    const answer = await client.request(get(`${BASE}/encoding/gzip`, { signal: controller.signal }));
    assert.equal(await text(answer), ENCODING_TEXT);
    assert.equal(listeners(), 0);
    controller.abort(reason);
    const { connection } = last();
    await bytesOf(await client.request(get(`${BASE}/status/200`)));
    assert.equal(last().connection, connection, "the connection is still in use");
  });

  test("a request that failed leaves no listener either", async (t) => {
    const client = openClient(t);
    for (const path of ["/raw/close", "/cut/length", "/encoding/zstd", "/encoding/not-gzip"]) {
      const { controller, listeners } = abortable();
      await httpErrorOf(client.request(get(`${BASE}${path}`, { signal: controller.signal })).then(bytesOf));
      await until(() => listeners() === 0, path);
    }
    const { controller, listeners } = abortable();
    await client.request(get(`${BASE}/cut/length`, { signal: controller.signal }));
    await until(() => listeners() === 0, "a body that failed and was never read");
  });

  test("cancel closes the connection of a body that is still arriving", async (t) => {
    const { controller, listeners } = abortable();
    const answer = await openClient(t).request(get(`${BASE}/large?bytes=${512 * MIB}`, { signal: controller.signal }));
    answer.cancel();
    answer.cancel();
    assert.equal(listeners(), 0);
    await until(() => last().ended !== null, "the server sees the connection close");
  });

  test("cancel keeps the connection when the whole body is here already: redirects do not cost one each", async (t) => {
    const client = openClient(t);
    const connections = new Set<number>();
    for (let i = 0; i < 5; i++) {
      const answer = await client.request(get(`${BASE}/location/relative`));
      answer.cancel();
      connections.add(last().connection);
      await delay(5);
    }
    assert.equal(connections.size, 1);
  });

  test("reading after cancel, or while it comes, is an error and not an end", async (t) => {
    const client = openClient(t);
    const answer = await client.request(get(`${BASE}/slow/body`));
    const iterator = answer.body[Symbol.asyncIterator]();
    assert.equal((await iterator.next()).done, false);
    const pending = failureOf(iterator.next());
    answer.cancel();
    assert.equal((await pending as Error).name, "AbortError");
    assert.equal((await failureOf(iterator.next()) as Error).name, "AbortError");
  });

  test("leaving the loop early is a cancel", async (t) => {
    const answer = await openClient(t).request(get(`${BASE}/large?bytes=${512 * MIB}`));
    for await (const _ of answer.body) break;
    await until(() => last().ended !== null, "the server sees the connection close");
  });

  test("close ends a request, a body and a connection attempt that are open, and can be called twice", async (t) => {
    const silent = await tcpServer(t, () => {});
    const client = openClient(t, 4);
    const body = bytesOf(await client.request(get(`${BASE}/slow/body`)));
    const failures = [
      httpErrorOf(body),
      httpErrorOf(client.request(get(`${BASE}/slow/headers`))),
      httpErrorOf(client.request(get(`https://http.slurpo.test:${silent.port}/`))),
    ];
    await until(() => silent.sockets.length === 1 && last().url === "/slow/headers", "all three are open");
    await Promise.all([client.close(), client.close()]);
    for (const failure of await Promise.all(failures)) assert.equal(failure.code, "network-error", failure.detail);
    await until(() => (silent.sockets[0] as Socket).destroyed, "the connection attempt is given up");
    assert.equal((await httpErrorOf(client.request(get(`${BASE}/status/200`)))).code, "network-error", "a closed client sends nothing");
  });
});

describe("Location, from the wire to a URL", () => {
  test("every form of the header", async (t) => {
    const client = openClient(t);
    const expected: Record<string, unknown> = {
      relative: { url: `${BASE}/a/b?c=d` },
      absolute: { url: "https://www.http.slurpo.test/x" },
      "other-host": { url: "http://http.slurpo-other.test/y" },
      fragment: { url: `${BASE}/page` },
      "utf-8": { url: `${BASE}/caf%C3%A9/%E2%82%AC` },
      "latin-1": { url: `${BASE}/caf%E9` },
      credentials: { error: "credentials" },
      "other-scheme": { error: "bad-scheme" },
      "too-long": { error: "too-long" },
      empty: { url: `${BASE}/location/empty` },
      missing: null,
    };
    assert.deepEqual(Object.keys(expected), Object.keys(LOCATIONS));
    for (const [name, target] of Object.entries(expected)) {
      const url = `${BASE}/location/${name}`;
      const answer = await client.request(get(url));
      answer.cancel();
      const header = answer.header("location");
      assert.equal(header, LOCATIONS[name], name);
      assert.deepEqual(header === null ? null : readLocation(header, url), target, name);
    }
  });
});

describe("httpGet, the helper of phase 1", () => {
  test("collects the body and gives the headers as Node does", async () => {
    const response = await httpGet(`${BASE}/cookies`);
    assert.deepEqual([response.status, response.body.length], [200, 0]);
    assert.equal(response.headers["set-cookie"]?.length, 2);
    assert.equal(response.headers["x-robots-tag"], "noindex, slurpo: nofollow");
    await assert.rejects(httpGet(`${BASE}/cut/length`), HttpError);
  });
});
