// Structured data (schema.org) for the search engines. Only facts that the page itself shows: no ratings, no prices (the free list and
// the price change in the admin panel).

import type { GameInfo } from "@/lib/games";
import { BRAND_NAME, BOT_URL, SITE_NAME, SITE_URL } from "@/lib/site";
import { GAME_SEO } from "./game-seo";
import { ogImage } from "./images";

const ORG_ID = `${SITE_URL}/#org`;

/** JSON for a <script type="application/ld+json">: "<" is escaped so that no text can close the tag */
export const jsonLdHtml = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");

/** home page only: the site name in the results and the logo */
export const siteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: BRAND_NAME,
      alternateName: [SITE_NAME, new URL(SITE_URL).hostname],
      url: `${SITE_URL}/`,
      inLanguage: "uz",
      publisher: { "@id": ORG_ID },
    },
    {
      "@type": "Organization",
      "@id": ORG_ID,
      name: BRAND_NAME,
      alternateName: SITE_NAME,
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/brand/icon-512.png`,
      sameAs: [BOT_URL],
    },
  ],
};

export interface Crumb {
  name: string;
  path: string;
}

export function breadcrumbs(crumbs: readonly Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    // Google reads `item`, Yandex reads `url`
    itemListElement: crumbs.map(({ name, path }, i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE_URL}${path}`, url: `${SITE_URL}${path}` })),
  };
}

export function gameJsonLd(game: GameInfo) {
  return {
    "@context": "https://schema.org",
    // not WebApplication too: Google then asks for a price and for ratings, and the page shows neither
    "@type": "VideoGame",
    name: game.title,
    description: GAME_SEO[game.slug]?.description ?? game.short,
    url: `${SITE_URL}/oyin/${game.slug}`,
    image: `${SITE_URL}${ogImage(game.slug)}`,
    inLanguage: "uz",
    applicationCategory: "GameApplication",
    operatingSystem: "Web",
    gamePlatform: "Web browser",
    publisher: { "@id": ORG_ID },
  };
}
