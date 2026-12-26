import type { CurrentSnapshot, InjuredPlayer } from "./current";

const COUNT = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const PRACTICE = { none: "no practice", limited: "limited practice", full: "full practice" };
const STATUS = { out: "Out", doubtful: "Doubtful", questionable: "Questionable" };

export type InjuryView = { reportedAt: string; /** Either team has named game statuses, which both do together before kickoff. */ statuses: boolean;
  teams: { team: string; players: InjuredPlayer[]; /** Listed players left out: no game status or, before statuses, a full practice. */ others: number; reported: boolean }[] };

/** The official reports for one game, or null until a team has filed one. */
export function injuryView(snapshot: CurrentSnapshot | null, gameId: string | undefined): InjuryView | null {
  const report = snapshot?.injuries;
  if (!report || report.gameId !== gameId || !report.teams.some((team) => team.players.length)) return null;
  const statuses = report.teams.some(({ players }) => players.some((player) => player.status));
  return { reportedAt: report.reportedAt, statuses, teams: report.teams.map(({ team, players }) => {
    const shown = players.filter((player) => statuses ? player.status : player.practice !== "full");
    return { team, players: shown, others: players.length - shown.length, reported: players.length > 0 };
  }) };
}

const lower = (count: number) => (COUNT[count] ?? String(count)).toLowerCase();

/** The Jets' report in one sentence: game statuses, or practice while there are none. */
export function injuryLine({ statuses, teams }: InjuryView): { lead: string; rest: string; answer: string } {
  const { players, reported } = teams[0];
  if (!reported) return { lead: "The Jets’ injury report", rest: "isn’t in yet.", answer: "Not in yet" };
  const number = (status: InjuredPlayer["status"]) => players.filter((player) => player.status === status).length;
  const say = (count: number) => `${COUNT[count] ?? count} Jet${count === 1 ? "" : "s"}`;
  if (!statuses) {
    const missed = players.filter((player) => player.practice === "none").length, limited = players.filter((player) => player.practice === "limited").length;
    // Rest days and personal absences never reach this list, so the sentence says which absences it counts.
    return { lead: `${say(missed)} missed practice hurt or sick${limited ? "," : ""}`, rest: limited ? `${lower(limited)} limited.` : "so far this week.", answer: `${missed} missed practice` };
  }
  const out = number("out"), doubtful = number("doubtful"), questionable = number("questionable");
  const others = [doubtful ? `${lower(doubtful)} doubtful` : "", questionable ? `${lower(questionable)} questionable` : ""].filter(Boolean).join(" and ");
  const lead = out ? `${say(out)} out` : "No Jets ruled out";
  return { lead: others ? `${lead},` : lead, rest: others ? `${others}.` : "for this game.", answer: `${out} out${questionable + doubtful ? `, ${questionable + doubtful} in doubt` : ""}` };
}

const POSITION: Record<string, string> = { QB: "quarterback", RB: "running back", FB: "fullback", WR: "wide receiver", TE: "tight end", T: "tackle", G: "guard", C: "center",
  DT: "defensive tackle", DE: "defensive end", LB: "linebacker", CB: "cornerback", S: "safety", K: "kicker", P: "punter", LS: "long snapper" };
/** The most absences named one by one. */
const NAMED = 3;
const join = (parts: string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";
const called = ({ name, position }: InjuredPlayer) => POSITION[position] ? `${POSITION[position]} ${name}` : name;
const areOrIs = (count: number) => count === 1 ? "is" : "are";

/**
 * The opponent's report for a reader who knows the Jets better: the absences by name. The report doesn't say who matters
 * most, so a long list is counted and only its quarterbacks are named.
 */
export function opponentInjuryLine({ statuses, teams }: InjuryView, place: string): string {
  const { players, reported } = teams[1];
  // A team with nothing filed and a team that only rested players look the same here, so neither is claimed.
  if (!reported) return `For ${place}, no injuries are listed yet.`;
  const quarterbacks = (group: InjuredPlayer[]) => group.filter((player) => player.position === "QB").map(called);
  const absent = players.filter((player) => statuses ? player.status === "out" : player.practice === "none");
  const verb = statuses ? `${areOrIs(absent.length)} out` : "missed practice hurt or sick";
  const including = join(quarterbacks(absent));
  const lead = !absent.length ? (statuses ? "no one is listed as out" : "no one missed practice hurt or sick")
    : absent.length <= NAMED ? `${join(absent.map(called))} ${verb}`
    : `${lower(absent.length)} ${verb}${including ? `, including ${including}` : ""}`;
  const rest = statuses ? (["doubtful", "questionable"] as const).map((status) => {
    const group = players.filter((player) => player.status === status), named = quarterbacks(group), others = group.length - named.length;
    const who = join([...named, ...(others ? [`${lower(others)}${named.length ? ` other${others === 1 ? "" : "s"}` : ""}`] : [])]);
    return who ? `${who} ${areOrIs(group.length)} ${status}` : "";
  }).filter(Boolean).join(", and ") : (() => {
    const limited = players.filter((player) => player.practice === "limited").length;
    return limited ? `${lower(limited)} ${limited === 1 ? "was" : "were"} limited` : "";
  })();
  // A name can end in "Jr.", which already closes the sentence.
  return [`For ${place}, ${lead}`, rest.replace(/^./, (letter) => letter.toUpperCase())].filter(Boolean).map((part) => part.endsWith(".") ? part : `${part}.`).join(" ");
}

/** "LB · Ankle · full practice" */
export const injuryDetail = ({ position, injury, practice, status }: InjuredPlayer): string =>
  [position, injury, status && practice ? PRACTICE[practice] : null].filter(Boolean).join(" · ");
/** The game status, or how the player practiced while there is none. */
export const injuryStatus = ({ status, practice }: InjuredPlayer): string =>
  status ? STATUS[status] : practice ? PRACTICE[practice].replace(/^./, (letter) => letter.toUpperCase()) : "Listed";

/** "2 more listed with no game status." Empty when everyone listed is shown. */
export function injuryOthers({ players, others, reported }: InjuryView["teams"][number], statuses: boolean): string {
  if (!reported) return "Not in yet.";
  return others ? `${others}${players.length ? " more" : ""} ${statuses ? "listed with no game status" : "practiced fully"}.` : "";
}
