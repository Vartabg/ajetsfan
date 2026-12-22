import Link from "next/link";
import FocusMoment from "@/components/FocusMoment";
import FocusShell from "@/components/FocusShell";
import LegacyNavigation from "@/components/LegacyNavigation";
import StudyNavigation from "@/components/StudyNavigation";
import shared from "@/components/Focus.module.css";
import { formatDate } from "@/lib/current";
import { driveReadHref } from "@/lib/drive-read-links";
import { GAME_SORTS, findHref, gameFilters, revealsResult, selectGames, type GameSort } from "@/lib/game-finder";
import { pct } from "@/lib/games";
import { loadGameDiscovery } from "@/lib/load-game-discovery";
import { loadPublishedGames } from "@/lib/load-published-pages";
import { loadReplayIds } from "@/lib/load-snaps";
import { pageMetadata } from "@/lib/site";
import { CLEVELAND, snapPath } from "@/lib/snap-explorer";
import { teamName } from "@/lib/teams";
import { focusFonts } from "../focus-fonts";
import styles from "./page.module.css";

export const metadata = pageMetadata({
  path: "/find",
  title: "Find a Jets game — ajetsfan",
  description: "Jets games since 1999. Search by opponent, season or a play you remember, then open the report or replay the game. Rank the biggest comebacks and collapses, or hide the scores.",
});

const PAGE_SIZE = 20;
const resultVerb = { win: "Won", loss: "Lost", tie: "Tied" };
const plural = (count: number) => `${count} ${count === 1 ? "game" : "games"}`;
const RANKED = {
  comebacks: "Jets wins, ordered by their lowest chance to win after halftime.",
  collapses: "Jets losses, ordered by their highest chance to win after halftime.",
};

