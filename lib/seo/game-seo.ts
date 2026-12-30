// What the search engines show for each game, and how the game pages link to each other. Kept out of lib/games.ts so that these texts
// stay on the server (client components import the catalogue). Titles are written one by one: Yandex advises against titles that
// repeat one pattern. The layout adds " | Move and Play".

import { GAMES, type GameInfo } from "@/lib/games";

export interface GameSeo {
  title: string;
  description: string;
}

export const GAME_SEO: Readonly<Record<string, GameSeo>> = {
  // ---------------------------------------------------------------- main games
  "baliq-ovi": {
    title: "Baliq ovi o‘yini onlayn, kamera bilan",
    description: "Baliq ovi o‘yini: qarmoqni qo‘l harakati bilan tashlang, poplavok cho‘kkanda torting va g‘altakni aylantiring. Yolg‘iz yoki ikki kishi o‘ynaydi.",
  },
  mashina: {
    title: "Mashina haydash o‘yini: tizza gaz, qo‘l rul",
    description: "Mashina haydash o‘yini kamera bilan: o‘ng tizza — gaz, chap tizza — tormoz, ikki qo‘l — rul. Svetofor, STOP belgisi va piyodalarga e’tibor bering.",
  },
  poyga: {
    title: "Shahar simulyatori: 3D mashina o‘yini onlayn",
    description: "Ochiq shahardagi 3D mashina o‘yini: svetoforlar, boshqa mashinalar, piyodalar va haqiqiy fizika. Gaz va tormoz — tizzalaringiz, rul — ikki qo‘lingiz.",
  },
  "meva-ninja": {
    title: "Meva Ninja: qo‘l bilan meva kesish o‘yini",
    description: "Meva kesish o‘yini: uchib chiqqan mevalarni qo‘lingizni silkitib kesing, bombaga tegmang. O‘yin 60 soniya davom etadi, bir yoki ikki kishi uchun.",
  },
  boks: {
    title: "Boks o‘yini: kamera oldida 3 raund jang",
    description: "Boks o‘yini kamera bilan: qizil lapaga chap, ko‘k lapaga o‘ng qo‘l bilan uring, raqib zarbasidan bosh bilan qoching yoki blok qiling.",
  },
  "nurli-tor": {
    title: "Nurli tor: havoda pianino va dutor chaling",
    description: "Havoda chalinadigan cholg‘ular: pianino, baraban, gitara, dutor, rubob va arfa. Kamera barmoqlaringizni ko‘radi, torga tegsangiz — chalinadi.",
  },
  kulolchilik: {
    title: "Kulolchilik o‘yini: havoda ko‘za yasash",
    description: "Kulolchilik o‘yini: charxda aylanayotgan loyga qo‘l bilan shakl bering, ko‘zani pechda pishiring. Rishton, G‘ijduvon yoki oddiy loy rangida chiqadi.",
  },
  arqon: {
    title: "Arqonda sakrash o‘yini — haqiqiy arqonsiz",
    description: "Arqonda sakrash o‘yini: ekrandagi arqon oyoq ostiga kelganda sakrang. Arqon tobora tezlashadi, ketma-ket sakrashlar ko‘proq ochko beradi.",
  },
  "engash-sakra": {
    title: "Engash va sakra: to‘siqlardan o‘tish o‘yini",
    description: "To‘siqlardan o‘tish o‘yini: qizil baland to‘siq kelsa — cho‘kkalab engashing, ko‘k past to‘siq kelsa — sakrang. Har bir harakatni kamera ko‘radi.",
  },
  darvozabon: {
    title: "Futbol o‘yini: darvozabon bo‘lib to‘p qaytaring",
    description: "Futbol o‘yini kamera bilan: darvozabon bo‘ling, zarba tushadigan joyga yuring va to‘pni qo‘l yoki oyoq bilan qaytaring. Beshta gol o‘tkazsangiz, o‘yin tugaydi.",
  },
  yulduzcha: {
    title: "Yulduzcha mashqi: ritm bilan sakrash",
    description: "Yulduzcha sakrash mashqi o‘yin shaklida: qo‘llar tepada, oyoqlar keng, keyin yig‘iling. Olti bosqich: har 10 soniyada 5–8 marta takrorlash kerak.",
  },
  voleybol: {
    title: "Voleybol o‘yini: to‘pni yerga tushirmang",
    description: "Voleybol o‘yini kamera bilan: to‘pni qo‘l yoki bosh bilan tepaga uring, yerga tushirmang. Zarba qanchalik kuchli bo‘lsa, to‘p shuncha baland uchadi.",
  },
  "tez-teg": {
    title: "Tez teg: reaksiya va tezlik o‘yini",
    description: "Reaksiya o‘yini: atrofingizda yongan nishonlarga yo‘qolmasidan oldin teging. Sariq nishon — qo‘l bilan, ko‘k nishon — tizza bilan. Tezroq — ko‘proq ball.",
  },
  basketbol: {
    title: "Basketbol o‘yini: to‘pni halqaga tushiring",
    description: "Basketbol o‘yini kamera bilan: qo‘lingizni tez tepaga va oldinga siltang — to‘p halqaga uchadi. 60 soniya vaqt bor, keyinroq halqa yon tomonga siljiydi.",
  },
  raqs: {
    title: "Raqs o‘yini: pozani ritmda takrorlang",
    description: "Raqs o‘yini: kartochkadagi poza chiziqqa yetganda uni takrorlang — qo‘llar tepada, T harfi, cho‘kkalash va boshqalar. Kamera aniqligingizni baholaydi.",
  },
  // ---------------------------------------------------------------- kindergarten games
  pufakchalar: {
    title: "Pufakchalar: 3–6 yoshli bolalar uchun o‘yin",
    description: "Bolalar uchun harakatli o‘yin: rangli pufakchalarni qo‘l bilan yorib, birga yulduz yig‘amiz. 2–5 bola kamera oldida o‘ynaydi, yutqazish yo‘q.",
  },
  hayvonlar: {
    title: "Hayvonlar: bolalar uchun taqlid o‘yini",
    description: "Baqa kabi sakraymiz, qush kabi qanot qoqamiz: ekrandagi hayvonga taqlid qilinadigan harakatli o‘yin. 3–6 yoshli bolalar uchun, 2–5 bola birga.",
  },
  baliqcha: {
    title: "Baliqcha tutish: bog‘cha bolalari uchun o‘yin",
    description: "Kichkintoylar uchun baliq tutish o‘yini: qo‘lni ko‘tarib tushirsa, qarmoq tashlanadi. Har bir bolaning o‘z qarmog‘i bor, savatni hamma birga to‘ldiradi.",
  },
  "devor-bolalar": {
    title: "Devordan o‘tamiz: bolalar uchun poza o‘yini",
    description: "Devor yaqinlashadi, bola teshikdagi shaklga kiradi: qo‘llar tepada, yulduz yoki o‘tirish. 3–6 yoshli bolalar uchun harakatli o‘yin, yutqazish yo‘q.",
  },
  sanaymiz: {
    title: "Sanaymiz: bolalar uchun sanash o‘yini",
    description: "Sanashni sakrab o‘rganamiz: bola raqamga qarab sakraydi, qarsak chaladi va aytilgan rangdagi sharni ushlaydi. Bog‘cha bolalari uchun harakatli o‘yin.",
  },
  "yulduz-ushla": {
    title: "Yulduz ushla: chaqqon bolalar uchun o‘yin",
    description: "Tepadan yulduzlar yog‘adi, bolalar ularni qo‘l bilan ushlaydi. Oltin yulduz ikkitaga teng. Bog‘chada 2–5 bola birga o‘ynaydigan harakatli o‘yin.",
  },
  qurbaqa: {
    title: "Qurbaqa: bolalar uchun sakrash o‘yini",
    description: "Yog‘och dumalab keladi — bola uning ustidan qurbaqadek sakrab o‘tadi va yulduz oladi. 3–6 yoshli bolalar uchun sakrash o‘yini, jismoniy daqiqaga mos.",
  },
  "rangni-top": {
    title: "Rangni top: ranglarni o‘rgatuvchi o‘yin",
    description: "Ranglarni yugurib o‘rganamiz: ekranda qaysi rang so‘ralsa, bolalar o‘sha rangli joyga borib turadi. Bog‘cha guruhi uchun harakatli o‘yin, 2–5 bola birga.",
  },
  shamol: {
    title: "Shamol: qo‘llar uchun quvnoq bolalar mashqi",
    description: "Bolalar qo‘llarini tez-tez silkitadi — shamol esib, bulut uchib ketadi. Qo‘l va yelka uchun quvnoq mashq, bog‘chada ertalabki badantarbiyaga ham mos.",
  },
  baraban: {
    title: "Baraban chalish: bolalar uchun ritm o‘yini",
    description: "Bolaning ikki yonida baraban turadi, ritm bilan bittasi yonadi — unga qo‘l bilan tegish kerak. 3–6 yoshli bolalar uchun ritm va diqqat o‘yini.",
  },
  "olma-ter": {
    title: "Olma ter: bolalar uchun cho‘zilish o‘yini",
    description: "Qo‘lni boshdan baland ko‘tarib, daraxtdan olma teramiz: har ikkita olmaga bitta yulduz. Bog‘cha uchun cho‘zilish o‘yini, ertalabki badantarbiyaga mos.",
  },
  kapalak: {
    title: "Kapalak: bolalar uchun qanot qoqish o‘yini",
    description: "Har bir bola — kapalak: ikkala qo‘lni qanotdek qoqsa, kapalak ko‘tarilib gulga uchadi. Bog‘cha bolalari uchun qo‘l harakati o‘yini, yutqazish yo‘q.",
  },
  "shar-pufla": {
    title: "Shar puflash: o‘tirib-turish o‘yini",
    description: "Bola o‘tirib-turgan sari tepasidagi shar kattalashadi, besh martadan keyin konfetti bilan uchib ketadi. O‘tirib-turish mashqi bolalar o‘yini shaklida.",
  },
  harflar: {
    title: "Harflar: tana bilan harf yasash o‘yini",
    description: "Harflar o‘yini: bolalar qo‘l va oyoqlari bilan I, T, Y yoki X harfini yasab, bir soniya qotib turadi. Harflarni harakat orqali o‘rgatadigan bog‘cha o‘yini.",
  },
  soyabon: {
    title: "Soyabon: bolalar uchun yomg‘ir o‘yini",
    description: "Bulut tepaga kelganda bola ikkala qo‘lini boshi ustiga ko‘taradi — soyabon! Quruq qolgan yulduz oladi. 3–6 yoshli bolalar uchun harakatli o‘yin.",
  },
};

