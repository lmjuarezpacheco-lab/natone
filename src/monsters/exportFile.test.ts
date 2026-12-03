import { describe, expect, it } from "vitest";
import { creatureFile, creatureFileName, homebrewFile } from "./exportFile";
import { SRD_SOURCE, emptyDraft, draftToProfile, parseBackup } from "./homebrew";
import type { Profile } from "./types";

const sheet = (id: string, name: string, basedOn: string | null | undefined, source = "Homebrew"): Profile => ({
  ...draftToProfile({ ...emptyDraft(), name }, { id, source, basedOn: null }).profile!,
  basedOn,
});

describe("creatureFileName", () => {
  it("drops accents, spaces and symbols", () => {
    expect(creatureFileName("Lobo de ceniza")).toBe("natone-lobo-de-ceniza.json");
    expect(creatureFileName("  Dragón rojo (adulto)! ")).toBe("natone-dragon-rojo-adulto.json");
  });

  it("falls back to a word when nothing is left", () => {
    expect(creatureFileName("龍")).toBe("natone-criatura.json");
  });

  it("keeps names short", () => {
    expect(creatureFileName("a".repeat(200)).length).toBeLessThanOrEqual("natone-.json".length + 60);
  });
});

describe("export files", () => {
  const own = sheet("hb|own", "Lobo de ceniza", null);
  const old = sheet("hb|old", "Gólem de sal", undefined);
  const copy = sheet("hb|copy", "Lobo", "srd:wolf", SRD_SOURCE);
  const imported = sheet("5et|goblin|MM", "Goblin", undefined, "MM");

  it("one creature makes a file that imports back", () => {
    const file = creatureFile(own);
    expect(file.name).toBe("natone-lobo-de-ceniza.json");
    expect(parseBackup(JSON.parse(file.text)).profiles).toEqual([own]);
  });

  it("Export homebrew leaves the SRD copies out unless asked, and never takes imported sheets", () => {
    const without = homebrewFile([own, old, copy, imported], false);
    expect(without.count).toBe(2);
    expect(JSON.parse(without.text).profiles.map((p: Profile) => p.id)).toEqual(["hb|own", "hb|old"]);
    expect(JSON.parse(without.text).attribution).toBeUndefined();

    const withCopies = homebrewFile([own, old, copy, imported], true);
    expect(withCopies.count).toBe(3);
    expect(JSON.parse(withCopies.text).attribution).toContain("SRD 5.2.1");
  });
});
