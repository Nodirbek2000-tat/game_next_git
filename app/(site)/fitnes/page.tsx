import Image from "next/image";
import Link from "next/link";
import { RequireLogin } from "@/components/account/require-login";
import { FitnessHome } from "@/components/fitness/fitness-home";
import { Faq, TEXT_LINK, type FaqItem } from "@/components/seo/faq";
import { EXERCISE_LIST, GROUP_LABEL, type Exercise, type ExerciseGroup } from "@/lib/fitness/exercises";
import { CARD_SIZE, cardArt } from "@/lib/seo/images";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Uyda fitnes mashqlari: kamera sanaydi",
  description:
    "Uy sharoitida mashqlar: o‘tirib-turish, plank, kardio va yoga. Kamera takrorlarni sanaydi, harakatni tekshiradi, kaloriyani taxminan hisoblaydi.",
  path: "/fitnes",
  image: "fitnes",
  imageAlt: "Uyda fitnes: mashqlarni kamera sanaydi va tekshiradi",
});

const GROUPS = Object.keys(GROUP_LABEL) as ExerciseGroup[];

const FAQ: FaqItem[] = [
  {
    q: "Uyda qanday mashqlarni qilish mumkin?",
    a: `Sport anjomisiz bajariladigan ${EXERCISE_LIST.length} ta mashq bor. Kuch uchun: o‘tirib-turish, hamla, plank. Kardio uchun: yulduzcha sakrash, tizza ko‘tarish, boks zarbasi. Yoga uchun: daraxt va jangchi holatlari.`,
  },
  {
    q: "Kamera mashqni qanday sanaydi va tekshiradi?",
    a: "Kamera tanangizning holatini kuzatadi va to‘liq bajarilgan takrorlarni sanaydi. Xato bo‘lsa, ekranda nimani to‘g‘rilash kerakligi yoziladi.",
  },
  {
    q: "Uy sharoitida ozish uchun mashqlar: qaysi birida ko‘proq kaloriya sarflanadi?",
    a: "Kardio mashqlarda: yulduzcha sakrash, tizza ko‘tarish va boks zarbasida. Sarflangan kaloriya vazningizga qarab taxminan hisoblanadi. Vazn faqat mashqqa emas, ovqatlanish va uyquga ham bog‘liq.",
  },
  {
    q: "Har kuni qaysi mashqlarni bajarish kerak?",
    a: "Reja tayyor: haftaning har kuni uchun kuch, kardio, yoga yoki aralash mashg‘ulot chiqadi. Uch darajadan o‘zingizga mosini tanlaysiz.",
  },
];

const ART = cardArt("fitnes")!;

// The page itself is open to everybody (search engines included); the personal part (today's plan, results) is behind the sign-in.
export default function FitnesPage() {
  return (
    <div className="mx-auto max-w-[48rem] px-5 pb-14 pt-6 sm:px-8 sm:pt-10">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-[clamp(2.4rem,7vw,4.2rem)] font-extrabold leading-tight tracking-tight">Uyda fitnes</h1>
          <p className="mt-2 text-lg font-medium text-muted">Kamera sanaydi, tekshiradi va kaloriyani hisoblaydi.</p>
        </div>
        <Image src={ART.src} alt={ART.alt} width={CARD_SIZE} height={CARD_SIZE} unoptimized loading="eager" className="size-24 shrink-0 rounded-3xl sm:size-36" />
      </div>

      <div className="mt-6">
        <RequireLogin
          freeSlug="fitnes"
          title="Kunlik mashg‘ulotingiz tayyor"
          note={
            <>
              Kunlik rejani ko‘rish uchun akkauntga kiring. Mashg‘ulotlar{" "}
              <Link href="/premium" className={TEXT_LINK}>
                Premium obuna
              </Link>{" "}
              bilan ochiladi.
            </>
          }
        >
          <FitnessHome />
        </RequireLogin>
      </div>

      <section className="mt-14">
        {/* "fitness" on purpose: many people type it with two s, the rest of the site writes "fitnes" */}
        <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">Uyda bajariladigan fitness mashqlari</h2>
        {GROUPS.map((group) => (
          <div key={group} className="mt-6">
            <h3 className="text-lg font-bold">{GROUP_LABEL[group]}</h3>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {EXERCISE_LIST.filter((ex) => ex.group === group).map((ex) => (
                <ExerciseInfo key={ex.id} exercise={ex} />
              ))}
            </ul>
          </div>
        ))}
      </section>
      <Faq items={FAQ} />
    </div>
  );
}

function ExerciseInfo({ exercise }: { exercise: Exercise }) {
  return (
    <li className="glass flex gap-4 rounded-3xl p-4">
      <span aria-hidden="true" className="text-3xl">
        {exercise.icon}
      </span>
      <div>
        <h4 className="font-bold">
          {exercise.title} <span className="font-semibold text-muted">· {exercise.kind === "hold" ? `${exercise.target} soniya` : `${exercise.target} marta`}</span>
        </h4>
        <p className="mt-1 text-sm leading-relaxed text-muted">{exercise.how}</p>
      </div>
    </li>
  );
}
