import { notFound } from "next/navigation";
import { historicalGame } from "@/lib/archive";
import { loadChartedSnapGame } from "@/lib/load-snaps";
import Reader from "../../page";

export { generateMetadata } from "../../page";

// Generate only the records readers actually open.
export function generateStaticParams() { return []; }

type Params = { game: string; play: string; edition: string };

export default async function RecordedPage({ params }: { params: Promise<Params> }) {
  const { game, play, edition } = await params;
  if (edition !== process.env.ARCHIVE_EDITION || !historicalGame(game) || !/^[1-9]\d{0,8}$/.test(play)) notFound();
  // Never cache a live provider fallback for a game outside the published archive.
  if (!await loadChartedSnapGame(game)) notFound();
  return <Reader params={params} searchParams={Promise.resolve({})} />;
}
