"use client";

import { usePathname, useRouter } from "next/navigation";
import { Logo } from "./logo";

/** where "←" leads: one level up (a game's page -> the games, everything else -> home) */
export function parentOf(path: string): string {
  if (path.startsWith("/oyin/")) return "/oyinlar";
  return "/";
}

/**
 * "←" in the header on every page but the home page. The installed app (PWA, iPhone above all) has no browser back button and no
 * swipe back: without this a page with no link of its own would be a dead end. It always goes one level up inside the site (never
 * out of it, as the browser history might).
 */
export function BackButton() {
  const path = usePathname() ?? "/";
  const router = useRouter();
  if (path === "/") return null;
  return (
    <button
      type="button"
      onClick={() => router.push(parentOf(path))}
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
export function HeaderStart() {
  const home = (usePathname() ?? "/") === "/";
  return (
    <div className="flex min-w-0 items-center gap-2">
      <BackButton />
      <Logo compact={!home} />
    </div>
  );
}
