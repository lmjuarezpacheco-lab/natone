import { isImage, type Item } from "@owlbear-rodeo/sdk";
import { KEY_ITEM } from "../constants";
import { BONUS_RANGE, INITIATIVE_RANGE } from "../logic";
import { clampInt } from "../validate";
import type { Combatant, Patch, Step } from "../types";

const TOKEN_LAYERS = new Set(["CHARACTER", "MOUNT"]);

/** Shape stored in a token's metadata. `active: false` keeps the bonus after the token leaves the tracker. */
export interface ItemData {
  active: boolean;
  initiative: number | null;
  bonus: number;
  ownerId?: string;
  profileId?: string;
}

/** What a token holds before the tracker first writes to it. */
const NEW_ITEM_DATA: ItemData = { active: true, initiative: null, bonus: 0 };
const dataOrNew = (item: Item): ItemData => readItemData(item) ?? NEW_ITEM_DATA;

export function readItemData(item: Item): ItemData | null {
  const raw = item.metadata[KEY_ITEM];
  if (typeof raw !== "object" || raw === null) return null;
  const input = raw as Record<string, unknown>;
  return {
    active: input.active === true,
    initiative: clampInt(input.initiative, INITIATIVE_RANGE.min, INITIATIVE_RANGE.max),
    bonus: clampInt(input.bonus, BONUS_RANGE.min, BONUS_RANGE.max) ?? 0,
    ...(typeof input.ownerId === "string" ? { ownerId: input.ownerId } : {}),
    ...(typeof input.profileId === "string" ? { profileId: input.profileId } : {}),
  };
}

export function ownerOf(item: Item, data: ItemData): string {
  return data.ownerId ?? item.createdUserId;
}

/** The token is in the tracker and belongs to this player. */
export function ownsTrackedToken(item: Item, playerId: string): boolean {
  const data = readItemData(item);
  return data !== null && data.active && ownerOf(item, data) === playerId;
}

export function toCombatants(items: readonly Item[]): Combatant[] {
  return items.flatMap((item) => {
    const data = readItemData(item);
    if (!data?.active) return [];
    return [
      {
        id: item.id,
        name: (isImage(item) && item.text.plainText.trim()) || item.name,
        image: isImage(item) ? item.image.url : undefined,
        initiative: data.initiative,
        bonus: data.bonus,
        ownerId: ownerOf(item, data),
        profileId: data.profileId ?? null,
        visible: item.visible,
      },
    ];
  });
}

/** Mutates a draft item inside `updateItems`. */
export function writePatch(draft: Item, patch: Patch): void {
  const current = dataOrNew(draft);
  const { profileId, ...rest } = patch;
  const next: ItemData = { ...current, ...rest };
  if (profileId === null) delete next.profileId;
  else if (profileId !== undefined) next.profileId = profileId;
  draft.metadata[KEY_ITEM] = next;
}

export function setActive(draft: Item, active: boolean): void {
  const current = dataOrNew(draft);
  draft.metadata[KEY_ITEM] = { ...current, active, initiative: active ? current.initiative : null };
}

/** Mutates a draft item inside `updateItems`. Returns false for items that are not tokens. */
export function linkProfile(draft: Item, profileId: string, bonus: number): boolean {
  if (!TOKEN_LAYERS.has(draft.layer)) return false;
  draft.metadata[KEY_ITEM] = { ...dataOrNew(draft), active: true, bonus, profileId };
  return true;
}

/** Ids of the tokens a step changes. */
export function stepItemIds(step: Step): string[] {
  return [...new Set([...Object.keys(step.patches), ...(step.remove ?? [])])];
}

/** Mutates draft items inside `updateItems` for one step: removed tokens leave, the others take their patch. */
export function writeStepDrafts(drafts: Item[], step: Step): void {
  const remove = new Set(step.remove);
  for (const draft of drafts) {
    if (remove.has(draft.id)) setActive(draft, false);
    else if (step.patches[draft.id]) writePatch(draft, step.patches[draft.id]);
  }
}
