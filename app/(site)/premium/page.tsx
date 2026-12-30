import { PremiumPage } from "@/components/account/premium-page";
import { pageMetadata } from "@/lib/seo/metadata";
import { BRAND_NAME } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Premium obuna: barcha o‘yinlar va fitnes",
  description:
    "Bitta obuna bilan barcha harakat o‘yinlari, bog‘cha o‘yinlari va fitnes ochiladi. To‘lov Telegram bot orqali. Bog‘cha va maktablar uchun shartlar alohida.",
  path: "/premium",
  image: "home",
  imageAlt: `${BRAND_NAME} — Premium obuna`,
});

export default function Page() {
  return <PremiumPage />;
}
