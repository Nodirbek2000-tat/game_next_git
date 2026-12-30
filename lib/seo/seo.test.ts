// @vitest-environment node
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { GAMES, KIDS_GAMES, MAIN_GAMES } from "@/lib/games";
import { SITE_URL } from "@/lib/site";
import { GAME_SEO, KIDS_GROUPS, MAIN_GROUPS, relatedGames, SCHOOL_GROUPS, type GameGroup } from "./game-seo";
import { cardArt, ogImage, OWN_ART } from "./images";
import { breadcrumbs, jsonLdHtml } from "./json-ld";
import { pageMetadata } from "./metadata";

const visible = GAMES.filter((g) => !g.hidden);
const publicFile = (path: string): string => join(process.cwd(), "public", path);

/** what a search result shows: longer texts are cut */
const TITLE_MAX = 48;
const DESCRIPTION_MIN = 110;
const DESCRIPTION_MAX = 165;

describe("search texts of the games", () => {
  it("every listed game has its own texts, and no text is left behind for a removed game", () => {
    expect(Object.keys(GAME_SEO).sort()).toEqual(visible.map((g) => g.slug).sort());
  });

  it.each(visible.map((g) => g.slug))("%s: title and description fit a search result", (slug) => {
    const { title, description } = GAME_SEO[slug];
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(description.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });

  it("no two games share a title or a description", () => {
    const texts = Object.values(GAME_SEO);
    expect(new Set(texts.map((t) => t.title)).size).toBe(texts.length);
    expect(new Set(texts.map((t) => t.description)).size).toBe(texts.length);
  });

  it("texts are Uzbek Latin with the site's apostrophes (‘ ’), no Cyrillic", () => {
    for (const { title, description } of Object.values(GAME_SEO)) {
      expect(`${title} ${description}`).not.toMatch(/[\u0400-\u04FF'`\u02BB\u02BC]/);
    }
  });
});

describe("images", () => {
  it.each(["home", "oyinlar", "bogcha", "fitnes", ...visible.map((g) => g.slug)])("%s has a link preview (npm run seo:images)", (name) => {
    expect(existsSync(publicFile(ogImage(name)))).toBe(true);
  });

  it("card art exists and is shown only for the game it was drawn for", () => {
    for (const slug of Object.keys(OWN_ART)) expect(existsSync(publicFile(cardArt(slug)!.src))).toBe(true);
    // poyga's link preview borrows the picture of mashina: its page must not present it as its own
    expect(cardArt("poyga")).toBeNull();
  });
});

describe("links between the pages", () => {
  const grouped = (groups: readonly GameGroup[]): string[] => groups.flatMap((g) => g.slugs);

  it("every listed game is in a group of its own section", () => {
    for (const g of MAIN_GAMES) expect(grouped(MAIN_GROUPS)).toContain(g.slug);
    for (const g of KIDS_GAMES) expect(grouped(KIDS_GROUPS)).toContain(g.slug);
  });

  it("groups name only listed games", () => {
    for (const slug of [...grouped(MAIN_GROUPS), ...grouped(KIDS_GROUPS), ...grouped(SCHOOL_GROUPS)]) expect(visible.map((g) => g.slug)).toContain(slug);
  });

  it("related games: the same section, never the game itself, never a hidden one", () => {
    for (const g of visible) {
      const related = relatedGames(g);
      expect(related).toHaveLength(4);
      for (const r of related) {
        expect(r.slug).not.toBe(g.slug);
        expect(r.audience).toBe(g.audience);
        expect(r.hidden).not.toBe(true);
      }
    }
  });
});

describe("sitemap and robots", () => {
  const urls = sitemap().map((e) => e.url);

  it("lists the pages worth finding and every listed game once", () => {
    expect(urls).toEqual(expect.arrayContaining([SITE_URL, `${SITE_URL}/oyinlar`, `${SITE_URL}/bogcha`, `${SITE_URL}/fitnes`, `${SITE_URL}/dam-olish-daqiqasi`, `${SITE_URL}/premium`]));
    for (const g of visible) expect(urls).toContain(`${SITE_URL}/oyin/${g.slug}`);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("leaves out account pages, play screens and hidden games", () => {
    for (const path of ["/kirish", "/profil", "/sozlamalar", "/reyting", "/boshqaruv", "/oyin/bogcha-demo", "/oyin/fitnes"]) expect(urls).not.toContain(`${SITE_URL}${path}`);
    expect(urls.some((u) => u.includes("/play/"))).toBe(false);
  });

  it("robots.txt blocks nothing: a blocked page hides its noindex tag from the robot", () => {
    const { rules, sitemap: map } = robots();
    expect(rules).toEqual({ userAgent: "*", allow: "/" });
    expect(map).toBe(`${SITE_URL}/sitemap.xml`);
  });
});

describe("helpers", () => {
  it("pageMetadata: canonical, a full openGraph (a page's object replaces the layout's) and its own picture", () => {
    const m = pageMetadata({ title: "T", description: "D", path: "/bogcha", image: "bogcha", imageAlt: "A" });
    expect(m).toMatchObject({
      title: "T",
      description: "D",
      alternates: { canonical: "/bogcha" },
      openGraph: { type: "website", locale: "uz_UZ", siteName: "Move and Play", url: "/bogcha", images: [{ url: "/og/bogcha.jpg", width: 1200, height: 630, alt: "A" }] },
    });
  });

  it("jsonLdHtml cannot close the script tag it is printed in", () => {
    expect(jsonLdHtml({ name: "</script><b>" })).not.toContain("<");
    expect(JSON.parse(jsonLdHtml({ name: "</script>" }))).toEqual({ name: "</script>" });
  });

  it("breadcrumbs: numbered, absolute, with the address in both fields (Google reads item, Yandex url)", () => {
    const list = breadcrumbs([
      { name: "O‘yinlar", path: "/oyinlar" },
      { name: "Boks", path: "/oyin/boks" },
    ]).itemListElement;
    expect(list.map((x) => x.position)).toEqual([1, 2]);
    expect(list[1]).toMatchObject({ name: "Boks", item: `${SITE_URL}/oyin/boks`, url: `${SITE_URL}/oyin/boks` });
  });
});
