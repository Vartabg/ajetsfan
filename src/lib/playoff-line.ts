import type { PlayoffRace } from "./focus";
import { halfGames } from "./focus-format";

const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** The playoff race in one sentence. "Out" needs proof; a team that is only behind is never called out. */
export function playoffLine({ seed, eliminated, back, left, over }: Pick<PlayoffRace, "seed" | "eliminated" | "back" | "left" | "over">): { lead: string; rest: string; answer: string } {
  const toPlay = left ? `with ${COUNT[left] ?? left} game${left === 1 ? "" : "s"} left` : "with other games to finish";
  if (seed) return { lead: `The No. ${seed} seed`, rest: over ? "in the AFC playoffs." : "in the AFC if the season ended today.", answer: `No. ${seed} seed` };
  if (over) return { lead: "Missed", rest: "the AFC playoffs.", answer: "Out" };
  if (eliminated) return { lead: "Out of the playoffs", rest: `${toPlay}.`, answer: "Out" };
  if (back > 0) return { lead: `${halfGames(back).replace(/^./, (first) => first.toUpperCase())} back`, rest: `of the last AFC playoff spot, ${toPlay}.`, answer: `${halfGames(back)} back` };
  return { lead: "Just outside", rest: `the AFC playoff spots, ${toPlay}.`, answer: "Just outside" };
}
