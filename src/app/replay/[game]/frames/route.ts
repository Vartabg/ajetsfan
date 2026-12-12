import { framesVersion, historicalGame } from "@/lib/archive";
import { loadChartedSnapGame } from "@/lib/load-snaps";

export async function GET(request: Request, { params }: { params: Promise<{ game: string }> }) {
  const game = await loadChartedSnapGame((await params).game);
  const headers = { "Cache-Control": "no-store" };
  if (!game?.plays.length) return Response.json({ error: "Replay unavailable" }, { status: 404, headers });
  if (historicalGame(game.id)) {
    const { search } = new URL(request.url);
    if (!search) headers["Cache-Control"] = "public, max-age=300, s-maxage=86400";
    else if (search === "?v=" + framesVersion(game)) headers["Cache-Control"] = "public, max-age=31536000, immutable, s-maxage=31536000";
  }
  return Response.json(game, { headers });
}
