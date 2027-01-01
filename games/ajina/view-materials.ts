// What the 3D layer is made of: first the shaders and materials, then the skeleton of the creature.
//
// Every material is built once at load; afterwards only uniforms change, so nothing is ever compiled while the game runs.
//
// The canvas is transparent over the camera picture, therefore every glow uses ONE blend mode: premultiplied "over" (src ONE, dst
// 1 - alpha). A fragment writes (light, cover): cover 0 only adds light (invisible on a white wall), cover 1 replaces the picture.
// Glows write a cover of about half their light, so they stay coloured over a bright wall and still shine over a dark one.

import {
  AnimationMixer, CustomBlending, DataTexture, DoubleSide, FrontSide, LinearFilter, Mesh, MeshLambertMaterial, OneFactor,
  OneMinusSrcAlphaFactor, Quaternion, RedFormat, RepeatWrapping, ShaderMaterial, SkinnedMesh, type AnimationClip,
  type BufferGeometry, type Color, type IUniform, type MeshStandardMaterial, type Object3D, type Texture, type Vector4,
} from "three";
import { newGltfLoader } from "@/engine/quality/assetUrl";
import { MONSTER } from "./config";

const CREATURE_URL = "/models/ajina/ajina.glb";
const GUN_URL = "/models/ajina/qurol.glb";

/** shared by all creatures: one object, so one write per frame reaches every material */
export interface SceneUniforms {
  uTime: IUniform<number>;
  /** light of the shot on what stands in front, 1 -> 0 */
  uShot: IUniform<number>;
  /** 0 = level "low": no rim light */
  uRimOn: IUniform<number>;
  /** 1 = tun: only the flashlight circle in the middle of the screen is lit */
  uBeam: IUniform<number>;
  uBody: IUniform<number>;
  uNoise: IUniform<Texture>;
  /** 0 = level "low": the portal is drawn with one noise layer */
  uDetail: IUniform<number>;
}

/** one set per creature */
export interface CreatureUniforms {
  /** keeps what is on the player's side of the portal: xyz = direction through the portal, w = its distance along it */
  uPlane: IUniform<Vector4>;
  /** rgb = colour of the edge light */
  uRim: IUniform<Color>;
  uFlash: IUniform<number>;
  /** 0 = whole, 1 = gone */
  uDie: IUniform<number>;
  /** glow of the cracks in the chest and the eyes */
  uEmber: IUniform<number>;
}

const NOISE_SIZE = 64;

/** Small seamless cloud noise: one texture read is much cheaper on a phone than computing noise in the shader. */
export function makeNoise(): DataTexture {
  const n = NOISE_SIZE;
  const sum = new Float32Array(n * n);
  for (const [cells, weight] of [[4, 0.5], [8, 0.3], [16, 0.2]] as const) {
    const grid = Float32Array.from({ length: cells * cells }, () => Math.random());
    const at = (x: number, y: number): number => grid[(y % cells) * cells + (x % cells)];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const gx = (x / n) * cells;
        const gy = (y / n) * cells;
        const x0 = Math.floor(gx);
        const y0 = Math.floor(gy);
        const fx = (gx - x0) ** 2 * (3 - 2 * (gx - x0));
        const fy = (gy - y0) ** 2 * (3 - 2 * (gy - y0));
        const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
        const low = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
        sum[y * n + x] += (top * (1 - fy) + low * fy) * weight;
      }
    }
  }
  let min = 1;
  let max = 0;
  for (const v of sum) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const data = Uint8Array.from(sum, (v) => Math.round(((v - min) / (max - min || 1)) * 255));
  const tex = new DataTexture(data, n, n, RedFormat);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const CREATURE_VERTEX_PARS = /* glsl */ `
uniform vec4 uPlane;
varying vec3 vBody;
varying float vOut;
varying float vBeam;
#include <common>`;

