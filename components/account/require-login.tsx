"use client";

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { useAccount } from "@/lib/account/store";

/** same switch as the play screen (app/play/[slug]/PlayRoot.tsx) */
const GATE = process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_REQUIRE_LOGIN !== "0";

interface RequireLoginProps {
  children: ReactNode;
  /** open to everybody while this game is a free one (set in the admin panel) */
  freeSlug?: string;
  /** what a visitor who is not signed in reads above the button */
  title: string;
  note: ReactNode;
}

/**
 * The part of a page that needs an account. Anybody else sees a card with a "Kirish" button in its place (and comes back here after
 * signing in). No redirect: the rest of the page stays readable for visitors and search engines.
 */
export function RequireLogin({ children, freeSlug, title, note }: RequireLoginProps) {
  const path = usePathname();
  const { ready, me, load, config } = useAccount();
  const open = !!freeSlug && config.freeGames.includes(freeSlug);
  useEffect(() => {
    if (GATE) void load();
  }, [load]);
  if (!GATE || (ready && (me || open))) return <>{children}</>;
  return (
    <section className="need-login glass flex min-h-64 flex-col items-center justify-center rounded-[2rem] p-6 text-center" aria-busy={!ready}>
      {ready && (
        <>
          <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h2>
          <p className="mt-2 max-w-md text-base text-muted">{note}</p>
          <ButtonLink href={`/kirish?next=${encodeURIComponent(path)}`} size="lg" className="mt-6 min-w-56" data-testid="require-login">
            Kirish
          </ButtonLink>
        </>
      )}
    </section>
  );
}
