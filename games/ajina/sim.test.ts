import { describe, expect, it } from "vitest";
import { DODGE, EYE_HEIGHT, MAX_MONSTERS, MONSTER, PLAYER, WEAPON, type Mode, type Monster, type SimEvent, type SimInput } from "./config";
import { CEILING, Sim, threat } from "./sim";

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const FRAME = 1 / 60;
const MODES: readonly Mode[] = ["kunduz", "tun"];
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
const live = (m: Monster): boolean => m.state !== "free" && m.state !== "dying";

interface Rig {
  sim: Sim;
  log: SimEvent[];
  input: SimInput;
  count(type: SimEvent["type"]): number;
  run(seconds: number, each?: () => unknown, dt?: number): void;
}

function rig(mode: Mode = "kunduz", seed?: number): Rig {
  const log: SimEvent[] = [];
  const sim = new Sim(mode, (e) => log.push({ ...e }), seed);
  const input: SimInput = { fx: 0, fy: 0, fz: -1, trigger: false, reload: false, dodge: null };
  return {
    sim,
    log,
    input,
    count: (type) => log.filter((e) => e.type === type).length,
    run(seconds, each, dt = FRAME) {
      for (let i = 0, n = Math.round(seconds / dt); i < n; i++) {
        sim.step(dt, input);
        input.dodge = null;
        each?.();
      }
    },
  };
}

/** puts a creature straight in front (heading 0); while it lives the first wave sends nobody else */
function place(r: Rig, over: Partial<Monster>, i = 0): Monster {
  return Object.assign(r.sim.monsters[i], { state: "walk", t: 0, az: 0, dist: 3, y: 0, hp: 100, scale: 1, ceiling: false, portalAz: 0, portalDist: 5 }, over);
}

/** looks at the point `side` metres right of the line to the creature, `up` metres above the floor */
function lookAt(input: SimInput, dist: number, up: number, side = 0): void {
  input.fx = side;
  input.fy = up - EYE_HEIGHT;
  input.fz = -dist;
}

const CHEST = 0.95;
const HEAD = MONSTER.head.y;

describe("dodge: button against body", () => {
  /** a creature at arm's length that would strike all the time; `each` runs after every frame */
  const fight = (seconds: number, each: (r: Rig, frame: number) => void): Rig => {
    const r = rig("kunduz", 5);
    place(r, { dist: MONSTER.reach });
    let f = 0;
    r.run(seconds, () => each(r, f++));
    return r;
  };

  it("hammering the button does not make the player immortal", () => {
    const r = fight(40, (x) => (x.input.dodge = "button"));
    expect(r.count("strike")).toBeGreaterThan(0);
  });

  it("the button fills again after a use, whether or not there was a blow", () => {
    const r = rig();
    expect(r.sim.player.dodge).toBe(1);
    r.input.dodge = "button";
    r.run(DODGE.recharge / 2);
    expect(r.sim.player.dodge).toBeCloseTo(0.5, 1);
    r.run(DODGE.recharge / 2 + FRAME);
    expect(r.sim.player.dodge).toBe(1);
  });

  it("a press while it is filling is lost and does not start it again", () => {
    const r = rig();
    r.input.dodge = "button";
    r.run(DODGE.recharge / 2);
    r.input.dodge = "button";
    r.run(DODGE.recharge / 2 + FRAME);
    expect(r.sim.player.dodge).toBe(1);
  });

  it("moving the body always counts, also while the button fills, and brings points", () => {
    const r = fight(1, () => undefined);
    const before = r.sim.player.score;
    r.input.dodge = "button";
    r.run(0.05);
    const at = r.count("dodge") + r.count("strike");
    while (r.count("dodge") + r.count("strike") === at) {
      r.input.dodge = "body";
      r.run(FRAME);
    }
    const e = r.log.findLast((x) => x.type === "dodge" || x.type === "strike");
    expect(e).toMatchObject({ type: "dodge", value: DODGE.points });
    expect(r.sim.player.score).toBeGreaterThanOrEqual(before + DODGE.points);
  });

  it("the button brings no points", () => {
    const r = rig("kunduz", 5);
    place(r, { dist: MONSTER.reach });
    while (r.count("windup") === 0) r.run(FRAME);
    r.input.dodge = "button";
    r.run(MONSTER.windup + 0.1);
    expect(r.log.findLast((x) => x.type === "dodge")).toMatchObject({ value: 0 });
    expect(r.sim.player.score).toBe(0);
  });
});

