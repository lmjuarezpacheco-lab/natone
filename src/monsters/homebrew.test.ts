import { describe, expect, it } from "vitest";
import {
  type Draft,
  SRD_SOURCE,
  buildBackup,
  buildProfile,
  copyOfSrd,
  draftToProfile,
  emptyDraft,
  isBackup,
  isHomebrew,
  isOwnCreature,
  isSrdCopy,
  legacyBasedOn,
  newHomebrewId,
  parseBackup,
  profileToDraft,
  limitProfile,
  sanitizeProfile,
  sourceLabel,
  withBasedOn,
} from "./homebrew";

const BASE = { id: "hb|1", source: "Homebrew", basedOn: null };

const draft = (): Draft => ({
  ...emptyDraft(),
  name: "  Lobo de ceniza ",
  kind: "Medium beast",
  cr: "2",
  ac: "14",
  acNote: "natural armor",
  hp: "37",
  hpFormula: "5d8 + 15",
  speed: "40 ft.",
  abilities: { str: "16", dex: "15", con: "16", int: "3", wis: "12", cha: "6" },
  saves: { str: "", dex: "+4", con: "", int: "", wis: "", cha: "" },
  skills: "perception +3, Stealth +4",
  features: [
    { section: "Acciones", name: "Mordisco", text: "Ataque cuerpo a cuerpo.", hit: "+5", damage: "2d6 + 3 piercing, 1d6 fuego" },
    { section: "Rasgos", name: "Olfato", text: "Ventaja en Percepción por olfato.", hit: "", damage: "" },
    { section: "Acciones", name: "", text: "", hit: "", damage: "" },
  ],
});

describe("draftToProfile", () => {
  it("builds a sheet, with defaults for empty fields", () => {
    const { profile, errors } = draftToProfile(draft(), BASE);
    expect(errors).toEqual([]);
    expect(profile).toMatchObject({
      id: "hb|1",
      name: "Lobo de ceniza",
      source: "Homebrew",
      ac: 14,
      hp: 37,
      hpFormula: "5d8 + 15",
      saves: { dex: 4 },
      skills: { perception: 3, stealth: 4 },
      initiative: 2,
    });
    expect(profile!.abilities.str).toBe(16);
  });

  it("orders sections, drops empty features and reads attack and damage", () => {
    const { profile } = draftToProfile(draft(), BASE);
    expect(profile!.sections.map((s) => [s.title, s.features.length])).toEqual([
      ["Rasgos", 1],
      ["Acciones", 1],
    ]);
    expect(profile!.sections[1].features[0]).toEqual({
      name: "Mordisco",
      text: "Ataque cuerpo a cuerpo.",
      hit: 5,
      damage: [
        { notation: "2d6 + 3", type: "piercing" },
        { notation: "1d6", type: "fuego" },
      ],
    });
  });

  it("an explicit initiative overrides the Dexterity modifier", () => {
    expect(draftToProfile({ ...draft(), initiative: "+7" }, BASE).profile!.initiative).toBe(7);
  });

  it("reports every wrong field and returns no sheet", () => {
    const bad: Draft = {
      ...draft(),
      name: " ",
      ac: "quince",
      abilities: { ...draft().abilities, str: "99" },
      skills: "stealth",
      features: [{ section: "Acciones", name: "Garra", text: "", hit: "x", damage: "mucho, 2d7" }],
    };
    const { profile, errors } = draftToProfile(bad, BASE);
    expect(profile).toBeNull();
    expect(errors).toHaveLength(7);
    expect(errors[0]).toContain("Nombre");
  });

  it("round-trips through the editor fields", () => {
    const first = draftToProfile(draft(), BASE).profile!;
    const second = draftToProfile(profileToDraft(first), BASE);
    expect(second.errors).toEqual([]);
    expect(second.profile).toEqual(first);
  });

  it("keeps the SRD creature an edited copy comes from", () => {
    const base = { id: "hb|2", source: SRD_SOURCE, basedOn: "srd:goblin-warrior" };
    expect(draftToProfile(draft(), base).profile).toMatchObject({ id: "hb|2", source: SRD_SOURCE, basedOn: "srd:goblin-warrior" });
    expect(draftToProfile(draft(), BASE).profile!.basedOn).toBeNull();
  });
});

describe("buildProfile", () => {
  it("builds a preview with wrong fields left out, and lists them", () => {
    const { profile, errors } = buildProfile({ ...draft(), name: "", ac: "quince", hp: "20" }, BASE);
    expect(errors).toHaveLength(2);
    expect(profile).toMatchObject({ name: "", ac: null, hp: 20 });
  });
});

