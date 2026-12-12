import "server-only";
import { loadFootballState } from "./load-football";
import { loadAnalysisState } from "./load-analysis";
import { footballRevision } from "./football-envelope.mjs";
import { footballActiveWindow } from "../../scripts/refresh-football.mjs";

// The loader shares the checked edition between requests. Hash it once per analysis change.
const revisions = new WeakMap<object, { analysis: string; revision: string }>();

export async function loadFootballViewerStatus() {
  const [football, analysis] = await Promise.all([loadFootballState(), loadAnalysisState()]);
  const { current, live } = football.edition;
  const analysisRevision = analysis.edition?.revision ?? "";
  let cached = revisions.get(football.edition);
  if (cached?.analysis !== analysisRevision) {
    cached = { analysis: analysisRevision, revision: analysisRevision ? footballRevision(football.edition, analysisRevision) : football.revision };
    revisions.set(football.edition, cached);
  }
  return { schemaVersion: 1, revision: cached.revision,
    season: current.season, live: live?.games.some((game) => game.state === "live") ?? false,
    active: footballActiveWindow(current.schedule, new Date(), live), checkedAt: current.checkedAt };
}
