import "server-only";
import { createHash } from "node:crypto";
import type { SnapGame } from "./snap-types";

/** The build and the server must agree on the first season that can still change. */
export function historicalGame(id: string) {
  const year = Number(id.slice(0, 4));
  return year >= 1999 && year < Number(process.env.ARCHIVE_SEASON)
    && /^\d{4}_\d{2}_(?:NYJ_[A-Z]{2,3}|[A-Z]{2,3}_NYJ)$/.test(id);
}

export function framesVersion(game: SnapGame) {
  return createHash("sha256").update(JSON.stringify(game)).digest("hex").slice(0, 24);
}
