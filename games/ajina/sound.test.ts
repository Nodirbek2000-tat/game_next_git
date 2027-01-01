import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MONSTER, WEAPON, type AimView, type Mode, type Monster, type Player, type SimEvent, type SimEventType } from "./config";
import { Sound } from "./sound";

// A Web Audio double: counts nodes, runs a clock, fires "ended", and throws where a real browser throws (NaN, a ramp to 0).

class FakeParam {
  constructor(public value = 0) {}
  setValueAtTime(v: number, t: number) {
    if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0) throw new TypeError("non-finite AudioParam value");
    this.value = v;
  }
  setTargetAtTime = this.setValueAtTime;
  linearRampToValueAtTime = this.setValueAtTime;
  exponentialRampToValueAtTime(v: number, t: number) {
    if (v === 0) throw new RangeError("exponential ramp to 0");
    this.setValueAtTime(v, t);
  }
  cancelScheduledValues() {}
}

class FakeNode {
  to: FakeNode | FakeParam | null = null;
  gain = new FakeParam(1);
  frequency = new FakeParam();
  Q = new FakeParam();
  detune = new FakeParam();
  constructor(readonly ctx: FakeContext, readonly kind: string) {
    ctx.created++;
    ctx.alive.add(this);
  }
  connect<T extends FakeNode | FakeParam>(n: T): T {
    this.to = n;
    return n;
  }
  disconnect() {
    if (this.ctx.alive.delete(this)) this.ctx.disconnected++;
  }
}
class FakeComp extends FakeNode {
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
}
class FakeStereo extends FakeNode {
  pan = new FakeParam();
}
class FakePanner extends FakeNode {
  x = 0;
  z = 0;
  panningModel = "";
  setPosition = (x: number, _y: number, z: number) => void Object.assign(this, { x, z });
}
class FakeSource extends FakeNode {
  playbackRate = new FakeParam(1);
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended: ((e: { target: FakeSource }) => void) | null = null;
  startedAt = -1;
  offset = 0;
  duration = Infinity;
  stopAt = Infinity;
  over = false;
  start(when = 0, offset = 0, duration = Infinity) {
    this.startedAt = when;
    this.offset = offset;
    this.duration = duration;
    this.ctx.sources.push(this);
  }
  stop(when = 0) {
    this.stopAt = Math.max(when, this.ctx.currentTime);
    this.ctx.stopped++;
  }
  get endsAt() {
    return Math.min(this.stopAt, this.loop ? Infinity : this.startedAt + this.duration / this.playbackRate.value);
  }
}

class FakeContext {
  state = "suspended";
  currentTime = 0;
  destination = {} as FakeNode;
  created = 0;
  stopped = 0;
  disconnected = 0;
  resumes = 0;
  alive = new Set<FakeNode>();
  sources: FakeSource[] = [];
  createGain = () => new FakeNode(this, "gain");
  createBiquadFilter = () => new FakeNode(this, "filter");
  createDynamicsCompressor = () => new FakeComp(this, "comp");
  createWaveShaper = () => new FakeNode(this, "shaper");
  createOscillator = () => new FakeSource(this, "osc");
  createStereoPanner? = () => new FakeStereo(this, "stereo");
  createPanner = () => new FakePanner(this, "panner");
  createBufferSource = () => new FakeSource(this, "source");
  createBuffer = (_ch: number, length: number) => ({ length, getChannelData: () => new Float32Array(length) });
  resume = async () => {
    this.resumes++;
    this.state = "running";
  };
  suspend = async () => void (this.state = "suspended");
  close = async () => void (this.state = "closed");
  advance(dt: number) {
    if (this.state !== "running") return;
    this.currentTime += dt;
    for (const s of this.sources) {
      if (s.over || s.endsAt > this.currentTime) continue;
      s.over = true;
      s.onended?.({ target: s });
    }
    this.sources = this.sources.filter((s) => !s.over);
  }
}

