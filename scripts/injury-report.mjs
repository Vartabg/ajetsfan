import { TEAM, parseCsv } from './data-refresh.mjs';
import { failureReason } from '../src/lib/cron-diagnostics.mjs';

/** The NFL's official weekly injury reports, collected by nflverse about once a day. */
export const injurySource = (season) => `https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_${season}.csv`;
export const INJURY_INTERVAL = 30 * 60_000;
const COLUMNS = ['season', 'week', 'team', 'gsis_id', 'position', 'full_name', 'report_primary_injury', 'report_status', 'practice_primary_injury', 'practice_status'];
const STATUS = { Out: 'out', Doubtful: 'doubtful', Questionable: 'questionable', '': null };
const PRACTICE = { 'Did Not Participate In Practice': 'none', 'Limited Participation in Practice': 'limited', 'Full Participation in Practice': 'full', '': null };
const RANK = ['out', 'doubtful', 'questionable', null], EFFORT = ['none', 'limited', 'full', null];
const plain = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max && !/[<>\u0000-\u001f\u007f]/.test(value);
const instant = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));

/** The report names a body part or illness. Anything that is not an injury stays private beyond that fact. */
const reason = (row) => {
  const value = row.report_primary_injury || row.practice_primary_injury;
  return !value ? null : /^not injury related/i.test(value) ? 'Not an injury' : value.replace(/^./, (letter) => letter.toUpperCase());
};

/**
 * Both teams' reports for one game. A team with no rows has not been listed yet.
 * @returns {import('../src/lib/current.ts').InjuryReport}
 */
export function injuryReport(csv, game, reportedAt, now) {
  const rows = parseCsv(csv);
  if (!rows.length || COLUMNS.some((name) => !(name in rows[0])) || rows.some((row) => row.season !== String(game.season))) throw new Error('Unexpected injury report columns');
  const teams = [TEAM, game.opponent].map((team) => ({ team, players: rows.filter((row) => row.team === team && row.week === String(game.week)).map((row) => {
    if (!Object.hasOwn(STATUS, row.report_status) || !Object.hasOwn(PRACTICE, row.practice_status)) throw new Error('Unknown injury status');
    return { id: row.gsis_id, name: row.full_name, position: row.position, injury: reason(row), status: STATUS[row.report_status], practice: PRACTICE[row.practice_status] };
    // A veteran's day off is not news; it stays only when the team also gives a game status.
  }).filter((player) => player.status || player.injury !== 'Not an injury')
    .sort((a, b) => RANK.indexOf(a.status) - RANK.indexOf(b.status) || EFFORT.indexOf(a.practice) - EFFORT.indexOf(b.practice) || a.name.localeCompare(b.name)) }));
  return validateInjuryReport({ gameId: game.id, reportedAt, checkedAt: now.toISOString(), teams });
}

/** @returns {import('../src/lib/current.ts').InjuryReport} */
export function validateInjuryReport(value) {
  const fail = () => { throw new Error('Invalid injury report'); };
  if (!value || !/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(value.gameId) || !instant(value.reportedAt) || !instant(value.checkedAt)
    || Date.parse(value.reportedAt) > Date.parse(value.checkedAt) + 300_000 || !Array.isArray(value.teams) || value.teams.length !== 2 || value.teams[0].team !== TEAM
    || !value.gameId.split('_').includes(value.teams[1].team) || value.teams[1].team === TEAM) fail();
  for (const { players } of value.teams) {
    if (!Array.isArray(players) || players.length > 53 || new Set(players.map((player) => player?.id)).size !== players.length) fail();
    for (const player of players) if (!/^00-\d{7}$/.test(player.id) || !plain(player.name, 60) || !/^[A-Z]{1,3}$/.test(player.position)
      || player.injury !== null && !plain(player.injury, 60) || !RANK.includes(player.status) || !EFFORT.includes(player.practice)) fail();
  }
  return value;
}

/**
 * The report for the next game, asked for at most every half hour and downloaded only when the file has changed.
 * Around a game (`paused`) nothing is requested, so a slow download can never hold up live scores. A failure keeps the
 * last report for the same game; a report for an earlier game is never carried forward.
 * @returns {Promise<Pick<import('../src/lib/current.ts').CurrentSnapshot, 'injuries'>>}
 */
export async function refreshInjuries({ game, previous = null, paused = false, now, fetcher, onError = () => {} }) {
  if (!game) return {};
  const kept = previous?.gameId === game.id ? previous : null, age = kept ? now.getTime() - Date.parse(kept.checkedAt) : Infinity;
  if (paused || age >= 0 && age < INJURY_INTERVAL) return kept ? { injuries: kept } : {};
  try {
    const response = await fetcher(injurySource(game.season), { signal: AbortSignal.timeout(20_000), headers: kept ? { 'if-modified-since': new Date(kept.reportedAt).toUTCString() } : {} });
    if (kept && response.status === 304) return { injuries: { ...kept, checkedAt: now.toISOString() } };
    if (!response.ok) throw new Error(`Injuries HTTP ${response.status}`);
    const modified = Date.parse(response.headers.get('last-modified') ?? '');
    if (!Number.isFinite(modified)) throw new Error('Injury report has no date');
    if (kept && modified < Date.parse(kept.reportedAt)) throw new Error('Injury report went backwards');
    return { injuries: injuryReport(await response.text(), game, new Date(modified).toISOString(), now) };
  } catch (error) {
    onError('Injury report unavailable; retaining the last one for this game.', { source: 'injuries', reason: failureReason(error) });
    return kept ? { injuries: kept } : {};
  }
}
