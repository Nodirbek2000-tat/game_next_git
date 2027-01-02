// The 3D picture over the camera image: creatures, portals, weapon, sparks. Reads the sim, never changes it.
//
// Made for weak phones: about ten draw calls, no shadow maps, no extra render passes, nothing compiled or allocated while playing.
// A creature outside the picture is neither animated nor drawn.

import {
  Bone, Color, DetachedBindMode, DirectionalLight, Frustum, HemisphereLight, Matrix4, PerspectiveCamera, Scene, Skeleton,
  SkinnedMesh, Sphere, Vector3, Vector4, WebGLRenderer, type BufferGeometry, type DataTexture, type MeshLambertMaterial,
} from "three";
import { clamp, lerp } from "@/engine/math";
import { EYE_HEIGHT, MAX_MONSTERS, MONSTER, type AimView, type Mode, type Monster, type SimEvent, type SimView, type Turn, type ViewApi, type ViewLevel } from "./config";
import { CEILING, Eyes, FloorDiscs, Portals, Sparks, WARM_AIM, WARM_EVENT, WARM_SIMS, shadowDark, shadowRadius, sleep, wake } from "./view-fx";
import { Gun } from "./view-gun";
import { ARM, BODY, HEAD, PITCH, POSE_SIZE, ROLL, TWIST, loadModels, makeCreatureMaterial, makeNoise, solvePose, type CreatureUniforms, type Model, type Rig, type SceneUniforms } from "./view-materials";

const NEAR = 0.05;
const FAR = 30;

/** it starts one whole step behind the wall, so the feet stay in time with the "step" events */
const BEHIND_WALL = MONSTER.stride;
/** farther than this in front of its portal no part of it can be inside any more */
const CLEAR_OF_WALL = 0.6;
const CLEAR_OF_CEILING = MONSTER.height * 1.1;
/** a creature always fits into this ball around its chest */
const CHEST = 1.05;
const BALL = 1.1;
/** the eyes in the axes of the head bone, metres (measured on the model) */
const EYE_L = { x: 0.016, y: 0.262, z: 0.186 };
const EYE_R = { x: 0.013, y: 0.299, z: 0.11 };
/** how fast a pose turns into the next one: 95% after ~0.12 s; the blow itself is quicker */
const BLEND = 25;
const BLEND_BLOW = 50;
/** parts of "strike": the claws are down / it straightens up again */
const BLOW_HIT = 0.16;
const BLOW_BACK = 0.5;
const CROUCH_TIME = 0.4;

// A pose is a row of numbers. Body: hips down, hips forward (m), spine forward, head down, shoulders up (rad), feet pulled up, feet
// back (m). Arm: how much it replaces the walk's arm swing, then the directions of upper arm, forearm and hand (x = outwards, y = up,
// z = to the player), then the turn of the palm. Written for one arm, the other one is its mirror image.
type Pose = readonly number[];
const P_FAR: Pose = [0.03, 0, 0.16, 0, 0.1, 0, 0, 0.75, 0.48, -0.72, 0.5, 0, 0.05, 1, -0.05, -0.15, 1, 0.4];
const P_NEAR: Pose = [0.05, 0, 0.2, 0.05, 0.15, 0, 0, 0.9, 0.55, -0.35, 0.75, -0.05, 0.4, 0.92, -0.15, 0.05, 1, 0.5];
const P_WALL: Pose = [0.1, 0.05, 0.6, -0.1, 0.25, 0, 0, 1, 0.35, 0, 0.95, 0.05, 0.15, 1, 0, -0.2, 1, 0.3];
const P_FALL: Pose = [0, 0, 0.1, 0.1, 0.4, 0.3, 0.1, 1, 0.75, 0.65, 0.15, 0.3, 0.9, 0.3, 0, 0.6, 0.8, 0.6];
const P_CROUCH: Pose = [0.46, -0.05, 0.85, -0.15, 0.1, 0, 0, 1, 0.6, -0.75, 0.35, 0.1, -0.9, 0.45, 0, -0.5, 0.85, 0];
const P_WINDUP: Pose = [0.06, 0.06, -0.12, 0.12, 0.35, 0, 0, 1, 0.8, -0.1, 0.4, -0.22, 0.86, 0.45, -0.62, 0.22, 0.75, 1];
const P_SLASH: Pose = [0.1, 0.2, 0.36, -0.1, 0.2, 0, 0, 1, 0.35, 0.1, 0.93, -0.55, 0.1, 0.83, -0.55, -0.3, 0.78, 0.6];
const P_BLOW: Pose = [0.16, 0.2, 0.48, -0.2, 0.1, 0, 0, 1, 0.15, -0.3, 0.95, -0.35, -0.5, 0.8, -0.3, -0.8, 0.5, 0.3];
const P_STAGGER: Pose = [0.1, -0.1, -0.42, -0.4, 0.2, 0, 0, 1, 0.85, -0.1, 0.5, 0.45, 0.35, 0.8, 0.35, 0.6, 0.7, 0.2];
const P_KNEES: Pose = [0.6, 0.05, 0.6, 0.55, 0, 0, 0.42, 0.95, 0.4, -0.88, 0.25, 0.2, -0.9, 0.35, 0.1, -0.9, 0.4, 0];

