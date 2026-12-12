import type { ReactNode } from "react";
import FootballRefresh from "@/components/football-refresh";
import { loadFootballViewerStatus } from "@/lib/football-viewer-status";

/** Only live sections subscribe to changes in the hosted edition. */
export default async function LiveLayout({ children }: { children: ReactNode }) {
  const football = await loadFootballViewerStatus();
  return <>
    {children}
    <FootballRefresh initialRevision={football.revision} />
  </>;
}
