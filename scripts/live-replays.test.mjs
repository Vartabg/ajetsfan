import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { snapGamePath } from '../src/lib/snap-edition.mjs';
import { serverModule } from './server-test-module.mjs';

// A finished season stands in for the current one, so live data cannot change what these check.
const season = 2025;
const games = JSON.parse(gunzipSync(await fs.readFile(`public/data/snaps/${season}.json.gz`))).games;
const newest = games.at(-1), packed = games.slice(0, -1);
const entry = (game) => ({ path: snapGamePath(game), date: game.date, jetsScore: game.final[0], oppScore: game.final[1] });
const fixture = (game) => ({ id: game.id, season, week: Number(game.id.split('_')[1]), seasonType: 'REG', date: game.date, atHome: game.home,
  opponent: game.opponent, opponentDisplay: game.opponent, jetsScore: game.final[0], oppScore: game.final[1] });

function site({ live = {}, blobs = {}, fixtures = games } = {}) {
  const reads = [], warnings = [];
  const pack = gzipSync(JSON.stringify({ schemaVersion: 1, season, games: packed }));
  const readers = serverModule('load-snaps', {
    './load-published-pages': { loadPublishedGames: async () => fixtures.map(fixture) },
    './load-analysis': { loadAnalysisState: async () => ({ mode: 'runtime', edition: { season, snaps: { games: live } } }) },
    './media-blob-store': { readMediaBlob: async (pathname) => { reads.push(pathname); return blobs[pathname] ? { value: structuredClone(blobs[pathname]), etag: '"1"' } : null; } },
    'node:fs/promises': { ...fs, stat: async () => ({ ino: 1n, size: 1n, mtimeNs: 1n }), readFile: async () => pack },
  }, { ARCHIVE_SEASON: String(season) }, { warn: (...args) => warnings.push(args) });
  return { ...readers, reads, warnings };
}

test('a finished game replays from the live edition before the daily archive carries it', async () => {
  const live = Object.fromEntries(games.map((game) => [game.id, entry(game)]));
  const { loadSnapGame, loadReplayIds, loadStudySeason, reads } = site({ live, blobs: { [live[newest.id].path]: newest } });
  assert.equal(JSON.stringify(await loadSnapGame(newest.id)), JSON.stringify(newest));
  assert.equal((await loadSnapGame(packed[0].id)).id, packed[0].id);
  assert.deepEqual([...await loadReplayIds()].sort(), games.map((game) => game.id).sort());
  assert.equal((await loadStudySeason(season)).length, games.length);
  assert.deepEqual(reads, [live[newest.id].path], 'archived copies are not fetched again and the new one is fetched once');
});

test('a corrected play in the live edition replaces the archived copy', async () => {
  const corrected = structuredClone(packed[0]); corrected.plays[0].description = 'Corrected description.';
  const { loadSnapGame } = site({ live: { [corrected.id]: entry(corrected) }, blobs: { [snapGamePath(corrected)]: corrected } });
  assert.equal((await loadSnapGame(corrected.id)).plays[0].description, 'Corrected description.');
});

test('missing or altered files never reach readers, and a later read can recover', async () => {
  const live = { [newest.id]: entry(newest), [packed[0].id]: { ...entry(packed[0]), path: `analysis/v1/snaps/${'0'.repeat(64)}.json` } };
  const altered = structuredClone(newest); altered.plays[0].description = 'Altered.';
  const blobs = { [live[newest.id].path]: altered };
  const { loadSnapGame, loadReplayIds, warnings } = site({ live, blobs });
  assert.equal(await loadSnapGame(newest.id), null);
  assert.equal((await loadSnapGame(packed[0].id)).id, packed[0].id, 'the archived copy still serves');
  assert.deepEqual([...await loadReplayIds()].sort(), packed.map((game) => game.id).sort(), 'only the unreadable new replay is left out');
  assert.ok(warnings.length);
  blobs[live[newest.id].path] = newest;
  assert.equal((await loadSnapGame(newest.id)).id, newest.id);
});

test('a replay that disagrees with the official result stays hidden', async () => {
  const wrong = { ...structuredClone(newest), final: [newest.final[0] + 1, newest.final[1]] };
  const { loadSnapGame } = site({ live: { [newest.id]: entry(wrong) }, blobs: { [snapGamePath(wrong)]: wrong } });
  assert.equal(await loadSnapGame(newest.id), null);
});
