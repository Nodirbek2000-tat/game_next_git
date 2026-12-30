import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessNote } from "@/components/account/access-note";
import { GameChip } from "@/components/seo/game-links";
import { JsonLd } from "@/components/seo/json-ld";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/site/page-shell";
import { Pictogram } from "@/components/site/pictogram";
import { backHref, BODY_PART_LABEL, DIFFICULTY_LABEL, GAMES, getGame, type GameInfo } from "@/lib/games";
import { GESTURES, type GestureInfo } from "@/lib/gestures";
import { GAME_SEO, relatedGames } from "@/lib/seo/game-seo";
import { CARD_SIZE, cardArt } from "@/lib/seo/images";
import { breadcrumbs, gameJsonLd } from "@/lib/seo/json-ld";
import { NO_INDEX, pageMetadata } from "@/lib/seo/metadata";

const isKids = (game: GameInfo): boolean => game.audience === "bogcha";
const sectionName = (game: GameInfo): string => (isKids(game) ? "Bog‘cha uchun o‘yinlar" : "Barcha o‘yinlar");

export function generateStaticParams() {
  return GAMES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: PageProps<"/oyin/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const game = getGame(slug);
  if (!game) return {};
  // a test game: playable by its address, not to be found in a search
  if (game.hidden) return { title: game.title, description: game.short, robots: NO_INDEX };
  const { title, description } = GAME_SEO[game.slug];
  return pageMetadata({ title, description, path: `/oyin/${game.slug}`, image: game.slug, imageAlt: `${game.title} — ${game.short}` });
}

// No <Suspense> around the content: on the larger pages React then sends it after the footer, in a hidden block that only a script
// moves into <main>, and a search engine reads an empty page. Every known slug is prerendered (generateStaticParams), an unknown one
// never gets here (proxy.ts answers 404).
export default async function GamePage({ params }: PageProps<"/oyin/[slug]">) {
  const { slug } = await params;
  const game = getGame(slug);
  if (!game) notFound();
  const section = { name: sectionName(game), path: backHref(game) };

  return (
    <Container className="py-6 sm:py-10">
      <JsonLd data={breadcrumbs([section, { name: game.title, path: `/oyin/${game.slug}` }])} />
      <JsonLd data={gameJsonLd(game)} />
      <nav aria-label="Siz shu yerdasiz" className="text-sm font-semibold text-muted">
        <ol className="flex flex-wrap items-center justify-center gap-2">
          <li>
            <Link href={section.path} className="inline-flex min-h-11 items-center underline-offset-4 hover:text-brand hover:underline">
              {section.name}
            </Link>
          </li>
          <li aria-hidden="true">›</li>
          <li aria-current="page">{game.title}</li>
        </ol>
      </nav>

      <GameHero game={game} />
      <div className="mt-12 grid gap-5 lg:grid-cols-2">
        <Rules game={game} />
        <About game={game} />
      </div>
      <Gestures gestures={GESTURES[game.slug] ?? []} color={game.color} />

      <section className="mt-14">
        <h2 className="text-center font-display text-2xl font-extrabold tracking-tight">Yana o‘ynab ko‘ring</h2>
        <ul className="mt-5 flex flex-wrap justify-center gap-3">
          {relatedGames(game).map((g) => (
            <li key={g.slug}>
              <GameChip game={g} />
            </li>
          ))}
        </ul>
      </section>
    </Container>
  );
}

