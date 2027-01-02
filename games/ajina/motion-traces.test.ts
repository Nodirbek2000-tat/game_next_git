// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { deviceQuat } from "./aim";
import type { Vec3 } from "./config";
import * as traces from "./motion-traces";
import type { MotionSample, Pose, Trace, TraceOptions } from "./motion-traces";

const RAD = Math.PI / 180;
const G = 9.81;
const ANGLES = [0, 90, 270] as const;
const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);
/** calm enough to compare with the truth, often enough to integrate */
const EXACT: TraceOptions = { clean: true, hz: 500 };

const quatOf = ({ orientation: o }: MotionSample, angle: number): Quaternion => {
  const q = deviceQuat(o.alpha, o.beta, o.gamma, angle, { x: 0, y: 0, z: 0, w: 1 });
  return new Quaternion(q.x, q.y, q.z, q.w);
};
/** from the phone's axes to the room of the game: x right, y up, -z ahead. Screen angle 0 = the axes of the phone itself */
const world = (v: Vec3, s: MotionSample): Vector3 => new Vector3(v.x, v.y, v.z).applyQuaternion(quatOf(s, 0));
const own = (s: MotionSample): Vector3 => world(s.acceleration as Vec3, s);
const place = (p: Pose): Vector3 => new Vector3(p.x, p.z, -p.y);
const at = (t: Trace, time: number): Pose => t.path.find((p) => p.at >= time) ?? t.path[t.path.length - 1];
const turned = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));
/** how far b is from a to the right of a heading */
const aside = (a: Pose, b: Pose, yaw: number): number => (b.x - a.x) * Math.cos(yaw) - (b.y - a.y) * Math.sin(yaw);

/** largest |acceleration| to the side, up and ahead (m/s2), turning and tilting speed (deg/s) */
function peaks(t: Trace): { side: number; up: number; ahead: number; turn: number; tilt: number } {
  const out = { side: 0, up: 0, ahead: 0, turn: 0, tilt: 0 };
  t.samples.forEach((s, i) => {
    const p = t.path[i];
    const a = own(s);
    out.side = Math.max(out.side, Math.abs(a.x * Math.cos(p.yaw) + a.z * Math.sin(p.yaw)));
    out.ahead = Math.max(out.ahead, Math.abs(a.x * Math.sin(p.yaw) - a.z * Math.cos(p.yaw)));
    out.up = Math.max(out.up, Math.abs(a.y));
    if (i === 0) return;
    const b = t.path[i - 1];
    out.turn = Math.max(out.turn, Math.abs(p.yaw - b.yaw) / (p.at - b.at) / RAD);
    out.tilt = Math.max(out.tilt, Math.abs(p.pitch - b.pitch) / (p.at - b.at) / RAD);
  });
  return out;
}

const MOVES: [string, (o: TraceOptions) => Trace][] = [
  ["a step", traces.stepAside],
  ["a step in a turn", (o) => traces.stepAside({ ...o, during: "turn", turn: 60 })],
  ["a lean while tracking", (o) => traces.lean({ ...o, during: "track" })],
  ["a duck", traces.duck],
  ["a turn", traces.turn],
  ["a look aside", traces.flick],
  ["aiming with the arms", traces.aimUpDown],
  ["aiming with the wrists", (o) => traces.aimUpDown({ ...o, how: "wrists" })],
  ["phone down and up", traces.putDownUp],
  ["walking", traces.walkOnSpot],
  ["another grip", traces.changeGrip],
];

