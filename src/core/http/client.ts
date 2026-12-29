// The HTTP module. Phase 1 holds only what must exist from the first day: one
// plain GET that goes through the offline guard. Phase 2 replaces the
// transport with the real client (undici, per-host limits, redirects,
// retries, streaming to disk) and keeps the two guard calls.

import http, { type IncomingHttpHeaders } from "node:http";
import https from "node:https";
import { assertUrlAllowed, guardedLookup } from "./guard.ts";

export interface HttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface GetOptions {
  headers?: Record<string, string>;
  /** Default: 60 seconds. */
  timeoutMs?: number;
}

/** Fetches one URL. Redirects are not followed. Rejects with OfflineGuardError when the guard refuses the host. */
export function httpGet(url: string | URL, options: GetOptions = {}): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let target: URL;
    try {
      target = typeof url === "string" ? new URL(url) : url;
      if (target.protocol !== "http:" && target.protocol !== "https:") {
        throw new TypeError(`Only http: and https: URLs can be fetched, not ${target.protocol}`);
      }
      assertUrlAllowed(target);
    } catch (error) {
      reject(error);
      return;
    }
    const transport = target.protocol === "https:" ? https : http;
    const request = transport.get(
      target,
      {
        headers: options.headers ?? {},
        lookup: guardedLookup as never,
        timeout: options.timeoutMs ?? 60_000,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) });
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error(`No answer from ${target.host} in time.`)));
    request.on("error", reject);
  });
}
