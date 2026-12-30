import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { GAMES, getGame } from "@/lib/games";
import { OG_HEIGHT, OG_WIDTH, ogImage } from "@/lib/seo/images";
import { NO_INDEX, OG_BASE } from "@/lib/seo/metadata";
import PlayClient from "./PlayClient";

export function generateStaticParams(): { slug: string }[] {
  return GAMES.map((g) => ({ slug: g.slug }));
}

// The play screen is a fixed full-screen stage: no pinch zoom, and the safe-area insets (notch) are available to the CSS.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover" };

export async function generateMetadata({ params }: PageProps<"/play/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const game = getGame(slug);
  if (!game) return { title: "O‘yin", robots: NO_INDEX };
  return {
    title: `${game.title} — o‘ynash`,
    description: game.short,
    // searches lead to /oyin/<slug>; this address is what players send to each other, so it still has the game's own picture
    robots: NO_INDEX,
    ...(!game.hidden && { openGraph: { ...OG_BASE, images: [{ url: ogImage(game.slug), width: OG_WIDTH, height: OG_HEIGHT, alt: game.title }] } }),
  };
}

async function PlaySlug({ params }: { params: PageProps<"/play/[slug]">["params"] }) {
  const { slug } = await params;
  return <PlayClient slug={slug} />;
}

// The game itself is client-only (camera, WebGL). This server page only resolves the route param.
export default function PlayPage({ params }: PageProps<"/play/[slug]">) {
  return (
    <Suspense fallback={<div style={{ position: "fixed", inset: 0, background: "#07060f" }} />}>
      <PlaySlug params={params} />
    </Suspense>
  );
}
