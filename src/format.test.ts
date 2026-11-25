import { describe, expect, it } from "vitest";
import { signed } from "./format";

describe("signed", () => {
  it("shows a plus for zero and positive bonuses", () => {
    expect([signed(0), signed(3), signed(-1)]).toEqual(["+0", "+3", "-1"]);
  });
});
