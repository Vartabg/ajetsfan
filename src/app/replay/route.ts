import type { NextRequest } from "next/server";
import { moved, movedReplays } from "@/lib/moved-pages";

export function GET(request: NextRequest) {
  return moved(movedReplays(request.nextUrl.searchParams));
}
