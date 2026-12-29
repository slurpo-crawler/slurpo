import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { systemClock } from "../../src/core/clock.ts";
import { fakeClock } from "../helpers.ts";

describe("systemClock", () => {
  test("now is the time of the machine, and mono never goes back", () => {
    const before = Date.now();
    const now = systemClock.now();
    assert.ok(now >= before && now <= Date.now());
    const first = systemClock.mono();
    assert.ok(systemClock.mono() >= first);
  });

  test("sleep waits about as long as asked", async () => {
    const start = systemClock.mono();
    await systemClock.sleep(30);
    // A timer may fire a little early by the clock it is measured with, most of all on Windows.
    assert.ok(systemClock.mono() - start >= 20, `slept ${systemClock.mono() - start} ms`);
  });

  test("sleep of 0, of less, and of something that is not a number comes back", async () => {
    await systemClock.sleep(0);
    await systemClock.sleep(-5);
    await systemClock.sleep(Number.NaN);
  });

  test("sleep ends at once with the signal's reason when the signal fires", async () => {
    const controller = new AbortController();
    const reason = new Error("stopped");
    const start = systemClock.mono();
    const sleeping = systemClock.sleep(60_000, controller.signal);
    controller.abort(reason);
    await assert.rejects(sleeping, (error) => error === reason);
    assert.ok(systemClock.mono() - start < 5_000);
  });

  test("sleep does not start when the signal has fired already", async () => {
    await assert.rejects(systemClock.sleep(60_000, AbortSignal.abort(new Error("already"))), /already/);
  });

  test("random is from 0 up to 1", () => {
    for (let i = 0; i < 100; i += 1) {
      const value = systemClock.random();
      assert.ok(value >= 0 && value < 1);
    }
  });
});

describe("fakeClock", () => {
  test("sleep returns at once and adds to the time", async () => {
    const clock = fakeClock();
    const real = Date.now();
    const [now, mono] = [clock.now(), clock.mono()];
    await clock.sleep(90_000);
    await clock.sleep(250);
    assert.equal(clock.mono() - mono, 90_250);
    assert.equal(clock.now() - now, 90_250);
    assert.deepEqual(clock.sleeps, [90_000, 250]);
    assert.ok(Date.now() - real < 5_000, "and no real time passed");
  });

  test("starts at a fixed time unless told otherwise", () => {
    assert.deepEqual([fakeClock().now(), fakeClock().mono()], [Date.UTC(2026, 0, 1), 0]);
    const clock = fakeClock({ now: 1_000, mono: 50 });
    assert.deepEqual([clock.now(), clock.mono()], [1_000, 50]);
  });

  test("random is 0 unless told otherwise, so jitter adds nothing", () => {
    assert.equal(fakeClock().random(), 0);
    assert.equal(fakeClock({ random: 0.5 }).random(), 0.5);
    const values = [0.1, 0.9];
    const clock = fakeClock({ random: () => values.shift() ?? 0 });
    assert.deepEqual([clock.random(), clock.random(), clock.random()], [0.1, 0.9, 0]);
  });

  test("a sleep with a signal that has fired is refused and adds nothing", async () => {
    const clock = fakeClock();
    await assert.rejects(clock.sleep(1_000, AbortSignal.abort(new Error("stop"))), /stop/);
    assert.equal(clock.mono(), 0);
  });

  test("a sleep of less than nothing adds nothing", async () => {
    const clock = fakeClock();
    await clock.sleep(-10);
    await clock.sleep(Number.NaN);
    assert.equal(clock.mono(), 0);
  });

  test("advance moves the time", async () => {
    const clock = fakeClock();
    await clock.advance(86_400_000);
    assert.equal(clock.now(), Date.UTC(2026, 0, 2));
    assert.equal(clock.mono(), 86_400_000);
    assert.equal(clock.pending, 0);
  });
});

describe("fakeClock with manual: true", () => {
  test("a sleep waits until the test moves the time past it", async () => {
    const clock = fakeClock({ manual: true });
    let woke = false;
    const sleeping = clock.sleep(1_000).then(() => {
      woke = true;
    });
    await clock.advance(999);
    assert.deepEqual([woke, clock.pending, clock.mono()], [false, 1, 999]);
    await clock.advance(1);
    assert.deepEqual([woke, clock.pending, clock.mono()], [true, 0, 1_000]);
    await sleeping;
  });

  test("sleeps wake in the order of their time, and at the same time in the order they were asked for", async () => {
    const clock = fakeClock({ manual: true });
    const woke: string[] = [];
    const sleep = (name: string, ms: number): Promise<void> =>
      clock.sleep(ms).then(() => {
        woke.push(`${name}@${clock.mono()}`);
      });
    const all = Promise.all([sleep("c", 300), sleep("a", 100), sleep("b1", 200), sleep("b2", 200)]);
    await clock.advance(1_000);
    await all;
    assert.deepEqual(woke, ["a@100", "b1@200", "b2@200", "c@300"]);
    assert.equal(clock.mono(), 1_000);
  });

  test("code that sleeps again after it woke is carried on in the same advance", async () => {
    const clock = fakeClock({ manual: true });
    const starts: number[] = [];
    const worker = (async () => {
      for (let i = 0; i < 4; i += 1) {
        starts.push(clock.mono());
        await clock.sleep(1_000);
      }
    })();
    await clock.advance(2_500);
    assert.deepEqual(starts, [0, 1_000, 2_000]);
    await clock.runAll();
    await worker;
    assert.deepEqual(starts, [0, 1_000, 2_000, 3_000]);
    assert.equal(clock.mono(), 4_000);
  });

  test("a signal ends a waiting sleep with its reason, and the sleep no longer counts", async () => {
    const clock = fakeClock({ manual: true });
    const controller = new AbortController();
    const sleeping = clock.sleep(1_000, controller.signal);
    assert.equal(clock.pending, 1);
    controller.abort(new Error("stop"));
    await assert.rejects(sleeping, /stop/);
    assert.equal(clock.pending, 0);
    await clock.runAll();
    assert.equal(clock.mono(), 0);
  });

  test("runAll stops a loop that never ends", async () => {
    const clock = fakeClock({ manual: true });
    const controller = new AbortController();
    const forever = (async () => {
      for (;;) await clock.sleep(10, controller.signal);
    })().catch(() => {});
    await assert.rejects(clock.runAll(50), /still sleeping after 50 sleeps/);
    controller.abort(new Error("enough"));
    await forever;
  });
});
