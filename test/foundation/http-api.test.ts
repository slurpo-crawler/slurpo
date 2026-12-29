// src/core/http/api.ts holds the interfaces of the HTTP client and the logins
// and no behaviour, so what there is to test is the two errors, and that the
// interfaces fit together the way a fetch job uses them (docs/spec/engine.md,
// section 3.4, steps J5 to J7). The fakes below are the kind a later package
// writes to test its own code before the client exists.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Secret } from "../../src/core/config/secrets.ts";
import {
  type Auth,
  type AuthSettings,
  AuthSettingsError,
  type CreateAuth,
  type CreateHttpClient,
  type HttpAnswer,
  type HttpClient,
  HttpError,
  type HttpErrorCode,
  type HttpRequest,
} from "../../src/core/http/api.ts";
import type { RequestCode } from "../../src/core/types.ts";

/** A client that answers from a table and remembers what it was asked. */
const fakeClient: CreateHttpClient = () => {
  const asked: HttpRequest[] = [];
  const client: HttpClient & { asked: HttpRequest[] } = {
    asked,
    async request(r) {
      asked.push(r);
      if (r.signal.aborted) throw r.signal.reason;
      if (r.url.endsWith("/down")) throw new HttpError("network-error", "ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:1");
      const headers: Record<string, string[]> = { "content-type": ["text/plain"], "set-cookie": ["a=1; Path=/", "b=2; Path=/"] };
      const answer: HttpAnswer = {
        status: 200,
        header: (name) => headers[name]?.[0] ?? null,
        headerAll: (name) => headers[name] ?? [],
        body: (async function* () {
          yield new TextEncoder().encode("hello ");
          yield new TextEncoder().encode("world");
        })(),
        cancel: () => {},
      };
      return answer;
    },
    close: async () => {},
  };
  return client;
};

