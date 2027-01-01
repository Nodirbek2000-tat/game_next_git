// Ajina ovi: every sound of the game, synthesised (nothing is downloaded) and placed in space, so a creature is heard before it is seen.
//
// A cheap phone must not build 10 oscillators for each of 7.5 shots per second. So each sound is synthesised ONCE, right after the first
// tap, in an OfflineAudioContext (the browser does it on another thread), and a shot is then a single AudioBufferSourceNode. That also
// makes rich sounds free: formants, rattle and distortion are already inside the buffer while the game runs.
//
//   own sounds   source ------------------------------------> master -> compressor -> speaker
//   creatures    source -> low-pass -> gain -> stereo pan --> master      (a pool of 8 such channels)

import { clamp, lerp, rnd, TAU } from "@/engine/math";
import { MONSTER, WEAPON, type AimView, type Mode, type Monster, type SimEvent, type SimView, type SoundApi } from "./config";
import { NOISE_SECONDS, DRONE_LOOP, DRONE_LEAD, Kit, type Spec, SPECS, type SoundName, TAKES } from "./sound-synth";

// ------------------------------------------------------------------------------------------------------------- tuning
/** Sample rate of the synthesised buffers: the one rate every browser accepts for an offline context. */
const RATE = 44100;
/** seconds of sound synthesised in one go, and the silence between two sounds in the same buffer */
const BATCH = 7;
const GAP = 0.02;
const MASTER = 0.68;
const CHANNELS = 8;
/** up to here (m) a creature is at full loudness: the distance at which it strikes */
const NEAR = MONSTER.reach;
/** never quite one ear only: tiring in headphones */
const PAN_WIDTH = 0.95;
/** a source behind the player is darker and quieter; starts at 100 degrees, complete at 140 */
const BACK_FROM = (100 * Math.PI) / 180;
const BACK_FULL = (140 * Math.PI) / 180;
const BACK_DARK = 0.86;
const BACK_QUIET = 0.28;
const CUT_NEAR = 15000;
const CUT_ROLL = 0.7;
/** glide of a moving source (s): short enough to follow a fast turn, long enough to have no zipper noise */
const GLIDE = 0.035;
/** a channel taken from another sound is silenced first, this long, or it would click */
const STEAL = 0.012;
const FADE = 0.12;
const DRONE_LEVEL: Readonly<Record<Mode, number>> = { tun: 1, kunduz: 0.3 };
const HEART_NEAR = 2;
/** in "kunduz" the heart is heard only below this hp */
const HEART_HP = 35;
const HEART_BPM = [54, 138] as const;
const HEART_LEVEL = [0.3, 1] as const;
const CREAK_EVERY = [9, 24] as const;
const CREAK_DIST = 4.5;
/** iOS stops the audio for a phone call ("interrupted"): ask for it again this often (s) */
const WAKE_EVERY = 1;

// --------------------------------------------------------------------------------------------------------------- live

type AudioWindow = Partial<Record<"AudioContext" | "webkitAudioContext", typeof AudioContext> & Record<"OfflineAudioContext" | "webkitOfflineAudioContext", typeof OfflineAudioContext>>;
const audioWindow = (): AudioWindow => (typeof window === "undefined" ? {} : (window as unknown as AudioWindow));
const ignore = (): void => undefined;

/** One place in space. `low` -> `gain` -> `pan` stay connected; only the source changes. */
interface Channel {
  low: BiquadFilterNode;
  gain: GainNode;
  /** StereoPannerNode, or a PannerNode where it is missing (old Safari) */
  pan: StereoPannerNode | PannerNode;
  src: AudioBufferSourceNode | null;
  spec: Spec;
  name: SoundName;
  /** id of the creature it moves with, -1 = stays where it is */
  follow: number;
  az: number;
  dist: number;
  startAt: number;
  endAt: number;
  fading: boolean;
  /** last values sent to the audio thread: nothing is sent again while the change cannot be heard */
  vPan: number;
  vGain: number;
  vCut: number;
}

/** Sounds without a place. Each has its own slot, so a shot never cuts the horn; two for the gun, its tails overlap. */
const GUN = 0;
const RELOAD = 2;
const SIGNAL = 3;
const HEART = 4;
const SLOTS = 5;

