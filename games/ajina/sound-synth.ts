// How every sound of Ajina ovi is made: oscillators and noise rendered once into short buffers (sound.ts plays them).

import { rnd } from "@/engine/math";
import { MONSTER, WEAPON } from "./config";

export const NOISE_SECONDS = 2;

export const DRONE_LOOP = 8;
/** the filters need a moment to settle before the loop repeats exactly */
export const DRONE_LEAD = 1;

// ---------------------------------------------------------------------------------------------------------- synthesis

let clipCurve: Float32Array<ArrayBuffer> | null = null;
/** tanh: gives the throat its grit and keeps it from ever getting louder than 1 */
function softClip(): Float32Array<ArrayBuffer> {
  if (clipCurve) return clipCurve;
  const c = new Float32Array(257);
  for (let i = 0; i < c.length; i++) c[i] = Math.tanh(((i - 128) / 128) * 2.5);
  return (clipCurve = c);
}

/** A throat: saw + noise through two moving band-passes (the formants: mouth opening and closing). */
interface Throat {
  pitch: readonly number[];
  low: readonly number[];
  high: readonly number[];
  /** rattle of the vocal cords, Hz */
  rough: readonly number[];
  /** part of the time in which it gets louder */
  rise: number;
}

/**
 * The few building blocks all sounds are made of. Lists of frequencies are glides in equal time steps.
 * Only sine, triangle and sawtooth: the first use of a wave form in a context costs a slow phone ~10 ms.
 */
export class Kit {
  out: GainNode;
  dur = 0;
  /** several sounds share one context, one after another: everything below is relative to the start of the present one */
  private from = 0;
  constructor(readonly c: BaseAudioContext, private readonly noise: AudioBuffer) {
    this.out = c.createGain();
  }

  begin(from: number, vol: number, dur: number): void {
    this.from = from;
    this.dur = dur;
    this.out = this.gain(vol, this.c.destination);
  }

  glide(p: AudioParam, f: readonly number[], t: number, dur: number): void {
    p.setValueAtTime(f[0], this.from + t);
    for (let i = 1; i < f.length; i++) p.exponentialRampToValueAtTime(f[i], this.from + t + (dur * i) / (f.length - 1));
  }

  /** up in `rise` seconds, then falls away to silence */
  env(vol: number, t: number, dur: number, rise: number, to: AudioNode = this.out): GainNode {
    const g = this.gain(0, to);
    const at = this.from + t;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + rise);
    g.gain.exponentialRampToValueAtTime(vol * 0.001, at + dur);
    return g;
  }

  filter(type: BiquadFilterType, f: readonly number[], q: number, t: number, dur: number, to: AudioNode): BiquadFilterNode {
    const b = this.c.createBiquadFilter();
    b.type = type;
    b.Q.value = q;
    this.glide(b.frequency, f, t, dur);
    b.connect(to);
    return b;
  }

  osc(type: OscillatorType, f: readonly number[], t: number, dur: number, to: AudioNode | AudioParam, mul = 1): void {
    const o = this.c.createOscillator();
    o.type = type;
    o.detune.value = 1200 * Math.log2(mul);
    this.glide(o.frequency, f, t, dur);
    o.connect(to as AudioNode); // connect() takes a parameter too, TypeScript only wants to know which overload
    o.start(this.from + t);
    o.stop(this.from + t + dur);
  }

  hissInto(to: AudioNode, t: number, dur: number): void {
    const s = this.c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.connect(to);
    s.start(this.from + t, rnd(0, NOISE_SECONDS));
    s.stop(this.from + t + dur);
  }

  gain(v: number, to: AudioNode | AudioParam): GainNode {
    const g = this.c.createGain();
    g.gain.value = v;
    g.connect(to as AudioNode);
    return g;
  }

  tone(type: OscillatorType, f: readonly number[], t: number, dur: number, vol: number, rise = 0.004, to?: AudioNode): void {
    this.osc(type, f, t, dur, this.env(vol, t, dur, rise, to));
  }

  hiss(type: BiquadFilterType, f: readonly number[], q: number, t: number, dur: number, vol: number, rise = 0.002): void {
    this.hissInto(this.filter(type, f, q, t, dur, this.env(vol, t, dur, rise)), t, dur);
  }

  /** loose pieces falling: short grains, dense at first */
  crumble(t: number, dur: number, n: number, f: number, vol: number): void {
    for (let i = 0; i < n; i++) {
      const k = i / n;
      const hz = f * rnd(0.6, 1.8);
      this.hiss("bandpass", [hz, hz * 0.6], 2.5, t + dur * Math.pow(k, 1.5), rnd(0.04, 0.1), vol * (1 - k * 0.75) * rnd(0.6, 1));
    }
  }

  /** distortion; what goes in is bent, so a high-pass takes the constant part (DC) away afterwards */
  dirt(t: number, dur: number, to: AudioNode): WaveShaperNode {
    const w = this.c.createWaveShaper();
    w.curve = softClip();
    w.connect(this.filter("highpass", [60], 0.7, t, dur, to));
    return w;
  }

  throat(s: Throat, t: number, dur: number, vol: number): void {
    const dirt = this.dirt(t, dur, this.env(vol, t, dur, s.rise * dur));
    const cords = this.gain(1.3, this.filter("bandpass", s.low, 2.6, t, dur, dirt));
    cords.connect(this.filter("bandpass", s.high, 4, t, dur, dirt));
    for (const mul of [0.5, 1, 1.013]) this.osc("sawtooth", s.pitch, t, dur, cords, mul);
    this.hissInto(this.gain(0.45, cords), t, dur);
    this.osc("triangle", s.rough, t, dur, this.gain(0.9, cords.gain));
  }
}

