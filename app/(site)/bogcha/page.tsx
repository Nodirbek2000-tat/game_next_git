import Image from "next/image";
import Link from "next/link";
import { Faq, TEXT_LINK, type FaqItem } from "@/components/seo/faq";
import { GameLinks } from "@/components/seo/game-links";
import { Steps, type Step } from "@/components/seo/steps";
import { KidsGrid } from "@/components/site/kids-grid";
import { KIDS_GAMES } from "@/lib/games";
import { KIDS_GROUPS } from "@/lib/seo/game-seo";
import { CARD_SIZE, cardArt } from "@/lib/seo/images";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Bog‘cha bolalari uchun harakatli o‘yinlar",
  description:
    "3–6 yoshli bolalar uchun harakatli o‘yinlar: 2–5 bola kamera oldida birga sakraydi, sanaydi, ranglarni topadi. Jismoniy daqiqa va badantarbiya uchun.",
  path: "/bogcha",
  image: "bogcha",
  imageAlt: "Bog‘cha uchun o‘yinlar: bolalar kamera oldida birga o‘ynaydi",
});

const STEPS: Step[] = [
  { title: "Ekranni tayyorlang", text: "Kamerali noutbuk yoki kompyuter kifoya. Televizor yoki proyektorga ulasangiz, hamma bolaga yaxshi ko‘rinadi." },
  { title: "Bolalarni joylashtiring", text: "2–5 bola kameradan 2–3 metr narida yonma-yon turadi. Atrofda sakrash uchun bo‘sh joy qoldiring." },
  { title: "O‘yinni tanlang", text: "Bolalar ekrandagi harakatni takrorlaydi va yulduzlarni birga yig‘adi. Yutqazish yo‘q." },
];

const FAQ: FaqItem[] = [
  {
    q: "Ertalabki badantarbiya va jismoniy daqiqa uchun qaysi o‘yinlar mos?",
    a: "Badantarbiyaga Shamol, Olma ter va Kapalak mos: ularda qo‘l va yelka ishlaydi. Shar puflashda esa bolalar o‘tirib-turadi. Jismoniy daqiqada Hayvonlar, Qurbaqa sakrashi va Soyabonni o‘ynab ko‘ring.",
  },
  {
    q: "Bir vaqtda nechta bola o‘ynay oladi?",
    a: "Bir vaqtda 2–5 bola. Guruh katta bo‘lsa, bolalar navbat bilan almashadi.",
  },
  {
    q: "Bolalarning tasviri biror joyga yuboriladimi?",
    a: "Yo‘q. Kamera tasviri faqat qurilmaning o‘zida tahlil qilinadi, serverga yuborilmaydi.",
  },
  {
    q: "O‘yinlarni bog‘cha yoki maktabga qanday ulash mumkin?",
    a: (
      <>
        Bog‘cha va maktablar uchun shartlar alohida: 10 tagacha qurilmani ulash mumkin. Bog‘lanish uchun ma’lumot —{" "}
        <Link href="/premium" className={TEXT_LINK}>
          Premium sahifasida
        </Link>
        .
      </>
    ),
  },
];

const ART = cardArt("bogcha")!;

export default function BogchaPage() {
  return (
    <section className="mx-auto max-w-[72rem] px-5 pb-12 pt-6 sm:px-8 sm:pt-10">
      <h1 className="text-center font-display text-[clamp(2.4rem,7vw,5rem)] font-extrabold leading-tight tracking-tight">
        Bog‘cha <span aria-hidden="true">🐰🐻🐱🐶🐸</span>
        <span className="mt-2 block text-[clamp(1.15rem,2.6vw,1.75rem)] leading-snug tracking-normal">3–6 yoshli bolalar uchun harakatli o‘yinlar</span>
      </h1>
      <p className="mx-auto mt-3 max-w-3xl text-center text-lg font-medium text-muted">
        Maktabgacha yoshdagi bolalar uchun qiziqarli o‘yinlar: 2–5 bola kamera oldida birga sakraydi, sanaydi va ranglarni topadi.
      </p>
      <p className="mt-2 text-center text-[clamp(1.1rem,2.4vw,1.6rem)] font-semibold">Bolalar kameradan 2–3 metr uzoqroq tursin</p>
      <KidsGrid games={KIDS_GAMES} />
      <p className="mt-8 text-center text-base font-semibold text-muted">
        Kamera tasviri qurilmadan chiqmaydi. Yutqazish yo‘q — hamma yulduz
        oladi.
      </p>

      <section className="mt-14 grid items-center gap-8 lg:grid-cols-[20rem_1fr]">
        <Image src={ART.src} alt={ART.alt} width={CARD_SIZE} height={CARD_SIZE} unoptimized loading="lazy" className="mx-auto size-64 rounded-[2.25rem] lg:size-80" />
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">Guruhda qanday o‘ynaladi</h2>
          <Steps steps={STEPS} className="mt-5" />
        </div>
      </section>

      <GameLinks title="Mashg‘ulotga qarab tanlang" groups={KIDS_GROUPS} />
      <Faq items={FAQ} title="Tarbiyachilar so‘raydi" />
    </section>
  );
}
