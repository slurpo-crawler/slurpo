// The claim routine on the store's primitives: docs/spec/naming.md, sections 5
// and 6, and docs/spec/state-store.md, section 6. A map in memory stands in
// for the store.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { candidates } from "../../src/core/naming/candidates.ts";
import { claim, giveUp, NoFreePathError, reclaim, sameCandidates } from "../../src/core/naming/claim.ts";
import { fold } from "../../src/core/naming/fold.ts";
import { MemoryClaims, type SavedUrl } from "./memory-claims.ts";

const H = "https://example.com";
const html = (path: string): SavedUrl => ({ url: `${H}${path}`, mediaType: "text/html" });
const png = (path: string): SavedUrl => ({ url: `${H}${path}`, mediaType: "image/png" });
const at = (claims: MemoryClaims, path: string): string | undefined => claims.pathOf(`${H}${path}`)?.replace("example.com/", "");
const held = (claims: MemoryClaims, path: string) => claims.held(claims.id(`${H}${path}`));

const MARKED_INDEX = "index~dcacb08db928.html"; // row G1b
const MARKED_LOGO = "Logo~da67034adaf9.png"; // row G7a

describe("claim", () => {
  test("takes the plain path when it is free, and records the claim", () => {
    const claims = new MemoryClaims();
    claims.save({ url: `${H}/Photo`, mediaType: "image/jpg; q=1" });
    assert.deepEqual(held(claims, "/Photo"), {
      id: 1,
      url: `${H}/Photo`,
      path: "example.com/Photo.jpg",
      key: "example.com/photo.jpg",
      candidate: 0,
      mediaType: "image/jpeg",
      page: false,
      fixed: false,
      wanted: null,
    });
  });

  test("a lower-ranked URL takes its marked path and records what it wanted", () => {
    const claims = new MemoryClaims();
    claims.save(html("/"));
    claims.save(html("/index.html"));
    const loser = held(claims, "/index.html");
    assert.equal(loser?.path, `example.com/${MARKED_INDEX}`);
    assert.equal(loser?.candidate, 1);
    assert.equal(loser?.wanted, "example.com/index.html");
  });

  test("a higher-ranked URL displaces the holder: vacate, take, then the old holder's take", () => {
    const claims = new MemoryClaims();
    claims.save(html("/index.html"));
    claims.log.length = 0;
    claims.save(html("/"));
    assert.deepEqual(claims.log, [`vacate ${H}/index.html`, `take ${H}/ example.com/index.html`, `take ${H}/index.html example.com/${MARKED_INDEX}`]);
    assert.equal(held(claims, "/index.html")?.wanted, "example.com/index.html");
    assert.equal(held(claims, "/")?.wanted, null);
  });

  test("names that differ by letter case or Unicode form collide on every system", () => {
    const claims = new MemoryClaims();
    claims.save(png("/Logo.png"));
    claims.save(png("/logo.png"));
    assert.equal(at(claims, "/logo.png"), "logo.png");
    assert.equal(at(claims, "/Logo.png"), MARKED_LOGO);
  });

  test("a URL that holds its path already changes nothing", () => {
    const claims = new MemoryClaims();
    for (const url of [html("/index.html"), html("/")]) claims.save(url);
    claims.log.length = 0;
    for (const url of [html("/index.html"), html("/")]) claims.save(url);
    assert.deepEqual(claims.log, []);
  });

  test("when the other scheme holds the path nothing happens: the caller hands over or records an alias", () => {
    const claims = new MemoryClaims();
    claims.save({ url: "http://example.com/a", mediaType: "text/html" });
    claims.log.length = 0;
    claims.save({ url: "https://example.com/a", mediaType: "text/html" });
    assert.deepEqual(claims.log, []);
    assert.equal(claims.pathOf("https://example.com/a"), undefined);
  });

  test("starts at the candidate it is told to, and records the plain path as wanted", () => {
    const claims = new MemoryClaims();
    const url = `${H}/index.html`;
    claim(claims, { id: claims.id(url), url, mediaType: "text/html", page: true }, false, 1);
    assert.equal(at(claims, "/index.html"), MARKED_INDEX);
    assert.equal(held(claims, "/index.html")?.wanted, "example.com/index.html");
  });

  /** Puts another URL on a path, as only a hash collision could. */
  const occupy = (claims: MemoryClaims, path: string, owner: string): void => claims.take(claims.id(owner), { path, candidate: 1, mediaType: "text/html", page: true });

  test("goes on to the path with 24 hash characters, and then fails without a shared file", () => {
    const [plain, marked, long] = candidates({ url: `${H}/b`, mediaType: "text/html", page: true, folder: false }).paths as [string, string, string];
    const claims = new MemoryClaims();
    occupy(claims, plain, `${H}/z1/`);
    occupy(claims, marked, `${H}/z2/`);
    claims.fixAll();
    claims.save(html("/b"));
    assert.equal(claims.pathOf(`${H}/b`), long);
    assert.equal(held(claims, "/b")?.candidate, 2);
    assert.equal(held(claims, "/b")?.wanted, fold(plain));

    const full = new MemoryClaims();
    for (const [index, path] of [plain, marked, long].entries()) occupy(full, path, `${H}/z${index}/`);
    full.fixAll();
    assert.throws(
      () => full.save(html("/b")),
      (error) => error instanceof NoFreePathError && error.url === `${H}/b` && error.message === `no free path for ${H}/b`,
    );
  });
});

