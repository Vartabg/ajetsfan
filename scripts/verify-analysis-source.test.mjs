import assert from 'node:assert/strict';
import test from 'node:test';
import { freshAnalysisScheduler } from './verify-analysis-source.mjs';

const now = Date.parse('2026-12-11T19:00:00Z');
const schedulerAt = (minutes, cadence) => ({
  mode: 'runtime',
  status: 'ready',
  updatedAt: new Date(now - minutes * 60_000).toISOString(),
  ...(cadence === undefined ? {} : { refreshIntervalMinutes: cadence }),
});

test('analysis verification bounds the scheduler clock by the effective interval and accepts legacy health', () => {
  for (const cadence of [undefined, 10, 120]) {
    assert.equal(freshAnalysisScheduler(schedulerAt(24, cadence), now), true);
    assert.equal(freshAnalysisScheduler(schedulerAt(25, cadence), now), false);
  }
  assert.equal(freshAnalysisScheduler(schedulerAt(74, 60), now), true);
  assert.equal(freshAnalysisScheduler(schedulerAt(75, 60), now), false);
  assert.equal(freshAnalysisScheduler(schedulerAt(-1, 60), now), false);
  assert.equal(freshAnalysisScheduler({ ...schedulerAt(50, 60), mode: 'fallback' }, now), false);
  assert.equal(freshAnalysisScheduler({ ...schedulerAt(50, 60), status: 'overdue' }, now), false);
});
