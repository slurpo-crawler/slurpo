// Nothing stays open: after each way a request can end, a process that has
// nothing else to do exits by itself, although its client was never closed.
// A socket, a timer or a decoder that is left behind would keep it alive.

import assert from "node:assert/strict";
import net, { type AddressInfo, type Socket } from "node:net";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { startTestsite, type Testsite } from "../../testsite/server.ts";
import { repoRoot, spawnNode } from "../helpers.ts";

const SCRIPT = path.join(repoRoot, "test", "http", "open-ends.ts");
/** Keep-alive is 30 s and the script's timeouts are 120 s: whatever waits for either is far too late. */
const LIMIT_MS = 15_000;

describe("a process that uses the client exits by itself", () => {
  let site: Testsite;
  /** Accepts connections and never says anything. */
  const silent = net.createServer((socket) => {
    sockets.add(socket.resume());
    socket.on("error", () => {});
  });
  const sockets = new Set<Socket>();
  before(async () => {
    site = await startTestsite();
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  });
  after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent.close(resolve));
    await site.close();
  });

  for (const way of ["read", "cancel", "leave", "abort", "fail", "timeout", "close"]) {
    test(`after: ${way}`, async () => {
      const child = spawnNode([SCRIPT, way, String((silent.address() as AddressInfo).port)], site.env);
      const timer = setTimeout(() => child.kill(), LIMIT_MS);
      const end = await child.ended;
      clearTimeout(timer);
      assert.equal(end.stdout.trim(), "done", end.stderr);
      assert.deepEqual([end.code, end.signal], [0, null], "it had to be killed");
    });
  }
});
