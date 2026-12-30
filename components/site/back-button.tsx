"use client";

import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./logo";

const GAME_PAGE = "/oyin/";

/** where "←" leads: one level up (a game's page -> its own section, everything else -> home) */
export function parentOf(path: string, kidsSlugs: readonly string[]): string {
  if (!path.startsWith(GAME_PAGE)) return "/";
  return kidsSlugs.includes(path.slice(GAME_PAGE.length)) ? "/bogcha" : "/oyinlar";
}

/**
 * "←" in the header on every page but the home page. The installed app (PWA, iPhone above all) has no browser back button and no
 * swipe back: without this a page with no link of its own would be a dead end. It always goes one level up inside the site (never
 * out of it, as the browser history might).
 */
export function BackButton({ kidsSlugs }: { kidsSlugs: readonly string[] }) {
  const path = usePathname() ?? "/";
  const router = useRouter();
  if (path === "/") return null;
  return (
    <button
      type="button"
      onClick={() => router.push(parentOf(path, kidsSlugs))}
      aria-label="Orqaga"
      title="Orqaga"
      data-testid="nav-back"
      className="glass inline-flex size-12 shrink-0 items-center justify-center rounded-2xl text-xl font-black transition-transform hover:-translate-y-0.5 active:scale-95"
    >
      ←
    </button>
  );
}

/** the start of the header: "←" (not on the home page) and the logo; on a phone the logo's name gives way to the button */
export function HeaderStart({ kidsSlugs }: { kidsSlugs: readonly string[] }) {
  const home = (usePathname() ?? "/") === "/";
  return (
    <div className="flex min-w-0 items-center gap-2">
      <BackButton kidsSlugs={kidsSlugs} />
      <Logo compact={!home} />
    </div>
  );
}