const CREATURE_VERTEX = /* glsl */ `
#include <project_vertex>
vBody = position;
vOut = uPlane.w - dot((modelMatrix * vec4(transformed, 1.0)).xyz, uPlane.xyz);
vBeam = -mvPosition.z / length(mvPosition.xyz);`;

const CREATURE_FRAGMENT_PARS = /* glsl */ `
uniform float uShot, uRimOn, uBeam, uBody, uFlash, uDie, uEmber;
uniform vec3 uRim;
uniform sampler2D uNoise;
varying vec3 vBody;
varying float vOut;
varying float vBeam;
#include <common>`;

// Falls apart from the head down. The noise is read by the position in the body (not by uv), so the holes do not show texture seams.
const CREATURE_CUT = /* glsl */ `
if (vOut < 0.0) discard;
float left = 1.0;
if (uDie > 0.0) {
  float cloud = texture2D(uNoise, vBody.xy * 1.9 + vBody.zy * vec2(1.3, 0.7)).r;
  left = cloud * 0.72 + (1.0 - vBody.y / ${MONSTER.height.toFixed(2)}) * 0.28 - uDie;
  if (left < 0.0) discard;
}
#include <map_fragment>`;

const CREATURE_LIGHT = /* glsl */ `
float facing = saturate(dot(normal, normalize(vViewPosition)));
float edge = 1.0 - facing;
edge *= edge;
edge *= edge;
float lamp = mix(1.0, mix(0.2, 1.35, smoothstep(0.9, 0.985, vBeam)), uBeam);
// it steps out of the dark of the portal
float depth = smoothstep(-0.05, 0.6, vOut);
outgoingLight *= uBody * lamp * depth;
outgoingLight += uRim * (edge * uRimOn * (0.35 + 0.65 * depth));
outgoingLight += diffuseColor.rgb * (uShot * facing);
float ember = smoothstep(0.12, 0.45, diffuseColor.r - diffuseColor.b);
outgoingLight += diffuseColor.rgb * vec3(1.5, 0.9, 0.6) * (ember * uEmber);
outgoingLight *= mix(vec3(1.0), vec3(1.5, 0.7, 0.45), uFlash);
outgoingLight += (vec3(1.3, 0.3, 0.05) * (0.1 + 1.2 * edge) + diffuseColor.rgb * vec3(2.6, 0.8, 0.25)) * uFlash;
float burn = (1.0 - smoothstep(0.0, 0.1, left)) + (1.0 - smoothstep(0.0, 0.06, vOut));
outgoingLight = mix(outgoingLight, mix(vec3(0.95, 0.16, 0.02), vec3(3.0, 1.7, 0.6), saturate(burn * burn)), saturate(burn * 1.4));
#include <opaque_fragment>`;

/** The creature: Lambert light + everything that happens to it. All of them share one program, only the uniforms differ. */
export function makeCreatureMaterial(map: Texture | null, scene: SceneUniforms, own: CreatureUniforms): MeshLambertMaterial {
  const m = new MeshLambertMaterial({ map, side: FrontSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    const { uShot, uRimOn, uBeam, uBody, uNoise } = scene;
    Object.assign(shader.uniforms, { uShot, uRimOn, uBeam, uBody, uNoise });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", CREATURE_VERTEX_PARS)
      .replace("#include <project_vertex>", CREATURE_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", CREATURE_FRAGMENT_PARS)
      .replace("#include <map_fragment>", CREATURE_CUT)
      .replace("#include <opaque_fragment>", CREATURE_LIGHT);
  };
  m.customProgramCacheKey = () => "ajina-creature";
  return m;
}

/** A see-through effect that writes (light, cover), see the top of this file. Colours are written as the screen shows them (sRGB). */
export function makeGlow(vertexShader: string, fragmentShader: string, uniforms: Record<string, IUniform>, depthTest = true): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest,
    side: DoubleSide,
    // with "two passes" three.js would rebuild the material in every frame
    forceSinglePass: true,
    premultipliedAlpha: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });
}

