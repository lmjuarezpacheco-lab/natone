// Sheets created or edited inside the extension, and the backup file that carries them between browsers.
import { parseNotation } from "../dice/notation";
import { signed } from "../format";
import { t } from "../i18n";
import { clampInt, isObject } from "../validate";
import { ABILITIES, type Ability, type DamageRoll, type Feature, type Profile, type Section, abilityModifier } from "./types";

/** Section names offered by the editor, in the language of the panel. A saved sheet keeps the names it was saved with. */
export const SECTION_TITLES = [t("sec.traits"), t("sec.actions"), t("sec.bonus"), t("sec.reactions"), t("sec.legendary")];
export const HOMEBREW_SOURCE = "Homebrew";
const HOMEBREW_PREFIX = "hb|";

export const isHomebrew = (id: string) => id.startsWith(HOMEBREW_PREFIX);
export const newHomebrewId = () => `${HOMEBREW_PREFIX}${crypto.randomUUID()}`;
/** Key range that selects every homebrew sheet in the library. */
export const HOMEBREW_RANGE: [string, string] = [HOMEBREW_PREFIX, `${HOMEBREW_PREFIX}\uffff`];
/** Source of the creatures that come with NatOne, and of the editor's copies of them. */
export const SRD_SOURCE = "SRD 5.2.1";

type Marked = { id: string; basedOn?: string | null };
/** An edited copy of an SRD creature, made with "Copy and edit". */
export const isSrdCopy = (sheet: Marked) => isHomebrew(sheet.id) && typeof sheet.basedOn === "string";
/** A creature made from scratch in the editor, here or in someone else's NatOne. */
export const isOwnCreature = (sheet: Marked) => isHomebrew(sheet.id) && !isSrdCopy(sheet);
/** Where a sheet comes from, as the list and the sheet show it. */
export const sourceLabel = (sheet: Marked & { source: string }) => (isSrdCopy(sheet) ? t("mon.srdCopy") : sheet.source);

/** The mark a sheet made in the editor carries: the SRD creature it copies, or null. A copy keeps the SRD as source. */
export function withBasedOn<T extends { source: string; basedOn?: string | null }>(sheet: T, basedOn: string | null): T {
  return { ...sheet, basedOn, source: basedOn === null ? sheet.source : SRD_SOURCE };
}

/** An editable copy of an included SRD creature. */
export const copyOfSrd = (profile: Profile): Profile => withBasedOn({ ...profile, id: newHomebrewId() }, profile.id);

/**
 * Sheets saved before 0.5.0 carry no mark. "Copy and edit" kept the creature's name, so a sheet named like an SRD
 * creature is taken as a copy of it. `srdIdsByName` has the names in lower case.
 */
export function legacyBasedOn(name: string, srdIdsByName: ReadonlyMap<string, string>): string | null {
  return srdIdsByName.get(name.trim().toLocaleLowerCase()) ?? null;
}

/** The editor works on text fields. Empty text means "not set" or "use the default". */
export interface FeatureDraft {
  section: string;
  name: string;
  text: string;
  hit: string;
  /** Rolls separated by commas, for example "1d6 + 2 slashing, 1d4 fire". */
  damage: string;
}

export interface Draft {
  name: string;
  kind: string;
  cr: string;
  ac: string;
  acNote: string;
  hp: string;
  hpFormula: string;
  speed: string;
  abilities: Record<Ability, string>;
  /** Empty: the save uses the plain ability modifier. */
  saves: Record<Ability, string>;
  /** Empty: initiative uses the Dexterity modifier. */
  initiative: string;
  /** For example "stealth +6, perception +4". */
  skills: string;
  features: FeatureDraft[];
}

const perAbility = <T>(value: (ability: Ability) => T) =>
  Object.fromEntries(ABILITIES.map((ability) => [ability, value(ability)])) as Record<Ability, T>;

export function emptyFeature(section = t("sec.actions")): FeatureDraft {
  return { section, name: "", text: "", hit: "", damage: "" };
}

export function emptyDraft(): Draft {
  return {
    name: "",
    kind: "",
    cr: "",
    ac: "",
    acNote: "",
    hp: "",
    hpFormula: "",
    speed: "30 ft.",
    abilities: perAbility(() => "10"),
    saves: perAbility(() => ""),
    initiative: "",
    skills: "",
    features: [emptyFeature()],
  };
}