describe("the physics", () => {
  it.each(MOVES)("%s: the acceleration integrated twice is the way the phone went", (_name, make) => {
    for (const angle of ANGLES) {
      const t = make({ ...EXACT, angle, seed: 7 });
      const speed = new Vector3();
      const way = new Vector3();
      let last = own(t.samples[0]);
      for (let i = 1; i < t.samples.length; i++) {
        const dt = t.samples[i].t - t.samples[i - 1].t;
        const now = own(t.samples[i]);
        way.addScaledVector(speed, dt).addScaledVector(last, (dt * dt) / 3).addScaledVector(now, (dt * dt) / 6);
        speed.addScaledVector(last, dt / 2).addScaledVector(now, dt / 2);
        last = now;
        expect(way.distanceTo(place(t.path[i]).sub(place(t.path[0])))).toBeLessThan(0.004);
      }
      expect(speed.length()).toBeLessThan(0.01);
    }
  });

  it("gravity is 9.81 up in every posture, and nothing moves", () => {
    for (const angle of ANGLES) {
      for (let pitch = -85; pitch <= 85; pitch += 17) {
        const [s] = traces.stand({ clean: true, seconds: 0.1, yaw: pitch * 2, pitch, angle }).samples;
        const g = s.accelerationIncludingGravity;
        expect(Math.hypot(g.x, g.y, g.z)).toBeCloseTo(G, 6);
        expect(world(g, s).y).toBeCloseTo(G, 6);
        expect(own(s).length()).toBeCloseTo(0, 6);
      }
    }
    // as on a real phone: the edge that is up reads +9.81
    const upright = (angle: 0 | 90 | 270): Vec3 =>
      traces.stand({ clean: true, seconds: 0.1, pitch: 0, angle }).samples[0].accelerationIncludingGravity;
    expect(upright(0).y).toBeCloseTo(G);
    expect(upright(90).x).toBeCloseTo(G);
    expect(upright(270).x).toBeCloseTo(-G);
  });

  it("gravity and the own movement together are what is measured", () => {
    for (const s of traces.stepAside({ ...EXACT, seed: 3 }).samples) {
      expect(world(s.accelerationIncludingGravity, s).distanceTo(own(s).add(new Vector3(0, G, 0)))).toBeLessThan(1e-6);
    }
  });

  it.each(ANGLES)("screen angle %i: deviceQuat of the angles looks where the player does", (angle) => {
    for (const [, make] of MOVES) {
      const t = make({ clean: true, hz: 60, seed: 4, angle });
      t.samples.forEach((s, i) => {
        const p = t.path[i];
        const q = quatOf(s, angle);
        const view = new Vector3(0, 0, -1).applyQuaternion(q);
        expect(turned(Math.atan2(view.x, -view.z), p.yaw)).toBeCloseTo(0, 5);
        expect(Math.asin(view.y)).toBeCloseTo(p.pitch, 5);
        // rolled clockwise = the right side of the picture hangs down
        const right = new Vector3(1, 0, 0).applyQuaternion(q);
        expect(right.y).toBeCloseTo(-Math.sin(p.roll) * Math.cos(p.pitch), 5);
      });
    }
  });

  it("keeps the angles in the ranges of a browser", () => {
    for (const angle of ANGLES) {
      for (const { orientation: o } of traces.fight({ seconds: 30, angle, seed: 2 }).samples) {
        expect(o.alpha).toBeGreaterThanOrEqual(0);
        expect(o.alpha).toBeLessThan(360);
        expect(Math.abs(o.beta)).toBeLessThanOrEqual(180.1);
        expect(Math.abs(o.gamma)).toBeLessThanOrEqual(90.1);
      }
    }
  });

  it.each(ANGLES)("screen angle %i: the gyroscope adds up to the turn", (angle) => {
    const t = traces.turn({ ...EXACT, angle, degrees: 120, pitch: -30, seed: 2 });
    let sum = 0;
    for (let i = 1; i < t.samples.length; i++) {
      const r = t.samples[i].rotationRate as traces.Angles;
      sum -= world({ x: r.alpha, y: r.beta, z: r.gamma }, t.samples[i]).y * (t.samples[i].t - t.samples[i - 1].t);
    }
    expect(sum).toBeCloseTo(120, 0);
  });
});

