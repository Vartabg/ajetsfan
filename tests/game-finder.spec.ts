import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CurrentSnapshot } from "../src/lib/current";
import { gameFilters, findHref, selectGames } from "../src/lib/game-finder";
import { searchGameReports } from "../src/lib/game-discovery";
import { pct, rank, type Game } from "../src/lib/games";
import { movedArchive, movedDiscoveries, movedReplays } from "../src/lib/moved-pages";
import { publishedGames } from "../src/lib/published-pages";

const read = <T,>(name: string): T => JSON.parse(readFileSync(path.join(process.cwd(), "public/data", name), "utf8")) as T;
const games = read<Game[]>("games.json");
const published = publishedGames(games, read<CurrentSnapshot>("current.json"));
const everything = searchGameReports(published, [], {}, "");
const all = gameFilters({});
const params = (query: string) => new URLSearchParams(query);

test("an unfiltered search lists every published game, newest first", () => {
  expect(new Set(everything.map(({ game }) => game.id))).toEqual(new Set(published.map((game) => game.id)));
  expect(everything.every(({ game }, index) => index === 0 || everything[index - 1].game.date >= game.date)).toBe(true);
  expect(selectGames(everything, { ...all, sort: "oldest" }).map(({ game }) => game.id)).toEqual(everything.map(({ game }) => game.id).reverse());
});

test("filters combine, and each ranking lists only the results it describes", () => {
  const browns = { ...all, season: "2022", opponent: "CLE" };
  expect(selectGames(everything, browns).map(({ game }) => game.id)).toEqual(["2022_02_NYJ_CLE"]);
  expect(selectGames(everything, { ...browns, sort: "comebacks" }).map(({ game }) => game.id)).toEqual(["2022_02_NYJ_CLE"]);
  expect(selectGames(everything, { ...browns, sort: "collapses" })).toEqual([]);
  const ids = new Set(published.map((game) => game.id));
  for (const [sort, board, direction] of [["comebacks", "miracle", 1], ["collapses", "heartbreak", -1]] as const) {
    const ranked = selectGames(everything, { ...all, sort }).map(({ game }) => game as Game);
    expect(new Set(ranked.map((game) => game.id))).toEqual(new Set(rank(games, board).filter((game) => ids.has(game.id)).map((game) => game.id)));
    expect(ranked.every((game, index) => index === 0 || (game.swing! - ranked[index - 1].swing!) * direction >= 0)).toBe(true);
  }
});

test("a final still waiting for analysis is listed by date and left out of the rankings", () => {
  const { id, season, week, seasonType, date, opponent, opponentDisplay, atHome, jetsScore, oppScore, outcome } = published.at(-1)!;
  const waiting = [{ game: { id, season, week, seasonType, date, opponent, opponentDisplay, atHome, jetsScore, oppScore, outcome }, material: [] }];
  expect(selectGames(waiting, all)).toHaveLength(1);
  expect(selectGames(waiting, { ...all, sort: "comebacks" })).toEqual([]);
  expect(selectGames(waiting, { ...all, sort: "collapses" })).toEqual([]);
});

test("addresses name only what differs from the full list, and unknown values fall back", () => {
  expect(findHref()).toBe("/find");
  expect(findHref({ query: "2022 Browns", season: "2022", opponent: "CLE", sort: "oldest", hideScores: true }, 2)).toBe("/find?q=2022+Browns&season=2022&opponent=CLE&sort=oldest&scores=hide&page=2");
  expect(gameFilters({ season: "all", opponent: "all", sort: "constructor", scores: "yes" })).toEqual(all);
  expect(gameFilters({ season: ["2022", "1999"], opponent: "cle", q: " Browns " })).toEqual({ ...all, season: "2022", opponent: "CLE", query: "Browns" });
});

test("every old address keeps what the reader chose", () => {
  for (const board of ["heartbreak", "miracle"]) expect(movedArchive(params(`game=2018_16_GB_NYJ&board=${board}`))).toBe("/games/2018_16_GB_NYJ#game-case-heading");
  expect(movedArchive(params(""))).toBe("/find");
  expect(movedArchive(params("board=miracle"))).toBe("/find?sort=comebacks");
  expect(movedArchive(params("board=heartbreak&season=2018&opponent=all&q=GB"))).toBe("/find?q=GB&season=2018&sort=collapses");
  expect(movedArchive(params("board=heartbreak&opponent=BUF&sort=recent"))).toBe("/find?opponent=BUF");
  expect(movedArchive(params("board=miracle&sort=oldest"))).toBe("/find?sort=oldest");
  expect(movedArchive(params("game=//example.com/x&sort=toString"))).toBe("/find");
  expect(movedReplays(params(""))).toBe("/find?scores=hide");
  expect(movedReplays(params("season=2022&opponent=CLE"))).toBe("/find?season=2022&opponent=CLE&scores=hide");
  expect(movedDiscoveries(params(""))).toBe("/history");
  expect(movedDiscoveries(params("progress=50"))).toBe("/history?progress=50");
  expect(movedDiscoveries(params("progress=//example.com"))).toBe("/history");
});

