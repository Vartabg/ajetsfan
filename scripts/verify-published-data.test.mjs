import test from 'node:test';
import assert from 'node:assert/strict';
import { publicSiteOrigin, verifyPublishedData } from './verify-published-data.mjs';

const expected = { season: 2026, checkedAt: '2026-09-30T12:00:00.000Z' };
const healthy = (edition = expected) => ({ ...edition, status: 'healthy',
  feeds: Object.fromEntries(['results', 'news', 'roster', 'stats', 'analysis', 'media', 'rankings', 'nextgen', 'trades'].map((name) => [name, { status: 'ready', checkedAt: edition.checkedAt }])) });
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
const options = { origin: 'https://jets-fan.example', expected, intervalMs: 0 };

test('deployment verification waits through an old deployment and missing health route for the exact edition', async () => {
  const replies = [response(healthy({ ...expected, checkedAt: '2026-09-29T12:00:00.000Z' })), new Response('Not found', { status: 404 }), response(healthy())];
  const requests = [], pauses = [], attempts = [];
  const result = await verifyPublishedData({ ...options, attempts: 3,
    fetcher: async (url, init) => { requests.push({ url, init }); return replies.shift(); },
    pause: async (ms) => pauses.push(ms), onAttempt: (value) => attempts.push(value),
  });
  assert.equal(result.attempts, 3);
  assert.equal(result.checkedAt, expected.checkedAt);
  assert.deepEqual(result.degradedFeeds, []);
  assert.equal(pauses.length, 2);
  assert.equal(attempts.length, 2);
  assert.equal(requests[0].url, 'https://jets-fan.example/api/health');
  assert.equal(requests[0].init.cache, 'no-store');
  assert.equal(requests[0].init.redirect, 'error');
  assert.equal(requests[0].init.credentials, 'omit');
});

test('a permanently healthy old edition fails instead of falsely reporting publication success', async () => {
  let calls = 0, pauses = 0;
  await assert.rejects(verifyPublishedData({ ...options, attempts: 3,
    fetcher: async () => { calls++; return response(healthy({ ...expected, season: 2025 })); }, pause: async () => pauses++,
  }), /after 3 attempts: deployed edition differs/);
  assert.equal(calls, 3);
  assert.equal(pauses, 2);
});

test('a media publication with unchanged successful timestamps waits for its exact pushed commit', async () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  const olderCommit = 'abcdef0123456789abcdef0123456789abcdef0123';
  const publication = { ...expected, commit, feeds: { media: expected.checkedAt }, mediaSources: { 'wfan-videos': expected.checkedAt } };
  const health = (deployedCommit) => ({ ...healthy(), ...(deployedCommit !== undefined ? { commit: deployedCommit } : {}),
    mediaSources: { 'wfan-videos': { checkedAt: expected.checkedAt, status: 'ready' } },
  });
  // A failed refresh still changes attemptedAt/status and creates a new commit.
  // Successful-check timestamps alone cannot identify that published snapshot.
  for (const deployedCommit of [undefined, null, olderCommit]) {
    await assert.rejects(verifyPublishedData({ ...options, expected: publication, attempts: 1,
      fetcher: async () => response(health(deployedCommit)),
    }), /deployed commit differs/);
  }
  const retained = health(commit);
  retained.status = 'degraded';
  retained.feeds.media.status = 'retained';
  retained.mediaSources['wfan-videos'].status = 'retained';
  const replies = [response(health(olderCommit)), response(retained, 503)];
  const attempts = [], pauses = [];
  const result = await verifyPublishedData({ ...options, expected: publication, attempts: 2,
    fetcher: async () => replies.shift(), pause: async (ms) => pauses.push(ms), onAttempt: (value) => attempts.push(value),
  });
  assert.equal(result.attempts, 2);
  assert.equal(result.checkedAt, expected.checkedAt);
  assert.deepEqual(result.degradedFeeds, [{ name: 'media', status: 'retained' }]);
  assert.equal(attempts.length, 1);
  assert.match(attempts[0].issue, /deployed commit differs/);
  assert.equal(pauses.length, 1);
});

test('optional expected commits require a full Git SHA without exposing invalid values', async () => {
  for (const commit of [null, 1, '', 'abc123', 'secret-invalid-commit', 'g'.repeat(40)]) {
    await assert.rejects(verifyPublishedData({ ...options, expected: { ...expected, commit }, attempts: 1 }),
      (error) => /full Git SHA/.test(error.message) && !/secret-invalid-commit/.test(error.message));
  }
});

