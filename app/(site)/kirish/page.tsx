import type { Metadata } from "next";
import { Suspense } from "react";
import { SignIn } from "@/components/account/sign-in";
import { NO_INDEX } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: "Kirish",
  description: "Akkauntga kirish: Telegram orqali yoki login va parol bilan.",
  robots: NO_INDEX,
};

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="min-h-[60dvh]" />}>
      <SignIn />
    </Suspense>
  );
}
