import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { seasonOver, type CurrentSnapshot } from "../src/lib/current";
import type { TradeLedger } from "../src/lib/draft-trades";
import { DRAFT_STARTS, draftLabel, draftLine, draftView, heldFirsts, pickNumber } from "../src/lib/draft-picks";
import { homeOrder, type HomeMomentId } from "../src/lib/home-order";
import { finishedSeason, publishedEdition, serveEdition } from "./fixtures/offseason";

const published = publishedEdition();
const ledger = JSON.parse(readFileSync("public/data/draft-trades.json", "utf8")) as TradeLedger;
const held = heldFirsts(ledger, published.season + 1);

test("the season is over only when no game is left and the Jets are out", () => {
  const over = finishedSeason(published, 1);
  expect(seasonOver(null)).toBe(false);
  expect(seasonOver(over)).toBe(true);
  const last = over.schedule.at(-1)!;
  const pending = { ...last, status: "scheduled" as const, jetsScore: null, oppScore: null, outcome: null };
  expect(seasonOver({ ...over, schedule: [...over.schedule.slice(0, -1), pending] })).toBe(false);
  // A playoff team between rounds, or an edition that cannot say, is not finished.
  expect(seasonOver({ ...over, playoffs: { ...over.playoffs!, eliminated: false } })).toBe(false);
  expect(seasonOver({ ...over, playoffs: undefined })).toBe(false);
  expect(seasonOver({ ...over, schedule: over.schedule.slice(1) })).toBe(false);
  const playoff = (week: number, outcome: "win" | "loss"): CurrentSnapshot => ({ ...over, playoffs: { ...over.playoffs!, eliminated: false },
    schedule: [...over.schedule, { ...last, id: `${over.season}_${week}_NYJ_BUF`, week, seasonType: "POST", date: over.checkedAt.slice(0, 10), outcome }] });
  expect(seasonOver(playoff(19, "win"))).toBe(false);
  expect(seasonOver(playoff(19, "loss"))).toBe(true);
  expect(seasonOver(playoff(22, "win"))).toBe(true);
});

test("the finale leads Home for a week, then the draft, then team news", () => {
  const all: HomeMomentId[] = ["live", "last", "next", "season", "division", "playoffs", "draft", "leaders", "headlines", "media"];
  const order = (without: HomeMomentId[], value: Partial<Parameters<typeof homeOrder>[0]>) =>
    homeOrder({ available: new Set(all.filter((id) => !without.includes(id))), live: null, over: false, lastDate: "2027-01-10", checkedAt: "2027-01-11T09:00:00.000Z", ...value });
  expect(order(["live"], {})).toEqual(["last", "next", "season", "division", "playoffs", "draft", "leaders", "headlines", "media"]);
  expect(order([], { live: "lead" }).slice(0, 3)).toEqual(["live", "last", "next"]);
  expect(order([], { live: "postgame" }).slice(0, 3)).toEqual(["last", "live", "next"]);
  expect(order(["live", "next"], { over: true }).slice(0, 3)).toEqual(["last", "draft", "headlines"]);
  expect(order(["live", "next"], { over: true, checkedAt: "2027-01-17T23:00:00.000Z" })[0]).toBe("last");
  expect(order(["live", "next"], { over: true, checkedAt: "2027-01-18T01:00:00.000Z" }).slice(0, 4)).toEqual(["draft", "headlines", "last", "season"]);
  expect(order(["live", "next", "draft"], { over: true, checkedAt: "2027-05-01T01:00:00.000Z" })[0]).toBe("headlines");
});

test("the draft is dated once its order is set and stays up until it begins", () => {
  expect(draftLabel({ season: 2027, final: true })).toBe("2027 NFL draft · Starts Apr 29");
  expect(draftLabel({ season: 2027, final: false })).toBe("2027 NFL draft");
  expect(draftLabel({ season: 2040, final: true })).toBe("2040 NFL draft");
  for (const [season, { date }] of Object.entries(DRAFT_STARTS)) expect(date.startsWith(`${season}-04-`)).toBe(true);
});

const ids = (page: Page) => page.locator("[data-focus-moment]").evaluateAll((moments) => moments.map((moment) => moment.id));
async function audit(page: Page) {
  await page.addScriptTag({ path: path.join(process.cwd(), "node_modules/axe-core/axe.min.js") });
  expect(await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (options: unknown) => Promise<{ violations: { id: string }[] }> } }).axe;
    return (await axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations.map((violation) => violation.id);
  })).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test.describe("after the last game", () => {
  test.describe.configure({ mode: "serial" });
  const edition = finishedSeason(published, 10);
  const view = draftView(edition, held);
  let site: Awaited<ReturnType<typeof serveEdition>>;
  test.beforeAll(async ({}, info) => { site = await serveEdition(edition, 3200 + info.workerIndex % 200); });
  test.afterAll(() => site?.stop());
  test.beforeEach(async ({ page }) => {
    test.skip(!view, "A first-round deal in the trade ledger has not been checked");
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("Game Day leads with the Jets' picks, and old section links still land", async ({ page }) => {
    await page.goto(`${site.url}/game-day`);
    const moments = await ids(page);
    expect(moments.slice(0, 2)).toEqual(["draft", "standings"]);
    expect(moments.slice(-2)).toEqual(["ticket", "more"]);
    expect(moments).not.toContain("kickoff");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${draftLine(view!).lead} ${draftLine(view!).rest}`);
    await expect(page.locator("#draft figure li b")).toHaveText(view!.picks.map(pickNumber));
    await expect(page.locator("[data-draft] tbody tr")).toHaveCount(18);
    await expect(page.locator("#ticket")).toContainText("The season is over.");
    await expect(page.getByText("No game on the schedule.")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "On this page" }).getByRole("link").first()).toHaveAttribute("href", "#draft");
    for (const anchor of ["draft", "standings", "playoffs", "season", "season-trend", "game-day-ticket"]) {
      await page.goto(`${site.url}/game-day#${anchor}`);
      await expect(page.locator(`#${anchor}`)).toBeInViewport();
    }
    expect((await page.goto(`${site.url}/game-day/follow`))!.status()).toBe(200);
  });

  test("Home leads with the draft and keeps the last game close behind", async ({ page }) => {
    await page.goto(site.url);
    const moments = await ids(page);
    expect(moments[0]).toBe("draft");
    expect(moments).not.toContain("next");
    expect(moments.indexOf("last")).toBeLessThan(moments.indexOf("season"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.locator("#draft").getByRole("heading", { level: 1 })).toBeVisible();
    await page.locator("#draft").getByRole("link", { name: /^Full draft order/ }).click();
    await expect(page).toHaveURL(/\/game-day#draft$/);
  });

  for (const width of [1280, 390, 320]) for (const route of ["/", "/game-day"]) {
    test(`${route} passes automated accessibility and reflows at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(site.url + route);
      await audit(page);
    });
  }
});

test("without a draft to show, Game Day says the season is over and names the final record", async ({ page }, info) => {
  const site = await serveEdition(finishedSeason(published, 120, { draft: false }), 3500 + info.workerIndex % 200);
  try {
    await page.goto(`${site.url}/game-day`);
    await expect(page.locator("#kickoff").getByRole("heading", { level: 1 })).toContainText(`The ${published.season} season is over.`);
    await expect(page.locator("#kickoff").getByRole("link", { name: /^Season page/ })).toHaveAttribute("href", `/seasons/${published.season}`);
    expect(await ids(page)).not.toContain("draft");
    await page.goto(site.url);
    expect((await ids(page))[0]).not.toBe("last");
  } finally { site.stop(); }
});
