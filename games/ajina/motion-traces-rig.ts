// FOR TESTS ONLY, like motion-traces.ts that uses it: the player and the phone behind the recordings.
//
// No acceleration curve is drawn by hand. A player is moved (body axis, height, arms, hands: smooth functions of time), the phone hangs
// on the arms, and the sensors are what physics makes of that:
//   body + arms  ->  position of the phone, 1000 times a second  ->  differentiated twice  ->  the phone's own axes  ->  a real sensor
// A turn therefore swings the phone sideways, and aiming with the arms lifts it, exactly as much as it does in the hand.

import type { Vec3 } from "./config";
import type { Angles, Dodge, Trace, TraceOptions } from "./motion-traces";

// ------------------------------------------------------------------------------------------------------------------ the numbers

export const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const G = 9.81;
/** s, the inner clock */
const STEP = 1 / 1000;
/** m, the wrist is this far behind the phone: tilting with the wrists alone moves it a little too */
const HAND = 0.07;
/** height of the shoulders; only differences of it can be measured */
const SHOULDER = 1.4;

/** peak of |acceleration| of a minimum-jerk movement = this * distance / time^2, of its speed = the next one * distance / time */
const PEAK_ACC = 5.77;
const PEAK_SPEED = 1.875;
/**
 * What a body can do at most (m/s2, rad/s2, rad/s). 0.6 m aside in 0.25 s would need 5.6 g, no sole grips like that; a duck is a fall:
 * knees that give way bring 1 g, the arms a little more. A movement that is asked to be faster takes as long as these allow.
 */
const MAX_SIDE = 14;
const MAX_DOWN = 11;
const MAX_ARMS = 30;
export const MAX_TURN = 60;
const MAX_TURN_SPEED = 10;
/** rad/s2, nobody follows a slow creature as fast as he can */
export const CALM_TURN = 12;

// ------------------------------------------------------------------------------------------------------------------ the player

/** mulberry32, as in sim.ts */
function random(seed: number): (a: number, b: number) => number {
  let s = seed | 0;
  return (a, b) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (b - a) * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  };
}

/**
 * x y z: body axis in the room; yaw: the body with the arms; raise: elevation of the arms; arm: their length; side: hands off the middle;
 * wrist pitch roll: the phone in the hands (wrist = heading relative to the body, pitch and roll against the horizon)
 */
const CHANNELS = ["x", "y", "z", "yaw", "raise", "arm", "side", "wrist", "pitch", "roll"] as const;
type Channel = (typeof CHANNELS)[number];

/** go: minimum jerk from 0 to `size`, and it stays there; bump: to `size` and back; wave: a sine of `rate` Hz from start to end */
interface Move {
  shape: "go" | "bump" | "wave";
  ch: Channel;
  start: number;
  seconds: number;
  size: number;
  /** go: > 0 = quick start and a long braking, < 0 = the other way round */
  skew: number;
  rate: number;
}

/** minimum jerk: speed and acceleration are 0 at both ends, so movements can follow each other without a jolt */
const ease = (s: number): number => s * s * s * (10 - 15 * s + 6 * s * s);

function valueAt(m: Move, t: number): number {
  const s = (t - m.start) / m.seconds;
  if (s <= 0) return 0;
  if (s >= 1) return m.shape === "go" ? m.size : 0;
  if (m.shape === "go") return m.size * ease(s + m.skew * s * (1 - s));
  const u = s * (1 - s);
  return m.shape === "bump" ? 64 * m.size * u * u * u : m.size * Math.sin(TAU * m.rate * t + m.skew);
}

/** A script of movements. Each method adds one at second `t` and returns when it is over; angles in degrees, lengths in metres. */
export class Player {
  readonly rnd: (a: number, b: number) => number;
  readonly moves: Move[] = [];
  /** the motor; size in m/s2 */
  readonly buzzes: Pick<Move, "start" | "seconds" | "size">[] = [];
  readonly dodges: Dodge[] = [];
  /** first heading, radians: any, so nobody can rely on the axes of the room */
  readonly yaw0: number;

