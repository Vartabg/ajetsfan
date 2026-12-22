import type { NextRequest } from "next/server";
import { moved, movedDiscoveries } from "@/lib/moved-pages";

export function GET(request: NextRequest) {
  return moved(movedDiscoveries(request.nextUrl.searchParams));
}
