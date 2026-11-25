import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for the parts of Owlbear Rodeo the background page uses. One client: the one running it.
const world = vi.hoisted(() => {
  // The page builds icon addresses from its own location.
  vi.stubGlobal("location", { origin: "https://natone.test" });
  return {
  role: "GM" as "GM" | "PLAYER",
  me: { id: "gm", name: "GM", color: "#112233" },
  sceneMetadata: {} as Record<string, unknown>,
  roomMetadata: {} as Record<string, unknown>,
  items: [] as Record<string, any>[],
  party: [] as { id: string; connectionId: string; name: string; role: "GM" | "PLAYER" }[],
  menu: null as null | { onClick: (context: { items: Record<string, any>[] }) => void },
  handlers: {} as Record<string, (event: { data: unknown; connectionId: string }) => void>,
  sent: [] as { channel: string; data: unknown }[],
  notifications: [] as string[],
  };
});

vi.mock("@owlbear-rodeo/sdk", () => {
  const OBR = {
    onReady: (callback: () => void) => callback(),
    room: {
      id: "room-1",
      getMetadata: async () => world.roomMetadata,
      onMetadataChange: () => () => {},
    },
    player: {
      getRole: async () => world.role,
      getId: async () => world.me.id,
      getName: async () => world.me.name,
      getColor: async () => world.me.color,
      onChange: () => () => {},
    },
    party: { getPlayers: async () => world.party },
    contextMenu: {
      create: async (menu: typeof world.menu) => {
        world.menu = menu;
      },
    },
    broadcast: {
      onMessage: (channel: string, handler: (event: { data: unknown; connectionId: string }) => void) => {
        world.handlers[channel] = handler;
        return () => {};
      },
      sendMessage: async (channel: string, data: unknown) => {
        world.sent.push({ channel, data });
      },
    },
    notification: { show: async (text: string) => void world.notifications.push(text) },
    scene: {
      onReadyChange: () => () => {},
      onMetadataChange: () => () => {},
      getMetadata: async () => world.sceneMetadata,
      setMetadata: async (patch: Record<string, unknown>) => {
        world.sceneMetadata = { ...world.sceneMetadata, ...patch };
      },
      grid: { onChange: () => () => {} },
      items: {
        onChange: () => () => {},
        getItems: async (ids?: string[]) => (ids ? world.items.filter((item) => ids.includes(item.id)) : world.items),
        updateItems: async (target: string[] | { id: string }[], update: (drafts: Record<string, any>[]) => void) => {
          const ids = target.map((entry) => (typeof entry === "string" ? entry : entry.id));
          update(world.items.filter((item) => ids.includes(item.id)));
        },
      },
    },
  };
  return { default: OBR, isImage: () => false };
});
// The turn frame has its own tests.
vi.mock("./backend/turnMarker", () => ({ syncTurnMarker: () => {} }));

import { KEY_COMBAT, KEY_ITEM, KEY_SETTINGS } from "./constants";
import "./background";

const token = (id: string, initiative: number | null, owner = "gm", extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  type: "IMAGE",
  layer: "CHARACTER",
  visible: true,
  createdUserId: owner,
  metadata: { [KEY_ITEM]: { active: true, initiative, bonus: 0, ...extra } },
});
const data = (id: string) => world.items.find((item) => item.id === id)!.metadata[KEY_ITEM];
const clickMenu = async (ids: string[]) => {
  world.menu!.onClick({ items: world.items.filter((item) => ids.includes(item.id)) });
  await vi.waitFor(() => expect(ids.every((id) => data(id)?.active === false)).toBe(true));
};

beforeEach(() => {
  world.role = "GM";
  world.items = [token("a", 15), token("b", 10), token("d", 5)];
  world.sceneMetadata = { [KEY_COMBAT]: { round: 1, activeId: "b" } };
  world.roomMetadata = {};
  world.party = [];
  world.sent = [];
  world.notifications = [];
});

describe("context menu: remove from initiative", () => {
  it("passes the turn to the next token when the GM removes the one whose turn it is", async () => {
    await clickMenu(["b"]);
    await vi.waitFor(() => expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 1, activeId: "d" }));
    expect(data("b")).toMatchObject({ active: false, initiative: null });
  });

  it("starts the next round with fresh rolls, shared with the table, when the last of an automatic re-roll round leaves", async () => {
    world.roomMetadata = { [KEY_SETTINGS]: { mode: "reroll", rerollAuto: true } };
    world.sceneMetadata = { [KEY_COMBAT]: { round: 1, activeId: "d" } };
    await clickMenu(["d"]);
    await vi.waitFor(() => expect(world.sceneMetadata[KEY_COMBAT]).toMatchObject({ round: 2 }));
    for (const id of ["a", "b"]) expect(data(id).initiative).toBeGreaterThanOrEqual(1);
    await vi.waitFor(() => expect(world.sent).toHaveLength(1));
  });

  it("adds tokens that are not in the tracker yet", async () => {
    world.items.push({ ...token("new", null), metadata: {} });
    world.menu!.onClick({ items: world.items.filter((item) => item.id === "new") });
    await vi.waitFor(() => expect(data("new")).toEqual({ active: true, initiative: null, bonus: 0 }));
    expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 1, activeId: "b" });
  });

  it("only takes the token out when a player removes it: the turn is the GM's to move", async () => {
    world.role = "PLAYER";
    await clickMenu(["b"]);
    expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 1, activeId: "b" });
  });
});

