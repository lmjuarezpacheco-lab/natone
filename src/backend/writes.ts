// Writes to the room shared by the panel and the background page.
import OBR from "@owlbear-rodeo/sdk";
import { CH_ROLL, KEY_COMBAT } from "../constants";
import { MAX_BATCH, appendHistory } from "../history";
import type { RollEntry, Step } from "../types";
import { stepItemIds, writeStepDrafts } from "./items";

/** GM only. Owlbear Rodeo has no write that covers the scene and its items together, so the combat goes first:
 * the table never sees a turn that points at a token that already left. */
export async function writeStep(step: Step): Promise<void> {
  await OBR.scene.setMetadata({ [KEY_COMBAT]: step.combat });
  const ids = stepItemIds(step);
  if (ids.length > 0) await OBR.scene.items.updateItems(ids, (drafts) => writeStepDrafts(drafts, step));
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
