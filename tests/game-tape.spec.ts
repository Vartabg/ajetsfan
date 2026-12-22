import { test, expect, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { keyPlayIndex } from "../src/lib/curve";
import { gameHref } from "../src/lib/explorer";
import { pct, type Game } from "../src/lib/games";

const gameId = "2018_16_GB_NYJ";
const body = readFileSync(path.join(process.cwd(), `public/data/curves/${gameId}.json`), "utf8");
const points = JSON.parse(body) as { playId?: number; q: number; t: number | null; wp: number; desc: string | null }[];
const game = (JSON.parse(readFileSync(path.join(process.cwd(), "public/data/games.json"), "utf8")) as Game[]).find(({ id }) => id === gameId)!;
const tape = `${gameHref(gameId)}#game-case-heading`;

test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: "reduce" }); });

test("a report prints its chart and loads the interactive one only on request", async ({ page }) => {
  const curves: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/data/curves/")) curves.push(request.url()); });
  await page.goto(gameHref(gameId));
  await expect(page.locator("#turn").getByRole("img", { name: /Jets win probability across the game/ })).toBeVisible();
  const open = page.getByRole("button", { name: "Step through every play", exact: true });
  await expect(page.getByRole("slider", { name: "Play sequence" })).toHaveCount(0);
  expect(curves).toEqual([]);
  await open.focus();
  await open.press("Enter");
  const slider = page.getByRole("slider", { name: "Play sequence", exact: true });
  await expect(slider).toBeFocused();
  await expect(page.getByRole("figure", { name: `Game analysis: ${game.date} ${game.opponentDisplay}`, exact: true })).toBeVisible();
  await expect(open).toHaveCount(0);
  expect(curves).toHaveLength(1);
});

test("a shared chart link opens the chart in view, without a second click", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(tape);
  await expect(page.getByRole("slider", { name: "Play sequence", exact: true })).toBeVisible();
  await expect(page.locator("#game-case-heading")).toBeInViewport();
});

test("the slider and buttons keep the play, its probability and the published key play in step", async ({ page }) => {
  const key = keyPlayIndex(points, game.keyPlay);
  await page.goto(tape);
  const slider = page.getByRole("slider", { name: "Play sequence", exact: true });
  const readout = page.getByRole("status", { name: "Selected play", exact: true });
  const previous = page.getByRole("button", { name: "Previous play", exact: true });
  const next = page.getByRole("button", { name: "Next play", exact: true });
  await expect(slider).toHaveValue(String(key + 1));
  await expect(slider).toHaveAttribute("max", String(points.length));
  await expect(page.locator("circle[data-key-play]")).toHaveAttribute("data-key-play", String(points[key].playId ?? key));
  await slider.focus();
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue(String(key + 2));
  await expect(readout).toContainText(pct(points[key + 1].wp));
  await expect(readout).toContainText(points[key + 1].desc!);
  await slider.press("Home");
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(slider).toHaveValue("2");
  await expect(readout).toContainText(pct(points[1].wp));
  await slider.press("End");
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(slider).toHaveValue(String(points.length - 1));
  await expect(readout).toContainText(pct(points.at(-2)!.wp));
  await page.getByRole("button", { name: "Jump to key play", exact: true }).click();
  await expect(slider).toHaveValue(String(key + 1));
});

for (const width of [1280, 390, 320]) {
  test(`the interactive chart reflows, passes accessibility and keeps touch targets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(tape);
    const slider = page.getByRole("slider", { name: "Play sequence", exact: true });
    await expect(slider).toBeVisible();
    expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    for (const name of ["Previous play", "Next play", "Jump to key play"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
    }
    await page.addScriptTag({ path: path.join(process.cwd(), "node_modules/axe-core/axe.min.js") });
    const violations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (options: unknown) => Promise<{ violations: unknown[] }> } }).axe;
      return (await axe.run({ runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] } })).violations;
    });
    expect(violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const moveFocus of [false, true]) {
  test(`a failed curve has an announced retry state, avoids duplicate requests, and ${moveFocus ? "respects focus moved elsewhere" : "returns keyboard focus to the recovered chart"}`, async ({ page }) => {
    let requests = 0;
    let release!: (route: Route) => void;
    const pending = new Promise<Route>((resolve) => { release = resolve; });
    await page.route(`**/data/curves/${gameId}.json`, async (route) => {
      requests += 1;
      if (requests === 1) await route.fulfill({ status: 503, body: "Unavailable" });
      else release(route);
    });
    await page.goto(tape);
    const error = page.getByRole("status").filter({ hasText: "Couldn't load this game's probability curve." });
    await expect(error).toBeVisible();
    const retry = page.getByRole("button", { name: "Retry curve", exact: true });
    await retry.focus();
    await retry.press("Enter");
    const held = await pending;
    const loading = page.getByRole("button", { name: "Loading curve…", exact: true });
    await expect(loading).toBeFocused();
    await expect(loading).toBeDisabled();
    await expect(page.getByRole("status").filter({ hasText: "Loading game curve…" })).toBeVisible();
    await loading.press("Enter");
    expect(requests).toBe(2);
    const elsewhere = page.getByRole("link", { name: "Find another game", exact: true });
    if (moveFocus) await elsewhere.focus();
    await held.fulfill({ status: 200, contentType: "application/json", body });
    const slider = page.getByRole("slider", { name: "Play sequence", exact: true });
    await expect(slider).toBeVisible();
    if (moveFocus) await expect(elsewhere).toBeFocused();
    else await expect(slider).toBeFocused();
    await expect(retry).toHaveCount(0);
    await expect(loading).toHaveCount(0);
    expect(requests).toBe(2);
  });
}

test("a retry with no usable points keeps an honest status and a useful focus destination", async ({ page }) => {
  let requests = 0;
  await page.route(`**/data/curves/${gameId}.json`, (route) => {
    requests += 1;
    return route.fulfill({ status: requests === 1 ? 503 : 200, contentType: "application/json", body: requests === 1 ? "null" : "[]" });
  });
  await page.goto(tape);
  const retry = page.getByRole("button", { name: "Retry curve", exact: true });
  await retry.focus();
  await retry.press("Enter");
  const empty = page.getByRole("status").filter({ hasText: "No usable curve is published for this game." });
  await expect(empty).toBeVisible();
  await expect(empty).toBeFocused();
  await expect(page.getByRole("slider", { name: "Play sequence", exact: true })).toHaveCount(0);
});
