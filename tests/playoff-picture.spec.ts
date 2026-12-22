import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { CurrentSnapshot, PlayoffPicture } from "../src/lib/current";
import { buildFocus, playoffRace } from "../src/lib/focus";
import type { MediaCollection } from "../src/lib/media";
import { playoffLine } from "../src/lib/playoff-line";

const snapshot = JSON.parse(readFileSync("public/data/current.json", "utf8")) as CurrentSnapshot;
const media = JSON.parse(readFileSync("public/data/media.json", "utf8")) as MediaCollection;
const finals = snapshot.schedule.filter((game) => game.seasonType === "REG" && game.status === "final");
const jets = { wins: finals.filter((game) => game.outcome === "win").length, losses: finals.filter((game) => game.outcome === "loss").length, ties: finals.filter((game) => game.outcome === "tie").length };
const row = (team: string, seed: number | null, wins: number, losses: number, division = "AFC West") => ({ team, division, seed, wins, losses, ties: 0, left: 3 });
const picture: PlayoffPicture = { conference: "AFC", checkedAt: snapshot.checkedAt, eliminated: false, teams: [
  row("BUF", 1, 17, 0, "AFC East"), row("DEN", 2, 16, 1), row("JAX", 3, 16, 1), row("CIN", 4, 16, 1), row("KC", 5, 16, 1), row("PIT", 6, 16, 1),
  row("NE", 7, jets.wins + 3, jets.losses - 3, "AFC East"), row("CLE", null, 15, 2), { ...row("NYJ", null, 0, 0, "AFC East"), ...jets }, row("MIA", null, 0, 17, "AFC East")] };
const view = (playoffs: PlayoffPicture | undefined) => buildFocus({ games: [], snapshot: { ...snapshot, playoffs }, curve: [], media }).playoffs;

test("the race names the seven teams holding a spot and how far back the Jets are", () => {
  const race = view(picture)!;
  expect(race.back).toBe(3);
  expect(race.counted).toBe(true);
  expect(race.over).toBe(false);
  expect(race.spots.map((team) => team.team)).toEqual(["BUF", "DEN", "JAX", "CIN", "KC", "PIT", "NE"]);
  expect(race.record).toBe(`${jets.wins}–${jets.losses}${jets.ties ? `–${jets.ties}` : ""}`);
});

test("a picture is dated by its own check, flags an uncounted Jets result and expires", () => {
  const behind = { ...picture, teams: picture.teams.map((team) => team.team === "NYJ" ? { ...team, losses: team.losses - 1 } : team) };
  expect(view(behind)!.counted).toBe(false);
  expect(view({ ...picture, checkedAt: new Date(Date.parse(snapshot.checkedAt) - 3 * 86_400_000).toISOString() })).toBeNull();
  expect(view(undefined)).toBeNull();
});

test("the sentence says out only when it is proven", () => {
  const say = (value: Partial<Parameters<typeof playoffLine>[0]>) => { const { lead, rest } = playoffLine({ seed: null, eliminated: false, back: 3, left: 3, over: false, ...value }); return `${lead} ${rest}`; };
  expect(say({})).toBe("3 games back of the last AFC playoff spot, with three games left.");
  expect(say({ back: 0.5, left: 1 })).toBe("½ game back of the last AFC playoff spot, with one game left.");
  expect(say({ back: 0 })).toBe("Just outside the AFC playoff spots, with three games left.");
  expect(say({ eliminated: true })).toBe("Out of the playoffs with three games left.");
  expect(say({ eliminated: true, left: 0 })).toBe("Out of the playoffs with other games to finish.");
  expect(say({ over: true, eliminated: true, left: 0 })).toBe("Missed the AFC playoffs.");
  expect(say({ seed: 6 })).toBe("The No. 6 seed in the AFC if the season ended today.");
  expect(say({ seed: 6, over: true, left: 0 })).toBe("The No. 6 seed in the AFC playoffs.");
});

test("the front page names the seven spots and leads to the whole conference", async ({ page }) => {
  await page.goto("/");
  const moment = page.locator("#playoffs");
  if (!playoffRace(snapshot)) {
    await expect(moment).toHaveCount(0);
    await page.goto("/game-day");
    await expect(page.locator("[data-playoffs]")).toHaveCount(0);
    return;
  }
  await expect(moment.getByRole("img")).toHaveAccessibleName(/^\S.*\d+–\d+/);
  const heading = await moment.getByRole("heading").innerText();
  await moment.getByRole("link", { name: /^Full AFC table/ }).click();
  await expect(page).toHaveURL(/\/game-day#playoffs$/);
  const table = page.locator("[data-playoffs]");
  await expect(table.locator("tbody tr")).toHaveCount(16);
  await expect(table.locator("tbody tr").filter({ hasText: "Jets" })).toHaveCount(1);
  await expect(table.locator("tr[data-cut]")).toHaveCount(1);
  await expect(page.locator("#playoffs").getByRole("heading").first()).toHaveText(heading);
});
