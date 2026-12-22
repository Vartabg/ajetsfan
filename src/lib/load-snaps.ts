import "server-only";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { cache } from "react";
import { historicalGame } from "./archive";
import type { Game } from "./games";
import { loadAnalysisState } from "./load-analysis";
import { loadPublishedGames } from "./load-published-pages";
import { readMediaBlob } from "./media-blob-store";
import { parseSnapSeason, snapMatchesFixture, validateSnapGames } from "./snap-data";
import { snapGamePath } from "./snap-edition.mjs";
import { withClevelandDriveLineups } from "./cleveland-drive-lineups";
import { parseParticipationSeason, withParticipation } from "./snap-participation";
import type { SnapGame } from "./snap-types";

const decompress = promisify(gunzip);
// Cache verified bytes across requests. An atomic file replacement invalidates only that season.
function cachedPack<T>(filename: (year: number) => string, parse: (json: string, year: number) => T, empty: () => T) {
  const seasons = new Map<number, { version: string; result: Promise<T> }>();
  return cache(async (year: number, required = false): Promise<T> => {
    const file = filename(year);
    try {
      const info = await stat(file, { bigint: true });
      const version = `${info.ino}-${info.size}-${info.mtimeNs}`;
      const prior = seasons.get(year);
      if (prior?.version === version) return await prior.result;
      const result = readFile(file).then((bytes) => decompress(bytes)).then((plain) => parse(plain.toString("utf8"), year));
      seasons.set(year, { version, result });
      return await result;
    } catch (error) {
      seasons.delete(year);
      if (required) throw error; // A broken pack must never populate the shared archive cache.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`Football data unavailable for ${file}`, error);
      return empty();
    }
  });
}

const loadSeason = cachedPack((year) => path.join(process.cwd(), "public", "data", "snaps", `${year}.json.gz`), parseSnapSeason, () => []);
const loadParticipation = cachedPack((year) => path.join(process.cwd(), "public", "data", "participation", `${year}.json.gz`),
  parseParticipationSeason, () => new Map());

const paths = new WeakMap<SnapGame, string>();
function pathOf(game: SnapGame) {
  const path = paths.get(game) ?? snapGamePath(game);
  paths.set(game, path);
  return path;
}

// The address is the content's hash, so one verified copy serves every later request.
const publishedSnaps = new Map<string, Promise<SnapGame>>();
function loadPublishedSnap(id: string, pathname: string): Promise<SnapGame> {
  const known = publishedSnaps.get(pathname);
  if (known) return known;
  const loading = readMediaBlob(pathname).then((record) => {
    const game = record?.value as SnapGame;
    if (snapGamePath(game) !== pathname || game.id !== id) throw new Error("Invalid replay edition");
    return validateSnapGames([game], Number(id.slice(0, 4)))[0];
  });
  publishedSnaps.set(pathname, loading);
  loading.catch(() => publishedSnaps.delete(pathname));
  return loading;
}

/** The analysis timer publishes a finished game's replay within minutes; the committed pack follows once a day. */
const liveSnaps = cache(async (year: number) => {
  if (!(year >= Number(process.env.ARCHIVE_SEASON))) return {};
  const { edition } = await loadAnalysisState();
  return edition?.season === year ? edition.snaps?.games ?? {} : {};
});

async function newestSnap(id: string, packed: SnapGame | undefined, pathname: string | undefined): Promise<SnapGame | undefined> {
  if (!pathname || packed && pathOf(packed) === pathname) return packed;
  try { return await loadPublishedSnap(id, pathname); }
  catch (error) {
    console.warn(`Published replay unavailable for ${id}`, error);
    return packed;
  }
}

const loadSeasonGames = cache(async (year: number): Promise<SnapGame[]> => {
  const [packed, live] = await Promise.all([loadSeason(year), liveSnaps(year)]);
  if (!Object.keys(live).length) return packed;
  const byId = new Map(packed.map(game => [game.id, game]));
  const games = await Promise.all([...new Set([...byId.keys(), ...Object.keys(live)])]
    .map(id => newestSnap(id, byId.get(id), live[id]?.path)));
  return games.flatMap(game => game ?? []).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
});

async function checkedFixtures() {
  const games = await loadPublishedGames({ live: false });
  if (!games.length) throw new Error("Missing archive fixtures");
  return new Map(games.map(game => [game.id, game]));
}

