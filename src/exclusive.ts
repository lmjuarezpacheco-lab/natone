/** A click on the same control this soon after its run ended is the second half of a double click. */
export const REPEAT_GAP_MS = 400;

export interface LastRun {
  key: string;
  endedAt: number;
}

/** True when a click on `key` at `now` repeats the run of that same control that ended less than `gap` ms before. */
export function isRepeat(last: LastRun | null, key: string, now: number, gap = REPEAT_GAP_MS): boolean {
  return last !== null && last.key === key && now - last.endedAt < gap;
}

/**
 * Runs one task at a time. A call made while a task runs is dropped, so a double click cannot roll or write
 * twice. A call named after a control is also dropped when it repeats that control right after its run ended:
 * a quick task can finish between the two clicks of a double click. `onChange` hears when the runner becomes
 * busy and free again, to disable buttons meanwhile. `now` is the clock, in milliseconds.
 */
export function exclusive(onChange: (busy: boolean) => void, now: () => number = () => performance.now()) {
  let running = false;
  let last: LastRun | null = null;
  return async <T>(task: () => Promise<T>, key?: string): Promise<T | undefined> => {
    if (running || (key !== undefined && isRepeat(last, key, now()))) return undefined;
    running = true;
    onChange(true);
    try {
      return await task();
    } finally {
      running = false;
      if (key !== undefined) last = { key, endedAt: now() };
      onChange(false);
    }
  };
}
