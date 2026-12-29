// Undoing Content-Encoding, without a network (docs/spec/engine.md, section 4.1).

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, test } from "node:test";
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from "node:zlib";
import { HttpError } from "../../src/core/http/api.ts";
import { ACCEPT_ENCODING, type Coding, decodeBody, parseContentEncoding } from "../../src/core/http/decode.ts";
import { failureOf, until } from "./helpers.ts";

const TEXT = Buffer.from(Array.from({ length: 60 }, (_, i) => `${i} ${(i * 7919) % 1009}\n`).join(""));

const PACKED: { name: string; coding: Coding; bytes: Buffer }[] = [
  { name: "gzip", coding: "gzip", bytes: gzipSync(TEXT) },
  { name: "zlib deflate", coding: "deflate", bytes: deflateSync(TEXT) },
  { name: "raw deflate", coding: "deflate", bytes: deflateRawSync(TEXT) },
  { name: "Brotli", coding: "br", bytes: brotliCompressSync(TEXT) },
];

async function* pieces(bytes: Buffer, size: number): AsyncGenerator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

async function collect(body: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of body) chunks.push(chunk);
  return Buffer.concat(chunks);
}

describe("reading Content-Encoding", () => {
  test("each form of the header", () => {
    const table: [string[], ReturnType<typeof parseContentEncoding>][] = [
      [[], { codings: [] }],
      [[""], { codings: [] }],
      [["identity"], { codings: [] }],
      [["gzip"], { codings: ["gzip"] }],
      [["X-GZip"], { codings: ["gzip"] }],
      [[" br "], { codings: ["br"] }],
      [["deflate, identity,gzip"], { codings: ["deflate", "gzip"] }],
      [["deflate", "br, gzip"], { codings: ["deflate", "br", "gzip"] }],
      [["zstd"], { unknown: "zstd" }],
      [["gzip, compress"], { unknown: "compress" }],
      [["utf-8"], { unknown: "utf-8" }],
    ];
    for (const [lines, expected] of table) assert.deepEqual(parseContentEncoding(lines), expected, JSON.stringify(lines));
  });

  test("everything that is asked for can be undone", () => {
    assert.deepEqual(parseContentEncoding([ACCEPT_ENCODING]), { codings: ["gzip", "deflate", "br"] });
  });
});

describe("undoing it", () => {
  for (const { name, coding, bytes } of PACKED) {
    test(`${name}: in pieces of any size`, async () => {
      for (const size of [1, 2, 3, 7, bytes.length]) assert.deepEqual(await collect(decodeBody(pieces(bytes, size), [coding])), TEXT, `pieces of ${size}`);
    });

    test(`${name}: cut anywhere it is an error, never a shorter file`, async () => {
      for (let length = 1; length < bytes.length; length++) {
        const error = await failureOf(collect(decodeBody(pieces(bytes.subarray(0, length), 50), [coding])));
        assert.ok(error instanceof HttpError && error.code === "network-error" && error.retry, `cut after ${length} of ${bytes.length}: ${String(error)}`);
      }
    });
  }

  test("several encodings are undone from the last to the first", async () => {
    const packed = brotliCompressSync(gzipSync(deflateRawSync(TEXT)));
    assert.deepEqual(await collect(decodeBody(pieces(packed, 5), ["deflate", "gzip", "br"])), TEXT);
  });

  test("no bytes at all stay no bytes", async () => {
    for (const { coding } of PACKED) assert.equal((await collect(decodeBody(pieces(Buffer.alloc(0), 1), [coding, coding]))).length, 0);
  });

  test("an error of the source is handed on as it is", async () => {
    for (const after of [0, 1, 20]) {
      const reason = new Error("the source failed");
      const source = async function* (): AsyncGenerator<Uint8Array> {
        if (after > 0) yield gzipSync(TEXT).subarray(0, after);
        throw reason;
      };
      assert.equal(await failureOf(collect(decodeBody(source(), ["gzip"]))), reason, `after ${after} bytes`);
    }
  });

  test("a reader that leaves early closes the source", async () => {
    const bytes = gzipSync(randomBytes(2_000_000));
    let closed = false;
    let complete = false;
    const source = async function* (): AsyncGenerator<Uint8Array> {
      try {
        yield* pieces(bytes, 1000);
        complete = true;
      } finally {
        closed = true;
      }
    };
    for await (const _ of decodeBody(source(), ["gzip"])) break;
    await until(() => closed, "the source is closed");
    assert.equal(complete, false, "it was closed in the middle");
  });
});