describe("weapon", () => {
  it.each([20, 30, 60, 120, 144])("shoots at the same rate at %i fps", (fps) => {
    const r = rig();
    r.input.trigger = true;
    r.run(3, undefined, 1 / fps);
    expect(r.sim.player.shots).toBe(Math.floor(3 * WEAPON.rate) + 1);
  });

  it("fires the first shot of a pull at once, but quick tapping is not faster than holding", () => {
    const r = rig();
    r.input.trigger = true;
    r.sim.step(FRAME, r.input);
    expect(r.count("shot")).toBe(1);
    r.run(2, () => (r.input.trigger = !r.input.trigger));
    expect(r.sim.player.shots).toBeLessThanOrEqual(Math.floor(2.02 * WEAPON.rate) + 1);
    expect(r.sim.player.shots).toBeGreaterThan(11);
  });

  it("an empty clip clicks once per pull, reloads by itself and then goes on shooting", () => {
    const r = rig();
    r.input.trigger = true;
    r.run((WEAPON.clip + 0.5) / WEAPON.rate);
    expect(r.sim.player).toMatchObject({ shots: WEAPON.clip, ammo: 0 });
    r.run(0.5);
    expect([r.count("empty"), r.count("reload"), r.count("reloaded")]).toEqual([1, 1, 0]);
    expect(r.log.find((e) => e.type === "reload")?.value).toBe(WEAPON.reload);
    expect(r.sim.player.reload).toBeGreaterThan(0.2);
    expect(r.sim.player.reload).toBeLessThan(0.6);
    r.input.trigger = false;
    r.run(0.1);
    r.input.trigger = true;
    r.run(0.1);
    expect([r.count("empty"), r.sim.player.shots]).toEqual([2, WEAPON.clip]);
    r.run(WEAPON.reload);
    expect(r.count("reloaded")).toBe(1);
    expect(r.sim.player.reload).toBe(-1);
    expect(r.sim.player.shots).toBeGreaterThan(WEAPON.clip);
  });

  it("the reload button works only when the clip is not full, and nothing is shot meanwhile", () => {
    const r = rig();
    r.input.reload = true;
    r.run(0.2);
    expect(r.count("reload")).toBe(0);
    r.input.trigger = true;
    r.run(WEAPON.reload);
    expect([r.count("reload"), r.sim.player.shots, r.count("empty")]).toEqual([1, 1, 0]);
    r.input.reload = false;
    r.input.trigger = false;
    r.run(0.2);
    expect(r.sim.player.ammo).toBe(WEAPON.clip);
  });
});