// -------------------------------------------------------------------------------------------------------------- skeleton
// The creatures do not use three.js' mixer and bone objects: the walk is baked into one table at load and the bones are solved here
// on plain numbers. The attack poses need the directions of the bones in the creature's own axes anyway, so each bone is computed
// once instead of twice, and the animation state of four creatures is four small arrays.
//
// Creature axes: +Z = its face (towards the player), +Y up, +X = its LEFT hand (the player's right).

/** places in a pose row, see POSES in view.ts */
export const DROP = 0;
export const PUSH = 1;
export const PITCH = 2;
export const HEAD = 3;
export const SHRUG = 4;
export const TUCK = 5;
export const BACK = 6;
export const BODY = 7;
/** numbers per arm: weight, 3 directions (upper arm, forearm, hand), turn of the palm */
export const ARM = 11;
export const TWIST = BODY + ARM * 2;
export const ROLL = TWIST + 1;
export const POSE_SIZE = ROLL + 1;

const SPINE = 1;
const NECK = 2;
const SHOULDER = 3;
const UPPER = 4;
const FORE = 5;
const HAND = 6;
const FPS = 30;
const SPINE_PARTS = 3;

export interface Rig {
  n: number;
  frames: number;
  parent: Int8Array;
  /** what a pose does with this bone (SPINE .. HAND) and on which side it is (0 left, 1 right; for NECK: 1 = the head itself) */
  role: Int8Array;
  side: Int8Array;
  offset: Float32Array;
  /** the walk: rotation of every bone in its parent, position of the hips */
  turn: Float32Array;
  hips: Float32Array;
  /** rest pose (arms straight out, palms down): rotation and long axis of every bone in the creature's axes */
  rest: Float32Array;
  axis: Float32Array;
  inverse: Float32Array;
  head: number;
  /** left, right: thigh, shin, foot, toes, toe end */
  legs: readonly (readonly number[])[];
  /** result of the last solvePose(): positions and rotations in the creature's axes */
  p: Float32Array;
  q: Float32Array;
}

export interface Model {
  geometry: BufferGeometry;
  map: Texture | null;
}

/** The shape and the texture of a model; its own material is thrown away, ours takes its place. */
function takeModel(root: Object3D): Model & { mesh: Mesh } {
  let mesh: Mesh | null = null;
  root.traverse((o) => {
    if (o instanceof Mesh) mesh ??= o;
  });
  if (!mesh) throw new Error("model without a mesh");
  const { geometry, material } = mesh as Mesh<BufferGeometry, MeshStandardMaterial>;
  material.dispose();
  return { mesh, geometry, map: material.map };
}

export async function loadModels(): Promise<{ creature: Model; gun: Model; rig: Rig }> {
  const loader = await newGltfLoader();
  const [body, weapon] = await Promise.all([loader.loadAsync(CREATURE_URL), loader.loadAsync(GUN_URL)]);
  const creature = takeModel(body.scene);
  if (!(creature.mesh instanceof SkinnedMesh) || !body.animations[0]) throw new Error("ajina.glb: no skeleton or no walk");
  return { creature, gun: takeModel(weapon.scene), rig: bakeRig(body.scene, creature.mesh, body.animations[0]) };
}

