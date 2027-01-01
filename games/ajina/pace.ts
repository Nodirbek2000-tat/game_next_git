// Keeps the game smooth on any phone: watches the real frame rate and trades sharpness for speed (and back). Pure, unit tested.

import type { ViewLevel } from "./config";

export interface PaceStep {
  level: ViewLevel;
  /** drawing buffer pixels per CSS pixel */
  ratio: number;
}

/** from the prettiest to the cheapest; only the 3D canvas changes, the camera picture and the buttons stay sharp */
export const PACE_STEPS: readonly PaceStep[] = [
  { level: "high", ratio: 1.75 },
  { level: "medium", ratio: 1.4 },
  { level: "medium", ratio: 1.1 },
  { level: "low", ratio: 1 },
  { level: "low", ratio: 0.8 },
  { level: "low", ratio: 0.62 },
];

const WINDOW_MS = 1000;
/** below this share of the target the window counts as slow */
const SLOW = 0.8;
const GOOD = 0.95;
/** good windows in a row before a prettier step is tried */
const UP_AFTER = 10;
/** a gap this long is not a slow frame but a pause (tab hidden, permission dialog) */
const GAP_MS = 400;

export class Pace {
  private i: number;
  private readonly first: number;
  private t = 0;
  private n = 0;
  private slow = 0;
  private good = 0;
  /** the prettiest step allowed: the first one, or a cheaper one after a second try has failed too */
  private ceiling = 0;
  /** the current step was reached by going back up */
  private raised = false;
  private target = 60;
  /** frame rate on the first step: no gain on the cheapest one = the browser itself limits it (battery saver), not our drawing */
  private before = 0;
  /** last measured frame rate, for the debug line */
  fps = 0;

  constructor(
    start: number,
    private readonly fixed = false,
  ) {
    this.i = Math.max(0, Math.min(PACE_STEPS.length - 1, start));
    this.first = this.i;
    this.ceiling = this.i;
  }

  get step(): PaceStep {
    return PACE_STEPS[this.i];
  }

  /** Call once per drawn frame with the time since the last one; true = `step` changed. */
  frame(ms: number): boolean {
    if (!(ms > 0) || ms > GAP_MS) return false;
    this.t += ms;
    this.n++;
    if (this.t < WINDOW_MS) return false;
    this.fps = (this.n * 1000) / this.t;
    this.t = 0;
    this.n = 0;
    return !this.fixed && this.judge(this.fps);
  }

  private judge(fps: number): boolean {
    if (fps < this.target * SLOW) {
      this.good = 0;
      if (++this.slow < 2) return false;
      this.slow = 0;
      return this.down(fps);
    }
    this.slow = 0;
    this.good = fps > this.target * GOOD ? this.good + 1 : 0;
    if (this.good < UP_AFTER || this.i <= this.ceiling) return false;
    this.good = 0;
    this.i--;
    this.raised = true;
    return true;
  }

  private down(fps: number): boolean {
    if (this.i === this.first) this.before = fps;
    if (this.i >= PACE_STEPS.length - 1) {
      // the cheapest picture is no faster than the first one and it is ~30: the battery saver holds the browser, so the pretty picture costs nothing
      if (this.target === 30 || fps < 26 || fps > 34 || fps > this.before * 1.08) return false;
      this.target = 30;
      const changed = this.i !== this.first;
      this.ceiling = this.i = this.first;
      return changed;
    }
    // the second try was too heavy as well: no third one, or the picture would change in every big fight
    if (this.raised) this.ceiling = this.i + 1;
    this.raised = false;
    this.i++;
    return true;
  }
}

/** First step for this device. */
export function startStep(mobile: boolean, cores: number, memory: number): number {
  if (!mobile) return 0;
  const weak = (cores > 0 && cores <= 4) || (memory > 0 && memory <= 3);
  return weak ? 3 : 2;
}
