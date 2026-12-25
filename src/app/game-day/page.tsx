import Link from "@/components/IntentLink";
import LivePlays from "@/components/LivePlays";
import CalendarSubscribe from "@/components/CalendarSubscribe";
import { DraftPicks } from "@/components/DraftMoment";
import FocusMoment from "@/components/FocusMoment";
import FocusNext from "@/components/FocusNext";
import FocusShell, { type FocusEntry } from "@/components/FocusShell";
import FootballLiveCard, { footballOpponent, showFootballMoment } from "@/components/football-live-card";
import GameDayTicket from "@/components/GameDayTicket";
import LeagueContext from "@/components/LeagueContext";
import Matchup from "@/components/Matchup";
import PlayOut from "@/components/PlayOut";
import SeasonTrend from "@/components/SeasonTrend";
import SundayBriefing from "@/components/SundayBriefing";
import shared from "@/components/Focus.module.css";
import { completedGames, currentSeasonSummary, divisionPicture, formatCheckedAt, formatDate, nextScheduledGame, recordLabel, seasonOver } from "@/lib/current";
import { betterOfNote, draftLabel, draftLine, draftView } from "@/lib/draft-picks";
import { placeName, playoffRace, seasonWeeks } from "@/lib/focus";
import { whereToWatch } from "@/lib/football-live";
import { injuryDetail, injuryLine, injuryOthers, injuryStatus, injuryView } from "@/lib/injuries";
import { halfGames, ORDINAL, on, record } from "@/lib/focus-format";
import { loadAnalytics, loadCurrent, loadGames } from "@/lib/load-games";
import { loadLeagueHistory } from "@/lib/load-league-history";
import { loadFootballLive } from "@/lib/load-football";
import { loadDrivesSeason } from "@/lib/load-drives";
import { loadHeldFirsts } from "@/lib/load-trades";
import { confirmedDriveGame } from "@/lib/drive-game-page.mjs";
import { editionClock } from "@/lib/live-plays";
import { playoffLine } from "@/lib/playoff-line";
import { publishedGames } from "@/lib/published-pages";
import { pageMetadata } from "@/lib/site";
import { teamIdentity } from "@/lib/teams";
import { focusFonts } from "../focus-fonts";
import styles from "./page.module.css";

export const metadata = pageMetadata({ path: "/game-day", title: "Jets Game Day — matchup and schedule", description: "The next Jets matchup, a score prediction you can save, and the current season’s schedule and results." });
export const dynamic = "force-dynamic";

