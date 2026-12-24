import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { httpGet } from "../../src/core/http/client.ts";
import { type LoggedRequest, startTestsite, type Testsite } from "../../testsite/server.ts";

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
