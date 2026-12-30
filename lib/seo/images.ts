// Which card art (public/cards/<name>.webp, source assets-src/cards/<name>.jpg) belongs to which game. A game without art keeps
// its emoji, on the page and in the link preview. Files are produced by `npm run seo:images`.

export const GAME_ART: Readonly<Record<string, string>> = {
  "baliq-ovi": "baliq-ovi",
  mashina: "mashina",
  poyga: "mashina",
  "meva-ninja": "meva-ninja",
  boks: "boks",
  kulolchilik: "kulolchilik",
  "nurli-tor": "nurli-tor",
  fitnes: "fitnes",
  pufakchalar: "bogcha",
  baliqcha: "baliq-ovi",
};

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/** link preview of a page ("home", "oyinlar", "bogcha", "fitnes") or of a game (its slug) */
export const ogImage = (name: string): string => `/og/${name}.jpg`;

export const CARD_SIZE = 640;

/** Pictures drawn for exactly this game or page, with what they show. (GAME_ART also lends some of them to other games' previews.) */
export const OWN_ART: Readonly<Record<string, string>> = {
  "baliq-ovi": "Tog‘ ko‘lida qarmoq va suvdan sakragan baliq",
  mashina: "Shahar yo‘lida ketayotgan qizil poyga mashinasi",
  "meva-ninja": "Qo‘l harakati bilan kesilgan tarvuz, olma va apelsin",
  boks: "Nishonga urayotgan ikki qizil boks qo‘lqopi",
  kulolchilik: "Kulol charxida milliy naqshli ko‘za yasayotgan qo‘llar",
  "nurli-tor": "Havoda nurli torlarni chalayotgan qo‘llar, pianino klavishlari va baraban",
  fitnes: "Yulduzcha sakrash mashqini bajarayotgan bola",
  bogcha: "Pufakchalar bilan o‘ynayotgan bolalar, quyoncha va qurbaqa",
};

export interface CardArt {
  src: string;
  alt: string;
}

export const cardArt = (name: string): CardArt | null => (OWN_ART[name] ? { src: `/cards/${name}.webp`, alt: OWN_ART[name] } : null);
