// One play session: permissions -> camera + models -> countdown -> game -> result. Owns the frame loop and everything that must be
// released at the end. React (Stage.tsx) only shows `snapshot` and passes the buttons on.

import { classifyCameraError, stopStream } from "@/engine/camera/camera";
import { detectEnv } from "@/engine/camera/env";
import type { CameraProblem } from "@/engine/camera/guides";
import { isMobileDevice, webglSupported } from "@/engine/quality/gpu";
import { readBest, snapshotSettings, useSettings, writeBest } from "@/engine/settings/store";
import { Aim } from "./aim";
import { MONSTER, type Mode, type Player, type SimEvent, type SimInput, type ViewApi } from "./config";
import { Hud } from "./hud";
import { Pace, startStep } from "./pace";
import { coverFov, openRearCamera, setTorch, type RearCamera } from "./rear-camera";
import { Sim } from "./sim";
import { Sound } from "./sound";

export const SLUG = "ajina";

/** ready = everything is there, the player reads how to play and takes the phone in both hands */
export type Phase = "intro" | "loading" | "nogl" | "nocam" | "ready" | "count" | "play" | "pause" | "over";

export interface Result {
  score: number;
  best: number;
  record: boolean;
  wave: number;
  kills: number;
  headshots: number;
  /** percent */
  accuracy: number;
  seconds: number;
}

export interface Snapshot {
  phase: Phase;
  count: number;
  problem: CameraProblem | null;
  source: "gyro" | "touch";
  /** null = this phone's lamp cannot be switched from a page */
  torch: boolean | null;
  hasCamera: boolean;
  sound: boolean;
  result: Result | null;
}

const COUNT_FROM = 3;
/** the whole screen width turned under the finger = this many radians */
const DRAG_TURN = 2.6;
/** seconds the picture keeps moving after the end, so the last blow is seen */
const OVER_HOLD = 1.3;
/** ms the closing sound still needs on the result screen */
const OVER_SOUND = 1800;
/** ms, while no picture is drawn: is the phone still held the same way? */
const IDLE_CHECK = 250;
/** ms; screens of 120 Hz and more: every second frame is enough, drawing them all only heats the phone */
const MIN_FRAME = 9.5;
/** ms after a strong buzz of the phone: its shaking looks like a movement of the body */
const NUMB = 250;

export class Runner {
  private snap: Snapshot = { phase: "intro", count: 0, problem: null, source: "gyro", torch: null, hasCamera: false, sound: true, result: null };
  private subs = new Set<() => void>();
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private readonly hud = new Hud();
  private readonly aim = new Aim();
  private readonly sound = new Sound();
  private view: ViewApi | null = null;
  private viewMode: Mode | null = null;
  /** the models being loaded right now: two renderers on one canvas must never happen */
  private loading: { mode: Mode; done: Promise<boolean> } | null = null;
  private waking: Promise<void> | null = null;
  private full: Promise<void> | null = null;
  private stats: (() => { calls: number; triangles: number }) | null = null;
  private sim: Sim | null = null;
  private cam: RearCamera | null = null;
  private pace: Pace;
  private mode: Mode = "kunduz";
  private raf = 0;
  private last = 0;
  private countAt = 0;
  private overAt = 0;
  private numbUntil = 0;
  private destroyed = false;
  private lock: WakeLockSentinel | null = null;
  private triggers = new Set<number | string>();
  /** pressed since the last frame: a quick tap may be over before the next one */
  private tapped = false;
  private hush: ReturnType<typeof setTimeout> | undefined;
  private input: SimInput = { fx: 0, fy: 0, fz: -1, trigger: false, reload: false, dodge: null };
  private readonly cleanup: (() => void)[] = [];

