import { loadAnalysisState } from "@/lib/load-analysis";
import { analysisFailedSourceIds } from "@/lib/analysis-refresh-coordinator.mjs";
import { footballFailedSourceIds } from "@/lib/football-refresh-coordinator.mjs";
import { loadFootballState, scheduleStaleFootballRecovery } from "@/lib/load-football";
import { loadFootballViewerStatus } from "@/lib/football-viewer-status";

export const dynamic = "force-dynamic";
export const maxDuration = 180;
export async function GET() {
  const [status, football, analysis] = await Promise.all([loadFootballViewerStatus(), loadFootballState(), loadAnalysisState()]);
  await scheduleStaleFootballRecovery();
  const headers = new Headers({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex" });
  // Share only a fresh, quiet revision. Active games and recovery always reach the server.
  const age = Date.now() - Date.parse(football.updatedAt ?? "");
  if (!status.live && !status.active && football.mode === "runtime" && age >= 0 && age < 10 * 60_000
    && !footballFailedSourceIds(football.edition).length && analysis.mode === "runtime" && analysis.edition
    && analysis.edition.season === status.season && !analysisFailedSourceIds(analysis.edition).length) {
    headers.set("Vercel-CDN-Cache-Control", "public, s-maxage=30");
  }
  return Response.json(status, { headers });
}
