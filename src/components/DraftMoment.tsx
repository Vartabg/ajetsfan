import Link from "./IntentLink";
import FocusMoment from "./FocusMoment";
import { draftLabel, draftLine, pickNumber, pickOwner, type DraftView } from "@/lib/draft-picks";
import shared from "./Focus.module.css";
import styles from "./DraftMoment.module.css";

export function DraftPicks({ view }: { view: DraftView }) {
  return <ul className={styles.picks}>{view.picks.map((pick) => <li key={pick.team}><b>{pickNumber(pick)}</b><span>{pickOwner(pick)}</span>{pick.record}</li>)}</ul>;
}

/** The Jets' first-round picks in today's order. */
export default function DraftMoment({ view, first }: { view: DraftView; first: boolean }) {
  const line = draftLine(view);
  return <FocusMoment id="draft" first={first} label={draftLabel(view)} heading={<>{line.lead} <em>{line.rest}</em></>}
    actions={<Link href="/game-day#draft" className={shared.go}>Full draft order <span aria-hidden="true">→</span></Link>}>
    <figure className={shared.shape}>
      <DraftPicks view={view} />
      <figcaption>{view.final ? "Set by the final regular-season records." : "Where each pick would fall if the season ended today."}{view.counted ? "" : " The Jets’ latest result isn’t counted yet."}</figcaption>
    </figure>
  </FocusMoment>;
}
