import { useEffect, useRef, useState } from "preact/hooks";
import type { ThrowDice } from "../dice/throw";
import { signed } from "../format";
import { plural, t } from "../i18n";
import { copyOfSrd, isHomebrew, isOwnCreature, isSrdCopy, sourceLabel } from "../monsters/homebrew";
import { creatureFile, download, homebrewFile } from "../monsters/exportFile";
import { readImportFile } from "../monsters/importFile";
import { clearLibrary, deleteProfile, getProfile, isBuiltIn, listHomebrew, listSummaries, saveProfiles } from "../monsters/library";
import type { Profile, ProfileSummary } from "../monsters/types";
import type { Backend, State } from "../types";
import { Editor } from "./Editor";
import { ExportAsk } from "./ExportAsk";
import { SheetView } from "./Sheet";

interface Props {
  backend: Backend;
  state: State;
  throwDice: ThrowDice;
  /** Dice are rolling in the tray, from this tab or another one. */
  rolling: boolean;
  /** Sheet to show, or null for the list. */
  openId: string | null;
  onOpen: (id: string | null) => void;
}

const LIST_LIMIT = 80;

export function Monsters({ backend, state, throwDice, rolling, openId, onOpen }: Props) {
  const [summaries, setSummaries] = useState<ProfileSummary[] | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [askExport, setAskExport] = useState(false);
  /** Sheet being edited, "new" for a blank one, or null when the editor is closed. */
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  /** Changes after a save, so an open sheet reloads. */
  const [version, setVersion] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () =>
    listSummaries()
      .then(setSummaries)
      .catch(() => setStorageError(true));
  useEffect(() => void refresh(), []);

  const importFiles = async (files: FileList) => {
    let imported = 0;
    let skipped = 0;
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const parsed = await readImportFile(file);
        await saveProfiles(parsed.profiles);
        imported += parsed.profiles.length;
        skipped += parsed.skipped;
      } catch (error) {
        const reason = error instanceof SyntaxError ? t("mon.notJson") : error instanceof Error ? error.message : t("mon.error");
        problems.push(`${file.name}: ${reason}`);
      }
    }
    const parts = [plural(imported, "mon.importedOne", "mon.importedMany", { n: imported })];
    if (skipped > 0) parts.push(plural(skipped, "mon.skippedOne", "mon.skippedMany", { n: skipped }));
    parts.push(...problems);
    setStatus(parts.join(" "));
    await refresh();
  };

  if (storageError) {
    return <p class="empty">{t("mon.storageBlocked")}</p>;
  }

  const copies = (summaries ?? []).filter(isSrdCopy).length;
  const ownCreatures = (summaries ?? []).filter(isOwnCreature).length;
  const exportHomebrew = async (withCopies: boolean) => {
    setAskExport(false);
    const file = homebrewFile(await listHomebrew(), withCopies);
    download(file);
    setStatus(plural(file.count, "mon.exportedOne", "mon.exportedMany", { n: file.count }));
  };

  if (editing !== null) {
    return (
      <Editor
        initial={editing === "new" ? null : editing}
        onCancel={() => setEditing(null)}
        onSave={async (profile) => {
          await saveProfiles([profile]);
          setEditing(null);
          setVersion(version + 1);
          setStatus("");
          onOpen(profile.id);
          await refresh();
        }}
      />
    );
  }

  if (openId !== null) {
    return (
      <Sheet
        key={`${openId}:${version}`}
        id={openId}
        onEdit={setEditing}
        backend={backend}
        state={state}
        throwDice={throwDice}
        rolling={rolling}
        onBack={() => onOpen(null)}
        onDeleted={() => {
          onOpen(null);
          void refresh();
        }}
      />
    );
  }

  const needle = query.trim().toLowerCase();
  const matches = (summaries ?? []).filter(
    (s) =>
      needle === "" ||
      s.name.toLowerCase().includes(needle) ||
      s.source.toLowerCase() === needle ||
      (needle === "srd" && (isBuiltIn(s.id) || isSrdCopy(s))),
  );
  /** Sheets stored in this browser; the included ones cannot be deleted. */
  const own = (summaries ?? []).filter((s) => !isBuiltIn(s.id)).length;

  return (
    <div class="monsters">
      <div class="monster-toolbar">
        <button type="button" class="primary" onClick={() => fileInput.current?.click()}>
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
        <button type="button" onClick={() => setEditing("new")}>
          {t("mon.new")}
        </button>
        <span class="muted count">{summaries ? plural(summaries.length, "mon.sheetsOne", "mon.sheetsMany", { n: summaries.length }) : t("common.loading")}</span>
      </div>
      {status && <p class="banner">{status}</p>}

      {summaries && summaries.length === 0 ? (
        <p class="empty">
          {t("mon.emptyBefore")} <code>bestiary-*.json</code>
          {t("mon.emptyAfter")}
        </p>
      ) : (
        <>
          <input
            class="search"
            type="text"
            aria-label={t("mon.search")}
            placeholder={t("mon.searchPlaceholder")}
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <ul class="monster-list">
            {matches.slice(0, LIST_LIMIT).map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onOpen(s.id)}>
                  <span class="name">{s.name}</span>
                  <span class="owner">
                    {s.cr !== "" && `CR ${s.cr} · `}
                    {s.kind}
                    {s.source && ` · ${sourceLabel(s)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {matches.length > LIST_LIMIT && (
            <p class="hint">{t("mon.more", { n: matches.length - LIST_LIMIT })}</p>
          )}
          {summaries && matches.length === 0 && <p class="empty">{t("mon.noResults")}</p>}
          {summaries && summaries.some((s) => isBuiltIn(s.id)) && <p class="hint">{t("mon.srdIncluded")}</p>}
          {askExport && (
            <ExportAsk copies={copies} own={ownCreatures} onExport={(withCopies) => void exportHomebrew(withCopies)} onCancel={() => setAskExport(false)} />
          )}
          {summaries && own > 0 && (
            <div class="minor-buttons">
              {copies + ownCreatures > 0 && !askExport && (
                <button type="button" class="ghost" onClick={() => (copies > 0 ? setAskExport(true) : void exportHomebrew(false))}>
                  {t("mon.export")}
                </button>
              )}
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    class="danger"
                    onClick={async () => {
                      await clearLibrary();
                      setConfirmClear(false);
                      setStatus(t("mon.cleared"));
                      await refresh();
                    }}
                  >
                    {t("mon.confirmClear", { n: own })}
                  </button>
                  <button type="button" class="ghost" onClick={() => setConfirmClear(false)}>
                    {t("common.cancel")}
                  </button>
                </>
              ) : (
                <button type="button" class="ghost danger" onClick={() => setConfirmClear(true)}>
                  {t("mon.clear")}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface SheetProps {
  id: string;
  backend: Backend;
  state: State;
  throwDice: ThrowDice;
  rolling: boolean;
  onBack: () => void;
  onDeleted: () => void;
  onEdit: (profile: Profile) => void;
}

/** The panel's sheet: loads it from the library, with back, edit, delete, assign and export around it. */
function Sheet({ id, backend, state, throwDice, rolling, onBack, onDeleted, onEdit }: SheetProps) {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);

  useEffect(() => {
    getProfile(id)
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [id]);

  if (profile === undefined) return <p class="empty">{t("common.loading")}</p>;
  if (profile === null) {
    return (
      <div class="monsters">
        <button type="button" class="ghost" onClick={onBack}>
          {t("mon.back")}
        </button>
        <p class="empty">{t("mon.missing")}</p>
      </div>
    );
  }

  const assign = async () => {
    const ids = await backend.getSelection();
    if (ids.length === 0) return t("mon.selectFirst");
    const changed = await backend.assignProfile(ids, profile.id, profile.initiative);
    return changed > 0 ? plural(changed, "mon.assignedOne", "mon.assignedMany", { n: changed, bonus: signed(profile.initiative) }) : t("mon.noTokens");
  };
  const exportOne = () => {
    const file = creatureFile(profile);
    download(file);
    return t("mon.exportedFile", { file: file.name });
  };

  const toolbar = (
    <div class="statusbar">
      <button type="button" class="ghost" onClick={onBack}>
        {t("mon.back")}
      </button>
      <span>
        {isBuiltIn(profile.id) ? (
          // Included sheets are read-only: editing makes a copy that remembers which creature it was.
          <button type="button" class="ghost" onClick={() => onEdit(copyOfSrd(profile))}>
            {t("mon.editCopy")}
          </button>
        ) : (
          <>
            <button type="button" class="ghost" onClick={() => onEdit(profile)}>
              {t("mon.edit")}
            </button>
            <button
              type="button"
              class="ghost danger"
              onClick={async () => {
                await deleteProfile(profile.id);
                onDeleted();
              }}
            >
              {t("mon.delete")}
            </button>
          </>
        )}
      </span>
    </div>
  );

  return (
    <SheetView
      profile={profile}
      me={state.me}
      throwDice={throwDice}
      rolling={rolling}
      onRolls={(entries) => backend.sendRolls(entries)}
      toolbar={toolbar}
      onAssign={assign}
      canHide
      // Sheets made in the editor can leave as a file. The included ones are already in every NatOne, and sheets
      // imported from 5etools are shared with the file they came from.
      onExport={isHomebrew(profile.id) ? exportOne : undefined}
    />
  );
}