describe("SRD copies and creatures of one's own", () => {
  const srdSheet = { ...draftToProfile(draft(), BASE).profile!, id: "srd:wolf", source: SRD_SOURCE, basedOn: undefined };

  it("a copy of an SRD creature gets a homebrew id, the SRD as source and a mark of where it comes from", () => {
    const copy = copyOfSrd(srdSheet);
    expect(isHomebrew(copy.id)).toBe(true);
    expect(copy).toMatchObject({ source: SRD_SOURCE, basedOn: "srd:wolf", name: srdSheet.name });
    expect(isSrdCopy(copy)).toBe(true);
    expect(isOwnCreature(copy)).toBe(false);
    expect(sourceLabel(copy)).toBe("SRD 5.2.1 · editada");
  });

  it("tells built-in sheets, copies, own creatures and imported sheets apart", () => {
    expect(isSrdCopy({ id: "srd:wolf", basedOn: "srd:wolf" })).toBe(false);
    expect(isOwnCreature({ id: "srd:wolf" })).toBe(false);
    expect(isOwnCreature({ id: "hb|1", basedOn: null })).toBe(true);
    expect(isOwnCreature({ id: "hb|1" })).toBe(true);
    expect(isOwnCreature({ id: "5et|goblin|MM", basedOn: null })).toBe(false);
    expect(sourceLabel({ id: "hb|1", source: "Homebrew", basedOn: null })).toBe("Homebrew");
  });

  it("marks a sheet once its origin is known", () => {
    expect(withBasedOn({ id: "hb|1", source: "Homebrew" }, "srd:wolf")).toEqual({ id: "hb|1", source: SRD_SOURCE, basedOn: "srd:wolf" });
    expect(withBasedOn({ id: "hb|1", source: "Homebrew" }, null)).toEqual({ id: "hb|1", source: "Homebrew", basedOn: null });
  });

  it("takes an old sheet named like an SRD creature for a copy of it", () => {
    const names = new Map([["lobo", "srd:wolf"]]);
    expect(legacyBasedOn("  Lobo ", names)).toBe("srd:wolf");
    expect(legacyBasedOn("Lobo de ceniza", names)).toBeNull();
  });
});

describe("backup file", () => {
  const sheet = draftToProfile(draft(), { ...BASE, id: newHomebrewId() }).profile!;

  it("round-trips homebrew sheets", () => {
    const json = JSON.parse(buildBackup([sheet]));
    expect(isBackup(json)).toBe(true);
    expect(parseBackup(json)).toEqual({ profiles: [sheet], skipped: 0 });
  });

  it("is told apart from a 5etools file", () => {
    expect(isBackup({ monster: [] })).toBe(false);
  });

  it("writes the NatOne marker and still reads files written under the old name", () => {
    expect(JSON.parse(buildBackup([sheet]))).toMatchObject({ natone: 1 });
    expect(isBackup({ natone: 1, profiles: [] })).toBe(true);
    expect(isBackup({ tirada: 1, profiles: [] })).toBe(true);
    expect(isBackup({ profiles: [] })).toBe(false);
  });

  it("repairs or drops damaged sheets", () => {
    const { profiles, skipped } = parseBackup({
      natone: 1,
      profiles: [{ name: "Solo nombre", ac: "14", abilities: { str: 500 }, sections: "x", id: "mm|goblin" }, { ac: 3 }, null],
    });
    expect(skipped).toBe(2);
    expect(profiles[0]).toMatchObject({ name: "Solo nombre", ac: null, initiative: 0, sections: [], source: "Homebrew" });
    expect(profiles[0].abilities).toMatchObject({ str: 30, dex: 10 });
    // A foreign id is never kept, so a backup cannot overwrite an imported sheet.
    expect(isHomebrew(profiles[0].id)).toBe(true);
  });

  it("sanitizeProfile rejects non-objects", () => {
    expect(sanitizeProfile("x")).toBeNull();
  });

  it("carries the SRD attribution only when it holds edited SRD copies", () => {
    const copy = { ...sheet, id: newHomebrewId(), source: SRD_SOURCE, basedOn: "srd:wolf" };
    expect(JSON.parse(buildBackup([sheet])).attribution).toBeUndefined();
    const json = JSON.parse(buildBackup([sheet, copy]));
    expect(json.attribution).toContain("SRD 5.2.1");
    expect(json.attribution).toContain("creativecommons.org/licenses/by/4.0");
    expect(parseBackup(json).profiles.map((p) => p.basedOn)).toEqual([null, "srd:wolf"]);
  });

  it("keeps a valid basedOn mark from a file and forgets a wrong one", () => {
    const { profiles } = parseBackup({
      natone: 1,
      profiles: [
        { id: "hb|a", name: "A", basedOn: "srd:wolf" },
        { id: "hb|b", name: "B", basedOn: null },
        { id: "hb|c", name: "C", basedOn: "mm|goblin" },
        { id: "hb|d", name: "D" },
      ],
    });
    expect(profiles.map((p) => p.basedOn)).toEqual(["srd:wolf", null, undefined, undefined]);
  });
});

describe("limitProfile", () => {
  it("clamps numbers at both ends and keeps an initiative of zero", () => {
    const profile = limitProfile({ name: "Imp", abilities: { str: 0, dex: 14 }, ac: -5, hp: -5, initiative: 0 })!;
    expect(profile.abilities).toMatchObject({ str: 1, dex: 14, con: 10 });
    expect([profile.ac, profile.hp, profile.initiative]).toEqual([0, 0, 0]);
  });

  it("drops damage that is not a roll and sections left without features", () => {
    const profile = limitProfile({
      name: "Imp",
      sections: [
        { title: "Actions", features: [{ name: "Sting", damage: [null, "1d4", { notation: "1d4", type: "piercing" }] }] },
        { title: "Empty", features: [null, "x"] },
      ],
    })!;
    expect(profile.sections).toEqual([{ title: "Actions", features: [{ name: "Sting", text: "", hit: null, damage: [{ notation: "1d4", type: "piercing" }] }] }]);
  });
});

