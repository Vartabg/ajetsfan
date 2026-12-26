export type HomeMomentId = "live" | "last" | "next" | "season" | "division" | "playoffs" | "draft" | "leaders" | "headlines" | "media";

/** How long the final game keeps the front page once the season is over. */
const FINALE_DAYS = 7;

/**
 * The front page in reading order. In season the latest game leads. Once the season is over the finale leads for a week,
 * then the draft does; after the draft begins its moment is gone and team news leads.
 */
export function homeOrder({ available, live, over, lastDate, checkedAt }: {
  available: ReadonlySet<HomeMomentId>; live: "lead" | "postgame" | null; over: boolean; lastDate: string | null; checkedAt: string | null;
}): HomeMomentId[] {
  const finaleAged = over && lastDate !== null && checkedAt !== null
    && Date.parse(checkedAt.slice(0, 10)) - Date.parse(lastDate) > FINALE_DAYS * 86_400_000;
  const game: HomeMomentId[] = live === "lead" ? ["live", "last"] : live === "postgame" ? ["last", "live"] : ["last"];
  const order: HomeMomentId[] = !over ? [...game, "next", "season", "division", "playoffs", "draft", "leaders", "headlines", "media"]
    : finaleAged ? ["draft", "headlines", ...game, "season", "division", "playoffs", "leaders", "media"]
    : [...game, "draft", "headlines", "season", "division", "playoffs", "leaders", "media"];
  return order.filter((id) => available.has(id));
}
