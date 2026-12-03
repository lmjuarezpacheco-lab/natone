// The creature workshop: anoobdm.com/natone/taller/ shows it in a frame. A wide place to write homebrew creatures
// before the game, roll everything they have, and take them to Owlbear Rodeo as a NatOne file.
// Sheets live in this browser, in the same library the panel uses on this site.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { EditorFields, ErrorList } from "../components/Editor";
import { ExportAsk } from "../components/ExportAsk";
import { SheetView } from "../components/Sheet";
import { Tray } from "../components/Tray";
import { resizeBox } from "../dice/box";
import { useRoller } from "../dice/useRoller";
import { mergeRolls } from "../history";
import { plural, t } from "../i18n";
import { creatureFile, download, homebrewFile } from "../monsters/exportFile";
import {
  type Draft,
  HOMEBREW_SOURCE,
  type SheetBase,
  buildProfile,
  copyOfSrd,
  emptyDraft,
  isBackup,
  isHomebrew,
  isOwnCreature,
  isSrdCopy,
  newHomebrewId,
  parseBackup,
  profileToDraft,
} from "../monsters/homebrew";
import { MAX_IMPORT_BYTES } from "../monsters/importFile";
import { deleteProfile, getProfile, listHomebrew, listStored, saveProfiles } from "../monsters/library";
import { ABILITIES, type Profile, type ProfileSummary, summarize } from "../monsters/types";
import { type Prefs, loadPrefs, savePrefs } from "../prefs";
import type { Me, RollEntry } from "../types";
import { isObject } from "../validate";
import { SrdPicker } from "./SrdPicker";

/** A creature open in the workshop: where it is stored, and its fields as they are now. */
interface Open {
  base: SheetBase;
  draft: Draft;
}

/** "copy": an SRD copy just opened, saved with its first change, like a new creature. */
type SaveState = "new" | "copy" | "saving" | "saved" | "invalid" | "failed";
type View = "edit" | "test";

const ME: Me = { id: "me", name: t("sample.you"), role: "GM", color: "#7c5cff" };
/** Quiet time after the last keystroke before a valid sheet is saved. */
const SAVE_DELAY_MS = 450;

// --- What the browser keeps between visits ------------------------------------------------------
// The creature that was open last, and fields that could not be saved yet because something in them is wrong.
// A reload or a change of language reloads the frame, so these come back instead of being lost.

const KEY = "natone/taller";

interface Kept {
  last: string | null;
  unsaved: Record<string, Open>;
}

const isText = (value: unknown): value is string => typeof value === "string";
const textFields = (value: unknown, keys: readonly string[]) => isObject(value) && keys.every((key) => isText(value[key]));
const DRAFT_TEXTS = ["name", "kind", "cr", "ac", "acNote", "hp", "hpFormula", "speed", "initiative", "skills"] as const;
const FEATURE_TEXTS = ["section", "name", "text", "hit", "damage"] as const;

/** An entry read back from storage, if it still has the shape the editor needs. */
function restoreOpen(raw: unknown): Open | null {
  if (!isObject(raw) || !isObject(raw.base) || !isObject(raw.draft)) return null;
  const { id, source, basedOn } = raw.base;
  const draft = raw.draft;
  const fine =
    isText(id) &&
    isHomebrew(id) &&
    isText(source) &&
    textFields(draft, DRAFT_TEXTS) &&
    textFields(draft.abilities, ABILITIES) &&
    textFields(draft.saves, ABILITIES) &&
    Array.isArray(draft.features) &&
    draft.features.every((feature) => textFields(feature, FEATURE_TEXTS));
  return fine ? { base: { id, source, basedOn: isText(basedOn) ? basedOn : null }, draft: draft as unknown as Draft } : null;
}

function readKept(): Kept {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!isObject(raw)) return { last: null, unsaved: {} };
    const unsaved: Record<string, Open> = {};
    for (const entry of Object.values(isObject(raw.unsaved) ? raw.unsaved : {})) {
      const open = restoreOpen(entry);
      if (open) unsaved[open.base.id] = open;
    }
    return { last: isText(raw.last) ? raw.last : null, unsaved };
  } catch {
    return { last: null, unsaved: {} };
  }
}

function writeKept(kept: Kept): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage may be blocked or full: the workshop still works, it just forgets on reload.
  }
}

