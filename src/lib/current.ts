import { on } from "./focus-format";
import type { Game, Outcome } from "./games";

export type ScheduledGame = {
  id: string;
  season: number;
  week: number;
  seasonType: "REG" | "POST";
  date: string;
  kickoff: string | null;
  opponent: string;
  opponentDisplay: string;
  atHome: boolean;
  jetsScore: number | null;
  oppScore: number | null;
  outcome: Outcome | null;
  status: "final" | "scheduled";
  scoreSource?: string;
  scoreCheckedAt?: string;
};

export type StandingsRow = {
  team: string;
  games: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  divisionWins: number;
  divisionLosses: number;
  divisionTies: number;
};

/** Rows arrive in display order: win percentage, division win percentage, point differential, team code. */
export type DivisionStandings = { division: string; teams: StandingsRow[] };

/** One conference in seed order. Teams outside the seven seeds follow by win percentage. */
export type PlayoffPicture = {
  conference: "AFC";
  /** When every record last agreed with the confirmed results. */
  checkedAt: string;
  /** Proven from the remaining schedule: no combination of results reaches a playoff spot. */
  eliminated: boolean;
  teams: { team: string; division: string; seed: number | null; wins: number; losses: number; ties: number; left: number }[];
};

/** The picks held by teams outside the playoffs, in order. Teams level on record and schedule share a range. */
export type DraftOrder = {
  /** The draft year. */
  season: number;
  checkedAt: string;
  /** The regular season is over, so the order no longer changes with results. */
  final: boolean;
  teams: { team: string; wins: number; losses: number; ties: number; /** Opponents' combined win percentage. */ schedule: number; pick: number; through: number }[];
};

export type InjuredPlayer = {
  id: string; name: string; position: string;
  /** The listed body part or illness; "Not an injury" when the team gives another reason. */
  injury: string | null;
  /** The game status, named shortly before kickoff. */
  status: "out" | "doubtful" | "questionable" | null;
  practice: "none" | "limited" | "full" | null;
};

/** Both teams' official reports for the next game. No players means that team has not been listed yet. */
export type InjuryReport = { gameId: string; /** When the source file last changed. */ reportedAt: string; checkedAt: string; teams: { team: string; players: InjuredPlayer[] }[] };

export type CurrentSnapshot = {
  schemaVersion: 1;
  season: number;
  checkedAt: string;
  analysisUpdatedAt: string | null;
  analysisCheck?: {
    attemptedAt: string;
    checkedAt: string | null;
    status: "ready" | "retained" | "unavailable";
    reason: "not-published" | "source-unavailable" | null;
  };
  latestAnalyzedGameId: string | null;
  sources: { schedule: string; pbp: string };
  schedule: ScheduledGame[];
  /** Published by the refresher from the league schedule; absent in older snapshots. */
  standings?: DivisionStandings;
  /** Published from midseason. */
  playoffs?: PlayoffPicture;
  draft?: DraftOrder;
  injuries?: InjuryReport;
};

export type ResultGame = Pick<Game,
  "id" | "season" | "week" | "seasonType" | "date" | "opponent" |
  "opponentDisplay" | "atHome" | "jetsScore" | "oppScore" | "outcome"
>;

export type FinalGame = ScheduledGame & { jetsScore: number; oppScore: number; outcome: Outcome };

const REGULAR_SEASON_GAMES = 17;
const SUPER_BOWL_WEEK = 22;

const byDate = (a: ResultGame | ScheduledGame, b: ResultGame | ScheduledGame) =>
  a.date.localeCompare(b.date) || a.week - b.week || a.id.localeCompare(b.id);

/** Final scores are authoritative even when play-by-play has not arrived. */
export function completedGames(snapshot: CurrentSnapshot | null): FinalGame[] {
  if (!snapshot) return [];
  return snapshot.schedule.filter((game): game is FinalGame =>
    game.status === "final" && game.outcome !== null &&
    Number.isFinite(game.jetsScore) && Number.isFinite(game.oppScore) &&
    game.date <= snapshot.checkedAt.slice(0, 10),
  ).sort(byDate);
}

export function currentSeasonSummary(snapshot: CurrentSnapshot | null) {
  const finals = completedGames(snapshot).filter((game) => game.season === snapshot?.season && game.seasonType === "REG");
  const pointsFor = finals.reduce((total, game) => total + game.jetsScore, 0);
  const pointsAgainst = finals.reduce((total, game) => total + game.oppScore, 0);
  return {
    season: snapshot?.season ?? null,
    wins: finals.filter((game) => game.outcome === "win").length,
    losses: finals.filter((game) => game.outcome === "loss").length,
    ties: finals.filter((game) => game.outcome === "tie").length,
    pointsFor,
    pointsAgainst,
    pointDifferential: pointsFor - pointsAgainst,
    finals,
    recent: finals.slice(-5).reverse(),
  };
}

/** Merge by game ID; a schedule-confirmed result wins over the analysis copy. */
export function mergeResults(games: Game[], snapshot: CurrentSnapshot | null): ResultGame[] {
  const results = new Map<string, ResultGame>(games.map((game) => [game.id, game]));
  if (snapshot) {
    // A scheduled fixture must not inherit an unconfirmed final from an archive.
    for (const game of snapshot.schedule) results.delete(game.id);
    for (const game of completedGames(snapshot)) results.set(game.id, game);
  }
  return [...results.values()].sort(byDate);
}

