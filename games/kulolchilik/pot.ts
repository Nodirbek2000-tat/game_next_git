// Kulolchilik: pure logic (no engine, no drawing) — the clay on the wheel, how the hands shape it, the sample shapes and how close
// a pot comes to one. Easy to test.
//
// The pot is a body of revolution: its shape is just a radius at N heights, from the foot (0) to the rim (N-1), and a height.
//   * a fingertip / the palm INSIDE the clay pushes the wall in, where it touches (the wheel turns: both sides at once);
//   * a pinch (thumb + index) on the wall grabs it: the wall follows the hand, out as well as in;
//   * a pinch on the rim grabs the top: lift it = a taller pot, push it down = lower.

import { TIPS, type Hand, type Pt } from "../nurli-tor/logic";

export const N = 36;

export interface Pot {
  /** radius at each height, px */
  r: Float32Array;
  /** height of the pot, px */
  h: number;
}

export interface Frame {
  /** the wheel axis (x) and the foot of the pot (y), px */
  cx: number;
  baseY: number;
  /** the first lump of clay: radius and height */
  r0: number;
  h0: number;
  /** limits */
  rMin: number;
  rMax: number;
  hMin: number;
  hMax: number;
}

/** where the clay sits on the screen W x H */
export function frameFor(W: number, H: number): Frame {
  const s = Math.min(W, H);
  const r0 = s * 0.12;
  return { cx: W / 2, baseY: H * 0.84, r0, h0: H * 0.26, rMin: r0 * 0.22, rMax: Math.min(W * 0.38, r0 * 2.6), hMin: H * 0.1, hMax: H * 0.6 };
}

/** a fresh lump of clay: a short cylinder, a little rounded at the top */
export function newPot(f: Frame): Pot {
  const r = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    r[i] = f.r0 * (1 - 0.12 * Math.pow(t, 6));
  }
  return { r, h: f.h0 };
}

/** radius at height t (0 = foot .. 1 = rim), interpolated */
export function radiusAt(p: Pot, t: number): number {
  const x = Math.max(0, Math.min(1, t)) * (N - 1);
  const i = Math.min(N - 2, Math.floor(x));
  const k = x - i;
  return p.r[i] * (1 - k) + p.r[i + 1] * k;
}

interface Grab {
  kind: "wall" | "top";
}

/** what the hands do to the clay */
export class Shaper {
  private grabs = new Map<number, Grab>();
  private wasOn = new Map<number, boolean>();
  /** how much the clay was touched this frame (0..1, for the sound / the dust) */
  touch = 0;

  reset(): void {
    this.grabs.clear();
    this.wasOn.clear();
  }

  /** is the hand holding the rim or the wall (for drawing) */
  holding(id: number): "wall" | "top" | null {
    return this.grabs.get(id)?.kind ?? null;
  }

  update(p: Pot, f: Frame, hands: readonly Hand[], dt: number): void {
    this.touch = 0;
    const ids = new Set<number>();
    for (const h of hands) {
      ids.add(h.id);
      const on = h.pinch.on;
      const was = this.wasOn.get(h.id) ?? false;
      this.wasOn.set(h.id, on);
      const at = h.at;
      const t = (f.baseY - at.y) / p.h;
      const d = Math.abs(at.x - f.cx);
      // a new pinch: on the rim = the top, on the wall = the wall
      if (on && !was) {
        const rr = radiusAt(p, t);
        const near = Math.max(28, h.size * 0.6);
        if (Math.abs(t - 1) * p.h < near && d < rr + near) this.grabs.set(h.id, { kind: "top" });
        else if (t > -0.05 && t < 1.02 && Math.abs(d - rr) < near) this.grabs.set(h.id, { kind: "wall" });
      }
      if (!on) this.grabs.delete(h.id);
      const g = this.grabs.get(h.id);
      if (g?.kind === "top") {
        const nh = Math.max(f.hMin, Math.min(f.hMax, f.baseY - at.y));
        // the clay is the same clay: a taller pot gets thinner, a lower one wider (roughly)
        const k = Math.sqrt(p.h / nh);
        if (Math.abs(nh - p.h) > 0.5) {
          for (let i = 0; i < N; i++) p.r[i] = clampR(p.r[i] * (1 + (k - 1) * 0.5), f);
          p.h = nh;
          this.touch = Math.max(this.touch, 0.6);
        }
      } else if (g?.kind === "wall") {
        this.pull(p, f, t, d, Math.min(1, dt * 14));
        this.touch = Math.max(this.touch, 0.8);
      } else {
        // open fingers / the palm: pushing in where they are inside the clay
        for (const i of TIPS) this.push(p, f, h.pts[i], Math.min(1, dt * 9));
        this.push(p, f, h.pts[9], Math.min(1, dt * 9));
      }
    }
    for (const id of [...this.grabs.keys()]) if (!ids.has(id)) this.grabs.delete(id);
    for (const id of [...this.wasOn.keys()]) if (!ids.has(id)) this.wasOn.delete(id);
    smooth(p, f, Math.min(1, dt * 3));
  }

