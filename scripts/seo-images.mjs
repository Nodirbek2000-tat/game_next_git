// Images search engines and messengers show: link previews (og:image), the favicon and the card art of the game pages.
//
//   npm run seo:images
//
// SOURCES: assets-src/cards/*.jpg (card art), public/brand/icon-512.png (app icon), lib/games.ts (titles, short lines, colours).
// OUTPUTS (committed, overwritten on every run):
//   public/og/<name>.jpg      1200x630, one per page and per game. JPG on purpose: Telegram and Facebook do not draw SVG previews.
//   public/cards/<name>.webp  640x640 art shown on /oyin/<slug>
//   app/favicon.ico           16 + 32 + 48 px
//   public/brand/icon-120.png the size Yandex asks for
//
// Run it again after a game is added or renamed (lib/seo/seo.test.ts fails until its preview exists).

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ART = join(ROOT, "assets-src", "cards");
const OG_DIR = join(ROOT, "public", "og");
const CARD_DIR = join(ROOT, "public", "cards");
const OG_SIZE = { width: 1200, height: 630 };
const CARD_PX = 640;
/** previews drawn at the same time */
const TABS = 4;
const FAVICON_SIZES = [16, 32, 48];
const YANDEX_ICON_PX = 120;

const jiti = createJiti(import.meta.url, { alias: { "@": ROOT } });
const { GAMES } = await jiti.import(join(ROOT, "lib", "games.ts"));
const { GAME_ART } = await jiti.import(join(ROOT, "lib", "seo", "images.ts"));

/** the site's own pages; `art` = file name in assets-src/cards */
const PAGES = [
  { name: "home", title: "Harakat o‘yinlari", text: "Kamerani yoqing va butun tanangiz bilan o‘ynang", art: "hero", wide: true, color: "#8b5cf6" },
  { name: "oyinlar", title: "Barcha o‘yinlar", text: "Pult ham, joystik ham kerak emas — kamera yetarli", art: "meva-ninja", color: "#8b5cf6" },
  { name: "bogcha", title: "Bog‘cha uchun o‘yinlar", text: "2–5 bola kamera oldida birga o‘ynaydi", art: "bogcha", color: "#ec4899" },
  { name: "fitnes", title: "Uyda fitnes", text: "Mashqlarni kamera sanaydi va tekshiradi", art: "fitnes", color: "#34d399" },
];

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dataUrl = (file, type) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
const logo = dataUrl(join(ROOT, "public", "brand", "icon-192.png"), "image/png");

function previewHtml({ title, text, art, icon, color, wide }) {
  const image = art ? dataUrl(join(ART, `${art}.jpg`), "image/jpeg") : null;
  const picture = image
    ? `<div class="art ${wide ? "wide" : ""}" style="background-image:url(${image})"></div>`
    : `<div class="emoji" style="background:radial-gradient(circle, ${color}cc, ${color}00 68%)">${icon}</div>`;
  return `<!doctype html><html lang="uz"><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box }
    body { width: 1200px; height: 630px; overflow: hidden; position: relative; color: #fff; font-family: Inter, "Segoe UI", Arial, sans-serif;
           background: linear-gradient(120deg, #2a1272, #6d28d9 55%, #c026d3) }
    .art { position: absolute; inset: 0 0 0 auto; width: 660px; background-size: cover; background-position: center;
           -webkit-mask-image: linear-gradient(90deg, transparent, #000 32%) }
    .art.wide { width: 1200px; -webkit-mask-image: none }
    .emoji { position: absolute; right: 10px; top: 25px; width: 580px; height: 580px; display: grid; place-items: center; font-size: 300px }
    .text { position: absolute; left: 64px; top: 64px; bottom: 64px; width: 610px; display: flex; flex-direction: column }
    .brand { display: flex; align-items: center; gap: 18px; font-size: 30px; font-weight: 800 }
    .brand img { width: 68px; height: 68px; border-radius: 18px }
    h1 { margin-top: auto; font-size: ${title.length > 16 ? 74 : 90}px; line-height: 1.04; font-weight: 900; letter-spacing: -.025em; text-shadow: 0 4px 24px #1b0b4d99 }
    p { max-width: 520px; margin-top: 22px; margin-bottom: auto; font-size: 35px; line-height: 1.28; font-weight: 600; text-shadow: 0 2px 14px #1b0b4dcc }
    .url { font-size: 28px; font-weight: 700; opacity: .92 }
  </style>${picture}<div class="text"><div class="brand"><img src="${logo}" alt="">Move and Play</div>
  <h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p><div class="url">moveandplay.uz</div></div></html>`;
}

/** an .ico file with PNG images inside (supported by every current browser and by the search engines; Next only takes RGBA ones) */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((x) => x.png)]);
}

for (const dir of [OG_DIR, CARD_DIR]) {
  mkdirSync(dir, { recursive: true });
  for (const old of readdirSync(dir)) rmSync(join(dir, old));
}

const previews = [
  ...PAGES,
  ...GAMES.filter((g) => !g.hidden).map((g) => ({ name: g.slug, title: g.title, text: g.short, art: GAME_ART[g.slug], icon: g.icon, color: g.color })),
];
const browser = await chromium.launch();
try {
  const drawEvery = async (start) => {
    const page = await browser.newPage({ viewport: OG_SIZE });
    for (let i = start; i < previews.length; i += TABS) {
      await page.setContent(previewHtml(previews[i]), { waitUntil: "load" });
      const png = await page.screenshot();
      await sharp(png).jpeg({ quality: 84, mozjpeg: true }).toFile(join(OG_DIR, `${previews[i].name}.jpg`));
    }
  };
  await Promise.all(Array.from({ length: TABS }, (_, start) => drawEvery(start)));
} finally {
  await browser.close();
}

for (const file of readdirSync(ART).filter((f) => f.endsWith(".jpg") && f !== "hero.jpg")) {
  await sharp(join(ART, file)).resize(CARD_PX, CARD_PX).webp({ quality: 80 }).toFile(join(CARD_DIR, file.replace(/\.jpg$/, ".webp")));
}

const icon = join(ROOT, "public", "brand", "icon-512.png");
const faviconImages = await Promise.all(FAVICON_SIZES.map(async (size) => ({ size, png: await sharp(icon).resize(size, size).ensureAlpha().png().toBuffer() })));
writeFileSync(join(ROOT, "app", "favicon.ico"), ico(faviconImages));
await sharp(icon).resize(YANDEX_ICON_PX, YANDEX_ICON_PX).png().toFile(join(ROOT, "public", "brand", `icon-${YANDEX_ICON_PX}.png`));

console.log(`${previews.length} previews -> public/og, card art -> public/cards, app/favicon.ico, icon-120.png`);
