import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Nothing is disallowed on purpose. /play/*, /kirish, /profil... carry a noindex tag, and a robot that may not open a page never sees
// that tag (the address could then still appear in the results). /api/ is needed by Google when it renders the price and the free list.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
