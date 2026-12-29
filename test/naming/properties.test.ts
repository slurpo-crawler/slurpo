// Properties 1 to 6 of docs/spec/naming.md, section 12, on random sites.
// Property 7 is in real-files.test.ts. Every other site is "crowded": few
// different segments on one host, so that many URLs want a path that another
// one wants too.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { candidates } from "../../src/core/naming/candidates.ts";
import { giveUp } from "../../src/core/naming/claim.ts";
import { fold } from "../../src/core/naming/fold.ts";
import { isPage } from "../../src/core/naming/media-types.ts";
import { replaceUnassigned } from "../../src/core/naming/unassigned.ts";
import { claimAll, type MemoryClaims, type SavedUrl } from "./memory-claims.ts";
import { Random, randomSite } from "./random-urls.ts";
import { caseRows, collisionGroups } from "./spec-tables.ts";

const SITES = 300;

interface Site {
  urls: SavedUrl[];
  folder: boolean;
  random: Random;
  name: string;
}

function* sites(seed: number, count = SITES): Generator<Site> {
  const random = new Random(seed);
  for (let i = 0; i < count; i++) yield { urls: randomSite(random, i % 2 === 1 ? 24 : 12, i % 2 === 1), folder: i % 4 > 1, random, name: `seed ${seed}, site ${i}` };
}

const DEVICE_NAMES = new Set(["con", "prn", "aux", "nul", "conin$", "conout$", ...["com", "lpt"].flatMap((port) => [..."0123456789¹²³"].map((digit) => port + digit))]);

const hasExtension = (name: string): boolean => {
  const dot = name.lastIndexOf(".");
  return dot > 0 && /^[A-Za-z0-9]{1,12}$/.test(name.slice(dot + 1)) && /[A-Za-z]/.test(name.slice(dot + 1));
};

/** What is wrong with a path, by the list of property 4. Written from that list, not from the code. */
function faults(path: string): string[] {
  const found: string[] = [];
  const parts = path.split("/");
  if (parts.length < 2) found.push("fewer than two parts");
  if (path.length > 240) found.push("over 240 code units");
  for (const [index, part] of parts.entries()) {
    const isFile = index === parts.length - 1;
    const beforeDot = part.split(".")[0] as string;
    const afterDot = part.slice(beforeDot.length + 1);
    if (part === "") found.push("an empty part");
    if (Buffer.byteLength(part) > (index === 0 ? 100 : 200)) found.push("a part with too many bytes");
    for (const char of part) {
      const code = char.codePointAt(0) as number;
      if ('<>:"\\|?*'.includes(char) || code < 0x20 || (code >= 0x7f && code <= 0x9f)) found.push(`the character U+${code.toString(16)}`);
    }
    if (replaceUnassigned(part) !== part) found.push("an unassigned code point");
    if (part.endsWith(".") || part.endsWith(" ")) found.push("a dot or space at the end");
    if (DEVICE_NAMES.has(beforeDot.replace(/ +$/, "").toLowerCase())) found.push("a device name");
    if (beforeDot.length >= 3 && beforeDot.length <= 8 && /^.+~[0-9]+$/s.test(beforeDot) && !afterDot.includes(".") && afterDot.length <= 3) found.push("a Windows short name");
    if (part !== part.normalize("NFC")) found.push("not NFC");
    if (isFile && !hasExtension(part)) found.push("a file without an extension");
    if (!isFile && index > 0 && hasExtension(part)) found.push("a folder with an extension");
    if (!isFile && fold(part) !== part) found.push("a folder that is not folded");
    if (index === 0 && fold(part) === "_slurpo") found.push("Slurpo's own folder");
    if (index > 0 && !isFile && part === "_generated") found.push("Slurpo's own folder");
  }
  return found;
}

