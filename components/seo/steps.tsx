export interface Step {
  title: string;
  text: string;
}

/** Numbered steps: how to start (home page, /bogcha). */
export function Steps({ steps, className = "" }: { steps: readonly Step[]; className?: string }) {
  return (
    <ol className={`grid gap-5 ${className}`}>
      {steps.map(({ title, text }, i) => (
        <li key={title} className="flex gap-4">
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-lg font-extrabold text-brand">
            {i + 1}
          </span>
          <div>
            <h3 className="text-lg font-bold">{title}</h3>
            <p className="mt-0.5 text-base text-muted">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
