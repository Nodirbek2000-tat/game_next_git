// Everything around the creatures: portals, soft shadows and light on the floor, glowing eyes, sparks. Each kind is ONE draw call
// however many there are (instanced quads), and closed / dead ones are thrown away in the vertex shader.

import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, type IUniform, type Object3D,
  type ShaderMaterial,
} from "three";
import { EYE_HEIGHT, MAX_MONSTERS, MONSTER, type AimView, type Monster, type SimEvent, type SimView } from "./config";
import { makeGlow, type SceneUniforms } from "./view-materials";

/** the ceiling of the real room, metres above the floor */
export const CEILING = 2.5;
const FLOOR = -EYE_HEIGHT;
/** half sizes of the ring, metres */
const WALL_W = 0.65;
const WALL_H = 1.1;
const CEIL_R = 0.7;
/** the quad is this much bigger than the ring: room for the flames and the glow */
const MARGIN = 1.55;
const PORTAL_OPEN = 0.65;
const PORTAL_CLOSE = 0.35;
/** the portal stays this long after the creature left it */
const PORTAL_HOLD = 0.6;
const PORTAL_HOLD_DEAD = 0.25;

const SPARKS = 160;
const EYES = MAX_MONSTERS * 2;
const DISCS = MAX_MONSTERS * 2;

/** One quad (-1..1) drawn `count` times; every attribute holds 4 numbers per copy. */
function quads(count: number, names: readonly string[]): { geometry: InstancedBufferGeometry; data: Float32Array[]; attributes: InstancedBufferAttribute[] } {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = count;
  const attributes = names.map((name) => {
    const a = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    a.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  });
  return { geometry, attributes, data: attributes.map((a) => a.array as Float32Array) };
}

function put(a: Float32Array, i: number, x: number, y: number, z: number, w: number): void {
  const k = i * 4;
  a[k] = x;
  a[k + 1] = y;
  a[k + 2] = z;
  a[k + 3] = w;
}

/** A batch of quads with its material; hidden (no draw call at all) while nothing in it is alive. */
class Batch {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  protected readonly data: Float32Array[];
  private readonly attributes: InstancedBufferAttribute[];

