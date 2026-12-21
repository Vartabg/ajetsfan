import type { MouseEvent } from "react";
import type { SituationRules } from "@/lib/snap-explorer";
import styles from "./DiagramLinks.module.css";

type DiagramProps = {
  chalk: boolean;
  fieldHref: string;
  chalkHref: string;
  onChoose?: (event: MouseEvent<HTMLAnchorElement>, chalk: boolean) => void;
};

export function DiagramLinks({ chalk, fieldHref, chalkHref, onChoose }: DiagramProps) {
  return <nav className={styles.views} aria-label="Play diagram">
    <a href={fieldHref} aria-current={!chalk || undefined} onClick={onChoose && (e => onChoose(e, false))}>Field position</a>
    <a href={chalkHref} aria-current={chalk || undefined} onClick={onChoose && (e => onChoose(e, true))}>Xs &amp; Os</a>
  </nav>;
}

/** Switch the diagram without exposing every comparison state as a pair of links. */
export function ComparisonDiagram({ path, chalk, rules, outcome, page }: {
  path: string; chalk: boolean; rules: SituationRules; outcome?: "all" | "wins" | "losses" | "ties"; page?: number;
}) {
  return <form action={path + "#evidence"} method="get" className={styles.views} aria-label="Play diagram">
    <input type="hidden" name="compare" value="1" />
    {Object.entries(rules).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    {outcome && outcome !== "all" && <input type="hidden" name="outcome" value={outcome} />}
    {page !== undefined && page > 1 && <input type="hidden" name="p" value={page} />}
    <button type="submit" aria-current={!chalk || undefined}>Field position</button>
    <button type="submit" name="view" value="chalk" aria-current={chalk || undefined}>Xs &amp; Os</button>
  </form>;
}
