import type { ReactNode } from "react";
import type { DivisionSlug } from "@/lib/divisions";
import { getDivision } from "@/lib/divisions";
import { ServiceAreaPage } from "./ServiceAreaPage";

/** Themed division landing page. */
export function DivisionShell({ slug, children }: { slug: DivisionSlug; children?: ReactNode }) {
  return (
    <ServiceAreaPage area={getDivision(slug)} division={slug}>
      {children}
    </ServiceAreaPage>
  );
}
