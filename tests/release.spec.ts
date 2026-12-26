import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { CurrentSnapshot } from "../src/lib/current";
import type { CoverageSnapshot } from "../src/lib/coverage";
import type { MediaCollection } from "../src/lib/media";
import { siteOrigin, indexableSite } from "../src/lib/site";
import robots from "../src/app/robots";
import { telemetryUrl } from "../src/lib/telemetry";
import { editionHealth } from "../src/lib/edition-health";

const current = JSON.parse(readFileSync("public/data/current.json", "utf8")) as CurrentSnapshot;
const coverage = JSON.parse(readFileSync("public/data/coverage.json", "utf8")) as CoverageSnapshot;
const media = JSON.parse(readFileSync("public/data/media.json", "utf8")) as MediaCollection;
const now = Date.parse("2026-10-01T03:00:00Z");
const checkedAt = new Date(now - 60_000).toISOString();
const freshCurrent = { ...current, checkedAt, analysisCheck: { attemptedAt: checkedAt, checkedAt, status: "ready" as const, reason: null } };
const freshCoverage = { ...coverage, season: current.season,
  news: { ...coverage.news, checkedAt, status: "ready" as const },
  roster: { ...coverage.roster, checkedAt, season: current.season, status: "ready" as const },
  stats: { ...coverage.stats, checkedAt, season: current.season, status: "ready" as const },
};

const freshAutomation = {
  media: [{ id: "jets-news", status: "ready" as const, checkedAt }],
  rankings: { status: "ready" as const, checkedAt },
  nextgen: { status: "ready" as const, checkedAt },
  trades: { status: "ready" as const, checkedAt },
};

test("canonical home uses approved configuration or the production host, never a preview host", () => {
  expect(siteOrigin({ NEXT_PUBLIC_SITE_URL: "https://example.com" })?.href).toBe("https://example.com/");
  expect(siteOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "paper.vercel.app" })?.href).toBe("https://paper.vercel.app/");
  expect(siteOrigin({ NEXT_PUBLIC_SITE_URL: "https://example.com", VERCEL_PROJECT_PRODUCTION_URL: "paper.vercel.app" })?.hostname).toBe("example.com");
  expect(siteOrigin({})).toBeUndefined();
  for (const value of ["http://example.com", "https://user:pass@example.com", "https://example.com/team", "https://example.com?q=secret", "https://example.com/#top", "https://127.0.0.1", "https://localhost", "https://example.com:444", "invalid"]) {
    expect(siteOrigin({ NEXT_PUBLIC_SITE_URL: value })).toBeUndefined();
  }
});

