import { jsonLdHtml } from "@/lib/seo/json-ld";

/** Structured data, printed in the server HTML. `data` is always built from our own texts (lib/seo/json-ld.ts), never from user input. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(data) }} />;
}