describe("the truth", () => {
  it("a step goes to its side by its length and back, or stays there", () => {
    for (const distance of [-0.6, -0.2, 0.3, 0.6]) {
      for (const hold of [0, 0.5]) {
        const t = traces.stepAside({ ...EXACT, distance, seconds: 0.55, hold, seed: 9 });
        const [d] = t.dodges;
        expect(t.dodges).toHaveLength(1);
        expect(d.kind).toBe(distance > 0 ? "right" : "left");
        expect(d.size).toBeCloseTo(Math.abs(distance));
        const a = at(t, d.start);
        expect(aside(a, at(t, d.end), a.yaw)).toBeCloseTo(distance, 1);
        expect(aside(a, at(t, d.until + 0.3), a.yaw)).toBeCloseTo(hold ? 0 : distance, 1);
        expect(d.until > d.end).toBe(hold > 0);
      }
    }
  });

  it("a lean rolls the phone and comes back, a duck goes down and comes back", () => {
    const l = traces.lean({ ...EXACT, distance: 0.3, seed: 5 });
    const a = at(l, l.dodges[0].start);
    expect(aside(a, at(l, l.dodges[0].end), a.yaw)).toBeCloseTo(0.3, 1);
    expect(at(l, l.dodges[0].end).roll).toBeGreaterThan(2 * RAD);
    expect(aside(a, at(l, l.dodges[0].until), a.yaw)).toBeCloseTo(0, 1);

    const d = traces.duck({ ...EXACT, depth: 0.4, seed: 5 });
    expect(d.dodges[0].kind).toBe("down");
    const top = at(d, d.dodges[0].start).z;
    expect(at(d, d.dodges[0].end).z - top).toBeCloseTo(-0.4, 1);
    expect(at(d, d.dodges[0].until).z - top).toBeCloseTo(0, 1);
  });

  it("a duck tilts the phone by the angle that was asked for", () => {
    for (const tilt of [-25, 0, 15]) {
      const t = traces.duck({ ...EXACT, depth: 0.3, seconds: 0.5, hold: 0.3, pitch: 0, tilt, seed: 6 });
      const [d] = t.dodges;
      expect((at(t, d.end + 0.1).pitch - at(t, d.start).pitch) / RAD).toBeCloseTo(tilt, 0);
    }
  });

  it("the hands turn the phone where it is, the body swings it on the arms", () => {
    for (const [wrists, least, most] of [[1, 0, 0.06], [0, 0.2, 0.4]]) {
      const t = traces.flick({ ...EXACT, wrists, degrees: 40, seconds: 0.3, seed: 8 });
      const far = Math.max(...t.path.map((p) => place(p).distanceTo(place(t.path[0]))));
      expect(far).toBeGreaterThan(least);
      expect(far).toBeLessThan(most);
      expect(Math.max(...t.path.map((p) => turned(p.yaw, t.path[0].yaw))) / RAD).toBeCloseTo(40, 0);
      expect(turned(t.path[t.path.length - 1].yaw, t.path[0].yaw)).toBeCloseTo(0, 3);
    }
  });

  it("only as fast as a body can, unless told otherwise", () => {
    const fast = { distance: 0.6, seconds: 0.25, hold: 0, seed: 1 };
    const length = (t: Trace): number => t.dodges[0].end - t.dodges[0].start;
    expect(length(traces.stepAside(fast))).toBeCloseTo(0.5, 1);
    expect(length(traces.stepAside({ ...fast, limits: false }))).toBeCloseTo(0.25);
    expect(length(traces.stepAside({ ...fast, distance: 0.2, seconds: 0.4 }))).toBeCloseTo(0.4);
  });

  it("harmless scenarios have no dodges", () => {
    const { stand, track, turn, turns, flick, pivotTurn, aimUpDown, walkOnSpot, pressFire, vibration, putDownUp, changeGrip } = traces;
    for (const make of [stand, track, turn, turns, flick, pivotTurn, aimUpDown, walkOnSpot, pressFire, vibration, putDownUp, changeGrip]) {
      const t = make({ seed: 3 });
      expect(t.dodges).toEqual([]);
      expect(t.samples.length).toBeGreaterThan(60);
      expect(t.path).toHaveLength(t.samples.length);
    }
  });

  it("a fight of 120 s has a few dodges of all kinds, one after another", () => {
    const kinds = new Set<string>();
    for (const seed of SEEDS.slice(0, 4)) {
      const t = traces.fight({ seed });
      expect(t.samples.length).toBeGreaterThan(7150);
      expect(t.samples[t.samples.length - 1].t).toBeGreaterThan(119.5);
      expect(t.dodges).toHaveLength(6);
      t.dodges.forEach((d, i) => {
        kinds.add(d.kind);
        expect(d.start).toBeLessThan(d.end);
        expect(d.end).toBeLessThanOrEqual(d.until);
        expect(d.until).toBeLessThan(t.dodges[i + 1]?.start ?? 120);
      });
    }
    expect([...kinds].sort()).toEqual(["down", "left", "right"]);
  });
});

