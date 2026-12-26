import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CurrentSnapshot, DraftOrder, PlayoffPicture } from "../../src/lib/current";

const DAY = 86_400_000;
const AFC = { East: ["BUF", "NE", "NYJ", "MIA"], North: ["CIN", "PIT", "CLE", "BAL"], South: ["JAX", "HOU", "IND", "TEN"], West: ["DEN", "KC", "LV", "LAC"] };
const SEEDS = ["DEN", "BUF", "JAX", "CIN", "KC", "PIT", "NE"];
const OPEN = ["MIA", "LAC", "TEN", "IND", "NO", "PHI", "ARI", "ATL", "BAL", "DAL", "TB", "LV", "NYJ", "HOU", "WAS", "CLE", "LA", "GB"];

/** The published edition with every Jets game played and the Jets out, as it reads some days after the last one. */
export function finishedSeason(snapshot: CurrentSnapshot, daysAfter: number, { draft = true } = {}): CurrentSnapshot {
  const schedule = snapshot.schedule.filter((game) => game.seasonType === "REG")
    .map((game) => game.status === "final" ? game : { ...game, status: "final" as const, jetsScore: 13, oppScore: 20, outcome: "loss" as const });
  const lastDate = schedule.map((game) => game.date).sort().at(-1)!;
  const checkedAt = new Date(Date.parse(`${lastDate}T15:00:00Z`) + daysAfter * DAY).toISOString();
  const count = (outcome: string) => schedule.filter((game) => game.outcome === outcome).length;
  const jets = { wins: count("win"), losses: count("loss"), ties: count("tie") };
  const record = (team: string, index: number) => team === "NYJ" ? jets : { wins: index % 17, losses: 17 - index % 17, ties: 0 };
  const divisions = Object.entries(AFC).flatMap(([name, teams]) => teams.map((team) => ({ team, division: `AFC ${name}` })));
  const ranked = [...SEEDS.map((team) => divisions.find((row) => row.team === team)!), ...divisions.filter((row) => !SEEDS.includes(row.team))];
  const playoffs: PlayoffPicture = { conference: "AFC", checkedAt, eliminated: true,
    teams: ranked.map((row, index) => ({ ...row, seed: index < SEEDS.length ? index + 1 : null, ...record(row.team, 16 - index), left: 0 })) };
  const order: DraftOrder = { season: snapshot.season + 1, checkedAt, final: true,
    teams: OPEN.map((team, index) => ({ team, ...record(team, index), schedule: 0.5, pick: index + 1, through: index + 1 })) };
  return { ...snapshot, checkedAt, schedule, playoffs, draft: draft ? order : undefined, injuries: undefined };
}

/** Serve the finished build over another edition: the same files, with only current.json replaced. */
export async function serveEdition(current: CurrentSnapshot, port: number): Promise<{ url: string; stop: () => void }> {
  const root = process.cwd(), copy = mkdtempSync(path.join(tmpdir(), "ajetsfan-edition-"));
  const link = (from: string, to: string, except: string) => {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) if (name !== except) symlinkSync(path.join(from, name), path.join(to, name));
  };
  link(root, copy, "public");
  link(path.join(root, "public"), path.join(copy, "public"), "data");
  link(path.join(root, "public/data"), path.join(copy, "public/data"), "current.json");
  writeFileSync(path.join(copy, "public/data/current.json"), JSON.stringify(current));
  const url = `http://127.0.0.1:${port}`;
  const server: ChildProcess = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: copy, stdio: "ignore" });
  const stop = () => { server.kill(); rmSync(copy, { recursive: true, force: true }); };
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (server.exitCode !== null) break;
    if (await fetch(`${url}/game-day`).then((response) => response.ok, () => false)) return { url, stop };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  stop();
  throw new Error("The edition server did not start");
}

export const publishedEdition = () => JSON.parse(readFileSync(path.join(process.cwd(), "public/data/current.json"), "utf8")) as CurrentSnapshot;
