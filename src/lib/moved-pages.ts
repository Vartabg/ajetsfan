import { findHref, gameFilters, type GameSort } from "./game-finder";

const GAME_ID = /^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/;
const ARCHIVE_SORTS: Record<string, GameSort> = { recent: "newest", oldest: "oldest" };
const values = (params: URLSearchParams) => ({
  q: params.get("q") ?? undefined, season: params.get("season") ?? undefined, opponent: params.get("opponent") ?? undefined,
});

/** The Game archive: a shared case opens its report at the interactive chart, and a ranking keeps its filters. */
export function movedArchive(params: URLSearchParams): string {
  const game = params.get("game") ?? "", board = params.get("board");
  if (GAME_ID.test(game)) return `/games/${game}#game-case-heading`;
  const ranking: GameSort = board === "miracle" ? "comebacks" : board === "heartbreak" ? "collapses" : "newest";
  const sort = params.get("sort") ?? "";
  return findHref({ ...gameFilters(values(params)), sort: Object.hasOwn(ARCHIVE_SORTS, sort) ? ARCHIVE_SORTS[sort] : ranking });
}

/** The replay list never showed results, so its links open the finder with scores hidden. */
export const movedReplays = (params: URLSearchParams) => findHref({ ...gameFilters(values(params)), hideScores: true });

/** Deep cuts moved to History whole. The comparison's saved position comes along. */
export function movedDiscoveries(params: URLSearchParams): string {
  const progress = params.get("progress") ?? "";
  return "/history" + (/^\d{1,3}$/.test(progress) ? `?progress=${progress}` : "");
}

/** A relative address keeps the reader on the host they used. Browsers carry a section link across unless the new address names its own. */
export const moved = (location: string) => new Response(null, { status: 308, headers: { Location: location, "Cache-Control": "public, max-age=3600" } });
