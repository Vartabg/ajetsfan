import { cronAuthorized } from "@/lib/cron-authorized.mjs";
import { cronFailure, cronOutcome } from "@/lib/cron-diagnostics.mjs";
import { refreshHostedFootball } from "@/lib/hosted-football-refresh";
import { clearFootballReadCache, footballPublishingCadence, loadFootballState } from "@/lib/load-football";
import { footballRefreshNotDue } from "@/lib/publishing-cadence.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 180;
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  if (!cronAuthorized(process.env.CRON_SECRET, request.headers.get("authorization")))
    return Response.json({ status: "unauthorized" }, { status: 401, headers });
  try {
    const state = await loadFootballState();
    const now = new Date();
    const cadence = footballPublishingCadence(state, now);
    if (footballRefreshNotDue(state, cadence, now.getTime())) {
      return Response.json({ status: "skipped", refreshIntervalMinutes: cadence.footballRefreshMinutes }, { headers });
    }
    const result = await refreshHostedFootball();
    clearFootballReadCache();
    const outcome = cronOutcome("hosted-football-refresh", result);
    console[outcome.level](outcome.line);
    return Response.json(result, { status: result.status === "degraded" ? 503 : 200, headers });
  } catch (error) {
    // Only our own fixed code is logged. The error text may quote a provider.
    console.error(cronFailure("hosted-football-refresh", error));
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
