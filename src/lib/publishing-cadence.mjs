export const MINUTE_MS = 60_000;
export const FOOTBALL_WAKE_MINUTES = 1;
export const FOOTBALL_QUIET_REFRESH_MINUTES = 10;
export const ANALYSIS_WAKE_MINUTES = 10;
export const ANALYSIS_QUIET_REFRESH_MINUTES = 60;
export const MEDIA_WAKE_MINUTES = 15;

const JITTER_MINUTES = 1;
const POST_KICKOFF_MS = 24 * 60 * MINUTE_MS;
const FOOTBALL_FEED_OVERDUE_MINUTES = 15;
const ROSTER_OVERDUE_MINUTES = 45;

export const footballOverdueMinutes = (/** @type {boolean} */ active) => active ? 3 : 15;
export const analysisOverdueMinutes = (/** @type {number} */ refreshMinutes) =>
  refreshMinutes === ANALYSIS_QUIET_REFRESH_MINUTES ? 75 : 25;

/** @param {string|null|undefined} timestamp @param {number} now */
export function publicationAge(timestamp, now) {
  const age = now - Date.parse(timestamp ?? '');
  return Number.isFinite(age) && age >= 0 ? age : Infinity;
}

/** @param {{status: string, checkedAt: string|null}|undefined|null} source @param {number} now @param {number} minutes */
export function readyWithin(source, now, minutes) {
  return source?.status === 'ready' && publicationAge(source.checkedAt, now) < minutes * MINUTE_MS;
}

/** @param {import('./load-football.ts').FootballState} state @param {number} now @param {boolean} active */
export function publishingCadence(state, now, active) {
  const { edition, mode, runtimeSchedule } = state;
  const { schedule } = edition.current;
  const reliable = mode === 'runtime' && runtimeSchedule && schedule.length > 0
    && readyWithin(edition.scheduleCheck, now, FOOTBALL_FEED_OVERDUE_MINUTES)
    && readyWithin(edition.live, now, FOOTBALL_FEED_OVERDUE_MINUTES)
    && !schedule.some((game) => {
      const kickoff = Date.parse(game.kickoff ?? '');
      // A pending kickoff or unresolved old result cannot establish a quiet period.
      if (game.status === 'scheduled') return !Number.isFinite(kickoff) || now > kickoff + 6 * 60 * MINUTE_MS;
      // Bound the postgame day conservatively when only the Eastern game date is known.
      return !Number.isFinite(kickoff) && !(now - Date.parse(game.date) >= 54 * 60 * MINUTE_MS);
    });
  const quiet = reliable && !active;
  const postgame = schedule.some((game) => {
    const age = now - Date.parse(game.kickoff ?? '');
    return age >= 0 && age <= POST_KICKOFF_MS;
  });
  return {
    active,
    footballRefreshMinutes: quiet ? FOOTBALL_QUIET_REFRESH_MINUTES : FOOTBALL_WAKE_MINUTES,
    analysisRefreshMinutes: quiet && !postgame ? ANALYSIS_QUIET_REFRESH_MINUTES : ANALYSIS_WAKE_MINUTES,
  };
}

/** @param {import('./load-football.ts').FootballState} state @param {ReturnType<typeof publishingCadence>} cadence @param {number} now */
export function footballRefreshNotDue(state, cadence, now) {
  const { news, roster, stats } = state.edition.coverage;
  return cadence.footballRefreshMinutes === FOOTBALL_QUIET_REFRESH_MINUTES
    && publicationAge(state.updatedAt, now) < (FOOTBALL_QUIET_REFRESH_MINUTES - JITTER_MINUTES) * MINUTE_MS
    && readyWithin(news, now, FOOTBALL_FEED_OVERDUE_MINUTES)
    && readyWithin(roster, now, ROSTER_OVERDUE_MINUTES)
    && readyWithin(stats, now, FOOTBALL_FEED_OVERDUE_MINUTES);
}

/** Called only on a verified quiet schedule.
 * @param {import('./load-analysis.ts').AnalysisState} state
 * @param {number} season
 * @param {number} now
 * @param {ReturnType<typeof import('./analysis-refresh-coordinator.mjs').analysisSourceChecks>} checks
 */
export function analysisRefreshNotDue(state, season, now, checks) {
  const { edition, mode } = state;
  if (mode !== 'runtime' || edition?.season !== season || !edition.history || !edition.drives || !edition.snaps) return false;
  // Start the hourly clock at the completed edition's attempt so a lengthy extraction
  // does not push the next healthy check to the following ten-minute wake.
  const age = publicationAge(edition.updatedAt, now) + edition.durationMs;
  return age < (ANALYSIS_QUIET_REFRESH_MINUTES - JITTER_MINUTES) * MINUTE_MS
    && Object.values(checks).every((source) =>
      readyWithin(source, now, ANALYSIS_QUIET_REFRESH_MINUTES));
}
