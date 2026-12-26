"use client";

import Link from "./IntentLink";
import FocusMoment from "./FocusMoment";
import { leadPlace } from "@/lib/focus";
import { etDay, noon, on } from "@/lib/focus-format";
import { useMinuteClock } from "@/lib/use-minute-clock";
import styles from "./Focus.module.css";

export type FocusNextGame = { id?: string; week: number; postseason: boolean; place: string; home: boolean; date: string; kickoff: string | null; overdue: boolean; /** Both teams' injury reports in a few sentences, the Jets first. */ injuries?: string; /** "on CBS in the New York area" */ tv?: string };

/** The next game as the week it falls in: today is marked once the browser knows the date. */
export default function FocusNext({ id = "next", first = false, next, initialTime = 0, matchup, go }: {
  id?: string; first?: boolean; next: FocusNextGame; initialTime?: number; matchup?: { href: string; label: string } | null; go: { href: string; label: string };
}) {
  const now = useMinuteClock() || initialTime;
  const kickoff = next.kickoff ?? `${next.date}T17:00:00Z`;
  const gameDay = etDay(kickoff);
  const today = now ? etDay(now) : null;
  const passed = next.overdue || (next.kickoff ? now >= Date.parse(next.kickoff) : today !== null && today > next.date);
  const action = matchup && !passed ? matchup : go;
  const days = today ? Math.round((noon(gameDay) - noon(today)) / 86_400_000) : null;
  const when = days === null ? on(kickoff, { weekday: "long", month: "short", day: "numeric" }) : days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
  const strip = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(noon(gameDay) - (6 - index) * 86_400_000).toISOString().slice(0, 10);
    return { key: day, letter: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "narrow" }).format(new Date(noon(day))), game: index === 6, today: day === today, past: today !== null && day < today };
  });
  return <FocusMoment id={id} first={first}
    label={`Next game · ${next.postseason ? "Playoffs" : `Week ${next.week}`}`}
    heading={<>{next.home ? leadPlace(next.place) : `At ${next.place}`}, {on(kickoff, { weekday: "long" })} <em>{next.kickoff ? `${on(kickoff, { hour: "numeric", minute: "2-digit" })} ET` : on(kickoff, { month: "short", day: "numeric" })}</em></>}
    actions={<Link href={action.href} className={styles.go}>{action.label} <span aria-hidden="true">→</span></Link>}>
    <figure className={styles.shape}>
      <div className={styles.week} role="img" aria-label={`The week before the game. Game day is ${on(kickoff, { weekday: "long", month: "long", day: "numeric" })}.`}>
        {strip.map((day) => <span key={day.key} className={`${styles.day} ${day.game ? styles.gameDay : ""} ${day.today ? styles.today : ""} ${day.past ? styles.past : ""}`}><i />{day.letter}</span>)}
      </div>
      <figcaption>{passed ? "Kickoff has passed. The final score appears here once it is recorded." : `${when}, ${next.home ? "at home" : "on the road"}${next.tv ? `, ${next.tv}` : ""}. The filled circle is game day.${next.injuries ? ` ${next.injuries}` : ""}`}</figcaption>
    </figure>
  </FocusMoment>;
}
