import { describe, expect, it } from "vitest";
import { clampInt, isObject } from "./validate";

describe("outside data checks", () => {
  it("clampInt rounds and clamps numbers, and refuses anything that is not a finite number", () => {
    expect([clampInt(4.6, 0, 10), clampInt(-3, 0, 10), clampInt(50, 0, 10)]).toEqual([5, 0, 10]);
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, "5", null, undefined]) expect(clampInt(value, 0, 10)).toBeNull();
  });

  it("isObject accepts plain objects only", () => {
    expect([isObject({}), isObject([]), isObject(null), isObject("x")]).toEqual([true, false, false, false]);
  });
});
