import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshFootball, validateFootballEdition, footballActiveWindow } from './refresh-football.mjs';
import { SCHEDULE_SOURCE, pbpSource } from './data-refresh.mjs';
import { footballScheduleSource } from './football-live.mjs';
import { NEWS_SOURCE, rosterSource, playerStatsSource } from './coverage.mjs';
import { STANDINGS_SOURCE } from './playoff-picture.mjs';
import { injurySource } from './injury-report.mjs';

const gameId = '2026_06_NYJ_NE', kickoff = '2026-10-18T17:00:00.000Z';
const checked = '2026-10-18T17:00:00.000Z', now = new Date('2026-10-18T17:01:00.000Z');
// Explicit week-six pregame evidence must not turn into a later final after a daily refresh.
const sourceAt = '2026-10-13T12:00:00.000Z', priorId = '2026_05_CLE_NYJ', playerId = '00-0030565';
const scheduled = { id: gameId, season: 2026, week: 6, seasonType: 'REG', date: '2026-10-18', kickoff,
  opponent: 'NE', opponentDisplay: 'NE', atHome: false, status: 'scheduled', jetsScore: null, oppScore: null, outcome: null };
const bakedCurrent = { schemaVersion: 1, season: 2026, checkedAt: sourceAt, analysisUpdatedAt: sourceAt, latestAnalyzedGameId: priorId,
  analysisCheck: { status: 'ready', checkedAt: sourceAt, attemptedAt: sourceAt, reason: null },
  sources: { schedule: SCHEDULE_SOURCE, pbp: pbpSource(2026) }, schedule: [
    { ...scheduled, id: priorId, week: 5, date: '2026-10-11', kickoff: '2026-10-11T17:00:00.000Z', opponent: 'CLE', opponentDisplay: 'CLE',
      atHome: true, status: 'final', jetsScore: 17, oppScore: 12, outcome: 'win' }, scheduled,
    { ...scheduled, id: '2026_07_MIA_NYJ', week: 7, date: '2026-10-25', kickoff: '2026-10-25T17:00:00.000Z', opponent: 'MIA', opponentDisplay: 'MIA', atHome: true },
  ] };
const feed = (source) => ({ source, status: 'ready', checkedAt: sourceAt, attemptedAt: sourceAt, sourceUpdatedAt: sourceAt });
const bakedCoverage = { schemaVersion: 1, season: 2026,
  news: { ...feed(NEWS_SOURCE), items: [{ id: 'fixture-news', title: 'Jets pregame fixture', url: 'https://www.newyorkjets.com/news/fixture', publishedAt: sourceAt }] },
  roster: { ...feed(rosterSource(2026)), season: 2026, week: 6, players: [{ id: playerId, name: 'Geno Smith', position: 'QB', jersey: '7', group: 'offense',
    status: 'ACT', statusLabel: 'Active roster', espnId: null, profileUrl: null, headshot: null, height: null, weight: null, college: null, experience: null }] },
  stats: { ...feed(playerStatsSource(2026)), season: 2026, throughWeek: 5, throughDate: '2026-10-11', analyzedGameIds: [priorId], pendingGameIds: [],
    playerGameIds: { [playerId]: [priorId] }, players: [{ id: playerId, name: 'Geno Smith', position: 'QB', headshot: null, games: 1,
      passing: { completions: 17, attempts: 30, yards: 182, touchdowns: 1, interceptions: 0 }, rushing: { carries: 5, yards: 7, touchdowns: 0 },
      receiving: { receptions: 0, targets: 0, yards: 0, touchdowns: 0 } }] } };
