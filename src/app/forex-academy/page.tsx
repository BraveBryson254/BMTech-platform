import type { Metadata } from "next";
import { DivisionShell } from "@/components/divisions/DivisionShell";
import { getDivision } from "@/lib/divisions";

const division = getDivision("forex-academy");

export const metadata: Metadata = {
  title: division.fullName,
  description: division.summary,
};

export default function ForexAcademyPage() {
  return <DivisionShell slug="forex-academy" />;
}