test('fresh scores cannot conceal older deployed media, ranks, tracking or trade snapshots', async () => {
  const fullExpected = { ...expected, feeds: { media: expected.checkedAt, rankings: expected.checkedAt, nextgen: expected.checkedAt, trades: expected.checkedAt }, mediaSources: { 'jets-news': expected.checkedAt } };
  for (const name of Object.keys(fullExpected.feeds)) {
    const health = healthy();
    health.mediaSources = { 'jets-news': { checkedAt: expected.checkedAt, status: 'ready' } };
    health.feeds[name].checkedAt = '2026-09-29T12:00:00.000Z';
    await assert.rejects(verifyPublishedData({ ...options, expected: fullExpected, attempts: 1, fetcher: async () => response(health) }), /source snapshot differs/);
  }
  const health = healthy();
  health.mediaSources = { 'jets-news': { checkedAt: '2026-09-29T12:00:00.000Z', status: 'ready' } };
  await assert.rejects(verifyPublishedData({ ...options, expected: fullExpected, attempts: 1, fetcher: async () => response(health) }), /source snapshot differs/);
  health.mediaSources['jets-news'].checkedAt = expected.checkedAt;
  assert.equal((await verifyPublishedData({ ...options, expected: fullExpected, attempts: 1, fetcher: async () => response(health) })).status, 'healthy');
});

test('the exact deployed edition with retained analysis is accepted and reports the degraded source', async () => {
  const health = healthy();
  health.status = 'degraded';
  health.feeds.analysis = { status: 'retained', checkedAt: '2026-09-29T12:00:00.000Z' };
  const result = await verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(health, 503) });
  assert.equal(result.status, 'degraded');
  assert.deepEqual(result.degradedFeeds, [{ name: 'analysis', status: 'retained' }]);
});

test('matching top-level edition cannot conceal stale or inconsistent results', async () => {
  for (const resultFeed of [{ status: 'overdue', checkedAt: expected.checkedAt }, { status: 'ready', checkedAt: '2026-09-29T12:00:00.000Z' }]) {
    const health = healthy();
    health.status = 'degraded'; health.feeds.results = resultFeed;
    await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(health, 503) }), /unavailable or overdue results/);
  }
});

test('invalid health JSON, missing feeds and incorrect health statuses never verify', async () => {
  const fixtures = [null, { ...expected, status: 'healthy' }, { ...healthy(), season: '2026' }, { ...healthy(), status: 'anything' }];
  for (const fixture of fixtures) {
    await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(fixture) }), /invalid health response/);
  }
  const invalidFeed = healthy(); invalidFeed.feeds.news.checkedAt = '2026-02-30T12:00:00.000Z';
  await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(invalidFeed) }), /invalid health response/);
  const misleadingHealth = healthy(); misleadingHealth.feeds.analysis = { status: 'retained', checkedAt: null };
  await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(misleadingHealth) }), /invalid health response/);
  await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => new Response('<html>login page</html>') }), /invalid health response/);
  await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => { throw new Error('secret upstream auth detail'); } }), (error) =>
    /health endpoint unavailable/.test(error.message) && !/secret/.test(error.message));
});

test('public origin validation rejects insecure or secret-bearing URLs without echoing them', () => {
  for (const url of ['not an origin', 'http://jets-fan.example', 'https://user:secret@jets-fan.example', 'https://jets-fan.example/api/health', 'https://jets-fan.example?secret=token', 'https://jets-fan.example#token']) {
    assert.throws(() => publicSiteOrigin(url), (error) => /PUBLIC_SITE_URL/.test(error.message) && !/secret|token/.test(error.message));
  }
  assert.equal(publicSiteOrigin('https://jets-fan.example/'), 'https://jets-fan.example');
  assert.throws(() => publicSiteOrigin('http://127.0.0.1:3108'), /HTTPS origin/);
  assert.equal(publicSiteOrigin('http://127.0.0.1:3108', { allowLoopback: true }), 'http://127.0.0.1:3108');
  assert.throws(() => publicSiteOrigin('http://jets-fan.example', { allowLoopback: true }), /HTTPS origin/);
});

