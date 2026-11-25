// Runs in every client for as long as the room is open, even with the panel closed.
import OBR from "@owlbear-rodeo/sdk";
import { ownerOf, readItemData, setActive, toCombatants, writePatch } from "./backend/items";
import { syncTurnMarker } from "./backend/turnMarker";
import { receiveRolls, shareRolls } from "./backend/rolls";
import { writeStep } from "./backend/writes";
import { CH_REQUEST, CH_ROLL, ID, KEY_COMBAT, KEY_ITEM, KEY_SETTINGS } from "./constants";
import { initiativeEntries } from "./dice/entry";
import { cryptoRng } from "./dice/notation";
import { appendHistory } from "./history";
import { t } from "./i18n";
import { readCombat, readSettings, removeFromTracker, sanitizePlayerPatch } from "./logic";
import { loadPrefs } from "./prefs";

const asset = (file: string) => new URL(`${import.meta.env.BASE_URL}${file}`, location.origin).href;

function setupContextMenu(): void {
  void OBR.contextMenu.create({
    id: `${ID}/toggle`,
    icons: [
      {
        icon: asset("add.svg"),
        label: t("menu.add"),
        filter: {
          permissions: ["UPDATE"],
          every: [
            { key: "layer", value: "CHARACTER" },
            { key: ["metadata", KEY_ITEM, "active"], value: true, operator: "!=" },
          ],
        },
      },
      {
        icon: asset("remove.svg"),
        label: t("menu.remove"),
        filter: { permissions: ["UPDATE"], every: [{ key: "layer", value: "CHARACTER" }] },
      },
    ],
    onClick(context) {
      const ids = context.items.map((item) => item.id);
      if (context.items.every((item) => !readItemData(item)?.active)) void setTracked(ids, true);
      else void removeFromMenu(ids);
    },
  });
}

function setTracked(ids: string[], active: boolean): Promise<void> {
  return OBR.scene.items.updateItems(ids, (drafts) => {
    for (const draft of drafts) setActive(draft, active);
  });
}

/**
 * The GM's removal moves the turn in the same step, as Remove in the panel does. A player only takes tokens
 * out: the turn has one writer, the GM.
 */
async function removeFromMenu(ids: string[]): Promise<void> {
  if ((await OBR.player.getRole()) !== "GM") return setTracked(ids, false);
  const [items, sceneMetadata, roomMetadata, id, name, color] = await Promise.all([
    OBR.scene.items.getItems(),
    OBR.scene.getMetadata(),
    OBR.room.getMetadata(),
    OBR.player.getId(),
    OBR.player.getName(),
    OBR.player.getColor(),
  ]);
  const combatants = toCombatants(items);
  const settings = readSettings(roomMetadata[KEY_SETTINGS]);
  const combat = readCombat(sceneMetadata[KEY_COMBAT]);
  const step = removeFromTracker(combatants, combat, settings, ids, cryptoRng);
  if (!(await writeStep(step, combat))) return;
  // A round that ended with automatic re-roll rolled for everyone left, as Next would.
  shareRolls(OBR.room.id, initiativeEntries({ id, name, color, role: "GM" }, combatants, step.patches));
}

/**
 * A player asked to change a token. Only a GM's client applies it, and only when the GM setting is on
 * and the sender owns the token. The sender is identified by the connection, not by the message.
 */
async function handleRequest(event: { data: unknown; connectionId: string }): Promise<void> {
  if ((await OBR.player.getRole()) !== "GM") return;
  if (typeof event.data !== "object" || event.data === null) return;
  const { itemId, patch: rawPatch } = event.data as { itemId?: unknown; patch?: unknown };
  const patch = sanitizePlayerPatch(rawPatch);
  if (typeof itemId !== "string" || !patch) return;

  const [roomMetadata, players, items] = await Promise.all([
    OBR.room.getMetadata(),
    OBR.party.getPlayers(),
    OBR.scene.items.getItems([itemId]),
  ]);
  if (!readSettings(roomMetadata[KEY_SETTINGS]).playersEditOwn) return;
  const sender = players.find((player) => player.connectionId === event.connectionId);
  const item = items[0];
  const data = item ? readItemData(item) : null;
  if (!sender || !item || !data?.active || ownerOf(item, data) !== sender.id) return;

  await OBR.scene.items.updateItems([itemId], (drafts) => {
    for (const draft of drafts) writePatch(draft, patch);
  });
}

/** Keeps the turn frame on the map in step with the tracker. */
function setupTurnMarker(): void {
  let role: string | undefined;
  OBR.scene.onReadyChange(syncTurnMarker);
  OBR.scene.onMetadataChange(syncTurnMarker);
  OBR.scene.items.onChange(syncTurnMarker);
  OBR.scene.grid.onChange(syncTurnMarker);
  OBR.room.onMetadataChange(syncTurnMarker);
  // Player changes fire on every selection. Only a change of role matters here.
  OBR.player.onChange((player) => {
    if (player.role !== role) syncTurnMarker();
    role = player.role;
  });
  syncTurnMarker();
}

OBR.onReady(() => {
  setupContextMenu();
  setupTurnMarker();
  OBR.broadcast.onMessage(CH_REQUEST, (event) => void handleRequest(event));
  OBR.broadcast.onMessage(CH_ROLL, async (event) => {
    const rolls = await receiveRolls(event);
    if (rolls.length === 0) return;
    appendHistory(OBR.room.id, rolls);
    if (!loadPrefs().notify) return;
    // Initiative rolls show in the tracker. A notification per combatant would bury the table.
    for (const roll of rolls.filter((r) => r.kind !== "initiative")) {
      void OBR.notification.show(`${roll.playerName}: ${roll.label ? `${roll.label}, ` : ""}${roll.notation} = ${roll.total}`);
    }
  });
});