const clone = (value) => structuredClone(value);
function live(at = checked, state = 'scheduled', scores = [null, null]) {
  const match = bakedCurrent.schedule.find((game) => game.id === gameId);
  const game = { eventId: '401999001', gameId, season: 2026, week: 6, seasonType: 'REG', kickoff,
    opponent: match.opponent, opponentDisplay: match.opponentDisplay, atHome: false, state,
    jetsScore: scores[0], oppScore: scores[1], period: state === 'scheduled' ? 0 : 4, clock: state === 'live' ? '12:00' : null,
    detail: state === 'final' ? 'Final' : state === 'live' ? '4th quarter' : 'Scheduled', provisional: state === 'live', players: [] };
  return { schemaVersion: 1, season: 2026, source: footballScheduleSource(2026), checkedAt: at, attemptedAt: at, status: 'ready', games: [game], featured: game };
}
function edition(at = checked) {
  const coverage = clone(bakedCoverage);
  for (const name of ['news', 'roster', 'stats']) Object.assign(coverage[name], { checkedAt: at, attemptedAt: at, status: 'ready' });
  return validateFootballEdition({ schemaVersion: 1, current: { ...clone(bakedCurrent), checkedAt: at }, coverage, live: live(at),
    scheduleCheck: { source: SCHEDULE_SOURCE, status: 'ready', checkedAt: at, attemptedAt: at } });
}
function csv(schedule = bakedCurrent.schedule) {
  return 'game_id,season,game_type,week,gameday,gametime,away_team,away_score,home_team,home_score\n' + schedule.map((game) => {
    const [, , away, home] = game.id.split('_');
    return [game.id, game.season, game.seasonType, game.week, game.date, '13:00', away,
      game.atHome ? game.oppScore ?? '' : game.jetsScore ?? '', home, game.atHome ? game.jetsScore ?? '' : game.oppScore ?? ''].join(',');
  }).join('\n');
}
function refresh(previous, options = {}) {
  return refreshFootball({ previous, now, refreshLive: async ({ now }) => live(now.toISOString()),
    fetcher: async (url) => url === SCHEDULE_SOURCE ? new Response(csv()) : new Response('', { status: 503 }), ...options });
}

test('live partial scores remain separate from final records and delayed PBP metadata', async () => {
  const previous = edition();
  const result = await refresh(previous, { refreshLive: async () => live(now.toISOString(), 'live', [10, 14]) });
  const game = result.current.schedule.find((entry) => entry.id === gameId);
  assert.equal(game.status, 'scheduled'); assert.equal(game.jetsScore, null); assert.equal(game.outcome, null);
  assert.equal(result.live.featured.jetsScore, 10); assert.equal(result.live.featured.provisional, true);
  assert.deepEqual(result.current.analysisCheck, previous.current.analysisCheck);
  assert.equal(result.current.analysisUpdatedAt, previous.current.analysisUpdatedAt);
  assert.equal(result.current.latestAnalyzedGameId, previous.current.latestAnalyzedGameId);
});

test('only an identity-matched, completed provider game publishes a new confirmed result', async () => {
  const previous = edition();
  const result = await refresh(previous, { refreshLive: async () => live(now.toISOString(), 'final', [27, 24]) });
  const game = result.current.schedule.find((entry) => entry.id === gameId);
  assert.equal(game.status, 'final'); assert.equal(game.jetsScore, 27); assert.equal(game.outcome, 'win');
  assert.equal(game.scoreSource, result.live.source); assert.equal(game.scoreCheckedAt, now.toISOString());
  assert.ok(result.coverage.stats.pendingGameIds.includes(gameId));
  assert.equal(result.coverage.stats.checkedAt, previous.coverage.stats.checkedAt);
  assert.equal(result.current.analysisCheck.checkedAt, previous.current.analysisCheck.checkedAt);
});

test('an unrelated valid ESPN final cannot change the Jets schedule', async () => {
  const match = live(now.toISOString(), 'final', [27, 24]);
  match.games[0] = { ...match.games[0], gameId: '2026_06_NYJ_BUF', opponent: 'BUF', opponentDisplay: 'Buffalo Bills' };
  match.featured = match.games[0];
  const result = await refresh(edition(), { refreshLive: async () => match });
  assert.equal(result.current.schedule.find((entry) => entry.id === gameId).status, 'scheduled');
});

test('a previous confirmed ESPN final never regresses when NFLverse is still scheduled or ESPN is partial', async () => {
  const first = await refresh(edition(), { refreshLive: async () => live(now.toISOString(), 'final', [27, 24]) });
  const later = new Date(now.getTime() + 5 * 60_000);
  const next = await refresh(first, { now: later, refreshLive: async () => live(later.toISOString(), 'live', [20, 17]) });
  const final = next.current.schedule.find((entry) => entry.id === gameId);
  assert.equal(final.status, 'final'); assert.equal(final.jetsScore, 27); assert.equal(final.oppScore, 24);
  assert.equal(final.scoreSource, first.live.source); assert.equal(final.scoreCheckedAt, first.live.checkedAt);
});

