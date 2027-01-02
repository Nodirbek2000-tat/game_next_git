// Ajina ovi: the game itself. Pure and deterministic (no three.js, no DOM, no clock, own random generator): the same seed and the
// same inputs always give the same game, so it can be played by a bot in the tests.
//
// Per-frame code allocates nothing: all creatures live in a fixed pool and one event object is reused, because a garbage
// collection in the middle of a fight is a visible stutter on a cheap phone.

import { DODGE, EYE_HEIGHT, MAX_MONSTERS, MONSTER, PLAYER, WEAPON } from "./config";
import type { Mode, Monster, Player, SimApi, SimEvent, SimEventType, SimInput } from "./config";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const DEFAULT_SEED = 20270101;

/** a longer step (hidden tab, a stall) is cut to this: the game waits for the player instead of killing him meanwhile */
const MAX_DT = 0.1;
const PIECE = 1 / 60;
/** sums of 1/60 and 1/7.5 are not exact: a shot due "now" must not slip to the next piece */
const EPS = 1e-9;

// waves
const WAVE_BASE = 2;
const WAVE_MAX = 8;
const BREAK = 4;
const FIRST_SPAWN = 1.5;
const WAVE_FIRST_SPAWN = 0.5;
/** seconds between two portals, shorter every wave */
const GAP_FIRST = 6;
const GAP_STEP = 0.35;
const GAP_MIN = 2;
/** after a kill the next portal waits at least this long: the silence is what makes the next one frightening. With nobody around at most QUIET_MAX */
const KILL_PAUSE = 2.6;
const QUIET_MAX = 3.4;
/** from this wave on two of them at once */
const PAIR_FROM_WAVE = 4;
/** they stay few, so each of them grows: this is what finally beats a good player */
const SPEED_STEP = 0.08;
const SPEED_CAP = 1.2;
const HP_STEP = 0.2;
const HP_CAP = 2.5;
const SPEED_SPREAD = 0.08;
const SCALE_MIN = 0.92;
const SCALE_MAX = 1.08;
/** tun: slower creatures, but the portal warns for a shorter time */
const NIGHT_SPEED = 0.9;
const NIGHT_PORTAL = 0.7;

// where they come from
export const CEILING = 2.5;
const WALL_PORTAL_Y = 1;
const CEILING_SHARE = 0.25;
const CEILING_NEAR = 2;
const CEILING_FAR = 2.8;
const FIRST_CONE = 25 * DEG;
const SECOND_CONE = 60 * DEG;
/** the two halves of "anywhere": in view or a turn away, and behind the back. The margin keeps "behind" clearly behind. */
const BEHIND = 110 * DEG;
const BEHIND_MARGIN = 2 * DEG;
const BEHIND_SHARE = 1 / 3;
const BEHIND_SHARE_EARLY = 0.15;
const BEHIND_FROM_WAVE = 3;
/** two creatures never come from (nearly) the same direction */
const SEPARATION = 50 * DEG;
const HEADING_TRIES = 24;
const SCAN_STEPS = 72;

// movement
const FALL_TIME = 0.7;
const GRAVITY = (2 * CEILING) / (FALL_TIME * FALL_TIME);
/** metres it walks out of the wall while it emerges */
const EMERGE_WALK = 0.35;
/** the speed swings this much within a step; LURCH_FIX keeps the mean at Monster.speed */
const LURCH = 0.45;
const LURCH_FIX = 1 / Math.sqrt(1 - LURCH * LURCH);
const SWAY = 3.5 * DEG;
const SWAY_PERIOD_MIN = 2.8;
const SWAY_PERIOD_MAX = 4.2;
const SWAY_BLEND = 4;
const FOOT_SIDE = 0.12;
const GROWL_MIN = 2;
const GROWL_MAX = 6;
const GROWL_GAP = 0.8;
const MOUTH_Y = 1.7;

// the attack
const MAX_ATTACKERS = 2;
const WAIT_DIST = MONSTER.reach + 0.5;
const BACK_DIST = MONSTER.reach + 0.9;
/** part of "strike" it stands still after the blow before it steps back */
const BACK_AFTER = 0.3;
/** seconds before the same creature attacks again after a blow or after it was thrown back: long in the first wave (a beginner finds his feet), then shorter */
const REST_FIRST = 3.2;
const REST_STEP = 0.45;
const REST_MIN = 0.3;
const DODGE_EARLY = 0.15;
const PUSH_BACK = 0.35;
const STAGGER_WINDOW = 0.6;
/** more damage than this during one windup breaks the attack */
const WINDUP_BREAK = 28;
/** hits remembered per creature: more than the weapon can land within STAGGER_WINDOW */
const HIT_MEMORY = 8;
const FLASH_TIME = 0.15;

