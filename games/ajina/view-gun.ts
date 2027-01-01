// The weapon in the player's hands: recoil, sway, reload, muzzle flash and the tracer of the last shot.
//
// It is the first thing drawn and keeps the front slice of the depth range for itself: nothing in the room can cut into it, and
// every pixel it covers is skipped when the creatures are drawn behind it (a second pass with a cleared depth would cost both).

import {
  BufferAttribute, BufferGeometry, Color, FrontSide, Group, Mesh, MeshLambertMaterial, Vector3, Vector4, type IUniform,
  type PerspectiveCamera, type Scene, type ShaderMaterial, type Texture,
} from "three";
import { clamp } from "@/engine/math";
import type { AimView, SimEvent, SimView, Turn } from "./config";
import { makeGlow, type Model, type SceneUniforms } from "./view-materials";

/** window depth the weapon may use; the room only reaches it closer than 5.3 cm from the eye */
const DEPTH_SLICE = 0.05;
/** the weapon is laid out for this half screen height (tan of half of 55 degrees) and squeezed to the real one, so it looks the same with every lens */
const DESIGN_TAN = 0.5206;
const AT = { x: 0.205, y: -0.215, z: -0.5 };
/** the model is a little big for hands this close to the eye */
const SIZE = 0.78;
/** never further right than this share of the half screen width (a phone held upright is narrow) */
const MAX_RIGHT = 0.3;
/** the barrel meets the line of sight here, metres */
const MEET = 4;
const MUZZLE = { x: -0.47, y: 0.085, z: 0 };

const RECOIL_RATE = 32;
/** speed that lifts the recoil to exactly 1 */
const RECOIL_KICK = RECOIL_RATE * Math.E;
const KICK_BACK = 0.06;
const KICK_UP = 0.075;
const SWAY_RATE = 9;
const SWAY_TURN = 0.014;
const SWAY_MAX = 0.05;
const FLASH_LIFE = 0.045;
const FLASH_SIZE = 0.17;
const TRACER_LIFE = 0.08;
const SHOT_LIGHT = 1.1;
/** reload: this part of the time it goes down, the same part it comes back */
const RELOAD_MOVE = 0.24;
const LOW_AMMO = 0.26;

const CELL_FULL = new Color(0.04, 0.9, 1.15);
const CELL_LOW = new Color(1.5, 0.16, 0.05);

interface GunUniforms {
  uCell: IUniform<Color>;
  uShot: IUniform<number>;
}

// The glass cell is found by its colour: it is the only thing on the weapon that is much more blue-green than red.
const GUN_LIGHT = /* glsl */ `
float cell = smoothstep(0.1, 0.32, min(diffuseColor.g, diffuseColor.b) - diffuseColor.r);
float side = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
outgoingLight = mix(outgoingLight, uCell * (0.45 + 0.75 * diffuseColor.g), cell);
outgoingLight += vec3(0.1, 0.13, 0.16) * (side * side * side);
outgoingLight += (diffuseColor.rgb * 0.8 + 0.05) * vec3(0.75, 1.0, 1.1) * (uShot * side);
#include <opaque_fragment>`;

function makeGunMaterial(map: Texture | null, own: GunUniforms): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map, side: FrontSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "uniform vec3 uCell;\nuniform float uShot;\n#include <common>")
      .replace("#include <opaque_fragment>", GUN_LIGHT);
  };
  m.customProgramCacheKey = () => "ajina-gun";
  return m;
}

const FLASH_VERTEX = /* glsl */ `
uniform vec3 uAt;
uniform vec4 uLook; // cos, sin of the roll, size, power
varying vec2 vP;
void main() {
  vP = position.xy;
  vec4 at = viewMatrix * vec4(uAt, 1.0);
  at.xy += vec2(position.x * uLook.x - position.y * uLook.y, position.x * uLook.y + position.y * uLook.x) * uLook.z;
  gl_Position = projectionMatrix * at;
}`;

const FLASH_FRAGMENT = /* glsl */ `
uniform vec4 uLook;
varying vec2 vP;
void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float rays = pow(abs(cos(a * 2.5)), 7.0) * 0.75 + pow(abs(cos(a * 1.5 + 1.1)), 12.0) * 0.5;
  float border = max(0.0, 1.0 - r);
  float star = rays * border * border * smoothstep(0.0, 0.25, border) * 1.5;
  float core = exp(-r * r * 26.0);
  float glow = exp(-r * r * 7.0) * border;
  vec3 light = vec3(0.3, 0.85, 1.0) * (star + glow * 0.55) + vec3(1.0, 0.97, 0.9) * (core * 1.3 + star * 0.35);
  gl_FragColor = vec4(light, min(1.0, core + star * 0.6 + glow * 0.3)) * uLook.w;
}`;

