import { parseCsv } from './data-refresh.mjs';

/** Teams that miss the playoffs pick first. The other fourteen picks follow the playoff results. */
export const OPEN_PICKS = 18;
const CODE = /^[A-Z]{2,3}$/;

/**
 * The first eighteen picks if the season ended today: worst record first, then the easier schedule, as the NFL does it.
 * A schedule's strength is its opponents' combined record, counting the opponents still to play. (nflverse's `sos` averages
 * their percentages instead, which differs whenever teams have played unequal numbers of games.) Teams level on both share a
 * range, because the league separates them with further tiebreakers and then a coin toss.
 * Seeds and records come from the same standings file as the playoff picture and must match the confirmed results.
 * @returns {import('../src/lib/current.ts').DraftOrder}
 */
export function draftOrder(csv, league, season, now) {
  const rows = parseCsv(csv).filter((row) => row.season === String(season));
  const regular = league.filter((game) => game.season === season && game.seasonType === 'REG');
  if (rows.length !== 32 || new Set(rows.map((row) => row.team)).size !== 32) throw new Error('Missing league standings');
  const records = new Map(rows.map((row) => [row.team, { wins: 0, losses: 0, ties: 0, left: 0 }])), opponents = new Map(rows.map((row) => [row.team, []]));
  for (const game of regular) for (const [team, rival, net] of [[game.homeTeam, game.awayTeam, game.homeScore - game.awayScore], [game.awayTeam, game.homeTeam, game.awayScore - game.homeScore]]) {
    const record = records.get(team);
    if (!record || !records.has(rival)) throw new Error(`Unknown team in the schedule: ${team}`);
    opponents.get(team).push(rival);
    record[game.status !== 'final' ? 'left' : net > 0 ? 'wins' : net < 0 ? 'losses' : 'ties'] += 1;
  }
  for (const row of rows) for (const key of ['wins', 'losses', 'ties']) {
    if (Number(row[key]) !== records.get(row.team)[key]) throw new Error(`Draft order awaits confirmed results: ${row.team}`);
  }
  // Twice the points over twice the games keeps ties exact.
  const share = (teams) => {
    let points = 0, games = 0;
    for (const { wins, losses, ties } of teams.map((team) => records.get(team))) { points += 2 * wins + ties; games += 2 * (wins + losses + ties); }
    return games ? points / games : 0;
  };
  const level = (a, b) => Math.abs(a - b) < 1e-9;
  const teams = rows.filter((row) => !/^\d+$/.test(row.seed)).map(({ team }) => ({ team, ...records.get(team), pct: share([team]), schedule: share(opponents.get(team)) })).sort((a, b) => level(a.pct, b.pct) ? level(a.schedule, b.schedule) ? a.team.localeCompare(b.team) : a.schedule - b.schedule : a.pct - b.pct);
  const same = (a, b) => level(a.pct, b.pct) && level(a.schedule, b.schedule);
  return validateDraftOrder({ season: season + 1, checkedAt: now.toISOString(), final: [...records.values()].every((record) => record.left === 0),
    teams: teams.map((row) => ({ team: row.team, wins: row.wins, losses: row.losses, ties: row.ties, schedule: Math.round(row.schedule * 1000) / 1000,
      pick: teams.findIndex((other) => same(other, row)) + 1, through: teams.findLastIndex((other) => same(other, row)) + 1 })) });
}

/** @returns {import('../src/lib/current.ts').DraftOrder} */
export function validateDraftOrder(value) {
  const fail = () => { throw new Error('Invalid draft order'); };
  if (!value || !Number.isInteger(value.season) || !Number.isFinite(Date.parse(value.checkedAt)) || typeof value.final !== 'boolean'
    || !Array.isArray(value.teams) || value.teams.length !== OPEN_PICKS || new Set(value.teams.map((row) => row?.team)).size !== OPEN_PICKS) fail();
  value.teams.forEach((row, index) => {
    if (!CODE.test(row.team) || !Number.isInteger(row.pick) || !Number.isInteger(row.through) || row.pick > index + 1 || row.through < index + 1 || row.pick < 1 || row.through > OPEN_PICKS
      || !(row.schedule >= 0 && row.schedule <= 1) || ['wins', 'losses', 'ties'].some((key) => !Number.isInteger(row[key]) || row[key] < 0 || row[key] > 17)) fail();
  });
  return value;
}