export default async function GameDayPage() {
  const [games, snapshot, rawAnalytics, history, live] = await Promise.all([loadGames(), loadCurrent(), loadAnalytics().catch(() => null), loadLeagueHistory(), loadFootballLive()]);
  const analytics = rawAnalytics?.season === snapshot?.season ? rawAnalytics : null;
  const next = nextScheduledGame(snapshot);
  const summary = currentSeasonSummary(snapshot);
  const over = seasonOver(snapshot);
  const liveGame = live && showFootballMoment(live, summary.finals.at(-1)?.id) ? live.featured : null;
  const standings = snapshot?.standings ?? null;
  const picture = divisionPicture(standings);
  const race = playoffRace(snapshot);
  const raceLine = race ? playoffLine(race) : null;
  const playoffTeams = race ? snapshot?.playoffs?.teams ?? [] : [];
  const raceTies = playoffTeams.some((row) => row.ties > 0);
  const draft = snapshot?.draft ? draftView(snapshot, await loadHeldFirsts(snapshot.draft.season)) : null;
  const draftTeams = draft ? snapshot?.draft?.teams ?? [] : [];
  const draftTies = draftTeams.some((row) => row.ties > 0);
  const jetsPicks = new Set(draft?.picks.map((pick) => pick.team));
  const showTies = !!standings?.teams.some((row) => row.ties > 0);
  const showDivisionTies = !!standings?.teams.some((row) => row.divisionTies > 0);
  const reports = new Set(publishedGames(games, snapshot).map((game) => game.id));
  const driveFile = snapshot ? await loadDrivesSeason(snapshot.season) : null;
  const driveReports = new Set(snapshot?.schedule.filter((game) => confirmedDriveGame(game.id, snapshot, driveFile)).map((game) => game.id) ?? []);
  const latestFinal = completedGames(snapshot).at(-1);
  const latestDrives = latestFinal && driveReports.has(latestFinal.id) ? latestFinal : null;
  const played = summary.wins + summary.losses + summary.ties;
  const schedule = snapshot?.schedule.filter((game) => game.seasonType === "REG") ?? [];
  const tv = snapshot && next && !next.overdue ? whereToWatch(live, next.game.id, snapshot.checkedAt) : null;
  const nextGame = next ? { week: next.game.week, postseason: next.game.seasonType === "POST", place: placeName(next.game.opponentDisplay), home: next.game.atHome, date: next.game.date, kickoff: next.game.kickoff, overdue: next.overdue, tv: tv?.phrase } : null;
  const injuries = next && !next.overdue ? injuryView(snapshot, next.game.id) : null;
  const injurySay = injuries ? injuryLine(injuries) : null;
  const place = picture && standings ? standings.teams.findIndex((row) => row.team === "NYJ") + 1 : 0;
  // Play it out while regular-season games remain and the playoff counts are published.
  const weeks = seasonWeeks(snapshot);
  const toPlay = weeks?.weeks.filter((week) => week.state === "next" || week.state === "upcoming").length ?? 0;
  const playOut = weeks && toPlay && history?.playoffsByWins.seasons.length ? { season: weeks, ...history.playoffsByWins } : null;

  const draftEntry = draft ? { id: "draft", title: "Draft order", answer: draftLine(draft).answer } : null;
  const ticketEntry = snapshot ? { id: "ticket", title: "Your call", answer: over ? "This season’s calls" : "Call the score" } : null;
  const entries = [
    liveGame ? { id: "kickoff", title: liveGame.state === "live" && live?.status === "ready" ? "Live game" : "Game update", answer: liveGame.jetsScore !== null && liveGame.oppScore !== null ? `Jets ${liveGame.jetsScore}–${liveGame.oppScore}` : liveGame.detail }
      : nextGame ? { id: "kickoff", title: "Next game", answer: `${nextGame.home ? "Vs" : "At"} ${nextGame.place}, ${on(nextGame.kickoff ?? `${nextGame.date}T17:00:00Z`, { weekday: "short" })}` } : !over ? { id: "kickoff", title: "Next game", answer: "None scheduled" } : draft ? null : { id: "kickoff", title: "Next game", answer: `After the ${snapshot!.season} season` },
    over ? draftEntry : null,
    next && snapshot ? { id: "briefing", title: "The matchup", answer: "Unit by unit" } : null,
    injurySay ? { id: "injuries", title: "Injuries", answer: injurySay.answer } : null,
    !over ? ticketEntry : null,
    snapshot ? { id: "standings", title: standings?.division ?? "Standings", answer: picture ? (place === 1 ? (picture.atTop > 1 ? "Tied for first" : "First") : `${ORDINAL[place - 1] ?? place}, ${halfGames(picture.back)} back`) : "Pending" } : null,
    raceLine ? { id: "playoffs", title: "Playoff picture", answer: raceLine.answer } : null,
    !over ? draftEntry : null,
    snapshot ? { id: "season", title: `${snapshot.season} season`, answer: record(summary.wins, summary.losses, summary.ties) } : null,
    playOut ? { id: "play-out", title: "Play it out", answer: `Pick the last ${toPlay}` } : null,
    analytics ? { id: "league", title: "League context", answer: "Where the Jets sit" } : null,
    over ? ticketEntry : null,
  ].filter((entry): entry is FocusEntry => entry !== null);

  // In season these follow the matchup. Once the season is over the draft leads and saved calls close the page.
  const draftMoment = draft && snapshot?.draft ? <FocusMoment id="draft" first={over && !liveGame} label={draftLabel(draft)} heading={<>{draftLine(draft).lead} <em>{draftLine(draft).rest}</em></>}
    actions={<Link href="/history/trades" className={shared.go}>How the Jets got them <span aria-hidden="true">→</span></Link>}>
    {over ? <figure className={shared.shape}>
      <DraftPicks view={draft} />
      <figcaption>The Jets’ next game appears here when the {draft.season} schedule is published.</figcaption>
    </figure> : null}
    <div className={styles.standings} data-draft>
      <div className={styles.standingsHead}><h3>First round</h3><span>{draft.final ? "Final records" : "If the season ended today"} · checked {formatCheckedAt(snapshot.draft.checkedAt)}</span></div>
      <div className={styles.standingsScroll}><table>
        <thead><tr><th scope="col">Team</th><th scope="col">Pick</th><th scope="col">Record</th><th scope="col">Opponents</th></tr></thead>
        <tbody>{draftTeams.map((row) => <tr key={row.team} className={jetsPicks.has(row.team) ? styles.us : undefined}>
          <th scope="row">{teamIdentity(row.team)?.nickname ?? placeName(row.team)}{jetsPicks.has(row.team) && row.team !== "NYJ" ? <small> to the Jets</small> : null}</th>
          <td>{row.pick}{row.through > row.pick ? `–${row.through}` : ""}</td><td>{recordLabel(row, draftTies)}</td><td>{(row.schedule * 100).toFixed(1)}%</td></tr>)}</tbody>
      </table></div>
      <p className={shared.caption}>Teams outside the playoffs pick first, worst record first. The tiebreak is the easier schedule: the opponents’ combined win percentage. Teams level on both share a range. Picks 19 to 32 depend on the playoffs.{betterOfNote(draft.picks)} Only the Jets’ trades are marked.{draft.counted ? "" : " The Jets’ latest result isn’t counted yet."} Records: <a href="https://github.com/nflverse/nfldata/blob/master/data/standings.csv">nflverse standings</a>.</p>
    </div>
  </FocusMoment> : null;
  const ticketMoment = snapshot ? <FocusMoment id="ticket" hosts>
    <GameDayTicket game={next?.game ?? null} overdue={next?.overdue ?? false} finals={summary.finals} season={snapshot.season} over={over} />
  </FocusMoment> : null;

  return <FocusShell page="game-day" entries={entries} checkedAt={snapshot?.checkedAt ?? null} className={focusFonts}>
    {over ? null : <div className={styles.followEntrance}><a href="/game-day/follow" className={shared.go}>Watching on delay? Follow at my TV clock <span aria-hidden="true">→</span></a></div>}
    {liveGame && live ? <FocusMoment id="kickoff" first label={`${live.status === "retained" ? "Last verified game update" : liveGame.state === "live" ? "Live game" : "Latest game update"} · ${liveGame.seasonType === "POST" ? "Playoffs" : `Week ${liveGame.week}`}`}
      heading={<>Jets {liveGame.atHome ? "vs" : "at"} {footballOpponent(liveGame)}.</>}
      actions={<Link href="/team/stats" className={shared.go}>Game &amp; player numbers <span aria-hidden="true">→</span></Link>}>
      <figure className={shared.shape}>{liveGame.state === "live" ? <LivePlays event={liveGame.eventId} nickname={footballOpponent(liveGame)} us={liveGame.jetsScore} them={liveGame.oppScore} clock={editionClock(liveGame)} />
        : <FootballLiveCard feed={live} id="game-day-football-score" />}</figure>
    </FocusMoment> : nextGame && next ? <FocusNext id="kickoff" first next={nextGame} go={{ href: "#ticket", label: "Make your call" }} />
      : over && draft ? null
      : over && snapshot ? <FocusMoment id="kickoff" first label="Next game" heading={<>The {snapshot.season} season is over. <em>The Jets finished {record(summary.wins, summary.losses, summary.ties)}.</em></>}
        actions={<><Link href="/team/news" className={shared.go}>Team news <span aria-hidden="true">→</span></Link><Link href={`/seasons/${snapshot.season}`} className={shared.go}>Season page <span aria-hidden="true">→</span></Link></>}>
        <p className={shared.caption}>Their next game appears here when the {snapshot.season + 1} schedule is published.</p>
      </FocusMoment>
      : <FocusMoment id="kickoff" first label="Next game" heading="No game on the schedule."><p className={shared.caption}>{snapshot ? "No remaining fixture is listed in this edition." : "The next fixture is unavailable in this edition."}</p></FocusMoment>}

    {over ? draftMoment : null}

    {next && snapshot ? <FocusMoment id="briefing" hosts>
      <SundayBriefing game={next.game} overdue={next.overdue} snapshot={snapshot} analytics={analytics} tv={tv} />
      <details className={shared.unfold}><summary className="disclosure"><span><span className="when-closed">See every unit number</span><span className="when-open">Hide the unit numbers</span></span></summary><div><Matchup game={next.game} overdue={next.overdue} analytics={analytics} /></div></details>
    </FocusMoment> : null}

    {injuries && injurySay && next ? <FocusMoment id="injuries" label={`Injury report · ${next.game.seasonType === "POST" ? "Playoffs" : `Week ${next.game.week}`}`} heading={<>{injurySay.lead} <em>{injurySay.rest}</em></>}
      actions={<a className={shared.go} href="https://www.newyorkjets.com/team/injury-report/" target="_blank" rel="noopener noreferrer">Latest official report <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span></a>}>
      <div className={styles.injuries} data-injuries>
        {injuries.teams.map((entry) => { const { team, players } = entry, name = teamIdentity(team)?.nickname ?? placeName(team), others = injuryOthers(entry, injuries.statuses); return <section key={team} aria-label={`${name} injuries`}>
          <h3>{name}</h3>
          {players.length ? <ul>{players.map((player) => <li key={player.id} data-status={player.status ?? undefined}><strong>{player.name}</strong><b>{injuryStatus(player)}</b><span>{injuryDetail(player)}</span></li>)}</ul> : null}
          {others ? <p className={shared.note}>{others}</p> : null}
        </section>; })}
      </div>
      <p className={shared.caption}>{injuries.statuses ? "Doubtful means unlikely to play; questionable means uncertain." : "This is practice so far. Teams name who is out or questionable closer to the game."} Updated {formatCheckedAt(injuries.reportedAt)} from the <a href="https://github.com/nflverse/nflverse-data/releases/tag/injuries">NFL’s official reports, collected by nflverse</a> about once a day.</p>
    </FocusMoment> : null}

    {!over ? ticketMoment : null}

    {snapshot ? <FocusMoment id="standings" label={standings?.division ?? "Standings"}
      heading={!picture ? "Standings are pending." : place === 1 ? <>{picture.atTop > 1 ? "Tied for first" : "First"} <em>in the {picture.division}.</em></> : <>{ORDINAL[place - 1] ?? `No. ${place}`} <em>in the {picture.division}, {halfGames(picture.back)} behind {placeName(picture.leader.team)}.</em></>}>
      {standings ? <div className={styles.standings} data-standings>
        <div className={styles.standingsHead}><h3>{standings.division}</h3><span>Regular season · confirmed finals as of the results check</span></div>
        <div className={styles.standingsScroll}><table>
          <thead><tr><th scope="col">Team</th><th scope="col">Record</th><th scope="col">Division</th><th scope="col"><abbr title="Points for">PF</abbr></th><th scope="col"><abbr title="Points against">PA</abbr></th><th scope="col">Net</th></tr></thead>
          <tbody>{standings.teams.map((row) => {
            const net = row.pointsFor - row.pointsAgainst;
            return <tr key={row.team} className={row.team === "NYJ" ? styles.us : undefined}><th scope="row">{teamIdentity(row.team)?.nickname ?? row.team}</th><td>{recordLabel(row, showTies)}</td><td>{row.divisionWins}–{row.divisionLosses}{showDivisionTies ? `–${row.divisionTies}` : ""}</td><td>{row.pointsFor}</td><td>{row.pointsAgainst}</td><td>{net > 0 ? `+${net}` : net}</td></tr>;
          })}</tbody>
        </table></div>
        <p className={shared.caption}>Ordered by win percentage, then division record, then point differential; the NFL’s full tiebreaking procedure is not applied. Source: the nflverse schedule record.</p>
      </div> : <p className={shared.caption} data-standings-pending>Division standings publish with the next results check.</p>}
    </FocusMoment> : null}

    {race && raceLine && snapshot?.playoffs ? <FocusMoment id="playoffs" label="AFC playoff picture" heading={<>{raceLine.lead} <em>{raceLine.rest}</em></>}>
      <div className={styles.standings} data-playoffs>
        <div className={styles.standingsHead}><h3>AFC</h3><span>Regular season · checked {formatCheckedAt(snapshot.playoffs.checkedAt)}</span></div>
        <div className={styles.standingsScroll}><table>
          <thead><tr><th scope="col">Team</th><th scope="col">Seed</th><th scope="col">Record</th><th scope="col">Left</th></tr></thead>
          <tbody>{playoffTeams.map((row, index) => <tr key={row.team} data-cut={row.seed === null && playoffTeams[index - 1]?.seed !== null || undefined} className={row.team === "NYJ" ? styles.us : undefined}>
            <th scope="row">{teamIdentity(row.team)?.nickname ?? row.team}</th><td>{row.seed ?? "–"}</td><td>{recordLabel(row, raceTies)}</td><td>{row.left}</td></tr>)}</tbody>
        </table></div>
        <p className={shared.caption}>The top seven get in, with the four division winners seeded first. Seeds use the NFL’s tiebreakers; teams below the line are in order of win percentage.{race.counted ? "" : " The Jets’ latest result isn’t counted yet."} Source: <a href="https://github.com/nflverse/nfldata/blob/master/data/standings.csv">nflverse standings</a>.</p>
      </div>
    </FocusMoment> : null}

    {!over ? draftMoment : null}

    {snapshot ? <FocusMoment id="season" label={`${snapshot.season} season`} heading={<>{record(summary.wins, summary.losses, summary.ties)} <em>{played ? `after ${played} game${played === 1 ? "" : "s"}.` : "before the opener."}</em></>}
      actions={<><CalendarSubscribe season={snapshot.season} />{latestDrives ? <Link href={`/games/${encodeURIComponent(latestDrives.id)}#drives`} className={shared.go}>Latest game drives <span aria-hidden="true">→</span></Link> : null}</>}>
      <div id="season-trend" className={styles.trend}><SeasonTrend games={summary.finals} analysisIds={games.filter((game) => !game.dataSuspect && game.swing != null && game.outcome !== "tie").map((game) => game.id)} /></div>
      <details className={shared.unfold}><summary className="disclosure"><span><span className="when-closed">See the full {snapshot.season} schedule</span><span className="when-open">Hide the {snapshot.season} schedule</span> <small>{schedule.length} games</small></span></summary>
        <ol className={styles.schedule}>{schedule.map((game) => <li key={game.id} data-status={game.status === "final" ? game.outcome : "scheduled"}>
          <span>W{game.week}</span><time dateTime={game.date}>{formatDate(game.date)}</time><strong>{game.atHome ? "vs" : "at"} {game.opponentDisplay}</strong>
          <span>{game.status === "final" ? `${game.outcome === "win" ? "W" : game.outcome === "loss" ? "L" : "T"} ${game.jetsScore}–${game.oppScore}` : game.kickoff ? formatCheckedAt(game.kickoff) : "Time TBD"}</span>
          {game.status === "final" && reports.has(game.id) ? <Link href={`/games/${encodeURIComponent(game.id)}`} aria-label={`Week ${game.week} game report`}>Report <span aria-hidden="true">→</span></Link>
            : game.status === "final" && driveReports.has(game.id) ? <Link href={`/games/${encodeURIComponent(game.id)}#drives`} aria-label={`Week ${game.week} drive chart`}>Drives <span aria-hidden="true">→</span></Link> : <span aria-hidden="true" />}
        </li>)}</ol>
      </details>
    </FocusMoment> : null}

    {playOut ? <PlayOut season={playOut.season} rows={playOut.rows} seasons={playOut.seasons} /> : null}

    {analytics ? <FocusMoment id="league" hosts>
      <LeagueContext analytics={analytics} opponent={next?.game.opponent ?? ""} />
    </FocusMoment> : null}

    {over ? ticketMoment : null}
  </FocusShell>;
}
