import { test, expect } from "@playwright/test";

test("the history page presents the sourced championship result and selected archive cases", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/history#fan-stand");
  await expect(page).toHaveURL(/\/history#fan-stand$/);
  const stand = page.getByRole("region", { name: "Jets history." });
  const heading = stand.getByRole("heading", { name: "Jets history.", exact: true });
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const wide = page.viewportSize()!.width >= 1024;
    const frame = page.locator(wide ? "[data-focus-page] > aside" : "[data-focus-page] > header");
    const [h, n] = await Promise.all([heading.boundingBox(), frame.boundingBox()]);
    if (!h || !n) return -1;
    // Wide views place the story beside the rail; phones place it below the bar.
    return Math.round(wide ? h.x - (n.x + n.width) : h.y - (n.y + n.height));
  }).toBeGreaterThanOrEqual(0);
  const guarantee = stand.getByRole("complementary", { name: "Super Bowl III." });
  await expect(guarantee).toContainText("1968 season");
  await expect(guarantee.locator("time")).toHaveAttribute("datetime", "1969-01-12");
  await expect(guarantee).toContainText("16");
  await expect(guarantee).toContainText("7");
  await expect(guarantee.getByRole("link")).toHaveAttribute("href", "https://www.newyorkjets.com/news/super-bowl-iii-jets-16-colts-7-2507141");
  await expect(guarantee.locator('a[href^="/games/"]')).toHaveCount(0);
  const cases = page.locator("#memories #remembered-cases");
  await expect(cases).toBeVisible();
  const caseLinks = cases.getByRole("link", { name: /^Open the .+ case$/ });
  expect(await caseLinks.count()).toBeGreaterThan(0);
  for (const link of await caseLinks.all()) {
    await expect(link).toHaveAttribute("href", /^\/games\/\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/);
  }
});

test("the page index reaches every part of History, in the order the page shows them", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/history");
  const links = page.getByRole("navigation", { name: "On this page" }).getByRole("link");
  const targets = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")!.slice(1)));
  expect(targets.filter((id) => id !== "today")).toEqual(["fan-stand", "memories", "rivals", "one-percent", "same-score", "one-play", "people", "more"]);
  expect(await page.locator("[data-focus-moment]").evaluateAll((moments) => moments.map((moment) => moment.id))).toEqual(targets);
});
