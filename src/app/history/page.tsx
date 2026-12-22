import { pageMetadata } from "@/lib/site";
import { loadGames, loadCurrent, loadCurve } from "@/lib/load-games";
import { loadLeagueHistory } from "@/lib/load-league-history";
import DeepCuts, { deepCutEntries, gameLabel } from "@/components/DeepCuts";
import FanStand from "@/components/FanStand";
import FocusShell from "@/components/FocusShell";
import LegendHomeFeature from "@/components/LegendHomeFeature";
import OnThisDayMoment from "@/components/OnThisDayMoment";
import { buildDiscoveries } from "@/lib/discoveries";
import { selectFanMemories } from "@/lib/fan-memories";
import { record } from "@/lib/focus-format";
import { newYorkToday, onThisDay } from "@/lib/on-this-day";
import { publishedGames } from "@/lib/published-pages";
import { focusFonts } from "../focus-fonts";

export const dynamic = "force-dynamic";
export const metadata = pageMetadata({ path: "/history", title: "Jets History — classics, rivalries and deep cuts", description: "Super Bowl III, memorable Jets games and the AFC East record. Wins from below 1%, losses from above 95%, and the same score with two different stories." });
export default async function HistoryPage() {
  const [games, snapshot, history] = await Promise.all([loadGames(), loadCurrent(), loadLeagueHistory()]);
  const memories = selectFanMemories(games).length;
  // The page renders per request, so "today" is the reader's New York date.
  const published = publishedGames(games, snapshot);
  const today = history ? onThisDay(history.games, newYorkToday(), new Set(published.map((game) => game.id))) : null;
  const discoveries = buildDiscoveries(published);
  const { sameScore } = discoveries;
  const paths = sameScore ? await Promise.all([sameScore.low, sameScore.high].map(async (game) => ({
    id: game.id, label: gameLabel(game), points: (await loadCurve(game.id)).filter((point) => Number.isFinite(point.wp) && point.wp >= 0 && point.wp <= 1),
  }))) : [];
  return <FocusShell page="history" entries={[
    { id: "fan-stand", title: "Jets history", answer: "The games that stay" },
    ...(memories ? [{ id: "memories", title: "Selected games", answer: `${memories} archive cases` }] : []),
    { id: "rivals", title: "AFC East", answer: "The rivalry record" },
    ...(today ? [{ id: "today", title: `On this day · ${today.day}`, answer: today.games.length === 1 ? `${today.games[0].outcome === "win" ? "A win" : today.games[0].outcome === "loss" ? "A loss" : "A tie"}, ${today.games[0].year}` : `${record(today.wins, today.losses, today.ties)} since ${today.from}` }] : []),
    ...deepCutEntries(discoveries),
    { id: "people", title: "Jets legends", answer: "The people behind the games" },
  ]} checkedAt={snapshot?.checkedAt ?? null} className={focusFonts}>
    <FanStand games={games} snapshot={snapshot} />
    {today ? <OnThisDayMoment today={today} /> : null}
    <DeepCuts discoveries={discoveries} paths={paths} />
    <LegendHomeFeature />
  </FocusShell>;
}
