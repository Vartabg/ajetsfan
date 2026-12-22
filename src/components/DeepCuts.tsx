import { Suspense } from "react";
import FocusMoment from "./FocusMoment";
import DeepCutComparison, { DeepCutPaths } from "./DeepCutComparison";
import Link from "./IntentLink";
import { formatDate } from "@/lib/current";
import type { Discoveries } from "@/lib/discoveries";
import { gameHref } from "@/lib/explorer";
import { placeName } from "@/lib/focus";
import { findHref } from "@/lib/game-finder";
import { pct, type Game } from "@/lib/games";
import type { CurvePoint } from "@/lib/load-games";
import shared from "./Focus.module.css";
import styles from "./DeepCuts.module.css";

export const gameLabel = (game: Game) => `${game.season} ${game.atHome ? "vs" : "at"} ${placeName(game.opponentDisplay)}`;
const signed = (wpa: number) => `${wpa > 0 ? "+" : ""}${(wpa * 100).toFixed(1)}`;
const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Cases({ games, kind }: { games: Game[]; kind: "wins" | "losses" | "plays" }) {
  return <ul className={styles.cases}>{games.map((game) => <li key={game.id}>
    <Link className={styles.case} href={gameHref(game.id)}>
      <b>{gameLabel(game)}</b><small>{formatDate(game.date)} · Jets {game.jetsScore}–{game.oppScore}</small>
      <span>{kind === "wins" ? pct(game.troughH2Wp, 2) : kind === "losses" ? pct(game.peakH2Wp, 2) : `${signed(game.keyPlay.wpa!)} pp`}</span>
    </Link>
  </li>)}</ul>;
}

/** The index entries for the moments below, in the same order. */
export function deepCutEntries({ belowOnePercent, aboveNinetyFivePercent, sameScore, biggestKeyPlays }: Discoveries) {
  return [
    ...(belowOnePercent.length || aboveNinetyFivePercent.length ? [{ id: "one-percent", title: "Comebacks and collapses", answer: `${counted(belowOnePercent.length, "win", "wins")}, ${counted(aboveNinetyFivePercent.length, "loss", "losses")}` }] : []),
    ...(sameScore ? [{ id: "same-score", title: "Same score", answer: `Two ${sameScore.jetsScore}–${sameScore.oppScore} wins` }] : []),
    ...(biggestKeyPlays.length ? [{ id: "one-play", title: "One play", answer: `${signed(biggestKeyPlays[0].keyPlay.wpa!)} points` }] : []),
  ];
}

/** Findings calculated from every published game, mounted on History. Each one links to the games behind it. */
export default function DeepCuts({ discoveries, paths }: { discoveries: Discoveries; paths: { id: string; label: string; points: CurvePoint[] }[] }) {
  const { scope, sameScore, belowOnePercent, aboveNinetyFivePercent, biggestKeyPlays } = discoveries;
  const strongest = biggestKeyPlays[0];
  return <>
    {belowOnePercent.length || aboveNinetyFivePercent.length ? <FocusMoment id="one-percent" label="Comebacks and collapses"
      heading={<>{counted(belowOnePercent.length, "win", "wins")} from below 1%. <em>{counted(aboveNinetyFivePercent.length, "loss", "losses")} from above 95%.</em></>}
      actions={<>
        <Link className={shared.go} href={findHref({ sort: "comebacks" })}>Every comeback, ranked</Link>
        <Link className={shared.go} href={findHref({ sort: "collapses" })}>Every collapse, ranked</Link>
        <Link className={shared.go} href="/plays">Two-minute comebacks</Link>
      </>}>
      <div className={shared.shape}>
        {belowOnePercent.length ? <section aria-labelledby="comebacks-heading"><h3 id="comebacks-heading" className={styles.group}>Lowest chance in a win</h3><Cases games={belowOnePercent.slice(0, 6)} kind="wins" /></section> : null}
        {aboveNinetyFivePercent.length ? <section id="ninety-five" aria-labelledby="collapses-heading"><h3 id="collapses-heading" className={styles.group}>Highest chance in a loss</h3><Cases games={aboveNinetyFivePercent.slice(0, 6)} kind="losses" /></section> : null}
        <p id="evidence" className={styles.note}>Second-half Jets win chance before a play, a model estimate, in {scope.games} published games from {scope.firstSeason} to {scope.lastSeason}. Playoffs and overtime count. <Link href="/how-made#discovery-methods">How these are calculated</Link>.</p>
      </div>
    </FocusMoment> : null}
    {sameScore ? <FocusMoment id="same-score" label="What the final score hides" heading={<>Two {sameScore.jetsScore}–{sameScore.oppScore} wins. <em>Two different stories.</em></>}>
      <figure className={shared.shape}>
        <div className={styles.pair}>{[sameScore.low, sameScore.high].map((game) => <div key={game.id} className={styles.pairRow}>
          <Link href={gameHref(game.id)}>{gameLabel(game)} →</Link><time dateTime={game.date}>{formatDate(game.date)}</time>
          <strong className={styles.number}>{pct(game.troughH2Wp)}</strong>
          <div className={styles.track} aria-hidden="true"><span style={{ width: `${game.troughH2Wp! * 100}%` }} /></div>
        </div>)}</div>
        <figcaption>Each bar is that win’s lowest second-half Jets win chance. No other two wins by the same score are further apart.</figcaption>
      </figure>
      <Suspense fallback={<details className={shared.unfold}><summary>Compare their play-by-play paths</summary><p className={styles.note}>Both paths use the same win-chance scale. Open either game above to inspect its plays.</p><DeepCutPaths games={paths} /></details>}>
        <DeepCutComparison games={paths} />
      </Suspense>
    </FocusMoment> : null}
    {strongest ? <FocusMoment id="one-play" label="One play" heading={<>One play shifted it <em>{Math.abs(strongest.keyPlay.wpa! * 100).toFixed(1)} points.</em></>}
      actions={<Link className={shared.go} href={gameHref(strongest.id)}>Open the play’s game →</Link>}>
      <div className={shared.shape}>
        <p className={styles.swing}>{signed(strongest.keyPlay.wpa!)}</p>
        <p className={shared.caption}>Percentage points of Jets win chance on one play in {gameLabel(strongest)}. Final: Jets {strongest.jetsScore}–{strongest.oppScore}. It is the largest change among each game’s key second-half play.</p>
        <blockquote className={styles.excerpt}>{strongest.keyPlay.desc}</blockquote>
      </div>
      <details className={shared.unfold}><summary>Compare the ten largest changes</summary><Cases games={biggestKeyPlays.slice(0, 10)} kind="plays" /></details>
    </FocusMoment> : null}
  </>;
}