const smooth = (a: number, b: number, v: number): number => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/** the matrices are written by solvePose(); three.js only has to send them to the GPU */
class PlainSkeleton extends Skeleton {
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** how the two modes light a creature */
const LOOK = {
  kunduz: { body: 1, rim: new Color(0.34, 0.48, 0.72), eye: { r: 1, g: 0.45, b: 0.1 }, power: 0.75, size: 0.1, ember: 0.7, beam: 0, sky: 1.5, sun: 2.1, sunColor: 0xfff0dc },
  tun: { body: 0.5, rim: new Color(0.34, 0.36, 0.85), eye: { r: 1, g: 0.1, b: 0.03 }, power: 1.25, size: 0.15, ember: 1.5, beam: 1, sky: 0.7, sun: 2.3, sunColor: 0xe8f0ff },
} as const;
/** light of the portal on the creature that comes out of it */
const RIM_PORTAL = new Color(2.2, 0.75, 0.16);

class Creature {
  private readonly mesh: SkinnedMesh<BufferGeometry, MeshLambertMaterial>;
  /** seconds since it landed after the fall */
  private landed = Infinity;
  /** it left its portal: from now on nothing of it is cut off */
  private out = true;
  private readonly skeleton: PlainSkeleton;
  private readonly pose = new Float32Array(POSE_SIZE);
  private readonly goal = new Float32Array(POSE_SIZE);
  private seen = false;
  private jolt = 1;
  private was: Monster["state"] = "free";
  private readonly own: CreatureUniforms = {
    uPlane: { value: new Vector4(0, 0, 0, 10) },
    uRim: { value: new Color() },
    uFlash: { value: 0 },
    uDie: { value: 0 },
    uEmber: { value: 0 },
  };
  private readonly eye = new Vector3();
  private readonly ball = new Sphere();