// score
const KILL_POINTS = 100;
const HEAD_POINTS = 50;
const COMBO_CAP = 10;
const COMBO_STEP = 0.1;

/** What only the sim needs to know about a creature. */
interface Brain {
  swayPhase: number;
  swayRate: number;
  fallSpeed: number;
  /** `dist` when the current scripted move (emerge, strike, stagger) began */
  from: number;
  /** `walked` at which the next foot comes down; the feet alternate */
  nextStep: number;
  foot: number;
  growlIn: number;
  rest: number;
  /** holds one of the MAX_ATTACKERS places: only then it may come closer than WAIT_DIST */
  attacker: boolean;
  windupDamage: number;
  readonly hitAt: Float64Array;
  readonly hitDamage: Float64Array;
  hitNext: number;
}

const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (k: number): number => k * k * (3 - 2 * k);

const isLive = (m: Monster): boolean => m.state !== "free" && m.state !== "dying";
const isHittable = (m: Monster): boolean => isLive(m) && m.state !== "portal";

const waveSize = (w: number): number => Math.min(WAVE_MAX, WAVE_BASE + Math.floor(w / 2));
const waveCrowd = (w: number): number => (w < PAIR_FROM_WAVE ? 1 : MAX_MONSTERS);
const waveGap = (w: number): number => Math.max(GAP_MIN, GAP_FIRST - GAP_STEP * (w - 1));
const waveRest = (w: number): number => Math.max(REST_MIN, REST_FIRST - REST_STEP * (w - 1));

/** Distance along the ray (from the origin, unit direction) to the ball; Infinity = missed or behind. */
function rayBall(dx: number, dy: number, dz: number, x: number, y: number, z: number, r: number): number {
  const b = dx * x + dy * y + dz * z;
  const c = x * x + y * y + z * z - r * r;
  if (c <= 0) return 0;
  const disc = b * b - c;
  return b <= 0 || disc < 0 ? Infinity : b - Math.sqrt(disc);
}

/** The same for an upright capsule: axis at (x, z) from y0 to y1. */
function rayCapsule(dx: number, dy: number, dz: number, x: number, y0: number, y1: number, z: number, r: number): number {
  const a = dx * dx + dz * dz;
  if (a < EPS) return Math.min(rayBall(dx, dy, dz, x, y0, z, r), rayBall(dx, dy, dz, x, y1, z, r));
  const b = dx * x + dz * z;
  const disc = b * b - a * (x * x + z * z - r * r);
  if (disc < 0) return Infinity; // misses the endless cylinder, so also both round ends
  const t = Math.max(0, (b - Math.sqrt(disc)) / a);
  const y = dy * t;
  if (y < y0) return rayBall(dx, dy, dz, x, y0, z, r);
  if (y > y1) return rayBall(dx, dy, dz, x, y1, z, r);
  return b <= 0 ? Infinity : t;
}

/** How urgent a creature is, for the arrows at the edge of the screen: 0 = nothing (free, dying, a portal just opening), 1 = it strikes. */
export function threat(m: Monster): number {
  const near = clamp01((MONSTER.spawnMax - m.dist) / (MONSTER.spawnMax - MONSTER.reach));
  if (m.state === "strike") return 1;
  if (m.state === "windup") return 0.8 + 0.2 * clamp01(m.t / MONSTER.windup);
  if (m.state === "walk") return 0.25 + 0.5 * near;
  if (m.state === "stagger") return 0.2 + 0.4 * near;
  if (m.state === "emerge") return 0.2 + 0.2 * near;
  return m.state === "portal" ? 0.2 * clamp01(m.t / MONSTER.portal) : 0;
}

/** Only creates the objects: spawn() fills in the rest before the creature is seen. */
function newMonster(id: number): Monster {
  return {
    id, state: "free", t: 0,
    az: 0, dist: MONSTER.spawnMax, y: 0, ceiling: false, portalAz: 0, portalDist: MONSTER.spawnMax,
    hp: 0, hpMax: MONSTER.hp, speed: MONSTER.speed, scale: 1,
    walked: 0, flash: 0, lean: 0,
  };
}