describe("bullet", () => {
  const shoot = (r: Rig): SimEvent | undefined => {
    r.input.trigger = true;
    r.sim.step(FRAME, r.input);
    return r.log.find((e) => e.type === "hit");
  };

  describe.each([1.25, 2, 3.5, 5])("at %f m", (dist) => {
    const assist = WEAPON.assist * dist;

    it("the middle of the head is a headshot, the chest is not", () => {
      const a = rig();
      place(a, { dist });
      lookAt(a.input, dist, HEAD);
      expect(shoot(a)).toMatchObject({ id: 0, head: true });
      expect([a.sim.monsters[0].hp, a.sim.player.headshots]).toEqual([100 - WEAPON.head, 1]);
      const b = rig();
      place(b, { dist });
      lookAt(b.input, dist, CHEST);
      const hit = shoot(b);
      expect(hit).toMatchObject({ id: 0, head: false });
      expect([b.sim.monsters[0].hp, b.sim.monsters[0].flash]).toEqual([100 - WEAPON.body, expect.closeTo(1, 0)]);
      // the spark is on the body, not in front of it
      expect(Math.hypot(hit!.x, hit!.z + dist)).toBeCloseTo(MONSTER.body.r, 2);
      expect(hit!.y + EYE_HEIGHT).toBeCloseTo(CHEST, 0);
    });

    it("the assist forgives a near miss, no more", () => {
      for (const [side, hits] of [[MONSTER.body.r + assist * 0.7, 1], [MONSTER.body.r + assist * 1.5 + 0.03, 0]]) {
        const r = rig();
        place(r, { dist });
        lookAt(r.input, dist, CHEST, side);
        shoot(r);
        expect(r.count("hit")).toBe(hits);
      }
      const over = rig();
      place(over, { dist });
      lookAt(over.input, dist, HEAD + MONSTER.head.r + assist * 1.3 + 0.06);
      expect(shoot(over)).toBeUndefined();
    });

    it("finds a creature that is still falling", () => {
      const r = rig();
      place(r, { dist, state: "emerge", ceiling: true, y: 1.2 });
      lookAt(r.input, dist, 1.2 + HEAD);
      expect(shoot(r)).toMatchObject({ head: true });
      const low = rig();
      place(low, { dist, state: "emerge", ceiling: true, y: 1.2 });
      lookAt(low.input, dist, 0.5);
      expect(shoot(low)).toBeUndefined();
    });
  });

  it("a miss ends at the weapon's range, also when the creature is behind the back", () => {
    const r = rig();
    place(r, { az: Math.PI });
    lookAt(r.input, 3, EYE_HEIGHT);
    shoot(r);
    expect(r.count("hit")).toBe(0);
    expect(r.log.find((e) => e.type === "shot")).toMatchObject({ id: -1, x: 0, y: 0, z: -WEAPON.range });
  });

  it("stops in the nearest creature", () => {
    const r = rig();
    place(r, { dist: 4 }, 0);
    place(r, { dist: 2 }, 1);
    lookAt(r.input, 2, 1.1);
    expect(shoot(r)).toMatchObject({ id: 1 });
    expect(r.sim.monsters[0].hp).toBe(100);
  });

  it.each(["portal", "dying", "free"] as const)("goes through a creature in state %s", (state) => {
    const r = rig();
    place(r, { state });
    lookAt(r.input, 3, CHEST);
    expect(shoot(r)).toBeUndefined();
  });

  it("survives a direction that is not a unit vector or not a number", () => {
    const r = rig();
    place(r, {});
    Object.assign(r.input, { fx: 0, fy: -55, fz: -300 });
    expect(shoot(r)).toBeDefined();
    Object.assign(r.input, { fx: NaN, fy: 0, fz: 0 });
    r.run(0.3);
    expect(r.count("hit")).toBeGreaterThan(1);
  });
});

describe("hits", () => {
  it("steady fire throws the creature back about 0.35 m, two shots do not", () => {
    const r = rig();
    const m = place(r, { dist: 2.5 });
    lookAt(r.input, 2.5, CHEST);
    r.input.trigger = true;
    r.run(1.5 / WEAPON.rate);
    expect([m.state, r.count("hit")]).toEqual(["walk", 2]);
    let near = m.dist;
    r.run(2 / WEAPON.rate, () => (near = Math.min(near, m.dist)));
    r.input.trigger = false;
    expect(m.state).toBe("stagger");
    r.run(MONSTER.stagger - 0.05);
    expect(m.dist - near).toBeCloseTo(0.35, 1);
    r.run(0.15);
    expect(m.state).toBe("walk");
  });

  it("during the windup three body shots break the attack", () => {
    for (const [shots, hp] of [[2, PLAYER.hp - MONSTER.damage], [3, PLAYER.hp]]) {
      const r = rig();
      const m = place(r, { state: "windup", dist: MONSTER.reach });
      lookAt(r.input, MONSTER.reach, CHEST);
      r.run(MONSTER.windup + 0.1, () => (r.input.trigger = r.sim.player.shots < shots));
      expect(r.sim.player.hp).toBe(hp);
      expect(m.hp).toBe(100 - shots * WEAPON.body);
    }
  });

  it("a kill scores with the combo, falls apart and frees its place", () => {
    const r = rig();
    lookAt(r.input, 3, HEAD);
    for (let i = 0; i < 3; i++) {
      const m = place(r, { hp: 30 });
      r.input.trigger = true;
      r.run(FRAME);
      r.input.trigger = false;
      expect(m.state).toBe("dying");
      r.run(MONSTER.dying + 0.05, () => r.sim.monsters.forEach((o) => o !== m && (o.state = "free")));
      expect(["free", "portal"]).toContain(m.state);
    }
    expect(r.log.filter((e) => e.type === "kill").map((e) => [e.value, e.head])).toEqual([[150, true], [165, true], [180, true]]);
    expect(r.sim.player).toMatchObject({ kills: 3, combo: 3, bestCombo: 3, score: 495 });
  });
});