function bakeRig(root: Object3D, mesh: SkinnedMesh, clip: AnimationClip): Rig {
  const { bones, boneInverses } = mesh.skeleton;
  const n = bones.length;
  const at = (name: string): number => {
    const i = bones.findIndex((b) => b.name === `mixamorig${name}`);
    if (i < 0) throw new Error(`ajina.glb: no bone ${name}`);
    return i;
  };
  const role = new Int8Array(n);
  const side = new Int8Array(n);
  const mark = (name: string, r: number, s: number): void => {
    role[at(name)] = r;
    side[at(name)] = s;
  };
  for (const name of ["Spine", "Spine1", "Spine2"]) mark(name, SPINE, 0);
  mark("Neck", NECK, 0);
  mark("Head", NECK, 1);
  ["Left", "Right"].forEach((s, i) => {
    mark(`${s}Shoulder`, SHOULDER, i);
    mark(`${s}Arm`, UPPER, i);
    mark(`${s}ForeArm`, FORE, i);
    mark(`${s}Hand`, HAND, i);
  });
  const frames = Math.round(clip.duration * FPS);
  const rest = new Float32Array(n * 4);
  const axis = new Float32Array(n * 3);
  const turn = new Float32Array(frames * n * 4);
  const hips = new Float32Array(frames * 3);
  const offset = Float32Array.from(bones.flatMap((b) => b.position.toArray()));
  const r = new Quaternion();
  root.updateMatrixWorld(true);
  bones.forEach((b, i) => {
    b.getWorldQuaternion(r).toArray(rest, i * 4);
    b.position.clone().set(0, 1, 0).applyQuaternion(r).toArray(axis, i * 3);
  });
  const mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  for (let f = 0; f < frames; f++) {
    mixer.setTime((f / frames) * clip.duration);
    bones.forEach((b, i) => b.quaternion.toArray(turn, (f * n + i) * 4));
    bones[0].position.toArray(hips, f * 3);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return {
    n, frames, role, side, offset, turn, hips, rest, axis,
    parent: Int8Array.from(bones, (b) => bones.findIndex((o) => o === b.parent)),
    inverse: Float32Array.from(boneInverses.flatMap((m) => [...m.elements])),
    head: at("Head"),
    legs: ["Left", "Right"].map((s) => ["UpLeg", "Leg", "Foot", "ToeBase", "Toe_End"].map((b) => at(s + b))),
    p: new Float32Array(n * 3),
    q: new Float32Array(n * 4),
  };
}

/** the one rotation the small helpers below hand to each other (x, y, z, w) */
const T = new Float64Array(4);

function setT(x: number, y: number, z: number, w: number): void {
  const k = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
  T[0] = x * k;
  T[1] = y * k;
  T[2] = z * k;
  T[3] = w * k;
}

/** T = the shortest turn from direction a to direction b (unit vectors) */
function setTurn(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const w = 1 + ax * bx + ay * by + az * bz;
  if (w > 1e-4) setT(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx, w);
  else setT(0, az, -ay, 0); // opposite directions: any half turn
}

/** T = T * b */
function mulT(x: number, y: number, z: number, w: number): void {
  const a = T[0], b = T[1], c = T[2], d = T[3];
  setT(d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z);
}

/** q[i] goes the share `k` of the way to T */
function towardT(q: Float32Array, i: number, k: number): void {
  const o = i * 4;
  const e = q[o] * T[0] + q[o + 1] * T[1] + q[o + 2] * T[2] + q[o + 3] * T[3] < 0 ? -k : k;
  setT(q[o] * (1 - k) + T[0] * e, q[o + 1] * (1 - k) + T[1] * e, q[o + 2] * (1 - k) + T[2] * e, q[o + 3] * (1 - k) + T[3] * e);
  q.set(T, o);
}

/** q[i] = T * q[i]: turns the bone in the creature's axes */
function turnBone(q: Float32Array, i: number): void {
  const o = i * 4;
  mulT(q[o], q[o + 1], q[o + 2], q[o + 3]);
  q.set(T, o);
}

/** points an arm bone along a direction; measured from the rest pose, so the palm is always turned the same way */
function aimArm(rig: Rig, i: number, x: number, y: number, z: number, palm: number, weight: number): void {
  const k = 1 / (Math.hypot(x, y, z) || 1);
  const { rest, axis } = rig;
  setTurn(axis[i * 3], axis[i * 3 + 1], axis[i * 3 + 2], x * k, y * k, z * k);
  mulT(rest[i * 4], rest[i * 4 + 1], rest[i * 4 + 2], rest[i * 4 + 3]);
  mulT(0, Math.sin(palm / 2), 0, Math.cos(palm / 2));
  towardT(rig.q, i, weight);
}

/** position of bone i from its parent's */
function placeBone(rig: Rig, i: number): void {
  const { p, q, offset } = rig;
  const u = rig.parent[i];
  const o = u * 4;
  const x = offset[i * 3], y = offset[i * 3 + 1], z = offset[i * 3 + 2];
  const a = q[o], b = q[o + 1], c = q[o + 2], d = q[o + 3];
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  p[i * 3] = p[u * 3] + x + d * tx + b * tz - c * ty;
  p[i * 3 + 1] = p[u * 3 + 1] + y + d * ty + c * tx - a * tz;
  p[i * 3 + 2] = p[u * 3 + 2] + z + d * tz + a * ty - b * tx;
}

/** The feet stay where the walk put them while the hips go down: thigh and shin are bent to fit (two-bone IK, knee forward). */
function bendLeg(rig: Rig, leg: readonly number[], out: number, v: Float32Array): void {
  const { p, q, offset } = rig;
  const hip = leg[0] * 3, knee = leg[1] * 3, foot = leg[2] * 3;
  const a = offset[knee + 1];
  const b = offset[foot + 1];
  const tx = p[foot] + out * v[DROP] * 0.12;
  const ty = Math.max(0.08, p[foot + 1] + v[DROP] + v[TUCK] - v[BACK] * 0.2);
  const tz = p[foot + 2] - v[PUSH] - v[BACK];
  let ux = tx - p[hip], uy = ty - p[hip + 1], uz = tz - p[hip + 2];
  const far = Math.hypot(ux, uy, uz) || 1e-3;
  const d = Math.min(far, (a + b) * 0.999);
  ux /= far;
  uy /= far;
  uz /= far;
  const along = (a * a - b * b + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, a * a - along * along));
  const px = out * 0.35;
  const dot = px * ux + uz;
  const len = Math.hypot(px - ux * dot, uy * dot, 1 - uz * dot) || 1;
  const kx = ux * along + ((px - ux * dot) / len) * off;
  const ky = uy * along - ((uy * dot) / len) * off;
  const kz = uz * along + ((1 - uz * dot) / len) * off;
  pointBone(q, leg[0], kx / a, ky / a, kz / a);
  placeBone(rig, leg[1]);
  pointBone(q, leg[1], (ux * d - kx) / b, (uy * d - ky) / b, (uz * d - kz) / b);
  // the foot keeps its own rotation, only its place changes; the toes go with it
  const fx = p[foot], fy = p[foot + 1], fz = p[foot + 2];
  placeBone(rig, leg[2]);
  for (let i = 3; i < leg.length; i++) {
    p[leg[i] * 3] += p[foot] - fx;
    p[leg[i] * 3 + 1] += p[foot + 1] - fy;
    p[leg[i] * 3 + 2] += p[foot + 2] - fz;
  }
}