function newBrain(): Brain {
  return {
    swayPhase: 0, swayRate: 1, fallSpeed: 0,
    from: 0, nextStep: MONSTER.stride, foot: 1, growlIn: 0,
    rest: 0, attacker: false, windupDamage: 0,
    hitAt: new Float64Array(HIT_MEMORY).fill(-Infinity), hitDamage: new Float64Array(HIT_MEMORY), hitNext: 0,
  };
}

export class Sim implements SimApi {
  readonly monsters: readonly Monster[];
  readonly player: Player = {
    hp: PLAYER.hp, hpMax: PLAYER.hp, ammo: WEAPON.clip, clip: WEAPON.clip, reload: -1,
    dodge: 1, score: 0, combo: 0, bestCombo: 0, kills: 0, headshots: 0, shots: 0, hits: 0,
    wave: 1, time: 0, over: false,
  };

  private readonly brains: readonly Brain[];
  private readonly event: SimEvent = { type: "shot", id: -1, x: 0, y: 0, z: 0, value: 0, head: false };
  private rng: number;

  private started = false;
  /** creatures of this wave that have not come yet / seconds to the next portal / seconds left of the break (0 = no break) */
  private left = 0;
  private spawnIn = FIRST_SPAWN;
  private breakLeft = 0;
  private spawned = 0;
  private growlAt = -Infinity;
  private dodgeAt = -Infinity;
  /** the last dodge was made with the body */
  private dodgedByBody = false;

  /** seconds until the next shot may leave; its fraction is kept, so the rate is right at any frame rate */
  private cooldown = 0;
  private reloadLeft = 0;
  private clicked = false;
  /** last good view direction and heading (straight up or down there is no heading) */
  private dx = 0;
  private dy = 0;
  private dz = -1;
  private yaw = 0;
  private rayHead = false;

  constructor(
    readonly mode: Mode,
    private readonly emit: (e: SimEvent) => void,
    seed = DEFAULT_SEED,
  ) {
    this.rng = seed | 0;
    this.monsters = Array.from({ length: MAX_MONSTERS }, (_, i) => newMonster(i));
    this.brains = Array.from({ length: MAX_MONSTERS }, newBrain);
  }

  step(dt: number, input: Readonly<SimInput>): void {
    if (this.player.over) return;
    // also with a zero step: the aim module reports a movement of the body only once
    if (input.dodge) this.dodge(input.dodge === "body");
    this.readAim(input);
    if (!(dt > 0)) return;
    const total = Math.min(dt, MAX_DT);
    const n = Math.ceil(total / PIECE - EPS);
    const h = total / n;
    for (let i = 0; i < n && !this.player.over; i++) this.piece(h, input);
  }

  private piece(h: number, input: Readonly<SimInput>): void {
    if (!this.started) {
      this.started = true;
      this.startWave(1);
      this.spawnIn = FIRST_SPAWN;
    }
    this.player.dodge = Math.min(1, this.player.dodge + h / DODGE.recharge);
    this.updateGun(h, input);
    this.updateWave(h);
    for (let i = 0; i < this.monsters.length && !this.player.over; i++) this.updateMonster(this.monsters[i], this.brains[i], h);
    if (!this.player.over) this.player.time += h;
  }

  /** mulberry32 */
  private rand(a: number, b: number): number {
    this.rng = (this.rng + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rng ^ (this.rng >>> 15), 1 | this.rng);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (b - a) * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }

  private send(type: SimEventType, id = -1, value = 0, head = false, x = 0, y = 0, z = 0): void {
    const e = this.event;
    e.type = type;
    e.id = id;
    e.value = value;
    e.head = head;
    e.x = x;
    e.y = y;
    e.z = z;
    this.emit(e);
  }

  private readAim(input: Readonly<SimInput>): void {
    const len = Math.hypot(input.fx, input.fy, input.fz);
    if (!(len > 1e-6) || len === Infinity) return; // broken sensor value: keep the last direction
    this.dx = input.fx / len;
    this.dy = input.fy / len;
    this.dz = input.fz / len;
    if (Math.hypot(this.dx, this.dz) > 0.05) this.yaw = Math.atan2(this.dx, -this.dz);
  }

