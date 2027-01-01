import type { Metadata, Viewport } from "next";
import { NO_INDEX } from "@/lib/seo/metadata";
import AjinaClient from "./AjinaClient";

// Hidden for now: no link leads here, it is not in lib/games.ts and not in the sitemap. Opened only by whoever knows the address.
export const metadata: Metadata = { title: "Ajina ovi", robots: NO_INDEX };

// a fixed full-screen stage like /play: no pinch zoom, the notch insets are available to the CSS
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover" };

export default function AjinaPage() {
  return <AjinaClient />;
}
