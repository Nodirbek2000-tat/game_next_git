import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { OG_HEIGHT, OG_WIDTH, ogImage } from "@/lib/seo/images";
import { OG_BASE } from "@/lib/seo/metadata";
import { BRAND_NAME, GOOGLE_VERIFICATION, SITE_DESCRIPTION, SITE_NAME, SITE_URL, YANDEX_VERIFICATION } from "@/lib/site";
import { AssetWarmup } from "@/components/site/asset-warmup";
import { TelegramMiniApp } from "@/components/site/telegram-mini-app";

// One clean, modern face for everything (headings: heavy and tight, see .font-display in globals.css). `subsets` = what is preloaded:
// the site's text needs only "latin" (‘ ’ included); a Cyrillic user name still loads its part of the font when it appears.
const body = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });
const display = Inter({ variable: "--font-display-face", subsets: ["latin"], display: "swap", weight: ["600", "700", "800", "900"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `Kamera bilan o‘ynaladigan harakat o‘yinlari | ${BRAND_NAME}`, template: `%s | ${BRAND_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: BRAND_NAME,
  // PNG: Google does not take SVG icons. 192 for Google (more than 48 px), 120 for Yandex; app/favicon.ico is added by Next itself.
  icons: {
    icon: [
      { url: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/brand/icon-120.png", sizes: "120x120", type: "image/png" },
    ],
    apple: "/brand/apple-touch-icon.png",
  },
  // installed on the home screen (PWA, app/manifest.ts): full screen on iPhone too
  appleWebApp: { capable: true, title: BRAND_NAME, statusBarStyle: "black-translucent" },
  // No title or description in openGraph and twitter: Next fills them from each page's own (see lib/seo/metadata.ts).
  openGraph: { ...OG_BASE, images: [{ url: ogImage("home"), width: OG_WIDTH, height: OG_HEIGHT, alt: `${BRAND_NAME} — ${SITE_NAME}` }] },
  twitter: { card: "summary_large_image" },
  verification: { google: GOOGLE_VERIFICATION || undefined, yandex: YANDEX_VERIFICATION || undefined },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f4ff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0817" },
  ],
  width: "device-width",
  initialScale: 1,
};

// Runs before first paint: resolves saved/system theme -> data-theme (no flash), and marks a browser with a saved account (data-acc: the
// part of a page that waits for the account keeps its place, see .need-login in globals.css).
const themeScript = `(function(){try{var p=localStorage.getItem('theme');if(p!=='light'&&p!=='dark')p='system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var e=document.documentElement;e.dataset.theme=d?'dark':'light';e.dataset.themePref=p;if(localStorage.getItem('harakat.token'))e.dataset.acc='1'}catch(_){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz" className={`${body.variable} ${display.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        {children}
        <AssetWarmup />
        <TelegramMiniApp />
      </body>
    </html>
  );
}
