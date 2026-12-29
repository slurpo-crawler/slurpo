// A map in memory in place of the store's `paths` table, with the rules that
// docs/spec/state-store.md, section 6, gives for `PathClaims`. Not a test file.

import assert from "node:assert/strict";
import { claim } from "../../src/core/naming/claim.ts";
import { isPage } from "../../src/core/naming/media-types.ts";
import { fold, isWellFormedPath } from "../../src/core/naming/fold.ts";
import { type PathClaims, type PathHolder, StoreStateError, type UrlId } from "../../src/core/store/api.ts";

export interface SavedUrl {
  url: string;
  mediaType: string | null;
}

export class MemoryClaims implements PathClaims {
  readonly #urls: string[] = [];
  readonly #ids = new Map<string, UrlId>();
  readonly #byKey = new Map<string, PathHolder>();
  readonly #byId = new Map<UrlId, PathHolder>();
  /** Every call that changed something, in order. */
  readonly log: string[] = [];

  /** The id of a URL, given on first use. */
  id(url: string): UrlId {
    let id = this.#ids.get(url);
    if (id === undefined) {
      id = this.#urls.push(url);
      this.#ids.set(url, id);
    }
    return id;
  }

  /** What a fetch job does with a complete answer. */
  save({ url, mediaType }: SavedUrl, folder = false): void {
    claim(this, { id: this.id(url), url, mediaType, page: isPage(mediaType) }, folder);
  }

  /** The end of a finished crawl: every path claimed so far is fixed. */
  fixAll(): void {
    for (const holder of [...this.#byKey.values()]) this.#put({ ...holder, fixed: true });
  }

  /** Each URL that holds a path, with the path. In URL order, so two states compare with `deepEqual`. */
  paths(): Record<string, string> {
    return Object.fromEntries(this.holders().map((holder) => [holder.url, holder.path]));
  }

  holders(): PathHolder[] {
    return [...this.#byId.values()].sort((a, b) => (a.url < b.url ? -1 : 1));
  }

  pathOf(url: string): string | undefined {
    return this.held(this.id(url))?.path;
  }

  holder(key: string): PathHolder | null {
    return copy(this.#byKey.get(key));
  }

  held(id: UrlId): PathHolder | null {
    return copy(this.#byId.get(id));
  }

  take(id: UrlId, c: { path: string; candidate: number; mediaType: string | null; page: boolean; wanted?: string }): void {
    const url = this.#urls[id - 1];
    if (url === undefined) throw new StoreStateError(`no URL ${id}`);
    if (!isWellFormedPath(c.path)) throw new StoreStateError(`not a path: ${c.path}`);
    const key = fold(c.path);
    const holder = this.#byKey.get(key);
    if (holder !== undefined && holder.id !== id) throw new StoreStateError(`${key} is held by ${holder.url}`);
    this.#drop(id);
    this.#put({ id, url, path: c.path, key, candidate: c.candidate, mediaType: c.mediaType, page: c.page, fixed: false, wanted: c.wanted ?? null });
    this.log.push(`take ${url} ${c.path}`);
  }

  vacate(id: UrlId): void {
    if (this.#drop(id)) this.log.push(`vacate ${this.#urls[id - 1]}`);
  }

  losers(key: string): PathHolder[] {
    return [...this.#byKey.values()].filter((holder) => !holder.fixed && holder.wanted === key).map((holder) => ({ ...holder }));
  }

  handOver(from: UrlId, to: UrlId): void {
    const holder = this.#byId.get(from);
    const url = this.#urls[to - 1];
    assert.ok(holder !== undefined && url !== undefined);
    this.#drop(from);
    this.#put({ ...holder, id: to, url });
    this.log.push(`handOver ${holder.url} ${url}`);
  }

  #put(holder: PathHolder): void {
    this.#byKey.set(holder.key, holder);
    this.#byId.set(holder.id, holder);
  }

  #drop(id: UrlId): boolean {
    const holder = this.#byId.get(id);
    if (holder === undefined) return false;
    this.#byId.delete(id);
    this.#byKey.delete(holder.key);
    return true;
  }
}

const copy = (holder: PathHolder | undefined): PathHolder | null => (holder === undefined ? null : { ...holder });

/** The paths after these URLs were saved in this order, in an empty site. */
export function claimAll(urls: readonly SavedUrl[], folder = false): MemoryClaims {
  const claims = new MemoryClaims();
  for (const url of urls) claims.save(url, folder);
  return claims;
}

/** Every order of a list. */
export function* orders<T>(items: readonly T[]): Generator<T[]> {
  if (items.length === 0) yield [];
  for (const [index, item] of items.entries()) {
    for (const rest of orders([...items.slice(0, index), ...items.slice(index + 1)])) yield [item, ...rest];
  }
}
