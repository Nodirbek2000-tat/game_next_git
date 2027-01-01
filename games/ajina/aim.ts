// Where the phone looks. Sensors ("deviceorientation") -> camera quaternion, finger drag when there is no gyroscope,
// quick step aside ("devicemotion") = dodge. No three.js here, nothing is allocated while the game runs.
//
// The sensor and the screen have different clocks (60 or only 15-30 samples a second, a little late and uneven). Showing the newest
// sample as it is makes the picture tremble in a calm hand and jerk in a turn. So:
//   calm hand   the view follows slowly, the trembling is averaged away
//   turning     the view follows fast, and the sample is moved on to "now" with the measured turning speed: no lag, no jerks

import { clamp } from "@/engine/math";
import type { AimApi, Quat, Vec3 } from "./config";

export type AimSource = "gyro" | "touch";

const RAD = Math.PI / 180;

/** no real sensor event this long after the permission = the phone has no gyroscope */
const SENSOR_WAIT_MS = 1000;

const TOUCH_PITCH = -4 * RAD;
const TOUCH_PITCH_MAX = 80 * RAD;

// ---- following the sensor; rates in 1/s: after 1/rate seconds a third of the distance to the target is left
const RATE_CALM = 18;
/** faster with the turning speed (per rad/s) ... */
const RATE_SPEED = 45;
/** ... and with the distance (per rad) beyond what trembling makes: the start of a turn, before its speed is known */
const RATE_ERROR = 900;
const ERROR_FREE = 1.2 * RAD;
const RATE_MAX = 90;
/** never much faster than the samples come: with 15 a second the view would jump from one to the next */
const RATE_PER_SAMPLE = 2.5;
/** rad/s: below the first one the "turn" is trembling, from the second one on it is a real turn and the sample is moved on in time */
const SPIN_STILL = 0.15;
const SPIN_TURN = 0.6;
/** s, averaging of the turning speed */
const SPIN_TAU = 0.04;
/** a sample is moved on at most this far: with a slow sensor a fast turn may be over before the next sample says so */
const LEAD_MAX = 12 * RAD;
/** a jump this big between two samples is no movement: the screen was rotated or the sensor was reset */
const JUMP = 60 * RAD;
/** s, limits for the time between two samples: events that waited together in the queue / a pause */
const GAP_MIN = 0.008;
const GAP_MAX = 0.25;
const GAP_FIRST = 1 / 60;
const FRAME_MAX = 0.1;
/** nearer to straight up / down than this the direction of the view says nothing about the heading */
const STEEP = 0.98;

// ---- dodge
const STEP_ACC = 3.2; // m/s2
const STEP_HOLD_MS = 60;
const STEP_PAUSE_MS = 700;
const STEP_KEEP_MS = 350;
/** s, averaging that leaves only gravity */
const GRAVITY_TAU = 0.6;
/** s, longer without an event = it is not the same movement any more */
const STEP_GAP = 0.15;
/** looking nearly straight up or down there is no "sideways" (part of gravity that must lie in the plane of the screen) */
const STEP_FLAT = 0.3;
/**
 * A player who turns also swings the phone sideways: its speed = arm length (~0.5 m) * turning speed. Only a movement clearly
 * faster than that is a step, hence more than an arm. m.
 */
const STEP_ARM = 0.9;
/** rad/s, in a turn this fast nothing is a dodge */
const STEP_TURN_MAX = 2.2;

/**
 * Device orientation (degrees, W3C Z-X'-Y'': alpha up axis, beta screen right, gamma screen up) + rotation of the screen -> three.js
 * camera quaternion of the REAR camera, like the old three.js DeviceOrientationControls: Euler YXZ (beta, alpha, -gamma), then -90
 * degrees about X (the camera looks out of the phone's back, not along its top), then the screen angle back about Z.
 */