describe("properties of names", () => {
  test("1 and 3: every URL has a path, no two share one after folding, and no file is also a folder", () => {
    let displaced = 0;
    let total = 0;
    for (const { urls, folder, name } of sites(1)) {
      const holders = claimAll(urls, folder).holders();
      assert.equal(holders.length, urls.length, name);
      const keys = new Set(holders.map((holder) => fold(holder.path)));
      assert.equal(keys.size, urls.length, name);
      for (const key of keys) {
        const parts = key.split("/");
        while (parts.length > 1) {
          parts.pop();
          assert.equal(keys.has(parts.join("/")), false, `${name}: ${key} is under a file`);
        }
      }
      total += holders.length;
      displaced += holders.filter((holder) => holder.wanted !== null).length;
    }
    // The generator has to provoke collisions, or this proves nothing.
    assert.ok(displaced > total / 8, `only ${displaced} of ${total} URLs lost a path`);
  });

  test("2: any order gives the same assignment and the same collision record", () => {
    for (const { urls, folder, random, name } of sites(2)) {
      const expected = claimAll(urls, folder);
      const facts = (claims: MemoryClaims): unknown[] => claims.holders().map(({ url, path, candidate, wanted }) => [url, path, candidate, wanted]);
      for (let i = 0; i < 4; i++) assert.deepEqual(facts(claimAll(random.shuffled(urls), folder)), facts(expected), name);
    }
  });

  test("4: every candidate, not only the one that is taken, is a valid name on every system", () => {
    for (const { urls, folder } of sites(4)) {
      for (const { url, mediaType } of urls) {
        const { paths } = candidates({ url, mediaType, page: isPage(mediaType), folder });
        assert.ok(paths.length === 2 || paths.length === 3);
        for (const path of paths) assert.deepEqual(faults(path), [], `${url} -> ${path}`);
      }
    }
    for (const row of [...caseRows, ...collisionGroups.flatMap((group) => group.rows)]) assert.deepEqual(faults(row.path), [], row.number);
  });

  test("5: the same input gives the same output, and folding twice is folding once", () => {
    for (const { urls, folder } of sites(5)) {
      for (const { url, mediaType } of urls) {
        const input = { url, mediaType, page: isPage(mediaType), folder };
        const first = candidates(input);
        assert.deepEqual(candidates(input), first);
        const raw = decodeURIComponent(url.replace(/%(?:E9|ED%A0%80)/g, ""));
        for (const text of [...first.paths, raw]) assert.equal(fold(fold(text)), fold(text), JSON.stringify(text));
      }
    }
  });

  test("6: no later claim changes a fixed path, and the later ones are still free of order", () => {
    for (const { urls, folder, random, name } of sites(6)) {
      const split = random.below(urls.length + 1);
      const run = (later: SavedUrl[]): MemoryClaims => {
        const claims = claimAll(urls.slice(0, split), folder);
        claims.fixAll();
        for (const url of later) claims.save(url, folder);
        return claims;
      };
      const before = claimAll(urls.slice(0, split), folder).paths();
      const after = run(urls.slice(split)).paths();
      assert.equal(Object.keys(after).length, urls.length, name);
      for (const [url, path] of Object.entries(before)) assert.equal(after[url], path, name);
      for (let i = 0; i < 2; i++) assert.deepEqual(run(random.shuffled(urls.slice(split))).paths(), after, name);
    }
  });

  test("a path that is given up leaves the tree as if it had never been claimed", () => {
    for (const { urls, folder, random, name } of sites(7)) {
      const claims = claimAll(urls, folder);
      const leaving = random.shuffled(urls).slice(0, random.below(urls.length));
      for (const { url } of leaving) giveUp(claims, claims.id(url), folder);
      assert.deepEqual(claims.paths(), claimAll(urls.filter((url) => !leaving.includes(url)), folder).paths(), name);
    }
  });

  test("a media type that changes before the path is fixed leaves the tree of the last types", () => {
    for (const { urls, folder, random, name } of sites(8)) {
      const claims = claimAll(urls, folder);
      const last = new Map(urls.map((url) => [url.url, url]));
      for (const { url } of random.shuffled(urls).slice(0, 4)) {
        const changed = { url, mediaType: random.pick(urls).mediaType };
        last.set(url, changed);
        claims.save(changed, folder);
      }
      assert.deepEqual(claims.paths(), claimAll([...last.values()], folder).paths(), name);
    }
  });
});
