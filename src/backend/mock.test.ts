import { describe, expect, it, vi } from "vitest";
import { createMockBackend } from "./mock";

const roll = { id: "r1", playerId: "me", playerName: "Me", color: "#7c5cff", notation: "1d20", dice: [{ sides: 20, value: 7 }], modifier: 0, total: 7, hidden: false, time: 1 };

describe("preview backend", () => {
  it("starts as the GM of a sample table with no combat", () => {
    const state = createMockBackend().getState();
    expect(state).toMatchObject({ standalone: true, sceneReady: true, me: { id: "me", role: "GM" }, combat: { round: 0, activeId: null } });
    expect(state.combatants).toHaveLength(5);
  });

  it("applies a step in one change: the turn, the values and the tokens that leave", async () => {
    const backend = createMockBackend();
    let calls = 0;
    backend.subscribe(() => (calls += 1));
    const applied = await backend.applyStep({ combat: { round: 1, activeId: "t2" }, patches: { t2: { initiative: 14 } }, remove: ["t1"] }, { round: 0, activeId: null });
    expect(applied).toBe(true);
    expect(calls).toBe(1);
    const state = backend.getState();
    expect(state.combat).toEqual({ round: 1, activeId: "t2" });
    expect(state.combatants.map((c) => c.id)).not.toContain("t1");
    expect(state.combatants.find((c) => c.id === "t2")?.initiative).toBe(14);
    expect(await backend.applyStep({ combat: { round: 9, activeId: null }, patches: {} }, { round: 0, activeId: null })).toBe(false);
    expect(backend.getState().combat.round).toBe(1);
  });

  it("lets a player change only their own token, and only when the GM allows it", async () => {
    const backend = createMockBackend();
    backend.setRole!("PLAYER");
    expect(backend.getState().players.find((p) => p.id === "me")?.role).toBe("PLAYER");
    await backend.patchCombatants({ t1: { initiative: 5 } });
    expect(backend.getState().combatants[0].initiative).toBeNull();
    await backend.setSettings({ ...backend.getState().settings, playersEditOwn: true });
    await backend.patchCombatants({ t1: { initiative: 5 }, t2: { initiative: 5 }, nobody: { initiative: 5 } });
    expect(backend.getState().combatants.map((c) => c.initiative)).toEqual([5, null, null, null, null]);
  });

  it("keeps rolls, assigns sheets, sets the turn and switches the theme", async () => {
    const backend = createMockBackend();
    backend.sendRolls([roll]);
    expect(backend.getState().rolls).toEqual([roll]);
    expect(await backend.getSelection()).toEqual(["t4"]);
    expect(await backend.assignProfile(["t4", "gone"], "srd:goblin", 2)).toBe(1);
    expect(backend.getState().combatants.find((c) => c.id === "t4")).toMatchObject({ profileId: "srd:goblin", bonus: 2 });
    await backend.setCombat({ round: 3, activeId: "t4" });
    expect(backend.getState().combat).toEqual({ round: 3, activeId: "t4" });
    backend.setThemeMode!("LIGHT");
    expect(backend.getState().theme.mode).toBe("LIGHT");
  });

  it("tells a page that embeds the preview how wide the panel wants to be", async () => {
    const postMessage = vi.fn();
    vi.stubGlobal("window", { parent: { postMessage } });
    await createMockBackend().setPanelWidth!(704);
    expect(postMessage).toHaveBeenCalledWith({ source: "natone", panelWidth: 704 }, "*");
    vi.unstubAllGlobals();
  });
});
