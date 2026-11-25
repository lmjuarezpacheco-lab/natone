import { DIE_SIDES, MAX_MODIFIER } from "./dice/notation";
import type { DieResult, RollEntry } from "./types";
import { isObject } from "./validate";

// One round of initiative for a full table adds a line per combatant.
const MAX_ROLLS = 80;
/** Most rolls accepted from one shared message. */
export const MAX_BATCH = 40;
const key = (roomId: string) => `tirada/rolls/${roomId}`;

/** Who sent a shared roll, as Owlbear Rodeo's party list knows them. */
export interface Sender {
  id: string;
  name: string;
  color: string;
}

const NEUTRAL_COLOR = "#888888";
/** Colours end up in a style attribute. Only this form is let through. */
const safeColor = (color: unknown) => (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : NEUTRAL_COLOR);

const isDieSize = (sides: unknown): sides is number => (DIE_SIDES as readonly unknown[]).includes(sides);
const isFace = (value: unknown, sides: number): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= sides;

/** A die that exists: one of the panel's sizes, with an integer face from 1 to its size. */
function parseDie(raw: unknown): DieResult | null {
  if (!isObject(raw)) return null;
  const { sides, value, dropped } = raw;
  if (!isDieSize(sides) || !isFace(value, sides)) return null;
  return { sides, value, ...(dropped === true ? { dropped: true } : {}) };
}

function parseDice(raw: unknown): DieResult[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 64) return null;
  const dice = raw.map(parseDie);
  return dice.every((die) => die !== null) ? (dice as DieResult[]) : null;
}

const isModifier = (value: unknown): value is number =>
  Number.isInteger(value) && Math.abs(value as number) <= MAX_MODIFIER;

/** The fields every roll must have, with the right types. */
interface RollShape {
  id: string;
  playerId: string;
  playerName: string;
  notation: string;
  modifier: number;
  time: number;
  [field: string]: unknown;
}
const TEXT_FIELDS = ["id", "playerId", "playerName", "notation"] as const;
const hasRollShape = (r: Record<string, unknown>): r is RollShape =>
  TEXT_FIELDS.every((field) => typeof r[field] === "string") && isModifier(r.modifier) && typeof r.time === "number";

/** What a roll is for and whether it comes from the tracker. Both are optional. */
function rollPurpose(r: RollShape): Pick<RollEntry, "label" | "kind"> {
  return {
    ...(typeof r.label === "string" && r.label ? { label: r.label.slice(0, 80) } : {}),
    ...(r.kind === "initiative" ? { kind: "initiative" as const } : {}),
  };
}

/**
 * Validates a roll kept in this browser's log. The total is recomputed from the dice that count and the
 * modifier: a total sent by someone else is never shown.
 */
export function parseRoll(raw: unknown): RollEntry | null {
  if (!isObject(raw) || !hasRollShape(raw)) return null;
  const dice = parseDice(raw.dice);
  if (!dice) return null;
  return {
    id: raw.id.slice(0, 64),
    playerId: raw.playerId.slice(0, 64),
    playerName: raw.playerName.slice(0, 60),
    color: safeColor(raw.color),
    ...rollPurpose(raw),
    notation: raw.notation.slice(0, 80),
    dice,
    modifier: raw.modifier,
    total: dice.reduce((sum, die) => sum + (die.dropped ? 0 : die.value), raw.modifier),
    hidden: raw.hidden === true,
    time: raw.time,
  };
}

/**
 * Validates a shared message: one roll, or a list of rolls made together. The player's identity and colour
 * come from `sender`, the connection that sent it, never from the message.
 */
export function parseRolls(raw: unknown, sender: Sender): RollEntry[] {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_BATCH) : [raw];
  const identity = { playerId: sender.id, playerName: sender.name.slice(0, 60), color: safeColor(sender.color) };
  return list.flatMap((item) => {
    const roll = parseRoll(item);
    return roll ? [{ ...roll, ...identity }] : [];
  });
}

/** Newest first, without duplicates, limited to the last rolls. */
export function mergeRolls(current: readonly RollEntry[], incoming: readonly RollEntry[]): RollEntry[] {
  const byId = new Map<string, RollEntry>();
  for (const roll of [...incoming, ...current]) if (!byId.has(roll.id)) byId.set(roll.id, roll);
  return [...byId.values()].sort((a, b) => b.time - a.time).slice(0, MAX_ROLLS);
}

export function loadHistory(roomId: string): RollEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key(roomId)) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((r) => parseRoll(r) ?? []);
  } catch {
    return [];
  }
}

export function appendHistory(roomId: string, rolls: readonly RollEntry[]): void {
  if (rolls.length === 0) return;
  try {
    localStorage.setItem(key(roomId), JSON.stringify(mergeRolls(loadHistory(roomId), rolls)));
  } catch {
    // Storage can be blocked inside an embedded page. The log then lives in memory only.
  }
}

export function isHistoryKey(roomId: string, storageKey: string | null): boolean {
  return storageKey === key(roomId);
}
