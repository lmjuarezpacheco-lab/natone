// Writes to the room shared by the panel and the background page.
import OBR from "@owlbear-rodeo/sdk";
import { CH_ROLL, KEY_COMBAT } from "../constants";
import { MAX_BATCH, appendHistory } from "../history";
import { readCombat, sameCombat } from "../logic";
import type { Combat, RollEntry, Step } from "../types";
import { stepItemIds, writeStepDrafts } from "./items";

/**
 * GM only. Writes a step built from the combat state `from`, unless the scene has moved on since: then it
 * writes nothing and returns false, so a step computed from an old snapshot, or sent twice, is never applied.
 * Owlbear Rodeo has no write that covers the scene and its items together, so the combat goes first: the table
 * never sees a turn that points at a token that already left.
 */
export async function writeStep(step: Step, from: Combat): Promise<boolean> {
  const metadata = await OBR.scene.getMetadata();
  if (!sameCombat(readCombat(metadata[KEY_COMBAT]), from)) return false;
  await OBR.scene.setMetadata({ [KEY_COMBAT]: step.combat });
  const ids = stepItemIds(step);
  if (ids.length > 0) await OBR.scene.items.updateItems(ids, (drafts) => writeStepDrafts(drafts, step));
  return true;
}

/** Keeps rolls in this browser's log and shares those that are not hidden. Hidden rolls never leave this client. */
export function shareRolls(roomId: string, entries: readonly RollEntry[]): void {
  if (entries.length === 0) return;
  appendHistory(roomId, entries);
  const shared = entries.filter((entry) => !entry.hidden);
  for (let start = 0; start < shared.length; start += MAX_BATCH) {
    const batch = shared.slice(start, start + MAX_BATCH);
    void OBR.broadcast.sendMessage(CH_ROLL, batch.length === 1 ? batch[0] : batch, { destination: "REMOTE" });
  }
}