export function deviceQuat(alpha: number, beta: number, gamma: number, screenAngle: number, out: Quat): Quat {
  const c1 = Math.cos((beta * RAD) / 2);
  const s1 = Math.sin((beta * RAD) / 2);
  const c2 = Math.cos((alpha * RAD) / 2);
  const s2 = Math.sin((alpha * RAD) / 2);
  const c3 = Math.cos((-gamma * RAD) / 2);
  const s3 = Math.sin((-gamma * RAD) / 2);
  const x = s1 * c2 * c3 + c1 * s2 * s3;
  const y = c1 * s2 * c3 - s1 * c2 * s3;
  const z = c1 * c2 * s3 - s1 * s2 * c3;
  const w = c1 * c2 * c3 + s1 * s2 * s3;
  // * (-sqrt(1/2), 0, 0, sqrt(1/2))
  const x1 = (x - w) * Math.SQRT1_2;
  const y1 = (y - z) * Math.SQRT1_2;
  const z1 = (z + y) * Math.SQRT1_2;
  const w1 = (w + x) * Math.SQRT1_2;
  // * (0, 0, sin, cos)
  const sz = Math.sin((-screenAngle * RAD) / 2);
  const cz = Math.cos((-screenAngle * RAD) / 2);
  set(out, x1 * cz + y1 * sz, y1 * cz - x1 * sz, z1 * cz + w1 * sz, w1 * cz - z1 * sz);
  return out;
}

function set(q: Quat, x: number, y: number, z: number, w: number): void {
  q.x = x;
  q.y = y;
  q.z = z;
  q.w = w;
}

