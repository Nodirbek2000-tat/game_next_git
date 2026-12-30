import { expect, test, type APIRequestContext } from "@playwright/test";

// What a search engine gets: the HTML of the server, without running any script.

const YANDEX_BOT = "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const PRIVATE_PAGES = ["/kirish", "/profil", "/sozlamalar", "/reyting", "/play/meva-ninja"];

const pathOf = (url: string): string => new URL(url, "http://x").pathname;
const all = (html: string, re: RegExp): string[] => [...html.matchAll(re)].map((m) => m[1]);
const meta = (html: string, name: string): string[] => all(html, new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`, "g"));

async function pageHtml(request: APIRequestContext, path: string, userAgent = YANDEX_BOT): Promise<string> {
  const res = await request.get(path, { headers: { "User-Agent": userAgent } });
  expect(res.status(), path).toBe(200);
  // the data for the browser's scripts repeats the page: only the real tags count
  return (await res.text()).replace(/<script(?! type="application\/ld\+json")[\s\S]*?<\/script>/g, "");
}

async function sitemapPaths(request: APIRequestContext): Promise<string[]> {
  const xml = await (await request.get("/sitemap.xml")).text();
  return all(xml, /<loc>([^<]+)<\/loc>/g).map(pathOf);
}

test("every page of the sitemap has a complete head, one h1 and a working preview picture", async ({ request }) => {
  const paths = await sitemapPaths(request);
  expect(paths.length).toBeGreaterThan(30);
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const path of paths) {
    const html = await pageHtml(request, path);
    const title = all(html, /<title>([^<]*)<\/title>/g);
    expect(title, path).toHaveLength(1);
    titles.add(title[0]);
    expect(meta(html, "description"), path).toHaveLength(1);
    descriptions.add(meta(html, "description")[0]);
    expect(all(html, /<link rel="canonical" href="([^"]+)"/g).map(pathOf), path).toEqual([path]);
    expect(meta(html, "robots"), path).toEqual([]);
    expect(html.match(/<h1[\s>]/g), path).toHaveLength(1);
    // the text is in <main> itself, not in a hidden block after the footer that waits for a script
    expect(html.slice(html.indexOf("<main"), html.indexOf("</main>")), path).toMatch(/<h1[\s>]/);
    const [picture] = meta(html, "og:image");
    const res = await request.get(pathOf(picture));
    expect(res.headers()["content-type"], `${path} ${picture}`).toBe("image/jpeg");
    for (const json of all(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) expect(() => JSON.parse(json), path).not.toThrow();
  }
  expect(titles.size).toBe(paths.length);
  expect(descriptions.size).toBe(paths.length);
});

test("every page of the sitemap can be reached by links from the home page, and no link is broken", async ({ request }) => {
  const seen = new Set<string>(["/"]);
  const queue = ["/"];
  for (let path = queue.shift(); path; path = queue.shift()) {
    const html = await pageHtml(request, path);
    for (const link of new Set(all(html, /<a [^>]*href="(\/[^"#?]*)/g))) {
      if (seen.has(link)) continue;
      seen.add(link);
      queue.push(link);
    }
  }
  for (const path of await sitemapPaths(request)) expect([...seen], path).toContain(path);
});

test("private pages stay out of the search and robots.txt lets the robot read that", async ({ request }) => {
  for (const path of PRIVATE_PAGES) expect(meta(await pageHtml(request, path), "robots"), path).toEqual(["noindex, follow"]);
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).not.toMatch(/^Disallow: *\S/m);
  expect(robots).toMatch(/^Sitemap: .+\/sitemap\.xml$/m);
});

test("an unknown address is a real 404, /oyin/fitnes moves to /fitnes", async ({ request }) => {
  for (const userAgent of [YANDEX_BOT, CHROME]) {
    for (const path of ["/oyin/yoq", "/play/yoq", "/yoq"]) {
      const res = await request.get(path, { headers: { "User-Agent": userAgent } });
      expect(res.status(), path).toBe(404);
    }
  }
  const moved = await request.get("/oyin/fitnes", { maxRedirects: 0 });
  expect(moved.status()).toBe(308);
  expect(pathOf(moved.headers().location)).toBe("/fitnes");
});

test("a game card starts the game anywhere, its small link opens the page about the game", async ({ page }) => {
  await page.goto("/oyinlar");
  const card = page.locator("article").filter({ has: page.locator('a[href="/play/poyga"]') });
  const box = (await card.boundingBox())!;
  const target = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("a")?.getAttribute("href"), [x, y]);
  await card.scrollIntoViewIfNeeded();
  expect(await target(box.x + 24, (await card.boundingBox())!.y + 24)).toBe("/play/poyga");
  await card.getByRole("link", { name: "Qanday o‘ynaladi?" }).click();
  await expect(page).toHaveURL(/\/oyin\/poyga$/);
  await expect(page.getByRole("link", { name: "O‘ynash" })).toHaveAttribute("href", "/play/poyga");
});
