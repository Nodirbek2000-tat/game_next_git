import { describe, expect, it } from "vitest";
import { HandTracks, type HandSample } from "../nurli-tor/logic";
import { frameFor, likeness, N, newPot, radiusAt, SAMPLES, sampleRadius, Shaper, starsFor, type Pot } from "./pot";

const W = 1000;
const H = 800;

/** a scripted hand: wrist at (x, y), size 60; open (fingertips at `tip`) or pinched (the pinch point ~(x + 4.5, y - 73)) */
function hand(x: number, y: number, pinched: boolean, tip?: { x: number; y: number }): HandSample {
  const pts = [];
  for (let i = 0; i < 21; i++) {
    const f = Math.floor((i - 1) / 4);
    const j = ((i - 1) % 4) + 1;
    pts.push(i === 0 ? { x, y } : { x: x + (f - 2) * 12, y: y - j * 18 });
  }
  pts[9] = { x, y: y - 60 };
  pts[4] = { x: x + 3, y: y - 72 };
  pts[8] = pinched ? { x: x + 6, y: y - 74 } : { x: x + 40, y: y - 80 };
  if (tip) for (const i of [4, 8, 12, 16, 20]) pts[i] = { ...tip };
  if (tip) pts[9] = { x: x + 200, y: y + 200 }; // the palm far from the clay: only the tips touch
  return { pts, size: 60, pinchD: pinched ? 0.1 : 0.8 };
}

function run(): { f: ReturnType<typeof frameFor>; pot: Pot; step: (s: HandSample[]) => void } {
  const f = frameFor(W, H);
  const pot = newPot(f);
  const t = new HandTracks();
  const sh = new Shaper();
  let ms = 0;
  return {
    f,
    pot,
    step: (s) => {
      ms += 33;
      t.update(s, ms, ms);
      sh.update(pot, f, t.hands, 0.033);
    },
  };
}

describe("kulolchilik: shaping the clay", () => {
  it("a fresh lump is a cylinder of the first radius", () => {
    const f = frameFor(W, H);
    const p = newPot(f);
    expect(p.r).toHaveLength(N);
    expect(radiusAt(p, 0.3)).toBeCloseTo(f.r0, 0);
    expect(p.h).toBeCloseTo(f.h0, 3);
  });

  it("fingertips on the wall push it in where they touch, not elsewhere", () => {
    const { f, pot, step } = run();
    const y = f.baseY - pot.h * 0.5;
    const before = radiusAt(pot, 0.5);
    // the fingertips just inside the right wall at mid height, moving slowly in
    for (let k = 0; k < 20; k++) {
      const x = f.cx + before - 6 - k * 1.5;
      step([hand(x, y + 80, false, { x, y })]);
    }
    expect(radiusAt(pot, 0.5)).toBeLessThan(before - 15);
    expect(radiusAt(pot, 0.02)).toBeGreaterThan(before - 6);
  });

  it("a hand passing in front of the middle of the pot does not crush it", () => {
    const { f, pot, step } = run();
    const y = f.baseY - pot.h * 0.5;
    const before = radiusAt(pot, 0.5);
    for (let k = 0; k < 10; k++) step([hand(f.cx, y + 80, false, { x: f.cx + 3, y })]);
    expect(radiusAt(pot, 0.5)).toBeGreaterThan(before - 3);
  });

  it("a pinch on the wall pulls it out", () => {
    const { f, pot, step } = run();
    const y = f.baseY - pot.h * 0.5;
    const r = radiusAt(pot, 0.5);
    // the pinch point sits ~(4.5, -73) from the wrist
    for (let k = 0; k <= 15; k++) step([hand(f.cx + r + k * 4 - 4.5, y + 73, true)]);
    expect(radiusAt(pot, 0.5)).toBeGreaterThan(r + 25);
  });

  it("a pinch on the rim lifts the pot (taller, a little thinner)", () => {
    const { f, pot, step } = run();
    const h0 = pot.h;
    const r0 = radiusAt(pot, 0.5);
    const top = f.baseY - pot.h;
    for (let k = 0; k <= 15; k++) step([hand(f.cx - 4.5, top + 73 - k * 8, true)]);
    expect(pot.h).toBeGreaterThan(h0 + 80);
    expect(radiusAt(pot, 0.5)).toBeLessThan(r0);
  });
});

describe("kulolchilik: samples and stars", () => {
  it("a pot shaped exactly like the sample is ~100%, the plain lump much less", () => {
    const f = frameFor(W, H);
    const s = SAMPLES[0];
    const p = newPot(f);
    const plain = likeness(p, s, f, H);
    for (let i = 0; i < N; i++) p.r[i] = sampleRadius(s, i / (N - 1), f.r0);
    p.h = s.height * H;
    expect(likeness(p, s, f, H)).toBeGreaterThan(0.99);
    expect(plain).toBeLessThan(0.8);
    expect(starsFor(0.9)).toBe(3);
    expect(starsFor(0.72)).toBe(2);
    expect(starsFor(0.55)).toBe(1);
    expect(starsFor(0.2)).toBe(0);
  });
});
