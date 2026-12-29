// Undoing `Content-Encoding` (docs/spec/engine.md, section 4.1, "What it
// undoes"). The client does this itself with `node:zlib` and not with undici's
// interceptor, so a damaged stream is the client's own error and sizes count
// decoded bytes.
//
// Everything here is a stream with backpressure: a small answer that unpacks
// to gigabytes is unpacked only as fast as its reader reads.

import { pipeline, Readable, type Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate, createInflateRaw } from "node:zlib";
import { HttpError } from "./api.ts";

/** What Slurpo asks for: the encodings `decodeBody` can undo. The value of `Accept-Encoding` (urls-and-rules.md, section 11). */
export const ACCEPT_ENCODING = "gzip, deflate, br";

export type Coding = "gzip" | "deflate" | "br";

const CODINGS: ReadonlyMap<string, Coding> = new Map([
  ["gzip", "gzip"],
  ["x-gzip", "gzip"],
  ["deflate", "deflate"],
  ["br", "br"],
]);

/**
 * Reads the lines of a `Content-Encoding` header into the encodings, in the
 * order the server applied them. `identity` and empty items are left out.
 * `unknown` names the first encoding that Slurpo did not ask for.
 */
export function parseContentEncoding(lines: readonly string[]): { codings: Coding[] } | { unknown: string } {
  const codings: Coding[] = [];
  for (const item of lines.join(",").split(",")) {
    const name = item.trim().toLowerCase();
    if (name === "" || name === "identity") continue;
    const coding = CODINGS.get(name);
    if (coding === undefined) return { unknown: name.slice(0, 40) };
    codings.push(coding);
  }
  return { codings };
}

/** True when two bytes are the header of a zlib stream (RFC 1950). Without one, `deflate` means raw deflate data. */
function isZlibHeader(first: number, second: number): boolean {
  return (first & 0x0f) === 8 && first >> 4 <= 7 && ((first << 8) | second) % 31 === 0;
}

function createDecoder(coding: Coding, head: Uint8Array): Transform {
  if (coding === "gzip") return createGunzip();
  if (coding === "br") return createBrotliDecompress();
  return isZlibHeader(head[0] ?? 0, head[1] ?? 0) ? createInflate() : createInflateRaw();
}

/**
 * Undoes one encoding. An empty body stays empty: servers send the header with
 * answers that have no body. An error of `input` is thrown on as it is, and an
 * error of the decoder as a `network-error`, like a body cut short.
 *
 * However it ends, by the last byte, an error or the reader leaving, the loop
 * over the decoder destroys it, the pipeline destroys what feeds it, and
 * `input` is told to stop.
 */
async function* undo(input: AsyncIterable<Uint8Array>, coding: Coding): AsyncGenerator<Uint8Array> {
  const source = input[Symbol.asyncIterator]();
  let decoder: Transform | undefined;
  let inputError: { error: unknown } | undefined;
  try {
    // The first two bytes say which kind of `deflate` it is. They may come in two pieces.
    let head: Uint8Array = new Uint8Array(0);
    while (head.length < 2) {
      const next = await source.next();
      if (next.done === true) break;
      head = head.length === 0 ? next.value : Buffer.concat([head, next.value]);
    }
    if (head.length === 0) return;

    const pieces = async function* (): AsyncGenerator<Uint8Array> {
      yield head;
      try {
        for (let next = await source.next(); next.done !== true; next = await source.next()) yield next.value;
      } catch (error) {
        inputError = { error };
        throw error;
      }
    };
    decoder = createDecoder(coding, head);
    // The callback is needed and empty: the error reaches the loop below through the decoder.
    pipeline(Readable.from(pieces()), decoder, () => {});
    for await (const chunk of decoder) yield chunk as Uint8Array;
  } catch (error) {
    if (inputError !== undefined) throw inputError.error;
    if (decoder === undefined) throw error;
    const { code, message } = error as NodeJS.ErrnoException;
    throw new HttpError("network-error", `Content-Encoding ${coding} cannot be undone: ${code === undefined ? "" : `${code}: `}${message}`, { cause: error });
  } finally {
    // Not awaited: it may wait for a piece that never comes. The client destroys the connection itself.
    source.return?.()?.catch(() => {});
  }
}

/** Undoes the encodings in reverse order. Reading the result reads `body`. */
export function decodeBody(body: AsyncIterable<Uint8Array>, codings: readonly Coding[]): AsyncIterable<Uint8Array> {
  let decoded = body;
  for (const coding of codings.toReversed()) decoded = undo(decoded, coding);
  return decoded;
}
