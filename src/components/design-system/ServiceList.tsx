import type { ServiceGroup } from "@/lib/divisions";

/** Grouped services as ruled two-column lists. Names only: scope and prices come with the catalogue. */
export function ServiceList({ groups, title = "Services" }: { groups: readonly ServiceGroup[]; title?: string }) {
  return (
    <section aria-labelledby="services-title">
      <h2 id="services-title" className="font-display text-[length:var(--text-step-2)] font-semibold tracking-[-0.01em]">
        {title}
      </h2>
      <div className="mt-8 grid gap-12">
        {groups.map((g) => (
          <div key={g.title}>
            {groups.length > 1 && <h3 className="text-[length:var(--text-step-1)] font-semibold">{g.title}</h3>}
            <ul className="mt-4 grid border-t border-rule sm:grid-cols-2 sm:gap-x-10">
              {g.items.map((item) => (
                <li key={item} className="flex items-baseline gap-3 border-b border-rule py-4">
                  <span aria-hidden="true" className="size-1.5 shrink-0 translate-y-[-2px] rounded-full bg-accent" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            {g.note && <p className="mt-4 max-w-[46rem] text-[length:var(--text-step--1)] text-ink-muted">{g.note}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
