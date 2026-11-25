import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for Owlbear Rodeo as one client of a room sees it.
const world = vi.hoisted(() => {
  // The backend listens for log changes written by the background page.
  vi.stubGlobal("window", { addEventListener: () => {} });
  return {
    role: "GM" as "GM" | "PLAYER",
    ready: true,
    sceneMetadata: {} as Record<string, unknown>,
    roomMetadata: {} as Record<string, unknown>,
    items: [] as Record<string, any>[],
    party: [] as { id: string; connectionId: string; name: string; role: "GM" | "PLAYER"; color: string }[],
    selection: undefined as string[] | undefined,
    sent: [] as { channel: string; data: any }[],
    width: 0,
    on: {} as Record<string, (value: any) => void>,
  };
});

vi.mock("@owlbear-rodeo/sdk", () => {
  const listen = (name: string) => (handler: (value: any) => void) => {
    world.on[name] = handler;
    return () => {};
  };
  const theme = { mode: "DARK", primary: { main: "#fff", contrastText: "#000" }, background: { default: "#111", paper: "#222" }, text: { primary: "#eee", secondary: "#aaa" } };
  const OBR = {
    onReady: (callback: () => void) => callback(),
    room: {
      id: "room-1",
      getMetadata: async () => world.roomMetadata,
      setMetadata: async (patch: Record<string, unknown>) => void (world.roomMetadata = { ...world.roomMetadata, ...patch }),
      onMetadataChange: listen("room"),
    },
    player: {
      getId: async () => "gm",
      getName: async () => "Game Master",
      getRole: async () => world.role,
      getColor: async () => "#123456",
      getSelection: async () => world.selection,
      onChange: listen("player"),
    },
    party: { getPlayers: async () => world.party, onChange: listen("party") },
    theme: { getTheme: async () => theme, onChange: listen("theme") },
    action: { setWidth: async (width: number) => void (world.width = width) },
    broadcast: {
      onMessage: (_channel: string, handler: (event: any) => void) => listen("message")(handler),
      sendMessage: async (channel: string, data: unknown) => void world.sent.push({ channel, data }),
    },
    scene: {
      isReady: async () => world.ready,
      onReadyChange: listen("ready"),
      getMetadata: async () => world.sceneMetadata,
      setMetadata: async (patch: Record<string, unknown>) => void (world.sceneMetadata = { ...world.sceneMetadata, ...patch }),
      onMetadataChange: listen("scene"),
      items: {
        getItems: async () => world.items,
        onChange: listen("items"),
        updateItems: async (ids: string[], update: (drafts: Record<string, any>[]) => void) =>
          update(world.items.filter((item) => ids.includes(item.id))),
      },
    },
  };
  return { default: OBR, isImage: () => false };
});

import { KEY_COMBAT, KEY_ITEM, KEY_SETTINGS } from "../constants";
import { createObrBackend } from "./obr";

const token = (id: string, initiative: number | null, layer = "CHARACTER") => ({
  id,
  name: id,
  type: "SHAPE",
  layer,
  visible: true,
  createdUserId: "p1",
  metadata: { [KEY_ITEM]: { active: true, initiative, bonus: 1 } },
});
const roll = (id: string, hidden = false) => ({
  id,
  playerId: "gm",
  playerName: "Game Master",
  color: "#123456",
  notation: "1d20",
  dice: [{ sides: 20, value: 12 }],
  modifier: 0,
  total: 12,
  hidden,
  time: 5,
});

beforeEach(() => {
  world.role = "GM";
  world.ready = true;
  world.sceneMetadata = { [KEY_COMBAT]: { round: 2, activeId: "a" } };
  world.roomMetadata = { [KEY_SETTINGS]: { mode: "reroll" } };
  world.items = [token("a", 15), token("b", 9), { ...token("map", null, "MAP"), metadata: {} }];
  world.party = [{ id: "p1", connectionId: "c1", name: "Ana", role: "PLAYER", color: "#abcdef" }];
  world.selection = undefined;
  world.sent = [];
});

