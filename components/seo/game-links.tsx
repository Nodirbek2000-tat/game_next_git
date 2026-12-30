import Link from "next/link";
import { getGame, type GameInfo } from "@/lib/games";
import type { GameGroup } from "@/lib/seo/game-seo";

/** One game as a small link to its own page (/oyin/<slug>: rules, how to play). */
export function GameChip({ game }: { game: GameInfo }) {
  return (
    <Link
      href={`/oyin/${game.slug}`}
      prefetch={false}
      className="glass inline-flex min-h-11 items-center gap-2 rounded-2xl px-4 py-2 text-base font-bold transition-transform hover:-translate-y-0.5 active:scale-95"
    >
      <span aria-hidden="true" className="text-xl">
        {game.icon}
      </span>
      {game.title}
    </Link>
  );
}

/** The games by theme. Cards start a game; these links lead to the page about it. */
export function GameLinks({ title, groups }: { title: string; groups: readonly GameGroup[] }) {
  return (
    <section className="mt-14">
      <h2 className="text-center font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h2>
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        {groups.map((group) => (
          <div key={group.title}>
            <h3 className="text-lg font-bold">{group.title}</h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {group.slugs
                .map(getGame)
                .filter((g): g is GameInfo => !!g)
                .map((g) => (
                  <li key={g.slug}>
                    <GameChip game={g} />
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
