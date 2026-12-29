// What the tests of the HTTP client share.

import type { TestContext } from "node:test";
import { type HttpAnswer, type HttpClient, HttpError, type HttpRequest } from "../../src/core/http/api.ts";
import { createHttpClient } from "../../src/core/http/client.ts";

/** A request with nothing in it but a URL, unless the test says otherwise. */
export function get(url: string, more: Partial<HttpRequest> = {}): HttpRequest {
  return { url, headers: {}, timeoutMs: 10_000, signal: new AbortController().signal, ...more };
}

/** A client that is closed when the test ends. */
export function openClient(t: TestContext, connectionsPerOrigin = 1): HttpClient {
  const client = createHttpClient({ connectionsPerOrigin });
  t.after(() => client.close());
  return client;
}

export async function bytesOf(answer: HttpAnswer): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of answer.body) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** The error a promise rejects with. An error in the test itself when it does not reject. */
export async function failureOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error("Expected a failure, and there was none.");
}

/** The code and `retry` of an `HttpError`, and its detail. Any other error is thrown on. */
export async function httpErrorOf(work: Promise<unknown>): Promise<{ code: string; retry: boolean; detail: string }> {
  const error = await failureOf(work);
  if (!(error instanceof HttpError)) throw error;
  return { code: error.code, retry: error.retry, detail: error.detail };
}

/** Waits until `check` holds. Throws after `timeoutMs`. */
export async function until(check: () => boolean, what: string, timeoutMs = 5_000): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!check()) {
    if (performance.now() > end) throw new Error(`Not within ${timeoutMs} ms: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