describe("attack", () => {
  const attack = (dodgeBefore: number | null): Rig => {
    const r = rig();
    place(r, { dist: MONSTER.reach + 0.02, speed: 0.6 });
    r.sim.player.combo = 4;
    let t = 0;
    r.run(3, () => {
      if (r.count("windup") === 0 || r.count("strike") + r.count("dodge") > 0) return;
      t += FRAME;
      if (dodgeBefore !== null && Math.abs(MONSTER.windup - t - dodgeBefore) < FRAME / 2) r.input.dodge = "button";
    });
    return r;
  };

  it("the blow costs health and the combo", () => {
    const r = attack(null);
    expect([r.count("strike"), r.count("dodge")]).toEqual([1, 0]);
    expect(r.sim.player).toMatchObject({ hp: PLAYER.hp - MONSTER.damage, combo: 0 });
  });

  it.each([0.02, 0.15, 0.5, 0.8])("a side step %f s before it saves the player", (before) => {
    const r = attack(before);
    expect([r.count("strike"), r.count("dodge")]).toEqual([0, 1]);
    expect(r.sim.player).toMatchObject({ hp: PLAYER.hp, combo: 4 });
  });

  it("a side step before the windup is too early", () => {
    const r = rig();
    place(r, { dist: MONSTER.reach + 0.3, speed: 0.6 });
    r.input.dodge = "button";
    r.run(3);
    expect([r.count("strike"), r.count("dodge")]).toEqual([1, 0]);
  });

  it("after the blow it steps back and walks again", () => {
    const r = rig();
    const m = place(r, { state: "windup", dist: MONSTER.reach });
    r.run(MONSTER.windup + 0.05);
    expect([m.state, threat(m)]).toEqual(["strike", 1]);
    r.run(MONSTER.strike - 0.03);
    expect(m.state).toBe("walk");
    expect(m.dist).toBeCloseTo(MONSTER.reach + 0.9, 1);
  });

  it("only two attack at the same time, the others wait behind them", () => {
    const r = rig();
    for (let i = 0; i < MAX_MONSTERS; i++) place(r, { az: i * 1.5, dist: 2.5, speed: 0.6 }, i);
    let most = 0;
    r.run(20, () => {
      r.sim.player.hp = PLAYER.hp;
      const close = r.sim.monsters.filter((m) => m.dist < MONSTER.reach + 0.45).length;
      const busy = r.sim.monsters.filter((m) => m.state === "windup" || m.state === "strike").length;
      most = Math.max(most, busy, close);
    });
    expect(most).toBe(2);
    // and everybody gets a turn
    expect(new Set(r.log.filter((e) => e.type === "strike").map((e) => e.id)).size).toBe(MAX_MONSTERS);
  });
});

describe("walk", () => {
  it("comes straight with a small sway, lurching, with a step every stride", () => {
    const r = rig();
    const m = place(r, { dist: 5, speed: 0.6, walked: 0 });
    let slow = 1;
    let fast = 0;
    let swing = 0;
    let before = m.dist;
    r.run(4, () => {
      const v = (before - m.dist) / FRAME;
      before = m.dist;
      slow = Math.min(slow, v);
      fast = Math.max(fast, v);
      swing = Math.max(swing, Math.abs(m.az));
      expect(Math.abs(m.lean)).toBeLessThanOrEqual(1);
    });
    expect(5 - m.dist).toBeCloseTo(0.6 * 4, 0);
    expect(5 - m.dist).toBeCloseTo(m.walked, 5);
    expect(fast / slow).toBeGreaterThan(1.8);
    expect(swing).toBeGreaterThan(1 * DEG);
    expect(swing).toBeLessThan(6 * DEG);
    const steps = r.log.filter((e) => e.type === "step");
    expect(steps.length).toBe(Math.floor(m.walked / MONSTER.stride));
    for (const s of steps) expect(s.y).toBe(-EYE_HEIGHT);
  });
});

// ------------------------------------------------------------------------------------------------------------------ bots