  // ------------------------------------------------------------------------------------------------------------- waves

  private startWave(w: number): void {
    this.player.wave = w;
    this.left = waveSize(w);
    this.spawnIn = WAVE_FIRST_SPAWN;
    this.send("wave", -1, w);
  }

  private updateWave(h: number): void {
    if (this.breakLeft > 0) {
      this.breakLeft -= h;
      if (this.breakLeft <= EPS) {
        this.breakLeft = 0;
        this.startWave(this.player.wave + 1);
      }
      return;
    }
    let live = 0;
    let free = -1;
    for (let i = 0; i < this.monsters.length; i++) {
      if (isLive(this.monsters[i])) live++;
      else if (free < 0 && this.monsters[i].state === "free") free = i;
    }
    if (this.left === 0) {
      if (live > 0) return;
      this.breakLeft = BREAK;
      this.player.hp = Math.min(this.player.hpMax, this.player.hp + PLAYER.healPerWave);
      return;
    }
    this.spawnIn -= h;
    if (live === 0 && this.spawned > 0) this.spawnIn = Math.min(this.spawnIn, QUIET_MAX);
    if (this.spawnIn > 0 || live >= waveCrowd(this.player.wave) || free < 0) return;
    this.spawn(this.monsters[free], this.brains[free]);
  }

  private spawn(m: Monster, b: Brain): void {
    const w = this.player.wave;
    m.ceiling = w > 1 && this.rand(0, 1) < CEILING_SHARE;
    m.az = this.pickHeading();
    // from behind it starts in the far half of its range: turning around takes time
    const far = Math.abs(wrap(m.az - this.yaw)) > BEHIND ? 0.5 : 0;
    const near = m.ceiling ? CEILING_NEAR : MONSTER.spawnMin;
    const most = m.ceiling ? CEILING_FAR : MONSTER.spawnMax;
    m.dist = near + (most - near) * this.rand(far, 1);
    m.portalAz = m.az;
    m.portalDist = m.dist;
    m.y = m.ceiling ? CEILING : 0;
    m.hpMax = Math.round(MONSTER.hp * (1 + Math.min(HP_CAP, HP_STEP * (w - 1))));
    m.hp = m.hpMax;
    m.speed = MONSTER.speed * (1 + Math.min(SPEED_CAP, SPEED_STEP * (w - 1))) * this.rand(1 - SPEED_SPREAD, 1 + SPEED_SPREAD);
    if (this.mode === "tun") m.speed *= NIGHT_SPEED;
    m.scale = this.rand(SCALE_MIN, SCALE_MAX);
    m.walked = 0;
    m.flash = 0;
    m.lean = 0;

    b.swayPhase = this.rand(0, TAU);
    b.swayRate = TAU / this.rand(SWAY_PERIOD_MIN, SWAY_PERIOD_MAX);
    b.fallSpeed = 0;
    b.nextStep = MONSTER.stride;
    b.foot = 1;
    b.growlIn = this.rand(0.3, GROWL_MIN);
    b.rest = 0;
    b.attacker = false;
    b.hitAt.fill(-Infinity);

    this.left--;
    this.spawned++;
    this.spawnIn = waveGap(w);
    this.enter(m, b, "portal");
    const y = (m.ceiling ? CEILING : WALL_PORTAL_Y) - EYE_HEIGHT;
    this.send("portal", m.id, 0, false, Math.sin(m.az) * m.dist, y, -Math.cos(m.az) * m.dist);
  }

  /** A heading relative to where the player looks now, never close to another creature's. */
  private pickHeading(): number {
    let lo = 0;
    let hi = BEHIND;
    if (this.spawned === 0) hi = FIRST_CONE;
    else if (this.spawned === 1) hi = SECOND_CONE;
    else if (this.rand(0, 1) < (this.player.wave < BEHIND_FROM_WAVE ? BEHIND_SHARE_EARLY : BEHIND_SHARE)) {
      lo = BEHIND + BEHIND_MARGIN;
      hi = Math.PI;
    }
    for (let i = 0; i < HEADING_TRIES; i++) {
      const side = this.rand(0, 1) < 0.5 ? -1 : 1;
      const az = wrap(this.yaw + side * this.rand(lo, hi));
      if (this.separation(az) >= SEPARATION) return az;
    }
    // that part of the room is taken: the emptiest direction. With 3 others there is always one more than 50 degrees away.
    const start = this.rand(0, TAU);
    let best = start;
    let bestGap = -1;
    for (let i = 0; i < SCAN_STEPS; i++) {
      const az = start + (i * TAU) / SCAN_STEPS;
      const gap = this.separation(az);
      if (gap <= bestGap) continue;
      best = az;
      bestGap = gap;
    }
    return wrap(best);
  }

