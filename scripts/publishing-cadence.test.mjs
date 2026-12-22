import assert from 'node:assert/strict';
import test from 'node:test';
import { footballActiveWindow } from './refresh-football.mjs';
import { editionHealth } from '../src/lib/edition-health.ts';
import { analysisRefreshNotDue, footballRefreshNotDue, MINUTE_MS, publishingCadence } from '../src/lib/publishing-cadence.mjs';

const season = 2026;
const kickoff = Date.parse('2026-12-13T18:00:00.000Z');
const iso = (time) => new Date(time).toISOString();
const clock = (at, age = 0) => iso(at - age * MINUTE_MS);
const ready = (at, age) => ({ status: 'ready', checkedAt: clock(at, age) });
const game = { id: '2026_14_NYJ_BUF', season, week: 14, seasonType: 'REG', opponent: 'BUF', atHome: false,
  date: '2026-12-13', kickoff: iso(kickoff), status: 'scheduled' };

function football(at, { publicationAge = 5, schedule = [game], liveGames = [], liveAge = 5 } = {}) {
  return {
    mode: 'runtime', runtimeSchedule: true, updatedAt: clock(at, publicationAge),
    edition: {
      current: { season, checkedAt: clock(at, liveAge), schedule },
      live: { ...ready(at, liveAge), games: liveGames },
      scheduleCheck: ready(at, 5),
      coverage: { season, news: ready(at, 5), stats: { ...ready(at, 5), season }, roster: { ...ready(at, 20), season } },
    },
  };
}

function cadence(state, at) {
  const { live, current } = state.edition;
  return publishingCadence(state, at, footballActiveWindow(current.schedule, new Date(at), live));
}

test('football opens the live window one hour before kickoff and analysis stays fast through the first day', () => {
  for (const [at, active, footballMinutes, analysisMinutes] of [
    [kickoff - 60 * MINUTE_MS - 1, false, 10, 60],
    [kickoff - 60 * MINUTE_MS, true, 1, 10],
    [kickoff + 6 * 60 * MINUTE_MS, true, 1, 10],
    [kickoff + 6 * 60 * MINUTE_MS + 1, false, 10, 10],
    [kickoff + 24 * 60 * MINUTE_MS, false, 10, 10],
    [kickoff + 24 * 60 * MINUTE_MS + 1, false, 10, 60],
  ]) {
    const state = football(at, { schedule: [{ ...game, status: at > kickoff ? 'final' : 'scheduled' }] });
    assert.deepEqual(cadence(state, at), { active, footballRefreshMinutes: footballMinutes, analysisRefreshMinutes: analysisMinutes });
  }
});

test('football rechecks a moved kickoff and preserves the existing overtime clock', () => {
  const pregame = kickoff - 90 * MINUTE_MS;
  assert.equal(cadence(football(pregame), pregame).active, false);
  const moved = football(pregame, { schedule: [{ ...game, kickoff: iso(kickoff - 45 * MINUTE_MS) }] });
  assert.equal(cadence(moved, pregame).active, true);

  const overtime = kickoff + 7 * 60 * MINUTE_MS;
  const liveGames = [{ ...game, gameId: game.id, state: 'live' }];
  const ongoing = football(overtime, { liveGames, liveAge: 14 });
  assert.deepEqual(cadence(ongoing, overtime), { active: true, footballRefreshMinutes: 1, analysisRefreshMinutes: 10 });
  const stale = football(overtime, { liveGames, liveAge: 15 });
  assert.deepEqual(cadence(stale, overtime), { active: false, footballRefreshMinutes: 1, analysisRefreshMinutes: 10 });
});

