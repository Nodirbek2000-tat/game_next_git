// Did the player just get out of the way with his BODY: a step or lean to the left / right, or a duck? Found in "devicemotion".
//
// The size of the acceleration says nothing: turning swings the phone sideways on the arms three times harder than a step does. So the
// SPEED of the phone is added up, and what the arms explain is taken away from it:
//   sideways   arm length * turning speed. The length is learned: in a turn the phone is pulled outwards by length * speed^2
//   up / down  anything from nothing (the wrists tilt the phone) to arm length * tilting speed (the arms lift it)
// The rest is the body. It dodges when it is quick and will soon be somewhere else. Nothing is allocated while the game runs.
//
// But not every turn of the phone is the arms: the hands turn it where it is, and who ducks or leans turns it a little as well. So a slow
// turn explains less than a quick one, and if the phone itself does not go that way, only the outward pull proves that there were arms.
//
// Only the accelerometer and the gyroscope are used. The browser's own `acceleration` is not: it comes from another sensor, and if it is
// 20 ms older than the sum, or the phone's filter for gravity is a quick one, every turn leaves a speed that looks like a step.
//
// Axes: the phone's own, x = its right edge, y = its top, z = out of the screen. iOS reports both accelerations the other way round than
// Android. Every product of the two is the same on both, so everything here stays in the browser's signs; only the gyroscope needs to
// know them (`sign`).

import type { BodyMove, Vec3 } from "./config";

/** What the orientation sensor says, in the phone's own axes. */
export interface Held {
  /** unit vector; 0 0 0 = unknown */
  readonly up: Readonly<Vec3>;
  /** turning speed, rad/s; only used by phones that do not send it with the acceleration */
  readonly spin: Readonly<Vec3>;
}

const RAD = Math.PI / 180;
const G = 9.81;

// ---- time
/** s, longer without an event = nobody knows what happened meanwhile (pause, another tab): start again */
const GAP_MAX = 0.25;
/** s, rad: a shorter gap, but the phone turned this far in it. What the arms did there is a guess */
const BLANK = 0.045;
const BLANK_TURN = 0.2;
/**
 * silence after all of this, after a turn without a gyroscope and after one too fast for the accelerometer: the rest of an old movement
 * looks like a new one the other way
 */
const QUIET_MS = 600;
/** s, limits for the time between two samples (200 .. 16 a second) */
const PERIOD_MIN = 0.005;
const PERIOD_MAX = 0.06;

// ---- gravity: turned along by the gyroscope, and slowly pulled to what the accelerometer shows
/** s */
const GRAVITY_TAU = 0.65;
/** m/s2: the more it shows something else, the more of it is a movement and the weaker the pull; but never weaker than this part of it */
const GRAVITY_FREE = 2.7;
const GRAVITY_LEAST = 0.12;
/** m/s2, rad/s, s: no body pushes that long without turning. After a knock or a wrong sample it is gravity that is wrong: start again */
const LOST_ACC = 2.2;
const LOST_TURN = 0.8;
const LOST_TIME = 0.45;
/** m/s2, 4 g: many phones cannot show more, and the outward pull of a very fast turn is more. What is cut off is missing in the speed */
const CLIPPED = 38.5;
/** part of gravity that must lie in the plane of the screen; else the phone points straight up or down: there is no "sideways" */
const STEEP = 0.3;

// ---- speed
/** 1/s: errors add up as well, so the speed is forgotten: slowly, and quickly while the phone is this calm. m/s2, rad/s */
const LEAK = 0.4;
const LEAK_CALM = 9;
const CALM_ACC = 1;
const CALM_TURN = 0.2;

// ---- arms, metres from the body axis
const ARM = 0.45;
const ARM_MIN = 0.3;
const ARM_MAX = 0.65;
/** more or less than this is not the arms; also room for the body that moves with every turn */
const ARM_BAND = 0.05;
/** rad/s: from here on a turn / a tilt is all arms. The slower it is, the less of it ... */
const ALL_TURN = 1.6;
const ALL_TILT = 2.8;
/** ... s: unless it only begins. Counted is the speed it will have so much later, and the most of it lately (forgotten at 1/s) */
const SWING_AHEAD = 0.055;
const SWING_LEAK = 4.5;
/** rad/s: only a quick turn shows the length. The weights are turning speed^4 * seconds: 90 degrees in half a second = 170 */
const ARM_TURN = 3.5;
const ARM_PRIOR = 120;
const ARM_MEMORY = 400;
/** less than this is no arm: the hands turned the phone where it is */
const ARM_NONE = 0.2;
/** rad/s, m: in a turn from here on an outward pull of this much arm proves that the phone swings on the arms */
const SWUNG_TURN = 1.5;
const SWUNG_ARM = 0.3;

