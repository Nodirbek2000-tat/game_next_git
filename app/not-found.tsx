import type { Metadata } from "next";
import { Footer } from "@/components/site/footer";
import { Header } from "@/components/site/header";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Sahifa topilmadi",
  description: "Bunday sahifa yo‘q. O‘yinlar ro‘yxatidan birini tanlang.",
};

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center px-5 py-16 text-center">
        <p aria-hidden="true" className="text-8xl">
          🤸
        </p>
        <h1 className="mt-6 font-display text-4xl font-extrabold tracking-tight">Sahifa topilmadi</h1>
        <p className="mt-3 text-lg text-muted">Bunday manzil yo‘q yoki u o‘zgargan.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/oyinlar" size="lg">
            O‘yinlar
          </ButtonLink>
          <ButtonLink href="/" size="lg" variant="secondary">
            Bosh sahifa
          </ButtonLink>
        </div>
      </main>
      <Footer />
    </>
  );
}