const EMERGE: readonly Throat[] = [
  { pitch: [52, 96, 58], low: [330, 760, 420], high: [900, 1500, 1000], rough: [22, 34, 18], rise: 0.35 },
  { pitch: [74, 58, 88, 50], low: [420, 620, 380], high: [1150, 1700, 850], rough: [28, 20], rise: 0.25 },
];
const GROWLS: readonly Throat[] = [
  { pitch: [70, 84, 62], low: [380, 640, 340], high: [980, 1350, 900], rough: [24, 30, 19], rise: 0.3 },
  { pitch: [92, 66, 58], low: [560, 420, 300], high: [1500, 1100, 850], rough: [31, 17], rise: 0.12 },
  { pitch: [56, 60, 108, 76], low: [300, 420, 880, 500], high: [820, 1100, 1900, 1200], rough: [18, 26, 36], rise: 0.5 },
];
const DYING: readonly Throat[] = [
  { pitch: [150, 92, 44], low: [900, 520, 260], high: [2100, 1200, 650], rough: [38, 16], rise: 0.04 },
  { pitch: [118, 138, 70, 40], low: [760, 940, 480, 240], high: [1800, 2000, 1100, 600], rough: [30, 42, 14], rise: 0.08 },
];
/** pitch, mouth and rattle all rise until the blow: no other sound of the game does that, so it is learnt as "now!" */
const SNARL: readonly Throat[] = [
  { pitch: [78, 104, 205], low: [480, 760, 1350], high: [1250, 1800, 2900], rough: [20, 30, 58], rise: 0.86 },
  { pitch: [88, 120, 225], low: [520, 880, 1450], high: [1400, 2000, 3100], rough: [22, 34, 64], rise: 0.86 },
];

export interface Spec {
  /** seconds, and how many different takes of it are made */
  dur: number;
  takes: number;
  vol: number;
  /** how fast it gets quieter with distance */
  roll: number;
  /** a sound never takes the channel of a more important one */
  prio: number;
  make: (k: Kit, take: number) => void;
}
const spec = (dur: number, takes: number, vol: number, roll: number, prio: number, make: Spec["make"]): Spec => ({ dur, takes, vol, roll, prio, make });

/**
 * In the order they are synthesised: what is heard first comes first. Phone speakers play almost nothing below 250 Hz, so every
 * low sound also has a part above that (a triangle, a noise burst): the thump is felt in headphones, the rest is heard everywhere.
 */