// ---- the decision
/** s: where the body will be so much later ... */
const AHEAD = 0.12;
/** ... must be this far away, m */
const NEED = 0.115;
/** 1/s: the way is forgotten as well */
const WAY_LEAK = 1.2;
/** m/s, slower is swaying and walking on the spot */
const SPEED_MIN = 0.43;
/** m/s2, and a push in that direction a moment ago (1/s: how quickly it is forgotten). Without one it is an old error of the speed */
const PUSH_MIN = 1.4;
const PUSH_LEAK = 4;
/** turning faster than `free` rad/s makes the sides less certain: m more per rad/s */
const DOUBT = 0.06;
const DOUBT_FREE = 2;
/** without a gyroscope: more of it, and nothing at all while the phone turns this fast, rad/s */
const BLIND_NEED = 1.3;
const FAST_TURN = 1.9;

/** the way back is no dodge */
const PAUSE_MS = 700;
/** a dodge nobody asked for is forgotten */
const KEEP_MS = 350;

/** missing sensors report null (or nothing at all) */
const real = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>): number => a.x * b.x + a.y * b.y + a.z * b.z;
const length = (a: Readonly<Vec3>): number => Math.hypot(a.x, a.y, a.z);
function set(v: Vec3, x: number, y: number, z: number): void {
  v.x = x;
  v.y = y;
  v.z = z;
}

/** reads a vector of the event; false = a part of it is missing */
function read(v: Vec3, a: DeviceMotionEventAcceleration | null | undefined): boolean {
  if (!a || !real(a.x) || !real(a.y) || !real(a.z)) return false;
  set(v, a.x, a.y, a.z);
  return true;
}

const clipped = (a: Readonly<Vec3>): boolean => Math.max(Math.abs(a.x), Math.abs(a.y), Math.abs(a.z)) > CLIPPED;

/** What stands still in the room, seen from a phone that has turned by w * dt. Exact: in a fast turn it is 20 degrees a sample. */
function turnBack(v: Vec3, wx: number, wy: number, wz: number, dt: number): void {
  const speed = Math.hypot(wx, wy, wz);
  if (speed < 1e-6) return;
  const sin = Math.sin(speed * dt) / speed;
  const cos = Math.cos(speed * dt);
  const k = ((v.x * wx + v.y * wy + v.z * wz) * (1 - cos)) / (speed * speed);
  const x = v.x * cos + (v.y * wz - v.z * wy) * sin + wx * k;
  const y = v.y * cos + (v.z * wx - v.x * wz) * sin + wy * k;
  set(v, x, y, v.z * cos + (v.x * wy - v.y * wx) * sin + wz * k);
}

/** the part of `speed` that no arm between `low` and `high` metres explains while it turns at `turn` */
function beyond(speed: number, turn: number, low: number, high: number): number {
  const a = turn * (turn > 0 ? low : high);
  const b = turn * (turn > 0 ? high : low);
  return speed > b ? speed - b : Math.min(0, speed - a);
}

/** How fast the phone turns about one axis, rad/s. */
class Swing {
  private now = 0;
  /** the most of it lately */
  most = 0;

  clear(): void {
    this.now = this.most = 0;
  }
  /** returns the part of this speed that the arms take part in; `all` = from this speed on all of it */
  feed(speed: number, dt: number, all: number): number {
    const soon = dt > 0 ? speed + ((speed - this.now) / dt) * SWING_AHEAD : speed;
    this.now = speed;
    this.most = Math.max(this.most * Math.exp(-dt * SWING_LEAK), Math.abs(speed), Math.abs(soon));
    return speed * Math.min(1, this.most / all);
  }
}

/** One way to dodge. */
class Way {
  private speed = 0;
  /** metres so far, and the last push */
  private way = 0;
  private push = 0;
  /** this movement was already told, or began when nobody asked */
  spent = false;

  constructor(readonly move: BodyMove) {}

  clear(): void {
    this.speed = this.way = this.push = 0;
    this.spent = false;
  }
  /** speed of the body and acceleration of the phone in this direction */
  feed(speed: number, acc: number, dt: number): void {
    this.speed = speed;
    this.way = speed < 0 ? 0 : this.way * Math.exp(-dt * WAY_LEAK) + speed * dt;
    this.push = Math.max(this.push * Math.exp(-dt * PUSH_LEAK), acc);
    if (speed < SPEED_MIN / 2) this.spent = false;
  }
  /** > 1: a dodge, and the more the clearer */
  score(need: number): number {
    if (this.speed < SPEED_MIN || this.push < PUSH_MIN) return 0;
    return (this.way + this.speed * AHEAD) / need;
  }
}

