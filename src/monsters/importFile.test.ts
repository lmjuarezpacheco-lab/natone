import { describe, expect, it } from "vitest";
import { MAX_IMPORT_BYTES, readImportFile } from "./importFile";

/** The parts of a File the import reads. Counts how often the panel asked for its text. */
function file(content: string, size = content.length) {
  const handle = {
    size,
    reads: 0,
    async text() {
      handle.reads += 1;
      return content;
    },
  };
  return handle;
}

const fiveEtools = (monster: Record<string, unknown>) =>
  JSON.stringify({ monster: [{ name: "Goblin", source: "MM", ac: [15], hp: { average: 7, formula: "2d6" }, str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8, ...monster }] });

describe("importing a monster file", () => {
  it("refuses a file over the size limit before reading it, with a message the GM can read", async () => {
    const huge = file("{}", MAX_IMPORT_BYTES + 1);
    await expect(readImportFile(huge)).rejects.toThrow("pesa más de 20 MB, no se importa");
    expect(huge.reads).toBe(0);
  });

  it("reads a file at the limit", async () => {
    const result = await readImportFile(file(fiveEtools({}), MAX_IMPORT_BYTES));
    expect(result.profiles.map((p) => p.name)).toEqual(["Goblin"]);
  });

  it("gives 5etools monsters the same limits as NatOne files", async () => {
    const long = "x".repeat(50_000);
    const features = Array.from({ length: 200 }, (_, i) => ({ name: `Trait ${i}`, entries: [long] }));
    const result = await readImportFile(file(fiveEtools({ name: `Goblin ${long}`, trait: features, ac: [5000] })));
    const [goblin] = result.profiles;
    expect(goblin.name.length).toBe(120);
    expect(goblin.ac).toBe(99);
    expect(goblin.sections[0].features).toHaveLength(60);
    expect(goblin.sections[0].features[0].text.length).toBe(6000);
  });

  it("counts the monsters it could not read", async () => {
    const content = JSON.parse(fiveEtools({}));
    content.monster.push({ name: "   " }, 3, { name: "Orc", source: "MM", hp: { average: 15 }, str: 16, dex: 12, con: 16, int: 7, wis: 11, cha: 10 });
    const result = await readImportFile(file(JSON.stringify(content)));
    expect(result.profiles.map((p) => p.name)).toEqual(["Goblin", "Orc"]);
    expect(result.skipped).toBe(2);
  });

  it("keeps a 5etools monster's own id, so importing it again replaces it", async () => {
    const result = await readImportFile(file(fiveEtools({})));
    expect(result.profiles[0]).toMatchObject({ id: "mm|goblin", source: "MM" });
  });

  it("still reads NatOne backup files", async () => {
    const backup = JSON.stringify({ natone: 1, profiles: [{ name: "Ash Wolf", source: "Homebrew" }] });
    expect((await readImportFile(file(backup))).profiles[0].name).toBe("Ash Wolf");
  });
});