test('confirmed NFLverse final scores take precedence over a conflicting provider overlay', async () => {
  const schedule = clone(bakedCurrent.schedule);
  Object.assign(schedule.find((game) => game.id === gameId), { status: 'final', jetsScore: 20, oppScore: 17, outcome: 'win' });
  const previous = edition('2026-10-18T16:50:00.000Z');
  const result = await refresh(previous, { fetcher: async (url) => url === SCHEDULE_SOURCE ? new Response(csv(schedule)) : new Response('', { status: 503 }),
    refreshLive: async () => live(now.toISOString(), 'final', [27, 24]) });
  const final = result.current.schedule.find((game) => game.id === gameId);
  assert.equal(final.jetsScore, 20); assert.equal(final.scoreSource, SCHEDULE_SOURCE);
});

test('schedule failures retain their old success date while live checks advance independently', async () => {
  const previous = edition('2026-10-18T16:50:00.000Z');
  const result = await refresh(previous, { fetcher: async () => new Response('', { status: 503 }) });
  assert.equal(result.scheduleCheck.status, 'retained'); assert.equal(result.scheduleCheck.checkedAt, previous.scheduleCheck.checkedAt);
  assert.equal(result.scheduleCheck.attemptedAt, now.toISOString()); assert.equal(result.current.checkedAt, now.toISOString());
  assert.deepEqual(result.current.analysisCheck, previous.current.analysisCheck);
  assert.equal(result.coverage.stats.status, 'retained'); assert.equal(result.coverage.stats.checkedAt, previous.coverage.stats.checkedAt);
});

test('healthy NFLverse and coverage sources are reused while live checks run each minute', async () => {
  const previous = edition(), requests = []; let liveCalls = 0;
  const result = await refresh(previous, { fetcher: async (url) => { requests.push(url); throw new Error('not due'); },
    refreshLive: async ({ now }) => { liveCalls++; return live(now.toISOString(), 'live', [3, 7]); } });
  assert.equal(liveCalls, 1); assert.deepEqual(requests, []);
  assert.deepEqual(result.scheduleCheck, previous.scheduleCheck);
  for (const name of ['news', 'roster', 'stats']) {
    assert.equal(result.coverage[name].checkedAt, previous.coverage[name].checkedAt);
    assert.equal(result.coverage[name].attemptedAt, previous.coverage[name].attemptedAt);
  }
});

test('a one-minute clock with small jitter still refreshes active scores after forty seconds', async () => {
  let calls = 0;
  const result = await refresh(edition(), { now: new Date('2026-10-18T17:00:59.900Z'),
    refreshLive: async ({ now }) => { calls++; return live(now.toISOString(), 'live', [3, 7]); } });
  assert.equal(calls, 1); assert.equal(result.live.checkedAt, '2026-10-18T17:00:59.900Z');
});

test('coverage retries failed sources without refetching healthy roster or fabricating success dates', async () => {
  const previous = edition(), requests = [];
  previous.coverage.stats.status = 'retained';
  const result = await refresh(previous, { fetcher: async (url) => { requests.push(url); return new Response('', { status: 503 }); } });
  assert.deepEqual(requests, [previous.coverage.stats.source]);
  assert.equal(result.coverage.stats.checkedAt, previous.coverage.stats.checkedAt);
  assert.equal(result.coverage.stats.attemptedAt, now.toISOString());
  assert.deepEqual(result.coverage.roster, previous.coverage.roster);
});

test('the fast window includes the hour before kickoff through six hours after, and respects rescheduling', () => {
  const schedule = [{ ...bakedCurrent.schedule.find((game) => game.id === gameId) }];
  for (const [at, active] of [['2026-10-18T15:59:59.999Z', false], ['2026-10-18T16:00:00.000Z', true],
    ['2026-10-18T20:30:00.000Z', true], ['2026-10-18T23:00:00.000Z', true], ['2026-10-18T23:00:00.001Z', false]]) {
    assert.equal(footballActiveWindow(schedule, new Date(at)), active, at);
  }
  schedule[0].kickoff = '2026-10-19T17:00:00.000Z';
  assert.equal(footballActiveWindow(schedule, now), false);
  assert.equal(footballActiveWindow(schedule, new Date('2026-10-19T16:00:00.000Z')), true);
});