function GameHero({ game }: { game: GameInfo }) {
  const art = cardArt(game.slug);
  return (
    <div className="mt-2 flex flex-col items-center text-center">
      {art ? (
        <Image
          src={art.src}
          alt={`${game.title} o‘yini: ${art.alt}`}
          width={CARD_SIZE}
          height={CARD_SIZE}
          unoptimized
          loading="eager"
          fetchPriority="high"
          className="size-56 rounded-[2.25rem] sm:size-72"
          style={{ boxShadow: `0 24px 60px -24px ${game.color}` }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="anim-float flex size-36 items-center justify-center rounded-[2.25rem] text-8xl sm:size-44 sm:text-9xl"
          style={{ background: `linear-gradient(145deg, ${game.color}59, ${game.color}1a)`, boxShadow: `0 24px 60px -24px ${game.color}` }}
        >
          {game.icon}
        </div>
      )}
      <h1 className="mt-7 font-display text-[clamp(2.2rem,6vw,4rem)] font-extrabold leading-tight tracking-tight">{game.title}</h1>
      <p className="mt-3 max-w-xl text-lg text-muted">{GAME_SEO[game.slug]?.description ?? game.short}</p>
      <ButtonLink href={`/play/${game.slug}`} prefetch={false} size="lg" className="mt-7 min-w-56">
        <span aria-hidden="true">▶</span> O‘ynash
      </ButtonLink>
      <AccessNote slug={game.slug} />
    </div>
  );
}

function placeFor(game: GameInfo): string {
  if (game.handsOnly) return "Kameradan 1 metrcha masofa";
  if (isKids(game)) return "Kameradan 2–3 metr uzoqlikda bo‘sh joy";
  const needsWholeBody = game.bodyParts.includes("oyoqlar") || game.bodyParts.every((b) => b === "butun-tana");
  if (needsWholeBody) return "Butun tanangiz kameraga sig‘adigan bo‘sh joy";
  return "Qo‘llaringiz bemalol harakatlanadigan joy";
}

function playersOf(game: GameInfo): string {
  if (isKids(game)) return "2–5 bola birga, 3–6 yosh";
  return game.twoPlayers ? "1 yoki 2 kishi" : "1 kishi";
}

function About({ game }: { game: GameInfo }) {
  const facts: [string, string][] = [
    ["O‘yinchilar", playersOf(game)],
    ["Harakat", game.bodyParts.map((b) => BODY_PART_LABEL[b]).join(", ")],
    ["Daraja", DIFFICULTY_LABEL[game.difficulty]],
    ["Joy", placeFor(game)],
    ["Qurilma", "Kamerali telefon, planshet yoki kompyuter"],
    ["Maxfiylik", "Kamera tasviri qurilmangizdan chiqmaydi"],
  ];
  return (
    <section className="glass rounded-[2rem] p-6 sm:p-8">
      <h2 className="font-display text-2xl font-extrabold tracking-tight">O‘yin haqida</h2>
      <p className="mt-3 text-base leading-relaxed text-muted">{game.description}</p>
      <dl className="mt-5 grid gap-3">
        {facts.map(([name, value]) => (
          <div key={name} className="grid gap-x-3 text-base min-[360px]:grid-cols-[6.5rem_1fr]">
            <dt className="font-semibold text-muted">{name}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Rules({ game }: { game: GameInfo }) {
  return (
    <section className="glass rounded-[2rem] p-6 sm:p-8">
      <h2 className="font-display text-2xl font-extrabold tracking-tight">Qanday o‘ynaladi</h2>
      <ol className="mt-4 grid gap-4">
        {game.rules.map((rule, i) => (
          <li key={rule} className="flex gap-4 text-base font-medium leading-relaxed">
            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/10 font-extrabold text-brand">
              {i + 1}
            </span>
            <span className="pt-1">{rule}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-base text-muted">
        <span className="font-bold">Maslahat:</span> {game.tip}
      </p>
    </section>
  );
}

function Gestures({ gestures, color }: { gestures: readonly GestureInfo[]; color: string }) {
  if (gestures.length === 0) return null;
  return (
    <section className="mt-14">
      <h2 className="text-center font-display text-2xl font-extrabold tracking-tight">Harakatlar</h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {gestures.map((g) => (
          <li key={g.title} className="glass rounded-3xl p-4 text-center">
            <div className="mx-auto aspect-[5/6] w-full max-w-36">
              <Pictogram pose={g.pose} label={g.title} color={color} />
            </div>
            <h3 className="mt-2 font-display text-base font-bold">{g.title}</h3>
            <p className="mt-1 text-sm text-muted">{g.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