type Live = ReturnType<typeof makeLive>;
function makeLive(ac: AudioContext, on: boolean) {
  const master = ac.createGain();
  master.gain.value = on ? MASTER : 0;
  // several creatures + shots at once: pressed together instead of clipping
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 10;
  comp.ratio.value = 7;
  comp.attack.value = 0.002;
  comp.release.value = 0.16;
  master.connect(comp).connect(ac.destination);
  const droneGain = ac.createGain();
  const heartGain = ac.createGain();
  droneGain.gain.value = 0;
  droneGain.connect(master);
  heartGain.connect(master);
  return { ac, master, comp, droneGain, heartGain };
}

function makeChannel(l: Live): Channel {
  const low = l.ac.createBiquadFilter();
  const gain = l.ac.createGain();
  let pan: StereoPannerNode | PannerNode;
  if ("createStereoPanner" in l.ac) pan = l.ac.createStereoPanner();
  else {
    pan = (l.ac as AudioContext).createPanner();
    pan.panningModel = "equalpower"; // HRTF is too heavy for a cheap phone
    pan.rolloffFactor = 0; // the distance is in `gain` already
  }
  low.type = "lowpass";
  low.connect(gain).connect(pan).connect(l.master);
  const idle = { src: null, spec: SPECS.growl, name: "growl" as const, follow: -1, az: 0, dist: NEAR, startAt: 0, endAt: 0, fading: false };
  return { low, gain, pan, ...idle, vPan: 0, vGain: 0, vCut: 0 };
}

function monsterById(sim: SimView, id: number): Monster | null {
  for (let i = 0; i < sim.monsters.length; i++) if (sim.monsters[i].id === id) return sim.monsters[i];
  return null;
}

/** Sends a value to the audio thread, unless it is so close to the last one that nobody hears it. Returns what was sent last. */
function send(p: AudioParam, v: number, was: number, step: number, now: number, jump: boolean): number {
  if (!jump && Math.abs(v - was) <= step) return was;
  if (!jump) p.setTargetAtTime(v, now, GLIDE);
  else {
    p.cancelScheduledValues(now);
    p.setValueAtTime(v, now);
  }
  return v;
}

function halt(src: AudioBufferSourceNode, at: number): void {
  try {
    src.stop(at);
  } catch {
    src.disconnect(); // old Safari throws when the source is over already
  }
}

export class Sound implements SoundApi {
  private live: Live | null = null;
  private noise: AudioBuffer | null = null;
  /** the finished takes: where each one begins in the buffer it was synthesised into */
  private readonly takes: Partial<Record<SoundName, { buffer: AudioBuffer; at: number }[]>> = {};
  private readonly lastTake: Partial<Record<SoundName, number>> = {};
  /** how many entries of TAKES are synthesised or being synthesised */
  private made = 0;
  private readonly channels: Channel[] = [];
  private readonly slots: (AudioBufferSourceNode | null)[] = new Array<AudioBufferSourceNode | null>(SLOTS).fill(null);
  private drone: AudioBufferSourceNode | null = null;
  private droneMode: Mode | null = null;
  private gun = 0;
  private yaw = 0;
  private enabled = true;
  private paused = false;
  private disposed = false;
  private heartIn = 0;
  private creakIn = rnd(CREAK_EVERY[0], CREAK_EVERY[1]);
  private wakeIn = 0;

