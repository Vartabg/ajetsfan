import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { TradeLedger } from "./draft-trades";
import { heldFirsts } from "./draft-picks";

export async function loadTradeLedger(): Promise<TradeLedger | null> {
  try {
    const raw = await readFile(path.join(process.cwd(), "public", "data", "draft-trades.json"), "utf8");
    const ledger = JSON.parse(raw) as TradeLedger;
    if (ledger.schemaVersion !== 1 || !Array.isArray(ledger.trades) || !ledger.trades.length) throw new Error("Unsupported trade ledger");
    return ledger;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const held = new Map<number, Promise<string[][] | null>>();
/** The ledger only changes with a deployment, so each server works this out once. A missing ledger hides the picks. */
export function loadHeldFirsts(season: number): Promise<string[][] | null> {
  if (!held.has(season)) held.set(season, loadTradeLedger().then((ledger) => heldFirsts(ledger, season)).catch(() => null));
  return held.get(season)!;
}