  constructor(readonly o: TraceOptions) {
    this.rnd = random(o.seed ?? 1);
    this.yaw0 = this.pick(o.yaw, -180, 180) * RAD;
  }

  /** the given number or one from the range; always draws, so giving one number does not change the others */
  pick(given: number | undefined, a: number, b: number): number {
    const drawn = this.rnd(a, b);
    return given ?? drawn;
  }
  /** the given number as it is, or one from the range to either side */
  signed(given: number | undefined, a: number, b: number): number {
    const drawn = this.rnd(a, b) * (this.rnd(-1, 1) < 0 ? -1 : 1);
    return given ?? drawn;
  }
  add(ch: Channel, t: number, seconds: number, size: number, shape: Move["shape"] = "go", skew = 0, rate = 0): number {
    this.moves.push({ shape, ch, start: t, seconds, size, skew, rate });
    return t + seconds;
  }
  /** time a movement takes at least with this much acceleration (and speed) */
  time(seconds: number, distance: number, acc: number, speed = Infinity): number {
    if (this.o.limits === false) return seconds;
    return Math.max(seconds, Math.sqrt((PEAK_ACC * Math.abs(distance)) / acc), (PEAK_SPEED * Math.abs(distance)) / speed);
  }
  /** heading of the body at `t`, radians */
  heading(t: number): number {
    return this.moves.reduce((sum, m) => (m.ch === "yaw" ? sum + valueAt(m, t) : sum), this.yaw0);
  }
  /** the body goes sideways (right +), seen from where it looks in the middle of the movement */
  aside(t: number, seconds: number, distance: number, shape: Move["shape"] = "go", skew = 0): number {
    const h = this.heading(t + seconds / 2);
    this.add("x", t, seconds, distance * Math.cos(h), shape, skew);
    return this.add("y", t, seconds, -distance * Math.sin(h), shape, skew);
  }
  /** a foot lands: a short jolt, most of it swallowed by the arms; a hard sole on a hard floor adds a blow of up to 20 m/s2 */
  foot(t: number, strength = 1): void {
    this.add("z", t, 0.03, -0.00075 * strength * Math.max(0, this.rnd(-1, 1)), "bump");
    this.add("z", t, 0.09, -0.0012 * strength * this.rnd(0.5, 1.5), "bump");
    this.add("z", t + 0.05, 0.1, 0.0009 * strength * this.rnd(0.5, 1.5), "bump");
  }

  // ---------------------------------------------------------------- dodges
  /** a step: the feet move. `back` = stays this long, then returns; 0 = stays there for good */
  step(t: number, distance: number, seconds: number, back: number): number {
    const { rnd } = this;
    const T = this.time(seconds, distance, MAX_SIDE);
    // some shift their weight to the other foot first: the phone starts in the WRONG direction
    const wrong = Math.max(0, rnd(-0.02, 0.02));
    this.aside(t - 0.12, 0.24, -Math.sign(distance) * wrong, "bump");
    const end = this.aside(t, T, distance, "go", rnd(-0.15, 0.25));
    this.add("z", t, T, rnd(-0.045, 0.01), "bump");
    this.foot(t + T * rnd(0.75, 1));
    this.jostle(t, T);
    let until = end;
    if (back > 0) {
      const home = this.time(rnd(0.35, 0.7), distance, MAX_SIDE * 0.7);
      until = this.aside(end + back, home, -distance, "go", rnd(-0.15, 0.15));
      this.add("z", end + back, home, rnd(-0.03, 0.01), "bump");
      this.foot(until - home * rnd(0, 0.25));
      this.jostle(end + back, home);
    }
    this.dodges.push({ kind: distance > 0 ? "right" : "left", start: t, end, until, size: Math.abs(distance) });
    return until;
  }

