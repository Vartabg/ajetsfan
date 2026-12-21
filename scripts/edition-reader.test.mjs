import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { serverModule } from './server-test-module.mjs';
import * as analysis from '../src/lib/analysis-envelope.mjs';
import * as football from '../src/lib/football-envelope.mjs';
import * as coordinator from '../src/lib/football-refresh-coordinator.mjs';
import * as refresh from './refresh-football.mjs';

const data = async (name) => JSON.parse(await readFile(new URL('../public/data/' + name + '.json', import.meta.url), 'utf8'));
const [current, coverage] = await Promise.all(['current', 'coverage'].map(data));
const baked = { schemaVersion: 1, current, coverage, live: null,
  scheduleCheck: { source: current.sources.schedule, status: 'ready', checkedAt: current.checkedAt, attemptedAt: current.checkedAt } };
const start = Date.parse(current.checkedAt);
const stamp = (offset) => new Date(start + offset).toISOString();
const edition = (offset) => ({ ...baked, current: { ...current, checkedAt: stamp(offset) },
  scheduleCheck: { ...baked.scheduleCheck, checkedAt: stamp(offset), attemptedAt: stamp(offset) } });
const footballRecord = (offset) => ({ etag: '"' + offset + '"',
  value: football.footballEnvelope(edition(offset), new Date(start + offset), new Date(start + offset + 100)) });
const analysisRecord = (offset) => ({ etag: '"' + offset + '"', value: analysis.analysisEnvelope({
  season: current.season, analytics: null, rankings: null, nextgen: null, games: [], curves: {},
  current: { analysisCheck: { status: 'ready', checkedAt: stamp(offset), attemptedAt: stamp(offset) },
    latestAnalyzedGameId: null, analysisUpdatedAt: null },
}, { startedAt: new Date(start + offset), completedAt: new Date(start + offset + 100) }) });

function fixture(t) {
  let time = start;
  t.mock.method(Date, 'now', () => time);
  const env = { BLOB_STORE_ID: 'store-a', VERCEL_ENV: 'production' };
  const reads = [], replies = [];
  const state = { env, reads, replies, baked, advance: (ms) => { time += ms; } };
  const stubs = {
    react: { cache: (fn) => fn }, 'next/server': {}, './hosted-football-refresh': {},
    './analysis-envelope.mjs': analysis, './football-envelope.mjs': football,
    './football-refresh-coordinator.mjs': coordinator, '../../scripts/refresh-football.mjs': refresh,
    './football-snapshot': { loadBakedFootball: async () => state.baked },
    './media-blob-store': { async readEditionBlob(path, tag) {
      reads.push([path, tag]);
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply() : reply;
    } },
  };
  return Object.assign(state, serverModule('load-analysis', stubs, env), serverModule('load-football', stubs, env));
}

test('analysis coalesces warm reads through 30s, keeps the publication clock on 304 and sees a changed 200', async (t) => {
  const f = fixture(t), first = analysisRecord(1000), second = analysisRecord(60_000);
  f.replies.push(first, 'unchanged', second);
  const pending = f.loadAnalysisState();
  assert.equal(f.loadAnalysisState(), pending);
  const state = await pending;
  assert.equal(state.mode, 'runtime');
  assert.equal(state.edition, first.value);
  f.advance(29_999);
  assert.equal(await f.loadAnalysisState(), state);
  f.advance(1);
  const unchanged = await f.loadAnalysisState();
  assert.equal(unchanged.edition.updatedAt, stamp(1100));
  assert.equal(unchanged.edition, first.value);
  f.advance(30_000);
  assert.equal((await f.loadAnalysisState()).edition, second.value);
  assert.deepEqual(f.reads, [undefined, first.etag, first.etag].map((etag) => [f.ANALYSIS_EDITION_PATH, etag]));
});

