import { cryptoRng } from "./dice/notation";
import { countRolls, feedRng, type Rng } from "./logic";
import type { Step } from "./types";

export interface StepResult {
  step: Step;
  /** False when the table refused the step: it was built from a turn that is no longer the current one. */
  applied: boolean;
  /** How many dice were thrown for the step. */
  thrown: number;
}

/** Throws the d20s a step asks for, builds the step from those faces and hands it to `apply`. */
export async function rollAndApply(
  build: (rng: Rng) => Step,
  throwFaces: (count: number) => Promise<number[]>,
  apply: (step: Step) => Promise<boolean>,
): Promise<StepResult> {
  const faces = await throwFaces(countRolls(build));
  const step = build(feedRng(faces, cryptoRng));
  return { step, applied: await apply(step), thrown: faces.length };
}

/** True when dice were thrown for a step the table refused: the person who rolled should hear about it. */
export function lostRoll(result: StepResult): boolean {
  return !result.applied && result.thrown > 0;
}