export function profileToDraft(profile: Profile): Draft {
  const dexModifier = abilityModifier(profile.abilities.dex);
  return {
    name: profile.name,
    kind: profile.kind,
    cr: profile.cr,
    ac: profile.ac === null ? "" : String(profile.ac),
    acNote: profile.acNote,
    hp: profile.hp === null ? "" : String(profile.hp),
    hpFormula: profile.hpFormula,
    speed: profile.speed,
    abilities: perAbility((ability) => String(profile.abilities[ability])),
    saves: perAbility((ability) => (profile.saves[ability] === undefined ? "" : signed(profile.saves[ability]!))),
    initiative: profile.initiative === dexModifier ? "" : signed(profile.initiative),
    skills: Object.entries(profile.skills)
      .map(([skill, bonus]) => `${skill} ${signed(bonus)}`)
      .join(", "),
    features: profile.sections.flatMap((section) =>
      section.features.map((feature) => ({
        section: section.title,
        name: feature.name,
        text: feature.text,
        hit: feature.hit === null ? "" : signed(feature.hit),
        damage: feature.damage.map((d) => `${d.notation}${d.type ? ` ${d.type}` : ""}`).join(", "),
      })),
    ),
  };
}

function readInt(text: string, label: string, min: number, max: number, errors: string[]): number | null {
  const compact = text.trim().replace("−", "-");
  if (compact === "") return null;
  if (!/^[+-]?\d+$/.test(compact)) {
    errors.push(t("hb.integer", { label }));
    return null;
  }
  const value = Number(compact);
  if (value < min || value > max) {
    errors.push(t("hb.range", { label, min, max }));
    return null;
  }
  return value;
}

function readSkills(text: string, errors: string[]): Record<string, number> {
  const skills: Record<string, number> = {};
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const match = /^(.+?)\s*([+\-−]\d+)$/.exec(part);
    if (!match) {
      errors.push(t("hb.skillFormat", { part }));
      continue;
    }
    skills[match[1].trim().toLowerCase()] = Number(match[2].replace("−", "-"));
  }
  return skills;
}

function readDamage(text: string, featureName: string, errors: string[]): DamageRoll[] {
  const rolls: DamageRoll[] = [];
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    // The dice end at the last digit. Any words after it are the damage type.
    const end = part.search(/\d(?!.*\d)/) + 1;
    const notation = part.slice(0, end).trim();
    if (end === 0 || !parseNotation(notation)) {
      errors.push(t("hb.damageFormat", { name: featureName || t("hb.unnamed"), part }));
      continue;
    }
    rolls.push({ notation, type: part.slice(end).trim().toLowerCase() });
  }
  return rolls;
}

/** What a sheet keeps from outside the editor fields: its id, its source and the SRD creature it copies, if any. */
export interface SheetBase {
  id: string;
  source: string;
  basedOn: string | null;
}

/** Builds a sheet from the editor fields. `profile` is null when any field is wrong. */
export function draftToProfile(draft: Draft, base: SheetBase): { profile: Profile | null; errors: string[] } {
  const { profile, errors } = buildProfile(draft, base);
  return { profile: errors.length === 0 ? profile : null, errors };
}

/** Builds a sheet from the editor fields even when some are wrong, for a preview: wrong values are left out. */
export function buildProfile(draft: Draft, { id, source, basedOn }: SheetBase): { profile: Profile; errors: string[] } {
  const errors: string[] = [];
  const name = draft.name.trim();
  if (name === "") errors.push(t("hb.nameRequired"));

  const abilities = perAbility((ability) => readInt(draft.abilities[ability], ability.toUpperCase(), 1, 30, errors) ?? 10);
  const saves: Partial<Record<Ability, number>> = {};
  for (const ability of ABILITIES) {
    const bonus = readInt(draft.saves[ability], t("hb.saveLabel", { ability: ability.toUpperCase() }), -20, 30, errors);
    if (bonus !== null) saves[ability] = bonus;
  }

  const sections: Section[] = [];
  const titles = [...SECTION_TITLES, ...draft.features.map((f) => f.section)].filter((t, i, all) => all.indexOf(t) === i);
  for (const title of titles) {
    const features: Feature[] = [];
    for (const item of draft.features.filter((f) => f.section === title)) {
      const featureName = item.name.trim();
      const text = item.text.trim();
      if (featureName === "" && text === "" && item.hit.trim() === "" && item.damage.trim() === "") continue;
      features.push({
        name: featureName,
        text,
        hit: readInt(item.hit, t("hb.attackOf", { name: featureName || t("hb.unnamed") }), -20, 50, errors),
        damage: readDamage(item.damage, featureName, errors),
      });
    }
    if (features.length > 0) sections.push({ title, features });
  }

  const profile: Profile = {
    id,
    name,
    source,
    kind: draft.kind.trim(),
    cr: draft.cr.trim(),
    ac: readInt(draft.ac, t("stat.ac"), 0, 99, errors),
    acNote: draft.acNote.trim(),
    hp: readInt(draft.hp, t("stat.hp"), 0, 99999, errors),
    hpFormula: draft.hpFormula.trim(),
    speed: draft.speed.trim(),
    abilities,
    saves,
    skills: readSkills(draft.skills, errors),
    initiative: readInt(draft.initiative, t("ed.initiative"), -20, 30, errors) ?? abilityModifier(abilities.dex),
    sections,
    basedOn,
  };
  return { profile, errors };
}