describe("a fixed path", () => {
  test("stays when a better-ranked URL arrives, which takes its marked path", () => {
    const claims = new MemoryClaims();
    claims.save(png("/Logo.png"));
    claims.fixAll();
    claims.save(png("/logo.png"));
    assert.equal(at(claims, "/Logo.png"), "Logo.png");
    assert.match(at(claims, "/logo.png") as string, /^logo~[0-9a-f]{12}\.png$/);
  });

  test("stays when its own URL claims again, whatever is free", () => {
    const claims = new MemoryClaims();
    claims.save(html("/"));
    claims.save(html("/index.html"));
    claims.fixAll();
    claims.vacate(claims.id(`${H}/`));
    claims.save(html("/index.html"));
    claims.save({ url: `${H}/index.html`, mediaType: "application/pdf" });
    assert.equal(at(claims, "/index.html"), MARKED_INDEX);
  });
});

describe("giving up a path", () => {
  test("lets the best loser have it, and leaves the others where they are", () => {
    const claims = new MemoryClaims();
    for (const path of ["/docs/", "/docs/index", "/docs/index.html"]) claims.save(html(path));
    giveUp(claims, claims.id(`${H}/docs/`), false);
    assert.equal(at(claims, "/docs/"), undefined);
    assert.equal(at(claims, "/docs/index.html"), "docs/index.html");
    assert.equal(at(claims, "/docs/index"), "docs/index~eafa78c89d81.html"); // row G2c
    assert.equal(held(claims, "/docs/index.html")?.wanted, null);
    assert.equal(held(claims, "/docs/index")?.wanted, "example.com/docs/index.html");
  });

  test("does not touch a loser whose path is fixed", () => {
    const claims = new MemoryClaims();
    claims.save(html("/"));
    claims.save(html("/index.html"));
    claims.fixAll();
    giveUp(claims, claims.id(`${H}/`), false);
    assert.equal(at(claims, "/index.html"), MARKED_INDEX);
  });

  test("does nothing for a URL without a path", () => {
    const claims = new MemoryClaims();
    giveUp(claims, claims.id(`${H}/`), false);
    assert.deepEqual(claims.log, []);
  });

  test("reclaim does the same for the ids the store returns, and passes over those without a path", () => {
    const claims = new MemoryClaims();
    for (const path of ["/", "/index.html", "/index"]) claims.save(html(path));
    const ids = claims.losers("example.com/index.html").map((loser) => loser.id);
    assert.equal(ids.length, 2);
    claims.vacate(claims.id(`${H}/`)); // what `redirected` and the others do in the store
    reclaim(claims, [...ids, claims.id(`${H}/nowhere`)], false);
    assert.equal(at(claims, "/index.html"), "index.html");
    assert.match(at(claims, "/index") as string, /^index~/);
  });
});

describe("a media type that changes before the path is fixed", () => {
  test("moves the URL when the candidates change, and frees the old path for its losers", () => {
    const claims = new MemoryClaims();
    claims.save(html("/a.html"));
    claims.save(html("/a"));
    assert.match(at(claims, "/a") as string, /^a~/);
    claims.save({ url: `${H}/a.html`, mediaType: "application/pdf" });
    assert.equal(at(claims, "/a.html"), "a.html.pdf");
    assert.equal(at(claims, "/a"), "a.html");
  });

  test("changes nothing when the candidates stay the same", () => {
    const claims = new MemoryClaims();
    claims.save({ url: `${H}/feed.xml`, mediaType: "application/xml" });
    claims.log.length = 0;
    claims.save({ url: `${H}/feed.xml`, mediaType: "application/rss+xml" });
    assert.deepEqual(claims.log, []);
  });

  test("sameCandidates tells the two cases apart, for the caller that has to give up a fixed path", () => {
    const claims = new MemoryClaims();
    claims.save(html("/a"));
    const holder = held(claims, "/a");
    assert.ok(holder);
    assert.equal(sameCandidates(holder, "text/html", true, false), true);
    assert.equal(sameCandidates(holder, "text/html", true, true), true, "the setting alone is no reason to move");
    assert.equal(sameCandidates(holder, "application/pdf", false, false), false);
  });

  test("two schemes: the https answer has another type, so the path is handed over, given up and claimed again", () => {
    const claims = new MemoryClaims();
    const [http, https] = ["http://example.com/a", "https://example.com/a"] as const;
    claims.save({ url: http, mediaType: "text/html" });
    claims.save(html("/a.html")); // displaces it
    claims.save(html("/b"));
    claims.handOver(claims.id(http), claims.id(https));
    giveUp(claims, claims.id(https), false);
    claims.save({ url: https, mediaType: "image/png" });
    assert.deepEqual(claims.paths(), { [`${H}/a`]: "example.com/a.png", [`${H}/a.html`]: "example.com/a.html", [`${H}/b`]: "example.com/b.html" });
  });
});

describe("a changed setting", () => {
  test("applies only to URLs without a path", () => {
    const claims = new MemoryClaims();
    claims.save(html("/a"), false);
    claims.save(html("/a"), true); // an interrupted job, continued with the new setting
    claims.save(html("/b"), true);
    assert.equal(at(claims, "/a"), "a.html");
    assert.equal(at(claims, "/b"), "b/index.html");
  });

  test("a URL that is displaced under the new setting starts from the first of its new candidates", () => {
    const claims = new MemoryClaims();
    claims.save(html("/a"), false);
    claims.save(html("/a.html"), true);
    assert.equal(at(claims, "/a.html"), "a.html");
    assert.equal(at(claims, "/a"), "a/index.html");
  });
});
