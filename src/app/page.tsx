import { cache } from "react";
import LiveLayout from "@/components/LiveLayout";
import LegacyNavigation from "@/components/LegacyNavigation";
import { publishedGames } from "@/lib/published-pages";
import FocusHome from "@/components/FocusHome";
import HomeWeekDetail from "@/components/HomeWeekDetail";
import FocusMoment from "@/components/FocusMoment";
import FootballLiveCard, { footballOpponent, showFootballMoment } from "@/components/football-live-card";
import Link from "@/components/IntentLink";
import LivePlays from "@/components/LivePlays";
import DraftMoment from "@/components/DraftMoment";
import { TeamLeadersMoment, TeamNewsMoment } from "@/components/TeamMoments";
import { seasonOver, selectLead } from "@/lib/current";
import { homeOrder, type HomeMomentId } from "@/lib/home-order";
import { draftLine, draftView } from "@/lib/draft-picks";
import { buildFocus } from "@/lib/focus";
import { whereToWatch } from "@/lib/football-live";
import { injuryLine, injuryView, opponentInjuryLine } from "@/lib/injuries";
import { homePlay } from "@/lib/home-play";
import { homeGameRecap } from "@/lib/home-game-recap";
import { replayHref } from "@/lib/game-replay";
import { dayOf } from "@/lib/focus-format";
import { loadCoverage } from "@/lib/load-coverage";
import { loadAnalytics, loadCurrent, loadCurve, loadGames } from "@/lib/load-games";
import { loadMediaCollection, scheduleStaleMediaRecovery } from "@/lib/load-media";
import { loadFootballLive } from "@/lib/load-football";
import { loadHeldFirsts } from "@/lib/load-trades";
import { editionClock } from "@/lib/live-plays";
import { pageMetadata } from "@/lib/site";
import { buildTeamFocus } from "@/lib/team-focus";
import { loadSnapGame } from "@/lib/load-snaps";
import { featuredSnap, snapPath } from "@/lib/snap-explorer";
import { snapHeadline } from "@/lib/snap-context";
import { focusFonts } from "./focus-fonts";
import shared from "@/components/Focus.module.css";

// The server and hydrating client start from the same minute before the browser clock takes over.
const requestMinute = cache(() => Math.floor(Date.now() / 60_000) * 60_000);

export const dynamic = "force-dynamic";
export const maxDuration = 180;
export const metadata = pageMetadata({
  path: "/", title: "ajetsfan · the Jets, one thing at a time",
  description: "Catch up on the latest Jets game with a short recap and the score by quarter. Replay the game snap by snap or open a scoring play in Xs and Os.",
});