/** heading of a view (right = positive); looking straight down or up it is where the top of the screen points */
function headingOf(q: Readonly<Quat>): number {
  const { x, y, z, w } = q;
  const fy = 2 * (w * x - y * z);
  if (Math.abs(fy) < STEEP) return Math.atan2(-2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
  const side = fy > 0 ? -1 : 1;
  return Math.atan2(side * 2 * (x * y - w * z), -side * 2 * (y * z + w * x));
}

/** missing sensors report null (or nothing at all) */
const real = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** screen.orientation is missing on iPhones before iOS 16.4; window.orientation (-90 there = 270) is turned the same way */
function readScreenAngle(): number {
  const a = window.screen?.orientation?.angle ?? window.orientation;
  return real(a) ? a : 0;
}

interface SensorClass {
  requestPermission?: () => Promise<string>;
}

/** Only iOS asks. Must run inside the tap itself, so it is called before any await. */
function askPermission(name: "DeviceOrientationEvent" | "DeviceMotionEvent"): "missing" | "free" | Promise<boolean> {
  const cls = (window as unknown as Record<string, SensorClass | undefined>)[name];
  if (!cls) return "missing";
  if (typeof cls.requestPermission !== "function") return "free";
  try {
    return Promise.resolve(cls.requestPermission()).then(
      (answer) => answer === "granted",
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}

/** Finds quick steps to the side in the acceleration. Works in the phone's own axes: the rear camera looks along -z. */
class SideStep {
  private readonly g: Vec3 = { x: 0, y: 0, z: 0 };
  private at = -Infinity;
  /** the movement going on: direction (0 = none), start, last acceleration, speed gained, turning speed at the start */
  private dir = 0;
  private since = 0;
  private acc = 0;
  private speed = 0;
  private turn0 = 0;
  private raisedAt = -Infinity;
  private raised = false;

  /** `turn` = turning speed about the vertical, rad/s */
  feed(e: DeviceMotionEvent, now: number, turn: number): void {
    const full = e.accelerationIncludingGravity;
    if (!full || !real(full.x) || !real(full.y) || !real(full.z)) return;
    const own = e.acceleration;
    // without a gyroscope the phone cannot tell its own movement from gravity: only the sum is there
    const clean = !!own && real(own.x) && real(own.y) && real(own.z);
    const mx = clean ? (own.x as number) : 0;
    const my = clean ? (own.y as number) : 0;
    const mz = clean ? (own.z as number) : 0;
    const dt = (now - this.at) / 1000;
    this.at = now;
    const g = this.g;
    const k = dt > GRAVITY_TAU ? 1 : 1 - Math.exp(-dt / GRAVITY_TAU);
    g.x += (full.x - mx - g.x) * k;
    g.y += (full.y - my - g.y) * k;
    g.z += (full.z - mz - g.z) * k;

    // sideways = perpendicular to gravity and to the view (z). Its sign is the browser's (iOS and Android disagree): only its size counts
    const flat = Math.hypot(g.x, g.y);
    if (flat < STEP_FLAT * Math.hypot(flat, g.z) || flat === 0) {
      this.dir = 0;
      return;
    }
    const ax = clean ? mx : full.x - g.x;
    const ay = clean ? my : full.y - g.y;
    const side = (ax * g.y - ay * g.x) / flat;
    const dir = side > STEP_ACC ? 1 : side < -STEP_ACC ? -1 : 0;
    // a shaking motor changes its direction all the time and never gets past this
    if (dir === 0 || dir !== this.dir || dt > STEP_GAP) {
      this.dir = dir;
      this.since = now;
      this.acc = side;
      this.speed = 0;
      this.turn0 = turn;
      return;
    }
    // `turn` is measured between two samples, so it is a little older than the acceleration: compare it with the speed of before
    const before = this.speed;
    this.speed += (Math.abs(side + this.acc) / 2) * dt;
    this.acc = side;
    if (now - this.since < STEP_HOLD_MS || now - this.raisedAt < STEP_PAUSE_MS) return;
    if (Math.abs(turn) > STEP_TURN_MAX || before < STEP_ARM * Math.abs(turn - this.turn0)) return;
    this.raisedAt = now;
    this.raised = true;
  }

  take(now: number): boolean {
    const yes = this.raised && now - this.raisedAt <= STEP_KEEP_MS;
    this.raised = false;
    return yes;
  }
}

export class Aim implements AimApi {
  readonly q: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private src: AimSource = "touch";
  private yawNow = 0;
  private pitchNow = 0;

  private touchYaw = 0;
  private touchPitch = TOUCH_PITCH;

  // gyro: both in the sensor's own world; `heading` turns it into the game's world
  private readonly sample: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly smooth: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly next: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private heading = 0;
  /** finger turn on top of the sensor */
  private extra = 0;
  /** newest angles as they came: needed again when only the screen rotates */
  private alpha = 0;
  private beta = 0;
  private gamma = 0;
  private sampleAt = 0;
  /** usual time between two samples, s */
  private gap = GAP_FIRST;
  /** averaged turning speed in the camera's axes, rad/s */
  private readonly spin: Vec3 = { x: 0, y: 0, z: 0 };
  /** the same between the newest two samples alone, size only: it is the first to know that the turn slows down */
  private latest = 0;
  /** newest turning speed about the vertical, rad/s, not averaged: the dodge needs it without delay */
  private turn = 0;
  private screenAngle = 0;

  private step = new SideStep();

  // start / stop
  private listening = false;
  private waiting: Promise<AimSource> | null = null;
  private answer: ((s: AimSource) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.composeTouch();
  }

  get yaw(): number {
    return this.yawNow;
  }
  get pitch(): number {
    return this.pitchNow;
  }
  get source(): AimSource {
    return this.src;
  }

  // ---------------------------------------------------------------- start / stop
  start(): Promise<AimSource> {
    if (this.waiting) return this.waiting;
    if (this.src === "gyro") return Promise.resolve(this.src);
    const look = askPermission("DeviceOrientationEvent");
    // its answer does not matter: without it there is only no dodge by stepping aside
    askPermission("DeviceMotionEvent");

    const result = new Promise<AimSource>((resolve) => {
      this.answer = resolve;
    });
    this.waiting = result;
    if (look === "missing") {
      this.listen();
      this.settle("touch");
    } else if (look === "free") {
      this.waitForSample();
    } else {
      void look.then((granted) => {
        // stopped meanwhile
        if (this.waiting !== result) return;
        if (granted) this.waitForSample();
        else this.settle("touch");
      });
    }
    return result;
  }

  private waitForSample(): void {
    this.listen();
    this.timer = setTimeout(() => this.settle("touch"), SENSOR_WAIT_MS);
  }

  private settle(s: AimSource): void {
    clearTimeout(this.timer);
    this.answer?.(s);
    this.answer = null;
    this.waiting = null;
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    this.screenAngle = readScreenAngle();
    window.addEventListener("deviceorientation", this.onOrientation);
    window.addEventListener("devicemotion", this.onMotion);
    window.addEventListener("orientationchange", this.onScreen);
    window.addEventListener("resize", this.onScreen);
    window.screen?.orientation?.addEventListener?.("change", this.onScreen);
  }

  /** Also forgets the heading: after the next start() the first sample is heading 0 again. */
  stop(): void {
    this.settle("touch");
    if (this.listening) {
      this.listening = false;
      window.removeEventListener("deviceorientation", this.onOrientation);
      window.removeEventListener("devicemotion", this.onMotion);
      window.removeEventListener("orientationchange", this.onScreen);
      window.removeEventListener("resize", this.onScreen);
      window.screen?.orientation?.removeEventListener?.("change", this.onScreen);
    }
    this.src = "touch";
    this.touchYaw = 0;
    this.touchPitch = TOUCH_PITCH;
    this.extra = 0;
    this.step = new SideStep();
  }

  // ---------------------------------------------------------------- events
  private readonly onOrientation = (e: DeviceOrientationEvent): void => {
    // phones without the sensor send one event full of nulls
    if (!real(e.alpha) || !real(e.beta) || !real(e.gamma)) return;
    this.alpha = e.alpha;
    this.beta = e.beta;
    this.gamma = e.gamma;
    const first = this.src !== "gyro";
    this.takeSample(performance.now(), first);
    if (!first) return;
    this.gap = GAP_FIRST;
    this.heading = headingOf(this.sample);
    // the sensor woke up late: what the player already turned with the finger stays, the creatures do not jump around him
    this.extra = this.touchYaw;
    this.src = "gyro";
    this.settle("gyro");
  };

  private readonly onMotion = (e: DeviceMotionEvent): void => {
    const now = performance.now();
    // browsers stop sending the orientation while nothing changes: an old turning speed is none
    const fresh = this.src === "gyro" && now - this.sampleAt < GAP_MAX * 1000;
    this.step.feed(e, now, fresh ? this.turn : 0);
  };

  private readonly onScreen = (): void => {
    const angle = readScreenAngle();
    if (angle === this.screenAngle) return;
    this.screenAngle = angle;
    if (this.src === "gyro") this.takeSample(performance.now(), true);
  };

  /** newest angles -> `sample` and turning speed; `jump` = take it over at once instead of turning there */
  private takeSample(now: number, jump: boolean): void {
    const n = deviceQuat(this.alpha, this.beta, this.gamma, this.screenAngle, this.next);
    const p = this.sample;
    const v = this.spin;
    // q and -q are the same direction: keep the one next to the last sample
    if (n.x * p.x + n.y * p.y + n.z * p.z + n.w * p.w < 0) set(n, -n.x, -n.y, -n.z, -n.w);
    // rotation since the last sample, conj(p) * n, in the camera's axes
    const dx = p.w * n.x - p.x * n.w - p.y * n.z + p.z * n.y;
    const dy = p.w * n.y - p.y * n.w - p.z * n.x + p.x * n.z;
    const dz = p.w * n.z - p.z * n.w - p.x * n.y + p.y * n.x;
    const dw = p.w * n.w + p.x * n.x + p.y * n.y + p.z * n.z;
    const sin = Math.hypot(dx, dy, dz);
    const angle = 2 * Math.atan2(sin, dw);
    const gap = (now - this.sampleAt) / 1000;
    this.sampleAt = now;
    set(p, n.x, n.y, n.z, n.w);
    if (jump || angle > JUMP) {
      set(this.smooth, n.x, n.y, n.z, n.w);
      v.x = v.y = v.z = this.latest = this.turn = 0;
      return;
    }
    // two events in the same moment say nothing about the speed
    if (gap <= 0) return;
    const f = (sin > 1e-9 ? angle / sin : 2) / Math.max(gap, GAP_MIN);
    const k = gap > GAP_MAX ? 1 : 1 - Math.exp(-gap / SPIN_TAU);
    v.x += (dx * f - v.x) * k;
    v.y += (dy * f - v.y) * k;
    v.z += (dz * f - v.z) * k;
    this.latest = sin * f;
    if (gap < GAP_MAX) this.gap += (Math.max(gap, GAP_MIN) - this.gap) * 0.1;
    // the same speed about the world's vertical (second row of the rotation matrix), right = positive
    this.turn = -f * (2 * (n.x * n.y + n.w * n.z) * dx + (1 - 2 * (n.x * n.x + n.z * n.z)) * dy + 2 * (n.y * n.z - n.w * n.x) * dz);
  }

  // ---------------------------------------------------------------- use
  recenter(): void {
    if (this.src === "gyro") {
      const p = this.sample;
      set(this.smooth, p.x, p.y, p.z, p.w);
      this.heading = headingOf(p);
      this.extra = 0;
      this.compose();
    } else {
      this.touchYaw = 0;
      this.composeTouch();
    }
  }

  drag(dx: number, dy: number, radPerPx: number): void {
    if (this.src === "gyro") {
      this.extra += dx * radPerPx;
      return;
    }
    this.touchYaw += dx * radPerPx;
    // screen y grows downwards: finger up = look up
    this.touchPitch = clamp(this.touchPitch - dy * radPerPx, -TOUCH_PITCH_MAX, TOUCH_PITCH_MAX);
  }

  update(dt: number): void {
    if (this.src === "touch") {
      this.composeTouch();
      return;
    }
    if (dt > 0) this.follow(Math.min(dt, FRAME_MAX));
    this.compose();
  }

  takeDodge(): boolean {
    return this.step.take(performance.now());
  }

  /** one frame of `smooth` towards the newest sample */
  private follow(dt: number): void {
    const s = this.smooth;
    const p = this.sample;
    const v = this.spin;
    const speed = Math.hypot(v.x, v.y, v.z);
    const turning = Math.max(0, speed - SPIN_STILL);
    const error = 2 * Math.acos(Math.min(1, Math.abs(s.x * p.x + s.y * p.y + s.z * p.z + s.w * p.w)));
    const rate = Math.min(
      RATE_CALM + turning * RATE_SPEED + Math.max(0, error - ERROR_FREE) * RATE_ERROR,
      RATE_PER_SAMPLE / this.gap,
      RATE_MAX,
    );
    const k = 1 - Math.exp(-rate * dt);

    // Where the phone is by now: the sample is `age` old, and following at `rate` is itself (1 - k) / k frames late.
    // No new sample for a while means the phone stands still (browsers send nothing then), so the lead fades away again.
    const age = (performance.now() - this.sampleAt) / 1000;
    const trust = Math.min(1, turning / (SPIN_TURN - SPIN_STILL)) * clamp(2.5 - age / this.gap, 0, 1);
    const lead = (age + (dt * (1 - k)) / k) * trust;
    // while braking the averaged speed is still too high: with it the view would swing past the end of every quick turn
    const half = Math.min(LEAD_MAX, Math.min(speed, this.latest) * lead) / 2;
    const f = speed > 1e-6 ? Math.sin(half) / speed : 0;
    const ex = v.x * f;
    const ey = v.y * f;
    const ez = v.z * f;
    const ew = Math.cos(half);
    // target = p * e
    const tx = p.w * ex + p.x * ew + p.y * ez - p.z * ey;
    const ty = p.w * ey - p.x * ez + p.y * ew + p.z * ex;
    const tz = p.w * ez + p.x * ey - p.y * ex + p.z * ew;
    const tw = p.w * ew - p.x * ex - p.y * ey - p.z * ez;

    // normalised lerp: the same path as a slerp, and the small difference in speed does not matter with a k that adapts anyway
    const a = s.x * tx + s.y * ty + s.z * tz + s.w * tw < 0 ? -k : k;
    const x = s.x * (1 - k) + tx * a;
    const y = s.y * (1 - k) + ty * a;
    const z = s.z * (1 - k) + tz * a;
    const w = s.w * (1 - k) + tw * a;
    const n = 1 / Math.hypot(x, y, z, w);
    set(s, x * n, y * n, z * n, w * n);
  }

  /** q = turn about the vertical * smooth */
  private compose(): void {
    const s = this.smooth;
    const half = (this.heading - this.extra) / 2;
    const sin = Math.sin(half);
    const cos = Math.cos(half);
    this.show(cos * s.x + sin * s.z, cos * s.y + sin * s.w, cos * s.z - sin * s.x, cos * s.w - sin * s.y);
  }

  private composeTouch(): void {
    const sy = Math.sin(-this.touchYaw / 2);
    const cy = Math.cos(-this.touchYaw / 2);
    const sx = Math.sin(this.touchPitch / 2);
    const cx = Math.cos(this.touchPitch / 2);
    this.show(cy * sx, sy * cx, -sy * sx, cy * cx);
  }

  private show(x: number, y: number, z: number, w: number): void {
    set(this.q, x, y, z, w);
    this.pitchNow = Math.asin(clamp(2 * (w * x - y * z), -1, 1));
    this.yawNow = Math.atan2(-2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
  }
}