/** Logins that send what they were given to every URL of the start hosts, and keep cookies by origin. */
const fakeAuth: CreateAuth = (settings: AuthSettings) => {
  if (settings.basic?.username.reveal().includes(":")) throw new AuthSettingsError("auth.basic.username", "The user name of auth.basic cannot hold a colon.");
  const hosts = new Set(settings.startUrls.map((url) => new URL(url).host));
  const jar = new Map<string, Map<string, string>>();
  const auth: Auth = {
    cookieHeader(url) {
      const cookies = jar.get(new URL(url).origin);
      return cookies === undefined || cookies.size === 0 ? null : [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    },
    headersFor(url) {
      const headers: Record<string, string> = {};
      if (hosts.has(new URL(url).host)) {
        if (settings.basic) headers.Authorization = `Basic ${Buffer.from(`${settings.basic.username.reveal()}:${settings.basic.password.reveal()}`).toString("base64")}`;
        for (const [name, value] of Object.entries(settings.headers ?? {})) headers[name] = value.reveal();
      }
      const cookies = auth.cookieHeader(url);
      if (cookies !== null) headers.Cookie = headers.Cookie === undefined ? cookies : `${headers.Cookie}; ${cookies}`;
      return headers;
    },
    storeCookies(url, setCookie) {
      const origin = new URL(url).origin;
      const cookies = jar.get(origin) ?? new Map<string, string>();
      jar.set(origin, cookies);
      let changed = 0;
      for (const line of setCookie) {
        const [name = "", value = ""] = (line.split(";")[0] ?? "").split("=");
        if (cookies.get(name) !== value) changed += 1;
        cookies.set(name, value);
      }
      return changed;
    },
    loadCookiesFile(text) {
      const skippedLines: number[] = [];
      let added = 0;
      text.split("\n").forEach((line, index) => {
        if (line === "" || (line.startsWith("#") && !line.startsWith("#HttpOnly_"))) return;
        const fields = line.replace(/^#HttpOnly_/, "").split("\t");
        if (fields.length < 7) {
          skippedLines.push(index + 1);
          return;
        }
        added += auth.storeCookies(`https://${fields[0]}/`, [`${fields[5]}=${fields[6]}`]);
      });
      return { added, skippedLines };
    },
  };
  return auth;
};

describe("the interfaces of the HTTP client and the logins", () => {
  test("a fetch job can be written against them: headers from the logins, one request, cookies back into the jar", async () => {
    const http = fakeClient({ connectionsPerOrigin: 1 });
    const auth = fakeAuth({
      startUrls: ["https://example.com/"],
      basic: { username: new Secret("reader"), password: new Secret("not a real one") },
      headers: { "X-Token": new Secret("t0ken") },
    });
    assert.deepEqual(auth.loadCookiesFile("# Netscape HTTP Cookie File\nexample.com\tFALSE\t/\tTRUE\t0\tsid\tabc\nbroken line\n"), { added: 1, skippedLines: [3] });

    const url = "https://example.com/a";
    const request: HttpRequest = {
      url,
      headers: { "User-Agent": "Slurpo/0.1", Accept: "*/*", ...auth.headersFor(url) },
      timeoutMs: 60_000,
      signal: new AbortController().signal,
    };
    assert.deepEqual(request.headers, {
      "User-Agent": "Slurpo/0.1",
      Accept: "*/*",
      Authorization: `Basic ${Buffer.from("reader:not a real one").toString("base64")}`,
      "X-Token": "t0ken",
      Cookie: "sid=abc",
    });
    assert.deepEqual(auth.headersFor("https://other.example/a"), {}, "another host gets no login");

    const answer = await http.request(request);
    assert.equal(answer.status, 200);
    assert.equal(answer.header("content-type"), "text/plain");
    assert.equal(answer.header("x-robots-tag"), null);
    assert.equal(auth.storeCookies(url, answer.headerAll("set-cookie")), 2);
    assert.equal(auth.storeCookies(url, answer.headerAll("set-cookie")), 0, "the same cookies again are not new");
    let body = "";
    for await (const chunk of answer.body) body += new TextDecoder().decode(chunk);
    assert.equal(body, "hello world");
    assert.equal(auth.cookieHeader(url), "sid=abc; a=1; b=2");
    await http.close();
  });

  test("a failed request is an HttpError with one of three request codes", async () => {
    const http = fakeClient({ connectionsPerOrigin: 1 });
    const failed = http.request({ url: "https://example.com/down", headers: {}, timeoutMs: 1, signal: new AbortController().signal });
    await assert.rejects(failed, (error: unknown) => {
      assert.ok(error instanceof HttpError && error instanceof Error);
      assert.deepEqual([error.name, error.code, error.retry], ["HttpError", "network-error", true]);
      assert.equal(error.detail, "ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:1");
      assert.equal(error.message, "network-error: ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:1");
      return true;
    });
    // Every code of an HttpError is a request code of urls-and-rules.md, section 7.
    const codes: Record<HttpErrorCode, RequestCode> = { timeout: "timeout", "network-error": "network-error", "tls-error": "tls-error" };
    assert.equal(Object.keys(codes).length, 3);
  });

  test("an HttpError says whether the failure is tried again now", () => {
    assert.equal(new HttpError("timeout", "no headers within 60000 ms").retry, true);
    assert.equal(new HttpError("network-error", "ECONNRESET").retry, true);
    assert.equal(new HttpError("tls-error", "CERT_HAS_EXPIRED").retry, false, "a certificate error is never tried again");
    const encoding = new HttpError("network-error", "Content-Encoding zstd was not asked for", { retry: false });
    assert.deepEqual([encoding.code, encoding.retry], ["network-error", false]);
    const cause = new Error("socket hang up");
    assert.equal(new HttpError("network-error", "body cut short", { cause }).cause, cause);
  });

  test("the caller's signal is not an HttpError: the request rejects with the signal's reason", async () => {
    const http = fakeClient({ connectionsPerOrigin: 1 });
    const reason = new Error("stopped");
    const stopped = http.request({ url: "https://example.com/a", headers: {}, timeoutMs: 1, signal: AbortSignal.abort(reason) });
    await assert.rejects(stopped, (error) => error === reason);
  });

  test("a login setting that cannot be sent is an AuthSettingsError that names the setting and no value", () => {
    assert.throws(
      () => fakeAuth({ startUrls: ["https://example.com/"], basic: { username: new Secret("a:b"), password: new Secret("hunter2") } }),
      (error: unknown) => {
        assert.ok(error instanceof AuthSettingsError && error instanceof Error);
        assert.deepEqual([error.name, error.setting], ["AuthSettingsError", "auth.basic.username"]);
        assert.ok(!error.message.includes("a:b") && !error.message.includes("hunter2"));
        return true;
      },
    );
  });

  test("resolved secrets never print, whatever is done to the settings", () => {
    const settings: AuthSettings = { startUrls: [], basic: { username: new Secret("reader"), password: new Secret("hunter2") }, headers: { "X-Token": new Secret("t0ken") } };
    const printed = `${JSON.stringify(settings)} ${String(settings.basic?.password)} ${String(settings.headers?.["X-Token"])}`;
    assert.ok(!/hunter2|t0ken|reader/.test(printed), printed);
    assert.match(printed, /\[secret\]/);
  });
});
