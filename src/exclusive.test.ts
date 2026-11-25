import { describe, expect, it } from "vitest";
import { exclusive } from "./exclusive";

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
