// Dice rolls between clients, shared by the panel and the background page.
import OBR from "@owlbear-rodeo/sdk";
import { CH_ROLL } from "../constants";
import { MAX_BATCH, appendHistory, parseRolls } from "../history";
import type { RollEntry } from "../types";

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

/**
 * The rolls in a shared message, signed by the player behind the connection that sent it. A message from a
 * connection that is not in the party gives nothing.
 */
export async function receiveRolls(event: { data: unknown; connectionId: string }): Promise<RollEntry[]> {
  const players = await OBR.party.getPlayers();
  const sender = players.find((player) => player.connectionId === event.connectionId);
  return sender ? parseRolls(event.data, sender) : [];
}
