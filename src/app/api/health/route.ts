import { loadCurrent, loadAnalytics } from "@/lib/load-games";
import { loadCoverage } from "@/lib/load-coverage";
import { editionHealth } from "@/lib/edition-health";
import { loadAutomationHealth } from "@/lib/load-automation-health";
import { loadLiveMediaState, scheduleStaleMediaRecovery } from "@/lib/load-media";
import { footballPublishingCadence, loadFootballState, scheduleStaleFootballRecovery } from "@/lib/load-football";
import { loadAnalysisState } from "@/lib/load-analysis";
import { analysisFailedSourceIds } from "@/lib/analysis-refresh-coordinator.mjs";
import { ANALYSIS_WAKE_MINUTES, FOOTBALL_WAKE_MINUTES, MEDIA_WAKE_MINUTES, MINUTE_MS,
  analysisOverdueMinutes, footballOverdueMinutes, publicationAge } from "@/lib/publishing-cadence.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

export async function GET() {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  try {
    const [current, coverage, analytics, football, analysis] = await Promise.all([loadCurrent(), loadCoverage(), loadAnalytics(), loadFootballState(), loadAnalysisState()]);
    const automation = await loadAutomationHealth(current?.season ?? null);
    const live = await loadLiveMediaState();
    const now = new Date();
    const { active, footballRefreshMinutes, analysisRefreshMinutes } = footballPublishingCadence(football, now);
    const at = now.getTime();
    const health = editionHealth(current, coverage, analytics, at, automation,
      football.mode === "snapshot" ? undefined : { edition: football.edition, active, analysisRefreshMinutes });
    const mediaScheduler = { mode: live.mode, intervalMinutes: MEDIA_WAKE_MINUTES, refreshIntervalMinutes: MEDIA_WAKE_MINUTES, targetMinutes: 30,
      updatedAt: live.updatedAt, durationMs: live.durationMs,
      status: live.mode === "snapshot" ? "not_configured" : live.mode === "fallback" ? "unavailable" :
        publicationAge(live.updatedAt, at) >= 30 * MINUTE_MS ? "overdue" : health.feeds.media.status === "ready" ? "ready" : "degraded" };
    await scheduleStaleMediaRecovery();
    await scheduleStaleFootballRecovery();
    const footballOverdueAfter = footballOverdueMinutes(active);
    const footballScheduler = { mode: football.mode, intervalMinutes: FOOTBALL_WAKE_MINUTES, refreshIntervalMinutes: footballRefreshMinutes,
      active, overdueAfterMinutes: footballOverdueAfter, updatedAt: football.updatedAt, durationMs: football.durationMs,
      status: football.mode === "snapshot" ? "not_configured" : football.mode === "fallback" ? "unavailable" :
        publicationAge(football.updatedAt, at) >= footballOverdueAfter * MINUTE_MS ? "overdue" :
          [football.edition.live, football.edition.scheduleCheck, coverage?.news, coverage?.roster, coverage?.stats].some((feed) => !feed || feed.status !== "ready") ? "degraded" : "ready" };
    const analysisOverdueAfter = analysisOverdueMinutes(analysisRefreshMinutes);
    const analysisScheduler = { mode: analysis.mode, intervalMinutes: ANALYSIS_WAKE_MINUTES, refreshIntervalMinutes: analysisRefreshMinutes,
      overdueAfterMinutes: analysisOverdueAfter, targetMinutes: analysisOverdueAfter + 5, updatedAt: analysis.edition?.updatedAt ?? null,
      durationMs: analysis.edition?.durationMs ?? null,
      status: analysis.mode === "snapshot" ? "not_configured" : analysis.mode === "fallback" ? "unavailable" :
        publicationAge(analysis.edition?.updatedAt, at) >= analysisOverdueAfter * MINUTE_MS ? "overdue" :
          !analysis.edition || analysis.edition.season !== current?.season || analysisFailedSourceIds(analysis.edition).length ? "degraded" : "ready" };
    const status = health.status === "healthy" && [mediaScheduler, footballScheduler, analysisScheduler].some((scheduler) => ["unavailable", "overdue", "degraded"].includes(scheduler.status)) ? "degraded" : health.status;
    return Response.json({ ...health, status, mediaScheduler, footballScheduler, analysisScheduler, commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null }, { status: status === "healthy" ? 200 : 503, headers });
  } catch {
    // Public diagnostics expose no filesystem paths, stack traces or credentials.
    return Response.json({ status: "unavailable", season: null, checkedAt: null }, { status: 503, headers });
  }
}