describe("shared rolls", () => {
  const roll = {
    id: "r1",
    playerId: "gm",
    playerName: "Game Master",
    color: "#000000",
    notation: "1d20",
    dice: [{ sides: 20, value: 20 }],
    modifier: 0,
    total: 20,
    hidden: false,
    time: 1,
  };

  it("names the player behind the connection in the notification, whatever the message claims", async () => {
    world.party = [{ id: "p1", connectionId: "c1", name: "Ana", role: "PLAYER" }];
    world.handlers["app.tirada/roll"]({ data: { ...roll, total: 99 }, connectionId: "c1" });
    await vi.waitFor(() => expect(world.notifications).toEqual(["Ana: 1d20 = 20"]));
  });

  it("ignores rolls from a connection that is not at the table", async () => {
    world.party = [{ id: "p1", connectionId: "c1", name: "Ana", role: "PLAYER" }];
    world.handlers["app.tirada/roll"]({ data: roll, connectionId: "stranger" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(world.notifications).toEqual([]);
  });
});

describe("player requests to change a token", () => {
  const request = (data: unknown, connectionId = "c1") => world.handlers["app.tirada/request"]({ data, connectionId });
  /** Requests are handled asynchronously; give the GM's client time to apply or ignore one. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(() => {
    world.roomMetadata = { [KEY_SETTINGS]: { playersEditOwn: true } };
    world.party = [
      { id: "p1", connectionId: "c1", name: "Ana", role: "PLAYER" },
      { id: "p2", connectionId: "c2", name: "Beto", role: "PLAYER" },
    ];
    world.items = [token("mine", 12, "p1"), token("given", 8, "gm", { ownerId: "p1" }), token("other", 3, "p2")];
  });

  it("applies a player's change to their own token when the GM allows it", async () => {
    request({ itemId: "mine", patch: { initiative: 17, bonus: 2 } });
    await vi.waitFor(() => expect(data("mine")).toMatchObject({ active: true, initiative: 17, bonus: 2 }));
  });

  it("counts a token the GM gave to the player as theirs, whoever created it", async () => {
    request({ itemId: "given", patch: { initiative: 4 } });
    await vi.waitFor(() => expect(data("given").initiative).toBe(4));
    request({ itemId: "mine", patch: { initiative: 1 } }, "c2");
    await settle();
    expect(data("mine").initiative).toBe(12);
  });

  it("refuses when the GM setting is off", async () => {
    world.roomMetadata = {};
    request({ itemId: "mine", patch: { initiative: 17 } });
    await settle();
    expect(data("mine").initiative).toBe(12);
  });

  it("refuses another player's token, a connection that is not at the table, and a token out of the tracker", async () => {
    request({ itemId: "other", patch: { initiative: 20 } });
    request({ itemId: "mine", patch: { initiative: 20 } }, "stranger");
    world.items.push(token("benched", null, "p1", { active: false }));
    request({ itemId: "benched", patch: { initiative: 20 } });
    await settle();
    expect(data("other").initiative).toBe(3);
    expect(data("mine").initiative).toBe(12);
    expect(data("benched")).toMatchObject({ active: false, initiative: null });
  });

  it("is applied only by a GM's client", async () => {
    world.role = "PLAYER";
    request({ itemId: "mine", patch: { initiative: 17 } });
    await settle();
    expect(data("mine").initiative).toBe(12);
  });

  it("keeps only initiative and bonus, within range, and ignores malformed messages", async () => {
    request({ itemId: "mine", patch: { initiative: 5000, bonus: -99, ownerId: "p1", profileId: "x", active: false } });
    await vi.waitFor(() => expect(data("mine").initiative).toBe(999));
    expect(data("mine")).toEqual({ active: true, initiative: 999, bonus: -20 });
    for (const bad of [null, "x", { itemId: 3, patch: { initiative: 1 } }, { itemId: "mine", patch: { initiative: "1" } }]) {
      request(bad);
    }
    await settle();
    expect(data("mine").initiative).toBe(999);
  });
});
