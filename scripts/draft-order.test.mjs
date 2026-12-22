import test from 'node:test';
import assert from 'node:assert/strict';
import { draftOrder, validateDraftOrder } from './draft-order.mjs';
import { refreshSeeds } from './playoff-picture.mjs';

const now = new Date('2026-12-22T15:00:00Z');
const teams = Array.from({ length: 32 }, (_, index) => index === 0 ? 'NYJ' : `T${String.fromCharCode(65 + Math.floor(index / 26), 65 + index % 26)}`);
const seeded = new Set(teams.slice(18));
/** Every pair a full rotation apart plays once, so each team meets the same number of opponents. */
function season(result, rounds = 6) {
  const league = [];
  for (let round = 1; round <= rounds; round += 1) for (let index = 0; index < 32; index += 1) {
    const home = teams[index], away = teams[(index + round) % 32], margin = result(index, (index + round) % 32, round);
    league.push({ id: `${round}-${index}`, season: 2026, seasonType: 'REG', homeTeam: home, awayTeam: away, status: margin === null ? 'scheduled' : 'final',
      homeScore: margin === null ? null : 20 + margin, awayScore: margin === null ? null : 20 });
  }
  return league;
}
function standings(league, edit = () => {}) {
  const rows = new Map(teams.map((team) => [team, { wins: 0, losses: 0, ties: 0 }]));
  for (const game of league) for (const [team, sign] of [[game.homeTeam, 1], [game.awayTeam, -1]]) {
    if (game.status === 'final') rows.get(team)[['losses', 'ties', 'wins'][Math.sign(sign * (game.homeScore - game.awayScore)) + 1]] += 1;
  }
  edit(rows);
  return ['season,conf,division,team,wins,losses,ties,seed', ...teams.map((team, index) => {
    const row = rows.get(team);
    return `2026,AFC,AFC East,${team},${row.wins},${row.losses},${row.ties},${seeded.has(team) ? index - 17 : ''}`;
  })].join('\n');
}
// Later teams are stronger; the last round has not been played.
const stronger = (home, away, round) => round === 6 ? null : home > away ? 7 : -7;

test('the worst record picks first and the easier schedule breaks a tie', () => {
  const league = season(stronger), order = draftOrder(standings(league), league, 2026, now);
  assert.equal(order.season, 2027); assert.equal(order.final, false); assert.equal(order.teams.length, 18);
  assert.equal(order.teams.some((row) => seeded.has(row.team)), false);
  const pct = (row) => (row.wins + row.ties / 2) / (row.wins + row.losses + row.ties);
  let broken = 0;
  order.teams.slice(1).forEach((row, index) => {
    const before = order.teams[index];
    assert.ok(pct(before) <= pct(row));
    if (pct(before) === pct(row) && before.pick !== row.pick) { broken += 1; assert.ok(before.schedule <= row.schedule); }
  });
  assert.ok(broken > 0, 'the fixture has equal records split by schedule');
});

test('games still to play count toward a schedule, and teams level on both share a range', () => {
  // Everyone ties every game, so record and schedule never separate anyone.
  const level = season(() => 0), order = draftOrder(standings(level), level, 2026, now);
  assert.equal(order.final, true);
  assert.deepEqual([...new Set(order.teams.map((row) => `${row.pick}-${row.through}`))], ['1-18']);
  assert.ok(order.teams.every((row) => row.schedule === 0.5), 'a tie counts as half a win');
  // The first team's only unplayed opponent is unbeaten: leaving that game out would make its schedule look easier.
  const league = season(stronger), full = draftOrder(standings(league), league, 2026, now).teams.find((row) => row.team === teams[0]);
  const played = league.filter((game) => game.status === 'final');
  const short = draftOrder(standings(played), played, 2026, now).teams.find((row) => row.team === teams[0]);
  assert.notEqual(full.schedule, short.schedule);
});

test('nothing publishes from records that disagree with the confirmed results', () => {
  const league = season(stronger), csv = standings(league);
  assert.throws(() => draftOrder(standings(league, (rows) => { rows.get(teams[20]).wins += 1; }), league, 2026, now), /awaits confirmed results/);
  assert.throws(() => draftOrder(csv.split('\n').slice(0, -1).join('\n'), league, 2026, now), /Missing league standings/);
  assert.throws(() => draftOrder(csv, league, 2025, now), /Missing league standings/);
});

test('stored orders with impossible picks are refused', () => {
  const league = season(stronger), good = draftOrder(standings(league), league, 2026, now);
  assert.equal(validateDraftOrder(good), good);
  for (const edit of [(v) => { v.teams[3].pick = 9; }, (v) => { v.teams[3].through = 2; }, (v) => { v.teams.pop(); }, (v) => { v.teams[1].team = v.teams[0].team; },
    (v) => { v.teams[0].schedule = 1.2; }, (v) => { v.final = 'no'; }, (v) => { v.checkedAt = ''; }]) {
    const copy = structuredClone(good); edit(copy); assert.throws(() => validateDraftOrder(copy), /Invalid draft order/);
  }
});

test('unequal numbers of games count by game, not by opponent', () => {
  // One extra result for a middle team, as on a Thursday night.
  const league = season(stronger), extra = league.find((game) => game.status === 'scheduled' && game.homeTeam === teams[10]);
  Object.assign(extra, { status: 'final', homeScore: 27, awayScore: 20 });
  const order = draftOrder(standings(league), league, 2026, now);
  for (const row of order.teams) {
    const faced = league.filter((game) => [game.homeTeam, game.awayTeam].includes(row.team)).map((game) => game.homeTeam === row.team ? game.awayTeam : game.homeTeam);
    let won = 0, played = 0;
    for (const rival of faced) for (const game of league) if (game.status === 'final' && [game.homeTeam, game.awayTeam].includes(rival)) { played += 1; won += (game.homeScore > game.awayScore) === (game.homeTeam === rival) ? 1 : 0; }
    assert.equal(row.schedule, Math.round(won / played * 1000) / 1000, row.team);
  }
});

test('the draft order and the playoff picture are kept or replaced independently', async () => {
  const league = season(stronger), errors = [], earlier = { playoffs: { checkedAt: 'earlier' }, draft: { checkedAt: 'earlier' } };
  const run = (load, previous = earlier) => refreshSeeds({ league, season: 2026, previous, now, load, onError: (_, detail) => errors.push(detail.source) });
  // This league has no real AFC, so only the draft order can be confirmed.
  const fresh = await run(async () => standings(league));
  assert.equal(fresh.draft.checkedAt, now.toISOString()); assert.equal(fresh.playoffs, earlier.playoffs); assert.deepEqual(errors.splice(0), ['playoffs']);
  assert.deepEqual(await run(async () => { throw new Error('offline'); }), earlier); assert.deepEqual(errors.splice(0), ['standings']);
  assert.deepEqual(await run(async () => { throw new Error('offline'); }, null), {});
});