/** turns bone i so that its long axis (+Y) points along a unit vector */
function pointBone(q: Float32Array, i: number, x: number, y: number, z: number): void {
  const a = q[i * 4], b = q[i * 4 + 1], c = q[i * 4 + 2], d = q[i * 4 + 3];
  setTurn(2 * (a * b - c * d), 1 - 2 * (a * a + c * c), 2 * (b * c + a * d), x, y, z);
  turnBone(q, i);
}

/** Walk at `frame` (any number, it repeats) + the pose row `v`; writes the matrices the skinning shader reads. */
export function solvePose(rig: Rig, v: Float32Array, frame: number, out: Float32Array): void {
  const { n, parent, role, side, turn, hips, rest, p, q } = rig;
  const whole = Math.floor(frame);
  const k = frame - whole;
  const f0 = ((whole % rig.frames) + rig.frames) % rig.frames;
  const f1 = (f0 + 1) % rig.frames;
  for (let i = 0; i < n; i++) {
    const a = (f0 * n + i) * 4, b = (f1 * n + i) * 4, u = parent[i] * 4;
    const e = turn[a] * turn[b] + turn[a + 1] * turn[b + 1] + turn[a + 2] * turn[b + 2] + turn[a + 3] * turn[b + 3] < 0 ? -k : k;
    const x = turn[a] * (1 - k) + turn[b] * e, y = turn[a + 1] * (1 - k) + turn[b + 1] * e;
    const z = turn[a + 2] * (1 - k) + turn[b + 2] * e, w = turn[a + 3] * (1 - k) + turn[b + 3] * e;
    if (u < 0) {
      setT(x, y, z, w);
      p[0] = hips[f0 * 3] * (1 - k) + hips[f1 * 3] * k;
      p[1] = hips[f0 * 3 + 1] * (1 - k) + hips[f1 * 3 + 1] * k - v[DROP];
      p[2] = hips[f0 * 3 + 2] * (1 - k) + hips[f1 * 3 + 2] * k + v[PUSH];
    } else {
      setT(q[u], q[u + 1], q[u + 2], q[u + 3]);
      mulT(x, y, z, w);
      placeBone(rig, i);
    }
    q.set(T, i * 4);
    poseBone(rig, v, i, role[i], side[i], rest);
  }
  if (v[DROP] > 0.02 || v[TUCK] > 0.01 || v[BACK] > 0.01 || Math.abs(v[PUSH]) > 0.02) {
    bendLeg(rig, rig.legs[0], 1, v);
    bendLeg(rig, rig.legs[1], -1, v);
  }
  writeMatrices(rig, out);
}