test("search indexing is allowed only for a configured production edition", () => {
  const env = { NEXT_PUBLIC_SITE_URL: "https://example.com", NODE_ENV: "production" };
  expect(indexableSite(env)).toBe(true);
  expect(indexableSite({ ...env, VERCEL_ENV: "preview" })).toBe(false);
  expect(indexableSite({ ...env, VERCEL_ENV: "development" })).toBe(false);
  expect(indexableSite({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBe(false);
});

test("archive crawl limits apply only to the named bots on production", () => {
  const original = process.env;
  try {
    process.env = { ...original, NEXT_PUBLIC_SITE_URL: "https://example.com", VERCEL_ENV: "production" };
    const policy = robots();
    expect(policy.sitemap).toBe("https://example.com/sitemap.xml");
    expect(policy.rules).toEqual([
      { userAgent: "*", allow: "/", disallow: "/api/" },
      {
        userAgent: ["ClaudeBot", "meta-externalagent", "Amazonbot", "AhrefsBot"],
        disallow: ["/api/", "/plays/*/", "/replay/", "/plays?", "/replay?", "/find?"],
      },
    ]);

    process.env.VERCEL_ENV = "preview";
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  } finally {
    process.env = original;
  }
});

test("telemetry omits search text, filter state, ticket fragments and URL credentials", () => {
  expect(telemetryUrl("https://example.com/team?q=private+search&player=00-1234567#roster")).toBe("https://example.com/team");
  expect(telemetryUrl("https://user:secret@example.com/morgue?season=2026#game")).toBe("https://example.com/morgue");
  expect(telemetryUrl("javascript:alert(1)")).toBeNull();
  expect(telemetryUrl("invalid")).toBeNull();
});

test("edition health distinguishes a fresh check from old source content", () => {
  const health = editionHealth(freshCurrent, { ...freshCoverage, news: { ...freshCoverage.news, sourceUpdatedAt: "2026-08-01T12:00:00Z" } }, null, now, freshAutomation);
  expect(health.status).toBe("healthy");
  expect(health.feeds.news).toEqual({ status: "ready", checkedAt, ageMinutes: 1 });
  expect(health.feeds.analysis.checkedAt).toBe(checkedAt);
  expect(health.analysis.archiveUpdatedAt).toBe(freshCurrent.analysisUpdatedAt);
  expect(health.analysis.metricsUpdatedAt).toBeNull();
});

test("health detects stopped refreshes, unavailable sources and wrong-season roster/stats", () => {
  const stopped = editionHealth({ ...freshCurrent, checkedAt: new Date(now - 25 * 60 * 60_000).toISOString() }, freshCoverage, null, now, freshAutomation);
  expect(stopped.status).toBe("degraded");
  expect(stopped.feeds.results.status).toBe("overdue");
  const wrongSeason = editionHealth(freshCurrent, { ...freshCoverage, season: current.season - 1 }, null, now, freshAutomation);
  expect(wrongSeason.feeds.roster.status).toBe("unavailable");
  expect(wrongSeason.feeds.stats.status).toBe("unavailable");
  expect(editionHealth(null, null, null, now, freshAutomation).status).toBe("unavailable");
});

test("fresh scores cannot hide stale media, league comparisons, tracking or trades", () => {
  const old = new Date(now - 24 * 60 * 60_000).toISOString();
  for (const name of ["rankings", "nextgen"] as const) {
    const health = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, [name]: { checkedAt: old, status: "retained" } });
    expect(health.status).toBe("degraded");
    expect(health.feeds[name].status).toBe("overdue");
    expect(health.feeds.results.status).toBe("ready");
  }
  // Trades come from one daily job whose start drifts by hours, so a late
  // start is still healthy and only a missed day reads as overdue.
  const lateStart = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, trades: { checkedAt: new Date(now - 30 * 60 * 60_000).toISOString(), status: "ready" } });
  expect(lateStart.feeds.trades.status).toBe("ready");
  expect(lateStart.status).toBe("healthy");
  const missedDay = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, trades: { checkedAt: new Date(now - 36 * 60 * 60_000).toISOString(), status: "ready" } });
  expect(missedDay.feeds.trades.status).toBe("overdue");
  expect(missedDay.status).toBe("degraded");
  expect(missedDay.feeds.results.status).toBe("ready");
  const media = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, media: [
    ...freshAutomation.media, { id: "old-publisher", status: "retained", checkedAt: old },
  ] });
  // One late publisher is named without failing the site.
  expect(media.status).toBe("healthy");
  expect(media.feeds.media.status).toBe("ready");
  expect(media.feeds.media.checkedAt).toBe(old);
  expect(media.mediaSources["jets-news"].status).toBe("ready");
  expect(media.mediaSources["old-publisher"].status).toBe("overdue");
  const outage = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, media: [
    ...freshAutomation.media, { id: "late-one", status: "retained", checkedAt: old }, { id: "late-two", status: "retained", checkedAt },
  ] });
  expect(outage.status).toBe("degraded");
  expect(outage.feeds.media.status).toBe("overdue");
  const nothingReady = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, media: [{ id: "only", status: "ready", checkedAt: old }] });
  expect(nothingReady.status).toBe("degraded");
  expect(nothingReady.feeds.media.status).toBe("overdue");
  const neverChecked = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, media: [
    ...freshAutomation.media, { id: "missing", status: "unavailable", checkedAt: null },
  ] });
  expect(neverChecked.status).toBe("degraded");
  expect(neverChecked.feeds.media.status).toBe("unavailable");
  const unavailable = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation, media: [
    { id: "retained", status: "retained", checkedAt }, { id: "missing", status: "unavailable", checkedAt: null },
  ] });
  expect(unavailable.feeds.media.status).toBe("unavailable");
  expect(unavailable.feeds.media.checkedAt).toBeNull();
});

