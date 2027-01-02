// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { deviceQuat } from "./aim";
import { BodyDodge, type Held } from "./body-dodge";
import type { BodyMove } from "./config";
import * as traces from "./motion-traces";
import type { Dodge, MotionSample, Trace, TraceOptions } from "./motion-traces";

const G = 9.81;
/** The constants were chosen with other recordings (seeds below 10 000). */
const FIRST_SEED = 300_000;
const PHONES = (["android", "ios"] as const).flatMap((platform) =>
  ([90, 270, 0] as const).flatMap((angle) => [30, 60, 100].map((hz) => ({ platform, angle, hz }))),
);
/** ten players for every kind of phone */
const SEEDS = 180;
/** six are enough where hardly anything ever happens */
const CALM_SEEDS = 108;
/** every kind of phone in turn, aimed anywhere between -50 and 60 degrees */
const setup = (seed: number): TraceOptions => ({ seed, ...PHONES[seed % PHONES.length], pitch: ((seed * 37) % 111) - 50 });

type Make = (o: TraceOptions) => Trace;
interface Told {
  move: BodyMove;
  t: number;
}

const event = (s: object): DeviceMotionEvent => s as unknown as DeviceMotionEvent;
const NOWHERE: Held = { up: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 } };

/** what aim.ts makes of the orientation: where up is and how the phone turned since the last sample, in its own axes */
function holder(): (s: MotionSample) => Held {
  const last = new Quaternion();
  let at = -1;
  return ({ orientation: o, t }) => {
    const { x, y, z, w } = deviceQuat(o.alpha, o.beta, o.gamma, 0, { x: 0, y: 0, z: 0, w: 1 });
    const q = new Quaternion(x, y, z, w);
    const d = last.clone().invert().multiply(q);
    const k = at < 0 ? 0 : (2 * Math.sign(d.w)) / Math.max(t - at, 0.008);
    at = t;
    last.copy(q);
    return { up: new Vector3(0, 1, 0).applyQuaternion(q.clone().invert()), spin: { x: d.x * k, y: d.y * k, z: d.z * k } };
  };
}

/** plays a recording and asks after every event; `clock` = page time of the first second, ms */
function listen({ samples }: Trace, body = new BodyDodge(), clock = 5000): Told[] {
  const told: Told[] = [];
  const hold = holder();
  for (const s of samples) {
    const now = clock + s.t * 1000;
    body.feed(event(s), now, hold(s));
    const move = body.take(now);
    if (move) told.push({ move, t: s.t });
  }
  return told;
}

/** these have to be found; smaller and slower ones are a bonus */
const brisk = (d: Dodge): boolean => d.size > 0.199 && d.end - d.start <= 0.61;

interface Score {
  /** brisk dodges, the share that was found, and how long after their start: half of them, 95 % of them, s */
  asked: number;
  recall: number;
  median: number;
  late: number;
  /** told, but the wrong way */
  wrong: number;
  /** told without a dodge: all of them, a minute, share of the recordings */
  alarms: number;
  perMinute: number;
  noisy: number;
}
function score(make: Make, more: TraceOptions = {}, seeds = SEEDS): Score {
  const delays: number[] = [];
  let asked = 0;
  let wrong = 0;
  let alarms = 0;
  let noisy = 0;
  let minutes = 0;
  for (let seed = FIRST_SEED; seed < FIRST_SEED + seeds; seed++) {
    const t = make({ ...setup(seed), ...more });
    const told = listen(t);
    for (const d of t.dodges) {
      const m = told.find((x) => x.t > d.start - 0.05 && x.t < d.end + 0.1);
      if (m && m.move !== d.kind) wrong++;
      if (!brisk(d)) continue;
      asked++;
      if (m?.move === d.kind) delays.push(m.t - d.start);
    }
    const extra = told.filter((m) => !t.dodges.some((d) => m.t > d.start - 0.05 && m.t < d.until + 0.15)).length;
    alarms += extra;
    noisy += Math.sign(extra) / seeds;
    minutes += t.samples[t.samples.length - 1].t / 60;
  }
  delays.sort((a, b) => a - b);
  const at = (share: number): number => delays[Math.floor(delays.length * share)] ?? Infinity;
  return { asked, recall: delays.length / asked, median: at(0.5), late: at(0.95), wrong, alarms, perMinute: alarms / minutes, noisy };
}

const DODGES = { step: traces.stepAside, lean: traces.lean, duck: traces.duck };
const KINDS = Object.keys(DODGES) as (keyof typeof DODGES)[];
const during = (kind: keyof typeof DODGES, what: "stand" | "turn" | "track"): Make => (o) => DODGES[kind]({ ...o, during: what });
/** steps, leans and ducks in turn */
const any: Make = (o) => DODGES[KINDS[Math.floor((o.seed ?? 0) / PHONES.length) % 3]](o);