export function nextScheduledGame(snapshot: CurrentSnapshot | null) {
  if (!snapshot) return null;
  const finals = completedGames(snapshot).filter((game) => game.season === snapshot.season);
  const latest = finals.at(-1);
  const game = snapshot.schedule.filter((game) =>
    game.season === snapshot.season && game.status === "scheduled" &&
    (!latest || byDate(game, latest) > 0),
  ).sort(byDate)[0];
  if (!game) return null;
  const overdue = game.kickoff
    ? Date.parse(game.kickoff) <= Date.parse(snapshot.checkedAt)
    : game.date < snapshot.checkedAt.slice(0, 10);
  return { game, overdue };
}

/**
 * The Jets have no football left this season. An empty schedule alone is not proof: a playoff team waits for its next
 * opponent, so the regular season must be complete and the Jets out, beaten in the playoffs or past the Super Bowl.
 */
export function seasonOver(snapshot: CurrentSnapshot | null): boolean {
  if (!snapshot || nextScheduledGame(snapshot)) return false;
  const finals = completedGames(snapshot).filter((game) => game.season === snapshot.season);
  const last = finals.at(-1);
  if (last?.seasonType === "POST") return last.outcome === "loss" || last.week === SUPER_BOWL_WEEK;
  return finals.length === REGULAR_SEASON_GAMES && snapshot.playoffs?.eliminated === true;
}

export type LeadSelection = {
  kind: "current" | "archive" | "empty";
  result: ResultGame | null;
  analysis: Game | null;
  analysisStatus: "ready" | "pending" | "suspect" | "unavailable";
};

export function selectLead(games: Game[], snapshot: CurrentSnapshot | null): LeadSelection {
  const result = completedGames(snapshot).filter((game) => game.season === snapshot?.season).at(-1);
  if (result) {
    const analysis = games.find((game) => game.id === result.id) ?? null;
    const agrees = analysis && analysis.date === result.date && analysis.outcome === result.outcome &&
      analysis.jetsScore === result.jetsScore && analysis.oppScore === result.oppScore;
    const status = analysis?.dataSuspect ? "suspect" :
      !agrees ? "pending" : analysis.swing == null ? "unavailable" : "ready";
    return { kind: "current", result, analysis: agrees ? analysis : null, analysisStatus: status };
  }
  const archive = games.filter((game) => !game.dataSuspect && game.swing !== null)
    .sort((a, b) => Math.abs(b.swing! - 0.5) - Math.abs(a.swing! - 0.5) || byDate(b, a))[0];
  return archive
    ? { kind: "archive", result: archive, analysis: archive, analysisStatus: "ready" }
    : { kind: "empty", result: null, analysis: null, analysisStatus: "unavailable" };
}

export function archiveCoverage(games: Game[]) {
  const ordered = [...games].sort(byDate);
  const seasons = games.map((game) => game.season);
  const firstSeason = seasons.length ? Math.min(...seasons) : null;
  const lastSeason = seasons.length ? Math.max(...seasons) : null;
  return {
    count: games.length,
    firstSeason,
    lastSeason,
    firstDate: ordered[0]?.date ?? null,
    lastDate: ordered.at(-1)?.date ?? null,
    seasonLabel: firstSeason === null ? "No analyzed seasons" :
      firstSeason === lastSeason ? `${firstSeason}` : `${firstSeason}–${lastSeason}`,
  };
}

export function recordLabel(row: Pick<StandingsRow, "wins" | "losses" | "ties">, showTies = row.ties > 0): string {
  return `${row.wins}–${row.losses}${showTies ? `–${row.ties}` : ""}`;
}

/** Games behind a leader by the half-game convention; ties do not count. */
export function gamesBehind(leader: Pick<StandingsRow, "wins" | "losses">, row: Pick<StandingsRow, "wins" | "losses">): number {
  return ((leader.wins - row.wins) + (row.losses - leader.losses)) / 2;
}

export function gamesBehindLabel(games: number): string {
  const whole = Math.floor(games);
  const half = games - whole >= 0.5;
  const number = whole === 0 ? (half ? "½" : "0") : `${whole}${half ? "½" : ""}`;
  return `${number} game${games > 1 ? "s" : ""} back`;
}

/** Where one team stands in its division once anyone in it has a confirmed final. */
export function divisionPicture(standings: DivisionStandings | null | undefined, team = "NYJ") {
  const rows = standings?.teams ?? [];
  const self = rows.find((row) => row.team === team);
  const leader = rows[0];
  if (!standings || !self || !leader || !rows.some((row) => row.games > 0)) return null;
  const back = gamesBehind(leader, self);
  return { division: standings.division, self, leader, back, leads: back === 0, atTop: rows.filter((row) => gamesBehind(leader, row) === 0).length };
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
}

/** Kickoffs, publication and check times all read on the Jets' own clock. */
export function formatCheckedAt(iso: string): string {
  return `${on(iso, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;
}