  /** the smallest angle to a live creature */
  private separation(az: number): number {
    let gap = Math.PI;
    for (let i = 0; i < this.monsters.length; i++) {
      if (isLive(this.monsters[i])) gap = Math.min(gap, Math.abs(wrap(this.monsters[i].az - az)));
    }
    return gap;
  }

  // ------------------------------------------------------------------------------------------------------------- creatures

  private enter(m: Monster, b: Brain, state: Monster["state"]): void {
    m.state = state;
    m.t = 0;
    b.from = m.dist;
  }

  private updateMonster(m: Monster, b: Brain, h: number): void {
    if (m.state === "free") return;
    m.t += h;
    m.flash = Math.max(0, m.flash - h / FLASH_TIME);
    if (m.state !== "portal") {
      this.fall(m, b, h);
      this.sway(m, b, h);
    }
    switch (m.state) {
      case "portal":
        if (m.t < MONSTER.portal * (this.mode === "tun" ? NIGHT_PORTAL : 1)) return;
        this.enter(m, b, "emerge");
        this.send("emerge", m.id);
        return;
      case "emerge":
        if (!m.ceiling) this.moveTo(m, b, b.from - EMERGE_WALK * smooth(clamp01(m.t / MONSTER.emerge)));
        if (m.t >= MONSTER.emerge && m.y <= 0) this.enter(m, b, "walk");
        break;
      case "walk":
        this.walk(m, b, h);
        break;
      case "windup":
        if (m.t >= MONSTER.windup) this.blow(m, b);
        return;
      case "strike": {
        const k = clamp01((m.t / MONSTER.strike - BACK_AFTER) / (1 - BACK_AFTER));
        m.dist = b.from + (Math.max(b.from, BACK_DIST) - b.from) * smooth(k);
        if (m.t < MONSTER.strike) return;
        b.attacker = false;
        b.rest = waveRest(this.player.wave);
        this.enter(m, b, "walk");
        return;
      }
      case "stagger": {
        const back = 1 - clamp01(m.t / MONSTER.stagger);
        // never back through the wall it came from
        const wall = m.ceiling ? MONSTER.spawnMax : m.portalDist;
        m.dist = Math.max(b.from, Math.min(wall, b.from + PUSH_BACK * (1 - back * back)));
        if (m.t >= MONSTER.stagger && m.y <= 0) {
          b.hitAt.fill(-Infinity); // the next throw needs new hits, or steady fire would hold it forever
          this.enter(m, b, "walk");
        }
        return;
      }
      case "dying":
        if (m.t >= MONSTER.dying) m.state = "free";
        return;
    }
    this.growl(m, b, h);
  }

  /** Independent of the state: a creature shot in the air still has to come down. */
  private fall(m: Monster, b: Brain, h: number): void {
    if (m.y <= 0) return;
    m.y -= b.fallSpeed * h + 0.5 * GRAVITY * h * h;
    b.fallSpeed += GRAVITY * h;
    if (m.y > EPS) return;
    m.y = 0;
    b.fallSpeed = 0;
    if (m.state !== "dying") this.send("land", m.id);
  }

  /** `az` moves by the change of `lean`, so it never jumps when the swaying starts or stops. */
  private sway(m: Monster, b: Brain, h: number): void {
    b.swayPhase += b.swayRate * h;
    const aim = m.state === "walk" ? Math.sin(b.swayPhase) : 0;
    const lean = m.lean + (aim - m.lean) * Math.min(1, SWAY_BLEND * h);
    m.az += (lean - m.lean) * SWAY;
    m.lean = lean;
  }