test('football allows a quiet skip only for a fresh successful publication and verified feeds', () => {
  const at = kickoff - 24 * 60 * MINUTE_MS;
  const healthy = football(at, { publicationAge: 8 });
  assert.equal(footballRefreshNotDue(healthy, cadence(healthy, at), at), true);
  for (const age of [9, 10, -1]) {
    const state = football(at, { publicationAge: age });
    assert.equal(footballRefreshNotDue(state, cadence(state, at), at), false, String(age));
  }
  for (const name of ['news', 'roster', 'stats']) {
    const state = football(at);
    state.edition.coverage[name].status = 'retained';
    assert.equal(footballRefreshNotDue(state, cadence(state, at), at), false, name);
  }
  assert.equal(footballRefreshNotDue(healthy, cadence(healthy, kickoff - 60 * MINUTE_MS), kickoff - 60 * MINUTE_MS), false);
});

test('a fallback, stale or unverified schedule, missing kickoff or unresolved game stays on the faster cadence', () => {
  const at = kickoff - 24 * 60 * MINUTE_MS;
  const healthy = football(at);
  const oldSchedule = football(at);
  oldSchedule.edition.scheduleCheck = ready(at, 15);
  for (const state of [{ ...healthy, mode: 'fallback' }, { ...healthy, runtimeSchedule: false }, oldSchedule,
    football(at, { schedule: [] }), football(at, { schedule: [{ ...game, kickoff: null }] }),
    football(at, { schedule: [{ ...game, kickoff: clock(at, 24 * 60) }] })]) {
    assert.deepEqual(cadence(state, at), { active: false, footballRefreshMinutes: 1, analysisRefreshMinutes: 10 });
    assert.equal(footballRefreshNotDue(state, cadence(state, at), at), false);
  }
});

test('analysis quiet gating retries a failed, missing, stale or wrong-season edition on the next tick', () => {
  const at = kickoff - 24 * 60 * MINUTE_MS;
  const checked = (age) => Object.fromEntries(['analysis', 'rankings', 'nextgen', 'history', 'drives', 'snaps'].map((source) => [source, ready(at, age)]));
  const healthy = { mode: 'runtime', edition: { season, updatedAt: clock(at, 50), durationMs: 8 * MINUTE_MS, history: {}, drives: {}, snaps: {} } };
  assert.equal(analysisRefreshNotDue(healthy, season, at, checked(58)), true);
  const due = { ...healthy, edition: { ...healthy.edition, updatedAt: clock(at, 51) } };
  for (const state of [due, { ...healthy, mode: 'fallback' }, { ...healthy, edition: null },
    { ...healthy, edition: { ...healthy.edition, history: null } },
    { ...healthy, edition: { ...healthy.edition, snaps: null } },
    { ...healthy, edition: { ...healthy.edition, season: season - 1 } },
    { ...healthy, edition: { ...healthy.edition, updatedAt: clock(at, -1) } }]) {
    assert.equal(analysisRefreshNotDue(state, season, at, checked(58)), false);
  }
  const failed = checked(58);
  failed.drives.status = 'retained';
  assert.equal(analysisRefreshNotDue(healthy, season, at, failed), false);
  assert.equal(analysisRefreshNotDue(healthy, season, at, checked(60)), false);
});

test('health allows healthy hourly postgame sources and restores tight live limits at pregame', () => {
  const at = kickoff - 60 * MINUTE_MS;
  const state = football(at, { liveAge: 10 });
  const { edition } = state;
  const automation = { history: ready(at, 50), drives: { ...ready(at, 20), status: 'retained' } };
  const beforeKickoffWindow = cadence(state, at - 1);
  const health = (schedule, now = at) => editionHealth(edition.current, edition.coverage, null, now, automation,
    { edition, active: schedule.active, analysisRefreshMinutes: schedule.analysisRefreshMinutes });
  assert.equal(health(beforeKickoffWindow).feeds.results.status, 'ready');
  assert.equal(health(beforeKickoffWindow).feeds.history.status, 'ready');
  assert.equal(health(beforeKickoffWindow).feeds.drives.status, 'retained');
  assert.equal(health(beforeKickoffWindow, at + 30 * MINUTE_MS).feeds.history.status, 'overdue');
  assert.equal(health(cadence(state, at)).feeds.results.status, 'overdue');
  assert.equal(health(cadence(state, at)).feeds.history.status, 'overdue');
});