const HARMLESS: [string, Make, number][] = [
  ["standing", traces.stand, 0],
  ["following a creature", traces.track, 0.03],
  ["a turn", traces.turn, 0.03],
  ["a turn in 0.3 s", (o) => traces.turn({ ...o, seconds: 0.3 }), 0.03],
  ["four turns in a row", traces.turns, 0.05],
  ["turns with long arms", (o) => traces.turns({ ...o, arm: 0.6 }), 0.05],
  ["turns too fast for an accelerometer that ends at 4 g", (o) => traces.turns({ ...o, arm: 0.6, range: 39.2 }), 0.08],
  ["a turn with small steps", traces.pivotTurn, 0.05],
  ["a look aside, mostly with the hands", traces.flick, 0.01],
  ["a look aside with the hands alone", (o) => traces.flick({ ...o, wrists: 1 }), 0.01],
  ["aiming up and down with the arms", (o) => traces.aimUpDown({ ...o, pitch: 0 }), 0.03],
  ["aiming up and down slowly with long arms", (o) => traces.aimUpDown({ ...o, pitch: 0, arm: 0.6, seconds: 1 }), 0.05],
  ["aiming up and down with the wrists", (o) => traces.aimUpDown({ ...o, pitch: 0, how: "wrists" }), 0.03],
  ["walking on the spot", traces.walkOnSpot, 0.03],
  ["the fire button", traces.pressFire, 0.03],
  ["the motor", traces.vibration, 0.05],
  ["the phone down and up again", traces.putDownUp, 0.03],
  ["another grip", traces.changeGrip, 0.05],
];
const calmFight: Make = (o) => traces.fight({ ...o, seconds: 60, dodges: 0 });

describe("a dodge of 20 cm or more in 0.6 s or less", () => {
  // the share that has to be found
  const TABLE: [keyof typeof DODGES, "stand" | "turn" | "track", number][] = [
    ["step", "stand", 0.98],
    ["lean", "stand", 0.95],
    ["duck", "stand", 0.98],
    ["step", "turn", 0.92],
    ["lean", "turn", 0.85],
    ["duck", "turn", 0.94],
    ["step", "track", 0.97],
    ["lean", "track", 0.92],
    ["duck", "track", 0.96],
  ];
  it.each(TABLE)("%s, %s: found, the right way, while the player still moves", (kind, what, recall) => {
    const s = score(during(kind, what));
    expect(s.asked).toBeGreaterThanOrEqual(90);
    expect(s.recall).toBeGreaterThanOrEqual(recall);
    // counted are the small ones as well: about one duck in a hundred begins with a jerk to the side
    expect(s.wrong).toBeLessThanOrEqual(4);
    expect(s.median).toBeLessThan(0.17);
    expect(s.late).toBeLessThan(0.3);
  });

  // the averages above hide the smallest and slowest ones, and the ducks with a phone that tilts down with the chest
  const EDGE: [string, Make, number, number][] = [
    ["a step of 20 cm in 0.6 s", (o) => traces.stepAside({ ...o, distance: 0.2, seconds: 0.6 }), 0.95, 0.34],
    ["a lean of 20 cm in 0.6 s", (o) => traces.lean({ ...o, distance: -0.2, seconds: 0.6 }), 0.88, 0.34],
    ["a lean of 20 cm in 0.4 s", (o) => traces.lean({ ...o, distance: 0.2, seconds: 0.4 }), 0.95, 0.27],
    ["a lean of 25 cm in 0.6 s", (o) => traces.lean({ ...o, distance: -0.25, seconds: 0.6 }), 0.95, 0.32],
    ["a duck of 20 cm in 0.6 s", (o) => traces.duck({ ...o, depth: 0.2, seconds: 0.6, tilt: 0 }), 0.95, 0.34],
    ["a duck of 30 cm, the phone tilts down by 15 degrees", (o) => traces.duck({ ...o, depth: 0.3, seconds: 0.45, tilt: -15 }), 0.97, 0.27],
    ["a duck of 30 cm, the phone tilts down by 25 degrees", (o) => traces.duck({ ...o, depth: 0.3, seconds: 0.45, tilt: -25 }), 0.9, 0.32],
  ];
  it.each(EDGE)("%s", (_name, make, recall, late) => {
    const s = score(make);
    expect(s.asked).toBe(SEEDS);
    expect(s.recall).toBeGreaterThanOrEqual(recall);
    expect(s.wrong).toBeLessThanOrEqual(1);
    expect(s.late).toBeLessThan(late);
  });

  it.each(PHONES)("$platform, screen angle $angle, $hz events a second", (phone) => {
    const s = score(any, phone, 54);
    expect(s.asked).toBeGreaterThanOrEqual(40);
    expect(s.recall).toBeGreaterThanOrEqual(0.95);
    expect(s.wrong).toBe(0);
    expect(s.late).toBeLessThan(0.27);
  });

  it("is told once: going back at once is the same movement, standing up again never is a dodge", () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + 54; seed++) {
      const o = setup(seed);
      expect(listen(traces.lean({ ...o, distance: 0.3, seconds: 0.4, hold: 0.05 })).map((m) => m.move)).toEqual(["right"]);
      for (const hold of [0.05, 0.4, 0.8]) {
        expect(listen(traces.duck({ ...o, depth: 0.35, seconds: 0.4, hold })).map((m) => m.move)).toEqual(["down"]);
      }
    }
  });

  it("nothing else within 0.7 s", () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + 54; seed++) {
      const told = listen(traces.stepAside({ ...setup(seed), seconds: 0.35, hold: 0.2, during: "track" }));
      told.forEach((m, i) => expect(m.t - (told[i - 1]?.t ?? -1)).toBeGreaterThan(0.69));
    }
  });
});

