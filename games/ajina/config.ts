// Ajina ovi (/arcade/ajina): shooter over the REAR camera. The contract shared by every module of the game + all tuning numbers.
//
// It does not run in the engine of the other games (engine/runtime): that one is built around the front camera and the pose models.
// Here nothing is detected in the picture, so the game is only: <video> (rear camera) + one small three.js canvas + a few HTML labels.
//
//   aim.ts      phone sensors -> where the camera looks (quaternion), finger drag when the phone has no gyroscope
//   body-dodge.ts  step / lean aside or duck, felt in the acceleration of the phone = dodge
//   sim.ts      the game itself: pure, deterministic, no three.js / DOM (unit tested)
//   view.ts     three.js: creature, weapon, portals, sparks. Reads the sim, never changes it
//   sound.ts    synthesised sounds placed in space (Web Audio)
//   runner.ts   camera, loop, quality, pause; connects the modules above
//   Stage.tsx   React: screens, buttons, HUD
//
// World: metres, three.js axes. The player's eye (the phone) is the origin and never moves; the floor is at y = -EYE_HEIGHT.
// Heading 0 looks along -Z; `az` grows to the right (clockwise seen from above): direction = (sin az, 0, -cos az).

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Quat extends Vec3 {
  w: number;
}

/** kunduz = the room as it is; tun = horror look (dark veil, flashlight circle, red eyes), also right for a really dark room */
export type Mode = "kunduz" | "tun";

export const EYE_HEIGHT = 1.5;
/** at the same time; more of them is a crowd and frightens nobody */
export const MAX_MONSTERS = 2;

/**
 * free     pool entry not in use
 * portal   the portal opens, the creature is not there yet (cannot be hit)
 * emerge   climbs out of the portal (wall) or falls from it (ceiling); can be hit
 * walk     comes closer
 * windup   at arm's length, raises its claws: last chance to shoot it back or step aside
 * strike   the blow (the player was hit or dodged at its start), then it steps back and walks again
 * stagger  thrown back by a strong hit
 * dying    falls apart; then free
 */
export type MonsterState = "free" | "portal" | "emerge" | "walk" | "windup" | "strike" | "stagger" | "dying";

/** One pool entry. The objects are created once and reused. Readers: position = (sin az * dist, y - EYE_HEIGHT, -cos az * dist). */
export interface Monster {
  readonly id: number;
  state: MonsterState;
  /** seconds in the current state */
  t: number;
  az: number;
  /** horizontal distance from the player, metres */
  dist: number;
  /** height of its feet above the floor (> 0 only while falling from the ceiling) */
  y: number;
  /** came from the ceiling */
  ceiling: boolean;
  /** where its portal is (the portal stays there while the creature walks away) */
  portalAz: number;
  portalDist: number;
  hp: number;
  hpMax: number;
  /** walking speed m/s */
  speed: number;
  /** size factor ~0.92..1.08 */
  scale: number;
  /** metres walked since it came out: drives the step animation and the step sounds */
  walked: number;
  /** 1 right after a hit, falls to 0 in ~0.15 s */
  flash: number;
  /** -1 .. 1, sideways sway while walking (already inside `az`); for leaning the model */
  lean: number;
}

export interface Player {
  hp: number;
  readonly hpMax: number;
  ammo: number;
  readonly clip: number;
  /** 0..1 while reloading, -1 otherwise */
  reload: number;
  /** 0..1, how full the dodge BUTTON is again; it works at 1 */
  dodge: number;
  score: number;
  /** kills in a row without being hit */
  combo: number;
  bestCombo: number;
  kills: number;
  headshots: number;
  shots: number;
  hits: number;
  wave: number;
  /** seconds survived */
  time: number;
  over: boolean;
}

export type SimEventType =
  | "shot" // x,y,z = where the bullet ends (a creature or 12 m away); always followed by nothing or one "hit"
  | "hit" // id, x,y,z = the point, head
  | "kill" // id, head, value = points
  | "portal" // id, x,y,z = portal centre
  | "emerge" // id
  | "land" // id: reached the floor after falling from the ceiling
  | "step" // id, x,y,z: one foot down
  | "growl" // id, x,y,z
  | "windup" // id
  | "strike" // id, value = damage: the player was hit
  | "dodge" // id: the blow missed; value = points (only a dodge with the body brings some)
  | "reload" // value = seconds it takes
  | "reloaded"
  | "empty" // trigger pulled with no ammo
  | "wave" // value = number of the new wave
  | "over";

/** One object is reused for every event: copy what you keep. */
export interface SimEvent {
  type: SimEventType;
  id: number;
  x: number;
  y: number;
  z: number;
  value: number;
  head: boolean;
}

