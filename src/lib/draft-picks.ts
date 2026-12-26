import { completedGames, recordLabel, type CurrentSnapshot } from "./current";
import type { TradeLedger } from "./draft-trades";
import { placeName } from "./focus";
import { dayOf } from "./focus-format";
import { teamIdentity } from "./teams";

/**
 * Which first-round pick each trade carries. The trade record names only the club that sent it, and that club may hold
 * more than one, so every deal is checked against the reported terms here. Two clubs mean the Jets get the better pick.
 */
export const FIRST_ROUND_TERMS: Record<string, { from: [string] | [string, string]; source: string }> = {
  // Sauce Gardner to Indianapolis, November 4, 2025.
  "2035": { from: ["IND"], source: "https://www.nfl.com/news/2027-nfl-draft-order-biggest-needs-for-every-team" },
  // Quinnen Williams to Dallas, November 4, 2025. Dallas also owns Green Bay's pick from the Micah Parsons trade.
  "2037": { from: ["DAL", "GB"], source: "https://www.nbcsports.com/nfl/profootballtalk/rumor-mill/news/jets-will-receive-the-higher-of-the-cowboys-first-round-picks-in-2027" },
};

/** The first day of each announced draft. */
export const DRAFT_STARTS: Record<number, { date: string; source: string }> = {
  2027: { date: "2027-04-29", source: "https://www.nfl.com/news/nfl-announces-dates-for-2027-draft-in-washington-d-c" },
};

/** Clubs whose first-round pick the Jets hold in a draft, or null when a deal has not been checked. */
export function heldFirsts(ledger: Pick<TradeLedger, "trades"> | null, season: number): string[][] | null {
  if (!ledger) return null;
  const firsts = (assets: TradeLedger["trades"][number]["gave"]) => assets.filter((asset) => asset.kind === "pick" && asset.season === season && asset.round === 1);
  const held = [["NYJ"]];
  for (const trade of ledger.trades) {
    const received = firsts(trade.received);
    // A pick the Jets sent away could be any they hold, and a condition may still change what they get.
    if (firsts(trade.gave).length || received.length > 1 || received.some((asset) => asset.kind === "pick" && asset.conditional)) return null;
    if (!received.length) continue;
    const terms = FIRST_ROUND_TERMS[trade.id];
    if (!terms) return null;
    held.push([...terms.from]);
  }
  return held;
}

const COUNT = ["No", "One", "Two", "Three", "Four", "Five"];

/** `sender` traded the pick and `team` earned it. `other` is the second club when the Jets get the better of two. */
export type DraftPick = { pick: number | null; through: number | null; team: string; sender: string; other: string | null; record: string | null };
export type DraftView = { season: number; final: boolean; counted: boolean; picks: DraftPick[] };

/** The Jets' first-round picks in today's order. Null once the draft begins (or is near, before its date is announced), when the order is old, or when no pick is placed. */
export function draftView(snapshot: CurrentSnapshot | null, held: string[][] | null): DraftView | null {
  const order = snapshot?.draft;
  if (!snapshot || !order || !held || Date.parse(snapshot.checkedAt) - Date.parse(order.checkedAt) > 2 * 86_400_000
    || snapshot.checkedAt >= (DRAFT_STARTS[order.season]?.date ?? `${order.season}-04-20`)) return null;
  const picks = held.map((clubs): DraftPick => {
    const placed = order.teams.filter((row) => clubs.includes(row.team)).sort((a, b) => a.pick - b.pick || a.through - b.through)[0];
    const team = placed?.team ?? clubs[0];
    return { pick: placed?.pick ?? null, through: placed?.through ?? null, team, sender: clubs[0], other: clubs.find((club) => club !== team) ?? null, record: placed ? recordLabel(placed) : null };
  }).sort((a, b) => (a.pick ?? 99) - (b.pick ?? 99) || (a.through ?? 99) - (b.through ?? 99));
  if (picks[0].pick === null) return null;
  const self = order.teams.find((row) => row.team === "NYJ");
  const finals = completedGames(snapshot).filter((game) => game.season === snapshot.season && game.seasonType === "REG").length;
  return { season: order.season, final: order.final, counted: !self || self.wins + self.losses + self.ties === finals, picks };
}

/** "No. 4", "No. 13 or 14", or "No. 19 or later" for a club bound for the playoffs. */
export const pickNumber = ({ pick, through }: Pick<DraftPick, "pick" | "through">): string =>
  pick === null ? "No. 19 or later" : through !== null && through > pick ? `No. ${pick}${through === pick + 1 ? " or " : "–"}${through}` : `No. ${pick}`;

export function draftLine({ season, final, picks }: DraftView): { lead: string; rest: string; answer: string } {
  const best = pickNumber(picks[0]);
  if (picks.length === 1) return { lead: `The ${best} pick`, rest: final ? `in the ${season} draft.` : "if the season ended today.", answer: best };
  return { lead: `${COUNT[picks.length] ?? picks.length} first-round picks,`, rest: `the best at ${best}.`, answer: `${picks.length} firsts, best ${best}` };
}

/** The draft by name, with its first day once the order is set and the draft is the next thing on the calendar. */
export function draftLabel({ season, final }: Pick<DraftView, "season" | "final">): string {
  const starts = final ? DRAFT_STARTS[season]?.date : undefined;
  return `${season} NFL draft${starts ? ` · Starts ${dayOf(starts)}` : ""}`;
}

/** Whose pick it is, in the words a sentence would use. */
export const pickOwner = ({ team, sender }: Pick<DraftPick, "team" | "sender">): string =>
  team === "NYJ" ? "Their own" : `From ${placeName(sender)}${team === sender ? "" : `, ${placeName(team)}’s pick`}`;

/** Explains a trade that gives the Jets the better of two picks. */
export function betterOfNote(picks: DraftPick[]): string {
  const clubs = (code: string) => { const name = teamIdentity(code)?.nickname ?? placeName(code); return `the ${name}${name.endsWith("s") ? "’" : "’s"}`; };
  return picks.filter((pick) => pick.other).map((pick) => ` ${placeName(pick.sender)} sends the better of two picks, ${clubs(pick.team)} or ${clubs(pick.other!)}.`).join("");
}
