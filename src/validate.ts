// Checks for data that comes from outside the panel: the room, files, other clients.

/** A plain object, not null and not an array. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A finite number rounded and kept within `min` and `max`, or null when it is not a number. */
export function clampInt(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, Math.round(value)));
}
