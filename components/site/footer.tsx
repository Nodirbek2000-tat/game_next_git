import Link from "next/link";
import { FooterContact } from "@/components/account/footer-contact";
import { AppInstall } from "./app-install";
import { BRAND_NAME, SITE_NAME } from "@/lib/site";

const SECTIONS = [
  { href: "/oyinlar", label: "Barcha o‘yinlar" },
  { href: "/bogcha", label: "Bog‘cha uchun o‘yinlar" },
  { href: "/fitnes", label: "Uyda fitnes" },
  { href: "/dam-olish-daqiqasi", label: "Dam olish daqiqasi" },
  { href: "/premium", label: "Premium" },
  { href: "/reyting", label: "Reyting" },
];

export function Footer() {
  return (
    <footer className="mx-auto flex w-full max-w-[72rem] flex-wrap items-center justify-center gap-x-6 gap-y-1 px-5 py-6 text-sm text-muted sm:px-8">
      {/* plain links on every page: this is how visitors and search engines reach each section from anywhere */}
      <nav aria-label="Bo‘limlar" className="flex w-full flex-wrap justify-center gap-x-6">
        {SECTIONS.map(({ href, label }) => (
          <Link key={href} href={href} className="inline-flex min-h-11 items-center font-semibold hover:text-brand">
            {label}
          </Link>
        ))}
      </nav>
      <AppInstall />
      <FooterContact />
      <span>
        © {BRAND_NAME} — {SITE_NAME.toLowerCase()}
      </span>
      <span className="w-full text-center text-xs">
        Nurli tor ovozlari: University of Iowa MIS (gitara), VSCO 2 CE (arfa) —{" "}
        <a href="https://github.com/nbrosowsky/tonejs-instruments" target="_blank" rel="noopener noreferrer" className="underline hover:text-brand">
          tonejs-instruments
        </a>
        , CC-BY 3.0
      </span>
    </footer>
  );
}
