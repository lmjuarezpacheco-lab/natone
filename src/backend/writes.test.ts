import { beforeEach, describe, expect, it, vi } from "vitest";

// The scene of a small fake Owlbear Rodeo: its metadata and its tokens.
const world = vi.hoisted(() => ({
  sceneMetadata: {} as Record<string, unknown>,
  items: [] as Record<string, any>[],
  writes: 0,
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    scene: {
      getMetadata: async () => world.sceneMetadata,
      setMetadata: async (patch: Record<string, unknown>) => {
        world.writes += 1;
        world.sceneMetadata = { ...world.sceneMetadata, ...patch };
      },
      items: {
        updateItems: async (ids: string[], update: (drafts: Record<string, any>[]) => void) => {
          world.writes += 1;
          update(world.items.filter((item) => ids.includes(item.id)));
        },
      },
    },
  },
}));

import { KEY_COMBAT, KEY_ITEM } from "../constants";
import { writeStep } from "./writes";

const token = (id: string, initiative: number | null) => ({
  id,
  metadata: { [KEY_ITEM]: { active: true, initiative, bonus: 0 } },
});

beforeEach(() => {
  world.sceneMetadata = { [KEY_COMBAT]: { round: 1, activeId: "a" } };
  world.items = [token("a", 15), token("b", 10)];
  world.writes = 0;
});

describe("writeStep", () => {
  it("writes the combat and every token of the step when the scene is still where the step started", async () => {
    const step = { combat: { round: 2, activeId: "b" }, patches: { a: { initiative: 3 } }, remove: ["b"] };
    expect(await writeStep(step, { round: 1, activeId: "a" })).toBe(true);
    expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 2, activeId: "b" });
    expect(world.items[0].metadata[KEY_ITEM]).toMatchObject({ active: true, initiative: 3 });
    expect(world.items[1].metadata[KEY_ITEM]).toMatchObject({ active: false, initiative: null });
  });

  it("writes nothing when the combat changed while the dice rolled", async () => {
    // Another click, or another GM, already moved the turn.
    world.sceneMetadata = { [KEY_COMBAT]: { round: 1, activeId: "b" } };
    const step = { combat: { round: 1, activeId: "b" }, patches: { a: { initiative: 3 } } };
    expect(await writeStep(step, { round: 1, activeId: "a" })).toBe(false);
    expect(world.writes).toBe(0);
    expect(world.items[0].metadata[KEY_ITEM]).toMatchObject({ initiative: 15 });
  });

  it("writes only the combat when no token changes", async () => {
    expect(await writeStep({ combat: { round: 1, activeId: "b" }, patches: {} }, { round: 1, activeId: "a" })).toBe(true);
    expect(world.writes).toBe(1);
  });

  it("applies the same step once when it is sent twice", async () => {
    const step = { combat: { round: 1, activeId: "b" }, patches: {} };
    const from = { round: 1, activeId: "a" };
    expect(await writeStep(step, from)).toBe(true);
    expect(await writeStep(step, from)).toBe(false);
    expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 1, activeId: "b" });
  });
});
