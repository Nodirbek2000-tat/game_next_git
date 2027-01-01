import { expect, test, type Page } from "@playwright/test";

// The hidden rear-camera game with a fake camera and a fake gyroscope: a small bot inside the page turns "the phone" and shoots.
// Needs a server that has /arcade/ajina; BASE_URL overrides the address of playwright.config.ts.

interface Mon {
  state: string;
  az: number;
  dist: number;
  y: number;
}
interface Peek {
  sim: { monsters: Mon[]; player: { score: number; kills: number; hp: number; over: boolean; shots: number }; step(dt: number, i: unknown): void } | null;
  aim: { yaw: number; pitch: number; source: "gyro" | "touch" };
  sound: { live: { ac: AudioContext } | null };
}
type Win = Window & { __ajina: Peek; __bot?: ReturnType<typeof setInterval>; __look: (yaw: number, pitch: number) => void };

async function setup(page: Page, o: { camera: boolean; gyro: boolean }): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((opt) => {
    navigator.mediaDevices.getUserMedia = () => {
      if (!opt.camera) return Promise.reject(new DOMException("no", "NotAllowedError"));
      const c = document.createElement("canvas");
      c.width = 1280;
      c.height = 720;
      const x = c.getContext("2d")!;
      const draw = (): void => {
        x.fillStyle = "#b9ab97";
        x.fillRect(0, 0, 1280, 720);
        x.fillStyle = "#7a6a58";
        x.fillRect(0, 520, 1280, 200);
        x.fillStyle = "#5b4636";
        x.fillRect(820, 130, 210, 400);
      };
      draw();
      setInterval(draw, 200);
      return Promise.resolve(c.captureStream(15));
    };
    const w = window as unknown as Win;
    // phone held upright: beta 90 = the rear camera looks at the horizon, alpha grows to the left
    w.__look = (yaw, pitch) => {
      const e = Object.assign(new Event("deviceorientation"), { alpha: (((-yaw * 180) / Math.PI) % 360 + 360) % 360, beta: 90 + (pitch * 180) / Math.PI, gamma: 0 });
      window.dispatchEvent(e);
    };
    if (opt.gyro) setInterval(() => !w.__bot && w.__look(0, 0), 50);
  }, o);
  // Chrome asks for the sensors like the iPhone does, and a test browser answers "denied" unless they are granted here
  if (o.gyro) await page.context().grantPermissions(["accelerometer", "gyroscope"]);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`${process.env.BASE_URL ?? ""}/arcade/ajina?debug=1`);
  return errors;
}

/** start -> how to play -> countdown */
async function begin(page: Page): Promise<void> {
  await page.getByTestId("start").click();
  await phase(page, "ready");
  await page.getByTestId("go").click();
}

const phase = (page: Page, p: string): Promise<void> => expect(page.getByTestId("ajina")).toHaveAttribute("data-phase", p, { timeout: 30_000 });

test("turns with the phone, shoots the creatures, pauses", async ({ page }) => {
  const errors = await setup(page, { camera: true, gyro: true });
  await begin(page);
  await phase(page, "play");
  // the phone turns to the right -> so does the aim
  expect(await page.evaluate(() => (window as unknown as Win).__ajina.aim.source)).toBe("gyro");
  await page.evaluate(() => {
    const w = window as unknown as Win;
    w.__bot = setInterval(() => w.__look(1.2, 0.2), 16);
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__ajina.aim.yaw)).toBeCloseTo(1.2, 1);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__ajina.aim.pitch)).toBeCloseTo(0.2, 1);
  await page.evaluate(() => {
    const w = window as unknown as Win;
    clearInterval(w.__bot);
    w.__bot = setInterval(() => {
      const live = w.__ajina.sim!.monsters.filter((m) => ["emerge", "walk", "windup", "strike", "stagger"].includes(m.state)).sort((a, b) => a.dist - b.dist)[0];
      if (live) w.__look(live.az, Math.atan2(live.y + 1 - 1.5, live.dist));
    }, 16);
  });
  const fire = (await page.getByTestId("fire").boundingBox())!;
  await page.mouse.move(fire.x + fire.width / 2, fire.y + fire.height / 2);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__ajina.sim!.player.kills), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await page.mouse.up();
  expect(Number(await page.getByTestId("score").textContent())).toBeGreaterThanOrEqual(200);
  await page.getByTestId("pause").click();
  await phase(page, "pause");
  // the camera picture stands still, so the screen may go dark
  const still = (): Promise<boolean> => page.evaluate(() => document.querySelector("video")!.paused);
  expect(await still()).toBe(true);
  await page.getByTestId("resume").click();
  await phase(page, "play");
  expect(await still()).toBe(false);
  expect(errors).toEqual([]);
});