  constructor(parent: Object3D, count: number, names: readonly string[], material: ShaderMaterial, order: number) {
    const q = quads(count, names);
    this.data = q.data;
    this.attributes = q.attributes;
    this.mesh = new Mesh(q.geometry, material);
    // the quads are placed in the shader: three.js cannot know where they are
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  protected upload(): void {
    for (let i = 0; i < this.attributes.length; i++) this.attributes[i].needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------- portals

const PORTAL_VERTEX = /* glsl */ `
attribute vec4 aPlace; // centre, how far it is open
attribute vec4 aKind;  // sin / cos of its heading, 1 = in the ceiling, seed
varying vec2 vP;
varying vec3 vState;
void main() {
  float open = aPlace.w;
  vP = position.xy * ${MARGIN.toFixed(2)};
  vState = vec3(open, aKind.w, aKind.z);
  vec3 right = vec3(aKind.y, 0.0, aKind.x);
  vec3 up = mix(vec3(0.0, 1.0, 0.0), vec3(-aKind.x, 0.0, aKind.y), aKind.z);
  vec2 size = mix(vec2(${WALL_W.toFixed(2)}, ${WALL_H.toFixed(2)}), vec2(${CEIL_R.toFixed(2)}), aKind.z);
  // it tears open as a thin slit that widens
  vec2 s = vP * size * vec2(open * open, min(1.0, open * 1.35)) * step(0.001, open);
  gl_Position = projectionMatrix * viewMatrix * vec4(aPlace.xyz + right * s.x + up * s.y, 1.0);
}`;

const PORTAL_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime, uDetail;
varying vec2 vP;
varying vec3 vState;
void main() {
  float r = length(vP);
  float turn = atan(vP.y, vP.x) * 0.15915494 + vState.y;
  // whole repeats around the ring, so there is no seam where the angle jumps
  float flame = texture2D(uNoise, vec2(turn * 2.0 + r * 0.5 - uTime * 0.13, r * 0.45 - uTime * 0.34)).r;
  if (uDetail > 0.5) flame = flame * 0.62 + 0.38 * texture2D(uNoise, vec2(turn * 5.0 - r * 0.8 + uTime * 0.21, r * 0.9 - uTime * 0.55)).r;
  float d = r - 0.94 - (flame - 0.5) * 0.5;
  float hole = 1.0 - smoothstep(-0.1, 0.03, d);
  float ring = exp(-abs(d) * 12.0);
  float core = exp(-abs(d) * 30.0);
  float halo = exp(-max(d, 0.0) * 5.0) * (1.0 - hole);
  float border = 1.0 - smoothstep(1.2, ${MARGIN.toFixed(2)}, r);
  vec3 deep = vec3(0.012, 0.004, 0.022) + vec3(0.3, 0.07, 0.55) * smoothstep(0.4, 0.95, flame) * r * 0.7;
  vec3 light = deep * hole
    + vec3(1.0, 0.34, 0.04) * ring * 0.9
    + vec3(0.9, 0.66, 0.34) * core * 0.75
    + vec3(0.15, 0.03, 0.36) * halo * 0.75;
  // the last moment of closing is a flash of light
  light += vec3(1.0, 0.6, 0.25) * ring * (1.0 - vState.x);
  float cover = max(hole * 0.97, max(ring * 0.85, halo * 0.75));
  gl_FragColor = vec4(light, min(cover, 1.0)) * border;
}`;

/** The doors the creatures come through. Follows the sim by itself: opens in "portal", closes when the creature is out. */
export class Portals extends Batch {
  /** 0 closed .. 1 open (a little more while it snaps open), per creature */
  readonly open = new Float32Array(MAX_MONSTERS);
  private readonly hold = new Float32Array(MAX_MONSTERS);
  private readonly size = new Float32Array(MAX_MONSTERS);

  constructor(parent: Object3D, scene: SceneUniforms) {
    const { uTime, uNoise, uDetail } = scene;
    super(parent, MAX_MONSTERS, ["aPlace", "aKind"], makeGlow(PORTAL_VERTEX, PORTAL_FRAGMENT, { uTime, uNoise, uDetail }), 2);
  }

  /** true while the creature may still be standing in its portal */
  holds(i: number): boolean {
    return this.hold[i] < PORTAL_HOLD && this.size[i] > 0;
  }

  follow(m: Monster, i: number, dt: number): void {
    const size = this.size;
    if (m.state === "portal") {
      // from the state's own clock: the picture is right also when frames were lost
      size[i] = Math.min(1, m.t / PORTAL_OPEN);
      this.hold[i] = 0;
      const s = Math.sin(m.portalAz);
      const c = Math.cos(m.portalAz);
      const y = FLOOR + (m.ceiling ? CEILING : WALL_H);
      put(this.data[0], i, s * m.portalDist, y, -c * m.portalDist, 0);
      put(this.data[1], i, s, c, m.ceiling ? 1 : 0, (i * 0.37) % 1);
    } else if (m.state === "emerge") {
      size[i] = Math.min(1, size[i] + dt / PORTAL_OPEN);
    } else if (size[i] > 0) {
      this.hold[i] += dt;
      const wait = m.state === "dying" || m.state === "free" ? PORTAL_HOLD_DEAD : PORTAL_HOLD;
      if (this.hold[i] > wait) size[i] = Math.max(0, size[i] - dt / PORTAL_CLOSE);
    }
    const k = size[i] - 1;
    this.open[i] = size[i] <= 0 ? 0 : 1 + 2.4 * k * k * k + 1.4 * k * k; // opens a little too wide and settles
    this.data[0][i * 4 + 3] = this.open[i];
  }

  commit(): void {
    let any = false;
    for (let i = 0; i < MAX_MONSTERS; i++) any = any || this.size[i] > 0;
    this.mesh.visible = any;
    if (any) this.upload();
  }

  reset(): void {
    this.size.fill(0);
    this.open.fill(0);
    this.data[0].fill(0);
    this.mesh.visible = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------- floor

const DISC_VERTEX = /* glsl */ `
attribute vec4 aPlace; // x, z, radius, height over the floor
attribute vec4 aTint;
varying vec2 vP;
varying vec4 vTint;
void main() {
  vP = position.xy;
  vTint = aTint;
  vec3 at = vec3(aPlace.x + position.x * aPlace.z, aPlace.w, aPlace.y - position.y * aPlace.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`;

const DISC_FRAGMENT = /* glsl */ `
varying vec2 vP;
varying vec4 vTint;
void main() {
  float k = max(0.0, 1.0 - dot(vP, vP));
  gl_FragColor = vTint * (k * k);
}`;

/** Soft shadows (black, covering) and the light of the portals on the floor (amber, mostly added) in one batch. */
export class FloorDiscs extends Batch {
  private n = 0;

  constructor(parent: Object3D) {
    super(parent, DISCS, ["aPlace", "aTint"], makeGlow(DISC_VERTEX, DISC_FRAGMENT, {}), 1);
  }

  begin(): void {
    this.n = 0;
  }

  shadow(x: number, z: number, radius: number, dark: number): void {
    if (dark <= 0.01 || this.n >= DISCS) return;
    put(this.data[0], this.n, x, z, radius, FLOOR + 0.005);
    put(this.data[1], this.n++, 0, 0, 0, dark);
  }

  light(x: number, z: number, radius: number, power: number): void {
    if (power <= 0.01 || this.n >= DISCS) return;
    put(this.data[0], this.n, x, z, radius, FLOOR + 0.01);
    put(this.data[1], this.n++, 0.75 * power, 0.3 * power, 0.1 * power, 0.22 * power);
  }

  commit(): void {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.geometry.instanceCount = this.n;
    this.upload();
  }
}

// ---------------------------------------------------------------------------------------------------------------- eyes

const EYE_VERTEX = /* glsl */ `
attribute vec4 aPlace; // centre, size
attribute vec4 aTint;  // colour, power
varying vec2 vP;
varying vec4 vTint;
void main() {
  vP = position.xy;
  vTint = aTint;
  vec4 at = viewMatrix * vec4(aPlace.xyz, 1.0);
  // a little towards the player, or half of the glow would sink into the skull
  at.xyz *= 1.0 - 0.07 / max(0.3, length(at.xyz));
  at.xy += position.xy * aPlace.w;
  gl_Position = projectionMatrix * at;
}`;

const EYE_FRAGMENT = /* glsl */ `
varying vec2 vP;
varying vec4 vTint;
void main() {
  float r2 = dot(vP, vP);
  float border = max(0.0, 1.0 - r2);
  float glow = exp(-r2 * 9.0) * 0.8 + exp(-r2 * 70.0);
  float streak = exp(-abs(vP.x) * 4.0 - vP.y * vP.y * 260.0) * 0.55;
  float k = (glow + streak) * border * vTint.w;
  vec3 light = vTint.rgb * k + vec3(1.0, 0.8, 0.5) * exp(-r2 * 120.0) * vTint.w * 0.7;
  gl_FragColor = vec4(light, min(1.0, k * 0.45));
}`;

export class Eyes extends Batch {
  private n = 0;

  constructor(parent: Object3D) {
    super(parent, EYES, ["aPlace", "aTint"], makeGlow(EYE_VERTEX, EYE_FRAGMENT, {}), 3);
  }

  begin(): void {
    this.n = 0;
  }

  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, power: number): void {
    if (power <= 0.01 || this.n >= EYES) return;
    put(this.data[0], this.n, x, y, z, size);
    put(this.data[1], this.n++, r, g, b, power);
  }

  commit(): void {
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.geometry.instanceCount = this.n;
    this.upload();
  }
}

// ---------------------------------------------------------------------------------------------------------------- sparks

// The whole flight is computed on the GPU from how the spark started: a frame costs nothing on the CPU, only a burst writes data.
const SPARK_VERTEX = /* glsl */ `
attribute vec4 aFrom; // start, start time
attribute vec4 aGo;   // speed, life in seconds
attribute vec4 aTint; // colour, cover
attribute vec4 aKind; // size, stretch along the flight (negative: a puff that grows instead), pull up / down, drag
uniform float uTime;
varying vec2 vP;
varying vec4 vTint;
void main() {
  float age = uTime - aFrom.w;
  float k = age / max(aGo.w, 0.001);
  vP = position.xy;
  vTint = aTint;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (k < 0.0 || k >= 1.0) return;
  float slow = exp(-aKind.w * age);
  vec3 at = aFrom.xyz + aGo.xyz * ((1.0 - slow) / aKind.w);
  at.y = max(at.y + aKind.z * age * age * 0.5, ${(FLOOR + 0.01).toFixed(3)});
  vec3 go = aGo.xyz * slow;
  go.y += aKind.z * age;
  vec4 mv = viewMatrix * vec4(at, 1.0);
  vec2 dir = (viewMatrix * vec4(go, 0.0)).xy;
  float speed = length(dir);
  dir = speed > 0.001 ? dir / speed : vec2(1.0, 0.0);
  float size = aKind.x * (aKind.y < 0.0 ? 0.5 + 1.6 * k : 1.0 - k * k);
  float len = size + speed * max(aKind.y, 0.0);
  mv.xy += dir * (position.x * len) + vec2(-dir.y, dir.x) * (position.y * size);
  gl_Position = projectionMatrix * mv;
  // cools down from its colour to dark red, then is gone
  vTint.rgb *= mix(vec3(1.0), vec3(0.95, 0.45, 0.25), k * step(0.0, aKind.y));
  vTint *= 1.0 - k * k;
}`;

const SPARK_FRAGMENT = /* glsl */ `
varying vec2 vP;
varying vec4 vTint;
void main() {
  float k = max(0.0, 1.0 - dot(vP, vP));
  float hot = k * k * k;
  gl_FragColor = vec4(vTint.rgb * (k * k + hot * 0.6), vTint.a * k * k);
}`;

const spread = (a: number): number => (Math.random() * 2 - 1) * a;

export class Sparks extends Batch {
  /** share of the sparks that are really made (level "low" makes half) */
  share = 1;
  private next = 0;
  private until = -1;
  private now = 0;
  private dirty = false;

  constructor(parent: Object3D, uTime: IUniform<number>) {
    super(parent, SPARKS, ["aFrom", "aGo", "aTint", "aKind"], makeGlow(SPARK_VERTEX, SPARK_FRAGMENT, { uTime }), 4);
  }

  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, cover: number, size: number, stretch: number, pull: number, drag: number): void {
    const i = this.next;
    this.next = (i + 1) % SPARKS;
    put(this.data[0], i, x, y, z, this.now);
    put(this.data[1], i, vx, vy, vz, life);
    put(this.data[2], i, r, g, b, cover);
    put(this.data[3], i, size, stretch, pull, drag);
    this.until = Math.max(this.until, this.now + life);
    this.dirty = true;
  }

  /** `count` streaks flying apart, more towards the player (the surface that was hit looks at him) */
  private burst(x: number, y: number, z: number, count: number, speed: number, size: number, life: number, r: number, g: number, b: number): void {
    const d = Math.hypot(x, z) || 1;
    for (let i = Math.round(count * this.share); i > 0; i--) {
      const s = speed * (0.35 + Math.random() * 0.65);
      this.add(x, y, z, spread(s) - (x / d) * s * 0.5, spread(s) * 0.8 + s * 0.35, spread(s) - (z / d) * s * 0.5, life * (0.5 + Math.random() * 0.5), r, g, b, 0.8, size * (0.6 + Math.random() * 0.6), 0.03, -6, 2.5);
    }
  }

  hit(x: number, y: number, z: number, head: boolean): void {
    if (head) {
      this.add(x, y, z, 0, 0.01, 0, 0.14, 1, 0.92, 0.75, 0.7, 0.34, 0, 0, 1);
      this.burst(x, y, z, 18, 3.6, 0.016, 0.5, 1, 0.9, 0.7);
    } else {
      this.add(x, y, z, 0, 0.01, 0, 0.1, 1, 0.6, 0.2, 0.55, 0.17, 0, 0, 1);
      this.burst(x, y, z, 10, 2.5, 0.011, 0.38, 1, 0.62, 0.18);
    }
  }

  /** the body falls apart: a burst, then embers that rise slowly out of the whole figure */
  kill(x: number, y: number, z: number, cx: number, cz: number, height: number): void {
    this.add(x, y, z, 0, 0.01, 0, 0.18, 1, 0.66, 0.3, 0.6, 0.5, 0, 0, 1);
    this.burst(x, y, z, 24, 4.2, 0.015, 0.7, 1, 0.6, 0.2);
    for (let i = Math.round(26 * this.share); i > 0; i--) {
      const up = Math.random();
      this.add(cx + spread(0.28), FLOOR + 0.15 + up * height * 0.9, cz + spread(0.28), spread(0.3), 0.15 + Math.random() * 0.5, spread(0.3), 0.8 + Math.random() * 1.1, 1, 0.3 + Math.random() * 0.25, 0.04, 0.9, 0.014 + Math.random() * 0.014, 0.01, 0.7, 1.2);
    }
  }

  /** a heavy body lands on the floor */
  dust(x: number, z: number): void {
    for (let i = Math.round(14 * this.share); i > 0; i--) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.9 + Math.random() * 0.9;
      this.add(x + Math.cos(a) * 0.15, FLOOR + 0.06, z + Math.sin(a) * 0.15, Math.cos(a) * s, 0.15 + Math.random() * 0.3, Math.sin(a) * s, 0.5 + Math.random() * 0.4, 0.12, 0.105, 0.09, 0.34, 0.12, -1, 0, 2.6);
    }
  }

  /** glowing bits thrown out while the portal tears open */
  tear(x: number, y: number, z: number): void {
    this.burst(x, y, z, 12, 1.8, 0.012, 0.7, 1, 0.5, 0.14);
  }

  commit(now: number): void {
    this.now = now;
    this.mesh.visible = now < this.until;
    if (!this.dirty) return;
    this.dirty = false;
    this.upload();
  }

  reset(): void {
    this.until = -1;
    this.data[1].fill(0);
    this.dirty = true;
  }
}

/** how wide the shadow of a creature at height `y` over the floor is, and how dark */
export const shadowRadius = (y: number, scale: number): number => (0.52 + y * 0.18) * scale;
export const shadowDark = (y: number): number => 0.62 * Math.max(0, 1 - y / MONSTER.height);

// ------------------------------------------------------------------------------------- the WebGL context and the warm-up

/** A canvas keeps its one WebGL context for ever, also after dispose() dropped it: this is how the next game wakes it up again. */
const asleep = new WeakMap<HTMLCanvasElement, { ext: WEBGL_lose_context; lost: Promise<void> }>();
const WAKE_MS = 1500;

const once = (canvas: HTMLCanvasElement, type: string): Promise<void> =>
  new Promise((done) => {
    const listener = (e: Event): void => {
      // without this the browser refuses to give the context back later
      e.preventDefault();
      // not before the browser has finished this event
      setTimeout(done, 0);
    };
    canvas.addEventListener(type, listener, { once: true });
    setTimeout(done, WAKE_MS);
  });

export async function wake(canvas: HTMLCanvasElement): Promise<void> {
  const nap = asleep.get(canvas);
  if (!nap) return;
  asleep.delete(canvas);
  await nap.lost;
  const back = once(canvas, "webglcontextrestored");
  nap.ext.restoreContext();
  await back;
}

/** Gives all GPU memory of this canvas back at once; wake() is the way out of it. */
export function sleep(canvas: HTMLCanvasElement, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  const ext = gl.getExtension("WEBGL_lose_context");
  if (!ext) return;
  asleep.set(canvas, { ext, lost: once(canvas, "webglcontextlost") });
  ext.loseContext();
}

/** Pictures with everything in them, for the warm-up: as many as it takes to show every state with MAX_MONSTERS creatures. */
export const WARM_AIM: AimView = { q: { x: 0, y: 0, z: 0, w: 1 }, yaw: 0, pitch: 0, source: "touch" };
const WARM_STATES: readonly Monster["state"][] = ["windup", "walk", "dying", "portal"];
const warmSim = (states: readonly Monster["state"][]): SimView => ({
  mode: "kunduz",
  monsters: states.map((state, id) => ({ id, state, t: 0.9, az: (id - 0.5) * 0.3, dist: 3, y: 0, ceiling: false, portalAz: 0, portalDist: 4, hp: 1, hpMax: 1, speed: 1, scale: 1, walked: 0, flash: 1, lean: 0 })),
  player: { hp: 1, hpMax: 1, ammo: 1, clip: 1, reload: -1, dodge: 1, score: 0, combo: 0, bestCombo: 0, kills: 0, headshots: 0, shots: 0, hits: 0, wave: 1, time: 0, over: false },
});
export const WARM_SIMS: readonly SimView[] = Array.from({ length: Math.ceil(WARM_STATES.length / MAX_MONSTERS) }, (_, i) =>
  warmSim(WARM_STATES.slice(i * MAX_MONSTERS, (i + 1) * MAX_MONSTERS)),
);
export const WARM_EVENT: SimEvent = { type: "shot", id: 1, x: 0, y: 0, z: -3, value: 0, head: true };
