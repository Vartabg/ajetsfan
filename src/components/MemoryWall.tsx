import Link from "next/link";
import { selectFanMemories } from "@/lib/fan-memories";
import type { Game } from "@/lib/games";
import styles from "./MemoryWall.module.css";

/** Each game's report carries the sourced account and the model estimates behind its line here. */
export default function MemoryWall({ games }: { games: Game[] }) {
  const cases = selectFanMemories(games);
  if (!cases.length) return null;
  return <section id="remembered-cases" className={styles.wall} aria-labelledby="remembered-cases-heading">
    <header className={styles.heading}>
      <div><p className={styles.kicker}>The memory ledger <span>Selected archive cases</span></p><h2 id="remembered-cases-heading">Selected games.</h2></div>
      <p className={styles.note}>Final scores, sourced game accounts and model estimates. These selections sit outside the probability rankings.</p>
    </header>
    <ol className={styles.clippings}>{cases.map(({ memory, game, href }) => <li key={game.id}>
      <a href={href} aria-label={`Open the ${memory.title} case`}>
        <time dateTime={game.date}>{game.date.slice(0, 4)}</time><strong>{memory.title}</strong><span className={styles.clippingScore}>NYJ {game.jetsScore} <span aria-hidden="true">—</span> {game.opponentDisplay} {game.oppScore}{game.wentToOt ? " / OT" : ""}</span><span aria-hidden="true" className={styles.arrow}>↗</span>
      </a>
    </li>)}</ol>
    <Link className={styles.ledgerLink} href="/stories">Two comebacks, told visually <span aria-hidden="true">↗</span></Link>
  </section>;
}