interface Bot {
  seed: number;
  /** degrees per second / degrees of error (one sigma) / seconds before it reacts to a new target */
  turn?: number;
  error?: number;
  react?: number;
  /** pulls the trigger when it is this close to the target, degrees */
  fireAt?: number;
  shoots?: boolean;
  immortal?: boolean;
  seconds?: number;
  each?: (yaw: number) => unknown;
}

/** Turns towards the nearest threat with a limited speed and a shaky hand and holds the trigger when it is about right. */
function play(r: Rig, o: Bot): Rig {
  const { sim, input } = r;
  const { turn = 200, error = 2, react = 0, fireAt = 4, shoots = true, seconds = 900 } = o;
  let a = o.seed * 7919;
  const rnd = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shake = (): number => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd()) * error * DEG;
  const dt = 1 / 30;
  const most = turn * DEG * dt;
  const toward = (d: number): number => Math.max(-most, Math.min(most, d));
  let [yaw, pitch, ey, ep, target, wait] = [0, 0, 0, 0, -1, 0];
  for (let i = 0; !sim.player.over && sim.player.time < seconds; i++) {
    let m: Monster | null = null;
    for (const c of sim.monsters) if (live(c) && (!m || c.dist < m.dist)) m = c;
    if (i % 6 === 0) [ey, ep] = [shake(), shake()];
    if (m && m.id !== target) [target, wait] = [m.id, react];
    wait -= dt;
    input.trigger = false;
    if (m && shoots && wait <= 0) {
      yaw = wrap(yaw + toward(wrap(m.az - yaw)));
      pitch += toward(Math.atan2(m.y + CHEST - EYE_HEIGHT, m.dist) - pitch);
      input.trigger = m.state !== "portal" && Math.abs(wrap(m.az - yaw)) < fireAt * DEG;
    }
    Object.assign(input, { fx: Math.sin(yaw + ey) * Math.cos(pitch + ep), fy: Math.sin(pitch + ep), fz: -Math.cos(yaw + ey) * Math.cos(pitch + ep) });
    if (o.immortal) sim.player.hp = sim.player.hpMax;
    sim.step(dt, input);
    o.each?.(yaw + ey);
  }
  return r;
}

describe("waves", () => {
  it("grow slowly to 8 creatures, alone at first and never more than two at once, healthier and faster each time", () => {
    const r = rig("kunduz", 5);
    const crowd: number[] = [];
    const most = new Map<number, { hp: number; speed: number }>();
    play(r, {
      seed: 5,
      immortal: true,
      seconds: 500,
      each: () => {
        const w = r.sim.player.wave;
        const all = r.sim.monsters.filter(live);
        crowd[w] = Math.max(crowd[w] ?? 0, all.length);
        for (const m of all) most.set(w, { hp: m.hpMax, speed: Math.max(most.get(w)?.speed ?? 0, m.speed) });
      },
    });
    expect(r.sim.player.wave).toBeGreaterThan(13);
    const sizes: number[] = [];
    for (const e of r.log) {
      if (e.type === "wave") sizes[e.value] = 0;
      if (e.type === "portal") sizes[sizes.length - 1]++;
    }
    expect(sizes.slice(1, 14)).toEqual([2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
    const limit = [0, 1, 1, 1];
    for (let w = 1; w < crowd.length; w++) expect(crowd[w]).toBeLessThanOrEqual(limit[w] ?? MAX_MONSTERS);
    expect(MAX_MONSTERS).toBe(2);
    expect(Math.max(...crowd.slice(4))).toBe(MAX_MONSTERS);
    expect([most.get(1)?.hp, most.get(6)?.hp, most.get(13)?.hp]).toEqual([100, 200, 340]);
    expect(most.get(13)!.speed).toBeGreaterThan(MONSTER.speed * 1.8);
    expect(most.get(13)!.speed).toBeLessThan(MONSTER.speed * 2.2);
  });

  it("between two waves there is a break and the player recovers a little", () => {
    const r = rig();
    r.sim.player.hp = 50;
    let ended = -1;
    let began = -1;
    let hp = 0;
    play(r, {
      seed: 2,
      seconds: 60,
      each: () => {
        if (ended < 0 && r.count("kill") === 2) ended = r.sim.player.time;
        if (began < 0 && r.sim.player.wave === 2) [began, hp] = [r.sim.player.time, r.sim.player.hp];
      },
    });
    expect(began - ended).toBeCloseTo(4, 0);
    expect(hp).toBe(50 + PLAYER.healPerWave);
  });

  it("the player is not flooded: at most six in any half minute of the first two, and a third of the time nobody is there", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = rig("kunduz", seed);
      const at: number[] = [];
      let [steps, quiet] = [0, 0];
      play(r, {
        seed,
        immortal: true,
        seconds: 120,
        each: () => {
          if (at.length < r.count("portal")) at.push(r.sim.player.time);
          steps++;
          if (r.sim.monsters.every((m) => m.state === "free")) quiet++;
        },
      });
      const most = Math.max(...at.map((t) => at.filter((u) => u >= t && u < t + 30).length));
      expect(most, `seed ${seed}`).toBeLessThanOrEqual(6);
      expect(quiet / steps, `seed ${seed}`).toBeGreaterThan(0.3);
    }
  });
});