// --- Backup file ---------------------------------------------------------------------------

const FILE_VERSION = 1;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Checks a NatOne sheet that comes from a file. Ids that are not homebrew ids get a new one. Null without a name. */
export function sanitizeProfile(raw: unknown): Profile | null {
  const profile = limitProfile(raw);
  return profile && { ...profile, id: isHomebrew(profile.id) ? profile.id : newHomebrewId() };
}

const objectOrEmpty = (value: unknown) => (isObject(value) ? value : {});
const listUpTo = (value: unknown, max: number): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);

/** Bonuses kept within range; entries that are not numbers are left out. */
function limitBonuses(raw: unknown, keys: readonly string[], min: number, max: number): Record<string, number> {
  const input = objectOrEmpty(raw);
  const bonuses: Record<string, number> = {};
  for (const key of keys) {
    const bonus = clampInt(input[key], min, max);
    if (bonus !== null) bonuses[key.slice(0, 40)] = bonus;
  }
  return bonuses;
}

function limitDamage(raw: unknown): DamageRoll[] {
  return listUpTo(raw, 12).flatMap((roll) =>
    isObject(roll) && text(roll.notation, 40) ? [{ notation: text(roll.notation, 40), type: text(roll.type, 30) }] : [],
  );
}

function limitFeature(raw: unknown): Feature[] {
  if (!isObject(raw)) return [];
  return [{ name: text(raw.name, 120), text: text(raw.text, 6000), hit: clampInt(raw.hit, -20, 50), damage: limitDamage(raw.damage) }];
}

function limitSection(raw: unknown): Section[] {
  if (!isObject(raw)) return [];
  const features = listUpTo(raw.features, 60).flatMap(limitFeature);
  return features.length > 0 ? [{ title: text(raw.title, 60) || t("sec.traits"), features }] : [];
}

/**
 * The limits every sheet from outside gets, whatever its format: lengths of texts, counts of lists and ranges
 * of numbers. Keeps the id as given. Returns null when it has no name.
 */
export function limitProfile(raw: unknown): Profile | null {
  if (!isObject(raw)) return null;
  const name = text(raw.name, 120).trim();
  if (name === "") return null;
  const rawAbilities = objectOrEmpty(raw.abilities);
  const abilities = perAbility((ability) => clampInt(rawAbilities[ability], 1, 30) ?? 10);
  return {
    id: text(raw.id, 200),
    name,
    source: text(raw.source, 40) || HOMEBREW_SOURCE,
    kind: text(raw.kind, 120),
    cr: text(raw.cr, 12),
    ac: clampInt(raw.ac, 0, 99),
    acNote: text(raw.acNote, 200),
    hp: clampInt(raw.hp, 0, 99999),
    hpFormula: text(raw.hpFormula, 60),
    speed: text(raw.speed, 200),
    abilities,
    saves: limitBonuses(raw.saves, ABILITIES, -20, 30),
    skills: limitBonuses(raw.skills, Object.keys(objectOrEmpty(raw.skills)).slice(0, 40), -20, 50),
    initiative: clampInt(raw.initiative, -20, 30) ?? abilityModifier(abilities.dex),
    sections: listUpTo(raw.sections, 12).flatMap(limitSection),
    basedOn: limitBasedOn(raw.basedOn),
  };
}

/** The mark from a file: an SRD id, null for a creature of its own, or undefined when the file is older or wrong. */
function limitBasedOn(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === "string" && value.startsWith("srd:") && value.length <= 200 ? value : undefined;
}

/**
 * The NatOne file. One with edited SRD copies carries the attribution the SRD's licence asks for, so whoever
 * receives it knows where those creatures come from.
 */
export function buildBackup(profiles: readonly Profile[]): string {
  const attribution = profiles.some(isSrdCopy) ? { attribution: t("file.srdAttribution") } : {};
  return JSON.stringify({ natone: FILE_VERSION, ...attribution, profiles }, null, 2);
}

export function isBackup(json: unknown): boolean {
  // "tirada" is the marker of files written before the project was renamed.
  return isObject(json) && (typeof json.natone === "number" || typeof json.tirada === "number") && Array.isArray(json.profiles);
}

export function parseBackup(json: unknown): { profiles: Profile[]; skipped: number } {
  const list = isObject(json) && Array.isArray(json.profiles) ? json.profiles : [];
  const profiles = list.map(sanitizeProfile).filter((p): p is Profile => p !== null);
  return { profiles, skipped: list.length - profiles.length };
}