export class BodyDodge {
  /** newest sample: gravity, own acceleration, turning speed (rad/s); `before` and `turned` = the last two of the sample before */
  private readonly g: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly a: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly w: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly before: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly turned: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly full: Vec3 = { x: 0, y: 0, z: 0 };
  /** speed of the phone, m/s */
  private readonly v: Vec3 = { x: 0, y: 0, z: 0 };
  /** no gyroscope */
  private blind = false;
  /** s since gravity is known, and since it looks wrong */
  private age = 0;
  private lost = 0;
  /** 1 = Android: gravity points up; -1 = iOS */
  private sign = 1;
  /** about the vertical, and up / down */
  private readonly turning = new Swing();
  private readonly tilting = new Swing();
  /** sums of the learned arm: length = pull / seen */
  private seen = ARM_PRIOR;
  private pull = ARM * ARM_PRIOR;

  private at = -Infinity;
  private period = 1 / 60;
  /** s that passed but were not given to a sample yet */
  private credit = 0;

  private readonly left = new Way("left");
  private readonly right = new Way("right");
  private readonly down = new Way("down");
  private readonly ways: readonly Way[] = [this.left, this.right, this.down];
  private quietUntil = 0;
  private raisedAt = -Infinity;
  private raised: BodyMove | null = null;

  feed(e: DeviceMotionEvent, now: number, held: Held): void {
    if (!read(this.full, e.accelerationIncludingGravity)) return;
    const gap = (now - this.at) / 1000;
    const dt = this.tick(now);
    this.readSpin(e.rotationRate, held.spin);
    const fastest = Math.max(length(this.w), length(this.turned));
    const fast = fastest > FAST_TURN;
    if ((gap > BLANK && gap * fastest > BLANK_TURN) || (fast && (this.blind || clipped(this.full)))) this.hush(now);
    this.readGravity(dt);
    this.lost = length(this.a) > LOST_ACC && length(this.w) < LOST_TURN ? this.lost + dt : 0;
    if (this.lost > LOST_TIME) return this.restart(now, false);
    const size = length(this.g);
    // falling, or broken: there is no down
    if (size < G / 2) return;
    const sure = dot(held.up, this.g);
    if (Math.abs(sure) > size / 2) this.sign = sure > 0 ? 1 : -1;
    this.addUp(dt);
    this.follow(size, dt);
    this.judge(now);
  }

  /** the newest dodge, once */
  take(now: number): BodyMove | null {
    const move = now - this.raisedAt <= KEEP_MS ? this.raised : null;
    this.raised = null;
    return move;
  }

  /** after a pause; the length of the arms stays */
  reset(): void {
    this.at = this.raisedAt = -Infinity;
    this.raised = null;
  }

  /**
   * Seconds this sample stands for. Not simply the time since the last one: a busy page gets several at once, each of them is a full
   * step all the same. Or the browser left some out: then the next one comes at its usual time, and the rest is added there.
   */
  private tick(now: number): number {
    const gap = (now - this.at) / 1000;
    this.at = now;
    if (!(gap >= 0 && gap < GAP_MAX)) {
      this.restart(now, gap < 0);
      return 0;
    }
    this.period = Math.min(PERIOD_MAX, Math.max(PERIOD_MIN, this.period + (gap - this.period) * 0.05));
    const p = this.period;
    const waiting = this.credit > 0.8 * p;
    this.credit += gap;
    const lost = waiting && gap > 0.5 * p;
    const dt = lost ? this.credit : Math.min(1.15 * p, Math.max(0.6 * p, p + 0.2 * (this.credit - p)));
    this.credit -= dt;
    return dt;
  }

  private restart(now: number, clockBack: boolean): void {
    set(this.v, 0, 0, 0);
    set(this.before, 0, 0, 0);
    this.credit = 0;
    this.turning.clear();
    this.tilting.clear();
    this.left.clear();
    this.right.clear();
    this.down.clear();
    this.age = this.lost = 0;
    this.hush(now);
    if (clockBack) this.raisedAt = -Infinity;
  }

  private hush(now: number): void {
    this.quietUntil = now + QUIET_MS;
  }

  private readSpin(r: DeviceMotionEventRotationRate | null, spin: Readonly<Vec3>): void {
    const { w } = this;
    set(this.turned, w.x, w.y, w.z);
    this.blind = !(r && real(r.alpha) && real(r.beta) && real(r.gamma));
    if (this.blind) set(w, spin.x, spin.y, spin.z);
    else if (r) set(w, (r.alpha as number) * RAD, (r.beta as number) * RAD, (r.gamma as number) * RAD);
  }

