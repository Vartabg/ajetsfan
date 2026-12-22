import { failureReason } from '../src/lib/cron-diagnostics.mjs';
import { TEAM, parseCsv } from './data-refresh.mjs';
import { draftOrder } from './draft-order.mjs';

/** nfldata publishes seeds with the NFL's own tiebreakers applied, beside the schedule this site already reads. */
export const STANDINGS_SOURCE = 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/standings.csv';
/** Four division winners and three wild cards in each conference, since 2020. */
export const PLAYOFF_SPOTS = 7;
const WILD_CARDS = 3;

const share = (games, team) => {
  let points = 0;
  for (const game of games) {
    const net = (game.homeScore - game.awayScore) * (game.homeTeam === team ? 1 : -1);
    points += net > 0 ? 1 : net === 0 ? 0.5 : 0;
  }
  return games.length ? points / games.length : 0;
};
const playedBy = (games, team) => games.filter((game) => game.homeTeam === team || game.awayTeam === team);
const opponentOf = (game, team) => game.homeTeam === team ? game.awayTeam : game.homeTeam;

/**
 * True only when no combination of remaining results can put the team in the playoffs. Rivals count when they
 * finish ahead even if they lose out and this team wins out, or when they would win that exact tie on the
 * division tiebreakers. Other ties are left open, so this can lag the league's announcement but never precede it.
 * @param {any[]} league regular-season games @param {Map<string, string>} divisions team to division, one conference
 */
export function eliminated(league, divisions, team = TEAM) {
  const suppose = (rival) => league.map((game) => {
    if (game.status === 'final') return game;
    const loser = [game.homeTeam, game.awayTeam].find((side) => side === rival);
    const winner = [game.homeTeam, game.awayTeam].find((side) => side === team);
    if (!loser && !winner) return game;
    const homeWins = winner ? game.homeTeam === winner : game.homeTeam !== loser;
    return { ...game, status: 'final', homeScore: homeWins ? 1 : 0, awayScore: homeWins ? 0 : 1 };
  });
  const games = new Map([...divisions.keys()].map((entry) => [entry, playedBy(league, entry)]));
  const range = (entry) => {
    const own = games.get(entry), final = own.filter((game) => game.status === 'final');
    const points = share(final, entry) * final.length;
    return [points / own.length, (points + own.length - final.length) / own.length];
  };
  const division = divisions.get(team), best = range(team)[1];
  const losesTie = (rival) => {
    if (divisions.get(rival) !== division || range(rival)[0] !== best) return false;
    // A third club level with them would change which tiebreakers apply.
    if ([...divisions].some(([other, group]) => group === division && other !== team && other !== rival
      && range(other)[0] <= best && range(other)[1] >= best)) return false;
    const final = suppose(rival), ours = playedBy(final, team), theirs = playedBy(final, rival);
    const faced = (own, entry) => new Set(own.map((game) => opponentOf(game, entry)));
    const common = new Set([...faced(ours, team)].filter((entry) => faced(theirs, rival).has(entry)));
    const against = (own, entry, test) => share(own.filter((game) => test(opponentOf(game, entry))), entry);
    // Head to head, then division, common-opponent and conference records.
    for (const test of [(entry) => entry === team || entry === rival, (entry) => divisions.get(entry) === division,
      (entry) => common.has(entry), (entry) => divisions.has(entry)]) {
      const difference = against(theirs, rival, test) - against(ours, team, test);
      if (Math.abs(difference) > 1e-9) return difference > 0;
    }
    return false;
  };
  const ahead = [...divisions.keys()].filter((entry) => entry !== team && (range(entry)[0] > best || losesTie(entry)));
  // At most one club ahead in each division can be its winner. The rest hold wild cards.
  const wildCards = ahead.length - new Set(ahead.map((entry) => divisions.get(entry))).size;
  return ahead.some((entry) => divisions.get(entry) === division) && wildCards >= WILD_CARDS;
}

