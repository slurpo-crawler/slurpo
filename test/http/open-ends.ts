// Run by exit.test.ts as a process of its own: ends requests in one way, named
// by the argument, and then has nothing left to do. The client is not closed,
// except by `close`, so whatever a request leaves open keeps the process alive.
// It prints "done" when its work is over.

import { createHttpClient } from "../../src/core/http/client.ts";
import { failureOf, get } from "./helpers.ts";

const BASE = "http://http.slurpo.test";
const client = createHttpClient({ connectionsPerOrigin: 2 });
/** Far longer than the test waits: a timer that is left keeps the process alive too long. */
const timeoutMs = 120_000;

const ways: Record<string, () => Promise<void>> = {
  async read() {
    for (const path of ["/encoding/gzip", "/encoding/br", "/encoding/none", "/encoding/deflate-and-more"]) {
      for await (const _ of (await client.request(get(BASE + path, { timeoutMs }))).body);
    }
  },
  async cancel() {
    for (const path of ["/slow/body", "/large?bytes=500000000", "/bomb?bytes=500000000", "/status/404"]) (await client.request(get(BASE + path, { timeoutMs }))).cancel();
  },
  async leave() {
    for (const path of ["/slow/body", "/large?bytes=500000000", "/bomb?bytes=500000000"]) {
      for await (const _ of (await client.request(get(BASE + path, { timeoutMs }))).body) break;
    }
  },
  async abort() {
    for (const path of ["/slow/headers", "/slow/body", "/bomb?bytes=500000000"]) {
      const signal = AbortSignal.timeout(100);
      await failureOf(
        (async () => {
          for await (const _ of (await client.request(get(BASE + path, { timeoutMs, signal }))).body);
        })(),
      );
    }
  },
  async fail() {
    for (const path of ["/raw/close", "/raw/not-http", "/cut/length", "/cut/gzip", "/encoding/not-br", "/encoding/zstd"]) {
      await failureOf(
        (async () => {
          for await (const _ of (await client.request(get(BASE + path, { timeoutMs }))).body);
        })(),
      );
    }
  },
  async timeout() {
    await failureOf(client.request(get(`${BASE}/slow/headers`, { timeoutMs: 100 })));
    // A TLS handshake with a port that answers nothing to it.
    await failureOf(client.request(get(`https://http.slurpo.test:${process.argv[3]}/`, { timeoutMs: 100 })));
  },
  async close() {
    const waiting = failureOf(client.request(get(`${BASE}/slow/headers`, { timeoutMs })));
    const connecting = failureOf(client.request(get(`https://http.slurpo.test:${process.argv[3]}/`, { timeoutMs })));
    await client.request(get(`${BASE}/slow/body`, { timeoutMs }));
    await client.close();
    await Promise.all([waiting, connecting]);
  },
};

await (ways[process.argv[2] as string] as () => Promise<void>)();
console.log("done");