  unlock(): void {
    if (this.disposed) return;
    this.paused = false;
    if (!this.live) {
      const w = audioWindow();
      const Ctor = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) return;
      try {
        this.live = makeLive(new Ctor(), this.enabled);
        this.makeNoise(this.live.ac);
      } catch {
        return; // no audio device: the game goes on without sound
      }
      this.makeNext();
    }
    this.wake();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    const l = this.live;
    if (!l) return;
    l.master.gain.setTargetAtTime(on ? MASTER : 0, l.ac.currentTime, 0.03);
    if (!on) this.stopAll(l.ac.currentTime + FADE);
  }

  onEvent(e: Readonly<SimEvent>, sim: SimView): void {
    if (!this.audible()) return;
    switch (e.type) {
      case "shot":
        this.gun ^= 1;
        return this.own(GUN + this.gun, "shot", rnd(0.93, 1.08));
      case "hit":
        return this.place(e.head ? "head" : "hit", e, sim, true);
      case "kill":
      case "windup":
        this.hush(e.id); // the growl ends where the warning or the death cry begins
        return this.place(e.type, e, sim, e.type === "windup");
      case "portal":
        return this.place("portal", e, sim, false);
      case "emerge":
      case "land":
      case "step":
      case "growl":
      case "strike":
      case "dodge":
        return this.place(e.type, e, sim, true);
      case "reload":
        // made for the normal time; another time only makes the hum climb slower or faster
        return this.own(RELOAD, "reload", e.value > 0 ? clamp(WEAPON.reload / e.value, 0.5, 2) : 1);
      case "reloaded":
        return this.own(RELOAD, "ready", 1);
      case "empty":
        return this.own(RELOAD, "empty", rnd(0.95, 1.05));
      case "wave":
      case "over":
        return this.own(SIGNAL, e.type, 1);
    }
  }

  update(sim: SimView, aim: AimView, dt: number): void {
    if (Number.isFinite(aim.yaw)) this.yaw = aim.yaw; // an AudioParam throws at NaN: a bad sensor value must not stop the game
    const l = this.live;
    if (!l || this.paused || !this.enabled) return;
    if (l.ac.state !== "running") {
      this.wakeIn -= dt;
      if (this.wakeIn <= 0) this.wake();
      return;
    }
    const now = l.ac.currentTime;
    for (let i = 0; i < this.channels.length; i++) {
      const c = this.channels[i];
      if (!c.src || c.fading || now < c.startAt) continue;
      if (c.follow >= 0) {
        const m = monsterById(sim, c.follow);
        if (m && m.state !== "free") {
          c.az = m.az;
          c.dist = m.dist;
          // shot back in time: the warning must stop at once, or the player believes the blow still comes
          if (c.name === "windup" && m.state !== "windup" && m.state !== "strike") {
            this.fade(c, now);
            continue;
          }
        }
      }
      this.steer(c, now, false);
    }
    this.ambience(l, sim, dt);
  }

  suspend(): void {
    this.paused = true;
    // also while a resume() is still on its way: the later call wins
    this.live?.ac.suspend().catch(ignore);
  }

  resume(): void {
    this.paused = false;
    this.wake();
  }

  dispose(): void {
    this.disposed = true;
    const l = this.live;
    if (!l) return;
    this.live = null;
    this.noise = null;
    this.stopAll(0);
    for (const c of this.channels) for (const n of [c.src, c.low, c.gain, c.pan]) n?.disconnect();
    for (const n of [...this.slots, l.droneGain, l.heartGain, l.master, l.comp]) n?.disconnect();
    l.ac.close().catch(ignore);
  }

  // ---- making the sounds ----

  private makeNoise(ac: AudioContext): void {
    const b = ac.createBuffer(1, RATE * NOISE_SECONDS, RATE);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = b;
  }

  /**
   * Synthesises the next few sounds, then calls itself for the rest: the first ones (the shot, the portal) are ready long before the
   * last. The graph is built one sound per task, so the start screen stays smooth. A batch that fails stays silent.
   */
  private makeNext(): void {
    const w = audioWindow();
    const Ctor = w.OfflineAudioContext ?? w.webkitOfflineAudioContext;
    if (this.disposed || !this.noise || !Ctor) return;
    if (this.made >= TAKES.length) {
      this.noise = null; // its work is done, 350 KB back
      return;
    }
    const first = this.made;
    let seconds = 0;
    do seconds += TAKES[this.made++].spec.dur + GAP;
    while (this.made < TAKES.length && seconds + TAKES[this.made].spec.dur < BATCH);
    try {
      const c = new Ctor(1, Math.ceil(seconds * RATE), RATE);
      this.build(c, new Kit(c, this.noise), first, first, 0);
    } catch {
      this.makeNext();
    }
  }

  private build(c: OfflineAudioContext, kit: Kit, first: number, i: number, at: number): void {
    if (this.disposed) return;
    if (i < this.made) {
      const { spec: s, take } = TAKES[i];
      kit.begin(at, s.vol, s.dur);
      s.make(kit, take);
      setTimeout(() => this.build(c, kit, first, i + 1, at + s.dur + GAP), 0);
      return;
    }
    // the event and not the promise: old Safari has only the event
    c.oncomplete = (e) => {
      if (this.disposed) return;
      let from = 0;
      for (let n = first; n < i; n++) {
        (this.takes[TAKES[n].name] ??= []).push({ buffer: e.renderedBuffer, at: from });
        from += TAKES[n].spec.dur + GAP;
      }
      this.makeNext();
    };
    c.startRendering()?.catch(() => this.makeNext());
  }

  // ---- playing ----

  private audible(): boolean {
    // while the context sleeps its clock stands still: everything started now would burst out together at the wake-up
    return this.live !== null && this.enabled && !this.paused && this.live.ac.state === "running";
  }

  private wake(): void {
    this.wakeIn = WAKE_EVERY;
    const ac = this.live?.ac;
    if (ac && !this.paused && ac.state !== "running" && ac.state !== "closed") ac.resume().catch(ignore);
  }

  /** Starts any take of the sound but the last one. Null while it is not synthesised yet. */
  private start(l: Live, name: SoundName, rate: number, to: AudioNode, when: number): AudioBufferSourceNode | null {
    const all = this.takes[name];
    if (!all) return null;
    const last = this.lastTake[name] ?? 0;
    const n = all.length > 1 ? (last + 1 + Math.floor(Math.random() * (all.length - 1))) % all.length : 0;
    this.lastTake[name] = n;
    const take = all[n];
    const src = l.ac.createBufferSource();
    src.buffer = take.buffer;
    src.playbackRate.value = rate;
    src.onended = this.ended;
    src.connect(to);
    if (name === "drone") {
      src.loop = true;
      src.loopStart = take.at + DRONE_LEAD;
      src.loopEnd = src.loopStart + DRONE_LOOP;
      src.start(when, src.loopStart);
    } else src.start(when, take.at, SPECS[name].dur);
    return src;
  }

  /** One handler for all sources (no closure per shot). */
  private readonly ended = (e: Event): void => {
    const src = e.target as AudioBufferSourceNode;
    src.disconnect();
    for (let i = 0; i < this.slots.length; i++) if (this.slots[i] === src) this.slots[i] = null;
    for (let i = 0; i < this.channels.length; i++) if (this.channels[i].src === src) this.channels[i].src = null;
  };

  private own(slot: number, name: SoundName, rate: number): void {
    const l = this.live;
    if (!l) return;
    const now = l.ac.currentTime;
    const src = this.start(l, name, rate, slot === HEART ? l.heartGain : l.master, now);
    if (!src) return;
    const old = this.slots[slot];
    if (old) halt(old, now);
    this.slots[slot] = src;
  }

  private place(name: SoundName, e: Readonly<SimEvent>, sim: SimView, follow: boolean): void {
    const m = monsterById(sim, e.id);
    const portal = e.type === "portal";
    const az = m ? (portal ? m.portalAz : m.az) : Math.atan2(e.x, -e.z);
    const dist = m ? (portal ? m.portalDist : m.dist) : Math.hypot(e.x, e.z);
    this.at(name, az, dist, follow && m ? m.id : -1);
  }

  private at(name: SoundName, az: number, dist: number, follow: number): void {
    const l = this.live;
    if (!l || !this.takes[name]) return;
    const now = l.ac.currentTime;
    const c = this.channel(l, SPECS[name].prio, now);
    if (!c) return;
    let start = now;
    c.gain.gain.cancelScheduledValues(now);
    if (c.src) {
      start = now + STEAL;
      c.gain.gain.setTargetAtTime(0, now, STEAL / 4);
      halt(c.src, start);
    }
    const rate = rnd(0.94, 1.06);
    c.src = this.start(l, name, rate, c.low, start);
    c.name = name;
    c.spec = SPECS[name];
    c.follow = follow;
    c.az = az;
    c.dist = dist;
    c.startAt = start;
    c.endAt = start + c.spec.dur / rate;
    c.fading = false;
    this.steer(c, start, true);
  }

  /** A free channel, a new one while there are fewer than 8, or the least important of the busy ones. */
  private channel(l: Live, prio: number, now: number): Channel | null {
    let worst: Channel | null = null;
    let low = Infinity;
    for (let i = 0; i < this.channels.length; i++) {
      const c = this.channels[i];
      if (!c.src) return c;
      // more important first, then louder, then the one with more left to say
      const score = c.fading ? -1 : c.spec.prio * 10 + c.vGain + clamp(c.endAt - now, 0, 1);
      if (score < low) {
        low = score;
        worst = c;
      }
    }
    if (this.channels.length < CHANNELS) {
      const c = makeChannel(l);
      this.channels.push(c);
      return c;
    }
    return worst && (worst.fading || worst.spec.prio <= prio) ? worst : null;
  }

  /** Direction and distance -> pan, loudness, darkness. `jump` = a new sound: set at once instead of gliding there. */
  private steer(c: Channel, now: number, jump: boolean): void {
    let rel = c.az - this.yaw;
    rel -= TAU * Math.round(rel / TAU);
    const b = clamp((Math.abs(rel) - BACK_FROM) / (BACK_FULL - BACK_FROM), 0, 1);
    const back = b * b * (3 - 2 * b);
    const near = NEAR / Math.max(NEAR, c.dist);
    const pan = Math.sin(rel) * PAN_WIDTH;
    const gain = Math.pow(near, c.spec.roll) * (1 - back * BACK_QUIET);
    const cut = CUT_NEAR * Math.pow(near, CUT_ROLL) * (1 - back * BACK_DARK);
    c.vGain = send(c.gain.gain, gain, c.vGain, 0.02 * c.vGain, now, jump);
    c.vCut = send(c.low.frequency, cut, c.vCut, 0.04 * c.vCut, now, jump);
    if ("pan" in c.pan) c.vPan = send(c.pan.pan, pan, c.vPan, 0.015, now, jump);
    else c.pan.setPosition(pan, 0, -Math.sqrt(1 - pan * pan));
  }

  private fade(c: Channel, now: number): void {
    if (!c.src || c.fading) return;
    c.fading = true;
    c.gain.gain.cancelScheduledValues(now);
    c.gain.gain.setTargetAtTime(0, now, FADE / 5);
    halt(c.src, now + FADE);
  }

  /** the voice of this creature stops (steps and hits go on: they are over in a moment) */
  private hush(id: number): void {
    const now = this.live?.ac.currentTime ?? 0;
    for (let i = 0; i < this.channels.length; i++) {
      const c = this.channels[i];
      if (c.follow === id && (c.name === "growl" || c.name === "emerge" || c.name === "windup")) this.fade(c, now);
    }
  }

  private stopAll(at: number): void {
    for (const c of this.channels) if (c.src) halt(c.src, at);
    for (const s of this.slots) if (s) halt(s, at);
    if (this.drone) {
      halt(this.drone, at);
      if (this.disposed) this.drone.disconnect();
    }
    this.drone = this.droneMode = null;
  }

  private ambience(l: Live, sim: SimView, dt: number): void {
    const now = l.ac.currentTime;
    this.drone ??= this.start(l, "drone", 1, l.droneGain, now);
    if (this.droneMode !== sim.mode) {
      this.droneMode = sim.mode;
      l.droneGain.gain.setTargetAtTime(DRONE_LEVEL[sim.mode], now, 1.2);
    }
    const p = sim.player;
    if (p.over) return;
    const dark = sim.mode === "tun";

    this.heartIn -= dt;
    if (this.heartIn <= 0 && (dark || p.hp < HEART_HP)) {
      let fear = clamp(1 - p.hp / p.hpMax, 0, 1);
      for (let i = 0; i < sim.monsters.length; i++) {
        const m = sim.monsters[i];
        if (m.state === "free" || m.state === "portal" || m.state === "dying") continue;
        fear = Math.max(fear, clamp((HEART_NEAR - m.dist) / (HEART_NEAR - NEAR), 0, 1));
      }
      l.heartGain.gain.setValueAtTime(lerp(HEART_LEVEL[0], HEART_LEVEL[1], fear), now);
      this.own(HEART, "heart", 1);
      this.heartIn = 60 / lerp(HEART_BPM[0], HEART_BPM[1], fear);
    }

    this.creakIn -= dt;
    if (dark && this.creakIn <= 0) {
      this.creakIn = rnd(CREAK_EVERY[0], CREAK_EVERY[1]);
      this.at("creak", rnd(0, TAU), CREAK_DIST, -1);
    }
  }
}