test("the old pages answer with permanent redirects to a page on this site", async ({ request }) => {
  for (const [from, to] of [["/morgue", "/find"], ["/morgue?game=2018_16_GB_NYJ&board=heartbreak", "/games/2018_16_GB_NYJ#game-case-heading"], ["/replay?season=2022", "/find?season=2022&scores=hide"], ["/discover", "/history"]]) {
    const response = await request.get(from, { maxRedirects: 0 });
    expect(response.status(), from).toBe(308);
    expect(response.headers().location, from).toBe(to);
    expect((await request.get(from)).status(), from).toBe(200);
  }
});

test("section links on the old pages open the part they named", async ({ page }) => {
  for (const [from, to, target] of [
    ["/morgue#hardest-loss", /\/find\?sort=collapses$/, "#search-results"], ["/morgue#unlikeliest-win", /\/find\?sort=comebacks$/, "#search-results"],
    ["/discover#ninety-five", /\/history#ninety-five$/, "#ninety-five"], ["/discover?progress=50#same-score", /\/history\?progress=50#same-score$/, "#same-score"],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
    await expect(page.locator(target)).toBeVisible();
    if (from.startsWith("/discover")) await expect(page.locator(target)).toBeInViewport();
  }
  await page.goto("/morgue?game=2018_16_GB_NYJ&board=heartbreak");
  await expect(page.getByRole("slider", { name: "Play sequence", exact: true })).toBeVisible();
});

test("a ranking shows the estimate it is ordered by and links to each report", async ({ page }) => {
  await page.goto("/find");
  await page.locator("#game-search").getByRole("link", { name: "Biggest comebacks", exact: true }).click();
  await expect(page).toHaveURL(/\/find\?sort=comebacks$/);
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveValue("comebacks");
  const top = selectGames(everything, { ...all, sort: "comebacks" }).map(({ game }) => game as Game);
  const rows = page.getByRole("list", { name: "Matching games" }).getByRole("listitem");
  await expect(rows).toHaveCount(20);
  for (const at of [0, 19]) {
    await expect(rows.nth(at)).toContainText(`Won ${top[at].jetsScore}–${top[at].oppScore}`);
    await expect(rows.nth(at)).toContainText(`${pct(top[at].swing)} at their lowest`);
    await expect(rows.nth(at).getByRole("link", { name: /^Game report/ })).toHaveAttribute("href", `/games/${top[at].id}`);
  }
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/sort=comebacks&page=2#search-results$/);
  await expect(rows.first().getByRole("link", { name: /^Game report/ })).toHaveAttribute("href", `/games/${top[20].id}`);
});

async function axe(page: Page) {
  await page.addScriptTag({ path: path.join(process.cwd(), "node_modules/axe-core/axe.min.js") });
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (options: unknown) => Promise<{ violations: { id: string }[] }> } }).axe;
    return (await run.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations.map((violation) => violation.id);
  });
}

for (const view of [{ width: 1280, dark: false }, { width: 390, dark: true }, { width: 320, dark: false }]) {
  test(`the finder passes accessibility, keeps touch targets and reflows at ${view.width}px${view.dark ? " in dark mode" : ""}`, async ({ page }) => {
    await page.setViewportSize({ width: view.width, height: 900 });
    await page.emulateMedia({ colorScheme: view.dark ? "dark" : "light", reducedMotion: "reduce" });
    await page.goto("/find?sort=collapses");
    expect(await axe(page)).toEqual([]);
    for (const control of [page.getByRole("searchbox"), page.getByRole("combobox", { name: "Season" }), page.getByRole("combobox", { name: "Opponent" }), page.getByRole("combobox", { name: "Sort by" }), page.getByRole("button", { name: "Show games" }), page.getByText("Hide scores", { exact: true })]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.addStyleTag({ content: "html { font-size: 200% !important; } body { font-size: 32px !important; }" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
