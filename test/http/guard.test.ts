import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { httpGet } from "../../src/core/http/client.ts";
import {
  assertUrlAllowed,
  guardedLookup,
  isHostAllowedOffline,
  isLoopbackAddress,
  OfflineGuardError,
} from "../../src/core/http/guard.ts";
import { startTestsite, type Testsite } from "../../testsite/server.ts";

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