/** a named set of games for the link lists under the catalogue */
export interface GameGroup {
  title: string;
  slugs: string[];
}

export const MAIN_GROUPS: readonly GameGroup[] = [
  { title: "Ikki kishilik o‘yinlar", slugs: ["baliq-ovi", "meva-ninja"] },
  { title: "Mashina o‘yinlari", slugs: ["mashina", "poyga"] },
  { title: "Sport o‘yinlari", slugs: ["boks", "darvozabon", "voleybol", "basketbol"] },
  { title: "Sakrash va reaksiya", slugs: ["arqon", "engash-sakra", "yulduzcha", "raqs", "tez-teg"] },
  { title: "Musiqa va ijod", slugs: ["nurli-tor", "kulolchilik"] },
];

export const KIDS_GROUPS: readonly GameGroup[] = [
  { title: "Ertalabki badantarbiya uchun", slugs: ["shamol", "olma-ter", "kapalak", "shar-pufla"] },
  { title: "Jismoniy daqiqa uchun", slugs: ["hayvonlar", "qurbaqa", "soyabon", "devor-bolalar"] },
  { title: "Sanash, rang va harflar", slugs: ["sanaymiz", "rangni-top", "harflar"] },
  { title: "Quvnoq o‘yinlar", slugs: ["pufakchalar", "baliqcha", "yulduz-ushla", "baraban"] },
];

/** /dam-olish-daqiqasi: one-minute games for the classroom */
export const SCHOOL_GROUPS: readonly GameGroup[] = [
  { title: "Bir o‘quvchi o‘ynaydi, sinf takrorlaydi", slugs: ["yulduzcha", "raqs", "tez-teg"] },
  { title: "2–5 o‘quvchi birga o‘ynaydi", slugs: ["hayvonlar", "qurbaqa", "soyabon", "rangni-top"] },
];

const RELATED_COUNT = 4;

/** The next games of the same section, wrapping around: every game gets links from four others. */
export function relatedGames(game: Pick<GameInfo, "slug" | "audience">): GameInfo[] {
  const section = GAMES.filter((g) => g.audience === game.audience && (!g.hidden || g.slug === game.slug));
  const at = section.findIndex((g) => g.slug === game.slug);
  return [...section.slice(at + 1), ...section.slice(0, at)].slice(0, RELATED_COUNT);
}