test('an older season or dropped confirmed game cannot replace the known schedule', async () => {
  const previous = edition('2026-10-18T16:50:00.000Z');
  for (const body of [csv().replaceAll('2026', '2025'), csv(bakedCurrent.schedule.filter((game) => game.id !== bakedCurrent.latestAnalyzedGameId))]) {
    const result = await refresh(previous, { fetcher: async (url) => url === SCHEDULE_SOURCE ? new Response(body) : new Response('', { status: 503 }) });
    assert.equal(result.current.season, 2026); assert.equal(result.scheduleCheck.status, 'retained');
    assert.equal(result.current.latestAnalyzedGameId, previous.current.latestAnalyzedGameId);
  }
});

test('invalid editions fail before any publication and malformed provider payloads cannot become scores', async () => {
  const invalid = edition(); invalid.current.schedule[0].status = 'live';
  assert.throws(() => validateFootballEdition(invalid), /Invalid football edition/);
  await assert.rejects(refresh(invalid), /Invalid football edition/);
  const futureAnalysis = edition(); futureAnalysis.current.analysisUpdatedAt = now.toISOString();
  assert.throws(() => validateFootballEdition(futureAnalysis), /Invalid football edition/);
  const futureRoster = edition(); futureRoster.coverage.roster.sourceUpdatedAt = now.toISOString();
  assert.throws(() => validateFootballEdition(futureRoster), /Invalid coverage freshness metadata/);
  await assert.rejects(refresh(edition(), { refreshLive: async () => ({ ...live(now.toISOString()), checkedAt: 'invalid' }) }), /Invalid live football/);
});

test('each failed football source names itself and its cause with fixed codes, and skipped sources stay silent', async () => {
  const previous = edition('2026-10-18T16:50:00.000Z'), details = [];
  await refresh(previous, { onError: (_message, detail) => details.push(detail),
    fetcher: async (url) => {
      if (url === SCHEDULE_SOURCE) return new Response('private-provider', { status: 503 });
      if (url === NEWS_SOURCE) throw Object.assign(new Error('private-provider'), { name: 'TimeoutError' });
      return new Response('private-provider', { status: 404 });
    } });
  assert.deepEqual(details.sort((left, right) => left.source.localeCompare(right.source)), [
    { source: 'news', reason: 'timeout' }, { source: 'schedule', reason: 'http_503' }, { source: 'stats', reason: 'http_404' },
  ]);
  const quiet = [];
  await refresh(edition(), { onError: (_message, detail) => quiet.push(detail) });
  assert.deepEqual(quiet, []);
});

