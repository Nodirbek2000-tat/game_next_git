import type { Metadata } from "next";
import { ProfilePage } from "@/components/account/profile-page";
import { NO_INDEX } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: "Profil",
  description: "Akkaunt: premium muddati, qurilmalar, chiqish.",
  robots: NO_INDEX,
};

export default function Page() {
  return <ProfilePage />;
}
