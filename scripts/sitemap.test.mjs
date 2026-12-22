import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { serverModule } from './server-test-module.mjs';

const read = (file) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'));
const season = read('current.json').season;
const env = { NEXT_PUBLIC_SITE_URL: 'https://example.com', ARCHIVE_SEASON: String(season) };
const lib = (name) => serverModule(name, {}, env);
const { STATIC_SITEMAP_PATHS } = lib('sitemap-paths');

async function listed({ games = [], replays = [], players = [], environment = env } = {}) {
  const { default: sitemap } = serverModule('../app/sitemap', {
    '@/lib/archive': serverModule('archive', {}, environment), '@/lib/game-replay': lib('game-replay'), '@/lib/legends': lib('legends'),
    '@/lib/sitemap-paths': lib('sitemap-paths'), '@/lib/site': serverModule('site', {}, environment),
    '@/lib/load-published-pages': { loadPublishedGames: async () => games.map((id) => ({ id })), loadPlayerEdition: async () => ({ players: players.map((id) => ({ id })) }) },
    '@/lib/load-season-archive': { loadSeasonArchive: async () => [{ year: season }] },
    '@/lib/load-snaps': { loadReplayDirectory: async () => ({ games: replays.map((id) => ({ id })) }) },
  }, environment);
  return (await sitemap()).map((entry) => entry.url);
}

test('a new final is listed at once and its replay only when readers can open it', async () => {
  const archived = '2010_19_NYJ_NE', ready = `${season}_01_NYJ_TEN`, pending = `${season}_02_GB_NYJ`;
  const urls = await listed({ games: [archived, ready, pending], replays: [ready], players: ['00-0000001'] });
  for (const id of [archived, ready, pending]) assert.ok(urls.includes(`https://example.com/games/${id}`), id);
  assert.ok(urls.includes(`https://example.com/replay/${archived}`));
  assert.ok(urls.includes(`https://example.com/replay/${ready}`));
  assert.ok(!urls.includes(`https://example.com/replay/${pending}`));
  assert.ok(urls.includes('https://example.com/players/00-0000001') && urls.includes(`https://example.com/seasons/${season}`));
  assert.equal(new Set(urls).size, urls.length, 'each page is listed once');
  assert.ok(urls.every((url) => !/[?#]/.test(url)), 'filters and play states are not pages');
});

test('a site without a public address lists nothing', async () => {
  assert.equal((await listed({ games: ['2010_19_NYJ_NE'], environment: { ARCHIVE_SEASON: String(season) } })).length, 0);
});

test('every page with a fixed address is listed', () => {
  const pages = readdirSync('src/app', { recursive: true }).map((file) => String(file).replaceAll('\\', '/'))
    .filter((file) => /(^|\/)page\.tsx$/.test(file) && !file.includes('[')).map((file) => `/${file.replace(/\/?page\.tsx$/, '')}`);
  assert.ok(pages.length > 20);
  assert.deepEqual(pages.filter((page) => !STATIC_SITEMAP_PATHS.includes(page)), []);
  for (const study of ['throws', 'pass-rush']) assert.ok(STATIC_SITEMAP_PATHS.includes(`/replay/studies/${study}`));
});

test('every listed final from a completed season has a verified replay', () => {
  const { publishedGames } = lib('published-pages'), { parseSnapSeason, snapMatchesFixture } = lib('snap-data');
  const finals = publishedGames(read('games.json'), read('current.json')).filter((game) => game.season < season);
  const packs = new Map([...new Set(finals.map((game) => game.season))].map((year) => [year,
    new Map(parseSnapSeason(gunzipSync(readFileSync(`public/data/snaps/${year}.json.gz`)).toString('utf8'), year).map((game) => [game.id, game]))]));
  assert.ok(finals.length > 400);
  assert.equal(finals.filter((game) => !snapMatchesFixture(packs.get(game.season).get(game.id), game)).map((game) => game.id).join(), '');
});
