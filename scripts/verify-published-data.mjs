import { appendFile, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { freshAnalysisScheduler, verifiedRetainedNextGen } from './verify-analysis-source.mjs';
import { singleLateOutlet } from '../src/lib/media-outlet-health.mjs';
import { isNextGenCollection } from '../src/lib/nextgen-stats.ts';

const runCommand = promisify(execFile);

const FEEDS = ['results', 'news', 'roster', 'stats', 'analysis', 'media', 'rankings', 'nextgen', 'trades'];
const FEED_STATES = new Set(['ready', 'retained', 'unavailable', 'overdue', 'unknown']);
const HEALTH_STATES = new Set(['healthy', 'degraded', 'unavailable']);
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const timestamp = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().replace('.000Z', 'Z') === value.replace('.000Z', 'Z');

export class DeploymentVerificationError extends Error {}

export function publicSiteOrigin(value, { allowLoopback = false } = {}) {
  let url;
  try { url = new URL(value); }
  catch { throw new DeploymentVerificationError('PUBLIC_SITE_URL must be a valid HTTPS origin.'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(allowLoopback && loopback && url.protocol === 'http:')) ||
    url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new DeploymentVerificationError('PUBLIC_SITE_URL must be an HTTPS origin without credentials, a path, query, or fragment.');
  }
  return url.origin;
}

function validHealth(value, status) {
  if (!record(value) || !Number.isInteger(value.season) || value.season < 1999 || value.season > 2200 ||
    !timestamp(value.checkedAt) || !HEALTH_STATES.has(value.status) || !record(value.feeds)) return false;
  if ((status === 200) !== (value.status === 'healthy')) return false;
  const feedsValid = FEEDS.every((name) => {
    const feed = value.feeds[name];
    return record(feed) && FEED_STATES.has(feed.status) && (feed.checkedAt === null || timestamp(feed.checkedAt)) &&
      (!['ready', 'overdue'].includes(feed.status) || timestamp(feed.checkedAt));
  });
  return feedsValid && (value.status !== 'healthy' || FEEDS.every((name) => value.feeds[name].status === 'ready'));
}

/** Match the exact publication, rather than mistaking a healthy older deployment for success. */
export async function verifyPublishedData({
  origin, expected, fetcher = fetch, pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  attempts = 16, intervalMs = 15_000, timeoutMs = 10_000, allowLoopback = false, onAttempt = () => {}, now = Date.now,
}) {
  const site = publicSiteOrigin(origin, { allowLoopback });
  if (!record(expected) || !Number.isInteger(expected.season) || expected.season < 1999 || expected.season > 2200 || !timestamp(expected.checkedAt)) {
    throw new DeploymentVerificationError('The local publication must include a valid season and checkedAt.');
  }
  if (expected.commit !== undefined && (typeof expected.commit !== 'string' || !/^[a-f0-9]{40}$/.test(expected.commit))) {
    throw new DeploymentVerificationError('The expected deployment commit must be a full Git SHA.');
  }
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 30 || !Number.isInteger(intervalMs) || intervalMs < 0 || intervalMs > 30_000 ||
    !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) {
    throw new DeploymentVerificationError('Deployment verification retry settings are outside their bounded limits.');
  }
  let issue = 'health endpoint unavailable';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response, health;
    try {
      response = await fetcher(`${site}/api/health`, {
        cache: 'no-store', redirect: 'error', credentials: 'omit',
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (![200, 503].includes(response.status)) issue = 'health endpoint unavailable';
      else {
        try {
          health = await response.json();
          issue = validHealth(health, response.status) ? 'deployed edition differs from the local publication' : 'invalid health response';
        } catch { issue = 'invalid health response'; }
      }
    } catch { issue = 'health endpoint unavailable'; }
    const runtimeFootball = health?.footballScheduler?.mode === 'runtime' && health?.footballScheduler?.status === 'ready'
      && timestamp(health?.footballScheduler?.updatedAt);
    const newer = (actual, minimum) => timestamp(actual) && timestamp(minimum) && Date.parse(actual) >= Date.parse(minimum);
    if (health && validHealth(health, response.status) && health.season === expected.season
      && (health.checkedAt === expected.checkedAt || runtimeFootball && newer(health.checkedAt, expected.checkedAt))) {
      if (expected.commit !== undefined && health.commit !== expected.commit) {
        issue = 'deployed commit differs from the local publication';
        onAttempt({ attempt, attempts, issue });
        if (attempt < attempts) await pause(intervalMs);
        continue;
      }
      if (health.mediaScheduler && !['not_configured', 'ready'].includes(health.mediaScheduler.status)) {
        issue = 'runtime media delivery is unavailable or overdue';
        onAttempt({ attempt, attempts, issue });
        if (attempt < attempts) await pause(intervalMs);
        continue;
      }
      if (health.footballScheduler && !['not_configured', 'ready'].includes(health.footballScheduler.status)) {
        issue = 'runtime football delivery is unavailable or overdue';
        onAttempt({ attempt, attempts, issue });
        if (attempt < attempts) await pause(intervalMs);
        continue;
      }
      // Hosted editions advance independently; require the exact deployed commit and
      // every source's own successful minimum, never only a fresh top-level clock.
      const runtimeMedia = health.mediaScheduler?.mode === 'runtime' && health.mediaScheduler?.status === 'ready'
        && timestamp(health.mediaScheduler?.updatedAt);
      const mediaMatches = (actual, checkedAt) => actual === checkedAt || runtimeMedia
        && timestamp(actual) && timestamp(checkedAt) && Date.parse(actual) >= Date.parse(checkedAt);
      // An outlet that blocks the site can still answer this runner, so its committed check may be
      // newer than the live one. Every other outlet must still meet its own minimum.
      const lateOutlet = runtimeMedia && health.feeds.media.status === 'ready' ? singleLateOutlet(health.mediaSources) : null;
      const runtimeAnalysis = freshAnalysisScheduler(health.analysisScheduler, now());
      if (health.analysisScheduler && !runtimeAnalysis && !(health.analysisScheduler.mode === 'snapshot' && health.analysisScheduler.status === 'not_configured')) {
        issue = 'runtime analysis delivery is unavailable or overdue';
        onAttempt({ attempt, attempts, issue });
        if (attempt < attempts) await pause(intervalMs);
        continue;
      }
      const analysisCheck = (name) => runtimeAnalysis && health.feeds[name]?.status === 'ready'
        && (health.feeds[name].checkedAt === expected.feeds?.[name] || newer(health.analysisScheduler.updatedAt, health.feeds[name].checkedAt));
      let retainedNextGen = false;
      if (runtimeAnalysis && health.feeds.nextgen.status === 'retained' && expected.feeds?.nextgen
        && newer(health.feeds.nextgen.checkedAt, expected.feeds.nextgen)) {
        retainedNextGen = await verifiedRetainedNextGen({ expected: expected.nextgen, health: { ...health.feeds.nextgen, season: health.season },
          scheduler: health.analysisScheduler, site, fetcher, timeoutMs });
      }
      const matches = (name, actual, minimum) => {
        if (runtimeAnalysis && ['analysis', 'rankings', 'nextgen'].includes(name)) {
          return (analysisCheck(name) || name === 'nextgen' && retainedNextGen) && newer(actual, minimum);
        }
        return actual === minimum || ['results', 'news', 'roster', 'stats'].includes(name) && runtimeFootball && newer(actual, minimum);
      };
      if (expected.feeds && Object.entries(expected.feeds).some(([name, checkedAt]) => name === 'media'
        ? !(lateOutlet && expected.mediaSources) && !mediaMatches(health.feeds[name]?.checkedAt, checkedAt) : !matches(name, health.feeds[name]?.checkedAt, checkedAt))
        || expected.mediaSources && Object.entries(expected.mediaSources).some(([name, checkedAt]) => name !== lateOutlet && !mediaMatches(health.mediaSources?.[name]?.checkedAt, checkedAt))) {
        issue = 'a deployed source snapshot differs from the local publication';
        onAttempt({ attempt, attempts, issue });
        if (attempt < attempts) await pause(intervalMs);
        continue;
      }
      if (health.feeds.results.status === 'ready' && matches('results', health.feeds.results.checkedAt, expected.checkedAt)) {
        return { attempts: attempt, season: health.season, checkedAt: health.checkedAt, status: health.status,
          degradedFeeds: FEEDS.filter((name) => health.feeds[name].status !== 'ready').map((name) => ({ name, status: health.feeds[name].status })),
          lateOutlet: singleLateOutlet(health.mediaSources) };
      }
      issue = 'the expected edition has unavailable or overdue results';
    }
    onAttempt({ attempt, attempts, issue });
    if (attempt < attempts) await pause(intervalMs);
  }
  throw new DeploymentVerificationError(`Published edition could not be verified after ${attempts} attempts: ${issue}.`);
}

async function main() {
  const { values } = parseArgs({ options: { origin: { type: 'string' } }, allowPositionals: false });
  const expected = JSON.parse(await readFile(path.join(process.cwd(), 'public', 'data', 'current.json'), 'utf8'));
  const { stdout } = await runCommand('git', ['rev-parse', 'HEAD'], { cwd: process.cwd(), timeout: 10_000, maxBuffer: 1024 });
  expected.commit = stdout.trim();
  const [media, rankings, nextgen, trades] = await Promise.all(['media', 'season-rankings', 'nextgen-stats', 'draft-trades'].map(async (name) =>
    JSON.parse(await readFile(path.join(process.cwd(), 'public/data', `${name}.json`), 'utf8'))));
  const mediaChecks = media.sources.map((source) => source.checkedAt);
  expected.feeds = {
    analysis: expected.analysisCheck?.checkedAt ?? null,
    media: mediaChecks.some((check) => check === null) ? null : mediaChecks.sort()[0],
    rankings: rankings.seasons.find((season) => season.year === expected.season)?.checkedAt ?? null,
    nextgen: nextgen.checkedAt, trades: trades.checkedAt,
  };
  if (!isNextGenCollection(nextgen)) throw new DeploymentVerificationError('The local tracking publication is invalid.');
  expected.nextgen = nextgen;
  expected.mediaSources = Object.fromEntries(media.sources.map((source) => [source.id, source.checkedAt]));
  const result = await verifyPublishedData({ origin: values.origin, expected,
    onAttempt: ({ attempt, attempts, issue }) => console.log(`Deployment check ${attempt}/${attempts}: ${issue}.`),
  });
  const sourceHealth = result.degradedFeeds.length
    ? `Source health is degraded: ${result.degradedFeeds.map(({ name, status }) => `${name} ${status}`).join(', ')}.`
    : 'All feeds are ready.';
  const outlet = result.lateOutlet ? ` One media outlet is behind: ${result.lateOutlet}.` : '';
  const message = `Published ${result.season} edition verified at ${result.checkedAt}. ${sourceHealth}${outlet}`;
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
  if (result.degradedFeeds.some(({ name, status }) => status === 'overdue' || ['media', 'rankings', 'nextgen', 'trades'].includes(name) && ['unavailable', 'unknown'].includes(status))) {
    throw new DeploymentVerificationError('Edition deployed, but an automatic source is unavailable or overdue. See the source-health summary.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof DeploymentVerificationError ? error.message : 'Deployment verification failed: could not read the local publication or run the check.');
    process.exitCode = 1;
  });
}
