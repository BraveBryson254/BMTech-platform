import type { ReactNode } from "react";
import { Container } from "@/components/design-system";

export function AuthShell({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <Container className="grid max-w-[520px] gap-6 pb-24 pt-12">
      <div>
        <h1 className="font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="mt-2 text-ink-muted">{intro}</p>
      </div>
      {children}
    </Container>
  );
}
