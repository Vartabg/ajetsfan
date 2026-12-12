import { notFound } from "next/navigation";
import { historicalGame } from "@/lib/archive";
import Reader from "../../page";

export { generateMetadata } from "../../page";

// Generate only the records readers actually open.
export function generateStaticParams() { return []; }

type Params = { game: string; edition: string };

export default async function RecordedPage({ params }: { params: Promise<Params> }) {
  const { game, edition } = await params;
  if (edition !== process.env.ARCHIVE_EDITION || !historicalGame(game)) notFound();
  return <Reader params={params} searchParams={Promise.resolve({})} />;
}
