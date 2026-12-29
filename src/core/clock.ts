// The clock. Every wait and every random number of the engine goes through a
// Clock, so tests need not wait and can choose the jitter (urls-and-rules.md,
// section 11). The engine gets one from the command that runs it; tests pass
// `fakeClock()` from test/helpers/.
//
// See docs/spec/engine.md, section 1 ("Shared types").

import { performance } from "node:perf_hooks";

export interface Clock {
  /** Milliseconds since 1970-01-01 UTC, for stored times. */
  now(): number;
  /** Milliseconds on a clock that never jumps, for pacing. Only differences mean anything. */
  mono(): number;
  /**
   * Resolves after `ms` milliseconds; at the next turn of the event loop when
   * `ms` is 0 or less. Rejects with the signal's reason as soon as the signal
   * fires, or at once when it has fired already.
   */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  /** A number from 0 up to, not including, 1, for jitter. */
  random(): number;
}

/** The longest delay a Node timer takes. A longer one would fire after 1 ms. */
const LONGEST_TIMER = 2_147_483_647;

/** The clock of the machine. */
export const systemClock: Clock = {
  now: () => Date.now(),
  mono: () => performance.now(),
  sleep(ms, signal) {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      let left = Number.isFinite(ms) ? Math.max(0, ms) : 0;
      let timer: NodeJS.Timeout;
      const onAbort = (): void => {
        clearTimeout(timer);
        reject(signal?.reason);
      };
      const wait = (): void => {
        const step = Math.min(left, LONGEST_TIMER);
        left -= step;
        timer = setTimeout(() => {
          if (left > 0) {
            wait();
            return;
          }
          signal?.removeEventListener("abort", onAbort);
          resolve();
        }, step);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      wait();
    });
  },
  random: () => Math.random(),
};
