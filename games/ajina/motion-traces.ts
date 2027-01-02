// FOR TESTS ONLY: nothing in the game may import this file. Seeded recordings of the phone's sensors with a known truth, for the
// tests of the dodge (step / lean aside, duck). Here: what a recording holds and the scenarios; motion-traces-rig.ts makes them.
//
// World: metres, x = right of heading 0 (east), y = ahead (north), z = up. Yaw right +, pitch up +, roll clockwise +. Time in seconds.

import type { Vec3 } from "./config";
import { CALM_TURN, MAX_TURN, Player, RAD } from "./motion-traces-rig";

// ------------------------------------------------------------------------------------------------------------------ what comes out

export interface Angles {
  alpha: number;
  beta: number;
  gamma: number;
}

/** One sensor event, fields named as in DeviceMotionEvent; `t` = when it reaches the page, seconds. */
export interface MotionSample {
  t: number;
  /** null: the phone cannot tell its own movement from gravity */
  acceleration: Vec3 | null;
  accelerationIncludingGravity: Vec3;
  /** degrees a second about x, y, z of the phone (the order every browser uses); null without a gyroscope */
  rotationRate: Angles | null;
  /** degrees, as in DeviceOrientationEvent */
  orientation: Angles;
}

export type DodgeKind = "left" | "right" | "down";

/** `start`..`end` = the way out; `until` = back again (= `end` if the player stays there): anything before it is the same movement. */
export interface Dodge {
  kind: DodgeKind;
  start: number;
  end: number;
  until: number;
  /** metres */
  size: number;
}

