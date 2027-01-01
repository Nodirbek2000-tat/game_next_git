import { beforeEach, describe, expect, it } from "vitest";
import { deviceQuat } from "./aim";
import { DODGE, MAX_MONSTERS, type AimView, type Monster, type Quat, type SimEvent, type SimView } from "./config";
import { Hud, turnOf } from "./hud";
import { Sim } from "./sim";

const DEG = Math.PI / 180;
/** the camera rolled by `deg` (counter-clockwise = the top of the phone goes to the left) */
const rolled = (deg: number): Quat => ({ x: 0, y: 0, z: Math.sin((deg * DEG) / 2), w: Math.cos((deg * DEG) / 2) });
const aim = (yaw: number): AimView => ({ q: rolled(0), yaw, pitch: 0, source: "gyro" });
const event = (over: Partial<SimEvent>): SimEvent => ({ type: "windup", id: 0, x: 0, y: 0, z: 0, value: 0, head: false, ...over });

describe("turnOf", () => {
  it.each([
    [0, 0],
    [90, 1],
    [180, 2],
    [-90, 3],
  ] as const)("phone rolled by %i degrees -> %i quarter turns", (deg, turn) => {
    expect(turnOf(rolled(deg), 0)).toBe(turn);
  });

  it("does not flicker when the phone is held askew", () => {
    expect(turnOf(rolled(50), 0)).toBe(0);
    expect(turnOf(rolled(40), 1)).toBe(1);
    expect(turnOf(rolled(25), 1)).toBe(0);
  });

  it("keeps the last answer while the phone looks at the floor", () => {
    const down: Quat = { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };
    expect(turnOf(down, 1)).toBe(1);
    expect(turnOf(down, 0)).toBe(0);
  });

  it("is 0 when the page has turned with the phone, 1 when it could not", () => {
    const q = rolled(0);
    // landscape with the top of the phone to the left: beta 0, gamma -90
    expect(turnOf(deviceQuat(30, 0, -89, 90, q), 0)).toBe(0);
    expect(turnOf(deviceQuat(30, 0, -89, 0, q), 0)).toBe(1);
  });
});

describe("Hud", () => {
  let root: HTMLElement;
  let hud: Hud;
  let sim: Sim;
  const el = (name: string): HTMLElement => root.querySelector(`[data-h="${name}"]`)!;
  const put = (over: Partial<Monster>): void => void Object.assign(sim.monsters[0], { state: "walk", dist: 3, az: 0 }, over);
  const arrowX = (): number => Number(/translate\((-?[\d.]+)px/.exec(el("arrow0").style.transform)?.[1]);

  beforeEach(() => {
    root = document.createElement("div");
    const names = ["hp", "hpbox", "score", "wave", "ammo", "ammobar", "ammobox", "cross", "say", "pop", "blood", "dodge", "dodgebar"];
    root.innerHTML = [...names, ...Array.from({ length: MAX_MONSTERS }, (_, i) => `arrow${i}`)].map((n) => `<i data-h="${n}"></i>`).join("");
    hud = new Hud();
    hud.attach(root);
    hud.resize(844, 390, 32);
    sim = new Sim("kunduz", () => undefined, 1);
  });

  it.each([
    [60, 1],
    [-60, -1],
    [170, 1],
    [-170, -1],
  ])("a creature %i degrees aside: the arrow is on that side", (deg, side) => {
    put({ az: deg * DEG });
    hud.update(sim, aim(0), 0);
    expect(el("arrow0").dataset.on).toBe("1");
    expect(Math.sign(arrowX())).toBe(side);
  });

  it("the arrow follows the turn of the player and goes away when the creature is seen", () => {
    put({ az: 90 * DEG });
    hud.update(sim, aim(170 * DEG), 0);
    expect(arrowX()).toBeLessThan(0);
    hud.update(sim, aim(90 * DEG), 16);
    expect(el("arrow0").dataset.on).toBe("0");
  });

  it("an upright page on a phone held sideways: turned, and as wide as the page is high", () => {
    hud.resize(390, 844, 63);
    put({ az: 25 * DEG });
    hud.update(sim, aim(0), 0);
    // upright the picture is only 31 degrees wide: outside
    expect([root.dataset.turn, root.dataset.narrow, el("arrow0").dataset.on]).toEqual(["0", "1", "1"]);
    expect(hud.turnWith(rolled(90))).toBe(true);
    expect(hud.turnWith(rolled(88))).toBe(false);
    hud.update(sim, aim(0), 16);
    expect([root.dataset.turn, root.dataset.narrow, el("arrow0").dataset.on]).toEqual(["1", "0", "0"]);
  });

  it("tells a new player to dodge, not one who knows it", () => {
    const view: SimView = sim;
    hud.onEvent(event({}), view);
    expect([el("say").textContent, el("say").dataset.on]).toEqual(["Chap bering!", "1"]);
    hud.update(sim, aim(0), 2000);
    expect(el("say").dataset.on).toBe("0");
    hud.onEvent(event({ type: "dodge", value: DODGE.points }), view);
    expect(el("pop").textContent).toContain(`+${DODGE.points}`);
    hud.onEvent(event({ type: "dodge" }), view);
    expect(el("pop").textContent).toBe("Chap berdingiz!");
    hud.onEvent(event({}), view);
    expect(el("say").dataset.on).toBe("0");
  });

  it("shows how full the dodge button is and that the phone felt a movement", () => {
    sim.player.dodge = 0.5;
    hud.moved();
    hud.update(sim, aim(0), 1);
    expect([el("dodgebar").style.transform, el("dodge").dataset.ready, el("dodge").dataset.moved]).toEqual(["scaleX(0.50)", "0", "1"]);
    sim.player.dodge = 1;
    hud.update(sim, aim(0), 1000);
    expect([el("dodge").dataset.ready, el("dodge").dataset.moved]).toEqual(["1", "0"]);
  });
});