  constructor(private readonly debug = false) {
    void useSettings.persist.rehydrate();
    const s = snapshotSettings();
    const nav = navigator as Navigator & { deviceMemory?: number };
    const auto = startStep(isMobileDevice(), nav.hardwareConcurrency ?? 0, nav.deviceMemory ?? 0);
    const fixed = { high: 0, medium: 2, low: 4 } as const;
    this.pace = s.quality === "auto" ? new Pace(auto) : new Pace(fixed[s.quality], true);
    this.snap = { ...this.snap, sound: s.sound };
    this.sound.setEnabled(s.sound);
  }

  // ---------------------------------------------------------------- React side
  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
  snapshot = (): Snapshot => this.snap;
  private set(patch: Partial<Snapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.subs) fn();
  }

  attach(root: HTMLElement, video: HTMLVideoElement, canvas: HTMLCanvasElement): void {
    this.video = video;
    this.canvas = canvas;
    this.hud.attach(root);
    const on = <K extends keyof WindowEventMap>(t: K, fn: (e: WindowEventMap[K]) => void): void => {
      window.addEventListener(t, fn);
      this.cleanup.push(() => window.removeEventListener(t, fn));
    };
    on("resize", () => this.layout());
    on("blur", () => this.releaseAll());
    on("keydown", (e) => this.key(e, true));
    on("keyup", (e) => this.key(e, false));
    const vis = (): void => {
      if (document.hidden) this.pause();
    };
    document.addEventListener("visibilitychange", vis);
    // the "back" gesture of Android leaves the full screen first: the creatures must not go on behind the browser's bars
    const full = (): void => {
      if (!document.fullscreenElement) this.pause();
    };
    document.addEventListener("fullscreenchange", full);
    const idle = setInterval(() => {
      if (this.raf || this.aim.source !== "gyro") return;
      this.aim.update(IDLE_CHECK / 1000);
      this.hold();
    }, IDLE_CHECK);
    video.addEventListener("resize", this.layout);
    this.cleanup.push(() => {
      clearInterval(idle);
      document.removeEventListener("visibilitychange", vis);
      document.removeEventListener("fullscreenchange", full);
      video.removeEventListener("resize", this.layout);
    });
    if (this.debug) (window as unknown as { __ajina?: Runner }).__ajina = this;
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (e.code === "Space") {
      e.preventDefault();
      this.trigger("key", down);
    } else if (down && !e.repeat) {
      if (e.code === "KeyR") this.reload();
      else if (e.code === "KeyP" || e.code === "Escape") this.togglePause();
      else if (e.code === "KeyC") this.dodge();
    }
  }

  // ---------------------------------------------------------------- start
  /** From a tap: sensors, sound and full screen are only allowed there, so they are all asked for before the first await. */
  async start(mode: Mode): Promise<void> {
    if (this.snap.phase === "loading") return;
    this.mode = mode;
    if (!webglSupported()) {
      this.set({ phase: "nogl" });
      return;
    }
    const sensors = this.aim.start();
    this.playInSilentMode();
    this.sound.unlock();
    this.fullscreen();
    this.set({ phase: "loading", problem: null });
    const models = this.loadView(mode);
    // one question at a time: the camera is asked for after the sensors
    const source = await sensors;
    if (this.destroyed) return;
    this.set({ source });
    const problem = await this.openCamera();
    if (this.destroyed) return;
    if (problem) {
      // the help speaks of the browser's address bar
      void this.full?.then(() => document.fullscreenElement && document.exitFullscreen()).catch(() => undefined);
      this.set({ phase: "nocam", problem });
      return;
    }
    if ((await models) && !this.destroyed) this.set({ phase: "ready" });
  }

  /** the player goes on without the camera picture */
  async startWithoutCamera(): Promise<void> {
    this.set({ phase: "loading" });
    if ((await this.loadView(this.mode)) && !this.destroyed) this.set({ phase: "ready" });
  }

  private loadView(mode: Mode): Promise<boolean> {
    if (this.loading?.mode === mode) return this.loading.done;
    const before = this.loading?.done;
    const done = (async () => {
      await before;
      return this.makeView(mode);
    })();
    const entry = { mode, done };
    this.loading = entry;
    void done.then(() => {
      if (this.loading === entry) this.loading = null;
    });
    return done;
  }

  private async makeView(mode: Mode): Promise<boolean> {
    if (this.view && this.viewMode === mode) return true;
    this.view?.dispose();
    this.view = null;
    if (!this.canvas) return false;
    try {
      const { createView, viewStats } = await import("./view");
      const view = await createView(this.canvas, mode, this.pace.step.level);
      if (this.destroyed) {
        view.dispose();
        return false;
      }
      view.setTurn(this.hud.turn);
      this.view = view;
      this.viewMode = mode;
      this.stats = () => viewStats(view);
      return true;
    } catch {
      if (!this.destroyed) this.set({ phase: "nogl" });
      return false;
    }
  }

  /** null = the camera runs, otherwise what is wrong with it */
  private async openCamera(): Promise<CameraProblem | null> {
    if (this.cam && this.cam.track.readyState === "live") return null;
    try {
      const cam = await openRearCamera(this.pace.step.level === "low");
      if (this.destroyed) {
        stopStream(cam.stream);
        return null;
      }
      this.cam = cam;
      if (this.video) {
        this.video.srcObject = cam.stream;
        await this.video.play().catch(() => undefined);
      }
      this.set({ torch: cam.torch ? false : null, hasCamera: true });
      return null;
    } catch (e) {
      return classifyCameraError(e, detectEnv());
    }
  }

  /** iPhone stops the camera of a page that was in the background, Android may give it to another app */
  private wakeCamera(): Promise<void> {
    this.waking ??= this.reviveCamera().finally(() => (this.waking = null));
    return this.waking;
  }

  private async reviveCamera(): Promise<void> {
    if (!this.snap.hasCamera) return;
    const track = this.cam?.track;
    if (track?.readyState === "live" && !track.muted) {
      void this.video?.play().catch(() => undefined);
      return;
    }
    stopStream(this.cam?.stream);
    this.cam = null;
    // no camera any more: an empty dark room is better than a frozen picture
    if (await this.openCamera()) this.set({ hasCamera: false, torch: null });
  }

  /** From a tap. Android leaves the full screen when it asks for the camera, so it is asked for again here. */
  async go(): Promise<void> {
    const from = this.snap.phase;
    clearTimeout(this.hush);
    this.sound.resume();
    this.fullscreen();
    await this.wakeCamera();
    if (!this.destroyed && this.snap.phase === from) this.begin();
  }

  private begin(): void {
    this.sim = new Sim(this.mode, this.onEvent, (Math.random() * 2 ** 31) | 0);
    this.layout();
    this.releaseAll();
    this.countAt = performance.now();
    this.overAt = 0;
    this.set({ phase: "count", count: COUNT_FROM, result: null });
    void this.keepAwake();
    this.run();
  }

  // ---------------------------------------------------------------- frame
  private run(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private halt(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const { view, sim, aim } = this;
    if (!view || !sim) return;
    const ms = now - this.last;
    if (ms < MIN_FRAME) return;
    this.last = now;
    if (this.pace.frame(ms)) {
      view.setLevel(this.pace.step.level);
      this.layout();
    }
    const dt = Math.min(0.1, Math.max(0, ms / 1000));
    aim.update(dt);
    // a slow phone's sensor may wake up after the game has started
    if (aim.source !== this.snap.source) this.set({ source: aim.source });
    this.hold();
    const phase = this.snap.phase;
    if (phase === "count") this.count(now);
    else if (phase === "play") this.play(dt, now);
    this.hud.update(sim, aim, now);
    this.sound.update(sim, aim, dt);
    view.render(sim, aim, dt);
  };

  /** turns buttons and weapon when the phone is held sideways but the page cannot turn (rotation lock of the iPhone) */
  private hold(): void {
    if (this.hud.turnWith(this.aim.q)) this.view?.setTurn(this.hud.turn);
  }

  private count(now: number): void {
    const left = COUNT_FROM - Math.floor(Math.max(0, now - this.countAt) / 800);
    if (left > 0) {
      if (left !== this.snap.count) this.set({ count: left });
      return;
    }
    // straight ahead = where the player looks when it starts; after a pause the creatures stay where they were in the room
    if (this.sim?.player.time === 0) {
      this.aim.recenter();
      this.aim.update(0);
    }
    this.set({ phase: "play", count: 0 });
  }

  private play(dt: number, now: number): void {
    const { sim, aim, input } = this;
    if (!sim) return;
    const cp = Math.cos(aim.pitch);
    input.fx = Math.sin(aim.yaw) * cp;
    input.fy = Math.sin(aim.pitch);
    input.fz = -Math.cos(aim.yaw) * cp;
    input.trigger = this.triggers.size > 0 || this.tapped;
    this.tapped = false;
    if (aim.takeDodge() && now >= this.numbUntil) this.bodyDodge();
    sim.step(dt, input);
    input.reload = false;
    input.dodge = null;
    if (sim.player.over) {
      // the sim has stopped; the picture finishes the last blow
      for (const m of sim.monsters) {
        if (m.state === "strike") m.t = Math.min(m.t + dt, MONSTER.strike);
        else if (m.state === "dying") m.t = Math.min(m.t + dt, MONSTER.dying);
        m.flash = Math.max(0, m.flash - dt / 0.15);
      }
      if (!this.overAt) this.overAt = now;
      else if (now - this.overAt > OVER_HOLD * 1000) this.finish(sim.player);
    }
  }

  private onEvent = (e: SimEvent): void => {
    const sim = this.sim;
    if (!sim) return;
    this.view?.onEvent(e, sim);
    this.sound.onEvent(e, sim);
    this.hud.onEvent(e, sim);
    if (e.type === "strike" && this.buzz(160)) this.numbUntil = performance.now() + 160 + NUMB;
    else if (e.type === "kill") this.buzz(25);
  };

  /** false: this phone does not buzz for a page (iPhone) */
  private buzz(ms: number): boolean {
    try {
      return navigator.vibrate?.(ms) ?? false;
    } catch {
      return false;
    }
  }

  private finish(p: Readonly<Player>): void {
    const before = readBest(SLUG);
    if (p.score > before) writeBest(SLUG, p.score);
    this.set({
      phase: "over",
      result: {
        score: p.score,
        best: Math.max(before, p.score),
        record: p.score > before && p.score > 0,
        wave: p.wave,
        kills: p.kills,
        headshots: p.headshots,
        accuracy: p.shots ? Math.round((p.hits / p.shots) * 100) : 0,
        seconds: Math.round(p.time),
      },
    });
    this.releaseAll();
    this.hush = setTimeout(() => this.sound.suspend(), OVER_SOUND);
    this.halt();
    this.rest();
  }

  // ---------------------------------------------------------------- buttons
  trigger(id: number | string, on: boolean): void {
    if (on) {
      this.triggers.add(id);
      // not in the countdown: the shot would leave when the game starts
      this.tapped = this.snap.phase === "play";
    } else this.triggers.delete(id);
  }
  private releaseAll(): void {
    this.triggers.clear();
    this.tapped = false;
    this.input.reload = false;
    this.input.dodge = null;
  }
  drag(dx: number, dy: number): void {
    const w = this.canvas?.clientWidth || 1;
    this.aim.drag(dx, dy, DRAG_TURN / Math.max(w, 480));
  }
  reload(): void {
    this.input.reload = true;
  }
  dodge(): void {
    this.input.dodge ??= "button";
  }
  /** the short buzz tells the player that the phone felt his movement */
  private bodyDodge(): void {
    this.input.dodge = "body";
    this.hud.moved();
    this.buzz(20);
  }
  recenter(): void {
    this.aim.recenter();
  }

  private togglePause(): void {
    if (this.snap.phase === "pause") void this.resume();
    else this.pause();
  }

  pause(): void {
    if (this.snap.phase !== "play" && this.snap.phase !== "count") return;
    this.set({ phase: "pause" });
    this.releaseAll();
    this.sound.suspend();
    this.halt();
    this.rest();
  }

  /** pause and result: the screen may go dark. In Chrome a playing camera picture alone keeps it on; wakeCamera() starts it again */
  private rest(): void {
    this.video?.pause();
    this.letSleep();
  }

  private letSleep(): void {
    void this.lock?.release().catch(() => undefined);
    this.lock = null;
  }

  async resume(): Promise<void> {
    if (this.snap.phase !== "pause") return;
    this.sound.resume();
    this.fullscreen();
    await this.wakeCamera();
    if (this.destroyed || this.snap.phase !== "pause") return;
    this.countAt = performance.now();
    this.set({ phase: "count", count: COUNT_FROM });
    void this.keepAwake();
    this.run();
  }

  async toggleTorch(): Promise<void> {
    if (!this.cam || this.snap.torch === null) return;
    const torch = await setTorch(this.cam.track, !this.snap.torch);
    this.set({ torch });
  }

  toggleSound(): void {
    const sound = !this.snap.sound;
    useSettings.getState().set({ sound });
    this.sound.setEnabled(sound);
    this.set({ sound });
  }

  // ---------------------------------------------------------------- screen
  private layout = (): void => {
    const { canvas, video } = this;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const fov = coverFov(video?.videoWidth ?? 0, video?.videoHeight ?? 0, w, h);
    this.view?.resize(w, h, Math.min(this.pace.step.ratio, window.devicePixelRatio || 1), fov);
    this.hud.resize(w, h, fov);
  };

  private fullscreen(): void {
    if (!isMobileDevice() || !document.fullscreenEnabled) return;
    const el = document.documentElement;
    this.full = (async () => {
      try {
        if (!document.fullscreenElement) await el.requestFullscreen?.({ navigationUI: "hide" });
        // Android turns the page by itself after this; the iPhone has neither, there the player turns the phone
        await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape");
      } catch {
        /* not supported: the game works in any orientation */
      }
    })();
  }

  /** iPhone: sound also with the side switch on silent (Safari 17+) */
  private playInSilentMode(): void {
    const s = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (s) s.type = "playback";
  }

  private async keepAwake(): Promise<void> {
    if (this.lock && !this.lock.released) return;
    try {
      this.lock = (await navigator.wakeLock?.request("screen")) ?? null;
      // paused or left before the answer came
      if (!this.raf) this.letSleep();
    } catch {
      /* not supported */
    }
  }

  /** for the debug line (?debug=1) */
  debugLine(): string {
    const s = this.pace.step;
    const v = this.stats?.();
    return `${this.pace.fps.toFixed(0)} fps · ${v?.calls ?? 0}/${((v?.triangles ?? 0) / 1000).toFixed(0)}k · ${s.level} ×${s.ratio} · ${this.aim.source} · yaw ${((this.aim.yaw * 180) / Math.PI).toFixed(0)}° · ${this.video?.videoWidth ?? 0}×${this.video?.videoHeight ?? 0}`;
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.hush);
    this.halt();
    for (const fn of this.cleanup) fn();
    this.cleanup.length = 0;
    this.aim.stop();
    this.sound.dispose();
    this.view?.dispose();
    this.view = null;
    stopStream(this.cam?.stream);
    if (this.video) this.video.srcObject = null;
    this.letSleep();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    try {
      screen.orientation?.unlock?.();
    } catch {
      /* was not locked */
    }
    this.subs.clear();
  }
}
