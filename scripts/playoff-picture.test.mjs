import test from 'node:test';
import assert from 'node:assert/strict';
import { STANDINGS_SOURCE, eliminated, playoffPicture, refreshSeeds, validatePlayoffPicture } from './playoff-picture.mjs';

const AFC = { East: ['BUF', 'MIA', 'NE', 'NYJ'], North: ['BAL', 'CIN', 'CLE', 'PIT'], South: ['HOU', 'IND', 'JAX', 'TEN'], West: ['DEN', 'KC', 'LAC', 'LV'] };
const divisions = new Map(Object.entries(AFC).flatMap(([name, teams]) => teams.map((team) => [team, `AFC ${name}`])));
const now = new Date('2026-12-22T15:00:00Z');
let serial = 0;
/** A final unless the winner is null. Opponents outside the conference are named X1, X2 and so on. */
const play = (home, away, winner) => ({ id: `game-${serial += 1}`, season: 2026, seasonType: 'REG', homeTeam: home, awayTeam: away, status: winner === null ? 'scheduled' : 'final',
  homeScore: winner === null ? null : winner === 'tie' ? 10 : winner === home ? 20 : 10, awayScore: winner === null ? null : winner === 'tie' ? 10 : winner === home ? 10 : 20 });
/** Fill a club's season with games against other clubs that nobody else shares. */
const fill = (team, wins, losses, left = 0) => [...Array(wins + losses + left)].map((_, i) => play(team, `X${serial}`, i < wins ? team : i < wins + losses ? `X${serial}` : null));
const others = (records) => [...divisions.keys()].filter((team) => !(team in records)).flatMap((team) => fill(team, 2, 14, 1));

/** Buffalo, Denver, Kansas City, Jacksonville, Cincinnati and Pittsburgh are out of reach. New England decides it. */
function race({ jetsBeatNewEngland, division }) {
  const strong = { BUF: 1, DEN: 1, KC: 1, JAX: 1, CIN: 1, PIT: 1, NE: 1, NYJ: 1 };
  const games = [...['BUF', 'DEN', 'KC', 'JAX', 'CIN', 'PIT'].flatMap((team) => fill(team, 12, 3, 2)), ...others(strong)];
  // New England is 8-6 and the Jets 5-9 with three to play, one against each other.
  games.push(play('NE', 'NYJ', jetsBeatNewEngland ? 'NYJ' : 'NE'), play('NYJ', 'NE', null), play('NE', 'MIA', division), play('NYJ', 'MIA', 'NYJ'));
  games.push(...fill('NE', 8 - (jetsBeatNewEngland ? 0 : 1) - (division === 'NE' ? 1 : 0), 6 - (jetsBeatNewEngland ? 1 : 0) - (division === 'NE' ? 0 : 1), 2));
  games.push(...fill('NYJ', 4 - (jetsBeatNewEngland ? 1 : 0), 9 - (jetsBeatNewEngland ? 0 : 1), 2));
  return games;
}

test('a tie the rival would win on head-to-head or division record ends the season', () => {
  // Split series and equal division records: the tie is still open.
  assert.equal(eliminated(race({ jetsBeatNewEngland: false, division: 'NE' }), divisions), false);
  // One more division win for New England settles the same tie.
  const settled = race({ jetsBeatNewEngland: false, division: 'NE' });
  settled.push(play('NE', 'BUF', 'NE'), play('NYJ', 'BUF', 'BUF'));
  const spare = (team, won) => settled.splice(settled.findIndex((game) => game.homeTeam === team && game.awayTeam.startsWith('X') && game.homeScore === (won ? 20 : 10)), 1);
  spare('NE', true); spare('NYJ', false);
  assert.equal(eliminated(settled, divisions), true);
  // A season sweep of New England wins the same tie for the Jets.
  assert.equal(eliminated(race({ jetsBeatNewEngland: true, division: 'NE' }), divisions), false);
});

test('a weak division stays winnable even when seven other teams are out of reach', () => {
  const strong = Object.fromEntries(['DEN', 'KC', 'LV', 'CIN', 'PIT', 'BAL', 'JAX', 'NYJ'].map((team) => [team, 1]));
  const games = [...Object.keys(strong).filter((team) => team !== 'NYJ').flatMap((team) => fill(team, 13, 4)), ...fill('NYJ', 3, 12, 2), ...others(strong)];
  assert.equal(eliminated(games, divisions), false, 'nobody in the AFC East has passed the Jets for good');
  assert.equal(eliminated([...games.filter((game) => game.homeTeam !== 'BUF'), ...fill('BUF', 10, 7)], divisions), true);
});

