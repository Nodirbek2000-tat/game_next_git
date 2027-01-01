import { Euler, Quaternion, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Aim, deviceQuat } from "./aim";
import type { Quat, Vec3 } from "./config";

const RAD = Math.PI / 180;
type Row = [number, number, number];
/** how the phone is held = screen angle: upright, landscape with its top to the left, landscape with its top to the right */
type Hold = 0 | 90 | 270;
const HOLDS: Hold[] = [0, 90, 270];

/**
 * What the sensor says when a phone held like this looks at yaw (right +) / pitch (up +), degrees. Built from the axes of the phone in
 * the sensor's world (east, north, up), so it checks the formula of aim.ts instead of repeating it.
 */
function held(yaw: number, pitch: number, hold: Hold): Row {
  const sy = Math.sin(yaw * RAD);
  const cy = Math.cos(yaw * RAD);
  const sp = Math.sin(pitch * RAD);
  const cp = Math.cos(pitch * RAD);
  const view: Row = [sy * cp, cy * cp, sp];
  const up: Row = [-sy * sp, -cy * sp, cp];
  const right: Row = [cy, -sy, 0];
  const neg = (v: Row): Row => [-v[0], -v[1], -v[2]];
  // x = right edge of the phone, y = its top, z = out of the screen (to the player)
  const x = hold === 0 ? right : hold === 90 ? up : neg(up);
  const y = hold === 0 ? up : hold === 90 ? neg(right) : right;
  const z = neg(view);
  let b = Math.asin(Math.min(1, Math.max(-1, y[2]))) / RAD;
  // exactly upright alpha and gamma are the same turn: all of it is alpha
  if (Math.abs(b) > 89.999) return [(Math.atan2(x[1], x[0]) / RAD + 360) % 360, b, 0];
  let a = Math.atan2(-y[0], y[1]) / RAD;
  let g = Math.atan2(-x[2], z[2]) / RAD;
  // browsers keep gamma in -90..90 and turn the other two over
  if (Math.abs(g) > 90) {
    a += 180;
    b = 180 - b;
    g += g > 0 ? -180 : 180;
  }
  return [((a % 360) + 360) % 360, b > 180 ? b - 360 : b, g];
}

const rightOf = (q: Readonly<Quat>): Vector3 => new Vector3(1, 0, 0).applyQuaternion(three(q));
const three = (q: Readonly<Quat>): Quaternion => new Quaternion(q.x, q.y, q.z, q.w);
const viewOf = (q: Readonly<Quat>): Vector3 => new Vector3(0, 0, -1).applyQuaternion(three(q));
const upOf = (q: Readonly<Quat>): Vector3 => new Vector3(0, 1, 0).applyQuaternion(three(q));
const quat = (a: Row, hold: number): Quat => deviceQuat(a[0], a[1], a[2], hold, { x: 0, y: 0, z: 0, w: 1 });
const deg = (rad: number): number => rad / RAD;
/** difference of two headings in degrees, -180..180 */
const diff = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;

describe("deviceQuat", () => {
  it("knows the plain W3C angles", () => {
    expect(viewOf(quat([0, 90, 0], 0)).z).toBeCloseTo(-1);
    // flat on a table, screen up: the rear camera sees the table, the top of the screen points north
    expect(viewOf(quat([0, 0, 0], 0)).y).toBeCloseTo(-1);
    expect(upOf(quat([0, 0, 0], 0)).z).toBeCloseTo(-1);
    expect(viewOf(quat([0, 180, 0], 0)).y).toBeCloseTo(1);
    // landscape, top to the left: the right edge is up, so the phone is rolled by -90
    expect(viewOf(quat([0, 0, -90], 90)).x).toBeCloseTo(1);
    expect(upOf(quat([0, 0, -90], 90)).y).toBeCloseTo(1);
  });

  it.each(HOLDS)("screen angle %i: yaw and pitch of every direction, the world's up stays up in the picture", (hold) => {
    for (let yaw = -175; yaw <= 180; yaw += 35) {
      for (const pitch of [-89, -60, -20, 0, 15, 50, 89]) {
        const q = quat(held(yaw, pitch, hold), hold);
        const want = new Vector3(0, 0, -1).applyEuler(new Euler(pitch * RAD, -yaw * RAD, 0, "YXZ"));
        expect(viewOf(q).distanceTo(want)).toBeLessThan(1e-6);
        // the right side of the picture is level
        expect(rightOf(q).y).toBeCloseTo(0);
        expect(upOf(q).y).toBeGreaterThan(0);
      }
    }
  });

  it("is the DeviceOrientationControls formula", () => {
    for (let i = 0; i < 200; i++) {
      const [a, b, g] = [(i * 47) % 360, ((i * 31) % 360) - 180, ((i * 17) % 180) - 90];
      const angle = [0, 90, 180, 270, -90][i % 5];
      const want = new Quaternion()
        .setFromEuler(new Euler(b * RAD, a * RAD, -g * RAD, "YXZ"))
        .multiply(new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2))
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -angle * RAD));
      expect(Math.abs(three(quat([a, b, g], angle)).dot(want))).toBeCloseTo(1, 9);
    }
  });
});

