import Link from "next/link";
import { Faq, TEXT_LINK, type FaqItem } from "@/components/seo/faq";
import { JsonLd } from "@/components/seo/json-ld";
import { Steps, type Step } from "@/components/seo/steps";
import { GameGrid } from "@/components/site/game-grid";
import { HeroScene } from "@/components/site/hero-scene";
import { MAIN_GAMES } from "@/lib/games";
import { siteJsonLd } from "@/lib/seo/json-ld";
import { pageMetadata } from "@/lib/seo/metadata";
import { BRAND_NAME, SITE_NAME } from "@/lib/site";

export const metadata = pageMetadata({
  title: { absolute: `Kamera bilan o‘ynaladigan harakat o‘yinlari | ${BRAND_NAME}` },
  description:
    "Onlayn harakat o‘yinlari: kamerani yoqing va o‘yinni qo‘l, oyoq va butun tana bilan boshqaring. Pult kerak emas, brauzerda ochiladi. Bolalar va kattalar uchun.",
  path: "/",
  image: "home",
  imageAlt: `${BRAND_NAME} — ${SITE_NAME}`,
});

const STEPS: Step[] = [
  { title: "O‘yinni tanlang", text: "O‘yinlar brauzerda ochiladi, ilova o‘rnatish shart emas." },
  { title: "Kamerani yoqing", text: "Telefon, planshet yoki noutbuk kamerasi kifoya." },
  { title: "Harakat qiling", text: "Qo‘l, oyoq va butun tanangiz o‘yinni boshqaradi." },
];

const FOR_TWO = MAIN_GAMES.filter((g) => g.twoPlayers)
  .map((g) => g.title)
  .join(" va ");

const FAQ: FaqItem[] = [
  {
    q: "O‘ynash uchun pult yoki boshqa qurilma kerakmi?",
    a: "Yo‘q. Kamerali telefon, planshet yoki kompyuter va brauzer yetarli: kamera harakatingizni ko‘radi, o‘yin esa shu harakat bilan boshqariladi.",
  },
  {
    q: "Kamera tasviri biror joyga yuboriladimi?",
    a: "Yo‘q. Tasvir faqat qurilmangizning o‘zida tahlil qilinadi, serverga yuborilmaydi.",
  },
  {
    q: "O‘yinlar bepulmi?",
    a: (
      <>
        Bir nechta o‘yin bepul va ro‘yxatdan o‘tmasdan ochiladi. Qolganlari{" "}
        <Link href="/premium" className={TEXT_LINK}>
          Premium obuna
        </Link>{" "}
        bilan ochiladi.
      </>
    ),
  },
  {
    q: "O‘yinni yuklab olish kerakmi?",
    a: "Yo‘q, u brauzerda ochiladi. Xohlasangiz, saytni telefon yoki kompyuteringizga ilova sifatida o‘rnatib olishingiz mumkin.",
  },
  {
    q: "Ikki kishi birga o‘ynay oladigan o‘yinlar bormi?",
    a: (
      <>
        Ha: {FOR_TWO} o‘yinlarini ikki kishi birga o‘ynaydi.{" "}
        <Link href="/bogcha" className={TEXT_LINK}>
          Bog‘cha o‘yinlarida
        </Link>{" "}
        esa 2–5 bola birga qatnashadi.
      </>
    ),
  },
];

export default function Home() {
  return (
    <section className="relative isolate overflow-x-clip">
      <JsonLd data={siteJsonLd} />
      <div aria-hidden="true" className="aurora pointer-events-none absolute inset-x-0 -top-24 -z-10 h-[40rem]" />
      <div className="mx-auto flex max-w-[72rem] flex-col px-5 pb-10 pt-6 sm:px-8 sm:pt-10 lg:pt-14">
        <div className="grid items-center gap-2 lg:grid-cols-[1.15fr_0.85fr]">
          {/* no entrance animation here: the largest text of the page must be visible in the first frame */}
          <div className="text-center lg:text-left">
            <h1 className="font-display text-[clamp(2.6rem,7.4vw,5.75rem)] font-extrabold leading-[1.02] tracking-tight">
              <span className="mb-3 block text-[clamp(1rem,2vw,1.35rem)] font-bold leading-snug tracking-normal text-brand">Kamera bilan o‘ynaladigan harakat o‘yinlari</span>{" "}
              Tanangiz — <span className="text-gradient">pult.</span>
            </h1>
            <p className="mt-4 text-[clamp(1.1rem,2.2vw,1.5rem)] font-medium text-muted">Kamerani yoqing va o‘ynang.</p>
          </div>
          <div
            className="rise relative mx-auto aspect-square w-full max-w-[min(22rem,40dvh)] lg:max-w-[min(26rem,44dvh)] lg:justify-self-end"
            style={{ animationDelay: "0.1s" }}
          >
            <HeroScene />
          </div>
        </div>

        <Link
          href="/fitnes"
          data-testid="home-fitnes"
          className="rise glass mt-4 flex items-center gap-4 rounded-[2rem] p-5 transition-transform hover:-translate-y-0.5 active:scale-[0.98] sm:p-6 lg:mt-6"
          style={{ animationDelay: "0.14s", boxShadow: "0 22px 50px -26px #34d399", borderColor: "#34d39966" }}
        >
          <span aria-hidden="true" className="flex size-16 shrink-0 items-center justify-center rounded-[1.25rem] text-4xl sm:size-20 sm:text-5xl" style={{ background: "linear-gradient(145deg, #34d39959, #34d3991a)" }}>
            💪
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-display text-2xl font-extrabold leading-tight sm:text-3xl">Fitnes</span>
            <span className="block text-base font-medium text-muted">Bugungi mashg‘ulot · kamera tekshiradi · kaloriya</span>
          </span>
          <span aria-hidden="true" className="inline-flex size-12 shrink-0 items-center justify-center rounded-full text-white" style={{ background: "#34d399" }}>
            <svg viewBox="0 0 24 24" className="size-5" fill="currentColor">
              <path d="M8 5.5v13l11-6.5z" />
            </svg>
          </span>
        </Link>

        <div className="mt-4">
          <GameGrid games={MAIN_GAMES} delay={0.18} />
        </div>

        <div className="rise mt-6 flex flex-wrap justify-center gap-3" style={{ animationDelay: "0.4s" }}>
          <Link
            href="/oyinlar"
            className="glass inline-flex min-h-14 items-center gap-3 rounded-3xl px-7 py-3 text-lg font-extrabold transition-transform hover:-translate-y-0.5 active:scale-95"
          >
            <span aria-hidden="true" className="text-3xl">🎮</span> Barcha o‘yinlar
          </Link>
          <Link
            href="/bogcha"
            className="glass inline-flex min-h-14 items-center gap-3 rounded-3xl px-7 py-3 text-lg font-extrabold transition-transform hover:-translate-y-0.5 active:scale-95"
          >
            <span aria-hidden="true" className="shrink-0 whitespace-nowrap text-3xl">🐰🐸</span> Bog‘cha uchun o‘yinlar
          </Link>
        </div>

        <p className="rise mt-8 flex items-center justify-center gap-2 text-center text-sm font-semibold text-muted" style={{ animationDelay: "0.45s" }}>
          <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          Kamera tasviri qurilmangizdan chiqmaydi
        </p>

        <section className="mt-16">
          <h2 className="text-center font-display text-2xl font-extrabold tracking-tight sm:text-3xl">Qanday ishlaydi</h2>
          <Steps steps={STEPS} className="mx-auto mt-6 max-w-md md:max-w-none md:grid-cols-3" />
        </section>
        <Faq items={FAQ} />
      </div>
    </section>
  );
}
