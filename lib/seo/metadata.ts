import type { Metadata } from "next";
import { BRAND_NAME } from "@/lib/site";
import { OG_HEIGHT, OG_WIDTH, ogImage } from "./images";

/**
 * Next replaces the layout's openGraph object as a whole when a page sets its own, so every page needs these again. No title and
 * description here: Next then fills them (and the twitter tags) from the page's own title and description.
 */
export const OG_BASE = { type: "website", locale: "uz_UZ", siteName: BRAND_NAME } as const;

interface PageSeo {
  /** the layout adds " | Move and Play"; `absolute` = use it as it is */
  title: string | { absolute: string };
  description: string;
  path: string;
  /** name of the link preview: public/og/<image>.jpg */
  image: string;
  imageAlt: string;
}

/** The complete head of a public page: title, description, canonical address and link preview. */
export function pageMetadata({ title, description, path, image, imageAlt }: PageSeo): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { ...OG_BASE, url: path, images: [{ url: ogImage(image), width: OG_WIDTH, height: OG_HEIGHT, alt: imageAlt }] },
  };
}

/** For pages with nothing to find in a search (sign-in, account, settings). They stay crawlable: the robot must be able to read this. */
export const NO_INDEX: Metadata["robots"] = { index: false, follow: true };