/** Where the phone really was when the sample of the same index was measured (`at`, a little before it arrives). Radians. */
export interface Pose extends Vec3 {
  at: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface Trace {
  samples: MotionSample[];
  dodges: Dodge[];
  path: Pose[];
}

/** Everything has a default; numbers that are left out are drawn from the range of a real player, the same ones for the same seed. */
export interface TraceOptions {
  seed?: number;
  /** samples a second */
  hz?: number;
  /** screen angle: 90 = landscape with the phone's top to the left, 270 = to the right, 0 = upright */
  angle?: 0 | 90 | 270;
  /** iOS: both accelerations have the opposite sign */
  platform?: "android" | "ios";
  /** false: `acceleration` is null */
  linear?: boolean;
  /** false: no gyroscope, so neither `rotationRate` nor `acceleration` */
  gyro?: boolean;
  /** m/s2, the accelerometer cannot show more along one edge (4 g = 39.2); left out: no limit */
  range?: number;
  /** a perfect sensor in a perfectly calm hand: no sway, trembling, noise, bias, delay, rounding */
  clean?: boolean;
  /** false: the numbers of a movement are taken as they are, even if no body can do it */
  limits?: boolean;
  /** distance of the phone from the body axis, 0.35..0.6 m */
  arm?: number;
  /** first direction, degrees */
  yaw?: number;
  pitch?: number;
  /** strength of the trembling, 1 = usual */
  tremor?: number;
}

// ------------------------------------------------------------------------------------------------------------------ harmless habits
// Each starts at second `t` and returns when it is over.

/** a turn with small steps, the body bobs `bob` metres with each */
function pivot(p: Player, t: number, degrees: number, seconds: number, steps: number, bob: number): number {
  const each = seconds / steps;
  for (let i = 0; i < steps; i++) {
    p.add("z", t + i * each, each, -bob * p.rnd(0.8, 1.2), "bump");
    p.aside(t + i * each, each, (i % 2 ? -1 : 1) * p.rnd(0.01, 0.03), "bump");
    p.foot(t + (i + 0.8) * each);
  }
  return p.turn(t, degrees, seconds);
}

/** a quick look aside and back. `wrists` = share of the hands, which turn the phone where it is; the rest is the body with the arms */
function glance(p: Player, t: number, degrees: number, seconds: number, wrists: number): number {
  const there = p.time(seconds, degrees * RAD, MAX_TURN);
  const back = p.time(seconds * p.rnd(1, 1.6), degrees * RAD, MAX_TURN);
  const home = t + there + p.rnd(0.1, 0.8);
  for (const [at, s, k] of [[t, there, 1], [home, back, -1]]) {
    const skew = p.rnd(-0.15, 0.2);
    p.add("wrist", at, s, k * degrees * wrists * RAD, "go", skew);
    p.add("yaw", at, s, k * degrees * (1 - wrists) * RAD, "go", skew);
    p.add("pitch", at, s, p.rnd(-5, 5) * RAD, "bump");
  }
  return home + back;
}

/** follows a walking creature: small corrections of the aim, one after another */
function follow(p: Player, t: number, end: number, speed = 1): number {
  const { rnd } = p;
  let at = t;
  let side = p.signed(undefined, 1, 1);
  let up = 0;
  while (at < end) {
    const a = side * rnd(3, 22) * speed;
    const s = p.time(rnd(0.3, 0.9), a * RAD, CALM_TURN);
    const body = rnd(0.3, 1);
    p.add("yaw", at, s, a * body * RAD, "go", rnd(-0.2, 0.2));
    p.add("wrist", at, s, a * (1 - body) * RAD, "go");
    // the wrists come back to the middle while the body catches up
    p.add("wrist", at + s, 0.8, -a * (1 - body) * RAD);
    p.add("yaw", at + s, 0.8, a * (1 - body) * RAD);
    const next = rnd(-7, 7);
    p.tilt(at, next - up, s, rnd(0, 1));
    up = next;
    if (rnd(0, 1) < 0.35) side = -side;
    at += s * rnd(0.8, 1.3);
  }
  return at;
}

function walk(p: Player, t: number, seconds: number, cadence: number, bob: number): number {
  const each = 1 / cadence;
  const sway = p.rnd(0.015, 0.035);
  let at = t;
  p.aside(at, each, sway);
  for (let side = -1; at + each < t + seconds; side = -side) {
    at += each * p.rnd(0.93, 1.07);
    p.add("z", at, each, bob * p.rnd(0.8, 1.2), "bump");
    p.aside(at, each, side * 2 * sway);
    p.add("roll", at, each, side * p.rnd(0, 2) * RAD, "bump");
    p.foot(at + each * 0.9, 0.8);
  }
  return at + each;
}

/** the thumb hits the button hard and holds it: a push away from the player and a twist, because it hits one end of the phone */
function press(p: Player, t: number, hold: number, strength = 1): number {
  for (const [at, k] of [[t, 1], [t + hold, -0.6]]) {
    p.add("arm", at, 0.09, k * strength * p.rnd(0.001, 0.003), "bump");
    p.aside(at, 0.1, k * strength * p.rnd(-0.0015, 0.0015), "bump");
    p.add("wrist", at, 0.12, k * strength * p.rnd(0.3, 1.2) * RAD, "bump");
    p.add("roll", at, 0.12, k * strength * p.rnd(-0.8, 0.8) * RAD, "bump");
  }
  return t + hold + 0.12;
}

/** the arms drop to the belly to rest, and come up again. Falls as far as a duck does, but the phone looks at the floor */
function rest(p: Player, t: number, seconds: number, hold: number, degrees: number): number {
  const arms = p.rnd(0.75, 1);
  const down = p.tilt(t, -degrees, seconds, arms);
  p.add("arm", t, seconds, -0.05);
  const up = p.tilt(down + hold, degrees, seconds * p.rnd(0.8, 1.3), arms);
  p.add("arm", down + hold, seconds, 0.05);
  return up;
}

/** takes the phone in another way: it twists and slides in the hands */
function regrip(p: Player, t: number, seconds: number): number {
  const { rnd } = p;
  const half = seconds / 2;
  p.add("side", t, seconds, rnd(-0.03, 0.03));
  p.add("arm", t, seconds, rnd(-0.03, 0.03));
  p.add("z", t, seconds, rnd(-0.03, 0.03));
  p.add("roll", t, half, rnd(-20, 20) * RAD, "bump");
  p.add("roll", t + half * 0.8, half, rnd(-20, 20) * RAD, "bump");
  p.add("pitch", t, seconds, rnd(-15, 15) * RAD, "bump");
  p.add("wrist", t, seconds, rnd(-12, 12) * RAD, "bump");
  for (let i = 0; i < 2; i++) p.add("arm", t + rnd(0, seconds), 0.08, rnd(-0.002, 0.002), "bump");
  return t + seconds;
}

// ------------------------------------------------------------------------------------------------------------------ the scenarios
// The player stands for 1..1.6 s, does it once, and stands again for a second. Signed numbers: right and up are positive.

function play(o: TraceOptions, act: (p: Player, t: number) => number): Trace {
  const p = new Player(o);
  const t = p.rnd(1, 1.6);
  return p.record(act(p, t) + 1);
}

export interface DodgeOptions extends TraceOptions {
  /** what the aim does meanwhile: nothing, one turn of `turn` degrees (up to 60 to either side), following a creature */
  during?: "stand" | "turn" | "track";
  turn?: number;
  /** of the way out, s */
  seconds?: number;
}
export interface SideOptions extends DodgeOptions {
  /** metres, right +; left out: either side */
  distance?: number;
  /** s at the far end before coming back; a step with 0 stays there */
  hold?: number;
}
export interface TurnOptions extends TraceOptions {
  degrees?: number;
  seconds?: number;
}

function meanwhile(p: Player, t: number, o: DodgeOptions): void {
  const degrees = p.signed(o.turn, 15, 60);
  const seconds = p.rnd(0.5, 1);
  if (o.during === "turn") p.turn(t + p.rnd(-0.3, 0.15), degrees, seconds);
  else if (o.during === "track") follow(p, t - 0.9, t + 2);
}

/** both feet move: 0.2..0.6 m in 0.25..0.6 s, back after 0.3..1.5 s */
export function stepAside(o: SideOptions = {}): Trace {
  return play(o, (p, t) => {
    meanwhile(p, t, o);
    return p.step(t, p.signed(o.distance, 0.2, 0.6), p.pick(o.seconds, 0.25, 0.6), p.pick(o.hold, 0.3, 1.5));
  });
}

/** the upper body only: 0.15..0.35 m in 0.3..0.7 s and back */
export function lean(o: SideOptions = {}): Trace {
  return play(o, (p, t) => {
    meanwhile(p, t, o);
    return p.lean(t, p.signed(o.distance, 0.15, 0.35), p.pick(o.seconds, 0.3, 0.7), p.pick(o.hold, 0.05, 0.6));
  });
}

/** knees: 0.15..0.45 m down in 0.25..0.6 s and up again; the phone tilts by `tilt` degrees with it, -25 (down) .. 15 (up) */
export function duck(o: DodgeOptions & { depth?: number; hold?: number; tilt?: number } = {}): Trace {
  return play(o, (p, t) => {
    meanwhile(p, t, o);
    return p.duck(t, p.pick(o.depth, 0.15, 0.45), p.pick(o.seconds, 0.25, 0.6), p.pick(o.hold, 0.05, 0.8), o.tilt);
  });
}

export function stand(o: TraceOptions & { seconds?: number } = {}): Trace {
  return new Player(o).record(o.seconds ?? 10);
}

/** follows a creature that walks about */
export function track(o: TraceOptions & { seconds?: number; speed?: number } = {}): Trace {
  return play(o, (p, t) => follow(p, t, t + (o.seconds ?? 8), o.speed));
}

/** 45..180 degrees in 0.3..1 s, 0..8 % too far and back */
export function turn(o: TurnOptions & { overshoot?: number } = {}): Trace {
  return play(o, (p, t) => p.turn(t, p.signed(o.degrees, 45, 180), p.pick(o.seconds, 0.3, 1), o.overshoot));
}

export function turns(o: TurnOptions & { count?: number } = {}): Trace {
  return play(o, (p, t) => {
    let at = t;
    for (let i = 0; i < (o.count ?? 4); i++) {
      at = p.turn(at, p.signed(o.degrees, 45, 180), p.pick(o.seconds, 0.3, 1)) + p.rnd(-0.25, 0.3);
    }
    return at + 0.3;
  });
}

/** 15..45 degrees aside in 0.2..0.4 s and back, most of it or all of it (`wrists` = 1) with the hands alone */
export function flick(o: TurnOptions & { wrists?: number } = {}): Trace {
  return play(o, (p, t) => glance(p, t, p.signed(o.degrees, 15, 45), p.pick(o.seconds, 0.2, 0.4), p.pick(o.wrists, 0.6, 1)));
}

/** the turn is made of small steps, the body bobs 2..4 cm */
export function pivotTurn(o: TurnOptions & { steps?: number; bob?: number } = {}): Trace {
  return play(o, (p, t) => {
    const degrees = p.signed(o.degrees, 45, 180);
    const steps = o.steps ?? Math.max(2, Math.round(Math.abs(degrees) / 45));
    return pivot(p, t, degrees, p.pick(o.seconds, 0.25, 0.45) * (o.seconds ? 1 : steps), steps, p.pick(o.bob, 0.02, 0.04));
  });
}

/** floor -> ceiling -> back in 0.3..0.8 s each way: the arms lift the phone, or the wrists only tilt it */
export function aimUpDown(o: TraceOptions & { how?: "arms" | "wrists"; from?: number; to?: number; seconds?: number } = {}): Trace {
  const wrists = o.how === "wrists";
  const p = new Player({ ...o, pitch: o.pitch ?? 0 });
  const t = p.rnd(1, 1.6);
  const from = p.pick(o.from, wrists ? -50 : -65, -35);
  const to = p.pick(o.to, 30, wrists ? 40 : 60);
  const arms = p.rnd(0.7, 1) * (wrists ? 0 : 1);
  const s = p.pick(o.seconds, 0.3, 0.8);
  const down = p.tilt(t, from - (p.o.pitch ?? 0), s, arms) + p.rnd(0.1, 0.6);
  const up = p.tilt(down, to - from, s, arms) + p.rnd(0.05, 0.5);
  return p.record(p.tilt(up, from - to, s, arms) + 1);
}

export function walkOnSpot(o: TraceOptions & { seconds?: number; cadence?: number; bob?: number } = {}): Trace {
  return play(o, (p, t) => walk(p, t, o.seconds ?? 6, p.pick(o.cadence, 1.2, 1.9), p.pick(o.bob, 0.02, 0.04)));
}

/** hard taps on the fire button; `strength` 1 = a normal hard one */
export function pressFire(o: TraceOptions & { count?: number; strength?: number } = {}): Trace {
  return play(o, (p, t) => {
    let at = t;
    for (let i = 0; i < (o.count ?? 6); i++) at = press(p, at, p.rnd(0.08, 0.6), o.strength) + p.rnd(0.1, 0.5);
    return at;
  });
}

/** the motor: 0.16 s after a hit (runner.ts); `size` in m/s2 */
export function vibration(o: TraceOptions & { seconds?: number; size?: number } = {}): Trace {
  return play(o, (p, t) => p.buzz(t, o.seconds ?? 0.16, p.pick(o.size, 3, 11)));
}

export function putDownUp(o: TurnOptions & { hold?: number } = {}): Trace {
  return play(o, (p, t) => rest(p, t, p.pick(o.seconds, 0.45, 1), p.pick(o.hold, 0.3, 2), p.pick(o.degrees, 40, 75)));
}

export function changeGrip(o: TraceOptions & { seconds?: number } = {}): Trace {
  return play(o, (p, t) => regrip(p, t, p.pick(o.seconds, 0.4, 1)));
}

/** A whole game: all of it in a row without a pause, with a few real dodges in between. */
export function fight(o: TraceOptions & { seconds?: number; dodges?: number } = {}): Trace {
  const { seconds = 120, dodges = 6 } = o;
  const p = new Player(o);
  const { rnd } = p;
  const hunt = (t: number): number => {
    const end = follow(p, t, t + rnd(1, 4));
    for (let at = t; at < end - 0.8; at += rnd(0.3, 1.5)) at = press(p, at, rnd(0.1, 0.8), rnd(0.3, 1));
    if (rnd(0, 1) < 0.5) p.buzz(end, 0.025);
    return end;
  };
  const harmless: ((t: number) => number)[] = [
    hunt,
    hunt,
    hunt,
    (t) => p.turn(t, p.signed(undefined, 30, 180), rnd(0.35, 1)),
    (t) => p.turn(t, p.signed(undefined, 30, 120), rnd(0.35, 1)),
    (t) => pivot(p, t, p.signed(undefined, 45, 180), rnd(0.6, 1.4), 3, rnd(0.02, 0.04)),
    (t) => p.tilt(p.tilt(t, 45, rnd(0.35, 0.8), 0.9) + rnd(0.3, 1), -45, rnd(0.35, 0.8), 0.9),
    (t) => p.tilt(p.tilt(t, -40, rnd(0.3, 0.8), 0) + rnd(0.3, 1), 40, rnd(0.3, 0.8), 0),
    (t) => walk(p, t, rnd(1.5, 4), rnd(1.2, 1.9), rnd(0.02, 0.04)),
    (t) => p.buzz(t, 0.16) + 0.2,
    (t) => rest(p, t, rnd(0.45, 1), rnd(0.3, 1.5), rnd(40, 75)),
    (t) => regrip(p, t, rnd(0.4, 1)),
    (t) => glance(p, t, p.signed(undefined, 15, 45), rnd(0.2, 0.4), 1),
    (t) => glance(p, t, p.signed(undefined, 15, 60), rnd(0.25, 0.5), rnd(0.3, 1)),
  ];
  const every = (seconds - 5) / Math.max(1, dodges);
  let t = 0.8;
  for (let next = rnd(0.2, 0.9) * every; t < seconds - 4; t += rnd(0.05, 0.6)) {
    if (t < next || p.dodges.length >= dodges) {
      t = harmless[Math.floor(rnd(0, harmless.length))](t);
      continue;
    }
    next = (p.dodges.length + 1 + rnd(0.2, 0.9)) * every;
    meanwhile(p, t, { during: (["stand", "turn", "track"] as const)[Math.floor(rnd(0, 3))] });
    const kind = rnd(0, 3);
    if (kind < 1) t = p.step(t, p.signed(undefined, 0.2, 0.6), rnd(0.25, 0.6), rnd(-0.3, 1.5));
    else if (kind < 2) t = p.lean(t, p.signed(undefined, 0.15, 0.35), rnd(0.3, 0.7), rnd(0.05, 0.6));
    else t = p.duck(t, rnd(0.15, 0.45), rnd(0.25, 0.6), rnd(0.05, 0.8));
  }
  return p.record(seconds);
}
