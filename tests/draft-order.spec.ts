import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { CurrentSnapshot, DraftOrder } from "../src/lib/current";
import type { TradeLedger } from "../src/lib/draft-trades";
import { betterOfNote, draftLine, draftView, FIRST_ROUND_TERMS, heldFirsts, pickNumber, pickOwner } from "../src/lib/draft-picks";

const snapshot = JSON.parse(readFileSync("public/data/current.json", "utf8")) as CurrentSnapshot;
const ledger = JSON.parse(readFileSync("public/data/draft-trades.json", "utf8")) as TradeLedger;
const finals = snapshot.schedule.filter((game) => game.season === snapshot.season && game.seasonType === "REG" && game.status === "final" && game.date <= "2026-12-22");
const count = (outcome: string) => finals.filter((game) => game.outcome === outcome).length;
const jets = { wins: count("win"), losses: count("loss"), ties: count("tie") };
const CODES = ["MIA", "LAC", "TEN", "IND", "NO", "PHI", "ARI", "ATL", "BAL", "HOU", "DAL", "TB", "LV", "NYJ", "WAS", "CLE", "LA", "GB"];
/** An order in which every team has its own pick, edited per test. */
const order = (edit: (teams: DraftOrder["teams"]) => void = () => {}, value: Partial<DraftOrder> = {}): CurrentSnapshot => {
  const teams = CODES.map((team, index) => ({ team, wins: index % 9, losses: 10, ties: team === "BAL" ? 1 : 0, schedule: 0.5, pick: index + 1, through: index + 1, ...(team === "NYJ" && jets) }));
  edit(teams);
  return { ...snapshot, checkedAt: "2026-12-22T15:00:00.000Z", draft: { season: 2027, checkedAt: "2026-12-22T15:00:00.000Z", final: false, teams, ...value } };
};
const HELD = [["NYJ"], ["IND"], ["DAL", "GB"]];
const pick = (season: number, extra = {}) => ({ kind: "pick" as const, season, round: 1, number: null, conditional: false, became: null, ...extra });
const deals = (...trades: { id: string; gave?: unknown[]; received?: unknown[] }[]) => ({ trades: trades.map((trade) => ({ gave: [], received: [], ...trade })) }) as unknown as TradeLedger;

test("the Jets hold their own first-rounder and every one the trade ledger adds", () => {
  expect(heldFirsts(ledger, 2027)).toEqual(expect.arrayContaining(HELD));
  expect(heldFirsts(deals(), 2030)).toEqual([["NYJ"]]);
  // Each checked deal still exists in the ledger and still carries a first-round pick.
  for (const id of Object.keys(FIRST_ROUND_TERMS)) {
    const trade = ledger.trades.find((entry) => String(entry.id) === id);
    expect(trade?.received.some((asset) => asset.kind === "pick" && asset.round === 1), id).toBe(true);
  }
});

test("a deal nobody has checked hides the picks instead of guessing whose they are", () => {
  expect(heldFirsts(null, 2027)).toBeNull();
  expect(heldFirsts(deals({ id: "9999", received: [pick(2027)] }), 2027)).toBeNull();
  expect(heldFirsts(deals({ id: "2035", received: [pick(2027, { conditional: true })] }), 2027)).toBeNull();
  expect(heldFirsts(deals({ id: "2035", received: [pick(2027), pick(2027)] }), 2027)).toBeNull();
  expect(heldFirsts(deals({ id: "9999", gave: [pick(2027)] }), 2027)).toBeNull();
  expect(heldFirsts(deals({ id: "9999", gave: [pick(2028)], received: [pick(2028)] }), 2027)).toEqual([["NYJ"]]);
});

test("each pick shows where it falls today, and the better of two is the earlier one", () => {
  const view = draftView(order(), HELD)!;
  expect(view.counted).toBe(true);
  expect(view.picks.map((entry) => [pickNumber(entry), pickOwner(entry)])).toEqual([["No. 4", "From Indianapolis"], ["No. 11", "From Dallas"], ["No. 14", "Their own"]]);
  expect(draftLine(view)).toEqual({ lead: "Three first-round picks,", rest: "the best at No. 4.", answer: "3 firsts, best No. 4" });
  expect(betterOfNote(view.picks)).toBe(" Dallas sends the better of two picks, the Cowboys’ or the Packers’.");
  const swapped = draftView(order((teams) => { teams[10].team = "GB"; teams[17].team = "DAL"; }), HELD)!;
  expect(swapped.picks.map((entry) => `${pickNumber(entry)} ${pickOwner(entry)}`)).toContain("No. 11 From Dallas, Green Bay’s pick");
  expect(betterOfNote(swapped.picks)).toBe(" Dallas sends the better of two picks, the Packers’ or the Cowboys’.");
});

test("ties show a range and playoff teams pick later", () => {
  const tied = draftView(order((teams) => { teams[3].through = 5; teams[4].pick = 4; }), HELD)!;
  expect(pickNumber(tied.picks[0])).toBe("No. 4 or 5");
  expect(pickNumber({ pick: 4, through: 7 })).toBe("No. 4–7");
  const playoffs = draftView(order((teams) => { teams[3].team = "CAR"; }), HELD)!;
  expect(playoffs.picks.at(-1)).toMatchObject({ team: "IND", pick: null, record: null });
  expect(pickNumber(playoffs.picks.at(-1)!)).toBe("No. 19 or later");
  expect(draftView(order((teams) => { teams[13].team = "CAR"; }), [["NYJ"]])).toBeNull();
  expect(draftLine(draftView(order(), [["NYJ"]])!)).toEqual({ lead: "The No. 14 pick", rest: "if the season ended today.", answer: "No. 14" });
});

test("an old order, the draft itself or unknown holdings hide the section", () => {
  expect(draftView(order(undefined, { checkedAt: "2026-12-19T15:00:00.000Z" }), HELD)).toBeNull();
  const on = (checkedAt: string, season = 2027) => draftView({ ...order(undefined, { season, checkedAt }), checkedAt }, HELD);
  expect(on("2027-04-28T12:00:00.000Z")).not.toBeNull();
  expect(on("2027-04-29T12:00:00.000Z")).toBeNull();
  // Before a draft's dates are announced, the order comes down in late April.
  expect(on("2040-04-21T12:00:00.000Z", 2040)).toBeNull();
  expect(draftView(order(), null)).toBeNull();
  expect(draftView({ ...snapshot, draft: undefined }, HELD)).toBeNull();
  expect(draftView(order((teams) => { teams[13].losses -= 1; }), HELD)!.counted).toBe(false);
});

test("the front page names the Jets' picks and leads to the whole order", async ({ page }) => {
  const view = draftView(snapshot, snapshot.draft ? heldFirsts(ledger, snapshot.draft.season) : null);
  await page.goto("/");
  const moment = page.locator("#draft");
  if (!view) {
    await expect(moment).toHaveCount(0);
    await page.goto("/game-day");
    await expect(page.locator("[data-draft]")).toHaveCount(0);
    return;
  }
  await expect(moment.locator("figure li b")).toHaveText(view.picks.map(pickNumber));
  const heading = await moment.getByRole("heading").innerText();
  await moment.getByRole("link", { name: /^Full draft order/ }).click();
  await expect(page).toHaveURL(/\/game-day#draft$/);
  await expect(page.locator("[data-draft] tbody tr")).toHaveCount(18);
  await expect(page.locator("[data-draft] tbody tr").filter({ hasText: /Jets/ })).toHaveCount(view.picks.filter((entry) => entry.pick !== null).length);
  await expect(page.locator("#draft").getByRole("heading").first()).toHaveText(heading);
});
