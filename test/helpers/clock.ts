// A Clock for tests of pacing and retries, so no test waits for real time.
// See docs/spec/engine.md, section 4.7.

import type { Clock } from "../../src/core/clock.ts";

export interface FakeClockOptions {
  /** Where `now()` starts. Default: 2026-01-01T00:00:00Z. */
  now?: number;
  /** Where `mono()` starts. Default: 0. */
  mono?: number;
  /** What `random()` returns: one number, or a function called each time. Default: 0, so jitter adds nothing. */
  random?: number | (() => number);
  /**
   * False (the default): `sleep` returns at once and adds to the time.
   * True: `sleep` waits until the test moves the time with `advance` or `runAll`.
   * Use it when several things wait at once and the order they wake in matters.
   */
  manual?: boolean;
}

export interface FakeClock extends Clock {
  /** Every sleep that was asked for, in milliseconds, in the order of the calls. */
  readonly sleeps: number[];
  /** How many sleeps are waiting. Always 0 unless `manual`. */
  readonly pending: number;
  /**
   * Moves the time forward by `ms`. With `manual`, wakes each sleep that falls
   * due on the way, in the order of its time, and lets the code that waited
   * run before the next one wakes.
   */
  advance(ms: number): Promise<void>;
  /**
   * With `manual`: wakes waiting sleeps one after the other, moving the time to
   * each, until none is left. Stops with an error after `limit` sleeps, which
   * is a loop that never ends. Default limit: 100,000.
   */
  runAll(limit?: number): Promise<void>;
}

const START = Date.UTC(2026, 0, 1);

interface Sleeper {
  at: number;
  order: number;
  wake(): void;
}

/** Lets everything that is ready to run do so: promise reactions, and what they schedule. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * A `Clock` that the test owns. `now()` and `mono()` move together and only
 * when the test or a sleep moves them. By default `sleep` returns at once and
 * adds its length to the time, so the time read afterwards is the time the
 * real clock would show.
 */
export function fakeClock(options: FakeClockOptions = {}): FakeClock {
  let elapsed = 0;
  let order = 0;
  const nowStart = options.now ?? START;
  const monoStart = options.mono ?? 0;
  const random = options.random ?? 0;
  const manual = options.manual === true;
  const sleeps: number[] = [];
  const waiting: Sleeper[] = [];

  const earliest = (): Sleeper | undefined => {
    let first: Sleeper | undefined;
    for (const sleeper of waiting) {
      if (first === undefined || sleeper.at < first.at || (sleeper.at === first.at && sleeper.order < first.order)) first = sleeper;
    }
    return first;
  };
  const wake = (sleeper: Sleeper): void => {
    waiting.splice(waiting.indexOf(sleeper), 1);
    elapsed = Math.max(elapsed, sleeper.at);
    sleeper.wake();
  };

  return {
    now: () => nowStart + elapsed,
    mono: () => monoStart + elapsed,
    random: () => (typeof random === "function" ? random() : random),
    sleep(ms, signal) {
      const length = Number.isFinite(ms) ? Math.max(0, ms) : 0;
      sleeps.push(length);
      if (signal?.aborted) return Promise.reject(signal.reason);
      if (!manual) {
        elapsed += length;
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        order += 1;
        const sleeper: Sleeper = {
          at: elapsed + length,
          order,
          wake: () => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          },
        };
        const onAbort = (): void => {
          const at = waiting.indexOf(sleeper);
          if (at !== -1) waiting.splice(at, 1);
          reject(signal?.reason);
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        waiting.push(sleeper);
      });
    },
    sleeps,
    get pending() {
      return waiting.length;
    },
    async advance(ms) {
      const target = elapsed + Math.max(0, ms);
      await settle();
      for (let next = earliest(); next !== undefined && next.at <= target; next = earliest()) {
        wake(next);
        await settle();
      }
      elapsed = target;
    },
    async runAll(limit = 100_000) {
      await settle();
      let woken = 0;
      for (let next = earliest(); next !== undefined; next = earliest()) {
        woken += 1;
        if (woken > limit) throw new Error(`fakeClock.runAll: still sleeping after ${limit} sleeps. Something sleeps in a loop that never ends.`);
        wake(next);
        await settle();
      }
    },
  };
}
