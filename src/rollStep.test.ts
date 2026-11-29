import { describe, expect, it } from "vitest";
import { lostRoll, rollAndApply } from "./rollStep";
import type { Rng } from "./logic";
import type { Step } from "./types";

const twoDice = (rng: Rng): Step => ({
  combat: { round: 2, activeId: "a" },
  patches: { a: { initiative: rng(20) }, b: { initiative: rng(20) } },
});
const noDice = (): Step => ({ combat: { round: 1, activeId: "b" }, patches: {} });

describe("rollAndApply", () => {
  it("throws the dice the step asks for and builds the step from those faces", async () => {
    const asked: number[] = [];
    const written: Step[] = [];
    const result = await rollAndApply(
      twoDice,
      async (count) => (asked.push(count), [17, 4]),
      async (step) => (written.push(step), true),
    );
    expect(asked).toEqual([2]);
    expect(written).toEqual([result.step]);
    expect(result.step.patches).toEqual({ a: { initiative: 17 }, b: { initiative: 4 } });
    expect(result).toMatchObject({ applied: true, thrown: 2 });
    expect(lostRoll(result)).toBe(false);
  });

  it("reports a roll the table refused because it moved on while the dice rolled", async () => {
    const result = await rollAndApply(twoDice, async () => [17, 4], async () => false);
    expect(result).toMatchObject({ applied: false, thrown: 2 });
    expect(lostRoll(result)).toBe(true);
  });

  it("reports a single refused die too", async () => {
    const oneDie = (rng: Rng): Step => ({ combat: { round: 1, activeId: "a" }, patches: { a: { initiative: rng(20) } } });
    expect(lostRoll(await rollAndApply(oneDie, async () => [9], async () => false))).toBe(true);
  });

  it("has no lost roll to report when a refused step threw no dice", async () => {
    const result = await rollAndApply(noDice, async () => [], async () => false);
    expect(result).toMatchObject({ applied: false, thrown: 0 });
    expect(lostRoll(result)).toBe(false);
  });
});
