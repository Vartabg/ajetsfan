import type { ReactNode } from "react";
import LiveLayout from "@/components/LiveLayout";
import LegacyNavigation from "@/components/LegacyNavigation";
import TeamFrame from "@/components/TeamFrame";

export const dynamic = "force-dynamic";

export default function TeamLayout({ children }: { children: ReactNode }) {
  return <LiveLayout>
    <LegacyNavigation />
    <TeamFrame>{children}</TeamFrame>
  </LiveLayout>;
}
