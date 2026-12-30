import type { Metadata } from "next";
import { Container, PageHeader } from "@/components/site/page-shell";
import { Leaderboard } from "@/components/site/leaderboard";
import { NO_INDEX } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: "Reyting",
  description: "Harakat o‘yinlari reytingi.",
  // the table is filled in the browser and is still nearly empty: nothing for a search result yet
  robots: NO_INDEX,
};

export default function RankingPage() {
  return (
    <>
      <PageHeader title="Reyting" />
      <Container className="max-w-2xl">
        <Leaderboard title="Haftalik" />
      </Container>
    </>
  );
}