function poseBone(rig: Rig, v: Float32Array, i: number, role: number, side: number, rest: Float32Array): void {
  const s = side ? -1 : 1;
  const arm = BODY + ARM * side;
  if (role === SPINE) {
    setT(Math.sin(v[PITCH] / SPINE_PARTS / 2), Math.sin(v[TWIST] / SPINE_PARTS / 2), Math.sin(v[ROLL] / SPINE_PARTS / 2), 1);
    turnBone(rig.q, i);
  } else if (role === NECK) {
    // the head keeps staring at the player whatever the body does; the neck follows half of it
    setT(Math.sin(v[HEAD] / 2), 0, Math.sin(v[ROLL]), 1);
    mulT(rest[i * 4], rest[i * 4 + 1], rest[i * 4 + 2], rest[i * 4 + 3]);
    towardT(rig.q, i, side ? 0.9 : 0.5);
  } else if (role === SHOULDER) {
    setT(0, 0, Math.sin((s * v[SHRUG]) / 2), 1);
    turnBone(rig.q, i);
  } else if (role >= UPPER) {
    const d = arm + 1 + (role - UPPER) * 3;
    const palm = role === HAND ? v[arm + 10] : role === FORE ? v[arm + 10] * 0.5 : 0;
    aimArm(rig, i, s * v[d], v[d + 1], v[d + 2], s * palm, v[arm]);
  }
}

/** bone matrix = where the bone is now * inverse of where it was in the rest pose (both without scale) */
function writeMatrices(rig: Rig, out: Float32Array): void {
  const { n, p, q, inverse: m } = rig;
  for (let i = 0; i < n; i++) {
    const o = i * 4, k = i * 16;
    const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3];
    const r0 = 1 - 2 * (y * y + z * z), r1 = 2 * (x * y + z * w), r2 = 2 * (x * z - y * w);
    const r4 = 2 * (x * y - z * w), r5 = 1 - 2 * (x * x + z * z), r6 = 2 * (y * z + x * w);
    const r8 = 2 * (x * z + y * w), r9 = 2 * (y * z - x * w), r10 = 1 - 2 * (x * x + y * y);
    for (let c = 0; c < 16; c += 4) {
      const a = m[k + c], b = m[k + c + 1], d = m[k + c + 2];
      const t = c === 12 ? 1 : 0;
      out[k + c] = r0 * a + r4 * b + r8 * d + t * p[i * 3];
      out[k + c + 1] = r1 * a + r5 * b + r9 * d + t * p[i * 3 + 1];
      out[k + c + 2] = r2 * a + r6 * b + r10 * d + t * p[i * 3 + 2];
      out[k + c + 3] = t;
    }
  }
}
