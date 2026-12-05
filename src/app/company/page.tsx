import { Hero } from "@/components/home/Hero";
import { DivisionBand } from "@/components/home/DivisionBand";
import { FounderIntro } from "@/components/home/FounderIntro";
import { PlatformBand } from "@/components/home/PlatformBand";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "BMTech divisions",
  description: "BMTech's divisions: healthcare and orthopaedics, mobility engineering, technology and AI, electrical services, Forex education and the knowledge hub.",
};

export default function CompanyPage() {
  return (
    <>
      <Hero />
      <DivisionBand />
      <PlatformBand />
      <FounderIntro />
    </>
  );
}