  constructor(private readonly rig: Rig, private readonly look: (typeof LOOK)[Mode], private readonly id: number, scene: Scene, model: Model, shared: SceneUniforms) {
    this.skeleton = new PlainSkeleton(Array.from({ length: rig.n }, () => new Bone()));
    this.skeleton.computeBoneTexture();
    this.mesh = new SkinnedMesh(model.geometry, makeCreatureMaterial(model.map, shared, this.own));
    this.mesh.bind(this.skeleton, new Matrix4());
    // only used for sorting; left empty, three.js works it out from every vertex at the first draw, in the middle of a fight
    this.mesh.boundingSphere = new Sphere();
    this.mesh.bindMode = DetachedBindMode;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Places, animates and lights it; draws its shadow and its eyes into the shared batches. */
  update(m: Monster, dt: number, time: number, frustum: Frustum, portals: Portals, floor: FloorDiscs, eyes: Eyes): void {
    if (m.state !== this.was) this.enter(m);
    this.landed += dt;
    const waiting = m.state === "portal";
    // in the last moments before it comes out, its eyes already burn in the dark of the portal
    const lurk = waiting && !m.ceiling ? smooth(0.45, 0.95, m.t) : 0;
    if (m.state === "free" || (waiting && lurk <= 0)) {
      this.hide();
      return;
    }
    const s = Math.sin(m.az);
    const c = Math.cos(m.az);
    const behind = m.ceiling ? 0 : waiting ? BEHIND_WALL : m.state === "emerge" ? BEHIND_WALL * (1 - smooth(0, MONSTER.emerge, m.t)) : 0;
    const d = m.dist + behind;
    if (!this.out && m.state !== "portal" && m.state !== "emerge") {
      this.out = m.ceiling ? m.y < CEILING - CLEAR_OF_CEILING : m.dist < m.portalDist - CLEAR_OF_WALL || !portals.holds(m.id);
    }

    this.ball.center.set(s * d, m.y - EYE_HEIGHT + CHEST * m.scale, -c * d);
    this.ball.radius = BALL * m.scale;
    if (!frustum.intersectsSphere(this.ball)) {
      this.hide();
      return;
    }
    const k = this.seen ? 1 - Math.exp(-dt * (m.state === "strike" ? BLEND_BLOW : BLEND)) : 1;
    this.seen = true;
    this.aimPose(m, time);
    const { pose, goal, rig } = this;
    for (let i = 0; i < POSE_SIZE; i++) pose[i] += (goal[i] - pose[i]) * k;
    if (m.state === "windup") this.shake(m, time);
    solvePose(rig, pose, ((m.walked + BEHIND_WALL - behind) / MONSTER.clipMeters) * rig.frames, this.skeleton.boneMatrices as Float32Array);

    const { mesh } = this;
    const sink = m.state === "dying" ? 0.1 * smooth(0.3, MONSTER.dying, m.t) : 0;
    mesh.visible = !waiting;
    mesh.position.set(s * d, m.y - EYE_HEIGHT - sink, -c * d);
    mesh.rotation.set(0, -m.az, -m.lean * 0.025);
    mesh.scale.setScalar(m.scale);
    mesh.updateMatrix();
    mesh.updateMatrixWorld();
    this.light(m, s, c, portals.open[m.id]);
    this.shine(m, lurk, eyes);
    if (!waiting) floor.shadow(s * d, -c * d, shadowRadius(m.y, m.scale), shadowDark(m.y) * (1 - this.own.uDie.value) * clamp(1 - behind, 0, 1));
  }

  private hide(): void {
    this.mesh.visible = false;
    this.seen = false;
  }

  private enter(m: Monster): void {
    this.was = m.state;
    if (m.state === "portal" || m.state === "emerge") this.out = false;
    if (m.state === "portal") this.landed = Infinity;
  }

  hit(side: number): void {
    this.jolt = side;
  }

  land(): void {
    this.landed = 0;
  }

  /** writes the pose this state wants at this moment into `goal` */
  private aimPose(m: Monster, time: number): void {
    const g = this.goal;
    const eyeLine = Math.atan2(m.y + 1.74 * m.scale - EYE_HEIGHT, m.dist);
    const near = smooth(3.6, 1.5, m.dist);
    this.set(P_FAR, 1);
    this.set(P_NEAR, near);
    g[TWIST] = 0;
    g[ROLL] = Math.sin(time * 1.9 + this.id) * 0.05;
    switch (m.state) {
      case "portal":
      case "emerge":
        if (m.ceiling) this.set(P_FALL, this.landed < CROUCH_TIME ? 0 : 1);
        else this.set(P_WALL, 1 - smooth(0.55, 1, m.t));
        break;
      case "windup":
        this.set(P_WINDUP, 1);
        break;
      case "strike": {
        // one claw a moment before the other
        const k = 1 - smooth(BLOW_BACK, 1, m.t / MONSTER.strike);
        this.set(P_WINDUP, k);
        const first = smooth(0, BLOW_HIT - 0.05, m.t) * k;
        this.set(P_SLASH, first, this.id & 1);
        this.setArm(P_SLASH, smooth(0.05, BLOW_HIT, m.t) * k, 1 - (this.id & 1));
        this.set(P_BLOW, smooth(BLOW_HIT, BLOW_HIT + 0.16, m.t) * k);
        g[TWIST] += (this.id & 1 ? 0.35 : -0.35) * first * (1 - smooth(BLOW_HIT, 0.4, m.t));
        break;
      }
      case "stagger":
        this.set(P_STAGGER, 1 - smooth(0.2, MONSTER.stagger, m.t));
        g[TWIST] += this.jolt * 0.35 * (1 - smooth(0.1, MONSTER.stagger, m.t));
        break;
      case "dying":
        this.set(P_STAGGER, 1);
        this.set(P_KNEES, smooth(0.12, 0.6, m.t));
        g[ROLL] += this.jolt * 0.3 * smooth(0.1, 0.7, m.t);
        break;
      default:
    }
    if (this.landed < CROUCH_TIME * 2 && m.state !== "dying") this.set(P_CROUCH, 1 - smooth(CROUCH_TIME * 0.3, CROUCH_TIME * 1.6, this.landed));
    g[HEAD] += clamp(eyeLine, -0.2, 0.7) * (m.state === "dying" ? 0 : 1);
    g[PITCH] += Math.sin(time * 2.4 + this.id * 2) * 0.025 - m.flash * 0.2;
    g[TWIST] += m.flash * 0.22 * this.jolt;
  }

  /** mixes a whole pose into `goal`; `side` = only this arm (body always) */
  private set(p: Pose, k: number, side = -1): void {
    if (k <= 0) return;
    const g = this.goal;
    for (let i = 0; i < BODY; i++) g[i] = lerp(g[i], p[i], k);
    if (side !== 1) this.setArm(p, k, 0);
    if (side !== 0) this.setArm(p, k, 1);
  }

  private setArm(p: Pose, k: number, side: number): void {
    const g = this.goal;
    const at = BODY + side * ARM;
    for (let i = 0; i < ARM; i++) g[at + i] = lerp(g[at + i], p[BODY + i], k);
  }

  /** trembles with rage, more and more: the sign to shoot or to step aside */
  private shake(m: Monster, time: number): void {
    const a = 0.02 + 0.05 * smooth(0, MONSTER.windup, m.t);
    const v = this.pose;
    v[ROLL] += Math.sin(time * 61 + this.id) * a * 0.6;
    v[HEAD] += Math.sin(time * 47) * a;
    for (let side = 0; side < 2; side++) v[BODY + side * ARM + 6] += Math.sin(time * 53 + side * 2) * a * 1.6;
  }

  private light(m: Monster, s: number, c: number, open: number): void {
    const { own, look } = this;
    if (this.out) own.uPlane.value.set(0, 0, 0, 10);
    else if (m.ceiling) own.uPlane.value.set(0, 1, 0, CEILING - EYE_HEIGHT);
    else own.uPlane.value.set(Math.sin(m.portalAz), 0, -Math.cos(m.portalAz), m.portalDist);
    own.uFlash.value = m.flash * m.flash;
    own.uDie.value = m.state === "dying" ? 0.04 + Math.pow(clamp(m.t / MONSTER.dying, 0, 1), 2.3) : 0;
    own.uEmber.value = look.ember * (m.state === "windup" ? 1.6 + 1.8 * smooth(0, MONSTER.windup, m.t) : 1);
    const glow = this.out ? 0 : clamp(open, 0, 1) * (m.ceiling ? m.y / CEILING : 1);
    // softer when it is close: there the edges are as wide as a hand
    own.uRim.value.copy(look.rim).multiplyScalar(0.5 + 0.5 * smooth(1, 2.8, m.dist)).lerp(RIM_PORTAL, glow * 0.8);
  }

  private shine(m: Monster, lurk: number, eyes: Eyes): void {
    const { eye: look, power, size } = this.look;
    const calm = m.state === "portal" ? lurk : m.state === "dying" ? 1 - smooth(0.1, 0.5, m.t) : 1;
    // the eyes come out of the ceiling with the head, not before
    if (m.y > CEILING - 1.8 * m.scale) return;
    const rage = m.state === "windup" ? 1.4 : 1;
    // from close by the glow must not hide the face
    const glow = size * m.scale * (0.42 + 0.58 * smooth(1, 3.2, m.dist));
    const e = this.eye;
    for (let i = 0; i < 2; i++) {
      this.headPoint(i ? EYE_R : EYE_L, e);
      eyes.add(e.x, e.y, e.z, glow, look.r, look.g, look.b, power * calm * rage);
    }
  }

  /** a point fixed to the head bone -> world */
  private headPoint(at: Readonly<{ x: number; y: number; z: number }>, to: Vector3): void {
    const { p, q, head } = this.rig;
    const o = head * 4;
    const a = q[o], b = q[o + 1], c = q[o + 2], d = q[o + 3];
    const tx = 2 * (b * at.z - c * at.y), ty = 2 * (c * at.x - a * at.z), tz = 2 * (a * at.y - b * at.x);
    to.set(p[head * 3] + at.x + d * tx + b * tz - c * ty, p[head * 3 + 1] + at.y + d * ty + c * tx - a * tz, p[head * 3 + 2] + at.z + d * tz + a * ty - b * tx);
    to.applyMatrix4(this.mesh.matrixWorld);
  }

  dispose(): void {
    this.mesh.material.dispose();
    this.skeleton.dispose();
  }
}

// --------------------------------------------------------------------------------------------------------------- the view

export interface ViewStats {
  calls: number;
  triangles: number;
  programs: number;
}

const LEVEL = {
  low: { sparks: 0.5, rim: 0, detail: 0, sway: false },
  medium: { sparks: 0.8, rim: 1, detail: 1, sway: true },
  high: { sparks: 1, rim: 1, detail: 1, sway: true },
} as const;

/** where the light stands, seen from the player: right, up, behind him */
const SUN_AT = { kunduz: { x: -0.7, y: 1.2, z: 0.8 }, tun: { x: 0.15, y: 0.3, z: 1 } } as const;

class View implements ViewApi {
  readonly stats: ViewStats = { calls: 0, triangles: 0, programs: 0 };
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(50, 1, NEAR, FAR);
  private readonly sun: DirectionalLight;
  private readonly noise: DataTexture = makeNoise();
  private readonly shared: SceneUniforms;
  private readonly portals: Portals;
  private readonly floor: FloorDiscs;
  private readonly eyes: Eyes;
  private readonly sparks: Sparks;
  private readonly creatures: Creature[] = [];
  private models: Model[] = [];
  private gun: Gun | null = null;
  private turn: Turn = 0;
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private time = 0;
  private lost = false;
  private dead = false;
  private w = 0;
  private h = 0;
  private ratio = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly mode: Mode, private level: ViewLevel) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: level === "high", stencil: false, powerPreference: "high-performance" });
    this.renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    const look = LOOK[mode];
    this.shared = {
      uTime: { value: 0 }, uShot: { value: 0 }, uRimOn: { value: 1 }, uBeam: { value: look.beam }, uBody: { value: look.body }, uNoise: { value: this.noise }, uDetail: { value: 1 },
    };
    this.sun = new DirectionalLight(look.sunColor, look.sun);
    this.scene.add(this.camera, new HemisphereLight(0xe4ecff, 0x6a584a, look.sky), this.sun);
    this.floor = new FloorDiscs(this.scene);
    this.portals = new Portals(this.scene, this.shared);
    this.eyes = new Eyes(this.scene);
    this.sparks = new Sparks(this.scene, this.shared.uTime);
  }

  async load(): Promise<void> {
    const { creature, gun, rig } = await loadModels();
    this.models = [creature, gun];
    for (let i = 0; i < MAX_MONSTERS; i++) this.creatures.push(new Creature(rig, LOOK[this.mode], i, this.scene, creature, this.shared));
    this.gun = new Gun(this.scene, this.camera, gun, this.shared);
    this.setLevel(this.level);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.resize(64, 36, 1, 50);
    this.warmUp();
  }

  /** Draws everything there is once: the first shot and the first portal find their shaders, buffers and textures ready. */
  private warmUp(): void {
    for (const type of ["shot", "hit", "kill", "land"] as const) this.onEvent({ ...WARM_EVENT, type }, WARM_SIMS[0]);
    for (const sim of WARM_SIMS) this.render(sim, WARM_AIM, 1 / 60);
    this.sparks.reset();
    this.portals.reset();
    this.render({ ...WARM_SIMS[0], monsters: [] }, WARM_AIM, 1);
    this.renderer.clear();
  }

  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
  };

  /** three.js has its own listener, added before this one: it has already started over and sends everything to the GPU again */
  private readonly onRestored = (): void => {
    this.lost = false;
    this.warmUp();
  };

  setTurn(turn: Turn): void {
    this.turn = turn;
    this.layoutGun();
  }

  private layoutGun(): void {
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const { aspect } = this.camera;
    // held sideways on an upright page: the page's width is the weapon's height
    if (this.turn % 2) this.gun?.layout(half * aspect, 1 / aspect, this.turn);
    else this.gun?.layout(half, aspect, this.turn);
  }

  resize(w: number, h: number, ratio: number, fov: number): void {
    if (this.dead || !(w > 0) || !(h > 0)) return;
    // setting the size throws the picture away, also when nothing changed
    if (w !== this.w || h !== this.h || ratio !== this.ratio) this.renderer.setDrawingBufferSize(w, h, ratio);
    this.w = w;
    this.h = h;
    this.ratio = ratio;
    this.camera.fov = fov;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.layoutGun();
  }

  setLevel(level: ViewLevel): void {
    this.level = level;
    const l = LEVEL[level];
    this.sparks.share = l.sparks;
    this.shared.uRimOn.value = l.rim;
    this.shared.uDetail.value = l.detail;
    if (this.gun) this.gun.swaying = l.sway;
  }

  onEvent(e: Readonly<SimEvent>, sim: SimView): void {
    if (this.dead) return;
    this.gun?.onEvent(e);
    const m = sim.monsters[e.id];
    if (!m) return;
    const s = Math.sin(m.az);
    const c = Math.cos(m.az);
    if (e.type === "hit") {
      this.sparks.hit(e.x, e.y, e.z, e.head);
      // a hit beside the middle turns the body that way
      this.creatures[m.id]?.hit(clamp((e.x * c + e.z * s) / 0.12 + (Math.random() - 0.5) * 0.8, -1, 1));
    } else if (e.type === "kill") {
      this.sparks.kill(e.x, e.y, e.z, s * m.dist, -c * m.dist, MONSTER.height * m.scale);
    } else if (e.type === "portal") {
      this.sparks.tear(e.x, e.y, e.z);
    } else if (e.type === "land") {
      this.sparks.dust(s * m.dist, -c * m.dist);
      this.creatures[m.id]?.land();
    }
  }

  render(sim: SimView, aim: AimView, dt: number): void {
    const { gun, camera, shared, floor, eyes, portals, creatures, sun } = this;
    if (this.lost || this.dead || !gun) return;
    this.time += dt;
    shared.uTime.value = this.time;
    camera.quaternion.set(aim.q.x, aim.q.y, aim.q.z, aim.q.w);
    gun.update(sim, aim, dt);
    camera.updateMatrixWorld();
    gun.place(dt);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));

    // the light turns with the player: whatever he looks at is lit from his side, never a black figure against the light
    const at = SUN_AT[this.mode];
    const s = Math.sin(aim.yaw);
    const c = Math.cos(aim.yaw);
    sun.position.set(c * at.x - s * at.z, at.y, s * at.x + c * at.z);

    floor.begin();
    eyes.begin();
    for (let i = 0; i < sim.monsters.length; i++) {
      const m = sim.monsters[i];
      portals.follow(m, i, dt);
      creatures[i].update(m, dt, this.time, this.frustum, portals, floor, eyes);
      const open = portals.open[i];
      if (open > 0 && !m.ceiling) floor.light(Math.sin(m.portalAz) * (m.portalDist - 0.25), -Math.cos(m.portalAz) * (m.portalDist - 0.25), 0.95, 0.55 * open);
    }
    floor.commit();
    eyes.commit();
    portals.commit();
    this.sparks.commit(this.time);
    this.renderer.render(this.scene, camera);
  }

  readStats(): ViewStats {
    const { render, programs } = this.renderer.info;
    this.stats.calls = render.calls;
    this.stats.triangles = render.triangles;
    this.stats.programs = programs?.length ?? 0;
    return this.stats;
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    const { canvas, renderer } = this;
    canvas.removeEventListener("webglcontextlost", this.onLost);
    canvas.removeEventListener("webglcontextrestored", this.onRestored);
    // first drop the context (all GPU memory at once), then three.js' own bookkeeping
    sleep(canvas, renderer.getContext());
    for (const c of this.creatures) c.dispose();
    for (const m of this.models) {
      m.geometry.dispose();
      m.map?.dispose();
    }
    for (const b of [this.portals, this.floor, this.eyes, this.sparks]) b.dispose();
    this.gun?.dispose();
    this.noise.dispose();
    this.sun.dispose();
    renderer.dispose();
  }
}

/** Loads the two models and prepares everything; rejects when there is no WebGL or a model cannot be loaded. */
export async function createView(canvas: HTMLCanvasElement, mode: Mode, level: ViewLevel): Promise<ViewApi> {
  await wake(canvas);
  const view = new View(canvas, mode, level);
  try {
    await view.load();
  } catch (e) {
    view.dispose();
    throw e;
  }
  return view;
}

const NO_STATS: Readonly<ViewStats> = { calls: 0, triangles: 0, programs: 0 };

/** draw calls and triangles of the last picture, for the debug line */
export function viewStats(view: ViewApi | null): Readonly<ViewStats> {
  return view instanceof View ? view.readStats() : NO_STATS;
}