test('the publisher attaches confirmed playoff seeds and keeps them while a source lags', async () => {
  const december = new Date('2026-12-08T15:00:00.000Z'), at = december.toISOString();
  const jets = Array.from({ length: 9 }, (_, index) => index + 1).map((week) => week === 5 ? bakedCurrent.schedule[0]
    : { ...scheduled, id: week === 6 ? gameId : `2026_${String(week).padStart(2, '0')}_NYJ_DAL`, week, date: `2026-11-${String(week + 10)}`, kickoff: null,
      opponent: week === 6 ? scheduled.opponent : 'DAL', opponentDisplay: week === 6 ? scheduled.opponentDisplay : 'DAL', atHome: false, status: 'final', jetsScore: 10, oppScore: 20, outcome: 'loss' });
  const order = [['BUF', 'East'], ['DEN', 'West'], ['JAX', 'South'], ['CIN', 'North'], ['KC', 'West'], ['PIT', 'North'], ['NE', 'East'], ['CLE', 'North'],
    ['HOU', 'South'], ['LV', 'West'], ['NYJ', 'East'], ['BAL', 'North'], ['IND', 'South'], ['TEN', 'South'], ['LAC', 'West'], ['MIA', 'East']];
  // New England's one game is the final against the Jets, Cleveland also lost to them, and every other club beat Dallas once.
  const league = [csv(jets), ...order.filter(([team]) => !['NYJ', 'NE'].includes(team)).map(([team], index) =>
    `2026_${String(index + 1).padStart(2, '0')}_DAL_${team},2026,REG,${index + 1},2026-11-01,13:00,DAL,3,${team},30`)].join('\n');
  const seeds = (wins = 1) => ['season,conf,division,team,wins,losses,ties,seed', ...order.map(([team, division], index) =>
    `2026,AFC,AFC ${division},${team},${wins},${{ NYJ: 8, CLE: 1 }[team] ?? 0},0,${index < 7 ? index + 1 : ''}`)].join('\n');
  const previous = edition('2026-12-08T14:00:00.000Z'), requests = [];
  const run = (prior, { standings = () => new Response(seeds()), schedule = league, now: instant = december } = {}) => refreshFootball({ previous: prior, now: instant,
    refreshLive: async ({ now }) => live(now.toISOString(), 'final', [10, 20]),
    fetcher: async (url) => { requests.push(url); return url === SCHEDULE_SOURCE ? new Response(schedule) : url === STANDINGS_SOURCE ? standings() : new Response('', { status: 503 }); } });

  const first = await run(previous);
  assert.equal(first.current.playoffs.checkedAt, at);
  assert.deepEqual(first.current.playoffs.teams.slice(0, 7).map((row) => row.team), order.slice(0, 7).map(([team]) => team));
  assert.equal(validateFootballEdition(first), first);

  const later = new Date(december.getTime() + 600_000);
  for (const standings of [() => new Response(seeds(2)), () => new Response('', { status: 503 }), () => { throw new Error('offline'); }]) {
    const kept = await run(first, { standings, now: later });
    assert.equal(kept.scheduleCheck.checkedAt, later.toISOString(), 'a seed failure never holds back results');
    assert.deepEqual(kept.current.playoffs, first.current.playoffs);
  }
  requests.length = 0;
  const between = await run(first, { now: new Date(december.getTime() + 60_000) });
  assert.equal(requests.includes(STANDINGS_SOURCE), false, 'seeds are read only beside a new schedule');
  assert.deepEqual(between.current.playoffs, first.current.playoffs);
});

test('the publisher carries the next game’s injury report and drops it with the final', async () => {
  const quiet = new Date('2026-10-17T12:00:00.000Z'), modified = 'Sat, 17 Oct 2026 07:01:17 GMT', requests = [];
  const file = ['season,week,team,gsis_id,position,full_name,report_primary_injury,report_status,practice_primary_injury,practice_status',
    '2026,6,NYJ,00-0000001,LB,Fixture Player,Knee,Out,Knee,Did Not Participate In Practice'].join('\n');
  const fetcher = async (url) => { requests.push(url); return url === SCHEDULE_SOURCE ? new Response(csv()) : url === injurySource(2026) ? new Response(file, { headers: { 'last-modified': modified } }) : new Response('', { status: 503 }); };
  const first = await refresh(edition(sourceAt), { now: quiet, fetcher });
  assert.equal(first.current.injuries.gameId, gameId);
  assert.deepEqual(first.current.injuries.teams.map(({ team, players }) => [team, players.length]), [['NYJ', 1], ['NE', 0]]);
  // From an hour before kickoff the file is left alone, however old the last check is.
  requests.length = 0;
  const during = await refresh(first, { now: new Date(Date.parse(kickoff) + 60_000), fetcher });
  assert.equal(requests.includes(injurySource(2026)), false);
  assert.deepEqual(during.current.injuries, first.current.injuries);
  const after = await refresh(during, { now: new Date(Date.parse(kickoff) + 4 * 3_600_000), fetcher, refreshLive: async ({ now }) => live(now.toISOString(), 'final', [10, 20]) });
  assert.equal(after.current.injuries, undefined);
  assert.equal(requests.includes(injurySource(2026)), false);
  const stray = structuredClone(first); stray.current.injuries.gameId = '2026_09_NE_NYJ';
  assert.throws(() => validateFootballEdition(stray), /Invalid football edition/);
});
