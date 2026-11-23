import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import { AssetWarmup } from "@/components/site/asset-warmup";
import { TelegramMiniApp } from "@/components/site/telegram-mini-app";

// one clean, modern face for everything (headings: heavy and tight, see .font-display in globals.css)
const body = Inter({ variable: "--font-body", subsets: ["latin", "latin-ext", "cyrillic"], display: "swap" });
const display = Inter({ variable: "--font-display-face", subsets: ["latin", "latin-ext"], display: "swap", weight: ["600", "700", "800", "900"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME} — kamera bilan boshqariladigan 3D o‘yinlar`, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  icons: { icon: "/brand/icon.svg", apple: "/brand/apple-touch-icon.png" },
  // installed on the home screen (PWA, app/manifest.ts): full screen on iPhone too
  appleWebApp: { capable: true, title: "Move and Play", statusBarStyle: "black-translucent" },
  openGraph: {
    type: "website",
    locale: "uz_UZ",
    siteName: SITE_NAME,
    title: `${SITE_NAME} — tanangiz bilan o‘ynang`,
    description: SITE_DESCRIPTION,
    images: [{ url: "/brand/og.svg", width: 1200, height: 630, alt: SITE_NAME }],
  },
  twitter: { card: "summary_large_image", title: SITE_NAME, description: SITE_DESCRIPTION, images: ["/brand/og.svg"] },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f4ff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0817" },
  ],
  width: "device-width",
  initialScale: 1,
};

// Runs before first paint: resolves saved/system theme -> data-theme (no flash).
const themeScript = `(function(){try{var p=localStorage.getItem('theme');if(p!=='light'&&p!=='dark')p='system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var e=document.documentElement;e.dataset.theme=d?'dark':'light';e.dataset.themePref=p}catch(_){}})()`;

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
