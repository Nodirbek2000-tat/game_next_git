import type { MetadataRoute } from "next";
import { GAMES } from "@/lib/games";
import { cardArt } from "@/lib/seo/images";
import { SITE_URL } from "@/lib/site";

/** The pages worth finding in a search. `priority`: Google ignores it, Yandex loads the pages in this order. */
const PAGES: readonly { path: string; priority: number }[] = [
  { path: "", priority: 1 },
  { path: "/oyinlar", priority: 0.9 },
  { path: "/bogcha", priority: 0.9 },
  { path: "/fitnes", priority: 0.9 },
  { path: "/dam-olish-daqiqasi", priority: 0.8 },
  { path: "/premium", priority: 0.6 },
];
const GAME_PRIORITY = 0.8;

// no lastModified: a date that is not the real date of the content is worse than none
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...PAGES.map(({ path, priority }) => ({ url: `${SITE_URL}${path}`, priority })),
    ...GAMES.filter((g) => !g.hidden).map((g) => {
      const art = cardArt(g.slug);
      return { url: `${SITE_URL}/oyin/${g.slug}`, priority: GAME_PRIORITY, ...(art ? { images: [`${SITE_URL}${art.src}`] } : {}) };
    }),
  ];
}