export default async function FindPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = gameFilters(params);
  const { query, season, opponent, sort, hideScores } = filters;
  const [published, found, replays] = await Promise.all([loadPublishedGames(), loadGameDiscovery(query), loadReplayIds()]);
  const seasons = [...new Set(published.map((game) => String(game.season)))].sort().reverse();
  const opponents = [...new Set(published.map((game) => game.opponentDisplay))].sort((a, b) => teamName(a).localeCompare(teamName(b)));

  const selected = selectGames(found, filters);
  // Without scores the replay is the only destination, so a game still waiting for one has nothing to open.
  const results = hideScores ? selected.filter(({ game }) => replays.has(game.id)) : selected;
  const total = results.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageParam = Array.isArray(params.page) ? params.page[0] : params.page;
  const page = /^[1-9]\d*$/.test(pageParam ?? "") ? Math.min(pages, Number(pageParam)) : 1;
  const start = (page - 1) * PAGE_SIZE;
  const visible = results.slice(start, start + PAGE_SIZE);
  const ranked = sort === "comebacks" || sort === "collapses" ? sort : null;
  const resultsHeading = !total ? "No games match." : ranked ? `${GAME_SORTS[ranked]}.` : `${plural(total)}.`;
  const range = total > PAGE_SIZE ? `Showing ${start + 1}–${start + visible.length} of ${plural(total)}.` : ranked ? `${plural(total)} found.` : null;
  const sorts = (Object.keys(GAME_SORTS) as GameSort[]).filter((key) => !hideScores || !revealsResult(key));

  return <FocusShell page="find" entries={[
    { id: "game-search", title: "Find a game", answer: hideScores ? "Scores hidden" : "Search and sort" },
    { id: "search-results", title: "Results", answer: plural(total) },
    { id: "studies", title: "Start from a play", answer: "Studies" },
  ]} checkedAt={null} className={focusFonts}>
    <LegacyNavigation />
    <FocusMoment id="game-search" first heading="Find a game."
      actions={<>
        {hideScores ? <Link prefetch={false} className={shared.go} href={findHref({ ...filters, hideScores: false })}>Show the scores</Link> : <>
          <Link prefetch={false} className={shared.go} href={findHref({ sort: "comebacks" })}>Biggest comebacks</Link>
          <Link prefetch={false} className={shared.go} href={findHref({ sort: "collapses" })}>Biggest collapses</Link>
          <Link prefetch={false} className={shared.go} href={findHref({ query, season, opponent, hideScores: true })}>Replays, scores hidden</Link>
        </>}
      </>}>
      <p className={shared.caption}>{hideScores ? "Scores are hidden. Pick a game and follow it from the first recorded play."
        : <>Jets games{seasons.length ? <> since {seasons.at(-1)}</> : null}. Search by opponent, season or a play you remember.</>}</p>
      {/* The controls hold their own values, so a link to another selection starts them afresh. */}
      <form key={findHref(filters)} action="/find" method="get" role="search" aria-label="Game search" className={styles.search}>
        <div className={styles.query}>
          <label htmlFor="game-search-query">Search games</label>
          <input id="game-search-query" type="search" name="q" defaultValue={query} maxLength={120} placeholder="Try 2022 Browns" />
        </div>
        <div className={styles.filters}>
          <div><label htmlFor="game-season">Season</label><select id="game-season" name="season" defaultValue={season}>
            <option value="">All seasons</option>
            {season && !seasons.includes(season) ? <option value={season}>{season}</option> : null}
            {seasons.map((year) => <option key={year} value={year}>{year}</option>)}
          </select></div>
          <div><label htmlFor="game-opponent">Opponent</label><select id="game-opponent" name="opponent" defaultValue={opponent}>
            <option value="">All opponents</option>
            {opponent && !opponents.includes(opponent) ? <option value={opponent}>Unknown opponent</option> : null}
            {opponents.map((code) => <option key={code} value={code}>{teamName(code)}</option>)}
          </select></div>
          <div><label htmlFor="game-sort">Sort by</label><select id="game-sort" name="sort" defaultValue={sort}>
            {sorts.map((key) => <option key={key} value={key}>{GAME_SORTS[key]}</option>)}
          </select></div>
        </div>
        <div className={styles.submit}>
          <button className={shared.button} type="submit">Show games</button>
          <label className={styles.check}><input type="checkbox" name="scores" value="hide" defaultChecked={hideScores} /> Hide scores</label>
        </div>
      </form>
    </FocusMoment>

    <FocusMoment id="search-results" heading={resultsHeading}>
      {total ? <>
        <p className={shared.caption}>{ranked ? <>{RANKED[ranked]} The chance is a model estimate; <Link href="/how-made">how it works</Link>.</> : <>{GAME_SORTS[sort]}.</>} {range}</p>
        <ol className={styles.results} start={start + 1} role="list" aria-label="Matching games">
          {visible.map(({ game, material }) => {
            const heading = `Jets ${game.atHome ? "vs" : "at"} ${teamName(game.opponentDisplay)}`;
            const date = formatDate(game.date);
            const about = <span className="sr-only"> for {heading} on {date}</span>;
            return <li key={game.id}>
              <h3>{heading}</h3>
              <p className={styles.resultLine}>
                <time dateTime={game.date}>{date}</time><span aria-hidden="true">·</span><span>{game.seasonType === "POST" ? "Playoffs" : `Week ${game.week}`}</span>
                {hideScores ? null : <><span aria-hidden="true">·</span><strong>{resultVerb[game.outcome]} {game.jetsScore}–{game.oppScore}</strong></>}
              </p>
              {ranked && "swing" in game ? <p className={styles.resultLine}><span><strong>{pct(game.swing)}</strong> at their {ranked === "comebacks" ? "lowest" : "highest"}</span></p> : null}
              <div className={styles.links}>
                {hideScores ? null : <Link href={`/games/${game.id}`} prefetch={false} className={shared.go}>Game report{about}</Link>}
                {replays.has(game.id) ? <>
                  <Link prefetch={false} className={shared.go} href={"/replay/" + game.id}>Replay this game{about}</Link>
                  <Link prefetch={false} className={shared.go} href={snapPath(game.id, "start")}>Play by play{about}</Link>
                </> : null}
                {hideScores ? null : material.map(({ href, label }) => <Link key={href} href={href} prefetch={false} className={shared.go}>{label}{about}</Link>)}
              </div>
            </li>;
          })}
        </ol>
        {pages > 1 ? <nav aria-label="Search results pages" className={styles.links}>
          {page > 1 ? <Link className={shared.go} prefetch={false} href={`${findHref(filters, page - 1)}#search-results`}><span aria-hidden="true">←</span> Previous page</Link> : null}
          {page < pages ? <Link className={shared.go} prefetch={false} href={`${findHref(filters, page + 1)}#search-results`}>Next page <span aria-hidden="true">→</span></Link> : null}
        </nav> : null}
      </> : <p className={shared.caption}>Try a different opponent or season, or search with fewer words.</p>}
    </FocusMoment>

    <FocusMoment id="studies" heading="Start from a play.">
      <p className={shared.caption}>Compare one situation across many games, or make the call before the reveal.</p>
      <div>
        <StudyNavigation className={styles.studies} />
        <div className={styles.studies}>
          <Link prefetch={false} href="/plays">Two-minute comebacks</Link>
          <Link prefetch={false} href={driveReadHref(CLEVELAND, { series: "cleveland-15" })}>Read three downs at Cleveland’s 15</Link>
        </div>
      </div>
    </FocusMoment>
  </FocusShell>;
}