const fakeScreen = () => Object.assign(new EventTarget(), { angle: 90 });
let screenOrientation = fakeScreen();
let aim: Aim;

const orient = (a: Row | [null, null, null]): void => {
  window.dispatchEvent(Object.assign(new Event("deviceorientation"), { alpha: a[0], beta: a[1], gamma: a[2] }));
};
const look = (yaw: number, pitch = 0, hold: Hold = 90): void => orient(held(yaw, pitch, hold));
const setSensors = (orientation: unknown, motion: unknown = orientation): void => {
  vi.stubGlobal("DeviceOrientationEvent", orientation);
  vi.stubGlobal("DeviceMotionEvent", motion);
};
const android = (): void => setSensors(class {}); // the classes exist and nothing has to be asked

beforeEach(() => {
  vi.useFakeTimers();
  screenOrientation = fakeScreen();
  Object.defineProperty(window.screen, "orientation", { value: screenOrientation, configurable: true });
  aim = new Aim();
});
afterEach(() => {
  aim.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(window.screen, "orientation");
});

/** degrees */
const expectView = (yaw: number, pitch: number, digits = 2): void => {
  expect(deg(aim.yaw)).toBeCloseTo(yaw, digits);
  expect(deg(aim.pitch)).toBeCloseTo(pitch, digits);
};
const drag = (dx: number, dy: number, radPerPx: number): void => {
  aim.drag(dx, dy, radPerPx);
  aim.update(0.016);
};

/** how people turn: 0..1 */
const ease = (s: number): number => s * s * s * (10 - 15 * s + 6 * s * s);

/** the first sample of play(), s: heading 0 is the direction of this moment */
const FIRST = 0.003;
/** moves the phone along `path` (seconds -> yaw in degrees) and returns what is on the screen after every frame, degrees */
function play(path: (t: number) => number, seconds: number, hz: number, fps: number, pitch = -10): { t: number; yaw: number }[] {
  const out: { t: number; yaw: number }[] = [];
  const t0 = performance.now();
  const until = (t: number): unknown => vi.advanceTimersByTime(t0 + t * 1000 - performance.now());
  let next = FIRST;
  for (let f = 1; f <= seconds * fps; f++) {
    for (; next <= f / fps; next += 1 / hz) {
      until(next);
      // browsers round to 0.1 degrees
      orient(held(path(next), pitch, 90).map((v) => Math.round(v * 10) / 10) as Row);
    }
    until(f / fps);
    aim.update(1 / fps);
    out.push({ t: f / fps, yaw: deg(aim.yaw) });
  }
  return out;
}

