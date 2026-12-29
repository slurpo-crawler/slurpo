// One plain GET for tests of the test website itself, before and beside the
// real HTTP client. It goes through the offline guard the way the client must:
// `assertUrlAllowed`, `guardedLookup`, the test port map and the test
// certificate authority (docs/spec/engine.md, section 4.1). So a URL such as
// `https://basic.slurpo.test/` reaches the test website with its host name and
// its `Host` header unchanged.

import http, { type IncomingHttpHeaders } from "node:http";
import https from "node:https";
import { assertUrlAllowed, guardedLookup, testCertificateAuthorities, testPort } from "../../src/core/http/guard.ts";

export interface TestResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface TestGetOptions {
  headers?: Record<string, string>;
  /** Keeps connections open between requests. Without one, each request opens its own. */
  agent?: http.Agent | https.Agent;
  method?: string;
}

/** Fetches one URL. Redirects are not followed. Rejects with OfflineGuardError when the guard refuses the host. */
export function testGet(url: string, options: TestGetOptions = {}): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    assertUrlAllowed(target);
    const secure = target.protocol === "https:";
    const port = testPort(target.hostname, target.port === "" ? (secure ? 443 : 80) : Number(target.port));
    const ca = testCertificateAuthorities();
    const request = (secure ? https : http).request(
      {
        method: options.method ?? "GET",
        hostname: target.hostname,
        port,
        path: `${target.pathname}${target.search}`,
        // Node would put the mapped port into the Host header. The server must see the URL's own.
        headers: { ...options.headers, host: target.host },
        lookup: guardedLookup as never,
        // `false` is a connection of its own, closed after the response. Node's shared agent would keep it open.
        agent: options.agent ?? false,
        ...(secure ? { servername: target.hostname, ...(ca ? { ca } : {}) } : {}),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
      },
    );
    request.on("error", reject);
    request.end();
  });
}