  private growl(m: Monster, b: Brain, h: number): void {
    b.growlIn -= h;
    if (b.growlIn > 0 || this.player.time - this.growlAt < GROWL_GAP) return;
    this.growlAt = this.player.time;
    b.growlIn = this.rand(GROWL_MIN, GROWL_MAX);
    const y = m.y + MOUTH_Y * m.scale - EYE_HEIGHT;
    this.send("growl", m.id, 0, false, Math.sin(m.az) * m.dist, y, -Math.cos(m.az) * m.dist);
  }

  private walk(m: Monster, b: Brain, h: number): void {
    b.rest = Math.max(0, b.rest - h);
    if (!b.attacker && b.rest <= 0 && m.dist <= WAIT_DIST + EPS && this.attackers() < MAX_ATTACKERS) b.attacker = true;
    const goal = b.attacker ? MONSTER.reach : WAIT_DIST;
    if (m.dist > goal + EPS) {
      const v = m.speed * LURCH_FIX * (1 + LURCH * Math.sin((TAU * m.walked) / MONSTER.stride));
      this.moveTo(m, b, Math.max(goal, m.dist - v * h));
    } else if (b.attacker) {
      b.windupDamage = 0;
      this.enter(m, b, "windup");
      this.send("windup", m.id);
    }
  }

  private attackers(): number {
    let n = 0;
    for (let i = 0; i < this.brains.length; i++) if (this.brains[i].attacker) n++;
    return n;
  }

  /** On its own feet towards the player: counts the metres and puts the feet down. */
  private moveTo(m: Monster, b: Brain, dist: number): void {
    m.walked += Math.max(0, m.dist - dist);
    m.dist = dist;
    if (m.walked < b.nextStep) return;
    b.nextStep += MONSTER.stride;
    b.foot = -b.foot;
    const s = Math.sin(m.az);
    const c = Math.cos(m.az);
    const side = b.foot * FOOT_SIDE * m.scale;
    this.send("step", m.id, 0, false, s * m.dist + c * side, -EYE_HEIGHT, -c * m.dist + s * side);
  }

  private dodge(body: boolean): void {
    const p = this.player;
    if (!body) {
      if (p.dodge < 1) return;
      p.dodge = 0;
    }
    this.dodgeAt = p.time;
    this.dodgedByBody = body;
  }

  private blow(m: Monster, b: Brain): void {
    const p = this.player;
    const since = Math.max(m.t, DODGE_EARLY);
    this.enter(m, b, "strike");
    if (p.time - this.dodgeAt <= since) {
      const points = this.dodgedByBody ? DODGE.points : 0;
      p.score += points;
      this.send("dodge", m.id, points);
      return;
    }
    p.hp = Math.max(0, p.hp - MONSTER.damage);
    p.combo = 0;
    this.send("strike", m.id, MONSTER.damage);
    if (p.hp > 0) return;
    p.over = true;
    this.send("over");
  }

  // ------------------------------------------------------------------------------------------------------------- weapon

  private startReload(): void {
    this.reloadLeft = WEAPON.reload;
    this.player.reload = 0;
    this.send("reload", -1, WEAPON.reload);
  }

  private updateGun(h: number, input: Readonly<SimInput>): void {
    const p = this.player;
    if (this.reloadLeft > 0) {
      this.reloadLeft -= h;
      p.reload = clamp01(1 - this.reloadLeft / WEAPON.reload);
      if (this.reloadLeft <= EPS) {
        this.reloadLeft = 0;
        p.reload = -1;
        p.ammo = p.clip;
        this.send("reloaded");
      }
    } else if (input.reload && p.ammo < p.clip) this.startReload();

    if (!input.trigger) this.clicked = false;
    else if (this.cooldown <= EPS) {
      if (p.ammo === 0) this.click();
      else if (this.reloadLeft <= 0) {
        this.cooldown += 1 / WEAPON.rate;
        this.shoot();
      }
    }
    this.cooldown -= h;
    // the fraction is kept only within one burst, otherwise quick tapping would shoot faster than holding
    if (this.cooldown < 0 && (!input.trigger || p.ammo === 0 || this.reloadLeft > 0)) this.cooldown = 0;
  }

  private click(): void {
    if (!this.clicked) this.send("empty");
    this.clicked = true;
    if (this.reloadLeft <= 0) this.startReload();
  }

