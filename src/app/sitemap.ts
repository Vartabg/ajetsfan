import type { MetadataRoute } from "next";
import { replayHref } from "@/lib/game-replay";
import { legends } from "@/lib/legends";
import { loadPlayerEdition, loadPublishedGames } from "@/lib/load-published-pages";
import { loadSeasonArchive } from "@/lib/load-season-archive";
import { loadReplayIds } from "@/lib/load-snaps";
import { siteOrigin } from "@/lib/site";
import { STATIC_SITEMAP_PATHS } from "@/lib/sitemap-paths";

// A new final, its replay and roster moves publish between deployments. List them within the hour.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  if (!origin) return [];
  const [games, { players }, seasons, replays] = await Promise.all([
    loadPublishedGames(), loadPlayerEdition(), loadSeasonArchive({ liveMedia: false }), loadReplayIds()]);
  const paths = [...STATIC_SITEMAP_PATHS, ...legends.map((person) => `/legends/${person.slug}`),
    ...seasons.map((season) => `/seasons/${season.year}`),
    ...seasons.map((season) => `/seasons/${season.year}/guide`),
    ...games.map((game) => `/games/${encodeURIComponent(game.id)}`),
    ...games.filter((game) => replays.has(game.id)).map((game) => replayHref(game.id)),
    ...players.map((player) => `/players/${encodeURIComponent(player.id)}`),
  ];
  // Check times are not content modification times; omit lastmod rather than invent it.
  return paths.map((path) => ({ url: new URL(path, origin).href }));
}