describe("Owlbear Rodeo backend", () => {
  it("starts from the room: who I am, the table, the tracker, the turn and the settings", async () => {
    const state = (await createObrBackend()).getState();
    expect(state).toMatchObject({ standalone: false, sceneReady: true });
    expect(state.me).toEqual({ id: "gm", name: "Game Master", role: "GM", color: "#123456" });
    expect(state.players.map((p) => p.name)).toEqual(["Game Master", "Ana"]);
    expect(state.combatants.map((c) => c.id)).toEqual(["a", "b"]);
    expect(state.combat).toEqual({ round: 2, activeId: "a" });
    expect(state.settings.mode).toBe("reroll");
    expect(state.theme.mode).toBe("DARK");
  });

  it("shows no tracker while no scene is open, and reads it when one opens", async () => {
    world.ready = false;
    const backend = await createObrBackend();
    expect(backend.getState()).toMatchObject({ sceneReady: false, combatants: [], combat: { round: 0, activeId: null } });
    world.ready = true;
    world.on.ready(true);
    await vi.waitFor(() => expect(backend.getState().sceneReady).toBe(true));
    expect(backend.getState().combatants).toHaveLength(2);
  });

  it("follows changes in the room and tells its listeners", async () => {
    const backend = await createObrBackend();
    let calls = 0;
    const stop = backend.subscribe(() => (calls += 1));
    world.on.items([token("c", 3)]);
    world.on.scene({ [KEY_COMBAT]: { round: 3, activeId: "c" } });
    world.on.room({ [KEY_SETTINGS]: { mode: "standard" } });
    world.on.player({ id: "gm", name: "GM 2", role: "GM", color: "#654321" });
    world.on.party([{ id: "p2", name: "Beto", role: "PLAYER" }]);
    const state = backend.getState();
    expect(state.combatants.map((c) => c.id)).toEqual(["c"]);
    expect(state.combat).toEqual({ round: 3, activeId: "c" });
    expect(state.settings.mode).toBe("standard");
    expect(state.players.map((p) => p.name)).toEqual(["GM 2", "Beto"]);
    expect(calls).toBe(5);
    stop();
    world.on.items([]);
    expect(calls).toBe(5);
  });

  it("lets the GM write token values directly", async () => {
    const backend = await createObrBackend();
    await backend.patchCombatants({ b: { initiative: 18 } });
    expect(world.items[1].metadata[KEY_ITEM]).toMatchObject({ initiative: 18 });
    await backend.patchCombatants({});
    expect(world.sent).toEqual([]);
  });

  it("makes a player ask the GM's client, with only initiative and bonus", async () => {
    world.role = "PLAYER";
    const backend = await createObrBackend();
    await backend.patchCombatants({ b: { initiative: 18, ownerId: "p1", profileId: "x" }, a: { bonus: 2 } });
    expect(world.sent).toEqual([
      { channel: "app.tirada/request", data: { itemId: "b", patch: { initiative: 18 } } },
      { channel: "app.tirada/request", data: { itemId: "a", patch: { bonus: 2 } } },
    ]);
    expect(world.items[1].metadata[KEY_ITEM].initiative).toBe(9);
  });

  it("applies a step only while the turn is still the one it was built from", async () => {
    const backend = await createObrBackend();
    expect(await backend.applyStep({ combat: { round: 2, activeId: "b" }, patches: {} }, { round: 1, activeId: "a" })).toBe(false);
    expect(await backend.applyStep({ combat: { round: 2, activeId: "b" }, patches: {} }, { round: 2, activeId: "a" })).toBe(true);
    expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 2, activeId: "b" });
  });

  it("adds a shared roll to the log, signed by whoever sent it", async () => {
    const backend = await createObrBackend();
    world.on.message({ data: roll("r1"), connectionId: "c1" });
    await vi.waitFor(() => expect(backend.getState().rolls).toHaveLength(1));
    expect(backend.getState().rolls[0]).toMatchObject({ playerName: "Ana", color: "#abcdef" });
    let calls = 0;
    backend.subscribe(() => (calls += 1));
    world.on.message({ data: roll("r2"), connectionId: "stranger" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(backend.getState().rolls).toHaveLength(1);
    expect(calls).toBe(0);
  });

  it("keeps my rolls in my log and shares only the ones that are not hidden", async () => {
    const backend = await createObrBackend();
    backend.sendRolls([]);
    backend.sendRolls([roll("secret", true)]);
    expect(world.sent).toEqual([]);
    backend.sendRolls([roll("mine")]);
    expect(backend.getState().rolls.map((r) => r.id).sort()).toEqual(["mine", "secret"]);
    expect(world.sent).toEqual([{ channel: "app.tirada/roll", data: roll("mine") }]);
  });

  it("assigns a sheet to the selected tokens only, and saves settings and the turn", async () => {
    const backend = await createObrBackend();
    expect(await backend.getSelection()).toEqual([]);
    world.selection = ["b", "map"];
    const ids = await backend.getSelection();
    expect(await backend.assignProfile(ids, "srd:goblin", 2)).toBe(1);
    expect(world.items[1].metadata[KEY_ITEM]).toMatchObject({ profileId: "srd:goblin", bonus: 2 });
    expect(await backend.assignProfile([], "srd:goblin", 2)).toBe(0);
    expect(await backend.assignProfile(["a"], "srd:orc", 0)).toBe(1);
    await backend.setSettings({ mode: "standard", rerollAuto: true, playersEditOwn: true, showMarker: false });
    expect(world.roomMetadata[KEY_SETTINGS]).toMatchObject({ playersEditOwn: true });
    await backend.setCombat({ round: 0, activeId: null });
    expect(world.sceneMetadata[KEY_COMBAT]).toEqual({ round: 0, activeId: null });
    await backend.setPanelWidth!(704);
    expect(world.width).toBe(704);
  });
});
