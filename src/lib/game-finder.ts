import type { GameDiscoveryResult } from "./game-discovery";
import { rank } from "./games";

export const GAME_SORTS = {
  newest: "Newest first", oldest: "Oldest first", comebacks: "Biggest comebacks", collapses: "Biggest collapses",
} as const;
export type GameSort = keyof typeof GAME_SORTS;
export type GameFilters = { query: string; season: string; opponent: string; sort: GameSort; hideScores: boolean };
type SearchValues = Record<string, string | string[] | undefined>;

const MAX_QUERY_LENGTH = 120;
const first = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value) ?? "";

/** Both rankings give the result away: one lists wins, the other losses. */
export const revealsResult = (sort: GameSort) => sort === "comebacks" || sort === "collapses";

export function gameFilters(params: SearchValues): GameFilters {
  const season = first(params.season), opponent = first(params.opponent).toUpperCase(), sort = first(params.sort);
  const hideScores = first(params.scores) === "hide";
  const known = Object.hasOwn(GAME_SORTS, sort) ? sort as GameSort : "newest";
  return {
    query: first(params.q).slice(0, MAX_QUERY_LENGTH).trim(),
    season: /^\d{4}$/.test(season) ? season : "",
    opponent: /^[A-Z]{2,3}$/.test(opponent) && opponent !== "ALL" ? opponent : "",
    sort: hideScores && revealsResult(known) ? "newest" : known,
    hideScores,
  };
}

/** A shareable address that names only what differs from the full list. */
export function findHref({ query, season, opponent, sort, hideScores }: Partial<GameFilters> = {}, page = 1): string {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (season) params.set("season", season);
  if (opponent) params.set("opponent", opponent);
  if (sort && sort !== "newest") params.set("sort", sort);
  if (hideScores) params.set("scores", "hide");
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return "/find" + (search ? `?${search}` : "");
}

/** Narrow and order search results, which arrive newest first. A ranking needs a win-chance estimate, so games still awaiting analysis stay out of it. */
export function selectGames(found: GameDiscoveryResult[], { season, opponent, sort }: Pick<GameFilters, "season" | "opponent" | "sort">): GameDiscoveryResult[] {
  const matches = found.filter(({ game }) => (!season || String(game.season) === season) && (!opponent || game.opponentDisplay === opponent));
  if (sort === "oldest") return matches.toReversed();
  if (!revealsResult(sort)) return matches;
  const results = new Map(matches.map((result) => [result.game.id, result]));
  const analyzed = matches.flatMap(({ game }) => "swing" in game ? [game] : []);
  return rank(analyzed, sort === "comebacks" ? "miracle" : "heartbreak").map((game) => results.get(game.id)!);
}
