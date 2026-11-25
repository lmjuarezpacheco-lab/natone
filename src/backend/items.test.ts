import type { Item } from "@owlbear-rodeo/sdk";
import { describe, expect, it, vi } from "vitest";

// The SDK needs a browser window to load. The tracker uses only its image check.
vi.mock("@owlbear-rodeo/sdk", () => ({ isImage: (item: { type: string }) => item.type === "IMAGE" }));
import { KEY_ITEM } from "../constants";
import { linkProfile, readItemData, setActive, toCombatants, writePatch } from "./items";

/** A token as Owlbear Rodeo stores it, with only the fields the tracker reads. */
const item = (metadata: Record<string, unknown> = {}, extra: Partial<Item> = {}) =>
  ({
    id: "t1",
    name: "Goblin",
    type: "SHAPE",
    layer: "CHARACTER",
    visible: true,
    createdUserId: "creator",
    metadata,
    ...extra,
  }) as unknown as Item;
const tracked = (data: Record<string, unknown>, extra: Partial<Item> = {}) => item({ [KEY_ITEM]: data }, extra);

describe("readItemData", () => {
  it("is null for a token the tracker never touched", () => {
    expect(readItemData(item())).toBeNull();
    expect(readItemData(item({ [KEY_ITEM]: "yes" }))).toBeNull();
  });

  it("fills in missing values and clamps numbers to the tracker's ranges", () => {
    expect(readItemData(tracked({}))).toEqual({ active: false, initiative: null, bonus: 0 });
    expect(readItemData(tracked({ active: true, initiative: 12.6, bonus: 4 }))).toEqual({ active: true, initiative: 13, bonus: 4 });
    expect(readItemData(tracked({ active: true, initiative: 5000, bonus: -90 }))).toMatchObject({ initiative: 999, bonus: -20 });
  });

  it("drops values of the wrong type", () => {
    const data = readItemData(tracked({ active: "true", initiative: "12", bonus: null, ownerId: 7, profileId: {} }));
    expect(data).toEqual({ active: false, initiative: null, bonus: 0 });
    expect(readItemData(tracked({ ownerId: "p1", profileId: "srd|goblin" }))).toMatchObject({ ownerId: "p1", profileId: "srd|goblin" });
  });
});

describe("token writes", () => {
  it("writePatch changes only the patched values and keeps the rest", () => {
    const draft = tracked({ active: true, initiative: 10, bonus: 2, ownerId: "p1", profileId: "srd|goblin" });
    writePatch(draft, { initiative: 15 });
    expect(draft.metadata[KEY_ITEM]).toEqual({ active: true, initiative: 15, bonus: 2, ownerId: "p1", profileId: "srd|goblin" });
  });

  it("writePatch unlinks a sheet with null and links one with an id", () => {
    const draft = tracked({ active: true, initiative: 10, bonus: 2, profileId: "srd|goblin" });
    writePatch(draft, { profileId: null });
    expect(draft.metadata[KEY_ITEM]).toEqual({ active: true, initiative: 10, bonus: 2 });
    writePatch(draft, { profileId: "srd|orc", ownerId: "p2" });
    expect(draft.metadata[KEY_ITEM]).toMatchObject({ profileId: "srd|orc", ownerId: "p2" });
  });

  it("writePatch on a token without tracker data adds it to the tracker", () => {
    const draft = item();
    writePatch(draft, { bonus: 3 });
    expect(draft.metadata[KEY_ITEM]).toEqual({ active: true, initiative: null, bonus: 3 });
  });

  it("setActive takes a token out without losing its bonus, and back in", () => {
    const draft = tracked({ active: true, initiative: 14, bonus: 5, profileId: "srd|goblin" });
    setActive(draft, false);
    expect(draft.metadata[KEY_ITEM]).toEqual({ active: false, initiative: null, bonus: 5, profileId: "srd|goblin" });
    setActive(draft, true);
    expect(draft.metadata[KEY_ITEM]).toEqual({ active: true, initiative: null, bonus: 5, profileId: "srd|goblin" });
    const fresh = item();
    setActive(fresh, true);
    expect(fresh.metadata[KEY_ITEM]).toEqual({ active: true, initiative: null, bonus: 0 });
  });

  it("linkProfile links tokens only, adds them to the tracker and keeps their initiative", () => {
    const token = tracked({ active: false, initiative: 9, bonus: 0 });
    expect(linkProfile(token, "srd|goblin", 2)).toBe(true);
    expect(token.metadata[KEY_ITEM]).toEqual({ active: true, initiative: 9, bonus: 2, profileId: "srd|goblin" });
    const prop = item({}, { layer: "PROP" });
    expect(linkProfile(prop, "srd|goblin", 2)).toBe(false);
    expect(prop.metadata).toEqual({});
    const mount = item({}, { layer: "MOUNT" });
    expect(linkProfile(mount, "srd|horse", 1)).toBe(true);
  });
});

describe("toCombatants", () => {
  it("lists only tokens in the tracker, owned by their creator unless the GM gave them away", () => {
    const list = toCombatants([
      tracked({ active: true, initiative: 3, bonus: 1 }),
      tracked({ active: true, initiative: null, bonus: 0, ownerId: "p1", profileId: "srd|orc" }, { id: "t2", name: "Orc", visible: false }),
      tracked({ active: false, initiative: null, bonus: 0 }, { id: "t3" }),
      item({}, { id: "t4" }),
    ]);
    expect(list).toEqual([
      { id: "t1", name: "Goblin", image: undefined, initiative: 3, bonus: 1, ownerId: "creator", profileId: null, visible: true },
      { id: "t2", name: "Orc", image: undefined, initiative: null, bonus: 0, ownerId: "p1", profileId: "srd|orc", visible: false },
    ]);
  });

  it("names an image token by its label when it has one, and shows its picture", () => {
    const image = (plainText: string) =>
      tracked({ active: true, initiative: 1, bonus: 0 }, { type: "IMAGE", text: { plainText }, image: { url: "https://img.test/g.png" } } as Partial<Item>);
    expect(toCombatants([image("  Grukk ")])[0]).toMatchObject({ name: "Grukk", image: "https://img.test/g.png" });
    expect(toCombatants([image("   ")])[0].name).toBe("Goblin");
  });
});
