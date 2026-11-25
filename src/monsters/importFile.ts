import { t } from "../i18n";
import { isBackup, limitProfile, parseBackup } from "./homebrew";
import { parseMonsterFile } from "./parse5etools";
import type { Profile } from "./types";

/** Larger files would freeze the panel while they are read and parsed. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/**
 * Reads a NatOne backup or a 5etools file. Throws, with a message for the GM, when the file is too large, and
 * before reading it; a file that is not JSON throws a SyntaxError.
 */
export async function readImportFile(file: { size: number; text(): Promise<string> }): Promise<{ profiles: Profile[]; skipped: number }> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error(t("mon.tooBig", { mb: MAX_IMPORT_BYTES / 1024 / 1024 }));
  const json: unknown = JSON.parse(await file.text());
  if (isBackup(json)) return parseBackup(json);
  const parsed = parseMonsterFile(json);
  const profiles = parsed.profiles.flatMap((profile) => limitProfile(profile) ?? []);
  return { profiles, skipped: parsed.skipped + parsed.profiles.length - profiles.length };
}
