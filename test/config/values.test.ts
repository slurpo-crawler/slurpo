import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  checkCron,
  checkHttpUrl,
  checkName,
  checkPath,
  checkPlaceholders,
  checkRegex,
  checkTimeZone,
  parseDimensions,
  parseDuration,
  parsePercent,
  parseSize,
  scanPlaceholders,
} from "../../src/core/config/values.ts";

describe("value types", () => {
  test("durations", () => {
    assert.equal(parseDuration("500ms"), 500);
    assert.equal(parseDuration("30s"), 30_000);
    assert.equal(parseDuration("5m"), 300_000);
    assert.equal(parseDuration("4h"), 14_400_000);
    assert.equal(parseDuration("7d"), 604_800_000);
    assert.equal(parseDuration("0s"), 0);
    for (const bad of ["5", "5 m", "1.5h", "1h30m", "05m", "-5m", "5M", "", "m", "5w"]) {
      assert.throws(() => parseDuration(bad), TypeError, bad);
    }
  });

  test("sizes use multiples of 1,024", () => {
    assert.equal(parseSize("512B"), 512);
    assert.equal(parseSize("20KB"), 20 * 1024);
    assert.equal(parseSize("50MB"), 50 * 1024 * 1024);
    assert.equal(parseSize("2GB"), 2 * 1024 ** 3);
    for (const bad of ["20", "20kb", "20 KB", "1.5MB", "20K", "20TB", ""]) {
      assert.throws(() => parseSize(bad), TypeError, bad);
    }
  });

  test("percentages", () => {
    assert.equal(parsePercent("50%"), 0.5);
    assert.equal(parsePercent("0%"), 0);
    assert.equal(parsePercent("100%"), 1);
    assert.equal(parsePercent("2.5%"), 0.025);
    for (const bad of ["50", "101%", "100.5%", "-1%", "%", "5 %"]) {
      assert.throws(() => parsePercent(bad), TypeError, bad);
    }
  });

  test("dimensions", () => {
    assert.deepEqual(parseDimensions("1280x800"), { width: 1280, height: 800 });
    for (const bad of ["1280", "1280X800", "0x800", "1280x", "1280 x 800"]) {
      assert.throws(() => parseDimensions(bad), TypeError, bad);
    }
  });

  test("names", () => {
    for (const good of ["docs", "page-text", "nightly-3am", "a", "0day", "a_b", "x".repeat(63)]) {
      assert.equal(checkName(good), null, good);
    }
    for (const bad of ["", "Docs", "-docs", "_docs", "my site", "a.b", "a/b", "x".repeat(64), "con", "nul", "com1", "lpt9"]) {
      assert.notEqual(checkName(bad), null, bad);
    }
  });

  test("regular expressions are JavaScript syntax with the u flag", () => {
    assert.equal(checkRegex("/wp-(admin|login|json)\\b"), null);
    assert.equal(checkRegex("[?&](replytocom|share)="), null);
    assert.equal(checkRegex("(?i:/Chapter/)"), null);
    assert.equal(checkRegex("^https://example\\.com/(?!private/)"), null);
    assert.match(checkRegex("/chapter(") ?? "", /Unterminated group/);
    assert.notEqual(checkRegex("[a-"), null);
    assert.notEqual(checkRegex("a{2,1}"), null);
  });

  test("paths", () => {
    assert.equal(checkPath("mirrors/docs"), null);
    assert.equal(checkPath("../shared/presets.yaml"), null);
    assert.equal(checkPath("/data/mirrors"), null);
    assert.equal(checkPath("C:/data/mirrors"), null);
    assert.notEqual(checkPath(""), null);
    assert.notEqual(checkPath("mirrors\\docs"), null);
    assert.notEqual(checkPath("/data/mirrors", { relativeOnly: true }), null);
    assert.notEqual(checkPath("C:/data", { relativeOnly: true }), null);
    assert.equal(checkPath("sites/docs.yaml", { relativeOnly: true }), null);
  });

  test("URLs", () => {
    assert.equal(checkHttpUrl("https://docs.example.com/"), null);
    assert.equal(checkHttpUrl("http://example.com:8080/a?b=c"), null);
    assert.notEqual(checkHttpUrl("docs.example.com"), null);
    assert.notEqual(checkHttpUrl("ftp://example.com/"), null);
    assert.notEqual(checkHttpUrl("https://user:secret@example.com/"), null);
  });

  test("time zones", () => {
    assert.equal(checkTimeZone("Asia/Ho_Chi_Minh"), null);
    assert.equal(checkTimeZone("UTC"), null);
    assert.notEqual(checkTimeZone("Mars/Olympus"), null);
  });

  test("placeholders", () => {
    assert.deepEqual(scanPlaceholders("{input} to {output}"), { names: ["input", "output"], errors: [] });
    assert.deepEqual(scanPlaceholders("{{literal}} {path}.txt"), { names: ["path"], errors: [] });
    assert.equal(scanPlaceholders("{oops").errors.length, 1);
    assert.equal(scanPlaceholders("oops}").errors.length, 1);
    assert.equal(scanPlaceholders("{Not Valid}").errors.length, 2);
    assert.equal(checkPlaceholders("{path}.png", ["path"]), null);
    assert.match(checkPlaceholders("{input}", ["path"]) ?? "", /Unknown placeholder \{input\}\. Allowed here: \{path\}\./);
    assert.match(checkPlaceholders("{x}", []) ?? "", /No placeholders are allowed here/);
  });
});

describe("cron expressions", () => {
  const good = [
    "17 3 * * *",
    "*/15 * * * *",
    "0 0 1 1 *",
    "0 9-17 * * 1-5",
    "0 0 * * 0",
    "0 0 * * 7",
    "0 0 * jan,jul mon-fri",
    "5,35 0-23/2 1,15 * *",
    "  0   12 * * SUN ",
    "59 23 31 12 6",
    "0-59/5 * * * *",
  ];
  const bad = [
    "",
    "* * * *",
    "* * * * * *",
    "@daily",
    "60 * * * *",
    "* 24 * * *",
    "* * 0 * *",
    "* * 32 * *",
    "* * * 13 *",
    "* * * * 8",
    "*/0 * * * *",
    "5-1 * * * *",
    "a * * * *",
    "* * * * mon-",
    "1,,2 * * * *",
    "* * ? * *",
    "* * L * *",
    "* * * * 1#2",
    "1/2/3 * * * *",
  ];
  test("accepts five-field expressions", () => {
    for (const expression of good) assert.equal(checkCron(expression), null, expression);
  });
  test("refuses everything else with a reason", () => {
    for (const expression of bad) assert.equal(typeof checkCron(expression), "string", expression);
  });
  test("names the field", () => {
    assert.match(checkCron("0 25 * * *") ?? "", /hour field "25".*outside 0 to 23/);
    assert.match(checkCron("0 0 * * *  *") ?? "", /has 6/);
  });
});
