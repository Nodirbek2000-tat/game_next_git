import Link from "next/link";
import { AccountNav } from "@/components/account/account-nav";
import { KIDS_GAMES } from "@/lib/games";
import { HeaderStart } from "./back-button";
import { ThemeToggle } from "./theme-toggle";

// only the slugs go to the browser, not the whole catalogue
const KIDS_SLUGS = KIDS_GAMES.map((g) => g.slug);

export function Header() {
  return (
    <header className="relative z-40">
      <div className="mx-auto flex max-w-[72rem] items-center gap-2 px-4 py-4 sm:gap-3 sm:px-8">
        <HeaderStart kidsSlugs={KIDS_SLUGS} />
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          {/* Fitnes / Bog‘cha / the account: shown by AccountNav (the sections only to a signed-in account) */}
          <AccountNav />
          {/* phones: settings and theme live on the profile page (the header has no room) */}
          <div className="hidden items-center gap-2 sm:flex">
            <Link
              href="/sozlamalar"
              aria-label="Sozlamalar"
              title="Sozlamalar"
              className="glass inline-flex size-12 items-center justify-center rounded-2xl transition-transform hover:-translate-y-0.5 active:scale-95"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                <circle cx="16" cy="7" r="2.5" />
                <circle cx="8" cy="17" r="2.5" />
              </svg>
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
}