/** One conference's seeds, published only when every record agrees with the confirmed results. */
export function playoffPicture(csv, league, season, now, { team = TEAM, conference = 'AFC' } = {}) {
  const rows = parseCsv(csv).filter((row) => row.season === String(season) && row.conf === conference);
  const divisions = new Map(rows.map((row) => [row.team, row.division]));
  const regular = league.filter((game) => game.season === season && game.seasonType === 'REG');
  if (rows.length !== 16 || divisions.size !== 16 || !divisions.has(team)) throw new Error(`Missing ${conference} standings`);
  const teams = rows.map((row) => {
    const own = playedBy(regular, row.team), final = own.filter((game) => game.status === 'final');
    const nets = final.map((game) => (game.homeScore - game.awayScore) * (game.homeTeam === row.team ? 1 : -1));
    const record = { wins: nets.filter((net) => net > 0).length, losses: nets.filter((net) => net < 0).length, ties: nets.filter((net) => net === 0).length };
    for (const key of ['wins', 'losses', 'ties']) if (Number(row[key]) !== record[key]) throw new Error(`Seeds await confirmed results: ${row.team}`);
    return { team: row.team, division: row.division, seed: /^\d+$/.test(row.seed) ? Number(row.seed) : null, ...record, left: own.length - final.length };
  });
  const pct = (row) => (row.wins + row.ties / 2) / Math.max(1, row.wins + row.losses + row.ties);
  teams.sort((a, b) => (a.seed ?? 99) - (b.seed ?? 99) || pct(b) - pct(a) || a.team.localeCompare(b.team));
  const self = teams.find((row) => row.team === team), over = teams.every((row) => row.left === 0);
  return validatePlayoffPicture({ conference, checkedAt: now.toISOString(), teams,
    eliminated: self.seed === null && (over || eliminated(regular, divisions, team)) }, team);
}

/**
 * The playoff picture and draft order, from midseason and one read of the standings. Until that file catches up with a
 * new final, the last confirmed version of each stays.
 * @returns {Promise<Pick<import('../src/lib/current.ts').CurrentSnapshot, 'playoffs' | 'draft'>>}
 */
export async function refreshSeeds({ league, season, previous = null, now, load, onError = () => {} }) {
  const finals = playedBy(league, TEAM).filter((game) => game.season === season && game.seasonType === 'REG' && game.status === 'final');
  if (finals.length < 8) return {};
  const result = retainSeeds(previous);
  let csv;
  try { csv = await load(STANDINGS_SOURCE); }
  catch (error) {
    onError('Standings unavailable; retaining the last confirmed seeds and draft order.', { source: 'standings', reason: failureReason(error) });
    return result;
  }
  for (const [name, build] of /** @type {const} */ ([['playoffs', playoffPicture], ['draft', draftOrder]])) {
    try { result[name] = build(csv, league, season, now); }
    catch (error) { onError(`The ${name} standings do not match the confirmed results; retaining the last ones.`, { source: name, reason: failureReason(error) }); }
  }
  return result;
}

/** What an earlier edition of the same season already confirmed. */
export const retainSeeds = (previous) => ({ ...(previous?.playoffs && { playoffs: previous.playoffs }), ...(previous?.draft && { draft: previous.draft }) });

/** @returns {import('../src/lib/current.ts').PlayoffPicture} */
export function validatePlayoffPicture(value, team = TEAM) {
  const fail = () => { throw new Error('Invalid playoff picture'); };
  if (!value || value.conference !== 'AFC' || !Number.isFinite(Date.parse(value.checkedAt)) || typeof value.eliminated !== 'boolean'
    || !Array.isArray(value.teams) || value.teams.length !== 16 || new Set(value.teams.map((row) => row?.team)).size !== 16) fail();
  value.teams.forEach((row, index) => {
    if (!/^[A-Z]{2,3}$/.test(row.team) || !/^AFC (East|North|South|West)$/.test(row.division) || row.seed !== (index < PLAYOFF_SPOTS ? index + 1 : null)
      || ['wins', 'losses', 'ties', 'left'].some((key) => !Number.isInteger(row[key]) || row[key] < 0 || row[key] > 17)) fail();
  });
  if (new Set(value.teams.slice(0, PLAYOFF_SPOTS - WILD_CARDS).map((row) => row.division)).size !== 4) fail();
  const self = value.teams.find((row) => row.team === team);
  if (!self || value.eliminated && self.seed !== null) fail();
  return value;
}
