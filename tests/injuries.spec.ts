import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { nextScheduledGame, type CurrentSnapshot, type InjuredPlayer } from "../src/lib/current";
import { injuryDetail, injuryLine, injuryOthers, injuryStatus, injuryView, opponentInjuryLine } from "../src/lib/injuries";
import { placeName } from "../src/lib/focus";

const snapshot = JSON.parse(readFileSync("public/data/current.json", "utf8")) as CurrentSnapshot;
let id = 0;
const player = (status: InjuredPlayer["status"], practice: InjuredPlayer["practice"] = "full"): InjuredPlayer => ({ id: `00-${id += 1}`, name: `Player ${id}`, position: "LB", injury: "Ankle", status, practice });
const GAME = "2026_16_NE_NYJ";
const view = (jets: InjuredPlayer[], rivals: InjuredPlayer[] = [player("out")]) =>
  injuryView({ ...snapshot, injuries: { gameId: GAME, reportedAt: "2026-12-26T07:01:17.000Z", checkedAt: "2026-12-26T12:00:00.000Z", teams: [{ team: "NYJ", players: jets }, { team: "NE", players: rivals }] } }, GAME);
const say = (...args: Parameters<typeof view>) => { const { lead, rest } = injuryLine(view(...args)!); return `${lead} ${rest}`; };

test("the report belongs to one game and appears once a team has filed", () => {
  expect(view([], [])).toBeNull();
  expect(view([player("out")])).not.toBeNull();
  const other = { ...snapshot, injuries: { gameId: GAME, reportedAt: "", checkedAt: "", teams: [{ team: "NYJ", players: [player("out")] }, { team: "NE", players: [] }] } };
  expect(injuryView(other, "2026_17_MIN_NYJ")).toBeNull();
  expect(injuryView(other, undefined)).toBeNull();
  expect(injuryView({ ...snapshot, injuries: undefined }, GAME)).toBeNull();
});

test("game statuses make the sentence, and a missing Jets report is never read as good health", () => {
  expect(say([player("out"), player("out"), player("questionable"), player("questionable"), player(null)])).toBe("Two Jets out, two questionable.");
  expect(say([player("out"), player("doubtful"), player("questionable")])).toBe("One Jet out, one doubtful and one questionable.");
  expect(say([player("out")])).toBe("One Jet out for this game.");
  expect(say([player("questionable")])).toBe("No Jets ruled out, one questionable.");
  expect(say([player(null)])).toBe("No Jets ruled out for this game.");
  expect(say([])).toBe("The Jets’ injury report isn’t in yet.");
});

test("before statuses the report is about practice", () => {
  const rivals = [player(null, "limited")];
  expect(say([player(null, "none"), player(null, "none"), player(null, "limited"), player(null)], rivals)).toBe("Two Jets missed practice hurt or sick, one limited.");
  expect(say([player(null)], rivals)).toBe("No Jets missed practice hurt or sick so far this week.");
  // A resting player is dropped before this point, so without the reason this would claim full attendance.
  expect(say([player(null, "limited")], rivals)).toBe("No Jets missed practice hurt or sick, one limited.");
  const early = view([player(null, "none"), player(null)], rivals)!;
  expect(early.teams[0].players).toHaveLength(1);
  expect(early.teams.map((team) => injuryOthers(team, early.statuses))).toEqual(["1 more practiced fully.", ""]);
  const late = view([player("out", "none"), player(null, "none")], [])!;
  expect(late.teams.map((team) => injuryOthers(team, late.statuses))).toEqual(["1 more listed with no game status.", "Not in yet."]);
  expect(injuryOthers(view([player(null)])!.teams[0], true)).toBe("1 listed with no game status.");
});

const rival = (name: string, position: string, status: InjuredPlayer["status"], practice: InjuredPlayer["practice"] = null): InjuredPlayer => ({ ...player(status, practice), name, position });
const sayRival = (rivals: InjuredPlayer[], jets: InjuredPlayer[] = [player(null, "limited")]) => opponentInjuryLine(view(jets, rivals)!, "New England");

test("the opponent's absences are named, and a long list names only its quarterbacks", () => {
  const maye = rival("Drake Maye", "QB", "out"), back = rival("TreVeyon Henderson", "RB", "out"), full = rival("Reggie Gilliam", "FB", "out");
  expect(sayRival([maye])).toBe("For New England, quarterback Drake Maye is out.");
  expect(sayRival([maye, back, full, player("doubtful"), player("questionable"), player("questionable")])).toBe("For New England, quarterback Drake Maye, running back TreVeyon Henderson and fullback Reggie Gilliam are out. One is doubtful, and two are questionable.");
  expect(sayRival([player("out"), player("out"), maye, player("out")])).toBe("For New England, four are out, including quarterback Drake Maye.");
  expect(sayRival([player("out"), player("out"), player("out"), player("out")])).toBe("For New England, four are out.");
  expect(sayRival([{ ...maye, status: "questionable" }, player("questionable")])).toBe("For New England, no one is listed as out. Quarterback Drake Maye and one other are questionable.");
  expect(sayRival([player("out"), player("out"), player("out"), rival("Michael Penix Jr.", "QB", "out"), player("questionable")])).toBe("For New England, four are out, including quarterback Michael Penix Jr. One is questionable.");
  expect(sayRival([player(null)], [player("out")])).toBe("For New England, no one is listed as out.");
});

test("before statuses the opponent's line is about practice, and an empty report claims nothing", () => {
  const early = [rival("Drake Maye", "QB", null, "none"), rival("TreVeyon Henderson", "RB", null, "none"), player(null, "limited"), player(null, "full")];
  expect(sayRival(early)).toBe("For New England, quarterback Drake Maye and running back TreVeyon Henderson missed practice hurt or sick. One was limited.");
  expect(sayRival([player(null, "limited"), player(null, "limited")])).toBe("For New England, no one missed practice hurt or sick. Two were limited.");
  expect(sayRival([player(null, "full")])).toBe("For New England, no one missed practice hurt or sick.");
  expect(sayRival([])).toBe("For New England, no injuries are listed yet.");
});

test("each row names the status, or the practice while there is none", () => {
  expect([injuryStatus(player("questionable", "limited")), injuryDetail(player("questionable", "limited"))]).toEqual(["Questionable", "LB · Ankle · limited practice"]);
  expect([injuryStatus(player(null, "none")), injuryDetail(player(null, "none"))]).toEqual(["No practice", "LB · Ankle"]);
  expect([injuryStatus(player(null, null)), injuryDetail({ ...player(null, null), injury: null })]).toEqual(["Listed", "LB"]);
});

test("Home and Game Day carry the same report", async ({ page }) => {
  const next = nextScheduledGame(snapshot);
  const report = next && !next.overdue ? injuryView(snapshot, next.game.id) : null;
  await page.goto("/game-day");
  const moment = page.locator("#injuries");
  if (!report) return expect(moment).toHaveCount(0);
  const { lead, rest } = injuryLine(report);
  await expect(moment.getByRole("heading", { level: 2 })).toHaveText(`${lead} ${rest}`);
  await expect(moment.locator("[data-injuries] li")).toHaveCount(report.teams.reduce((total, team) => total + team.players.length, 0));
  await page.goto("/");
  await expect(page.locator("#next figcaption")).toContainText(`${lead} ${rest} ${opponentInjuryLine(report, placeName(next!.game.opponent))}`);
});