const order = ['BUF', 'DEN', 'JAX', 'CIN', 'KC', 'PIT', 'NE'];
const wins = { BUF: 13, DEN: 12, JAX: 11, CIN: 10, KC: 9, PIT: 9, NE: 8, NYJ: 7 };
function season({ left = 1 } = {}) {
  const league = [...divisions.keys()].flatMap((team) => fill(team, wins[team] ?? 4, 17 - left - (wins[team] ?? 4), left));
  const row = (team) => ['2026', 'AFC', divisions.get(team), team, wins[team] ?? 4, 17 - left - (wins[team] ?? 4), 0, order.indexOf(team) + 1 || ''].join(',');
  return { league, csv: ['season,conf,division,team,wins,losses,ties,seed', ...[...divisions.keys()].map(row), '2026,NFC,NFC East,DAL,9,7,0,1'].join('\n') };
}

test('published seeds are used in order once every record matches the confirmed results', () => {
  const { league, csv } = season();
  const value = playoffPicture(csv, league, 2026, now);
  assert.deepEqual(value.teams.slice(0, 8).map((row) => [row.team, row.seed]), [...order.map((team, i) => [team, i + 1]), ['NYJ', null]]);
  assert.deepEqual(value.teams.find((row) => row.team === 'NYJ'), { team: 'NYJ', division: 'AFC East', seed: null, wins: 7, losses: 9, ties: 0, left: 1 });
  assert.equal(value.eliminated, false, 'New England can still be caught');
  assert.throws(() => playoffPicture(csv.replace('NYJ,7,9', 'NYJ,6,9'), league, 2026, now), /await confirmed results: NYJ/);
  assert.throws(() => playoffPicture(csv.replace('NE,8,8,0,7', 'NE,8,8,0,'), league, 2026, now), /Invalid playoff picture/);
  assert.throws(() => playoffPicture(csv, league, 2027, now), /Missing AFC standings/);
});

test('a finished season leaves every unseeded team out', () => {
  const { league, csv } = season({ left: 0 });
  assert.equal(playoffPicture(csv, league, 2026, now).eliminated, true);
});

test('a late or broken standings file keeps the last confirmed picture', async () => {
  const { league, csv } = season(), errors = [];
  const previous = { playoffs: playoffPicture(csv, league, 2026, new Date('2026-12-21T15:00:00Z')) };
  const run = (load, games = league) => refreshSeeds({ league: games, season: 2026, previous, now, load, onError: (_, detail) => errors.push(detail.source) });
  assert.equal((await run(async (url) => { assert.equal(url, STANDINGS_SOURCE); return csv; })).playoffs.checkedAt, now.toISOString());
  assert.deepEqual(await run(async () => csv.replace('BUF,13,3', 'BUF,12,3')), previous);
  assert.deepEqual(await run(async () => { throw new Error('offline'); }), previous);
  // This fixture has one conference, so its draft order is never confirmed.
  assert.deepEqual(errors, ['draft', 'playoffs', 'draft', 'standings']);
  const early = league.filter((game) => game.homeTeam !== 'NYJ').concat(fill('NYJ', 4, 3, 10));
  assert.deepEqual(await run(async () => assert.fail('no request before midseason'), early), {});
});

test('stored pictures with impossible seeds are refused', () => {
  const { league, csv } = season();
  const good = playoffPicture(csv, league, 2026, now), change = (edit) => { const copy = structuredClone(good); edit(copy); return () => validatePlayoffPicture(copy); };
  assert.equal(validatePlayoffPicture(good), good);
  for (const edit of [(v) => { v.teams[0].seed = 2; }, (v) => { v.teams[1].division = 'AFC East'; }, (v) => { v.teams.pop(); }, (v) => { v.teams[3].wins = -1; },
    (v) => { v.checkedAt = 'soon'; }, (v) => { v.eliminated = 'yes'; }]) assert.throws(change(edit), /Invalid playoff picture/);
});