describe("the sensor", () => {
  it("the same seed gives the same recording, another one does not", () => {
    for (const [, make] of MOVES) {
      expect(make({ seed: 5 })).toEqual(make({ seed: 5 }));
      expect(make({ seed: 6 }).samples).not.toEqual(make({ seed: 5 }).samples);
    }
    expect(traces.fight({ seconds: 20, seed: 8 })).toEqual(traces.fight({ seconds: 20, seed: 8 }));
  });

  it("another phone or rate does not change what the player does", () => {
    const usual = traces.fight({ seconds: 30, seed: 8 });
    for (const o of [{ hz: 30 }, { hz: 100 }, { angle: 270 }, { platform: "ios" }, { gyro: false }] as const) {
      expect(traces.fight({ seconds: 30, seed: 8, ...o }).dodges).toEqual(usual.dodges);
    }
  });

  it("an iPhone reports both accelerations the other way round, and nothing else", () => {
    const flip = (v: Vec3 | null): Vec3 | null => v && { x: 0 - v.x, y: 0 - v.y, z: 0 - v.z };
    const android = traces.fight({ seconds: 20, seed: 4 });
    const ios = traces.fight({ seconds: 20, seed: 4, platform: "ios" });
    expect(ios.samples).toEqual(
      android.samples.map((s) => ({
        ...s,
        acceleration: flip(s.acceleration),
        accelerationIncludingGravity: flip(s.accelerationIncludingGravity),
      })),
    );
  });

  it("phones without linear acceleration or without a gyroscope", () => {
    const usual = traces.stepAside({ seed: 2 }).samples;
    const plain = traces.stepAside({ seed: 2, linear: false }).samples;
    const poor = traces.stepAside({ seed: 2, gyro: false }).samples;
    expect(plain).toEqual(usual.map((s) => ({ ...s, acceleration: null })));
    expect(poor).toEqual(usual.map((s) => ({ ...s, acceleration: null, rotationRate: null })));
  });

  it.each([30, 60, 100])("%i samples a second: late, uneven, sometimes many at once, never out of order", (hz) => {
    const { samples, path } = traces.stand({ hz, seconds: 60, seed: 3 });
    expect(Math.abs(samples.length - hz * 60)).toBeLessThan(3);
    const gaps = samples.slice(1).map((s, i) => s.t - samples[i].t);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    expect(gaps.filter((g) => g < 0.001).length).toBeGreaterThan(5);
    expect(Math.max(...gaps)).toBeGreaterThan(0.05);
    expect(Math.max(...gaps)).toBeLessThan(0.2);
    samples.forEach((s, i) => expect(s.t).toBeGreaterThan(path[i].at));
  });

  it("a part of gravity leaks into the acceleration of a phone that tilts quickly", () => {
    const leak = (t: Trace): number =>
      Math.max(
        ...t.samples.map((s, i) => {
          const a = s.acceleration as Vec3;
          const f = s.accelerationIncludingGravity;
          const { pitch, roll } = t.path[i];
          // angle 90: what gravity really is along x, y, z of the phone
          const g = [Math.cos(pitch) * Math.cos(roll), Math.cos(pitch) * Math.sin(roll), -Math.sin(pitch)];
          return Math.hypot(f.x - a.x - g[0] * G, f.y - a.y - g[1] * G, f.z - a.z - g[2] * G);
        }),
      );
    for (const seed of SEEDS) {
      // not 0 in a calm hand either: the two accelerations are not equally old, and the hand trembles
      expect(leak(traces.stand({ seed, tremor: 0 }))).toBeLessThan(0.5);
      expect(leak(traces.aimUpDown({ seed, how: "wrists", seconds: 0.4 }))).toBeGreaterThan(0.7);
      expect(leak(traces.aimUpDown({ seed, how: "wrists", seconds: 0.4 }))).toBeLessThan(4.5);
    }
  });

  it("the acceleration without gravity is older than the sum, 0..30 ms, on every phone as it likes", () => {
    const ages = SEEDS.map((seed) => {
      const { samples } = traces.stepAside({ seed, hz: 500, tremor: 0 });
      const [short, full] = [samples.map(own), samples.map((s) => world(s.accelerationIncludingGravity, s))];
      const error = (k: number): number =>
        short.slice(20).reduce((sum, a, i) => sum + (a.x - full[i + 20 - k].x) ** 2 + (a.z - full[i + 20 - k].z) ** 2, 0);
      const all = Array.from({ length: 21 }, (_, k) => error(k));
      return all.indexOf(Math.min(...all)) * 2;
    });
    expect(Math.min(...ages)).toBeLessThan(8);
    expect(Math.max(...ages)).toBeGreaterThan(20);
    expect(Math.max(...ages)).toBeLessThanOrEqual(32);
  });

  it("an accelerometer with a small range cuts off what is more", () => {
    const most = (o: TraceOptions): number =>
      Math.max(...traces.turn({ ...o, seed: 4, degrees: 180, seconds: 0.4, arm: 0.6 }).samples.map((s) => Math.abs(s.accelerationIncludingGravity.z)));
    expect(most({})).toBeGreaterThan(45);
    expect(most({ range: 39.2 })).toBeCloseTo(39.2, 1);
  });

  it("the motor shakes the phone without moving it", () => {
    const all: number[] = [];
    for (const seed of SEEDS) {
      const t = traces.vibration({ seed, size: 10, hz: 100 });
      const a = t.samples.map((s) => s.acceleration as Vec3);
      expect(Math.max(...a.map((v) => Math.hypot(v.x, v.y, v.z)))).toBeGreaterThan(3);
      all.push(...a.map((v) => v.x));
      expect(Math.max(...t.path.map((p) => place(p).distanceTo(place(t.path[0]))))).toBeLessThan(0.05);
    }
    // to and fro
    expect(Math.max(...all)).toBeGreaterThan(5);
    expect(Math.min(...all)).toBeLessThan(-5);
  });
});