test('loopback health checks require explicit test opt-in and still match the exact edition', async () => {
  const result = await verifyPublishedData({ ...options, origin: 'http://localhost:3108', allowLoopback: true, attempts: 1, fetcher: async () => response(healthy()) });
  assert.equal(result.checkedAt, expected.checkedAt);
  await assert.rejects(verifyPublishedData({ ...options, expected: { season: 2026, checkedAt: 'yesterday' } }), /valid season and checkedAt/);
  await assert.rejects(verifyPublishedData({ ...options, attempts: 100 }), /bounded limits/);
});

test('newer runtime media verifies without relaxing the exact football edition or source minimums', async () => {
  const fullExpected = { ...expected, feeds: { media: expected.checkedAt }, mediaSources: { 'wfan-videos': expected.checkedAt } };
  const later = '2026-09-30T12:10:00.000Z';
  const health = { ...healthy(), mediaScheduler: { mode: 'runtime', status: 'ready', updatedAt: later },
    mediaSources: { 'wfan-videos': { status: 'ready', checkedAt: later } } };
  health.feeds.media.checkedAt = later;
  assert.equal((await verifyPublishedData({ ...options, expected: fullExpected, attempts: 1, fetcher: async () => response(health) })).status, 'healthy');
  health.mediaSources['wfan-videos'].checkedAt = '2026-09-30T11:59:00.000Z';
  await assert.rejects(verifyPublishedData({ ...options, expected: fullExpected, attempts: 1, fetcher: async () => response(health) }), /source snapshot differs/);
});

test('one outlet blocking the live site does not fail a publication, while an outage or another old outlet does', async () => {
  const earlier = '2026-09-29T12:00:00.000Z', later = '2026-09-30T12:10:00.000Z';
  const fullExpected = { ...expected, feeds: { media: expected.checkedAt },
    mediaSources: { 'jets-x-factor': expected.checkedAt, 'wfan-videos': expected.checkedAt } };
  const health = { ...healthy(), mediaScheduler: { mode: 'runtime', status: 'ready', updatedAt: later },
    mediaSources: { 'jets-x-factor': { status: 'overdue', checkedAt: earlier }, 'wfan-videos': { status: 'ready', checkedAt: later } } };
  health.feeds.media.checkedAt = earlier;
  const verify = (status = 200) => verifyPublishedData({ ...options, expected: fullExpected, attempts: 1, fetcher: async () => response(health, status) });
  const result = await verify();
  assert.deepEqual(result.degradedFeeds, []);
  assert.equal(result.lateOutlet, 'jets-x-factor');
  health.mediaSources['wfan-videos'].checkedAt = earlier;
  await assert.rejects(verify(), /source snapshot differs/);
  health.mediaSources['wfan-videos'].status = 'overdue';
  health.feeds.media.status = 'overdue';
  health.mediaScheduler.status = 'degraded';
  health.status = 'degraded';
  await assert.rejects(verify(503), /runtime media delivery/);
});

test('a fresh baked fallback cannot falsely verify an unavailable runtime scheduler', async () => {
  const health = { ...healthy(), status: 'degraded', mediaScheduler: { mode: 'fallback', status: 'unavailable', updatedAt: null } };
  await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(health, 503) }), /runtime media delivery/);
});

test('hosted football advances independently while commit and individual checks stay required', async () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  const later = '2026-09-30T12:10:00.000Z';
  const publication = { ...expected, commit, feeds: { news: expected.checkedAt, stats: expected.checkedAt } };
  const health = { ...healthy({ ...expected, checkedAt: later }), commit,
    footballScheduler: { mode: 'runtime', status: 'ready', updatedAt: later } };
  assert.equal((await verifyPublishedData({ ...options, expected: publication, attempts: 1, fetcher: async () => response(health) })).checkedAt, later);
  health.feeds.stats.checkedAt = '2026-09-29T12:00:00.000Z';
  await assert.rejects(verifyPublishedData({ ...options, expected: publication, attempts: 1, fetcher: async () => response(health) }), /source snapshot differs/);
  health.feeds.stats.checkedAt = later;
  health.commit = 'abcdef0123456789abcdef0123456789abcdef0123';
  await assert.rejects(verifyPublishedData({ ...options, expected: publication, attempts: 1, fetcher: async () => response(health) }), /deployed commit differs/);
});

test('compiled fallback cannot conceal an unavailable hosted football scheduler', async () => {
  const health = { ...healthy(), status: 'degraded', footballScheduler: { mode: 'fallback', status: 'unavailable', updatedAt: null } };
  await assert.rejects(verifyPublishedData({ ...options, attempts: 1, fetcher: async () => response(health, 503) }), /runtime football delivery/);
});