const without = (unsaved: Record<string, Open>, id: string) => Object.fromEntries(Object.entries(unsaved).filter(([key]) => key !== id));
const byName = (a: ProfileSummary, b: ProfileSummary) => a.name.localeCompare(b.name);
const upsert = (list: readonly ProfileSummary[], summary: ProfileSummary) => [...list.filter((s) => s.id !== summary.id), summary].sort(byName);

/** True while the window is as narrow as a phone: then editing and testing take turns. */
function useNarrow(): boolean {
  const query = "(max-width: 719px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

export function Workshop() {
  const [list, setList] = useState<ProfileSummary[] | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [kept, setKeptState] = useState<Kept>(readKept);
  const [open, setOpen] = useState<Open | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("new");
  const [status, setStatus] = useState("");
  const [askExport, setAskExport] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [view, setView] = useState<View>("edit");
  const [srdOpen, setSrdOpen] = useState(false);
  const srdButton = useRef<HTMLButtonElement>(null);
  const [rolls, setRolls] = useState<RollEntry[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const { throwDice, rolling, notice, setNotice, exclusive } = useRoller(prefs, true);
  const narrow = useNarrow();
  const fileInput = useRef<HTMLInputElement>(null);
  /** The fields have changed since the creature was opened, so there is something to save. */
  const touched = useRef(false);
  const keptNow = useRef(kept);

  const remember = (update: (current: Kept) => Kept) => {
    const next = update(keptNow.current);
    keptNow.current = next;
    writeKept(next);
    setKeptState(next);
  };

  const show = (next: Open, state: SaveState) => {
    touched.current = false;
    setOpen(next);
    setSaveState(state);
    setConfirmDelete(false);
    remember((current) => ({ ...current, last: next.base.id }));
  };
  const startNew = () => show({ base: { id: newHomebrewId(), source: HOMEBREW_SOURCE, basedOn: null }, draft: emptyDraft() }, "new");
  const openCreature = async (id: string) => {
    const unsaved = keptNow.current.unsaved[id];
    if (unsaved) {
      show(unsaved, "invalid");
      // Fields brought back from storage are saved as soon as they are valid.
      touched.current = true;
      return;
    }
    const profile = await getProfile(id).catch(() => null);
    if (!profile) return startNew();
    show({ base: { id, source: profile.source, basedOn: profile.basedOn ?? null }, draft: profileToDraft(profile) }, "saved");
  };
  const refreshList = async () => {
    const mine = (await listStored()).filter((s) => isHomebrew(s.id));
    setList(mine);
    return mine;
  };

  useEffect(() => {
    refreshList()
      .then(async (mine) => {
        const last = keptNow.current.last;
        if (last !== null && (mine.some((s) => s.id === last) || last in keptNow.current.unsaved)) await openCreature(last);
        else if (mine[0]) await openCreature(mine[0].id);
        else startNew();
      })
      .catch(() => setStorageError(true));
  }, []);

  const built = useMemo(() => (open ? buildProfile(open.draft, open.base) : null), [open]);
  const errors = built?.errors ?? [];

  // Every change is kept at once; a valid sheet is also saved to the library after a short pause.
  useEffect(() => {
    if (!open || !built || !touched.current) return;
    const current = open;
    remember((k) => ({ ...k, unsaved: { ...k.unsaved, [current.base.id]: current } }));
    if (built.errors.length > 0) {
      setSaveState("invalid");
      return;
    }
    setSaveState("saving");
    const profile = built.profile;
    const timer = setTimeout(() => {
      saveProfiles([profile])
        .then(() => {
          // A newer change waits for its own save, so it stays kept until then.
          if (keptNow.current.unsaved[profile.id]?.draft === current.draft) remember((k) => ({ ...k, unsaved: without(k.unsaved, profile.id) }));
          setList((items) => upsert(items ?? [], summarize(profile)));
          setSaveState("saved");
        })
        .catch(() => setSaveState("failed"));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [built]);

  // The 3D world follows the size of the tray.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const resize = () => {
      clearTimeout(timer);
      timer = setTimeout(resizeBox, 150);
    };
    window.addEventListener("resize", resize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", resize);
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(resizeBox, 60);
    return () => clearTimeout(timer);
  }, [view, narrow]);

  if (storageError) return <p class="empty ws-blocked">{t("mon.storageBlocked")}</p>;

  const change = (update: (current: Draft) => Draft) => {
    touched.current = true;
    setOpen((current) => current && { ...current, draft: update(current.draft) });
  };
  const updatePrefs = (patch: Partial<Prefs>) =>
    setPrefs((current) => {
      const next = { ...current, ...patch };
      savePrefs(next);
      return next;
    });

  const importFiles = async (files: FileList) => {
    let imported = 0;
    let skipped = 0;
    let first: string | null = null;
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      try {
        if (file.size > MAX_IMPORT_BYTES) throw new Error(t("mon.tooBig", { mb: MAX_IMPORT_BYTES / 1024 / 1024 }));
        const json: unknown = JSON.parse(await file.text());
        if (!isBackup(json)) throw new Error(t("ws.onlyNatone"));
        const parsed = parseBackup(json);
        await saveProfiles(parsed.profiles);
        imported += parsed.profiles.length;
        skipped += parsed.skipped;
        first ??= parsed.profiles[0]?.id ?? null;
      } catch (error) {
        const reason = error instanceof SyntaxError ? t("mon.notJson") : error instanceof Error ? error.message : t("mon.error");
        problems.push(`${file.name}: ${reason}`);
      }
    }
    const parts = [plural(imported, "ws.importedOne", "ws.importedMany", { n: imported })];
    if (skipped > 0) parts.push(plural(skipped, "mon.skippedOne", "mon.skippedMany", { n: skipped }));
    setStatus([...parts, ...problems].join(" "));
    await refreshList();
    if (first !== null) await openCreature(first);
  };

  const copies = (list ?? []).filter(isSrdCopy).length;
  const own = (list ?? []).filter(isOwnCreature).length;
  const exportAll = async (withCopies: boolean) => {
    setAskExport(false);
    const file = homebrewFile(await listHomebrew(), withCopies);
    download(file);
    setStatus(plural(file.count, "mon.exportedOne", "mon.exportedMany", { n: file.count }));
  };
  const exportOne = () => {
    if (!built) return "";
    const file = creatureFile(built.profile);
    download(file);
    return t("mon.exportedFile", { file: file.name });
  };

  const removeCurrent = async () => {
    if (!open) return;
    const id = open.base.id;
    await deleteProfile(id).catch(() => {});
    remember((k) => ({ ...k, unsaved: without(k.unsaved, id) }));
    const rest = (list ?? []).filter((s) => s.id !== id);
    setList(rest);
    if (rest[0]) await openCreature(rest[0].id);
    else startNew();
  };

  const closeSrd = () => {
    setSrdOpen(false);
    srdButton.current?.focus();
  };
  // A chosen SRD creature opens as an editable copy that remembers where it comes from.
  const pickSrd = (profile: Profile) => {
    closeSrd();
    const copy = copyOfSrd(profile);
    show({ base: { id: copy.id, source: copy.source, basedOn: copy.basedOn ?? null }, draft: profileToDraft(copy) }, "copy");
    setView("edit");
  };

  // The menu: stored creatures, creatures that were never saved, and the one being written now.
  const label = (name: string, id: string) => {
    const shown = name.trim() || t("ws.unnamed");
    return id in kept.unsaved ? t("ws.unsavedMark", { name: shown }) : shown;
  };
  const entries: { id: string; name: string; copy: boolean }[] = (list ?? []).map((s) => ({ id: s.id, name: s.name, copy: isSrdCopy(s) }));
  for (const entry of Object.values(kept.unsaved)) {
    if (!entries.some((e) => e.id === entry.base.id)) entries.push({ id: entry.base.id, name: entry.draft.name, copy: entry.base.basedOn !== null });
  }
  if (open && !entries.some((e) => e.id === open.base.id)) entries.push({ id: open.base.id, name: open.draft.name, copy: open.base.basedOn !== null });
  const named = (id: string) => (open?.base.id === id ? open.draft.name : (entries.find((e) => e.id === id)?.name ?? ""));
  const groups = [
    { title: t("ws.ownGroup"), items: entries.filter((e) => !e.copy) },
    { title: t("ws.copiesGroup"), items: entries.filter((e) => e.copy) },
  ].filter((group) => group.items.length > 0);

  const stateText: Record<SaveState, string> = {
    new: t("ws.startHint"),
    copy: t("ws.copyHint"),
    saving: t("ws.saving"),
    saved: t("ws.saved"),
    // The first thing to fix, where the eye already is; the full list waits at the end of the form.
    invalid: t(errors.length > 1 ? "ws.invalidMany" : "ws.invalidOne", { error: errors[0] ?? "", more: errors.length - 1 }),
    failed: t("ed.saveFailed"),
  };
  const stored = open !== null && (open.base.id in kept.unsaved || (list ?? []).some((s) => s.id === open.base.id));

  return (
    <div class="ws" data-view={view}>
      <header class="ws-bar">
        <label class="ws-pick">
          <span>{t("ws.creatures")}</span>
          <select value={open?.base.id ?? ""} onChange={(e) => void openCreature(e.currentTarget.value)}>
            {groups.map((group) => (
              <optgroup key={group.title} label={group.title}>
                {group.items
                  .slice()
                  .sort((a, b) => named(a.id).localeCompare(named(b.id)))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {label(named(item.id), item.id)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button type="button" class="primary" onClick={startNew}>
          {t("ws.new")}
        </button>
        <button ref={srdButton} type="button" aria-haspopup="dialog" aria-expanded={srdOpen} onClick={() => setSrdOpen(!srdOpen)}>
          {t("ws.fromSrd")}
        </button>
        <span class="ws-gap" />
        <button type="button" onClick={() => fileInput.current?.click()}>
          {t("mon.import")}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          onChange={(e) => {
            const files = e.currentTarget.files;
            if (files && files.length > 0) void importFiles(files);
            e.currentTarget.value = "";
          }}
        />
        {copies + own > 0 && !askExport && (
          <button type="button" onClick={() => (copies > 0 ? setAskExport(true) : void exportAll(false))}>
            {t("mon.export")}
          </button>
        )}
      </header>

      {(askExport || status) && (
        <div class="ws-notes">
          {askExport && <ExportAsk copies={copies} own={own} onExport={(withCopies) => void exportAll(withCopies)} onCancel={() => setAskExport(false)} />}
          {status && <p class="banner">{status}</p>}
        </div>
      )}

      <div class="ws-tabs segmented" role="tablist" aria-label={t("ws.views")}>
        {(["edit", "test"] as const).map((value) => (
          <button key={value} type="button" role="tab" class={view === value ? "on" : ""} aria-selected={view === value} onClick={() => setView(value)}>
            {t(value === "edit" ? "ws.edit" : "ws.test")}
          </button>
        ))}
      </div>

      <div class="ws-body">
        {srdOpen && <SrdPicker onPick={pickSrd} onClose={closeSrd} />}
        <section class="ws-edit" aria-label={t("ws.edit")} inert={narrow && view !== "edit"}>
          {open && (
            <div class="monsters editor">
              <p class={`ws-state ${saveState}`} aria-live="polite">
                {stateText[saveState]}
              </p>
              <EditorFields draft={open.draft} onChange={change} />
              {saveState === "invalid" && <ErrorList errors={errors} />}
              {stored && (
                <div class="ws-delete">
                  {confirmDelete ? (
                    <>
                      <button type="button" class="danger" onClick={() => void removeCurrent()}>
                        {t("ws.confirmDelete", { name: open.draft.name.trim() || t("ws.unnamed") })}
                      </button>
                      <button type="button" class="ghost" onClick={() => setConfirmDelete(false)}>
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button type="button" class="ghost danger" onClick={() => setConfirmDelete(true)}>
                      {t("ws.delete")}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        <section class="ws-test" aria-label={t("ws.test")} inert={narrow && view !== "test"}>
          <div class="ws-tray">
            <Tray
              open
              prefs={prefs}
              onPrefs={updatePrefs}
              rolls={rolls}
              rolling={rolling}
              notice={notice}
              onNotice={setNotice}
              exclusive={exclusive}
              atTable={false}
            />
          </div>
          <div class="ws-sheet">
            {open && built && (
              <SheetView
                key={open.base.id}
                profile={{ ...built.profile, name: built.profile.name || t("ws.unnamed") }}
                me={ME}
                throwDice={throwDice}
                rolling={rolling}
                onRolls={(entries) => setRolls((current) => mergeRolls(current, entries))}
                onExport={exportOne}
                exportBlocked={errors.length > 0 ? t("ws.fixToExport") : undefined}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