describe("no dodge", () => {
  it.each(HARMLESS)("%s", (_name, make, most) => {
    expect(score(make, {}, CALM_SEEDS).noisy).toBeLessThanOrEqual(most);
  });

  it("what the hands did is not taken for the length of the arms: aiming and turning afterwards", () => {
    let alarms = 0;
    for (let seed = FIRST_SEED; seed < FIRST_SEED + 60; seed++) {
      const o = setup(seed);
      const body = new BodyDodge();
      const looks = [0, 1, 2].map((i) => traces.flick({ ...o, seed: seed + i * 1000, wrists: 1, degrees: 45, seconds: 0.2 }));
      [...looks, traces.aimUpDown({ ...o, pitch: 0 }), traces.turns(o)].forEach((t, i) => (alarms += listen(t, body, 5000 + i * 30_000).length));
    }
    expect(alarms).toBeLessThanOrEqual(3);
  });

  it("a whole fight without one: less than one false alarm in two minutes", () => {
    expect(score(calmFight, {}, 54).perMinute).toBeLessThan(0.5);
  }, 30_000);
});

describe("worse phones", () => {
  /** Chrome: a 60 Hz timer hands out the newest value of a 50 Hz sensor, so every sixth one comes twice */
  const polled = (t: Trace): Trace => {
    const samples: MotionSample[] = [];
    let i = 0;
    for (let at = t.samples[0].t; at < t.samples[t.samples.length - 1].t; at += 1 / 60) {
      while (t.samples[i + 1].t <= at) i++;
      samples.push({ ...t.samples[i], t: at });
    }
    return { ...t, samples };
  };
  it.each<[string, TraceOptions, number, (t: Trace) => Trace]>([
    ["no gyroscope", { gyro: false }, 0.8, (t) => t],
    ["a slow sensor in Chrome", { hz: 50 }, 0.95, polled],
  ])("%s: most dodges are found, a fight stays quiet", (_name, more, recall, through) => {
    const s = score((o) => through(any(o)), more);
    expect(s.recall).toBeGreaterThanOrEqual(recall);
    expect(s.late).toBeLessThan(0.3);
    expect(score((o) => through(calmFight(o)), more, 54).perMinute).toBeLessThan(0.8);
  }, 30_000);

  it("the browser's `acceleration` may be missing, late or only jerks: it is not used", () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + 40; seed++) {
      for (const gyro of [true, false]) {
        const t = any({ ...setup(seed), gyro });
        const told = listen(t);
        const others = [null, { x: 0.3, y: -0.2, z: 0.1 }, { x: NaN, y: 50, z: -50 }];
        for (const acceleration of others) {
          expect(listen({ ...t, samples: t.samples.map((s) => ({ ...s, acceleration })) })).toEqual(told);
        }
      }
    }
  });
});

