import "server-only";
import { cache } from "react";
import { createEditionReader } from "./edition-reader";
import { validateAnalysisEnvelope } from "./analysis-envelope.mjs";
import type { CurrentSnapshot } from "./current";
import type { SeasonAnalytics } from "./analytics";
import type { Game } from "./games";
import type { SeasonRankings } from "./season-rankings";
import type { NextGenCollection } from "./nextgen-stats";
import type { LeagueHistory } from "./league-history";
import type { RuntimeDrives } from "./drives";

export const ANALYSIS_EDITION_PATH = "analysis/v1/collection.json";
/** Each finished game's replay is its own immutable file, named beside the final it was verified against. */
export type RuntimeSnaps = { checkedAt: string; attemptedAt: string; status: "ready" | "retained"; pendingGameIds: string[];
  games: Record<string, { path: string; date: string; jetsScore: number; oppScore: number }> };
export type AnalysisEdition = { version: 1; season: number; updatedAt: string; durationMs: number; revision: string;
  current: Pick<CurrentSnapshot, "analysisCheck" | "analysisUpdatedAt" | "latestAnalyzedGameId">;
  analytics: SeasonAnalytics | null; games: Game[]; curves: Record<string, string>;
  rankings: SeasonRankings | null; nextgen: NextGenCollection | null;
  history?: LeagueHistory | null; drives?: RuntimeDrives | null; snaps?: RuntimeSnaps | null };
export type AnalysisState = { edition: AnalysisEdition | null; mode: "snapshot" | "runtime" | "fallback" };
const reader = createEditionReader<AnalysisEdition, AnalysisState>({
  pathname: ANALYSIS_EDITION_PATH,
  ttl: 30_000,
  prepare: async () => undefined,
  validate: value => validateAnalysisEnvelope(value) as AnalysisEdition,
  select: edition => ({ edition, mode: "runtime" }),
  fallback: (_, mode, previous) => ({ edition: previous?.edition ?? null, mode }),
});
export const clearAnalysisReadCache = reader.clear;
export const loadAnalysisState = cache(reader.read);

/** Scores can advance first; analysis is attached only to matching confirmed finals. */
export function analysisMatchesCurrent(analysis: AnalysisEdition, current: CurrentSnapshot) {
  const checked = Date.parse(analysis.current.analysisCheck?.checkedAt ?? analysis.current.analysisUpdatedAt ?? "1970-01-01");
  const bakedChecked = Date.parse(current.analysisCheck?.checkedAt ?? current.analysisUpdatedAt ?? "1970-01-01");
  return checked >= bakedChecked && analysis.season === current.season && analysis.games.every((game) => current.schedule.some((fixture) =>
    fixture.id === game.id && fixture.status === "final" && fixture.jetsScore === game.jetsScore && fixture.oppScore === game.oppScore));
}
