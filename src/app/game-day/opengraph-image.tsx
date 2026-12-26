import { loadCurrent } from "@/lib/load-games";
import { currentSeasonSummary, formatDate, nextScheduledGame, recordLabel, seasonOver } from "@/lib/current";
import { draftLabel, draftLine, draftView } from "@/lib/draft-picks";
import { loadHeldFirsts } from "@/lib/load-trades";
import { teamIdentity } from "@/lib/teams";
import { ShareImage } from "@/lib/share-image";

export const alt = "Jets game day: the next matchup and the season so far, from ajetsfan";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const snapshot = await loadCurrent();
  const next = nextScheduledGame(snapshot);
  const summary = currentSeasonSummary(snapshot);
  const opponent = next ? teamIdentity(next.game.opponentDisplay)?.nickname ?? next.game.opponentDisplay : null;
  const draft = seasonOver(snapshot) && snapshot?.draft ? draftView(snapshot, await loadHeldFirsts(snapshot.draft.season)) : null;
  if (draft) {
    const { lead, rest } = draftLine(draft);
    return ShareImage({ eyebrow: draftLabel(draft), title: `${lead} ${rest}`, detail: "Where each Jets pick falls, the first 18 in order, and the season that set them." });
  }
  return ShareImage({
    eyebrow: snapshot ? `Game day · ${snapshot.season} season` : "Game day",
    title: next ? `Jets ${next.game.atHome ? "vs" : "at"} ${opponent}.` : "Game day.",
    detail: next ? `Week ${next.game.week} · ${formatDate(next.game.date)} · The matchup, your score call, and the season so far.` : "The next Jets matchup, a score prediction you can save, and the current season’s schedule and results.",
    score: snapshot && summary.finals.length ? recordLabel(summary) : undefined,
  });
}
