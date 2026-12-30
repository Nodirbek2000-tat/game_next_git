"use client";

import Link from "next/link";
import { useAccount } from "@/lib/account/store";

/** Under the play button of a game's page: is this game free, or does it need premium? (The free list is set in the admin panel, so
 * nothing is said before it has loaded; the line keeps its height.) */
export function AccessNote({ slug }: { slug: string }) {
  const { ready, me, config } = useAccount();
  const free = config.freeGames.includes(slug);
  return (
    <p className="mt-3 flex min-h-11 items-center justify-center text-base font-semibold text-muted" data-testid="access-note">
      {ready && free && "Bepul — ro‘yxatdan o‘tish shart emas"}
      {ready && !free && !me?.premium && (
        <Link href="/premium" className="inline-flex min-h-11 items-center underline decoration-dotted underline-offset-4 hover:text-brand">
          💎 Premium obuna bilan ochiladi
        </Link>
      )}
    </p>
  );
}