describe("where they come from", () => {
  it("first in front of the player, wherever he looks; later fair, and about a third from behind", () => {
    let behind = 0;
    let all = 0;
    let ceiling = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const r = rig("kunduz", seed);
      Object.assign(r.input, { fx: Math.sin(2), fy: 0, fz: -Math.cos(2) });
      r.run(1.6);
      const first = r.sim.monsters.find(live)!;
      expect(Math.abs(wrap(first.az - 2))).toBeLessThanOrEqual(25 * DEG);

      let n = 1;
      let seen = r.log.length;
      play(r, {
        seed,
        immortal: true,
        seconds: 120,
        each: (yaw) => {
          for (; seen < r.log.length; seen++) {
            const e = r.log[seen];
            if (e.type !== "portal") continue;
            const m = r.sim.monsters[e.id];
            for (const o of r.sim.monsters) if (o !== m && live(o)) expect(Math.abs(wrap(o.az - m.portalAz))).toBeGreaterThan(49 * DEG);
            const off = Math.abs(wrap(m.portalAz - yaw));
            if (++n === 2) expect(off).toBeLessThanOrEqual(60 * DEG);
            const wall = m.ceiling ? [2, 2.8, CEILING] : [MONSTER.spawnMin, MONSTER.spawnMax, 1];
            expect(m.portalDist).toBeGreaterThanOrEqual(wall[0]);
            expect(m.portalDist).toBeLessThanOrEqual(wall[1]);
            expect(e.y).toBeCloseTo(wall[2] - EYE_HEIGHT, 5);
            expect(Math.hypot(e.x, e.z)).toBeCloseTo(m.portalDist, 5);
            if (r.sim.player.wave === 1) expect(m.ceiling).toBe(false);
            if (r.sim.player.wave < 3) continue;
            all++;
            if (off > 110 * DEG) behind++;
            if (m.ceiling) ceiling++;
          }
        },
      });
    }
    expect(all).toBeGreaterThan(300);
    expect(behind / all).toBeGreaterThan(0.25);
    expect(behind / all).toBeLessThan(0.42);
    expect(ceiling / all).toBeGreaterThan(0.18);
    expect(ceiling / all).toBeLessThan(0.32);
  });

  it("from the ceiling it falls faster and faster, lands once and then walks", () => {
    const r = rig();
    const heights: number[] = [];
    const c = place(r, { state: "portal", ceiling: true, y: CEILING, dist: 2.4, portalDist: 2.4 });
    r.run(MONSTER.portal + MONSTER.emerge + 0.1, () => c.state === "emerge" && heights.push(c.y));
    expect([c.state, c.y, r.count("land"), r.count("emerge")]).toEqual(["walk", 0, 1, 1]);
    const falling = heights.filter((y) => y > 0);
    for (let i = 2; i < falling.length; i++) expect(falling[i - 1] - falling[i]).toBeGreaterThan(falling[i - 2] - falling[i - 1]);
  });

  it("the night opens its portals for a shorter time and its creatures walk 10% slower", () => {
    const warn: number[] = [];
    const speed: number[] = [];
    for (const mode of MODES) {
      const r = rig(mode, 9);
      let t = 0;
      r.run(4, () => (t += r.sim.monsters[0].state === "portal" ? FRAME : 0));
      warn.push(t);
      speed.push(r.sim.monsters[0].speed);
    }
    expect(warn[0]).toBeCloseTo(MONSTER.portal, 1);
    expect(warn[1]).toBeLessThan(warn[0] * 0.8);
    expect(speed[1] / speed[0]).toBeCloseTo(0.9, 5);
  });

  it("growls are never closer than 0.8 s", () => {
    const r = rig("kunduz", 4);
    const at: number[] = [];
    play(r, { seed: 4, immortal: true, seconds: 200, each: () => at.length < r.count("growl") && at.push(r.sim.player.time) });
    expect(at.length).toBeGreaterThan(15);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(0.76);
  });
});

