import Link from "next/link";
import type { GameInfo } from "@/lib/games";
import { cn } from "@/lib/utils";

/** The small link on a game card to the page about that game. It lies above the card's stretched "play" link. */
export function HowToPlayLink({ game, className }: { game: Pick<GameInfo, "slug" | "title">; className?: string }) {
  return (
    <Link
      href={`/oyin/${game.slug}`}
      prefetch={false}
      className={cn("relative z-[2] inline-flex min-h-11 items-center text-sm font-bold text-muted underline decoration-dotted underline-offset-4 hover:text-brand", className)}
    >
      <span className="sr-only">{game.title}: </span>
      Qanday o‘ynaladi?
    </Link>
  );
}