export default async function Home({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const [games, snapshot, mediaCollection, live, coverage, analytics, query] = await Promise.all([
    loadGames(), loadCurrent(), loadMediaCollection(), loadFootballLive(), loadCoverage(), loadAnalytics().catch(() => null), searchParams,
  ]);
  await scheduleStaleMediaRecovery();
  const lead = selectLead(games, snapshot);
  const curve = lead.kind === "current" && lead.analysisStatus === "ready" && lead.analysis ? await loadCurve(lead.analysis.id) : [];
  const data = buildFocus({ games, snapshot, curve, media: mediaCollection, analytics });
  const roster = coverage?.roster;
  const players = roster && roster.season === snapshot?.season && roster.status !== "unavailable" ? roster.players : [];
  const selectedWeek = typeof query.week === "string" && /^[1-9]\d?$/.test(query.week) ? Number(query.week) : null;
  const seasonWeek = selectedWeek && snapshot && data.season?.weeks.some(row => row.week === selectedWeek) ? {
    week: selectedWeek, content: <HomeWeekDetail week={selectedWeek} snapshot={snapshot} games={games} roster={players} />,
  } : undefined;
  if (data.last && lead.kind === "current") {
    const archive = await loadSnapGame(data.last.id);
    if (archive) {
      data.last.replayHref = replayHref(archive.id, undefined, "all");
      const recap = homeGameRecap(archive, players);
      if (recap) {
        data.last.recap = recap;
        const scoringPlay = archive.plays.find(play => play.key === recap.playKey);
        if (scoringPlay) data.last.play = homePlay(archive, scoringPlay, players);
      }
      if (data.last.turningPoint && lead.analysisStatus === "ready" && lead.analysis?.id === archive.id) {
        const play = featuredSnap(archive, lead.analysis.keyPlay);
        if (play) data.last.turningPoint.snap = { href: snapPath(archive.id, play.key), label: snapHeadline(archive, play).replace(/\.$/, "") };
      }
    }
  }
  const draft = snapshot?.draft ? draftView(snapshot, await loadHeldFirsts(snapshot.draft.season)) : null;
  const team = buildTeamFocus(coverage, snapshot?.season ?? null);

  const candidate = live && showFootballMoment(live, data.last?.id) && (!snapshot || live.featured?.season === snapshot.season) ? live.featured : null;
  const progress = (postseason: boolean, week: number) => (postseason ? 100 : 0) + week;
  const livePlacement: "lead" | "postgame" | null = !candidate ? null
    : candidate.state !== "final" ? "lead"
    : candidate.gameId === data.last?.id ? "postgame"
    : !data.last || progress(candidate.seasonType === "POST", candidate.week) > progress(data.last.postseason, data.last.week) ? "lead"
    : null;
  const injuries = data.next && !data.next.overdue ? injuryView(snapshot, data.next.id) : null;
  if (data.next && injuries) data.next.injuries = `${Object.values(injuryLine(injuries)).slice(0, 2).join(" ")} ${opponentInjuryLine(injuries, data.next.place)}`;
  if (snapshot && data.next && !data.next.overdue) data.next.tv = whereToWatch(live, data.next.id, snapshot.checkedAt)?.phrase;
  const showNext = Boolean(data.next && !(livePlacement && candidate?.gameId === data.next.id));

  const available = new Set<HomeMomentId>();
  const show = (id: HomeMomentId, present: unknown) => { if (present) available.add(id); };
  show("live", livePlacement); show("last", data.last); show("next", showNext); show("season", data.season); show("division", data.division);
  show("playoffs", data.playoffs); show("draft", draft); show("leaders", team.stats.leaders.length); show("headlines", team.news.lead); show("media", data.media);
  const order = homeOrder({ available, live: livePlacement, over: seasonOver(snapshot), lastDate: data.last?.date ?? null, checkedAt: snapshot?.checkedAt ?? null });
  const firstId = order[0] ?? null;

  const liveMoment = livePlacement && candidate && live ? {
    title: candidate.state === "live" && live.status === "ready" ? "Live game" : "Game update",
    answer: candidate.jetsScore !== null && candidate.oppScore !== null ? `Jets ${candidate.jetsScore}–${candidate.oppScore}` : candidate.detail,
    content: <FocusMoment id="live" first={firstId === "live"}
      label={`${live.status === "retained" ? "Last verified game update" : candidate.state === "live" ? "Live game" : "Latest game update"} · ${candidate.seasonType === "POST" ? "Playoffs" : `Week ${candidate.week}`}`}
      heading={<>Jets {candidate.atHome ? "vs" : "at"} {footballOpponent(candidate)}.</>}
      actions={<Link href="/game-day" className={shared.go}>Game Day <span aria-hidden="true">→</span></Link>}>
      <figure className={shared.shape}>{candidate.state === "live" ? <LivePlays foldChart event={candidate.eventId} nickname={footballOpponent(candidate)} us={candidate.jetsScore} them={candidate.oppScore} clock={editionClock(candidate)} />
        : <FootballLiveCard feed={live} id="home-football-score" />}</figure>
    </FocusMoment>,
  } : undefined;

  const draftMoment = draft ? { title: "Draft order", answer: draftLine(draft).answer, content: <DraftMoment view={draft} first={firstId === "draft"} /> } : undefined;

  const leadersMoment = team.stats.leaders.length ? {
    title: "Leaders",
    answer: team.stats.names,
    content: <TeamLeadersMoment season={team.season} stats={team.stats} first={firstId === "leaders"} rosterLink />,
  } : undefined;

  const newsMoment = team.news.lead ? {
    title: "Team news",
    answer: dayOf(team.news.lead.publishedAt),
    content: <TeamNewsMoment news={team.news} first={firstId === "headlines"} />,
  } : undefined;

  const result = lead.result;
  const latestReport = result && publishedGames(games, snapshot).some((game) => game.id === result.id) ? `/games/${encodeURIComponent(result.id)}` : `/seasons/${snapshot?.season ?? result?.season ?? 2026}`;
  return <LiveLayout>
    <LegacyNavigation latestReport={latestReport} />
    <FocusHome data={data} renderedAt={requestMinute()} order={order}
      seasonWeek={seasonWeek} liveMoment={liveMoment} draftMoment={draftMoment} leadersMoment={leadersMoment} newsMoment={newsMoment} className={focusFonts} />
  </LiveLayout>;
}
