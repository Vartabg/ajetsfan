import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { FAN_MEMORIES, fanMemoryForGame, selectFanMemories, type FanMemory } from "../src/lib/fan-memories";
import { keyPlayEvidenceLabel } from "../src/lib/morgue";
import type { Game } from "../src/lib/games";

const archive = JSON.parse(readFileSync(path.join(process.cwd(), "public/data/games.json"), "utf8")) as Game[];
const cases = selectFanMemories(archive);
const memoryGame = (memory: FanMemory, overrides: Partial<Game> = {}): Game => ({
  ...memory.fixture, opponentDisplay: memory.fixture.opponent, dataSuspect: false,
  swing: .4, peakH2Wp: .7, troughH2Wp: .4, roof: null, temp: null, wind: null,
  keyPlay: { desc: null, wpa: null, qtr: null, secondsLeft: null }, ...overrides,
});

test.describe("memory fixture integrity", () => {
  test("editorial order preserves the named games, zero-score shutout, and cross-year playoff dates", () => {
    const selected = selectFanMemories(FAN_MEMORIES.map((memory) => memoryGame(memory)).reverse());
    expect(selected.map(({ game }) => game.id)).toEqual([
      "2000_08_MIA_NYJ", "2010_19_NYJ_NE", "2002_18_IND_NYJ", "2012_12_NE_NYJ",
    ]);
    expect(selected[1].game).toMatchObject({ season: 2010, date: "2011-01-16", seasonType: "POST" });
    expect(selected[2].game).toMatchObject({ season: 2002, date: "2003-01-04", oppScore: 0 });
    for (const { memory, game, href } of selected) {
      expect(href).toBe(`/games/${game.id}`);
      expect(new URL(memory.source.url).hostname).toBe("www.newyorkjets.com");
    }
  });

  test("absent cases never become invented fixtures", () => {
    expect(selectFanMemories([])).toEqual([]);
    const game = memoryGame(FAN_MEMORIES[0]);
    expect(selectFanMemories([game]).map(({ game }) => game.id)).toEqual([game.id]);
  });

  test("suspect or missing, non-finite, and out-of-range probability data cannot publish a memory", () => {
    for (const memory of FAN_MEMORIES) {
      const invalid: Partial<Game>[] = [
        { dataSuspect: true }, { swing: null }, { swing: Number.NaN },
        { swing: Number.POSITIVE_INFINITY }, { swing: Number.NEGATIVE_INFINITY },
        { swing: -.01 }, { swing: 1.01 },
      ];
      for (const overrides of invalid) {
        const game = memoryGame(memory, overrides);
        expect(selectFanMemories([game])).toEqual([]);
        expect(fanMemoryForGame(game)).toBeNull();
      }
      for (const swing of [0, 1]) expect(selectFanMemories([memoryGame(memory, { swing })])).toHaveLength(1);
    }
  });

  test("changed fixture metadata cannot inherit the sourced account of another fixture", () => {
    for (const memory of FAN_MEMORIES) {
      const fixture = memory.fixture;
      const changes: Partial<Game>[] = [
        { id: `${fixture.id}_corrected` }, { season: fixture.season + 1 },
        { week: fixture.week + 1 }, { seasonType: fixture.seasonType === "POST" ? "REG" : "POST" },
        { date: "2026-09-27" }, { opponent: "BUF" }, { atHome: !fixture.atHome },
        { jetsScore: fixture.jetsScore + 1 }, { oppScore: fixture.oppScore + 1 },
        { outcome: fixture.outcome === "win" ? "loss" : "win" }, { wentToOt: !fixture.wentToOt },
      ];
      for (const overrides of changes) {
        const game = memoryGame(memory, overrides);
        expect(selectFanMemories([game])).toEqual([]);
        expect(fanMemoryForGame(game)).toBeNull();
      }
    }
  });

  test("duplicate fixture identities are withheld even when one copy matches", () => {
    const game = memoryGame(FAN_MEMORIES[0]);
    const corrected = { ...game, jetsScore: game.jetsScore + 1 };
    expect(selectFanMemories([game, corrected])).toEqual([]);
    expect(selectFanMemories([corrected, game])).toEqual([]);
    expect(selectFanMemories([game, { ...game }])).toEqual([]);
  });

  test("play headings follow the signed estimate rather than assuming a loss contains a decrease", () => {
    const game = memoryGame(FAN_MEMORIES[2]);
    const label = (outcome: Game["outcome"], wpa: number | null) => keyPlayEvidenceLabel({ ...game, outcome, keyPlay: { ...game.keyPlay, wpa } });
    expect(label("loss", -.2)).toBe("Largest second-half probability decrease");
    expect(label("win", .2)).toBe("Largest second-half probability increase");
    expect(label("loss", .2)).toBe("Smallest second-half probability change");
    expect(label("win", -.2)).toBe("Largest second-half probability change");
    expect(label("loss", 0)).toBe("Smallest second-half probability change");
    expect(label("win", 0)).toBe("Largest second-half probability change");
    for (const change of [null, Number.NaN, Number.POSITIVE_INFINITY, 1.01, -1.01]) expect(label("loss", change)).toBe("Selected second-half play");
  });
});

test.describe("selected games on History", () => {
  test("each line opens the report that carries its sourced account", async ({ page }) => {
    for (const [index, { memory, game }] of cases.entries()) {
      await page.goto("/history#remembered-cases");
      const wall = page.locator("#remembered-cases");
      await expect(wall.getByRole("listitem")).toHaveCount(cases.length);
      const entry = wall.getByRole("link", { name: `Open the ${memory.title} case`, exact: true });
      await expect(wall.getByRole("listitem").nth(index)).toContainText(`NYJ ${game.jetsScore}`);
      await entry.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(new RegExp(`/games/${game.id}$`));
      await expect(page.locator("main")).toContainText(memory.fact);
      await expect(page.locator(`main a[href="${memory.source.url}"]`)).toHaveCount(1);
    }
  });

  test("the older home and archive links land on the selected games", async ({ page }) => {
    for (const link of ["/#fan-memories", "/#remembered-cases", "/morgue#fan-memories"]) {
      await page.goto(link);
      await expect(page).toHaveURL(/\/history#remembered-cases$/);
      await expect(page.locator("#remembered-cases-heading")).toBeInViewport();
    }
  });

  for (const enlarged of [false, true]) {
    test(`the list stays within a 320px phone${enlarged ? " with 200% text" : ""}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 1000 });
      await page.goto("/history");
      if (enlarged) await page.addStyleTag({ content: "html { font-size: 200% !important; } body { font-size: 32px !important; }" });
      await page.evaluate(() => document.fonts.ready);
      const wall = page.locator("#remembered-cases");
      await wall.scrollIntoViewIfNeeded();
      const geometry = await wall.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { viewport: innerWidth, right: rect.right, left: rect.left,
          overflow: Array.from(element.querySelectorAll("*")).filter((child) => {
            const box = child.getBoundingClientRect();
            return box.right > rect.right + 1 || box.left < rect.left - 1;
          }).map((child) => child.tagName + "." + child.className) };
      });
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport);
      expect(geometry.overflow).toEqual([]);
    });
  }
});