describe("time", () => {
  it("the same seed and inputs give the same game, another seed another one", () => {
    const game = (seed: number): string => JSON.stringify(play(rig("tun", seed), { seed: 1, seconds: 60 }).log);
    expect(game(11)).toBe(game(11));
    expect(game(11)).not.toBe(game(12));
  });

  it("a hidden tab costs at most 0.1 s, broken steps cost nothing", () => {
    const r = rig();
    for (const dt of [0, -1, NaN]) r.sim.step(dt, r.input);
    expect([r.sim.player.time, r.log.length]).toEqual([0, 0]);
    for (const dt of [3600, Infinity]) r.sim.step(dt, r.input);
    expect(r.sim.player.time).toBeCloseTo(0.2, 6);
  });

  it("the game runs equally fast at any frame rate", () => {
    const ends = [20, 60, 144].map((fps) => {
      const r = rig();
      r.run(60, undefined, 1 / fps);
      return r.sim.player.time;
    });
    expect(Math.max(...ends) - Math.min(...ends)).toBeLessThan(0.3);
  });

  it("after the end nothing changes any more", () => {
    const r = rig();
    r.run(60);
    expect(r.sim.player).toMatchObject({ over: true, hp: 0 });
    expect(r.log.slice(-2).map((e) => e.type)).toEqual(["strike", "over"]);
    const before = JSON.stringify([r.sim.player, r.sim.monsters, r.log.length]);
    Object.assign(r.input, { trigger: true, reload: true, dodge: "button" });
    r.run(5);
    expect(JSON.stringify([r.sim.player, r.sim.monsters, r.log.length])).toBe(before);
  });
});

describe("threat", () => {
  it("grows from nothing (free, dying, a portal just opening) to 1 (strike)", () => {
    const m = place(rig(), {});
    const of = (over: Partial<Monster>): number => threat(Object.assign(m, { t: 0, dist: 5 }, over));
    for (const state of ["free", "dying", "portal"] as const) expect(of({ state })).toBe(0);
    const order = [of({ state: "portal", t: 1 }), of({ state: "walk", dist: 4.5 }), of({ state: "walk", dist: 2 }), of({ state: "windup", dist: 1.25 }), of({ state: "strike" })];
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
    expect(order[4]).toBe(1);
  });
});

describe.each(MODES)("difficulty, %s", (mode) => {
  const games = (o: Omit<Bot, "seed">): { wave: number[]; time: number[] } => {
    const all = Array.from({ length: 31 }, (_, i) => play(rig(mode, i + 1), { ...o, seed: i + 1 }).sim.player);
    return { wave: all.map((p) => p.wave).sort((a, b) => a - b), time: all.map((p) => p.time).sort((a, b) => a - b) };
  };

  it("who never shoots is dead within 25-60 s", () => {
    const { time } = games({ shoots: false });
    expect(time[0]).toBeGreaterThan(25);
    expect(time[30]).toBeLessThan(60);
  });

  it("a slow, badly aiming player survives about 2-3 minutes", () => {
    const { time } = games({ turn: 90, error: 6, react: 0.6, fireAt: 15 });
    expect(time[15]).toBeGreaterThan(120);
    expect(time[15]).toBeLessThan(200);
  });

  it("an attentive player gets to wave 11-15, but not for ever", () => {
    const { wave } = games({ turn: 200, error: 2 });
    expect(wave[15]).toBeGreaterThanOrEqual(11);
    expect(wave[15]).toBeLessThanOrEqual(15);
    expect(wave[3]).toBeGreaterThanOrEqual(9);
    expect(wave[30]).toBeLessThanOrEqual(20);
  });
});
