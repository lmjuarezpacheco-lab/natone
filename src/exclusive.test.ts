import { describe, expect, it } from "vitest";
import { REPEAT_GAP_MS, exclusive, isRepeat } from "./exclusive";

/** A task that finishes when the test says so. */
function pending() {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  return { done, finish };
}

describe("exclusive", () => {
  it("drops a second click while the first one is still running, and reports when it is busy", async () => {
    const busy: boolean[] = [];
    const run = exclusive((value) => busy.push(value));
    const first = pending();
    let calls = 0;
    const task = () => {
      calls += 1;
      return first.done;
    };
    const one = run(task);
    const two = run(task);
    expect(calls).toBe(1);
    expect(busy).toEqual([true]);
    first.finish();
    await Promise.all([one, two]);
    expect(busy).toEqual([true, false]);
    await run(async () => void (calls += 1));
    expect(calls).toBe(2);
  });

  it("frees the buttons again when the task fails", async () => {
    const busy: boolean[] = [];
    const run = exclusive((value) => busy.push(value));
    await expect(run(async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    expect(busy).toEqual([true, false]);
    let ran = false;
    await run(async () => void (ran = true));
    expect(ran).toBe(true);
  });
});

describe("isRepeat", () => {
  const last = { key: "next", endedAt: 1000 };
  it("is a repeat when the same control is clicked again less than the gap after its run ended", () => {
    expect(isRepeat(last, "next", 1000)).toBe(true);
    expect(isRepeat(last, "next", 1000 + REPEAT_GAP_MS - 1)).toBe(true);
  });
  it("is a new click once the gap has passed, on another control, or with nothing run yet", () => {
    expect(isRepeat(last, "next", 1000 + REPEAT_GAP_MS)).toBe(false);
    expect(isRepeat(last, "previous", 1001)).toBe(false);
    expect(isRepeat(null, "next", 1001)).toBe(false);
  });
});

describe("exclusive with a control name", () => {
  it("counts a double click on the same button as one action, even when the first run already ended", async () => {
    let now = 0;
    const run = exclusive(() => {}, () => now);
    let calls = 0;
    const task = async () => void (calls += 1);
    await run(task, "next");
    now = 150;
    await run(task, "next");
    expect(calls).toBe(1);
    await run(task, "restart");
    expect(calls).toBe(2);
    now = 150 + REPEAT_GAP_MS;
    await run(task, "next");
    expect(calls).toBe(3);
  });

  it("measures the gap from the end of the run, not from the click", async () => {
    let now = 0;
    const run = exclusive(() => {}, () => now);
    let calls = 0;
    await run(async () => {
      calls += 1;
      now = 1000;
    }, "next");
    now = 1000 + REPEAT_GAP_MS - 1;
    await run(async () => void (calls += 1), "next");
    expect(calls).toBe(1);
  });

  it("never holds back a task without a control name", async () => {
    const run = exclusive(() => {}, () => 0);
    let calls = 0;
    await run(async () => void (calls += 1));
    await run(async () => void (calls += 1));
    expect(calls).toBe(2);
  });
});