  /** the upper body alone: it tilts about the hips, so the phone sinks a little and rolls with it */
  lean(t: number, distance: number, seconds: number, hold: number): number {
    const { rnd } = this;
    const radius = rnd(0.75, 1.1);
    const tilt = Math.asin(Math.min(0.9, Math.abs(distance) / radius));
    const roll = Math.sign(distance) * tilt * rnd(0.2, 1.1);
    const sink = radius * (1 - Math.cos(tilt));
    const T = this.time(seconds, distance, MAX_SIDE);
    const home = this.time(seconds * rnd(0.9, 1.5), distance, MAX_SIDE * 0.7);
    const end = this.aside(t, T, distance, "go", rnd(-0.15, 0.25));
    const until = this.aside(end + hold, home, -distance, "go", rnd(-0.15, 0.15));
    for (const [at, s, k] of [[t, T, 1], [end + hold, home, -1]]) {
      this.add("z", at, s, -k * sink);
      this.add("roll", at, s, k * roll);
      this.jostle(at, s);
    }
    this.dodges.push({ kind: distance > 0 ? "right" : "left", start: t, end, until, size: Math.abs(distance) });
    return until;
  }

  /** the knees bend. Who keeps looking at the creature tilts the phone up a little; with the phone at the chest it tilts down with it */
  duck(t: number, depth: number, seconds: number, hold: number, degrees?: number): number {
    const { rnd } = this;
    const T = this.time(seconds, depth, MAX_DOWN);
    const home = this.time(seconds * rnd(1, 1.6), depth, MAX_DOWN);
    const forward = rnd(-0.02, 0.1) * (depth / 0.3);
    const tilt = this.pick(degrees, -25, 15) * RAD;
    const end = this.add("z", t, T, -depth, "go", rnd(-0.1, 0.2));
    const until = this.add("z", end + hold, home, depth, "go", rnd(-0.15, 0.1));
    const h = this.heading(t + T / 2);
    for (const [at, s, k] of [[t, T, 1], [end + hold, home, -1]]) {
      this.add("x", at, s, k * forward * Math.sin(h));
      this.add("y", at, s, k * forward * Math.cos(h));
      this.add("pitch", at, s, k * tilt);
      this.aside(at, s, rnd(-0.03, 0.03), "bump");
      this.jostle(at, s);
    }
    this.dodges.push({ kind: "down", start: t, end, until, size: depth });
    return until;
  }

  /** nobody holds the aim while the body jumps */
  jostle(t: number, seconds: number): void {
    const s = Math.max(0.2, seconds * 1.1);
    for (const ch of ["roll", "pitch", "wrist"] as const) this.add(ch, t, s, this.rnd(-5, 5) * RAD, "bump");
    this.add("arm", t, s, this.rnd(-0.025, 0.025), "bump");
  }

  // ---------------------------------------------------------------- everything else
  /** turns body and arms, swings a little too far and comes back; the axis is over one foot, so the body shifts as well */
  turn(t: number, degrees: number, seconds: number, overshoot?: number): number {
    const { rnd } = this;
    const over = this.pick(overshoot, 0, 0.08);
    const a = degrees * RAD;
    const T = this.time(seconds, a, MAX_TURN, MAX_TURN_SPEED);
    const end = this.add("yaw", t, T, a * (1 + over), "go", rnd(-0.15, 0.2));
    this.add("yaw", end - 0.05, rnd(0.18, 0.32), -a * over);
    const share = Math.min(1, Math.abs(degrees) / 90);
    this.aside(t, T, rnd(-0.05, 0.05) * share);
    this.add("arm", t, T, rnd(-0.01, 0.03) * share, "bump");
    this.add("roll", t, T, rnd(-6, 6) * share * RAD, "bump");
    this.add("pitch", t, T, rnd(-5, 5) * share * RAD, "bump");
    return end + 0.3;
  }

  /** changes the pitch by `degrees`; `arms` = share the arms do by lifting the phone, the rest is the wrists */
  tilt(t: number, degrees: number, seconds: number, arms: number): number {
    const a = degrees * RAD;
    const T = this.time(this.time(seconds, a * arms * 0.5, MAX_ARMS), a, MAX_TURN * 1.5, MAX_TURN_SPEED);
    const skew = this.rnd(-0.15, 0.2);
    this.add("raise", t, T, a * arms, "go", skew);
    this.add("wrist", t, T, this.rnd(-4, 4) * RAD, "bump");
    return this.add("pitch", t, T, a, "go", skew);
  }

