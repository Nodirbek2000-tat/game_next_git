import { NextResponse, type NextRequest } from "next/server";
import { GAMES } from "@/lib/games";

/** matches no route on purpose: Next answers it with app/not-found.tsx and the status 404 */
export const NOT_FOUND_PATH = "/sahifa-topilmadi";

const SLUGS: ReadonlySet<string> = new Set(GAMES.map((g) => g.slug));

/**
 * For an address that is not prerendered the answer starts (status 200) before the page reads its slug and calls notFound()
 * (cacheComponents). Search engines call that a "soft 404". An unknown game is therefore turned away here.
 */
export function proxy(request: NextRequest): NextResponse {
  const slug = request.nextUrl.pathname.split("/")[2] ?? "";
  if (SLUGS.has(slug)) return NextResponse.next();
  return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
}

export const config = { matcher: ["/oyin/:slug", "/play/:slug"] };
