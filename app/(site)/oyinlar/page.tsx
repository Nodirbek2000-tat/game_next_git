import { GameLinks } from "@/components/seo/game-links";
import { GameGrid } from "@/components/site/game-grid";
import { Container, PageHeader } from "@/components/site/page-shell";
import { MAIN_GAMES } from "@/lib/games";
import { MAIN_GROUPS } from "@/lib/seo/game-seo";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Onlayn o‘yinlar: mashina, boks, baliq ovi",
  description:
    "Kamera bilan o‘ynaladigan onlayn o‘yinlar: mashina haydash, boks, baliq ovi, meva kesish, havoda pianino. Yuklab olish shart emas — brauzerda o‘ynaysiz.",
  path: "/oyinlar",
  image: "oyinlar",
  imageAlt: "Move and Play — barcha o‘yinlar",
});

export default function GamesPage() {
  return (
    <>
      <PageHeader title="Onlayn o‘yinlar" lead="Kamerani yoqing: o‘yinni qo‘l, oyoq va butun tana bilan boshqarasiz." />
      <Container>
        <GameGrid games={MAIN_GAMES} />
        <GameLinks title="Turlari bo‘yicha" groups={MAIN_GROUPS} />
      </Container>
    </>
  );
}
