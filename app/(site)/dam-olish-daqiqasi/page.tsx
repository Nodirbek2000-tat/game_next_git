import Link from "next/link";
import { Faq, TEXT_LINK, type FaqItem } from "@/components/seo/faq";
import { GameLinks } from "@/components/seo/game-links";
import { Steps, type Step } from "@/components/seo/steps";
import { Container, PageHeader } from "@/components/site/page-shell";
import { SCHOOL_GROUPS } from "@/lib/seo/game-seo";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Dam olish daqiqasi uchun harakatli o‘yinlar",
  description:
    "Sinfda dam olish daqiqasi uchun bir daqiqalik harakatli o‘yinlar: raqs, yulduzcha sakrash va reaksiya o‘yini. Kamerali noutbuk va proyektor yetarli.",
  path: "/dam-olish-daqiqasi",
  image: "oyinlar",
  imageAlt: "Dam olish daqiqasi uchun kamera bilan o‘ynaladigan harakatli o‘yinlar",
});

const STEPS: Step[] = [
  { title: "Ekranni tayyorlang", text: "Kamerali noutbukni proyektor yoki elektron doskaga ulang, shunda butun sinf ko‘radi." },
  { title: "O‘yinni oching", text: "O‘yin brauzerda ochiladi, dastur o‘rnatish shart emas." },
  { title: "Birga harakat qiling", text: "Kamera oldidagi o‘quvchi o‘ynaydi, qolganlar harakatni joyida turib takrorlaydi." },
];

const FAQ: FaqItem[] = [
  {
    q: "Dam olish daqiqasida sinfda qanday o‘yin o‘ynash mumkin?",
    a: "Yulduzcha mashqi, Raqs yoki Tez teg o‘yinini oching: har biri bir daqiqa davom etadi. Kamera oldida bitta o‘quvchi o‘ynaydi, qolganlar harakatni joyida takrorlaydi.",
  },
  {
    q: "Bir necha o‘quvchi birga o‘ynay oladimi?",
    a: (
      <>
        Ha. Hayvonlar, Qurbaqa sakrashi, Soyabon va Rangni top o‘yinlarida 2–5 bola birga qatnashadi. Bunday o‘yinlarning hammasi{" "}
        <Link href="/bogcha" className={TEXT_LINK}>
          Bog‘cha bo‘limida
        </Link>
        .
      </>
    ),
  },
  {
    q: "O‘quvchilarning tasviri biror joyga yuboriladimi?",
    a: "Yo‘q. Kamera tasviri faqat qurilmaning o‘zida tahlil qilinadi, serverga yuborilmaydi.",
  },
  {
    q: "O‘yinlarni maktabga qanday ulash mumkin?",
    a: (
      <>
        Maktablar uchun shartlar alohida: 10 tagacha qurilmani ulash mumkin. Bog‘lanish uchun ma’lumot —{" "}
        <Link href="/premium" className={TEXT_LINK}>
          Premium sahifasida
        </Link>
        .
      </>
    ),
  },
];

export default function SchoolBreakPage() {
  return (
    <>
      <PageHeader title="Dam olish daqiqasi uchun harakatli o‘yinlar" lead="Bir daqiqalik o‘yin: o‘quvchilar o‘rnidan turib harakat qiladi, keyin dars davom etadi." />
      <Container>
        <Steps steps={STEPS} className="mx-auto max-w-md md:max-w-none md:grid-cols-3" />
        <GameLinks title="Qaysi o‘yinni tanlash kerak" groups={SCHOOL_GROUPS} />
        <Faq items={FAQ} title="O‘qituvchilar so‘raydi" />
      </Container>
    </>
  );
}
