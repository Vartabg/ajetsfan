import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as evidence from '../src/lib/football-evidence.mjs';
import { serverModule } from './server-test-module.mjs';

const current = JSON.parse(await fs.readFile('public/data/current.json', 'utf8'));

function fixture(season = current.season) {
  const calls = { football: 0, analysis: 0 };
  const opened = new Set();
  const missing = new Set();
  const readers = serverModule('load-snaps', {
    './football-evidence.mjs': evidence,
    './load-football': { loadFootballState() { calls.football++; return { edition: { current } }; } },
    './load-analysis': { loadAnalysisState() { calls.analysis++; return { edition: null }; } },
    './media-blob-store': {},
    './load-coverage': {},
    'node:fs/promises': { ...fs, async stat(file, options) {
      const year = Number(file.match(/snaps\/(\d+)\.json\.gz$/)?.[1]);
      if (year) opened.add(year);
      if (missing.has(year)) throw Object.assign(new Error('Missing pack'), { code: 'ENOENT' });
      return fs.stat(file, options);
    } },
  }, { ARCHIVE_SEASON: String(season) });
  return { ...readers, calls, opened, missing };
}

test('cold and warm historical comparisons never consult live editions or open later seasons', async () => {
  const { loadChartedSnapGame, loadComparisonGames, calls, opened } = fixture();
  for (let i = 0; i < 2; i++) {
    const game = await loadChartedSnapGame('2022_02_NYJ_CLE');
    const result = await loadComparisonGames(game);
    assert.ok(result.earlier.length > 370);
    assert.ok(result.earlier.every(previous => previous.date < game.date));
    assert.equal(result.unavailable, 0);
    assert.equal(Math.max(...opened), 2022);
    assert.deepEqual(calls, { football: 0, analysis: 0 });
  }
});

test('current-season and unredirected provider comparisons both consult live editions', async () => {
  const { loadComparisonGames, calls } = fixture(2000);
  for (const [id, source] of [['2000_01_NYJ_GB', 'nflverse'], ['1999_02_NYJ_BUF', 'espn']]) {
    const before = { ...calls };
    await loadComparisonGames({ id, date: '2000-09-03', source });
    assert.ok(calls.football > before.football && calls.analysis > before.analysis);
  }
});

test('the first game has empty history, missing optional packs remain retryable and required failures throw', async () => {
  const { loadSnapGame, loadComparisonGames, missing } = fixture();
  const first = await loadSnapGame('1999_01_NE_NYJ');
  const empty = await loadComparisonGames(first);
  assert.equal(empty.earlier.length, 0);
  assert.equal(empty.unavailable, 0);
  const second = await loadSnapGame('1999_02_NYJ_BUF');
  const later = await loadSnapGame('2000_02_NE_NYJ');
  const complete = await loadComparisonGames(later);
  missing.add(1999);
  await assert.rejects(loadSnapGame(first.id), /Missing pack/);
  assert.equal(await loadComparisonGames(second), null);
  const partial = await loadComparisonGames(later);
  assert.equal(partial.unavailable, complete.earlier.filter(game => game.id.startsWith('1999_')).length);
  assert.equal(partial.earlier.length + partial.unavailable, complete.earlier.length);
  missing.clear();
  assert.equal((await loadComparisonGames(second)).earlier.length, 1);
});