export const SPECS = {
  shot: spec(0.26, 4, 0.56, 0, 0, (k, v) => {
    const f = 760 + v * 70;
    k.hiss("highpass", [1500, 900], 0.5, 0, 0.045, 0.42, 0.001);
    const body = k.filter("lowpass", [3000, 2200, 500], 1.5, 0, 0.16, k.dirt(0, 0.16, k.env(0.62, 0, 0.16, 0.002)));
    for (const mul of [1, 0.502]) k.osc("sawtooth", [f, f * 0.36, f * 0.17], 0, 0.16, body, mul);
    k.tone("sine", [185, 58], 0, 0.17, 0.5, 0.002);
    k.hiss("bandpass", [1100, 260], 0.8, 0.02, 0.23, 0.4, 0.01);
  }),
  portal: spec(MONSTER.portal + 0.4, 1, 0.75, 0.55, 2, (k) => {
    k.hiss("bandpass", [180, 700, 2400], 1.4, 0, k.dur, 1.1, MONSTER.portal * 0.8);
    const hum = k.filter("lowpass", [260, 900, 300], 3, 0, k.dur, k.env(0.42, 0, k.dur, 0.6));
    for (const mul of [1, 1.5, 2.02]) k.osc("sawtooth", [49, 55, 52], 0, k.dur, hum, mul);
    k.tone("sine", [330, 660], 0, k.dur, 0.09, MONSTER.portal);
  }),
  emerge: spec(MONSTER.emerge + 0.2, 2, 0.8, 0.5, 2, (k, v) => k.throat(EMERGE[v], 0, k.dur, 0.95)),
  step: spec(0.28, 3, 0.52, 0.95, 0, (k, v) => {
    k.tone("sine", [104 - v * 7, 44], 0, 0.22, 0.7, 0.003);
    k.tone("triangle", [440 - v * 40, 130], 0, 0.13, 0.6, 0.002);
    k.hiss("lowpass", [1500, 320], 0.7, 0, 0.14, 0.75);
    k.hiss("bandpass", [1500 + v * 320, 900], 3, 0.06, 0.07, 0.25, 0.01); // claws on the floor
  }),
  growl: spec(1.15, 3, 0.72, 0.6, 1, (k, v) => k.throat(GROWLS[v], 0, k.dur, 0.9)),
  windup: spec(MONSTER.windup, 2, 0.7, 0.25, 3, (k, v) => {
    k.throat(SNARL[v], 0, k.dur, 0.95);
    // two tones a half step apart that climb with it: the ear takes the beating as an alarm
    const alarm = k.env(0.16, 0, k.dur, k.dur * 0.88);
    for (const mul of [1, 1.06]) k.osc("triangle", [310, 400, 740], 0, k.dur, alarm, mul);
  }),
  hit: spec(0.2, 3, 0.78, 0.15, 1, (k, v) => {
    k.hiss("lowpass", [1500 + v * 250, 240], 1.5, 0, 0.13, 0.95);
    k.tone("sine", [290 + v * 25, 85], 0, 0.12, 0.6, 0.002);
    k.hiss("bandpass", [520, 1250], 4, 0.035, 0.11, 0.55, 0.03); // the wet part: a small bubble opening
  }),
  head: spec(0.32, 2, 0.55, 0.25, 1, (k, v) => {
    k.hiss("highpass", [2600, 1600], 0.7, 0, 0.05, 0.75, 0.001);
    k.tone("triangle", [1750 + v * 180, 1180], 0, 0.22, 0.32, 0.001);
    k.tone("triangle", [2600 + v * 210, 1900], 0, 0.06, 0.13, 0.001);
    k.tone("sine", [310, 90], 0, 0.14, 0.6, 0.002);
    k.crumble(0.03, 0.2, 5, 2300, 0.45);
  }),
  kill: spec(MONSTER.dying + 0.2, 2, 0.82, 0.4, 2, (k, v) => {
    k.throat(DYING[v], 0, 0.85, 0.75);
    k.tone("sine", [150, 40], 0, 0.3, 0.5, 0.004);
    k.crumble(0.06, 1.05, 18, 950, 0.75);
  }),
  land: spec(0.7, 1, 0.53, 0.5, 2, (k) => {
    k.tone("sine", [125, 36], 0, 0.5, 0.95, 0.003);
    k.tone("triangle", [420, 95], 0, 0.22, 0.55, 0.002);
    k.hiss("lowpass", [1900, 160], 0.7, 0, 0.42, 0.7);
    k.crumble(0.08, 0.45, 8, 1300, 0.3);
  }),
  strike: spec(0.6, 1, 0.8, 0.2, 3, (k) => {
    k.hiss("bandpass", [3600, 700], 1.3, 0, 0.16, 1.1, 0.02);
    k.hiss("bandpass", [4200, 900], 1.3, 0.055, 0.15, 0.8, 0.015);
    k.tone("sine", [150, 38], 0.03, 0.5, 0.85, 0.004);
    k.tone("sawtooth", [210, 70], 0.03, 0.25, 0.25, 0.004);
    k.hiss("lowpass", [900, 120], 0.8, 0.03, 0.35, 0.5);
  }),
  dodge: spec(0.42, 1, 0.75, 0.2, 2, (k) => {
    k.hiss("bandpass", [380, 2300, 420], 1.6, 0, 0.42, 1.25, 0.17);
    k.hiss("bandpass", [900, 3800, 1200], 2.5, 0.02, 0.34, 0.4, 0.15);
  }),
  reload: spec(WEAPON.reload, 1, 0.5, 0, 0, (k) => {
    k.hiss("highpass", [2400, 1800], 0.7, 0, 0.03, 0.6, 0.001);
    k.tone("sawtooth", [620, 380], 0, 0.035, 0.28, 0.001);
    k.hiss("bandpass", [850, 2100], 2.2, 0.14, 0.22, 0.6, 0.15);
    k.hiss("bandpass", [1900, 700], 1.2, 0.38, 0.06, 1, 0.001);
    k.tone("triangle", [240, 130], 0.38, 0.09, 0.6, 0.001);
    const hum = k.filter("lowpass", [320, 900, 2600], 2, 0.45, k.dur - 0.45, k.env(0.3, 0.45, k.dur - 0.45, (k.dur - 0.45) * 0.9));
    k.osc("sawtooth", [92, 165, 370], 0.45, k.dur - 0.45, hum);
    k.osc("triangle", [92, 165, 370], 0.45, k.dur - 0.45, hum, 2.01);
  }),
  ready: spec(0.22, 1, 0.42, 0, 0, (k) => {
    k.hiss("bandpass", [2600, 1500], 1, 0, 0.03, 0.8, 0.001);
    k.tone("triangle", [560, 555], 0, 0.1, 0.5);
    k.tone("triangle", [840, 835], 0.05, 0.16, 0.5);
  }),
  empty: spec(0.08, 1, 0.5, 0, 0, (k) => {
    k.hiss("bandpass", [2900, 1700], 1.4, 0, 0.03, 0.9, 0.001);
    k.tone("sawtooth", [900, 520], 0.004, 0.03, 0.2, 0.001);
  }),
  wave: spec(1.9, 1, 0.62, 0, 0, (k) => {
    const horn = k.filter("lowpass", [240, 1150, 700, 220], 1.2, 0, k.dur, k.env(0.42, 0, k.dur, 0.5));
    for (const mul of [1, 1.006, 1.5, 2.01]) k.osc("sawtooth", [70, 73.4, 73.4, 71], 0, k.dur, horn, mul);
  }),
  over: spec(3, 1, 0.72, 0, 0, (k) => {
    const fall = k.filter("lowpass", [1500, 700, 180], 1.5, 0, k.dur, k.env(0.4, 0, k.dur, 0.06));
    for (const mul of [1, 1.01, 1.498, 2.12]) k.osc("sawtooth", [124, 78, 40], 0, k.dur, fall, mul);
    k.hiss("lowpass", [800, 90], 0.8, 0, 2, 0.5, 0.02);
  }),
  heart: spec(0.36, 1, 0.8, 0, 0, (k) => {
    for (const [t, v] of [[0, 1], [0.16, 0.7]]) {
      k.tone("sine", [82, 42], t, 0.17, 0.8 * v, 0.008);
      k.tone("triangle", [330, 140], t, 0.085, 0.42 * v, 0.006);
      k.hiss("lowpass", [800, 240], 0.7, t, 0.07, 0.5 * v, 0.006);
    }
  }),
  creak: spec(1.3, 2, 0.5, 0.3, 0, (k, v) => {
    // old wood: sticks and slips faster and faster, heard through the narrow resonance of the board
    const slip = k.gain(0.5, k.filter("bandpass", v ? [640, 900, 560] : [480, 620, 830], 9, 0, k.dur, k.env(2.6, 0, k.dur, 0.5)));
    k.osc("sawtooth", [96, 128, 84 + v * 40], 0, k.dur, slip);
    k.osc("sawtooth", v ? [26, 12, 7] : [8, 15, 29], 0, k.dur, k.gain(0.5, slip.gain));
  }),
  drone: spec(DRONE_LEAD + DRONE_LOOP, 1, 0.09, 0, 0, (k) => {
    // every frequency below is a multiple of 1/8 Hz, so after 8 seconds the picture repeats exactly and the loop has no seam
    const slow = 1 / DRONE_LOOP;
    const dark = k.filter("lowpass", [330], 2.5, 0, k.dur, k.gain(0.5, k.out));
    k.osc("sine", [slow], 0, k.dur, k.gain(150, dark.frequency));
    for (const f of [55, 55.125, 82.625, 110.25]) k.osc("sawtooth", [f], 0, k.dur, dark);
    const wind = k.gain(0.35, k.out);
    k.osc("sine", [slow * 2], 0, k.dur, k.gain(0.25, wind.gain));
    k.hissInto(k.filter("bandpass", [420], 3, 0, k.dur, wind), 0, k.dur);
  }),
} satisfies Record<string, Spec>;

export type SoundName = keyof typeof SPECS;
/** every take of every sound, in the order of SPECS */
export const TAKES = (Object.keys(SPECS) as SoundName[]).flatMap((name) => {
  const s: Spec = SPECS[name];
  return Array.from({ length: s.takes }, (_, take) => ({ name, take, spec: s }));
});
