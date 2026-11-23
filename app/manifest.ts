import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION } from "@/lib/site";

/** The web app manifest: "Bosh ekranga qo‘shish" installs the site as an app (full screen, its own icon). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Move and Play — harakat o‘yinlari",
    short_name: "Move and Play",
    description: SITE_DESCRIPTION,
    lang: "uz",
    start_url: "/?ilova=1",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0817",
    theme_color: "#7c3aed",
    categories: ["games", "kids", "health", "fitness"],
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
