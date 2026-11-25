// Tracker writes shared by the panel and the background page.
import OBR from "@owlbear-rodeo/sdk";
import { KEY_COMBAT } from "../constants";
import { readCombat, sameCombat } from "../logic";
import type { Combat, Step } from "../types";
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