export interface SimInput {
  /** unit vector the phone looks along */
  fx: number;
  fy: number;
  fz: number;
  trigger: boolean;
  reload: boolean;
  /** the player got out of the way since the last step: with his body (the phone felt it) or with the button */
  dodge: "body" | "button" | null;
}

/** What the view, the sound and the HUD may read from the sim. */
export interface SimView {
  readonly mode: Mode;
  readonly monsters: readonly Monster[];
  readonly player: Readonly<Player>;
}

/** Where the phone looks; `q` is the three.js camera quaternion. Updated once per frame. */
export interface AimView {
  readonly q: Readonly<Quat>;
  /** heading in radians (right = positive), pitch in radians (up = positive) */
  readonly yaw: number;
  readonly pitch: number;
  readonly source: "gyro" | "touch";
}

// ------------------------------------------------------------------------------------------------------------------ tuning

export const WEAPON = {
  clip: 24,
  /** shots per second while the button is held */
  rate: 7.5,
  body: 14,
  head: 40,
  reload: 1.25,
  range: 12,
  /** the bullet is forgiving: everything is this much bigger for it (radians seen from the eye) */
  assist: 0.022,
} as const;

export const MONSTER = {
  hp: 100,
  /** the creature is this tall at scale 1 */
  height: 1.9,
  /** hit shapes at scale 1, metres above its feet: a ball and an upright capsule. Measured on the walk animation; the drawn face sways up to 0.1 m sideways, so the ball is a little bigger than the skull. */
  head: { y: 1.745, r: 0.2 },
  body: { y0: 0.45, y1: 1.42, r: 0.26 },
  speed: 0.62,
  /** distance at which it stops and strikes */
  reach: 1.25,
  /** it appears this far away: a normal room's wall */
  spawnMin: 3.6,
  spawnMax: 5,
  portal: 1.1,
  emerge: 0.9,
  windup: 0.85,
  strike: 0.7,
  stagger: 0.45,
  dying: 1.1,
  damage: 20,
  /** a hit this strong within a short time throws it back */
  staggerDamage: 45,
  /** metres per step; the walk clip (4.1 s, in place) holds 6 steps = 3.6 m */
  stride: 0.6,
  clipMeters: 3.6,
} as const;

/** The button needs time to fill, otherwise hammering it would make the player immortal. Moving the body is free and pays. */
export const DODGE = { recharge: 2.2, points: 50 } as const;

export const PLAYER = { hp: 100, healPerWave: 15 } as const;

// ------------------------------------------------------------------------------------------------------------- module APIs

/** how the player got out of the way */
export type BodyMove = "left" | "right" | "down";

/** aim.ts `class Aim implements AimApi` */
export interface AimApi extends AimView {
  /** Call it from a tap (iOS asks for permission only then). Resolves with what the phone has; never rejects. */
  start(): Promise<"gyro" | "touch">;
  stop(): void;
  /** the direction the phone looks along now becomes heading 0 */
  recenter(): void;
  /** finger drag in CSS pixels; turns the view (the only way without a gyroscope, an extra turn with one) */
  drag(dx: number, dy: number, radPerPx: number): void;
  /** once per frame, before the sim */
  update(dt: number): void;
  /** the quick movement of the body (step or lean aside, duck) since the last call, once; null = none */
  takeDodge(): BodyMove | null;
}

/** sim.ts `class Sim implements SimApi`, constructor (mode: Mode, emit: (e: SimEvent) => void, seed?: number) */
export interface SimApi extends SimView {
  /** dt in seconds (any size: clamped and split inside) */
  step(dt: number, input: Readonly<SimInput>): void;
}

export type ViewLevel = "low" | "medium" | "high";

/** view.ts `createView(canvas, mode, level): Promise<ViewApi>` (loads the two models, compiles the shaders) */
/** quarter turns, clockwise on the screen */
export type Turn = 0 | 1 | 2 | 3;

export interface ViewApi {
  /** CSS pixels, drawing buffer ratio, vertical field of view in degrees */
  resize(w: number, h: number, ratio: number, fov: number): void;
  setLevel(level: ViewLevel): void;
  /** the weapon stays upright in the room when the page cannot turn with the phone */
  setTurn(turn: Turn): void;
  onEvent(e: Readonly<SimEvent>, sim: SimView): void;
  render(sim: SimView, aim: AimView, dt: number): void;
  dispose(): void;
}

/** sound.ts `class Sound implements SoundApi` */
export interface SoundApi {
  /** from a tap: creates / resumes the audio context */
  unlock(): void;
  setEnabled(on: boolean): void;
  onEvent(e: Readonly<SimEvent>, sim: SimView): void;
  /** once per frame: listener direction, footsteps' distance, heartbeat, ambience */
  update(sim: SimView, aim: AimView, dt: number): void;
  /** pause / leave the tab */
  suspend(): void;
  resume(): void;
  dispose(): void;
}
