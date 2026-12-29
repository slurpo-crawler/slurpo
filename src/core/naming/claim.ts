// Which URL gets which path. See docs/spec/naming.md, sections 5 and 6, and
// `claimPaths` in docs/spec/state-store.md, section 6.
//
// Every function here runs inside one call of `claimPaths`, which is one
// transaction: when one throws, nothing is written. Who gets a path is decided
// by the rank of the URLs, never by which came first, so the same set of URLs
// ends with the same paths in whatever order they claim.

import type { PathClaims, PathHolder, UrlId } from "../store/api.ts";
import { type Candidates, candidates, outranks } from "./candidates.ts";
import { fold } from "./fold.ts";
import { usualMediaType } from "./media-types.ts";

/** What a claim needs to know about a URL. A `PathHolder` is one too. */
export interface Claimant {
  id: UrlId;
  /** The normalised URL. */
  url: string;
  mediaType: string | null;
  page: boolean;
}

/**
 * Every candidate of a URL is held by a URL that keeps it. That needs two
 * 96-bit hashes to agree, so it is an internal error and ends the run.
 */
export class NoFreePathError extends Error {
  readonly url: string;

  constructor(url: string) {
    super(`no free path for ${url}`);
    this.name = "NoFreePathError";
    this.url = url;
  }
}

function candidatesOf(who: Claimant, folder: boolean): Candidates {
  return candidates({ url: who.url, mediaType: who.mediaType, page: who.page, folder });
}

/**
 * True when an answer with this media type leads to the same candidates as the
 * one the path was claimed with, so the URL can keep its path. When it is
 * false, the URL gives its path up (`giveUp`) and claims again: section 6,
 * "The one exception". A changed `ambiguous_as_folder` alone never makes it
 * false.
 */
export function sameCandidates(held: PathHolder, mediaType: string | null, page: boolean, folder: boolean): boolean {
  const before = candidatesOf(held, folder).paths;
  const now = candidatesOf({ id: held.id, url: held.url, mediaType, page }, folder).paths;
  return before.every((path, index) => path === now[index]) && before.length === now.length;
}

/**
 * Gives a URL the best of its candidates, from number `from` on, that is free
 * or held by a URL of lower rank whose path is not fixed. A URL that is
 * displaced claims again from its next candidate, in the same call.
 *
 * A URL that holds a path already:
 * - keeps it when it is fixed;
 * - keeps it when only the setting `folder` has changed since, because a
 *   setting applies to URLs without a path;
 * - moves when a better candidate is to be had, or when its media type now
 *   gives other candidates. The URLs that lost the old path to it then claim
 *   again.
 *
 * When the other scheme of the same URL holds a candidate, nothing happens.
 * The caller settles that case first, with `handOver` or an alias (section 8).
 */
export function claim(c: PathClaims, who: Claimant, folder: boolean, from: number = 0): void {
  const { id, paths, rank } = candidatesOf(who, folder);
  const held = c.held(who.id);
  if (held !== null) {
    if (held.fixed) return;
    if (!paths.includes(held.path) && sameCandidates(held, who.mediaType, who.page, folder)) return;
  }

  // The collision record: the first candidate this URL tried and did not get.
  let wanted = from > 0 && paths[0] !== undefined ? fold(paths[0]) : undefined;
  for (const [candidate, path] of paths.entries()) {
    if (candidate < from) continue;
    const key = fold(path);
    const holder = c.holder(key);
    let next: { holder: PathHolder; from: number } | null = null;
    if (holder !== null) {
      const theirs = candidatesOf(holder, folder);
      if (theirs.id === id) return;
      if (holder.fixed || !outranks(rank, theirs.rank)) {
        wanted ??= key;
        continue;
      }
      // A path that is not in the list was claimed under another setting. The
      // holder is about to have no path, so it starts again from the first.
      next = { holder, from: theirs.paths.indexOf(holder.path) + 1 };
      c.vacate(holder.id);
    }
    c.take(who.id, { path, candidate, mediaType: usualMediaType(who.mediaType), page: who.page, ...(wanted === undefined ? {} : { wanted }) });
    if (next !== null) claim(c, next.holder, folder, next.from);
    if (held !== null) reclaim(c, losersOf(c, held.key), folder);
    return;
  }
  throw new NoFreePathError(who.url);
}

const losersOf = (c: PathClaims, key: string): UrlId[] => c.losers(key).map((loser) => loser.id);

/**
 * Lets URLs claim again from their first candidate, because the path they
 * wanted came free. For the ids an outcome of the store returns as `reclaim`.
 * An id that holds no path is passed over.
 */
export function reclaim(c: PathClaims, ids: readonly UrlId[], folder: boolean): void {
  for (const id of ids) {
    const held = c.held(id);
    if (held !== null) claim(c, held, folder);
  }
}

/**
 * Section 6, "Giving up a path": the URL leaves its path, and every URL that
 * lost that path to it claims again. The result is as if the URL had never
 * claimed. Does nothing for a URL that holds no path.
 */
export function giveUp(c: PathClaims, id: UrlId, folder: boolean): void {
  const held = c.held(id);
  if (held === null) return;
  c.vacate(id);
  reclaim(c, losersOf(c, held.key), folder);
}