test("retained analysis never receives a fabricated successful check", () => {
  const retained = editionHealth({ ...freshCurrent, analysisCheck: { attemptedAt: checkedAt, checkedAt: null, status: "retained", reason: "source-unavailable" } }, freshCoverage, null, now, freshAutomation);
  expect(retained.status).toBe("degraded");
  expect(retained.feeds.analysis).toEqual({ status: "unknown", checkedAt: null, ageMinutes: null });
  expect(editionHealth({ ...freshCurrent, checkedAt: "invalid" }, freshCoverage, null, now, freshAutomation).status).toBe("unavailable");
  expect(editionHealth({ ...freshCurrent, checkedAt: new Date(now + 10 * 60_000).toISOString() }, freshCoverage, null, now, freshAutomation).status).toBe("unavailable");
});

test("media becomes overdue at thirty minutes even while football feeds remain fresh", () => {
  const mediaCheck = new Date(now - 30 * 60_000).toISOString();
  const health = editionHealth(freshCurrent, freshCoverage, null, now, { ...freshAutomation,
    media: [{ id: "delayed-publisher", status: "ready", checkedAt: mediaCheck }] });
  expect(health.feeds.media).toEqual({ status: "overdue", checkedAt: mediaCheck, ageMinutes: 30 });
  expect(health.feeds.results.status).toBe("ready");
  expect(health.status).toBe("degraded");
});

test("unauthenticated cron requests cannot refresh media and the public snapshot uses the page edition", async ({ request }) => {
  for (const authorization of [undefined, "Bearer invalid", "Bearer ééééééé"]) {
    const response = await request.get("/api/cron/media", { headers: authorization ? { authorization } : {} });
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthorized" });
  }
  for (const path of ["/api/media", "/data/media.json"]) {
    const response = await request.get(path);
    expect(response.headers()["cache-control"]).toBe("no-store");
    const collection = await response.json();
    expect(collection.checkedAt).toBe(media.checkedAt);
    expect(collection.items.map((item: { id: string }) => item.id)).toEqual(media.items.map((item) => item.id));
  }
});

test("deployed health exposes this edition with live freshness and no-cache diagnostics", async ({ request }) => {
  const response = await request.get("/api/health");
  expect([200, 503]).toContain(response.status());
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(response.headers()["x-robots-tag"]).toBe("noindex");
  const health = await response.json();
  expect(health.season).toBe(current.season);
  expect(health.checkedAt).toBe(current.checkedAt);
  expect(health.feeds.results.checkedAt).toBe(current.checkedAt);
  for (const name of ["media", "rankings", "nextgen", "trades"]) expect(health.feeds[name]).toBeDefined();
  const sources = media.sources ?? [];
  expect(sources.length).toBeGreaterThan(0);
  expect(Object.keys(health.mediaSources).sort()).toEqual(sources.map((source) => source.id).sort());
  for (const source of sources) expect(health.mediaSources[source.id].checkedAt).toBe(source.checkedAt);
  expect(health.feeds.media.checkedAt).toBe(sources.some((source) => !source.checkedAt) ? null : sources.map((source) => source.checkedAt!).sort()[0]);
  expect(JSON.stringify(health)).not.toMatch(/stack|Users\/|token|password/i);
});

test("each desk supplies its own share title and a branded 1200×630 PNG", async ({ page, request }) => {
  for (const path of ["/", "/game-day", "/team", "/team/roster", "/team/stats", "/team/news", "/media", "/media/rants", "/stories", "/stories/monday-night-miracle", "/history", "/history/trades", "/history/quarterbacks", "/puzzle", "/film-room", "/film-room/replay/wilson-cleveland", "/find", "/how-made", "/seasons", "/seasons/2010", "/seasons/2010/guide"]) {
    await page.goto(path);
    const title = await page.title();
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", title);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    // Without a configured site origin the build advertises a localhost base; test the path it points at.
    const image = new URL((await page.locator('meta[property="og:image"]').getAttribute("content"))!, page.url());
    expect(image.pathname, `${path} advertises a share image`).toMatch(/\/opengraph-image$/);
    const response = await request.get(image.pathname + image.search);
    expect(response.status(), `${path} share image`).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/png");
    const png = await response.body();
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  }
});
