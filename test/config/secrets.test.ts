import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inspect } from "node:util";
import {
  describeSecretString,
  mentionsReference,
  parseSecretString,
  resolveSecretString,
  Secret,
  SecretError,
} from "../../src/core/config/secrets.ts";
import { tempProject } from "../helpers.ts";

describe("secret references", () => {
  test("parses references and literal text", () => {
    assert.deepEqual(parseSecretString("${env:TOKEN}"), { ok: true, parts: [{ kind: "env", name: "TOKEN", raw: "${env:TOKEN}" }] });
    assert.deepEqual(parseSecretString("Bearer ${env:TOKEN}"), {
      ok: true,
      parts: [
        { kind: "text", text: "Bearer " },
        { kind: "env", name: "TOKEN", raw: "${env:TOKEN}" },
      ],
    });
    assert.deepEqual(parseSecretString("${file:secrets/token.txt}"), {
      ok: true,
      parts: [{ kind: "file", path: "secrets/token.txt", raw: "${file:secrets/token.txt}" }],
    });
    assert.deepEqual(parseSecretString("plain"), { ok: true, parts: [{ kind: "text", text: "plain" }] });
    assert.deepEqual(parseSecretString("cost: $${5}"), { ok: true, parts: [{ kind: "text", text: "cost: ${5}" }] });
    assert.deepEqual(parseSecretString("$5 and }"), { ok: true, parts: [{ kind: "text", text: "$5 and }" }] });
  });

  test("refuses malformed references", () => {
    for (const bad of ["${env:TOKEN", "${TOKEN}", "${vault:x}", "${env:}", "${env:MY-TOKEN}", "${env:1X}", "${file:}", "${file:a\\b}"]) {
      assert.equal(parseSecretString(bad).ok, false, bad);
    }
  });

  test("describes what a string holds", () => {
    assert.deepEqual(describeSecretString("${env:A}"), { references: 1, onlyOneReference: true });
    assert.deepEqual(describeSecretString("Bearer ${env:A}"), { references: 1, onlyOneReference: false });
    assert.deepEqual(describeSecretString("${env:A}${env:B}"), { references: 2, onlyOneReference: false });
    assert.deepEqual(describeSecretString("hunter2"), { references: 0, onlyOneReference: false });
    assert.equal(mentionsReference("https://${env:HOST}/"), true);
    assert.equal(mentionsReference("{path}.png"), false);
    assert.equal(mentionsReference("$${env:X}"), false);
  });

  test("resolves from the environment and from files", (t) => {
    const projectDir = tempProject(t, { "secrets/token.txt": "s3cret\n", "secrets/crlf.txt": "line\r\n" });
    const sources = { env: { USER_NAME: "reader", EMPTY: "" }, projectDir };
    assert.equal(resolveSecretString("${env:USER_NAME}", sources).reveal(), "reader");
    assert.equal(resolveSecretString("Bearer ${file:secrets/token.txt}", sources).reveal(), "Bearer s3cret");
    assert.equal(resolveSecretString("${file:secrets/crlf.txt}", sources).reveal(), "line");
    assert.equal(resolveSecretString("no references", sources).reveal(), "no references");
  });

  test("a missing secret names the reference and no value", (t) => {
    const projectDir = tempProject(t, {});
    const sources = { env: { OTHER: "hunter2", EMPTY: "" }, projectDir };
    for (const reference of ["${env:MISSING}", "${env:EMPTY}", "${file:nowhere.txt}"]) {
      assert.throws(
        () => resolveSecretString(`x${reference}`, sources),
        (error: unknown) => {
          assert.ok(error instanceof SecretError);
          assert.equal(error.reference, reference);
          assert.ok(error.message.includes(reference));
          assert.ok(!error.message.includes("hunter2"));
          return true;
        },
      );
    }
  });

  test("a resolved secret never prints its value", () => {
    const secret = new Secret("hunter2");
    assert.equal(secret.reveal(), "hunter2");
    assert.equal(String(secret), "[secret]");
    assert.equal(`${secret}`, "[secret]");
    assert.equal(JSON.stringify({ password: secret }), '{"password":"[secret]"}');
    assert.equal(inspect(secret), "[secret]");
    assert.equal(inspect({ nested: [secret] }), "{ nested: [ [secret] ] }");
    assert.deepEqual(Object.keys(secret), []);
  });
});