test('football reselects on 304 after 15s, retains original runtime clocks and picks up a new schedule', async (t) => {
  const f = fixture(t), first = footballRecord(1000), second = footballRecord(30_000);
  f.replies.push(first, 'unchanged', second);
  const initial = await f.loadFootballState();
  assert.equal(initial.mode, 'runtime');
  assert.equal(initial.runtimeSchedule, true);
  f.baked = structuredClone(edition(10_000));
  f.baked.coverage.news.status = 'retained';
  f.baked.coverage.news.attemptedAt = stamp(10_000);
  f.advance(14_999);
  assert.equal(await f.loadFootballState(), initial);
  f.advance(1);
  const selected = await f.loadFootballState();
  assert.equal(selected.mode, 'runtime');
  assert.equal(selected.runtimeSchedule, false);
  assert.equal(selected.edition.current.checkedAt, stamp(10_000));
  assert.equal(selected.updatedAt, initial.updatedAt);
  assert.equal(selected.durationMs, initial.durationMs);
  assert.equal(selected.revision, football.footballRevision(selected.edition));
  assert.notEqual(selected.revision, initial.revision);
  f.advance(15_000);
  const latest = await f.loadFootballState();
  assert.equal(latest.updatedAt, second.value.updatedAt);
  assert.equal(latest.runtimeSchedule, true);
  assert.deepEqual(f.reads, [undefined, first.etag, first.etag].map((etag) => [football.FOOTBALL_EDITION_PATH, etag]));
});

test('invalid or absent data and interrupted reads preserve the prior validated version and allow recovery', async (t) => {
  const f = fixture(t), first = analysisRecord(1000);
  f.replies.push(first, { etag: '"invalid"', value: { ...first.value, season: 2 } }, null, new Error('timeout'), 'unchanged');
  assert.equal((await f.loadAnalysisState()).mode, 'runtime');
  for (const mode of ['fallback', 'fallback', 'fallback', 'runtime']) {
    f.advance(30_000);
    const state = await f.loadAnalysisState();
    assert.equal(state.mode, mode);
    assert.equal(state.edition, first.value);
    assert.equal(f.reads.at(-1)[1], first.etag);
  }
});

test('a new store cannot inherit pending work, validators or fallback data even within the reuse window', async (t) => {
  const f = fixture(t), first = analysisRecord(1000), second = analysisRecord(2000);
  const delayed = Promise.withResolvers(), started = Promise.withResolvers();
  f.replies.push(first, () => { started.resolve(); return delayed.promise; }, new Error('timeout'), second, 'unchanged');
  await f.loadAnalysisState();
  f.advance(30_000);
  const stale = f.loadAnalysisState();
  await started.promise;
  f.env.BLOB_STORE_ID = 'store-b';
  const failed = await f.loadAnalysisState();
  assert.equal(failed.mode, 'fallback');
  assert.equal(failed.edition, null);
  f.clearAnalysisReadCache();
  assert.equal((await f.loadAnalysisState()).edition, second.value);
  delayed.resolve(first);
  await stale;
  f.advance(30_000);
  assert.equal((await f.loadAnalysisState()).edition, second.value);
  assert.deepEqual(f.reads.map((read) => read[1]), [undefined, first.etag, undefined, undefined, second.etag]);
});

test('clearing a pending football read prevents late completion from replacing a newer source', async (t) => {
  const f = fixture(t), newer = footballRecord(5000), delayed = Promise.withResolvers();
  const started = Promise.withResolvers();
  f.replies.push(() => { started.resolve(); return delayed.promise; }, newer, 'unchanged', new Error('timeout'));
  const stale = f.loadFootballState();
  await started.promise;
  f.clearFootballReadCache();
  assert.equal((await f.loadFootballState()).updatedAt, newer.value.updatedAt);
  delayed.resolve(footballRecord(1000));
  await stale;
  f.advance(15_000);
  assert.equal((await f.loadFootballState()).updatedAt, newer.value.updatedAt);
  f.advance(15_000);
  const fallback = await f.loadFootballState();
  assert.equal(fallback.mode, 'fallback');
  assert.equal(fallback.updatedAt, newer.value.updatedAt);
  assert.deepEqual(f.reads.map((read) => read[1]), [undefined, undefined, newer.etag, newer.etag]);
});

test('preview uses the compiled snapshot, and older seasons cannot seed the next private read', async (t) => {
  const f = fixture(t);
  f.replies.push(footballRecord(1000), footballRecord(2000), footballRecord(3000));
  assert.equal((await f.loadFootballState()).mode, 'runtime');
  f.env.VERCEL_ENV = 'preview';
  const preview = await f.loadFootballState();
  assert.equal(preview.mode, 'snapshot');
  assert.equal(preview.edition, baked);
  f.env.VERCEL_ENV = 'production';
  f.baked = { ...baked, current: { ...current, season: current.season + 1 } };
  assert.equal((await f.loadFootballState()).mode, 'fallback');
  f.baked = baked;
  f.advance(15_000);
  assert.equal((await f.loadFootballState()).mode, 'runtime');
  assert.deepEqual(f.reads.map((read) => read[1]), [undefined, undefined, undefined]);
});
