// Monster sheets are stored in this browser only (IndexedDB). They are never sent to the room.
// The creatures of the SRD 5.2.1 come with the extension: they are read from its files, in the panel's
// language, and never written to the browser's storage.
import { lang } from "../i18n";
import { HOMEBREW_RANGE, isHomebrew, legacyBasedOn, withBasedOn } from "./homebrew";
import { type Profile, type ProfileSummary, summarize } from "./types";

/** Sheets that come with the extension. Their ids are the same in both languages. */
export const isBuiltIn = (id: string) => id.startsWith("srd:");

let srd: Promise<Profile[]> | null = null;
function builtIn(): Promise<Profile[]> {
  srd ??= (lang() === "en" ? import("./srd/en.json") : import("./srd/es.json")).then((module) => module.default as Profile[]);
  srd.catch(() => (srd = null));
  return srd;
}

const DB_NAME = "tirada";
const PROFILES = "profiles";
const SUMMARIES = "summaries";

let database: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PROFILES, { keyPath: "id" });
      request.result.createObjectStore(SUMMARIES, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  database.catch(() => (database = null));
  return database;
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Every sheet: the ones stored in this browser and the ones that come with the extension. */
export async function listSummaries(): Promise<ProfileSummary[]> {
  const [mine, included] = await Promise.all([listStored(), builtIn().catch(() => [] as Profile[])]);
  const ids = new Set(mine.map((s) => s.id));
  const all = [...mine, ...included.filter((p) => !ids.has(p.id)).map(summarize)];
  return all.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
}

/** The SRD creatures that come with the extension, by name. The workshop offers them to start a copy from. */
export async function listBuiltIn(): Promise<ProfileSummary[]> {
  return (await builtIn()).map(summarize).sort((a, b) => a.name.localeCompare(b.name));
}

/** Only the sheets stored in this browser. The included SRD creatures are not loaded for it. */
export async function listStored(): Promise<ProfileSummary[]> {
  const db = await open();
  const stored = await result<ProfileSummary[]>(db.transaction(SUMMARIES).objectStore(SUMMARIES).getAll());
  return markLegacy(db, stored);
}

/**
 * Sheets made in the editor before 0.5.0 have no basedOn mark. They get it here, once: a sheet named like an SRD
 * creature becomes a copy of it, any other a creature of its own. If the names cannot load, they wait for next time.
 */
async function markLegacy(db: IDBDatabase, stored: ProfileSummary[]): Promise<ProfileSummary[]> {
  const legacy = stored.filter((s) => isHomebrew(s.id) && s.basedOn === undefined);
  if (legacy.length === 0) return stored;
  const names = await srdIdsByName().catch(() => null);
  if (!names) return stored;
  const marks = new Map(legacy.map((s) => [s.id, legacyBasedOn(s.name, names)]));
  const transaction = db.transaction([PROFILES, SUMMARIES], "readwrite");
  const profiles = transaction.objectStore(PROFILES);
  for (const [id, basedOn] of marks) {
    const read = profiles.get(id);
    read.onsuccess = () => {
      const profile = read.result as Profile | undefined;
      if (!profile) return;
      const marked = withBasedOn(profile, basedOn);
      profiles.put(marked);
      transaction.objectStore(SUMMARIES).put(summarize(marked));
    };
  }
  await done(transaction);
  return stored.map((s) => (marks.has(s.id) ? withBasedOn(s, marks.get(s.id)!) : s));
}

/** SRD names in lower case, in both languages (the panel may have been in the other one), with their ids. */
async function srdIdsByName(): Promise<Map<string, string>> {
  const [es, en] = await Promise.all([import("./srd/es.json"), import("./srd/en.json")]);
  const names = new Map<string, string>();
  for (const profile of [...es.default, ...en.default] as Profile[]) names.set(profile.name.trim().toLocaleLowerCase(), profile.id);
  return names;
}

export async function getProfile(id: string): Promise<Profile | null> {
  const db = await open();
  const stored = await result<Profile | undefined>(db.transaction(PROFILES).objectStore(PROFILES).get(id));
  if (stored) return stored;
  if (!isBuiltIn(id)) return null;
  return (await builtIn()).find((p) => p.id === id) ?? null;
}

/** Adds sheets. A sheet with the same name and source replaces the old one. */
export async function saveProfiles(profiles: readonly Profile[]): Promise<void> {
  const db = await open();
  const transaction = db.transaction([PROFILES, SUMMARIES], "readwrite");
  for (const profile of profiles) {
    transaction.objectStore(PROFILES).put(profile);
    transaction.objectStore(SUMMARIES).put(summarize(profile));
  }
  await done(transaction);
}

export async function deleteProfile(id: string): Promise<void> {
  const db = await open();
  const transaction = db.transaction([PROFILES, SUMMARIES], "readwrite");
  transaction.objectStore(PROFILES).delete(id);
  transaction.objectStore(SUMMARIES).delete(id);
  await done(transaction);
}

/** Deletes the sheets stored in this browser. The included ones stay. */
export async function clearLibrary(): Promise<void> {
  const db = await open();
  const transaction = db.transaction([PROFILES, SUMMARIES], "readwrite");
  transaction.objectStore(PROFILES).clear();
  transaction.objectStore(SUMMARIES).clear();
  await done(transaction);
}

/** Full sheets created inside the extension, for the backup file. */
export async function listHomebrew(): Promise<Profile[]> {
  const db = await open();
  return result<Profile[]>(db.transaction(PROFILES).objectStore(PROFILES).getAll(IDBKeyRange.bound(...HOMEBREW_RANGE)));
}