let fixtures: ReturnType<typeof checkedFixtures> | undefined;
function historicalFixtures() {
  return fixtures ??= checkedFixtures().catch(error => { fixtures = undefined; throw error; });
}

export const loadSnapGame = cache(async (id: string): Promise<SnapGame | null> => {
  const historical = historicalGame(id);
  const fixture = historical ? (await historicalFixtures()).get(id)
    : (await loadPublishedGames()).find(entry => entry.id === id);
  if (!fixture) return null;
  const packed = (await loadSeason(fixture.season, historical)).find((entry) => entry.id === id);
  const game = historical ? packed : await newestSnap(id, packed, (await liveSnaps(fixture.season))[id]?.path);
  return game && snapMatchesFixture(game, fixture) ? game : null;
});

/** Only pages presenting a single verified play need the participation derivative. */
export const loadChartedSnapGame = cache(async (id: string): Promise<SnapGame | null> => {
  const game = await loadSnapGame(id);
  if (!game) return null;
  const year = Number(id.split("_")[0]);
  return year < 2016 ? game : withClevelandDriveLineups(withParticipation(game, await loadParticipation(year, historicalGame(id))));
});

/** A study can request one verified season, optionally with the participation chart for its plays. */
export const loadStudySeason = cache(async (year: number, charted = false, regularOnly = false): Promise<SnapGame[]> => {
  const fixtures = (await loadPublishedGames()).filter(game => game.season === year && (!regularOnly || game.seasonType === "REG"));
  if (!fixtures.length) return [];
  const byId = new Map(fixtures.map(game => [game.id, game]));
  const [records, participation] = await Promise.all([loadSeasonGames(year), charted && year >= 2016 ? loadParticipation(year) : null]);
  const verified = records.filter(game => snapMatchesFixture(game, byId.get(game.id)));
  return participation ? verified.map(game => withClevelandDriveLineups(withParticipation(game, participation))) : verified;
});

async function verifiedGames(fixtures: Game[]): Promise<SnapGame[]> {
  const byId = new Map(fixtures.map((game) => [game.id, game]));
  const years = [...new Set(fixtures.map((game) => game.season))].sort((a, b) => a - b);
  const files = await Promise.all(years.map(year => loadSeasonGames(year)));
  return files.flat().filter((game) => snapMatchesFixture(game, byId.get(game.id)));
}

export const loadSnapArchive = cache(async () => verifiedGames(await loadPublishedGames()));

/** A verified past game and all its predecessors belong to the same compiled edition. */
export async function loadComparisonGames(origin: SnapGame) {
  const historical = origin.source === "nflverse" && historicalGame(origin.id);
  const fixtures = historical ? [...(await historicalFixtures()).values()] : await loadPublishedGames();
  const prior = fixtures.filter(game => game.date < origin.date);
  // Keep the full live archive as an availability check for provider-backed plays.
  const records = await verifiedGames(historical ? prior : fixtures);
  const earlier = historical ? records : records.filter(game => game.date < origin.date);
  if (!earlier.length && (prior.length || (!historical && !records.length))) return null;
  return { earlier, unavailable: prior.length - earlier.length };
}

/** The selector needs only fixture identities. Open one season to verify which games can be replayed. */
export const loadReplayDirectory = cache(async (requestedSeason: number | null) => {
  const fixtures = await loadPublishedGames();
  const years = [...new Set(fixtures.map(game => game.season))].sort((a, b) => b - a);
  const opponents = [...new Set(fixtures.map(game => game.opponentDisplay))];
  const season = requestedSeason ?? years[0] ?? null;
  const scheduled = fixtures.filter(game => game.season === season);
  const records = season !== null && scheduled.length ? await loadSeasonGames(season) : [];
  const byId = new Map(records.map(game => [game.id, game]));
  const games = scheduled.flatMap(fixture => {
    const game = byId.get(fixture.id);
    if (!game || !snapMatchesFixture(game, fixture)) return [];
    const { id, date, atHome, opponentDisplay, week, seasonType } = fixture;
    return [{ id, date, atHome, opponentDisplay, week, seasonType }];
  }).sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week);
  return { years, opponents, season, games, pending: scheduled.length - games.length };
});
