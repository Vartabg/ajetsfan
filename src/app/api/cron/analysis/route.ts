import { cronAuthorized } from "@/lib/cron-authorized.mjs";
import { cronFailure, cronOutcome } from "@/lib/cron-diagnostics.mjs";
import { refreshHostedAnalysis } from "@/lib/hosted-analysis-refresh";
import { analysisMatchesCurrent, clearAnalysisReadCache, loadAnalysisState } from "@/lib/load-analysis";
import { footballPublishingCadence, loadFootballState } from "@/lib/load-football";
import { analysisSourceChecks } from "@/lib/analysis-refresh-coordinator.mjs";
import { ANALYSIS_QUIET_REFRESH_MINUTES, analysisRefreshNotDue } from "@/lib/publishing-cadence.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 600;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  if (!cronAuthorized(process.env.CRON_SECRET, request.headers.get("authorization")))
    return Response.json({ status: "unauthorized" }, { status: 401, headers });
  try {
    const football = await loadFootballState();
    const now = new Date();
    const { analysisRefreshMinutes } = footballPublishingCadence(football, now);
    if (analysisRefreshMinutes === ANALYSIS_QUIET_REFRESH_MINUTES) {
      const state = await loadAnalysisState();
      const { current } = football.edition;
      if (state.edition && analysisRefreshNotDue(state, current.season, now.getTime(), analysisSourceChecks(state.edition))
        && analysisMatchesCurrent(state.edition, current)) {
        return Response.json({ status: "skipped", refreshIntervalMinutes: analysisRefreshMinutes }, { headers });
      }
    }
    const result = await refreshHostedAnalysis();
    clearAnalysisReadCache();
    const outcome = cronOutcome("hosted-analysis-refresh", result);
    console[outcome.level](outcome.line);
    return Response.json(result, { status: result.status === "degraded" ? 503 : 200, headers });
  } catch (error) {
    // Only our own fixed code is logged. The error text may quote a provider.
    console.error(cronFailure("hosted-analysis-refresh", error));
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