let ctx: FakeContext;
let contexts = 0;
let offline: FakeOffline[] = [];
/** called with `new`: the object it returns is what the caller gets */
function FakeLive(): FakeContext {
  contexts++;
  return (ctx = new FakeContext());
}
class FakeOffline extends FakeContext {
  oncomplete: ((e: { renderedBuffer: object }) => void) | null = null;
  constructor(readonly channels: number, readonly length: number) {
    super();
    offline.push(this);
  }
  startRendering = async () => queueMicrotask(() => this.oncomplete?.({ renderedBuffer: {} }));
}

const monster = (id: number): Monster => ({
  id, state: "free", t: 0, az: 0, dist: 4, y: 0, ceiling: false, portalAz: 0, portalDist: 4, hp: 100, hpMax: 100, speed: 0.6, scale: 1, walked: 0, flash: 0, lean: 0,
});
const player = (): Player => ({
  hp: 100, hpMax: 100, ammo: 24, clip: 24, reload: -1, dodge: 1, score: 0, combo: 0, bestCombo: 0, kills: 0, headshots: 0, shots: 0, hits: 0, wave: 1, time: 0, over: false,
});
const world = (mode: Mode = "tun") => ({ mode, monsters: [0, 1, 2, 3].map(monster), player: player() });
const ev = (type: SimEventType, o: Partial<SimEvent> = {}): SimEvent => ({ type, id: 0, x: 0, y: 0, z: -4, value: 0, head: false, ...o });
const look = (yaw: number): AimView => ({ q: { x: 0, y: 0, z: 0, w: 1 }, yaw, pitch: 0, source: "gyro" });

const ALL: SimEventType[] = ["shot", "hit", "kill", "portal", "emerge", "land", "step", "growl", "windup", "strike", "dodge", "reload", "reloaded", "empty", "wave", "over"];
const FRAME = 1 / 60;
const HEART = 0.36; // its length: how the tests recognise a heartbeat

async function ready(): Promise<Sound> {
  const s = new Sound();
  s.unlock();
  await vi.runAllTimersAsync();
  return s;
}
/** the chain source -> filter -> gain -> pan of the creature's sound started last (not the drone, not the heart) */
function lastChain() {
  const src = ctx.sources.filter((x) => (x.to as FakeNode)?.kind === "filter").at(-1)!;
  const low = src.to as FakeNode;
  const gain = low.to as FakeNode;
  return { src, low, gain, pan: gain.to as FakeStereo };
}
function at(s: Sound, sim: ReturnType<typeof world>, az: number, dist: number, yaw = 0, type: SimEventType = "growl") {
  Object.assign(sim.monsters[0], { state: type === "windup" ? "windup" : "walk", az, dist });
  s.onEvent(ev(type), sim);
  const c = lastChain();
  ctx.advance(FRAME);
  s.update(sim, look(yaw), FRAME);
  return { pan: c.pan.pan.value, gain: c.gain.gain.value, cut: c.low.frequency.value };
}

