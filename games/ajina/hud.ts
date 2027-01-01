// The numbers, bars and arrows over the picture. Written straight into the DOM (only when something changed): React does not render
// while the game runs. Stage.tsx draws the elements once, they are found here by their data-h name.

import { MAX_MONSTERS, type AimView, type Monster, type Player, type Quat, type SimEvent, type SimView, type Turn } from "./config";
import { threat } from "./sim";

const TAU = Math.PI * 2;
const HIT_MS = 110;
const MOVED_MS = 260;
/** so many times the player is told to dodge; who has dodged twice knows it */
const HINTS = 6;
const LEARNED = 2;
/** arrows circle around the crosshair at this share of the screen's shorter side */
const RING = 0.36;

/** the phone must be turned this far from the way it was held before the buttons follow: at 45 degrees they would flicker */
const TURN_FROM = (60 * Math.PI) / 180;
/** looking steeply up or down "upright" means nothing (part of "up" that must lie in the picture) */
const TURN_FLAT = 0.5;
/** CSS px: narrower than this the dodge button does not fit beside the reload button */
const NARROW = 440;

const wrap = (a: number): number => a - TAU * Math.round(a / TAU);

/** How many quarter turns (clockwise) "up" in the room is away from "up" on the page. 0 unless the page cannot turn with the phone. */
export function turnOf(q: Readonly<Quat>, last: Turn): Turn {
  const x = 2 * (q.x * q.y + q.w * q.z);
  const y = 1 - 2 * (q.x * q.x + q.z * q.z);
  if (Math.hypot(x, y) < TURN_FLAT) return last;
  const a = Math.atan2(x, y);
  if (Math.abs(wrap(a - (last * TAU) / 4)) < TURN_FROM) return last;
  return (((Math.round(a / (TAU / 4)) % 4) + 4) % 4) as Turn;
}

export class Hud {
  private el = new Map<string, HTMLElement>();
  private seen = new Map<string, string>();
  private arrows: HTMLElement[] = [];
  private w = 1;
  private h = 1;
  private halfFov = 0.5;
  private fov = 50;
  private root: HTMLElement | null = null;
  turn: Turn = 0;
  private hitUntil = 0;
  private movedUntil = 0;
  private hints = 0;
  private dodged = 0;
  private sayUntil = 0;
  private now = 0;

  attach(root: HTMLElement): void {
    this.root = root;
    this.el.clear();
    this.seen.clear();
    for (const e of root.querySelectorAll<HTMLElement>("[data-h]")) this.el.set(e.dataset.h ?? "", e);
    this.arrows = [];
    for (let i = 0; i < MAX_MONSTERS; i++) {
      const a = this.el.get(`arrow${i}`);
      if (a) this.arrows.push(a);
    }
  }

  resize(w: number, h: number, fovDeg: number): void {
    this.w = w;
    this.h = h;
    this.fov = fovDeg;
    this.root?.style.setProperty("--aj-w", `${w}px`);
    this.root?.style.setProperty("--aj-h", `${h}px`);
    this.fit();
  }

  /** true = the phone is held another way now */
  turnWith(q: Readonly<Quat>): boolean {
    const t = turnOf(q, this.turn);
    if (t === this.turn) return false;
    this.turn = t;
    this.fit();
    return true;
  }

  private fit(): void {
    const half = Math.tan((this.fov * Math.PI) / 360);
    const sideways = this.turn % 2 === 1;
    this.halfFov = Math.atan(sideways ? half : half * (this.w / this.h));
    if (!this.root) return;
    this.root.dataset.turn = String(this.turn);
    this.root.dataset.narrow = (sideways ? this.h : this.w) < NARROW ? "1" : "0";
  }

  private text(name: string, value: string): void {
    if (this.seen.get(name) === value) return;
    this.seen.set(name, value);
    const e = this.el.get(name);
    if (e) e.textContent = value;
  }

  private attr(name: string, key: string, value: string): void {
    const id = `${name}.${key}`;
    if (this.seen.get(id) === value) return;
    this.seen.set(id, value);
    const e = this.el.get(name);
    if (e) e.dataset[key] = value;
  }

