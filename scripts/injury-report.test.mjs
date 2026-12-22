import test from 'node:test';
import assert from 'node:assert/strict';
import { INJURY_INTERVAL, injuryReport, injurySource, refreshInjuries, validateInjuryReport } from './injury-report.mjs';

const now = new Date('2026-12-26T12:00:00Z'), modified = 'Sat, 26 Dec 2026 07:01:17 GMT', reportedAt = new Date(modified).toISOString();
const game = { id: '2026_16_NE_NYJ', season: 2026, week: 16, opponent: 'NE' };
const HEADER = 'season,season_type,game_type,team,week,gsis_id,position,full_name,first_name,last_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status';
let id = 0;
const row = ({ team = 'NYJ', week = 16, name, status = '', injury = 'Knee', practice = 'Full Participation in Practice', season = 2026 }) =>
  `${season},REG,REG,${team},${week},00-${String(id += 1).padStart(7, '0')},LB,${name},A,B,${status ? injury : ''},,${status},${injury},,${practice}`;
const csv = (...rows) => [HEADER, ...rows.map(row)].join('\n');
const LIMITED = 'Limited Participation in Practice', NONE = 'Did Not Participate In Practice';
const usual = () => csv({ name: 'Fit' }, { name: 'Maybe', status: 'Questionable', practice: LIMITED }, { name: 'Gone', status: 'Out', practice: NONE },
  { name: 'Rested', injury: 'Not injury related - resting player', practice: NONE }, { name: 'Away', status: 'Questionable', injury: 'Not injury related - personal matter', practice: NONE },
  { name: 'Rival', team: 'NE', injury: 'concussion evaluation' }, { name: 'Last week', week: 15, status: 'Out' }, { name: 'Elsewhere', team: 'BUF', status: 'Out' });

test('only the two teams in the next game appear, most serious first', () => {
  const report = injuryReport(usual(), game, reportedAt, now);
  assert.deepEqual(report.teams.map(({ team, players }) => [team, players.map((player) => player.name)]), [['NYJ', ['Gone', 'Away', 'Maybe', 'Fit']], ['NE', ['Rival']]]);
  assert.deepEqual(report.teams[0].players.map((player) => [player.status, player.practice]), [['out', 'none'], ['questionable', 'none'], ['questionable', 'limited'], [null, 'full']]);
  assert.equal(report.teams[1].players[0].injury, 'Concussion evaluation');
});

test('a rest day is left out and a personal matter is never named', () => {
  const report = injuryReport(usual(), game, reportedAt, now), text = JSON.stringify(report);
  assert.doesNotMatch(text, /Rested|personal|resting/i);
  assert.equal(report.teams[0].players.find((player) => player.name === 'Away').injury, 'Not an injury');
});

test('a week nobody has reported yet is empty, not an error', () => {
  assert.deepEqual(injuryReport(csv({ name: 'Last week', week: 15 }), game, reportedAt, now).teams, [{ team: 'NYJ', players: [] }, { team: 'NE', players: [] }]);
});

test('an unfamiliar file is refused instead of guessed at', () => {
  assert.throws(() => injuryReport(csv({ name: 'A', status: 'Probable' }), game, reportedAt, now), /Unknown injury status/);
  assert.throws(() => injuryReport(csv({ name: 'A', practice: 'Rode a bike' }), game, reportedAt, now), /Unknown injury status/);
  assert.throws(() => injuryReport(usual().replace('report_status', 'status'), game, reportedAt, now), /Unexpected injury report columns/);
  assert.throws(() => injuryReport(csv({ name: 'A', season: 2025 }), game, reportedAt, now), /Unexpected injury report columns/);
  assert.throws(() => injuryReport(HEADER, game, reportedAt, now), /no rows/);
  assert.throws(() => injuryReport(csv({ name: '<b>A</b>' }), game, reportedAt, now), /Invalid injury report/);
  const good = injuryReport(usual(), game, reportedAt, now);
  for (const edit of [(v) => { v.gameId = 'x'; }, (v) => { v.reportedAt = '2027-01-01T00:00:00Z'; }, (v) => { v.teams.reverse(); }, (v) => { v.teams[1].team = 'BUF'; }, (v) => { v.teams[0].players[0].status = 'fine'; },
    (v) => { v.teams[0].players[1].id = v.teams[0].players[0].id; }]) {
    const copy = structuredClone(good); edit(copy); assert.throws(() => validateInjuryReport(copy), /Invalid injury report/);
  }
});

test('the file is asked for at most every half hour, and downloaded only when it changed', async () => {
  const calls = [], errors = [], answer = (body, init) => async (url, options) => { calls.push([url, options.headers]); return new Response(body, init); };
  const run = (fetcher, options = {}) => refreshInjuries({ game, now, fetcher, onError: (_, detail) => errors.push(`${detail.source}:${detail.reason}`), ...options });
  const { injuries } = await run(answer(usual(), { headers: { 'last-modified': modified } }));
  assert.deepEqual(calls.splice(0), [[injurySource(2026), {}]]); assert.equal(injuries.reportedAt, reportedAt);
  const soon = new Date(now.getTime() + INJURY_INTERVAL - 1), later = new Date(now.getTime() + INJURY_INTERVAL);
  assert.deepEqual(await run(async () => assert.fail('asked too soon'), { previous: injuries, now: soon }), { injuries });
  assert.deepEqual(await run(answer(null, { status: 304 }), { previous: injuries, now: later }), { injuries: { ...injuries, checkedAt: later.toISOString() } });
  assert.deepEqual(calls.splice(0), [[injurySource(2026), { 'if-modified-since': modified }]]);
  // Failures keep this game's report and name a fixed reason.
  assert.deepEqual(await run(answer('', { status: 503 }), { previous: injuries, now: later }), { injuries });
  assert.deepEqual(await run(answer(usual()), { previous: injuries, now: later }), { injuries });
  assert.deepEqual(await run(answer(usual(), { headers: { 'last-modified': 'Fri, 25 Dec 2026 07:01:17 GMT' } }), { previous: injuries, now: later }), { injuries });
  assert.deepEqual(errors, ['injuries:http_503', 'injuries:rejected', 'injuries:rejected']);
});

test('a finished game takes its report with it, and nothing is requested around a game', async () => {
  const injuries = injuryReport(usual(), game, reportedAt, now), next = { id: '2026_17_MIN_NYJ', season: 2026, week: 17, opponent: 'MIN' };
  const offline = async () => { throw new TypeError('offline'); }, never = async () => assert.fail('requested during a game');
  assert.deepEqual(await refreshInjuries({ game: next, previous: injuries, now, fetcher: offline }), {});
  const later = new Date(now.getTime() + 24 * 3_600_000);
  assert.deepEqual(await refreshInjuries({ game, previous: injuries, paused: true, now: later, fetcher: never }), { injuries });
  assert.deepEqual(await refreshInjuries({ game: next, previous: injuries, paused: true, now: later, fetcher: never }), {});
  assert.deepEqual(await refreshInjuries({ game: undefined, previous: injuries, now, fetcher: never }), {});
});