beforeEach(() => {
  vi.useFakeTimers();
  contexts = 0;
  offline = [];
  vi.stubGlobal("AudioContext", FakeLive);
  vi.stubGlobal("OfflineAudioContext", FakeOffline);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sounds in space", () => {
  it("is heard from the side the creature is on, also after the player turned", async () => {
    const s = await ready();
    const sim = world("kunduz");
    expect(at(s, sim, 1, 3).pan).toBeGreaterThan(0.5);
    expect(at(s, sim, -1, 3).pan).toBeLessThan(-0.5);
    expect(at(s, sim, 1, 3, 1).pan).toBeCloseTo(0, 5); // turned to face it
    expect(at(s, sim, 1, 3, 2).pan).toBeLessThan(-0.5); // turned past it
    expect(at(s, sim, 3.1, 3, -3.1).pan).toBeLessThan(0); // across the +-180 degree seam: 5 degrees to the left
  });

  it("follows the creature while the sound plays", async () => {
    const s = await ready();
    const sim = world("kunduz");
    at(s, sim, 1, 4);
    const c = lastChain();
    const far = c.gain.gain.value;
    Object.assign(sim.monsters[0], { az: -1, dist: 1.3 });
    ctx.advance(FRAME);
    s.update(sim, look(0), FRAME);
    expect(c.pan.pan.value).toBeLessThan(-0.5);
    expect(c.gain.gain.value).toBeGreaterThan(far);
  });

  it("is darker and quieter behind the player", async () => {
    const s = await ready();
    const sim = world("kunduz");
    const front = at(s, sim, 0, 3);
    const side = at(s, sim, (95 * Math.PI) / 180, 3);
    const back = at(s, sim, Math.PI, 3);
    expect(side.cut).toBeCloseTo(front.cut, 0);
    expect(back.cut).toBeLessThan(front.cut * 0.3);
    expect(back.gain).toBeLessThan(front.gain);
    expect(back.gain).toBeGreaterThan(front.gain * 0.5); // still clearly heard: that is what warns the player
  });

  it("gets louder with every step nearer", async () => {
    const s = await ready();
    const sim = world("kunduz");
    const g = [5, 3.5, 2, MONSTER.reach].map((d) => at(s, sim, 0, d, 0, "step").gain);
    expect(g).toEqual([...g].sort((a, b) => a - b));
    expect(g[0]).toBeLessThan(0.35);
    expect(g[3]).toBeCloseTo(1, 5);
  });

  it("places an event of an unknown creature by its coordinates, and a portal where it opened", async () => {
    const s = await ready();
    const sim = world("kunduz");
    s.onEvent(ev("growl", { id: 99, x: 3, z: 0 }), sim);
    expect(lastChain().pan.pan.value).toBeGreaterThan(0.9);
    Object.assign(sim.monsters[1], { state: "portal", az: 1, portalAz: -1 });
    s.onEvent(ev("portal", { id: 1 }), sim);
    expect(lastChain().pan.pan.value).toBeLessThan(-0.5);
  });

  it("uses a cheap PannerNode where StereoPanner is missing", async () => {
    vi.stubGlobal("AudioContext", function () {
      delete FakeLive().createStereoPanner;
      return ctx;
    });
    const s = await ready();
    const sim = world("kunduz");
    Object.assign(sim.monsters[0], { state: "walk", az: 1 });
    s.onEvent(ev("growl"), sim);
    const pan = lastChain().pan as FakeNode as FakePanner;
    expect(pan.panningModel).toBe("equalpower");
    expect(pan.x).toBeGreaterThan(0.5);
    expect(pan.z).toBeLessThan(0);
  });
});

describe("events", () => {
  it("accepts every event type and answers each with a sound", async () => {
    const s = await ready();
    for (const type of ALL) {
      const sim = world();
      sim.monsters[0].state = "walk";
      const before = ctx.created;
      s.onEvent(ev(type, { value: 1 }), sim);
      expect(ctx.created, type).toBeGreaterThan(before);
      ctx.advance(5);
    }
  });

  it("makes the reload sound as long as the reload", async () => {
    const s = await ready();
    for (const value of [WEAPON.reload, 2]) {
      s.onEvent(ev("reload", { value }), world());
      const src = ctx.sources[ctx.sources.length - 1];
      expect(src.endsAt - ctx.currentTime).toBeCloseTo(value, 3);
      ctx.advance(3);
    }
  });

  it("never plays the same take twice in a row, and never at exactly the same speed", async () => {
    const s = await ready();
    let last = -1;
    const rates = new Set<number>();
    for (let i = 0; i < 40; i++) {
      s.onEvent(ev("shot"), world());
      const src = ctx.sources[ctx.sources.length - 1];
      expect(src.offset).not.toBe(last);
      last = src.offset;
      rates.add(src.playbackRate.value);
      ctx.advance(1 / WEAPON.rate);
    }
    expect(rates.size).toBeGreaterThan(30);
  });

  it("stops the warning at once when the creature is shot back", async () => {
    const s = await ready();
    const sim = world("kunduz");
    at(s, sim, 0, 1.3, 0, "windup");
    const c = lastChain();
    expect(ctx.stopped).toBe(0);
    sim.monsters[0].state = "stagger";
    ctx.advance(FRAME);
    s.update(sim, look(0), FRAME);
    expect(c.gain.gain.value).toBe(0);
    expect(c.src.stopAt).toBeLessThan(ctx.currentTime + 0.2);
    expect(ctx.stopped).toBe(1);
  });

  it("gives a channel to the more important sound only", async () => {
    const s = await ready();
    const sim = world("kunduz");
    sim.monsters[0].state = "windup";
    for (let i = 0; i < 8; i++) s.onEvent(ev("strike"), sim);
    const n = ctx.sources.length;
    s.onEvent(ev("step"), sim);
    expect(ctx.sources.length).toBe(n); // all 8 channels busy with blows: the step is left out
    s.onEvent(ev("windup"), sim);
    expect(ctx.sources.length).toBe(n + 1);
  });
});

