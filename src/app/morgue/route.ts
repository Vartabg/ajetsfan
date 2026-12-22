import type { NextRequest } from "next/server";
import { moved, movedArchive } from "@/lib/moved-pages";

export function GET(request: NextRequest) {
  return moved(movedArchive(request.nextUrl.searchParams));
}