  /** a point inside the clay pushes the wall in, a soft bump around its height */
  private push(p: Pot, f: Frame, pt: Pt, k: number): void {
    const t = (f.baseY - pt.y) / p.h;
    if (t < -0.04 || t > 1.04) return;
    const d = Math.abs(pt.x - f.cx);
    const rr = radiusAt(p, t);
    // only near the surface: a hand that jumps into the middle of the pot (passing in front of it) does not crush it
    if (d >= rr || rr - d > Math.max(30, rr * 0.35)) return;
    this.bump(p, f, t, Math.max(f.rMin, d), k, false);
    this.touch = Math.max(this.touch, 1);
  }

  /** a pinched wall follows the hand (in and out) */
  private pull(p: Pot, f: Frame, t: number, d: number, k: number): void {
    if (t < -0.05 || t > 1.05) return;
    this.bump(p, f, t, clampR(d, f), k, true);
  }

  private bump(p: Pot, f: Frame, t: number, target: number, k: number, both: boolean): void {
    const sigma = 0.09;
    const c = t * (N - 1);
    const span = Math.ceil(sigma * 3 * (N - 1));
    for (let i = Math.max(0, Math.floor(c - span)); i <= Math.min(N - 1, Math.ceil(c + span)); i++) {
      const u = (i - c) / (N - 1);
      const w = Math.exp(-(u * u) / (2 * sigma * sigma)) * k;
      if (!both && p.r[i] <= target) continue;
      p.r[i] = clampR(p.r[i] + (target - p.r[i]) * w, f);
    }
  }
}

function clampR(r: number, f: Frame): number {
  return Math.max(f.rMin, Math.min(f.rMax, r));
}

/** wet clay evens itself out a little (no sharp steps) */
function smooth(p: Pot, f: Frame, k: number): void {
  const r = p.r;
  const prev = Float32Array.from(r);
  for (let i = 1; i < N - 1; i++) r[i] = clampR(prev[i] + ((prev[i - 1] + prev[i + 1]) / 2 - prev[i]) * k * 0.5, f);
}

// ------------------------------------------------------------------------------------------- the samples

export interface Sample {
  id: string;
  name: string;
  /** radius as a part of the first lump's radius, at heights 0..1 (any count, interpolated) */
  shape: number[];
  /** height as a part of the screen height */
  height: number;
}

export const SAMPLES: Sample[] = [
  // a water jug: a round belly, a narrow neck, a lip
  { id: "koza", name: "Ko‘za", shape: [0.75, 1.15, 1.45, 1.55, 1.45, 1.15, 0.7, 0.48, 0.45, 0.6], height: 0.48 },
  // a tea bowl: low and wide open
  { id: "piyola", name: "Piyola", shape: [0.55, 0.9, 1.2, 1.45, 1.62, 1.75], height: 0.18 },
  // a vase: slim, a little flared at the top
  { id: "guldon", name: "Guldon", shape: [0.7, 0.85, 0.8, 0.65, 0.55, 0.55, 0.65, 0.85, 1.05], height: 0.52 },
  // a pot for cooking: wide body, wide mouth
  { id: "tovoq", name: "Xum", shape: [0.9, 1.35, 1.55, 1.6, 1.5, 1.35, 1.3], height: 0.34 },
];

export function sampleRadius(s: Sample, t: number, r0: number): number {
  const x = Math.max(0, Math.min(1, t)) * (s.shape.length - 1);
  const i = Math.min(s.shape.length - 2, Math.floor(x));
  const k = x - i;
  return (s.shape[i] * (1 - k) + s.shape[i + 1] * k) * r0;
}

/** how close the pot comes to the sample: 0..1 (the outline and the height together) */
export function likeness(p: Pot, s: Sample, f: Frame, H: number): number {
  let err = 0;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    err += Math.abs(p.r[i] - sampleRadius(s, t, f.r0)) / f.r0;
  }
  err /= N;
  const hErr = Math.abs(p.h - s.height * H) / (s.height * H);
  return Math.max(0, Math.min(1, 1 - err * 0.9 - hErr * 0.6));
}

export function starsFor(like: number): number {
  return like >= 0.85 ? 3 : like >= 0.7 ? 2 : like >= 0.5 ? 1 : 0;
}

// ------------------------------------------------------------------------------------------- glazes

export interface Glaze {
  id: string;
  name: string;
  /** body colour (hsl parts), the band colours */
  base: [number, number, number];
  bands: string[];
}

export const GLAZES: Glaze[] = [
  { id: "rishton", name: "Rishton", base: [200, 35, 92], bands: ["#1d4ed8", "#0ea5e9", "#155e75"] },
  { id: "gijduvon", name: "G‘ijduvon", base: [32, 62, 46], bands: ["#facc15", "#166534", "#7c2d12"] },
  { id: "oddiy", name: "Loy", base: [18, 58, 50], bands: ["#7c2d12"] },
];