describe("events as they really come", () => {
  const STEP: TraceOptions & { distance: number } = { angle: 90, pitch: 0, distance: 0.4 };
  const steps = (n: number): Trace[] => Array.from({ length: n }, (_, i) => traces.stepAside({ ...STEP, seed: FIRST_SEED + i }));
  const first = (t: Trace, body?: BodyDodge, clock?: number): BodyMove | undefined => listen(t, body, clock)[0]?.move;
  const at = { x: G, y: 0, z: 0 };

  it("after a knock on the phone it knows again within a second where down is", () => {
    const held: Held = { up: at, spin: { x: 0, y: 0, z: 0 } };
    let found = 0;
    let alarms = 0;
    steps(40).forEach((t, k) => {
      const body = new BodyDodge();
      listen(traces.stand({ ...STEP, seed: k + 1, seconds: 1.5 }), body, 1000);
      for (let i = 0; i < 3; i++) {
        const wild = (j: number, most: number): number => most * Math.sin(k * 7 + i * 3 + j * 2);
        const full = { x: wild(1, 78), y: wild(2, 78), z: wild(3, 78) };
        const turn = { alpha: wild(4, 2000), beta: wild(5, 2000), gamma: wild(6, 2000) };
        body.feed(event({ accelerationIncludingGravity: full, rotationRate: turn }), 2520 + i * 16, held);
      }
      alarms += listen(traces.stand({ ...STEP, seed: k + 50, seconds: 1 }), body, 2570).length;
      if (first(t, body, 3600) === t.dodges[0].kind) found++;
    });
    expect(found).toBeGreaterThanOrEqual(38);
    expect(alarms).toBeLessThanOrEqual(4);
  });

  it("empty ones, null and NaN do no harm", () => {
    const body = new BodyDodge();
    const none = { x: null, y: null, z: null };
    const broken = [
      {},
      { acceleration: none, accelerationIncludingGravity: none, rotationRate: { alpha: null, beta: null, gamma: null } },
      { acceleration: null, accelerationIncludingGravity: { x: NaN, y: 0, z: 0 }, rotationRate: null },
      { acceleration: { x: 50, y: 50 }, accelerationIncludingGravity: { x: 50, y: 50, z: undefined } },
      { acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: 0, y: 0, z: 0 } },
      { acceleration: { x: NaN, y: 0, z: 0 }, accelerationIncludingGravity: at, rotationRate: { alpha: NaN, beta: 0, gamma: 0 } },
    ];
    for (let i = 0; i < 300; i++) {
      body.feed(event(broken[i % broken.length]), 1000 + i * 16, NOWHERE);
      expect(body.take(1000 + i * 16)).toBeNull();
    }
    // and it works as before afterwards, also with a broken event now and then
    for (const t of steps(20)) {
      const samples = t.samples.flatMap((s, i) => (i % 9 ? [s] : [{ ...s, accelerationIncludingGravity: none } as unknown as MotionSample]));
      expect(first({ ...t, samples }, body, 10_000)).toBe("right");
    }
  });

  it("several at once, after a busy moment of the page", () => {
    const found = steps(60).filter((t) => {
      const samples = t.samples.map((s, i) => ({ ...s, t: t.samples[Math.min(t.samples.length - 1, i - (i % 3) + 2)].t }));
      return first({ ...t, samples }) === "right";
    });
    expect(found.length).toBeGreaterThanOrEqual(57);
  });

  it("a long gap: starts again, and what was going on is not taken for a dodge", () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + 40; seed++) {
      const t = traces.turn({ ...setup(seed), degrees: 120, seconds: 0.5 });
      const cut = t.samples.findIndex((s) => s.t > 1.2);
      const samples = t.samples.map((s, i) => (i < cut ? s : { ...s, t: s.t + 3 }));
      expect(listen({ ...t, samples })).toEqual([]);
    }
    for (const t of steps(20)) {
      const samples = t.samples.map((s) => (s.t < 0.3 ? s : { ...s, t: s.t + 60 }));
      expect(first({ ...t, samples })).toBe("right");
    }
  });

  it("the clock goes backwards: starts again", () => {
    const body = new BodyDodge();
    for (const t of steps(20)) expect(first(t, body, 5000)).toBe("right");
  });

  it("a dodge nobody asked for is forgotten after 0.35 s, and by reset()", () => {
    const [t] = steps(1);
    const feed = (body: BodyDodge): number => {
      const hold = holder();
      const end = t.dodges[0].end;
      let now = 0;
      for (const s of t.samples) if (s.t < end) body.feed(event(s), (now = s.t * 1000), hold(s));
      return now;
    };
    const told = listen(t, new BodyDodge(), 0)[0].t * 1000;
    const body = new BodyDodge();
    feed(body);
    expect(body.take(told + 340)).toBe("right");
    expect(body.take(told + 340)).toBeNull();
    const late = new BodyDodge();
    feed(late);
    expect(late.take(told + 360)).toBeNull();
    const stopped = new BodyDodge();
    const now = feed(stopped);
    stopped.reset();
    expect(stopped.take(now)).toBeNull();
  });
});
