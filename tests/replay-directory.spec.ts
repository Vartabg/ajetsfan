import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("a season and opponent can be selected together without revealing the game's result", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/find?scores=hide");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const form = page.getByRole("search", { name: "Game search" });
  await expect(form.getByLabel("Sort by", { exact: true }).locator("option")).toHaveText(["Newest first", "Oldest first"]);
  await form.getByLabel("Season", { exact: true }).selectOption("2022");
  await form.getByLabel("Opponent", { exact: true }).selectOption("CLE");
  await form.getByRole("button", { name: "Show games" }).click();
  await expect(page).toHaveURL(/season=2022&opponent=CLE&sort=newest&scores=hide$/);
  await expect(form.getByLabel("Hide scores", { exact: true })).toBeChecked();
  const games = page.getByRole("list", { name: "Matching games" });
  await expect(games.getByRole("listitem")).toHaveCount(1);
  await expect(games.getByRole("link")).toHaveText([/^Replay this game for Jets at Cleveland Browns/, /^Play by play for Jets at Cleveland Browns/]);
  await expect(games.getByRole("link").first()).toHaveAttribute("href", "/replay/2022_02_NYJ_CLE");
  await expect(games).toContainText("Sep 18, 2022");
  const html = await page.content();
  expect(html).not.toMatch(/Garrett Wilson|Ashtyn Davis|31[–-]30|30[–-]31|jetsScore|oppScore|Won |Lost /);
});

test("a ranking that would give the result away is never applied while scores are hidden", async ({ page }) => {
  await page.goto("/find?sort=collapses&scores=hide");
  await expect(page.getByRole("combobox", { name: "Sort by" })).toHaveValue("newest");
  await expect(page.locator("#search-results")).toContainText("Newest first.");
  await expect(page.locator("#search-results")).not.toContainText("%");
});

test("the first archive season and a repeated postseason opponent have distinct replay links", async ({ page }) => {
  const replays = page.getByRole("list", { name: "Matching games" }).getByRole("link", { name: /^Replay this game/ });
  await page.goto("/find?season=1999&sort=oldest&scores=hide");
  await expect(replays).toHaveCount(16);
  await expect(replays.first()).toHaveAttribute("href", "/replay/1999_01_NE_NYJ");
  await page.goto("/find?season=2002&opponent=OAK&sort=oldest&scores=hide");
  await expect(replays).toHaveCount(2);
  await expect(replays.nth(0)).toHaveAttribute("href", "/replay/2002_13_NYJ_OAK");
  await expect(replays.nth(1)).toHaveAttribute("href", "/replay/2002_19_NYJ_OAK");
  await expect(page.getByRole("list", { name: "Matching games" }).getByRole("listitem").nth(1)).toContainText("Playoffs");
  await page.goto("/find?season=2002&opponent=LV&scores=hide");
  await expect(replays).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No games match." })).toBeVisible();
});

test("game reports, Find and exact-play pages link to the corresponding replay entrance", async ({ page }) => {
  const id = "2022_02_NYJ_CLE";
  await page.goto("/games/" + id);
  await expect(page.getByRole("link", { name: "Replay this game", exact: true })).toHaveAttribute("href", "/replay/" + id);
  await page.goto("/find?q=2022+Browns");
  await expect(page.getByRole("link", { name: /^Replay this game for Jets at Cleveland Browns/ })).toHaveAttribute("href", "/replay/" + id);
  await page.goto("/plays/" + id + "/4199");
  await expect(page.getByRole("link", { name: "Replay the game from this play" })).toHaveAttribute("href", "/replay/" + id + "?play=4199");
});
