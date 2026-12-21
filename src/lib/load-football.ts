import "server-only";
import { cache } from "react";
import { after } from "next/server";
import { loadBakedFootball } from "./football-snapshot";
import { FOOTBALL_EDITION_PATH, footballRevision, validateFootballEnvelope } from "./football-envelope.mjs";
import { footballActiveWindow } from "../../scripts/refresh-football.mjs";
import { footballOverdueMinutes, MINUTE_MS, publicationAge, publishingCadence } from "./publishing-cadence.mjs";
import { createEditionReader } from "./edition-reader";
import { refreshHostedFootball } from "./hosted-football-refresh";
import { selectLatestFootballEdition } from "./football-refresh-coordinator.mjs";
import type { CurrentSnapshot } from "./current";
import type { CoverageSnapshot } from "./coverage";
import type { LiveFootballFeed } from "./football-live";

export type FootballEdition = { schemaVersion: 1; current: CurrentSnapshot; coverage: CoverageSnapshot;
  live: LiveFootballFeed | null; scheduleCheck: { source: string; status: "ready" | "retained" | "unavailable"; checkedAt: string | null; attemptedAt: string } };
export type FootballState = { edition: FootballEdition; mode: "snapshot" | "runtime" | "fallback";
  updatedAt: string | null; durationMs: number | null; revision: string; runtimeSchedule: boolean };
type FootballEnvelope = { edition: FootballEdition; updatedAt: string; durationMs: number };
const reader = createEditionReader<FootballEnvelope, FootballState, FootballEdition>({
  pathname: FOOTBALL_EDITION_PATH,
  ttl: 15_000,
  prepare: loadBakedFootball,
  validate: value => validateFootballEnvelope(value) as FootballEnvelope,
  select(live, baked) {
    if (live.edition.current.season < baked.current.season) throw new Error("Football season awaiting refresh");
    const edition = selectLatestFootballEdition(baked, live.edition);
    return { edition, mode: "runtime", updatedAt: live.updatedAt, durationMs: live.durationMs,
      revision: footballRevision(edition),
      runtimeSchedule: edition.scheduleCheck === live.edition.scheduleCheck };
  },
  fallback: (baked, mode, previous) => previous ? { ...previous, mode } : { edition: baked, mode,
    updatedAt: null, durationMs: null, revision: footballRevision(baked), runtimeSchedule: false },
});
export const clearFootballReadCache = reader.clear;
export const loadFootballState = cache(reader.read);
export async function loadFootballLive() { return (await loadFootballState()).edition.live; }

export function footballPublishingCadence(state: FootballState, now: Date) {
  const { edition } = state;
  const active = footballActiveWindow(edition.current.schedule, now, edition.live);
  return publishingCadence(state, now.getTime(), active);
}

export async function scheduleStaleFootballRecovery() {
  if (!process.env.BLOB_STORE_ID || process.env.VERCEL_ENV !== "production") return;
  const state = await loadFootballState();
  const now = new Date();
  const { active } = footballPublishingCadence(state, now);
  if (publicationAge(state.updatedAt, now.getTime()) < footballOverdueMinutes(active) * MINUTE_MS) return;
  after(async () => {
    try { await refreshHostedFootball(); clearFootballReadCache(); }
    catch { console.error("Hosted football recovery failed; see football freshness health."); }
  });
}