describe("cost", () => {
  it("leaks nothing after 500 shots", async () => {
    const s = await ready();
    const sim = world();
    for (let i = 0; i < 500; i++) {
      s.onEvent(ev("shot"), sim);
      s.onEvent(ev("hit", { head: i % 5 === 0 }), sim);
      ctx.advance(1 / WEAPON.rate);
      expect(ctx.alive.size).toBeLessThanOrEqual(42);
    }
    ctx.advance(5);
    expect([...ctx.alive].filter((n) => n.kind === "source").length).toBe(0);
    expect(ctx.created - ctx.disconnected).toBe(ctx.alive.size);
  });

  it("stays small in a long fight, and dispose() leaves nothing behind", async () => {
    const s = await ready();
    const sim = world();
    let worst = 0;
    for (let f = 0; f < 60 * 120; f++) {
      sim.monsters.forEach((m, i) => Object.assign(m, { state: "walk", az: i + f * 0.01, dist: 1.3 + ((f / 200 + i) % 3) }));
      if (f % 8 === 0) s.onEvent(ev("shot"), sim);
      if (f % 11 === 0) s.onEvent(ev(ALL[(f / 11) % ALL.length], { id: f % 4, value: 1.25 }), sim);
      if (f % 13 === 0) s.onEvent(ev("step", { id: f % 4 }), sim);
      sim.player.hp = 100 - (f % 100);
      s.update(sim, look(f * 0.02), FRAME);
      ctx.advance(FRAME);
      worst = Math.max(worst, ctx.alive.size);
    }
    expect(worst).toBeLessThanOrEqual(42);
    expect([...ctx.alive].filter((n) => n.kind === "stereo").length).toBeLessThanOrEqual(8);
    s.dispose();
    ctx.state = "running"; // let the sources that were just being replaced report their end
    ctx.advance(5);
    expect(ctx.alive.size).toBe(0);
  });

  it("synthesises everything in a few offline contexts of one channel", async () => {
    await ready();
    expect(offline.length).toBeLessThanOrEqual(8);
    expect(offline.every((c) => c.channels === 1)).toBe(true);
    expect(offline.reduce((n, c) => n + c.length, 0) * 4).toBeLessThan(7e6); // bytes
  });
});

describe("atmosphere", () => {
  function beats(s: Sound, sim: ReturnType<typeof world>, seconds: number): number {
    let n = 0;
    for (let t = 0; t < seconds; t += FRAME) {
      const before = ctx.sources.length;
      s.update(sim, look(0), FRAME);
      if (ctx.sources.length > before) n += ctx.sources.slice(before).filter((x) => x.duration === HEART).length;
      ctx.advance(FRAME);
    }
    return n;
  }

  it("starts one drone with the first update, louder in the dark", async () => {
    for (const mode of ["tun", "kunduz"] as const) {
      const s = await ready();
      expect(ctx.sources.length).toBe(0);
      const sim = world(mode);
      for (let i = 0; i < 30; i++) s.update(sim, look(0), FRAME);
      const loops = ctx.sources.filter((x) => x.loop);
      expect(loops.length).toBe(1);
      expect(loops[0].loopEnd - loops[0].loopStart).toBeCloseTo(8, 6);
      expect((loops[0].to as FakeNode).gain.value).toBe(mode === "tun" ? 1 : 0.3);
      s.dispose();
    }
  });

  it("beats faster with low hp or a creature near by", async () => {
    const [calmWorld, hurt, near] = [world(), world(), world()];
    hurt.player.hp = 10;
    Object.assign(near.monsters[2], { state: "walk", dist: 1.4 });
    const calm = beats(await ready(), calmWorld, 20);
    expect(calm).toBeGreaterThan(12);
    expect(beats(await ready(), hurt, 20)).toBeGreaterThan(calm * 1.7);
    expect(beats(await ready(), near, 20)).toBeGreaterThan(calm * 1.7);
  });

  it("has a heartbeat by day only when the player is nearly lost, and none after the end", async () => {
    const day = world("kunduz");
    expect(beats(await ready(), day, 10)).toBe(0);
    day.player.hp = 30;
    expect(beats(await ready(), day, 10)).toBeGreaterThan(8);
    day.player.over = true;
    expect(beats(await ready(), day, 10)).toBe(0);
  });
});