const TRACER_VERTEX = /* glsl */ `
uniform vec3 uFrom, uTo;
uniform float uK;
varying vec2 vP;
void main() {
  vP = position.xy;
  vec3 a = (viewMatrix * vec4(uFrom, 1.0)).xyz;
  vec3 b = (viewMatrix * vec4(uTo, 1.0)).xyz;
  float head = min(1.0, 0.35 + uK * 1.3);
  float tail = max(0.0, uK * 1.25 - 0.25);
  vec3 p = mix(a, b, mix(tail, head, position.x * 0.5 + 0.5));
  vec3 across = normalize(cross(b - a, p));
  p += across * (position.y * (0.006 + 0.0035 * -p.z));
  gl_Position = projectionMatrix * vec4(p, 1.0);
}`;

const TRACER_FRAGMENT = /* glsl */ `
uniform float uK;
varying vec2 vP;
void main() {
  float across = 1.0 - vP.y * vP.y;
  float along = smoothstep(-1.0, 0.7, vP.x);
  float k = across * across * along * (1.0 - uK * 0.6);
  gl_FragColor = vec4(mix(vec3(0.25, 0.8, 1.0), vec3(1.0), across * across * 0.6) * k, k * 0.55);
}`;

function quad(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

const smooth = (k: number): number => {
  const c = clamp(k, 0, 1);
  return c * c * (3 - 2 * c);
};

export class Gun {
  private readonly holder = new Group();
  private readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly flash: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly tracer: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly uniforms: GunUniforms = { uCell: { value: new Color() }, uShot: { value: 0 } };
  private readonly flashAt = { value: new Vector3() };
  private readonly flashLook = { value: new Vector4(1, 0, FLASH_SIZE, 1) };
  private readonly from = { value: new Vector3() };
  private readonly to = { value: new Vector3() };
  private readonly k = { value: 1 };
  private readonly muzzle = new Vector3();

  /** level "low" keeps only recoil and reload */
  swaying = true;
  private squeeze = 1;
  private baseX = AT.x;
  private baseY = AT.y;
  private recoil = 0;
  private recoilSpeed = 0;
  private roll = 0;
  private yaw = 0;
  private pitch = 0;
  private swayX = 0;
  private swayY = 0;
  private time = 0;
  private down = 0;
  private charge = 1;
  private flashAge = Infinity;
  private tracerAge = Infinity;
  private fresh = false;
  private light = 0;

  constructor(scene: Scene, camera: PerspectiveCamera, model: Model, private readonly shared: SceneUniforms) {
    this.mesh = new Mesh(model.geometry, makeGunMaterial(model.map, this.uniforms));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.rotation.order = "YXZ";
    this.mesh.onBeforeRender = (r) => r.getContext().depthRange(0, DEPTH_SLICE);
    this.mesh.onAfterRender = (r) => r.getContext().depthRange(0, 1);
    this.holder.add(this.mesh);
    camera.add(this.holder);

    this.tracer = new Mesh(quad(), makeGlow(TRACER_VERTEX, TRACER_FRAGMENT, { uFrom: this.from, uTo: this.to, uK: this.k }));
    this.flash = new Mesh(quad(), makeGlow(FLASH_VERTEX, FLASH_FRAGMENT, { uAt: this.flashAt, uLook: this.flashLook }, false));
    for (const m of [this.tracer, this.flash]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.visible = false;
      scene.add(m);
    }
    this.tracer.renderOrder = 5;
    this.flash.renderOrder = 6;
  }

  /** `tanV` = tangent of half the vertical field of view */
  layout(tanV: number, aspect: number, turn: Turn): void {
    this.holder.rotation.z = (-turn * Math.PI) / 2;
    // a phone held upright: smaller, or the weapon would fill half of the narrow picture
    const small = Math.min(1, 0.45 + 0.55 * aspect);
    const k = (tanV / DESIGN_TAN) * small;
    this.squeeze = k;
    this.holder.scale.set(k, k, 1);
    this.mesh.scale.setScalar(SIZE);
    this.baseX = Math.min(AT.x, (DESIGN_TAN * aspect * MAX_RIGHT) / small);
    this.baseY = AT.y / small;
  }

  onEvent(e: Readonly<SimEvent>): void {
    if (e.type !== "shot") return;
    this.recoilSpeed += RECOIL_KICK * (0.85 + Math.random() * 0.3);
    this.roll = Math.random() - 0.5;
    this.to.value.set(e.x, e.y, e.z);
    this.flashAge = 0;
    this.tracerAge = 0;
    this.fresh = true;
    const a = Math.random() * Math.PI * 2;
    const s = FLASH_SIZE * this.squeeze * (0.85 + Math.random() * 0.35);
    this.flashLook.value.set(Math.cos(a), Math.sin(a), s, 1);
    this.light = SHOT_LIGHT;
  }

  /** before the matrices of the camera are updated */
  update(sim: SimView, aim: AimView, dt: number): void {
    this.time += dt;
    this.spring(dt);
    this.sway(aim, dt);
    this.reload(sim, dt);

    const r = this.recoil;
    const d = this.down;
    const breath = this.swaying ? Math.sin(this.time * 1.7) * 0.0022 : 0;
    const p = this.mesh.position;
    p.set(this.baseX + this.swayX + r * this.roll * 0.006, this.baseY + this.swayY + breath + r * 0.006 - d * 0.015, AT.z + r * KICK_BACK + d * 0.06);
    const toeX = Math.atan2(p.x, MEET);
    const toeY = Math.atan2(-(p.y + MUZZLE.y * SIZE), MEET);
    // the model's barrel points to -X: a quarter turn puts it to -Z. After that turn its Z axis lifts the barrel, its X axis rolls it
    this.mesh.rotation.set(r * this.roll * 0.05 - d * 0.75 - this.swayX * 1.6, -Math.PI / 2 + toeX - this.swayX * 1.4 + d * 0.22, -(toeY + r * KICK_UP + this.swayY * 1.2 - d * 0.42));
  }

  /** after the matrices are updated: effects that live in the room but start at the muzzle */
  place(dt: number): void {
    this.muzzle.set(MUZZLE.x, MUZZLE.y, MUZZLE.z).applyMatrix4(this.mesh.matrixWorld);
    if (this.fresh) this.from.value.copy(this.muzzle);
    this.fresh = false;
    this.flashAt.value.copy(this.muzzle);

    // the age grows after drawing, so even on a slow phone every shot is seen for one frame
    this.flash.visible = this.flashAge < FLASH_LIFE;
    this.flashLook.value.w = 1 - 0.5 * clamp(this.flashAge / FLASH_LIFE, 0, 1);
    this.flashAge += dt;
    this.tracer.visible = this.tracerAge < TRACER_LIFE;
    this.k.value = clamp(this.tracerAge / TRACER_LIFE, 0, 1);
    this.tracerAge += dt;
    this.uniforms.uShot.value = this.light;
    this.shared.uShot.value = this.light;
    this.light *= Math.exp(-dt * 28);
    if (this.light < 0.01) this.light = 0;
  }

  /** critically damped spring in closed form: the same picture at 20 and at 120 frames per second */
  private spring(dt: number): void {
    const w = RECOIL_RATE;
    const e = Math.exp(-w * dt);
    const c = this.recoilSpeed + w * this.recoil;
    this.recoil = (this.recoil + c * dt) * e;
    this.recoilSpeed = (this.recoilSpeed - w * c * dt) * e;
  }

  private sway(aim: AimView, dt: number): void {
    const turn = aim.yaw - this.yaw;
    const dy = turn - Math.PI * 2 * Math.round(turn / (Math.PI * 2));
    const dp = aim.pitch - this.pitch;
    this.yaw = aim.yaw;
    this.pitch = aim.pitch;
    if (!this.swaying || !(dt > 0)) {
      this.swayX = 0;
      this.swayY = 0;
      return;
    }
    const k = 1 - Math.exp(-SWAY_RATE * dt);
    this.swayX += (clamp((-dy / dt) * SWAY_TURN, -SWAY_MAX, SWAY_MAX) - this.swayX) * k;
    this.swayY += (clamp((-dp / dt) * SWAY_TURN, -SWAY_MAX, SWAY_MAX) * 0.7 - this.swayY) * k;
  }

  private reload(sim: SimView, dt: number): void {
    const { reload, ammo, clip } = sim.player;
    const want = reload < 0 ? 0 : smooth(reload / RELOAD_MOVE) * smooth((1 - reload) / RELOAD_MOVE);
    this.down += (want - this.down) * (1 - Math.exp(-dt * 26));
    const full = reload < 0 ? ammo / clip : smooth((reload - 0.35) / 0.4);
    this.charge += (full - this.charge) * (1 - Math.exp(-dt * 20));
    const low = reload < 0 ? 1 - smooth((ammo / clip - LOW_AMMO) / 0.1) : 0;
    const pulse = low > 0 ? 0.75 + 0.35 * Math.sin(this.time * 9) : 1;
    this.uniforms.uCell.value.copy(CELL_FULL).lerp(CELL_LOW, low).multiplyScalar((0.14 + 0.96 * Math.max(this.charge, low * 0.6)) * pulse);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    for (const m of [this.tracer, this.flash]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