  private scaleX(name: string, v: number): void {
    const s = `scaleX(${v.toFixed(2)})`;
    const id = `${name}.sx`;
    if (this.seen.get(id) === s) return;
    this.seen.set(id, s);
    const e = this.el.get(name);
    if (e) e.style.transform = s;
  }

  /** big text in the middle for `ms` */
  say(text: string, ms: number): void {
    this.text("say", text);
    this.attr("say", "on", "1");
    this.sayUntil = this.now + ms;
  }

  /** the phone felt a dodge with the body: the button lights up, although nobody pressed it */
  moved(): void {
    this.attr("dodge", "moved", "1");
    this.movedUntil = this.now + MOVED_MS;
  }

  private restart(name: string): void {
    const e = this.el.get(name);
    for (const a of e?.getAnimations?.() ?? []) {
      a.cancel();
      a.play();
    }
  }

  onEvent(e: Readonly<SimEvent>, sim: SimView): void {
    if (e.type === "hit") {
      this.attr("cross", "hit", e.head ? "head" : "body");
      this.hitUntil = this.now + HIT_MS;
    } else if (e.type === "kill") {
      const c = sim.player.combo;
      this.text("pop", `${e.head ? "Boshga! " : ""}+${e.value}${c > 1 ? `  ×${c}` : ""}`);
      this.restart("pop");
    } else if (e.type === "strike") {
      this.restart("blood");
    } else if (e.type === "windup") {
      if (this.dodged >= LEARNED || this.hints >= HINTS) return;
      this.hints++;
      this.say("Chap bering!", 800);
    } else if (e.type === "dodge") {
      this.dodged++;
      this.text("pop", e.value > 0 ? `Zo‘r chap berdingiz! +${e.value}` : "Chap berdingiz!");
      this.restart("pop");
    } else if (e.type === "wave") {
      this.say(`${e.value}-to‘lqin`, 1500);
    }
  }

  private arrow(a: HTMLElement, i: number, m: Monster, yaw: number): void {
    const t = threat(m);
    const d = wrap(m.az - yaw);
    const outside = Math.abs(d) > this.halfFov * 0.92;
    const above = m.ceiling && (m.state === "portal" || m.state === "emerge");
    const show = t > 0 && (outside || above);
    const id = `a${i}`;
    if (!show) {
      if (this.seen.get(id) !== "") {
        this.seen.set(id, "");
        a.dataset.on = "0";
      }
      return;
    }
    const ang = outside ? d : 0;
    const r = Math.min(this.w, this.h) * RING;
    const key = `${(Math.sin(ang) * r * 1.25).toFixed(0)},${(-Math.cos(ang) * r).toFixed(0)},${((ang * 180) / Math.PI).toFixed(0)},${t.toFixed(1)}`;
    if (this.seen.get(id) === key) return;
    this.seen.set(id, key);
    const [x, y, deg] = key.split(",");
    a.style.transform = `translate(${x}px,${y}px) rotate(${deg}deg) scale(${(0.8 + t * 0.6).toFixed(2)})`;
    a.dataset.on = "1";
    a.dataset.hot = t > 0.66 ? "2" : t > 0.33 ? "1" : "0";
  }

  update(sim: SimView, aim: AimView, now: number): void {
    this.now = now;
    const p: Readonly<Player> = sim.player;
    this.scaleX("hp", Math.max(0, p.hp / p.hpMax));
    this.attr("hpbox", "low", p.hp <= 35 ? "1" : "0");
    this.text("score", String(p.score));
    this.text("wave", String(p.wave));
    this.text("ammo", p.reload >= 0 ? "···" : String(p.ammo));
    this.scaleX("ammobar", p.reload >= 0 ? p.reload : p.ammo / p.clip);
    this.attr("ammobox", "low", p.reload < 0 && p.ammo <= 6 ? "1" : "0");
    this.scaleX("dodgebar", p.dodge);
    this.attr("dodge", "ready", p.dodge < 1 ? "0" : "1");
    if (now > this.movedUntil) this.attr("dodge", "moved", "0");
    if (now > this.hitUntil) this.attr("cross", "hit", "");
    if (now > this.sayUntil) this.attr("say", "on", "0");
    for (let i = 0; i < this.arrows.length; i++) this.arrow(this.arrows[i], i, sim.monsters[i], aim.yaw);
  }
}
