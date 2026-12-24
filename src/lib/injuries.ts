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