  private shoot(): void {
    const p = this.player;
    p.ammo--;
    p.shots++;
    let best = -1;
    let bestT: number = WEAPON.range;
    let head = false;
    for (let i = 0; i < this.monsters.length; i++) {
      if (!isHittable(this.monsters[i])) continue;
      const t = this.trace(this.monsters[i]);
      if (t >= bestT) continue;
      best = i;
      bestT = t;
      head = this.rayHead;
    }
    let x = this.dx * bestT;
    let y = this.dy * bestT;
    let z = this.dz * bestT;
    if (best < 0) {
      this.send("shot", -1, 0, false, x, y, z);
      return;
    }
    // the shapes were enlarged for the bullet: pull the point back onto the real surface, or the sparks hang in the air
    const m = this.monsters[best];
    const cx = Math.sin(m.az) * m.dist;
    const cz = -Math.cos(m.az) * m.dist;
    const feet = m.y - EYE_HEIGHT;
    const r = (head ? MONSTER.head.r : MONSTER.body.r) * m.scale;
    const low = feet + (head ? MONSTER.head.y : MONSTER.body.y0) * m.scale;
    const high = feet + (head ? MONSTER.head.y : MONSTER.body.y1) * m.scale;
    const cy = Math.max(low, Math.min(high, y));
    const k = Math.min(1, r / (Math.hypot(x - cx, y - cy, z - cz) || 1));
    x = cx + (x - cx) * k;
    y = cy + (y - cy) * k;
    z = cz + (z - cz) * k;
    this.send("shot", m.id, 0, head, x, y, z);
    this.hurt(m, this.brains[best], head, x, y, z);
  }

  /** Distance to the creature along the ray (Infinity = missed); rayHead tells what was hit. The head wins over the body. */
  private trace(m: Monster): number {
    const x = Math.sin(m.az) * m.dist;
    const z = -Math.cos(m.az) * m.dist;
    const feet = m.y - EYE_HEIGHT;
    const { dx, dy, dz } = this;
    const hy = feet + MONSTER.head.y * m.scale;
    const head = rayBall(dx, dy, dz, x, hy, z, MONSTER.head.r * m.scale + WEAPON.assist * Math.hypot(m.dist, hy));
    this.rayHead = head < Infinity;
    if (this.rayHead) return head;
    const y0 = feet + MONSTER.body.y0 * m.scale;
    const y1 = feet + MONSTER.body.y1 * m.scale;
    return rayCapsule(dx, dy, dz, x, y0, y1, z, MONSTER.body.r * m.scale + WEAPON.assist * Math.hypot(m.dist, (y0 + y1) / 2));
  }

  private hurt(m: Monster, b: Brain, head: boolean, x: number, y: number, z: number): void {
    const p = this.player;
    const damage = head ? WEAPON.head : WEAPON.body;
    m.hp = Math.max(0, m.hp - damage);
    m.flash = 1;
    p.hits++;
    if (head) p.headshots++;
    this.send("hit", m.id, damage, head, x, y, z);
    if (m.hp <= 0) {
      this.kill(m, b, head, x, y, z);
      return;
    }
    if (m.state === "stagger") return;
    b.hitAt[b.hitNext] = p.time;
    b.hitDamage[b.hitNext] = damage;
    b.hitNext = (b.hitNext + 1) % HIT_MEMORY;
    let recent = 0;
    for (let i = 0; i < HIT_MEMORY; i++) if (p.time - b.hitAt[i] <= STAGGER_WINDOW + EPS) recent += b.hitDamage[i];
    if (m.state === "windup") b.windupDamage += damage;
    if (recent < MONSTER.staggerDamage && !(m.state === "windup" && b.windupDamage > WINDUP_BREAK)) return;
    b.attacker = false;
    b.rest = waveRest(p.wave);
    this.enter(m, b, "stagger");
  }

  private kill(m: Monster, b: Brain, head: boolean, x: number, y: number, z: number): void {
    const p = this.player;
    const bonus = 1 + Math.min(p.combo, COMBO_CAP) * COMBO_STEP;
    const points = Math.round(((KILL_POINTS + (head ? HEAD_POINTS : 0)) * bonus) / 5) * 5;
    b.attacker = false;
    this.enter(m, b, "dying");
    p.kills++;
    p.combo++;
    p.bestCombo = Math.max(p.bestCombo, p.combo);
    p.score += points;
    this.spawnIn = Math.max(this.spawnIn, KILL_PAUSE);
    this.send("kill", m.id, points, head, x, y, z);
  }
}
