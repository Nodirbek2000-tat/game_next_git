import type { ReactNode } from "react";

export interface FaqItem {
  q: string;
  a: ReactNode;
}

/** Questions and answers at the bottom of a page. Closed <details>: the page stays short, the text is in the HTML for search engines. */
export function Faq({ items, title = "Savol-javob" }: { items: readonly FaqItem[]; title?: string }) {
  return (
    <section className="mx-auto mt-14 w-full max-w-3xl">
      <h2 className="text-center font-display text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h2>
      <div className="mt-6 grid gap-3">
        {items.map(({ q, a }) => (
          <details key={q} className="glass group rounded-3xl px-5">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-bold sm:text-lg [&::-webkit-details-marker]:hidden">
              <h3>{q}</h3>
              <span aria-hidden="true" className="shrink-0 text-2xl leading-none text-brand transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="pb-5 text-base leading-relaxed text-muted">{a}</div>
          </details>
        ))}
      </div>
    </section>
  );
}

/** a link inside running text */
export const TEXT_LINK = "font-bold text-link underline underline-offset-4";
