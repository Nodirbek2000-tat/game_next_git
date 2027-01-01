// @vitest-environment node
import { describe, expect, test } from "vitest";
import { PACE_STEPS, Pace, startStep } from "./pace";
import { coverFov } from "./rear-camera";

/** runs `seconds` of frames at the rate the callback gives for the current step */
function run(p: Pace, seconds: number, fps: (ratio: number) => number): void {
  let t = 0;
  while (t < seconds * 1000) {
    const ms = 1000 / fps(p.step.ratio);
    p.frame(ms);
    t += ms;
  }
}

describe("Pace", () => {
  test("stays where it is when the phone keeps up", () => {
    const p = new Pace(2);
    run(p, 30, () => 60);
    expect(p.step).toBe(PACE_STEPS[2]);
  });

  test("goes down until the phone keeps up and does not bounce back to the heavy step", () => {
    const p = new Pace(2);
    run(p, 60, (r) => (r > 0.9 ? 40 : 60));
    expect(p.step.ratio).toBe(0.8);
  });

  test("a browser held at 30 by the battery saver keeps the pretty picture", () => {
    const p = new Pace(2);
    run(p, 30, () => 30);
    expect(p.step).toBe(PACE_STEPS[2]);
  });

  test("the battery saver is also recognised on a weak phone", () => {
    const p = new Pace(3);
    run(p, 30, () => 30);
    expect(p.step).toBe(PACE_STEPS[3]);
  });

  test("a slow phone near 30 is not taken for a battery saver", () => {
    const p = new Pace(2);
    run(p, 120, (r) => (r > 1 ? 26 : r > 0.9 ? 28 : r > 0.7 ? 31 : 33.5));
    expect(p.step.ratio).toBe(0.62);
  });

  test("the cheapest step is tried before giving up", () => {
    const p = new Pace(2);
    run(p, 120, (r) => (r > 0.7 ? 30 : 60));
    expect(p.step.ratio).toBe(0.62);
  });

  test("one slow moment does not blur the picture for the whole game", () => {
    const p = new Pace(2);
    run(p, 8, () => 42);
    expect(p.step.ratio).toBeLessThan(1);
    run(p, 60, () => 60);
    expect(p.step).toBe(PACE_STEPS[2]);
  });

  test("a prettier step that fails again is not tried a third time", () => {
    const p = new Pace(2);
    let changes = 0;
    let last = p.step;
    run(p, 600, (r) => {
      if (p.step !== last) {
        changes++;
        last = p.step;
      }
      return r > 0.9 ? 40 : 60;
    });
    expect(p.step.ratio).toBe(0.8);
    expect(changes).toBeLessThanOrEqual(4);
  });

  test("a pause is not a slow frame", () => {
    const p = new Pace(2);
    for (let i = 0; i < 20; i++) p.frame(3000);
    expect(p.step).toBe(PACE_STEPS[2]);
  });

  test("a level chosen in the settings is never changed", () => {
    const p = new Pace(1, true);
    run(p, 20, () => 15);
    expect(p.step).toBe(PACE_STEPS[1]);
  });

  test("weak phones start cheaper", () => {
    expect(startStep(false, 8, 8)).toBe(0);
    expect(startStep(true, 8, 6)).toBe(2);
    expect(startStep(true, 4, 0)).toBe(3);
    expect(startStep(true, 8, 2)).toBe(3);
  });
});

describe("coverFov", () => {
  test("same shape: the whole picture is seen", () => {
    expect(coverFov(1280, 720, 1280, 720)).toBeCloseTo(38.1, 0);
  });
  test("a wider screen cuts the top and the bottom off", () => {
    expect(coverFov(1280, 720, 900, 400)).toBeLessThan(coverFov(1280, 720, 1280, 720));
  });
  test("upright phone: the long side is vertical", () => {
    expect(coverFov(720, 1280, 390, 844)).toBeCloseTo(63, 0);
  });
  test("no picture yet: a usable default", () => {
    expect(coverFov(0, 0, 800, 400)).toBeGreaterThan(20);
  });
});
