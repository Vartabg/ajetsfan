import type { CurrentSnapshot } from "./current";
import type { CoverageSnapshot, FeedState } from "./coverage";
import type { SeasonAnalytics } from "./analytics";
import type { FootballEdition } from "./load-football";
import { singleLateOutlet } from "./media-outlet-health.mjs";
import { ANALYSIS_WAKE_MINUTES, MINUTE_MS, analysisOverdueMinutes, footballOverdueMinutes } from "./publishing-cadence.mjs";

export type HealthFeed = { status: "ready" | "retained" | "unavailable" | "overdue" | "unknown"; checkedAt: string | null; ageMinutes: number | null };
type SourceCheck = Pick<FeedState, "status" | "checkedAt">;
export type AutomationHealthSources = {
  media?: (SourceCheck & { id: string })[];
  rankings?: SourceCheck; nextgen?: SourceCheck; trades?: SourceCheck;
  history?: SourceCheck; drives?: SourceCheck;
};
const DAY = 24 * 60 * 60_000;
// Trades refresh once a day in a GitHub schedule that starts hours late and at
// a different hour each day. Half a day of slack keeps a late start from
// reading as a stopped feed, while a missed day still shows.
const DAILY_JOB = 36 * 60 * 60_000;

function sourceHealth(feed: Pick<FeedState, "status" | "checkedAt"> | undefined, now: number, overdueAfter = DAY): HealthFeed {
  if (!feed) return { status: "unavailable", checkedAt: null, ageMinutes: null };
  const checked = feed.checkedAt ? Date.parse(feed.checkedAt) : NaN;
  const age = now - checked;
  if (!Number.isFinite(checked) || age < -5 * 60_000) return { status: feed.status === "unavailable" ? "unavailable" : "unknown", checkedAt: feed.checkedAt, ageMinutes: null };
  return { status: age >= overdueAfter ? "overdue" : feed.status, checkedAt: feed.checkedAt, ageMinutes: Math.max(0, Math.floor(age / 60_000)) };
}

/** Operational age is based on successful checks, not source content timestamps. */
export function editionHealth(current: CurrentSnapshot | null, coverage: CoverageSnapshot | null, analytics: SeasonAnalytics | null, now: number, automation: AutomationHealthSources = {}, football?: { edition: FootballEdition; active: boolean; analysisRefreshMinutes?: number }) {
  const sameSeason = !!current && coverage?.season === current.season;
  const resultSource = football ? football.edition.live ?? football.edition.scheduleCheck : current ? { checkedAt: current.checkedAt, status: "ready" as const } : undefined;
  const results = sourceHealth(resultSource, now, football ? footballOverdueMinutes(football.active) * MINUTE_MS : DAY);
  const postgameSourceOverdue = football ? (analysisOverdueMinutes(football.analysisRefreshMinutes ?? ANALYSIS_WAKE_MINUTES) + 5) * MINUTE_MS : DAY;
  const mediaSources = Object.fromEntries((automation.media ?? []).map((source) => [source.id, sourceHealth(source, now, 30 * 60_000)]));
  const mediaChecks = Object.values(mediaSources);
  const media: HealthFeed = !mediaChecks.length ? sourceHealth(undefined, now) : {
    // The late outlet keeps its own status in mediaSources, and checkedAt stays the oldest check.
    status: singleLateOutlet(mediaSources) ? "ready" : (["unavailable", "unknown", "overdue", "retained", "ready"] as const).find((status) => mediaChecks.some((feed) => feed.status === status))!,
    checkedAt: mediaChecks.some((feed) => !feed.checkedAt) ? null : mediaChecks.map((feed) => feed.checkedAt!).sort()[0],
    ageMinutes: mediaChecks.some((feed) => feed.ageMinutes === null) ? null : Math.max(...mediaChecks.map((feed) => feed.ageMinutes!)),
  };
  const feeds = {
    results,
    news: sourceHealth(coverage?.news, now, football ? 15 * 60_000 : DAY),
    roster: sourceHealth(sameSeason && coverage?.roster.season === current?.season ? coverage.roster : undefined, now, football ? 45 * 60_000 : DAY),
    stats: sourceHealth(sameSeason && coverage?.stats.season === current?.season ? coverage.stats : undefined, now, football ? 15 * 60_000 : DAY),
    analysis: current?.analysisCheck ? sourceHealth(current.analysisCheck, now) : { status: "unknown" as const, checkedAt: null, ageMinutes: null },
    media,
    rankings: sourceHealth(automation.rankings, now),
    nextgen: sourceHealth(automation.nextgen, now),
    trades: sourceHealth(automation.trades, now, DAILY_JOB),
    ...(Object.hasOwn(automation, "history") || Object.hasOwn(automation, "drives") ? {
      history: sourceHealth(automation.history, now, postgameSourceOverdue),
      drives: sourceHealth(automation.drives, now, postgameSourceOverdue),
    } : {}),
  };
  const status = results.status === "unavailable" || results.status === "unknown" ? "unavailable" :
    Object.values(feeds).every((feed) => feed.status === "ready") ? "healthy" : "degraded";
  return {
    status, season: current?.season ?? null, checkedAt: current?.checkedAt ?? null, feeds, mediaSources,
    analysis: { archiveUpdatedAt: current?.analysisUpdatedAt ?? null, metricsUpdatedAt: analytics?.season === current?.season ? analytics?.analysisUpdatedAt ?? null : null, throughDate: analytics?.season === current?.season ? analytics?.throughDate ?? null : null, pendingGames: analytics?.season === current?.season ? analytics?.pendingGameIds.length ?? 0 : null },
  };
}