  buzz(t: number, seconds: number, size = this.rnd(3, 11)): number {
    this.buzzes.push({ start: t, seconds, size });
    return t + seconds;
  }

  /** what never stops: balance, breathing, trembling hands */
  live(seconds: number): void {
    const { rnd } = this;
    const hum = (ch: Channel, size: number, lo: number, hi: number): void => {
      this.add(ch, -1, seconds + 2, size * rnd(0.6, 1.4), "wave", rnd(0, TAU), rnd(lo, hi));
    };
    for (const ch of ["x", "y"] as const) {
      hum(ch, 0.006, 0.15, 0.4);
      hum(ch, 0.0015, 0.5, 1.1);
    }
    hum("z", 0.003, 0.2, 0.35);
    hum("raise", 0.4 * RAD, 0.2, 0.35);
    for (const ch of ["wrist", "pitch", "roll"] as const) hum(ch, 0.6 * RAD, 0.3, 1.2);
    // two close tones per direction beat against each other: trembling comes in waves
    const k = this.o.tremor ?? 1;
    for (let i = 0; i < 2; i++) {
      for (const ch of ["x", "y", "z"] as const) hum(ch, 0.00006 * k, 8, 12);
      for (const ch of ["wrist", "pitch", "roll"] as const) hum(ch, 0.03 * k * RAD, 8, 12);
    }
  }

  record(seconds: number): Trace {
    if (!this.o.clean) this.live(seconds);
    return measure(this, seconds);
  }
}

// ------------------------------------------------------------------------------------------------------------------ the phone

type Row = readonly [number, number, number];
type Axes = readonly [Row, Row, Row];
const dot = (a: Row, b: Row): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const neg = (a: Row): Row => [-a[0], -a[1], -a[2]];
const mix = (a: Row, p: number, b: Row, q: number): Row => [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
/** unit vector of a heading and an elevation */
const ray = (yaw: number, up: number): Row => [Math.sin(yaw) * Math.cos(up), Math.cos(yaw) * Math.cos(up), Math.sin(up)];

/** axes of the phone in the world: x = its right edge, y = its top, z = out of the screen, to the player */
function axesOf(yaw: number, pitch: number, roll: number, angle: number): Axes {
  const level: Row = [Math.cos(yaw), -Math.sin(yaw), 0];
  const upright = ray(yaw, pitch + Math.PI / 2);
  const right = mix(level, Math.cos(roll), upright, -Math.sin(roll));
  const up = mix(upright, Math.cos(roll), level, Math.sin(roll));
  const back = neg(ray(yaw, pitch));
  if (angle === 90) return [up, neg(right), back];
  return angle === 270 ? [neg(up), right, back] : [right, up, back];
}

/** W3C angles (Z-X'-Y'') of these axes, in the ranges browsers use: alpha 0..360, beta -180..180, gamma -90..90 */
function anglesOf([x, y, z]: Axes): Angles {
  let alpha = Math.atan2(-y[0], y[1]) / RAD;
  let beta = Math.asin(Math.min(1, Math.max(-1, y[2]))) / RAD;
  let gamma = Math.atan2(-x[2], z[2]) / RAD;
  // exactly upright alpha and gamma are the same turn: all of it is alpha
  if (Math.abs(beta) > 89.999) return { alpha: (Math.atan2(x[1], x[0]) / RAD + 360) % 360, beta, gamma: 0 };
  if (Math.abs(gamma) > 90) {
    alpha += 180;
    beta = beta > 0 ? 180 - beta : -180 - beta;
    gamma -= Math.sign(gamma) * 180;
  }
  return { alpha: (alpha + 360) % 360, beta, gamma };
}

/** every channel on the inner clock */
function raster(p: Player, n: number): Record<Channel, Float64Array> {
  const first: Partial<Record<Channel, number>> = {
    z: SHOULDER,
    yaw: p.yaw0,
    arm: p.pick(p.o.arm, 0.35, 0.6),
    raise: p.rnd(-10, 15) * RAD,
    pitch: p.pick(p.o.pitch, -12, 2) * RAD,
  };
  const out = {} as Record<Channel, Float64Array>;
  // what finished movements leave behind is summed up once, not once per movement
  const left = new Float64Array(n);
  for (const ch of CHANNELS) {
    const a = (out[ch] = new Float64Array(n));
    left.fill(0);
    for (const m of p.moves) {
      if (m.ch !== ch) continue;
      const to = Math.min(n, Math.max(0, Math.ceil((m.start + m.seconds) / STEP)));
      for (let i = Math.max(0, Math.floor(m.start / STEP)); i < to; i++) a[i] += valueAt(m, i * STEP);
      if (m.shape === "go" && to < n) left[to] += m.size;
    }
    for (let i = 0, sum = first[ch] ?? 0; i < n; i++) a[i] += sum += left[i];
  }
  return out;
}

/** the strength of the motor right now: it needs a moment to start and to stop */
function buzzAt(p: Player, t: number): number {
  let sum = 0;
  for (const b of p.buzzes) {
    const s = t - b.start;
    if (s > 0) sum += b.size * (1 - Math.exp(-Math.min(s, b.seconds) / 0.025)) * Math.exp(-Math.max(0, s - b.seconds) / 0.03);
  }
  return sum;
}

/** where the phone is, every step of the inner clock: shoulders + arms + hand */
function positions(c: Record<Channel, Float64Array>, n: number): readonly Float64Array[] {
  const out = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    const arms = ray(c.yaw[i], c.raise[i]);
    const hand = ray(c.yaw[i] + c.wrist[i], c.pitch[i]);
    const reach = c.arm[i] - HAND;
    out[0][i] = c.x[i] + arms[0] * reach + hand[0] * HAND + Math.cos(c.yaw[i]) * c.side[i];
    out[1][i] = c.y[i] + arms[1] * reach + hand[1] * HAND - Math.sin(c.yaw[i]) * c.side[i];
    out[2][i] = c.z[i] + arms[2] * reach + hand[2] * HAND;
  }
  return out;
}