  /** splits the sum into gravity and the phone's own acceleration */
  private readGravity(dt: number): void {
    const { g, a, w, turned: t, full } = this;
    if (this.age === 0) set(g, full.x, full.y, full.z);
    this.age += dt;
    turnBack(g, (w.x + t.x) / 2, (w.y + t.y) / 2, (w.z + t.z) / 2, dt);
    set(a, full.x - g.x, full.y - g.y, full.z - g.z);
    const trust = this.blind ? 1 : Math.max(GRAVITY_LEAST, 1 - length(a) / GRAVITY_FREE);
    // the first sample alone is a bad guess: an average until there are enough of them
    const tau = Math.min(this.age, GRAVITY_TAU);
    const k = tau > 0 ? trust * (1 - Math.exp(-dt / tau)) : 0;
    set(g, g.x + a.x * k, g.y + a.y * k, g.z + a.z * k);
    set(a, a.x * (1 - k), a.y * (1 - k), a.z * (1 - k));
  }

  /** acceleration -> speed, in the axes of the turning phone */
  private addUp(dt: number): void {
    const { v, a, w, before: b, turned: t } = this;
    // what the phone did in a gap nobody knows: only as much of it counts as is sure
    const h = Math.min(dt, BLANK) / 2;
    set(v, v.x + b.x * h, v.y + b.y * h, v.z + b.z * h);
    turnBack(v, (w.x + t.x) / 2, (w.y + t.y) / 2, (w.z + t.z) / 2, dt);
    set(v, v.x + a.x * h, v.y + a.y * h, v.z + a.z * h);
    set(b, a.x, a.y, a.z);
    // it fades to what the arms do right now, not to 0: a long turn would leave a speed the other way
    const k = 1 - Math.exp(-dt * (length(a) < CALM_ACC && length(w) < CALM_TURN ? LEAK_CALM : LEAK));
    const arm = this.sign * this.arm();
    set(v, v.x + (-arm * w.y - v.x) * k, v.y + (arm * w.x - v.y) * k, v.z * (1 - k));
  }

  private arm(): number {
    return Math.min(ARM_MAX, Math.max(ARM_MIN, this.pull / this.seen));
  }

  /** speed of the phone - arms = the three ways of the body. `size` = length of gravity */
  private follow(size: number, dt: number): void {
    const { v, a, w, g, sign } = this;
    const flat = Math.hypot(g.x, g.y);
    const steep = flat < STEEP * size;
    /** speed about the vertical, right + */
    const turn = (-sign * dot(w, g)) / size;
    const rise = dot(v, g) / size;
    const lift = dot(a, g) / size;
    const turned = this.turning.feed(turn, dt, ALL_TURN);
    let side = 0;
    let push = 0;
    let fall = 0;
    if (steep) {
      // nobody knows which way it tilts
      fall = Math.max(0, -rise - this.arm() * length(w));
    } else {
      /** acceleration towards the player: length of the arms * turn^2 */
      const pull = (sign * (a.z * size - g.z * lift)) / flat;
      if (Math.abs(turn) > ARM_TURN) this.measureArm(turn, pull, dt);
      const arm = this.arm();
      const tilt = (sign * (w.x * g.y - w.y * g.x)) / flat; // up +
      const aside = (v.x * g.y - v.y * g.x) / flat;
      side = beyond(aside, turned, arm - ARM_BAND, arm + ARM_BAND);
      // the hands turn the phone where it is: then the body did not go where the phone did not
      const swung = Math.abs(turn) > SWUNG_TURN && pull > SWUNG_ARM * turn ** 2;
      if (side * aside < 0 && !swung) side = 0;
      push = (a.x * g.y - a.y * g.x) / flat;
      fall = -beyond(rise, this.tilting.feed(tilt, dt, ALL_TILT), 0, arm + ARM_BAND);
    }
    this.left.feed(-side, -push, dt);
    this.right.feed(side, push, dt);
    this.down.feed(fall, -lift, dt);
  }

  /** length of the arms, from a quick turn */
  private measureArm(turn: number, pull: number, dt: number): void {
    if (pull < ARM_NONE * turn ** 2) return;
    const keep = Math.min(1, ARM_MEMORY / this.seen);
    this.seen = this.seen * keep + turn ** 4 * dt;
    this.pull = this.pull * keep + pull * turn ** 2 * dt;
  }

  private judge(now: number): void {
    const k = this.blind ? BLIND_NEED : 1;
    const doubt = DOUBT * Math.max(0, this.turning.most - DOUBT_FREE);
    const deaf = now < this.quietUntil || now - this.raisedAt < PAUSE_MS;
    let best = 1;
    let found: Way | null = null;
    for (let i = 0; i < this.ways.length; i++) {
      const way = this.ways[i];
      const score = way.score(k * (way.move === "down" ? NEED : NEED + doubt));
      if (score <= 1 || way.spent) continue;
      way.spent = true;
      if (score <= best) continue;
      best = score;
      found = way;
    }
    if (!found || deaf) return;
    this.raised = found.move;
    this.raisedAt = now;
  }
}
