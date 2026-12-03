// Files that carry sheets out of this browser: one creature to share it, or every homebrew sheet as a backup.
// Both are NatOne files ({ natone: 1, profiles: [...] }) that "Import JSON" reads back.
import { t } from "../i18n";
import { buildBackup, isOwnCreature, isSrdCopy } from "./homebrew";
import type { Profile } from "./types";

export interface ExportFile {
  name: string;
  text: string;
  count: number;
}

/** "natone-" and the creature's name without accents, spaces or symbols. */
export function creatureFileName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
  return `natone-${slug || t("file.creature")}.json`;
}

export const creatureFile = (profile: Profile): ExportFile => ({
  name: creatureFileName(profile.name),
  text: buildBackup([profile]),
  count: 1,
});

/** The creatures made from scratch, and the edited SRD copies only when asked for. */
export function homebrewFile(profiles: readonly Profile[], withCopies: boolean): ExportFile {
  const chosen = profiles.filter((profile) => isOwnCreature(profile) || (withCopies && isSrdCopy(profile)));
  return { name: "natone-homebrew.json", text: buildBackup(chosen), count: chosen.length };
}

/** Hands the file to the browser as a download. */
export function download(file: ExportFile): void {
  const url = URL.createObjectURL(new Blob([file.text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers drop a download whose address is revoked at once.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