/** When a sample measured at `t` reaches the page: a little late, sometimes more; a busy page gets many at once. */
function postman(rnd: (a: number, b: number) => number): (t: number) => number {
  let busy = rnd(1, 5);
  let free = busy + rnd(0.03, 0.12);
  let last = -1;
  return (t) => {
    if (t > free) {
      busy = free + rnd(1.5, 6);
      free = busy + rnd(0.03, 0.12);
    }
    const usual = t + rnd(0.003, 0.008) - Math.log(1 - rnd(0, 0.999)) * 0.002;
    const at = rnd(0, 1) < 0.03 ? usual + rnd(0.01, 0.03) : usual;
    last = Math.max(at > busy && at < free ? free : at, last + 0.0001);
    return last;
  };
}

/** The sensors of one phone on its way through the room. */
function measure(p: Player, seconds: number): Trace {
  const { hz = 60, angle = 90, clean = false, gyro = true, linear = true, range = Infinity, platform, seed = 1 } = p.o;
  const n = Math.round(seconds / STEP) + 1;
  const c = raster(p, n);
  const where = positions(c, n);
  const inside = (i: number): number => Math.min(n - 2, Math.max(1, i));
  const second = (axis: number, i: number): number => {
    const a = where[axis];
    return (a[i + 1] - 2 * a[i] + a[i - 1]) / (STEP * STEP);
  };
  const axesAt = (i: number): Axes => axesOf(c.yaw[i] + c.wrist[i], c.pitch[i], c.roll[i], angle);

  // a generator of its own: another rate or phone does not change what the player does
  const rnd = random(seed ^ 0x5eed);
  const noise = (sigma: number): number => (clean ? 0 : (rnd(-1, 1) + rnd(-1, 1) + rnd(-1, 1)) * sigma);
  // browsers round all of it to 0.1, against fingerprinting; + 0 turns -0 into 0
  const round = (v: number): number => (clean ? v : Math.round(v * 10) / 10) + 0;
  const sign = platform === "ios" ? -1 : 1;
  const vec = (v: readonly number[]): Vec3 => ({ x: sign * v[0] + 0, y: sign * v[1] + 0, z: sign * v[2] + 0 });
  const arrival = clean ? (t: number): number => t : postman(rnd);

  // ---- faults of this phone
  const bias = [noise(0.05), noise(0.05), noise(0.05)];
  const gyroBias = [noise(0.15), noise(0.15), noise(0.15)];
  /** steps: what it believes about its tilt is this old, so in a quick roll or pitch a part of gravity looks like movement */
  const late = clean ? 0 : Math.round(rnd(0.008, 0.028) / STEP);
  /** s: and a long push tilts its idea of "down": acceleration averaged over this time counts as gravity */
  const settle = rnd(0.5, 5);
  /** steps: `acceleration` comes from a sensor of its own, this much older than the sum; the gyroscope a little late or early */
  const older = clean ? 0 : Math.round(rnd(0, 0.03) / STEP);
  const shift = clean ? 0 : Math.round(rnd(-0.01, 0.01) / STEP);
  /** the motor: Hz (far above the sample rate, so it arrives as a wild pattern), share and phase for each edge of the phone */
  const motor = rnd(150, 230);
  const shake = [rnd(0.3, 1), rnd(0.3, 1), rnd(0.05, 0.3)];
  const turned = [rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)];

  const trace: Trace = { samples: [], dodges: p.dodges.slice().sort((a, b) => a.start - b.start), path: [] };
  let pushX = 0;
  let pushY = 0;
  let done = 1;
  const phase = clean ? 0 : rnd(0, 1);
  for (let k = 0; ; k++) {
    const i = Math.round((k + phase) / hz / STEP);
    if (i > n - 2) return trace;
    const j = inside(i);
    for (; done < j && !clean; done++) {
      pushX += ((second(0, done) - pushX) * STEP) / settle;
      pushY += ((second(1, done) - pushY) * STEP) / settle;
    }
    const t = i * STEP;
    const shaking = buzzAt(p, t);
    const extra = bias.map((b, a) => b + noise(0.025) + shaking * shake[a] * Math.sin(TAU * motor * t + turned[a]));
    /** what the accelerometer feels at a step of the clock, along each edge of the phone */
    const felt = (m: number): number[] => {
      const own: Row = [second(0, m), second(1, m), second(2, m)];
      return axesAt(m).map((axis, a) => Math.min(range, Math.max(-range, dot(axis, own) + axis[2] * G + extra[a])));
    };
    const full = felt(j);
    const before = inside(j - older);
    const believed = axesAt(inside(before - late));
    const down: Row = [pushX, pushY, G];

    // turning speed about an axis = how fast the next one runs towards the one after it
    const g = inside(j + shift);
    const axes = axesAt(g);
    const last = axesAt(g - 1);
    const next = axesAt(g + 1);
    const [alpha, beta, gamma] = [0, 1, 2].map((a) => {
      const b = (a + 1) % 3;
      const way = dot(mix(next[b], 1, last[b], -1), axes[(a + 2) % 3]);
      return round(way / (2 * STEP * RAD) + gyroBias[a] + noise(0.1 + shaking * 0.15));
    });
    const look = anglesOf(axesAt(inside(j - late)));

    trace.samples.push({
      t: arrival(t),
      acceleration: gyro && linear ? vec(felt(before).map((f, a) => round(f - dot(believed[a], down)))) : null,
      accelerationIncludingGravity: vec(full.map(round)),
      rotationRate: gyro ? { alpha, beta, gamma } : null,
      orientation: {
        alpha: round((look.alpha + noise(0.02) + 360) % 360) % 360,
        beta: round(look.beta + noise(0.02)),
        gamma: round(look.gamma + noise(0.02)),
      },
    });
    const [x, y, z] = where.map((a) => a[j]);
    trace.path.push({ at: t, x, y, z, yaw: c.yaw[j] + c.wrist[j], pitch: c.pitch[j], roll: c.roll[j] });
  }
}