test("a player who does not shoot is beaten, sees the result and can play again", async ({ page }) => {
  const errors = await setup(page, { camera: true, gyro: true });
  await page.getByTestId("mode-tun").click();
  await begin(page);
  await phase(page, "play");
  await page.evaluate(() => {
    const s = (window as unknown as Win).__ajina.sim!;
    // the same game, only faster than the clock
    for (let i = 0; i < 6000 && !s.player.over; i++) s.step(0.05, { fx: 0, fy: 0, fz: -1, trigger: false, reload: false, dodge: null });
  });
  await expect(page.getByTestId("over")).toBeVisible({ timeout: 15_000 });
  // the closing sound ends and the speaker goes to sleep; the next game must wake it
  const speaker = (): Promise<string | undefined> => page.evaluate(() => (window as unknown as Win).__ajina.sound.live?.ac.state);
  await expect.poll(speaker).toBe("suspended");
  await page.getByTestId("again").click();
  await phase(page, "play");
  expect(await speaker()).toBe("running");
  expect(errors).toEqual([]);
});

test("without a camera and a gyroscope it is played with the finger", async ({ page }) => {
  const errors = await setup(page, { camera: false, gyro: false });
  await page.getByTestId("start").click();
  await phase(page, "nocam");
  await page.getByTestId("no-camera").click();
  await phase(page, "ready");
  await page.getByTestId("go").click();
  await phase(page, "play");
  const before = await page.evaluate(() => (window as unknown as Win).__ajina.aim.yaw);
  await page.mouse.move(300, 200);
  await page.mouse.down();
  await page.mouse.move(460, 200, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__ajina.aim.yaw)).toBeGreaterThan(before + 0.2);
  expect(errors).toEqual([]);
});

test("one thumb aims while the other one fires, and nothing jumps", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true });
  const page = await context.newPage();
  const errors = await setup(page, { camera: true, gyro: false });
  await begin(page);
  await phase(page, "play");
  const fire = (await page.getByTestId("fire").boundingBox())!;
  const right = { x: fire.x + fire.width / 2, y: fire.y + fire.height / 2, id: 1 };
  const cdp = await context.newCDPSession(page);
  const touch = (type: string, points: { x: number; y: number; id: number }[]): Promise<unknown> => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
  const yaw = (): Promise<number> => page.evaluate(() => (window as unknown as Win).__ajina.aim.yaw);
  await touch("touchStart", [right]);
  await touch("touchStart", [right, { x: 200, y: 200, id: 2 }]);
  let last = await yaw();
  let most = 0;
  for (let x = 200; x >= 120; x -= 10) {
    await touch("touchMove", [right, { x, y: 200, id: 2 }]);
    await page.waitForTimeout(40);
    const now = await yaw();
    most = Math.max(most, Math.abs(now - last));
    last = now;
  }
  expect(Math.abs(last)).toBeGreaterThan(0.1);
  expect(most).toBeLessThan(0.3);
  // the pause button works although the other finger is still on the trigger
  const pause = (await page.getByTestId("pause").boundingBox())!;
  await touch("touchStart", [right, { x: pause.x + pause.width / 2, y: pause.y + pause.height / 2, id: 3 }]);
  await phase(page, "pause");
  expect(errors).toEqual([]);
  await context.close();
});

test("a page that cannot turn: buttons and weapon turn with the phone", async ({ page }) => {
  const errors = await setup(page, { camera: true, gyro: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const w = window as unknown as Win;
    // held sideways, the top of the phone to the left
    w.__bot = setInterval(() => window.dispatchEvent(Object.assign(new Event("deviceorientation"), { alpha: 30, beta: 0, gamma: -88 })), 30);
  });
  await begin(page);
  await expect(page.getByTestId("ajina")).toHaveAttribute("data-turn", "1");
  await phase(page, "play");
  // the trigger lies under the right thumb: on the upright page that is the bottom left corner
  const fire = (await page.getByTestId("fire").boundingBox())!;
  expect(fire.x).toBeLessThan(120);
  expect(fire.y).toBeGreaterThan(600);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(errors).toEqual([]);
});