describe("the size of it all", () => {
  // peak of one recording, smallest and largest over the seeds: [side, up, ahead (m/s2), turn, tilt (deg/s)]
  const one = (o: TraceOptions): Trace => traces.stand(o);
  const RANGES: [string, (o: TraceOptions) => Trace, [number, number][]][] = [
    ["standing", one, [[0.2, 2], [0.2, 2], [0.2, 2], [0, 20], [0, 20]]],
    ["a step", traces.stepAside, [[4, 25], [1, 25], [0, 8], [0, 60], [0, 60]]],
    ["a lean", traces.lean, [[2, 22], [0.3, 5], [0, 8], [0, 60], [0, 60]]],
    ["a duck", traces.duck, [[0, 9], [3, 16], [0, 8], [0, 60], [0, 120]]],
    ["tracking", traces.track, [[1, 12], [0.3, 10], [0, 5], [30, 150], [10, 120]]],
    ["a turn", traces.turn, [[1, 50], [0.3, 4], [1, 75], [80, 680], [0, 60]]],
    ["a look aside", traces.flick, [[1, 20], [0.3, 4], [0.3, 8], [80, 400], [0, 70]]],
    ["steps in a turn", traces.pivotTurn, [[2, 40], [3, 30], [1, 40], [80, 500], [0, 60]]],
    ["aiming with the arms", traces.aimUpDown, [[0.2, 3], [3, 45], [3, 45], [0, 60], [150, 620]]],
    ["aiming with the wrists", (o) => traces.aimUpDown({ ...o, how: "wrists" }), [[0.2, 3], [0.5, 10], [0.5, 10], [0, 60], [120, 620]]],
    ["walking", traces.walkOnSpot, [[0.3, 4], [2, 25], [0, 3], [0, 20], [0, 20]]],
    ["the fire button", traces.pressFire, [[1, 9], [0.3, 4], [2, 14], [5, 60], [0, 20]]],
    ["phone down and up", traces.putDownUp, [[0.2, 3], [1, 22], [1, 20], [0, 60], [60, 360]]],
  ];
  it.each(RANGES)("%s", (_name, make, ranges) => {
    for (const seed of SEEDS) {
      const p = peaks(make({ seed }));
      [p.side, p.up, p.ahead, p.turn, p.tilt].forEach((v, i) => {
        expect(v, `seed ${seed}, number ${i}`).toBeGreaterThanOrEqual(ranges[i][0]);
        expect(v, `seed ${seed}, number ${i}`).toBeLessThanOrEqual(ranges[i][1]);
      });
    }
  });
});

it("stays out of the game: only tests import it", () => {
  const dir = new URL(".", import.meta.url);
  const game = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$|^motion-traces/.test(f));
  expect(game).toContain("aim.ts");
  for (const f of game) expect(readFileSync(new URL(f, dir), "utf8"), f).not.toContain("motion-traces");
});