describe("life on a phone", () => {
  const everything = (s: Sound) => {
    s.setEnabled(true);
    for (const type of ALL) s.onEvent(ev(type), world());
    s.update(world(), look(0), FRAME);
    s.suspend();
    s.resume();
    s.setEnabled(false);
  };

  it("is silent but safe without Web Audio, before unlock() and after dispose()", async () => {
    const s = new Sound();
    everything(s);
    expect(contexts).toBe(0); // only unlock() may create it
    s.unlock();
    s.dispose();
    await vi.runAllTimersAsync();
    everything(s);
    s.unlock();
    s.dispose();
    expect(contexts).toBe(1);
    vi.stubGlobal("AudioContext", undefined);
    const mute = new Sound();
    mute.unlock();
    everything(mute);
    mute.dispose();
    vi.stubGlobal("AudioContext", function () {
      throw new Error("no audio device");
    });
    const broken = new Sound();
    expect(() => broken.unlock()).not.toThrow();
    everything(broken);
  });

  it("works with the old webkit names, and without an offline context it is only silent", async () => {
    vi.stubGlobal("webkitAudioContext", FakeLive);
    vi.stubGlobal("AudioContext", undefined);
    (await ready()).onEvent(ev("shot"), world());
    expect(ctx.sources.length).toBe(1);
    vi.stubGlobal("OfflineAudioContext", undefined);
    everything(await ready());
    expect(ctx.sources.length).toBe(0);
  });

  it("asks for the audio again after a phone call (iOS: interrupted), but not during a pause", async () => {
    const s = await ready();
    const sim = world();
    ctx.state = "interrupted";
    const before = ctx.resumes;
    for (let i = 0; i < 70; i++) s.update(sim, look(0), FRAME);
    expect(ctx.resumes).toBeGreaterThan(before);
    expect(ctx.state).toBe("running");
    s.suspend();
    const paused = ctx.resumes;
    const sources = ctx.sources.length;
    for (let i = 0; i < 200; i++) s.update(sim, look(0), FRAME);
    expect(ctx.resumes).toBe(paused);
    s.onEvent(ev("shot"), sim);
    expect(ctx.sources.length).toBe(sources); // or all would burst out together at the end of the pause
    s.resume();
    expect(ctx.state).toBe("running");
  });

  it("setEnabled(false) fades everything out and stops the loop; true brings it back", async () => {
    const s = await ready();
    const sim = world();
    s.update(sim, look(0), FRAME);
    s.onEvent(ev("growl"), sim);
    const master = lastChain().pan.to as FakeNode;
    s.setEnabled(false);
    expect(master.gain.value).toBe(0);
    ctx.advance(0.3);
    expect(ctx.sources.length).toBe(0);
    s.onEvent(ev("shot"), sim);
    s.update(sim, look(0), FRAME);
    expect(ctx.sources.length).toBe(0);
    s.setEnabled(true);
    s.update(sim, look(0), FRAME);
    expect(master.gain.value).toBeGreaterThan(0);
    expect(ctx.sources.some((x) => x.loop)).toBe(true);
  });

  it("survives a broken sensor value", async () => {
    const s = await ready();
    at(s, world(), 1, 3);
    expect(() => s.update(world(), look(NaN), FRAME)).not.toThrow();
  });
});
