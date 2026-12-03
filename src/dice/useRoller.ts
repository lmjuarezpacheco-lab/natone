import { useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import type { Prefs } from "../prefs";
import { RollCleared, clearBox, roll3d } from "./box";
import { throwWithRng } from "./notation";
import { findTheme } from "./themes";
import { type DiceGroup, type ThrowDice, matchesThrow } from "./throw";

/**
 * Throws dice in the 3D tray while it is open, and at once while it is closed. The panel and the creature
 * workshop both throw through it, so a roll behaves the same in both.
 */
export function useRoller(prefs: Prefs, trayOpen: boolean) {
  const [rolling, setRolling] = useState(false);
  const [notice, setNotice] = useState("");

  // The 3D engine takes one job at a time: a roll that starts before the last one settles would never finish.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function exclusive<T>(job: () => Promise<T>): Promise<T> {
    const result = queue.current.then(job, job);
    queue.current = result.catch(() => {});
    return result;
  }
  const trayOpenNow = useRef(trayOpen);
  trayOpenNow.current = trayOpen;
  const prefsNow = useRef(prefs);
  prefsNow.current = prefs;

  /** Rolls that are still waiting for their dice. */
  const pending = useRef(0);
  const throwDice: ThrowDice = (dice: readonly DiceGroup[]) => {
    // Closed tray: no 3D engine, the answer is immediate.
    if (!trayOpenNow.current) return Promise.resolve(throwWithRng(dice));
    // Sample dice from the settings preview give way to a real roll.
    if (pending.current === 0) clearBox();
    pending.current += 1;
    setRolling(true);
    return exclusive(async () => {
      try {
        if (!trayOpenNow.current) return throwWithRng(dice);
        setNotice("");
        const theme = findTheme(prefsNow.current.theme);
        const result = await roll3d("#dice-tray", dice, theme.id, prefsNow.current.themeColor);
        if (!matchesThrow(dice, result)) throw new Error("unexpected 3D dice result");
        return result;
      } catch (error) {
        // Cleared dice are not a failure of the engine, so there is nothing to tell the user.
        if (!(error instanceof RollCleared)) {
          console.warn("3D dice failed, using a plain roll.", error);
          setNotice(t("tray.fallback"));
        }
        return throwWithRng(dice);
      } finally {
        pending.current -= 1;
        setRolling(pending.current > 0);
      }
    });
  };

  return { throwDice, rolling, notice, setNotice, exclusive, pending };
}
