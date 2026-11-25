import { describe, expect, it } from "vitest";
import { parseRoll, parseRolls } from "./history";

// What another client sends: a 2d6 + 2 roll.
const sent = {
  id: "r1",
  playerId: "p1",
  playerName: "Ana",
  color: "#aabbcc",
  notation: "2d6 + 2",
  dice: [
    { sides: 6, value: 3 },
    { sides: 6, value: 4 },
  ],
  modifier: 2,
  total: 9,
  hidden: false,
  time: 1000,
};
// Who actually sent it, from the party list of Owlbear Rodeo.
const ana = { id: "p1", name: "Ana", color: "#aabbcc" };

describe("rolls shared by other clients", () => {
  it("takes the player's identity and colour from the connection, not from the message", () => {
    const forged = { ...sent, playerId: "gm", playerName: "Game Master", color: "#000000" };
    expect(parseRolls(forged, ana)[0]).toMatchObject({ playerId: "p1", playerName: "Ana", color: "#aabbcc" });
  });

  it("accepts a colour only as #rrggbb, so nothing else reaches the page's styles", () => {
    for (const color of ["url(//attacker.example/x)", "red", "#abc", "#aabbccdd", "#aabbc g"]) {
      expect(parseRolls(sent, { ...ana, color })[0].color, color).toBe("#888888");
      expect(parseRoll({ ...sent, color })?.color, color).toBe("#888888");
    }
    expect(parseRoll({ ...sent, color: "#A0b1C2" })?.color).toBe("#A0b1C2");
  });

  it("recomputes the total from the dice that count and the modifier", () => {
    expect(parseRolls({ ...sent, total: 999 }, ana)[0].total).toBe(9);
    const kept = { ...sent, dice: [{ sides: 20, value: 4, dropped: true }, { sides: 20, value: 17 }], modifier: 5 };
    expect(parseRolls(kept, ana)[0].total).toBe(22);
  });

  it("rejects dice with faces that do not exist", () => {
    const bad = [
      { sides: 6, value: 0 },
      { sides: 6, value: 7 },
      { sides: 6, value: 2.5 },
      { sides: 7, value: 3 },
      { sides: 6, value: Number.NaN },
    ];
    for (const die of bad) expect(parseRolls({ ...sent, dice: [die] }, ana), JSON.stringify(die)).toEqual([]);
    expect(parseRolls({ ...sent, dice: [] }, ana)).toEqual([]);
  });

  it("rejects a modifier that no roll in the panel can have", () => {
    for (const modifier of [1.5, 1000, -1000, Number.POSITIVE_INFINITY]) {
      expect(parseRolls({ ...sent, modifier }, ana), String(modifier)).toEqual([]);
    }
  });

  it("accepts the edges: a face of 1, 64 dice and a modifier of 999", () => {
    const ones = Array.from({ length: 64 }, () => ({ sides: 6, value: 1 }));
    expect(parseRolls({ ...sent, dice: ones, modifier: 999 }, ana)[0].total).toBe(64 + 999);
    expect(parseRolls({ ...sent, dice: [...ones, { sides: 6, value: 1 }] }, ana)).toEqual([]);
  });

  it("keeps a label and the hidden mark, cuts long texts from the start, and drops what is not text", () => {
    const long = "a".repeat(30) + "b".repeat(70);
    const roll = parseRoll({ ...sent, id: long, playerId: long, playerName: long, label: long, hidden: true })!;
    expect(roll.id).toBe(long.slice(0, 64));
    expect(roll.playerId).toBe(long.slice(0, 64));
    expect(roll.playerName).toBe(long.slice(0, 60));
    expect(roll.label).toBe(long.slice(0, 80));
    expect(roll.hidden).toBe(true);
    for (const label of ["", 7]) expect(parseRoll({ ...sent, label })).not.toHaveProperty("label");
    expect(parseRoll({ ...sent, hidden: "yes" })?.hidden).toBe(false);
  });
});