describe("Aim.start", () => {
  it("finds the gyroscope and ignores the events full of nulls", async () => {
    android();
    const p = aim.start();
    orient([null, null, null]);
    window.dispatchEvent(new Event("deviceorientation"));
    expect(aim.source).toBe("touch");
    look(0);
    await expect(p).resolves.toBe("gyro");
  });

  it("is touch without a real event within a second, gyro when one comes later", async () => {
    android();
    const done = vi.fn();
    void aim.start().then(done);
    await vi.advanceTimersByTimeAsync(900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toHaveBeenCalledWith("touch");
    // he turned with the finger meanwhile: that stays
    drag(100, 0, RAD);
    look(70, 20);
    aim.update(0.016);
    expect(aim.source).toBe("gyro");
    expectView(100, 20);
  });

  it("works without the sensor classes", async () => {
    setSensors(undefined);
    await expect(aim.start()).resolves.toBe("touch");
  });

  it("iOS: asks for both permissions inside the tap, then listens", async () => {
    const ask = vi.fn(() => Promise.resolve("granted"));
    // refusing this one does not matter for the view
    const askMotion = vi.fn(() => Promise.reject(new Error("NotAllowedError")));
    setSensors({ requestPermission: ask }, { requestPermission: askMotion });
    const p = aim.start();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(askMotion).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5);
    look(10);
    await expect(p).resolves.toBe("gyro");
  });
  it("iOS: denied, rejected or throwing = touch, without waiting", async () => {
    const ask = vi.fn<() => Promise<string>>().mockResolvedValueOnce("denied").mockRejectedValueOnce(new Error("NotAllowedError"));
    ask.mockImplementation(() => {
      throw new Error("no");
    });
    setSensors({ requestPermission: ask }, {});
    for (let i = 0; i < 3; i++) await expect(aim.start()).resolves.toBe("touch");
    expect(ask).toHaveBeenCalledTimes(3);
    look(10);
    expect(aim.source).toBe("touch");
  });

  it("adds its listeners once and removes all of them", async () => {
    android();
    const spies = [window, screenOrientation].map((t) => [vi.spyOn(t, "addEventListener"), vi.spyOn(t, "removeEventListener")]);
    const types = (i: 0 | 1): string => spies.flatMap((s) => s[i].mock.calls.map((c) => c[0])).sort().join(" ");
    const all = "change devicemotion deviceorientation orientationchange resize";
    const first = aim.start();
    expect(aim.start()).toBe(first);
    await vi.advanceTimersByTimeAsync(1100);
    const again = aim.start();
    look(0);
    await expect(again).resolves.toBe("gyro");
    await expect(aim.start()).resolves.toBe("gyro");
    expect(types(0)).toBe(all);
    aim.stop();
    expect(types(1)).toBe(all);
    for (const [add, remove] of spies) expect(remove.mock.calls.map((c) => c[1])).toEqual(add.mock.calls.map((c) => c[1]));
    look(50);
    aim.update(0.016);
    expect(aim.source).toBe("touch");
    expect(aim.yaw).toBeCloseTo(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stop() while it still waits answers touch, also when the permission comes afterwards", async () => {
    setSensors({ requestPermission: () => Promise.resolve("granted") });
    const p = aim.start();
    aim.stop();
    await expect(p).resolves.toBe("touch");
    await vi.advanceTimersByTimeAsync(5);
    look(10);
    expect(aim.source).toBe("touch");
  });
});

describe("Aim with a gyroscope", () => {
  beforeEach(() => {
    android();
    void aim.start();
  });

  it("the first sample is heading 0 by its yaw only", () => {
    look(130, -35);
    aim.update(0.016);
    expectView(0, -35);
    expect(rightOf(aim.q).y).toBeCloseTo(0);
  });

  it("turning right makes yaw grow (alpha falls), yaw and pitch describe q", () => {
    expect(diff(held(20, 0, 90)[0], held(0, 0, 90)[0])).toBeCloseTo(-20);
    play((t) => Math.min(100, t * 100), 1.5, 60, 60, 25);
    expectView(100, 25, 0);
    const c = Math.cos(aim.pitch);
    const f = new Vector3(Math.sin(aim.yaw) * c, Math.sin(aim.pitch), -Math.cos(aim.yaw) * c);
    expect(viewOf(aim.q).distanceTo(f)).toBeLessThan(1e-6);
  });

  it("recenter() makes the direction of now heading 0 at once", () => {
    play((t) => t * 60, 1, 60, 60, -20);
    expect(deg(aim.yaw)).toBeGreaterThan(50);
    aim.drag(50, 0, 0.01);
    aim.recenter();
    aim.update(0);
    expect(aim.yaw).toBeCloseTo(0);
    expect(deg(aim.pitch)).toBeCloseTo(-20, 0);
    // the phone points at the floor: the top of the picture is ahead
    look(135, -90);
    aim.recenter();
    look(135, -40);
    aim.update(0.1);
    expect(deg(aim.yaw)).toBeCloseTo(0);
  });

  it("a finger only adds a turn", () => {
    look(0, -10);
    drag(40, 300, RAD);
    expectView(40, -10);
  });

  it("a trembling hand leaves the crosshair calm", () => {
    let seed = 5;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const noise = (): number => (random() + random() + random() - 1.5) * 0.6;
    const raw: number[] = [];
    const shown = play(() => raw[raw.push(noise()) - 1], 4, 60, 60).slice(60);
    const yaws = shown.map((s) => s.yaw);
    const range = (v: number[]): number => Math.max(...v) - Math.min(...v);
    const shake = (v: number[]): number => v.reduce((sum, a, i) => sum + Math.abs(a - v[Math.max(0, i - 1)]), 0) / v.length;
    expect(range(yaws)).toBeLessThan(range(raw) * 0.5);
    expect(shake(yaws)).toBeLessThan(shake(raw) * 0.25);
  });

  const rates = [60, 30, 15].map((hz) => [hz, 60]).concat([[60, 30]]);
  it.each(rates)("a fast turn has no lag: %i samples, %i frames a second", (hz, fps) => {
    const speed = 150;
    const frames = play((t) => t * speed, 1.6, hz, fps);
    // less than one frame of 60 behind, and even: no jumps from sample to sample
    for (const { t, yaw } of frames.slice(Math.round(fps * 0.6))) {
      expect(Math.abs(diff(yaw, (t - FIRST) * speed))).toBeLessThan(speed / 60);
    }
  });

  it.each([60, 30])("a quick turn of 90 degrees does not swing past its end (%i samples a second)", (hz) => {
    const frames = play((t) => 90 * ease(Math.min(1, Math.max(0, (t - 0.3) / 0.5))), 1.5, hz, 60);
    expect(Math.max(...frames.map((f) => f.yaw))).toBeLessThan(93);
    expect(frames[frames.length - 1].yaw).toBeCloseTo(90, 0);
  });

  it("is the same at every frame rate", () => {
    const ends = [30, 60, 120].map((fps) => {
      aim.stop();
      void aim.start();
      return play((t) => 40 * Math.sin(t * 3), 1, 60, fps)[fps - 1].yaw;
    });
    expect(Math.abs(ends[0] - ends[1])).toBeLessThan(0.6);
    expect(Math.abs(ends[2] - ends[1])).toBeLessThan(0.6);
  });

  it("goes round several times without a jump", () => {
    const frames = play((t) => t * 200, 5, 60, 60);
    for (let i = 1; i < frames.length; i++) expect(Math.abs(diff(frames[i].yaw, frames[i - 1].yaw))).toBeLessThan(7);
  });

  it("stands still when the events stop (browsers send nothing without a change)", () => {
    play((t) => t * 90, 0.5, 60, 60);
    const last = deg(aim.yaw);
    vi.advanceTimersByTime(300);
    for (let i = 0; i < 60; i++) aim.update(0.016);
    expect(Math.abs(deg(aim.yaw) - last)).toBeLessThan(2);
  });

  it("takes a jump of the sensor over at once", () => {
    play(() => 0, 0.5, 60, 60);
    look(100, -10);
    aim.update(0.001);
    expect(deg(aim.yaw)).toBeCloseTo(100, 0);
  });

  it("the screen rotates: same direction, the picture upright again at once", () => {
    look(0, -10, 90);
    look(5, -10, 90);
    // the phone is turned over; nobody tells the new angle yet
    look(5, -10, 270);
    aim.update(0.016);
    expect(upOf(aim.q).y).toBeLessThan(0);
    screenOrientation.angle = 270;
    screenOrientation.dispatchEvent(new Event("change"));
    aim.update(0.001);
    expect(upOf(aim.q).y).toBeGreaterThan(0.9);
    expectView(5, -10);
  });

  it("old iPhones: window.orientation is read instead", () => {
    aim.stop();
    Reflect.deleteProperty(window.screen, "orientation");
    vi.stubGlobal("orientation", 90);
    void aim.start();
    look(0, 0, 90);
    vi.stubGlobal("orientation", -90);
    look(0, 0, 270);
    window.dispatchEvent(new Event("orientationchange"));
    aim.update(0.001);
    expect(upOf(aim.q).y).toBeCloseTo(1);
  });
});

describe("Aim with the finger", () => {
  it("starts level and slightly lowered; finger right = look right, finger up = look up, no roll", () => {
    expectView(0, -4);
    drag(50, -20, RAD);
    expectView(50, 16);
    expect(rightOf(aim.q).y).toBeCloseTo(0);
  });

  it("stops at 80 degrees up and down and turns without an end", () => {
    drag(0, -9999, RAD);
    expectView(0, 80);
    drag(720 + 200, 9999, RAD);
    expectView(-160, -80);
    aim.recenter();
    expectView(0, -80);
  });
});

describe("dodge", () => {
  const G = 9.81;
  const send = (acceleration: Vec3 | null, accelerationIncludingGravity: Partial<Record<keyof Vec3, number | null>>): void => {
    window.dispatchEvent(Object.assign(new Event("devicemotion"), { acceleration, accelerationIncludingGravity }));
  };
  /** landscape, top to the left: up = x, so gravity reads +x, the right side of the picture is -y, towards the player +z */
  const move = (side: number, back = 0, up = 0, plain = true, sign = 1): void => {
    const a = { x: sign * up, y: sign * -side, z: sign * back };
    send(plain ? a : null, { x: a.x + sign * G, y: a.y, z: a.z });
  };
  /** `acc` is asked once per sample: seconds -> sideways acceleration */
  const run = (seconds: number, acc: (t: number) => number, plain = true, sign = 1, hz = 60): void => {
    for (let i = 0; i < seconds * hz; i++) {
      vi.advanceTimersByTime(1000 / hz);
      move(acc(i / hz), 0, 0, plain, sign);
    }
  };
  beforeEach(() => {
    android();
    void aim.start();
    run(0.5, () => 0);
  });

  it.each([
    ["Android, right", 5, true, 1, 60],
    ["Android, left", -5, true, 1, 60],
    ["a slow sensor", 5, true, 1, 20],
    ["iPhone (opposite signs)", 5, true, -1, 60],
    ["only the acceleration with gravity", 5, false, 1, 60],
    ["only that one, opposite sign", -5, false, -1, 60],
  ])("a step aside: %s", (_name, acc, plain, sign, hz) => {
    aim.stop();
    void aim.start();
    run(0.5, () => 0, plain, sign, hz);
    run(0.2, () => acc, plain, sign, hz);
    expect(aim.takeDodge()).toBe(true);
    expect(aim.takeDodge()).toBe(false);
  });

  it("not: a weak or short push, forwards, up, the vibration motor", () => {
    run(0.5, () => 2.8);
    run(0.04, () => 15);
    expect(aim.takeDodge()).toBe(false);
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(16);
      move(0, 9, 6);
    }
    expect(aim.takeDodge()).toBe(false);
    // the vibration motor
    run(0.5, (t) => (Math.round(t * 60) % 2 ? 11 : -11));
    run(0.5, (t) => 12 * Math.sin(t * 2 * Math.PI * 187));
    expect(aim.takeDodge()).toBe(false);
  });

  it("one dodge per step: pause 0.7 s, forgotten after 0.35 s", () => {
    run(0.1, () => 5);
    expect(aim.takeDodge()).toBe(true);
    run(0.15, () => -6);
    expect(aim.takeDodge()).toBe(false);
    run(0.6, () => 0);
    run(0.1, () => -6);
    expect(aim.takeDodge()).toBe(true);
    run(0.8, () => 0);
    run(0.1, () => 6);
    vi.advanceTimersByTime(400);
    expect(aim.takeDodge()).toBe(false);
  });

  it("not: looking straight up (there is no sideways), events without numbers", () => {
    for (let i = 0; i < 90; i++) {
      vi.advanceTimersByTime(16);
      send({ x: 6, y: 6, z: 0 }, { x: 6, y: 6, z: -G });
    }
    send(null, { x: null, y: null, z: null });
    window.dispatchEvent(new Event("devicemotion"));
    expect(aim.takeDodge()).toBe(false);
  });

  /** the phone on an arm around the turning player: the whole movement, both sensors */
  const swing = (angle: number, seconds: number, arm: number): boolean => {
    for (let i = 0; i < (seconds + 0.4) * 60; i++) {
      vi.advanceTimersByTime(1000 / 60);
      const s = Math.min(1, i / 60 / seconds);
      const omega = ((angle * RAD) / seconds) * 30 * s * s * (1 - s) * (1 - s);
      const alpha = ((angle * RAD) / seconds ** 2) * (60 * s - 180 * s * s + 120 * s * s * s);
      move(alpha * arm, omega * omega * arm);
      look(angle * ease(s), -5);
      if (aim.takeDodge()) return true;
    }
    return false;
  };
  it("turning quickly is not a dodge, although the phone flies sideways on the arm", () => {
    look(0, -5);
    for (const arm of [0.35, 0.5, 0.6]) {
      for (const seconds of [0.3, 0.45, 0.7, 1]) {
        for (const angle of [45, 90, -150]) expect(swing(angle, seconds, arm), `${angle} deg, ${seconds} s, ${arm} m`).toBe(false);
      }
    }
  });

  it("a real step while aiming is one, also with a small turn in it", () => {
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(1000 / 60);
      move(6);
      look(i * 0.5, -5);
    }
    expect(aim.takeDodge()).toBe(true);
  });
});
