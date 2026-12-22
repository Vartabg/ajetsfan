import type { Game } from "./games";
import type { Snap, SnapGame, SnapKick, SnapScore } from "./snap-types";

/** Some nflverse gamebooks append an injury update or another play to the original description. */
export function snapDescription(text: string): string {
  const withoutUpdates = text
    .replace(/(?:\s*\*\*\s*)?\binjury update\s*[:-][\s\S]*?(?=\s+(?:penalt(?:y|ies) on|the replay official|play challenged|fumbles)\b|$)/gi, "")
    .replace(/\s*\b(?:his return is (?:questionable|probable|doubtful)|he is out)\.(?=\s|$)/gi, "");
  // A replay report can recount the attempted next snap before giving this play's official ruling.
  const later = /\b(?:on (?:the )?(?:next|subsequent|following) (?:play|snap|drive|occurrence)|later in the (?:game|drive)|(?:will|would|did) not return|has returned to the game|went on to win)\b/i;
  if (!later.test(withoutUpdates)) return withoutUpdates.trim();
  return withoutUpdates.split(/(?<=[.!?])\s+/).filter((sentence) => !later.test(sentence)).join(" ").trim();
}

const integer = (value: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

function score(value: SnapScore | null): value is SnapScore {
  return Array.isArray(value) && value.length === 2 && value.every((n) => integer(n, 0));
}

/** Reconcile the provider's after-play estimate with its same-row change when both operands exist. */
export function validPostWp(post: number, before: number | null, change: number | null, tolerance: number): boolean {
  return Number.isFinite(post) && post >= 0 && post <= 1 &&
    (before == null || change == null || Math.abs(post - before - change) <= tolerance + Number.EPSILON);
}

const diagramFactKeys = ["direction", "passLength", "runGap", "shotgun", "defenders", "kick", "interceptionReturnYards"] as const;
const kickTypes = { kickoff: "kickoff", punt: "punt", fieldGoal: "field_goal", extraPoint: "extra_point" };
const kickKeys = new Set(["kind", "kicker", "returner", "kickYards", "returnYards", "touchback", "outcome"]);
const passKinds = new Set(["completion", "incompletion", "interception"]);
const tackleRoles = new Set(["soloTackle", "tackleWithAssist", "assistTackle"]);
const playerName = (name: unknown): name is string => typeof name === "string" && !!name.trim() && name.length <= 100;
const yards = (n: number, min: number) => Number.isSafeInteger(n) && n >= min && n <= 120;

function validKick(kick: SnapKick, play: Snap): boolean {
  if (!kick || typeof kick !== "object" || !Object.hasOwn(kickTypes, kick.kind) || play.type !== kickTypes[kick.kind] ||
    !play.possession || play.facts?.kind || Object.keys(kick).length < 2 || Object.keys(kick).some((key) => !kickKeys.has(key))) return false;
  if ([kick.kicker, kick.returner].some((name) => name !== undefined && !playerName(name))) return false;
  if (kick.kickYards !== undefined && !yards(kick.kickYards, 0)) return false;
  if (kick.kind === "fieldGoal" || kick.kind === "extraPoint") {
    return (kick.outcome === "made" || kick.outcome === "missed") &&
      kick.touchback === undefined && kick.returnYards === undefined && kick.returner === undefined;
  }
  return kick.outcome === undefined && (kick.touchback === undefined || (kick.touchback === true && kick.returner === undefined)) &&
    (kick.returnYards === undefined || (kick.returner !== undefined && yards(kick.returnYards, -120)));
}

function validDiagramFacts(play: Snap): boolean {
  const facts = play.facts;
  if (!facts) return true;
  const { kind, direction, passLength, runGap, interceptionReturnYards, defenders, kick, shotgun } = facts;
  const pass = passKinds.has(kind ?? "");
  if (direction !== undefined && ((!pass && kind !== "rush") || !["left", "middle", "right"].includes(direction))) return false;
  if (passLength !== undefined && (!pass || !["short", "deep"].includes(passLength))) return false;
  if (runGap !== undefined && (kind !== "rush" || !["end", "guard", "tackle"].includes(runGap))) return false;
  if (shotgun !== undefined && (!kind || shotgun !== true)) return false;
  if (interceptionReturnYards !== undefined && (kind !== "interception" || !facts.interceptor || !yards(interceptionReturnYards, -120))) return false;
  if (kick !== undefined && !validKick(kick, play)) return false;
  if (defenders !== undefined) {
    if (!Array.isArray(defenders) || !defenders.length || defenders.length > 12) return false;
    const names = new Set<string>();
    for (const defender of defenders) {
      if (!defender || Object.keys(defender).some((key) => key !== "name" && key !== "role") || !playerName(defender.name) || names.has(defender.name)) return false;
      names.add(defender.name);
      if (tackleRoles.has(defender.role)) {
        if (!["rush", "sack", "completion"].includes(kind ?? "") && kick?.returnYards === undefined) return false;
      } else if (defender.role === "sack" || defender.role === "halfSack") {
        if (kind !== "sack") return false;
      } else if (defender.role !== "passDefended" || (kind !== "incompletion" && kind !== "interception")) return false;
    }
  }
  return true;
}

const kinds = new Set(["completion", "incompletion", "interception", "rush", "sack", "kneel", "spike"]);
const booleanFacts = ["goalToGo", "firstDown", "touchdown", "simpleAdvance"] as const;
const playerFacts = ["passer", "target", "rusher", "interceptor"] as const;
const probabilities = ["dropbackProbability", "completionProbability"] as const;
const factKeys = new Set<string>(["timeouts", "kind", "turnovers", "yards", "airYards", "afterCatch", "epa", "thirdDownResult", "statCall", "statYards", "statTouchdown",
  "passerId", "targetId", "rusherId", ...booleanFacts, ...playerFacts, ...probabilities, ...diagramFactKeys]);

function validFacts(play: Snap): boolean {
  const facts = play.facts;
  if (facts === undefined) return true; // Earlier v1 season files.
  if (!facts || typeof facts !== "object" || Array.isArray(facts) || Object.keys(facts).some((k) => !factKeys.has(k)) || !validDiagramFacts(play)) return false;
  if (facts.thirdDownResult !== undefined && (play.down !== 3 || !play.possession ||
      !["converted", "failed", "no-attempt"].includes(facts.thirdDownResult))) return false;
  if (facts.statCall !== undefined || facts.statYards !== undefined || facts.statTouchdown !== undefined) {
    if (!play.possession || !play.down || (play.type !== "pass" && play.type !== "run" && !(play.type === null && facts.statCall)) ||
      facts.kick || facts.kind === "kneel" || facts.kind === "spike" || (!facts.kind && !facts.statCall)) return false;
    if (facts.statCall !== undefined && (facts.statCall !== "dropback" && facts.statCall !== "run" ||
        facts.statCall === "run" && play.type === "pass" ||
        facts.kind !== undefined && !(facts.kind === "rush" && facts.statCall === "dropback" && play.type === "run"))) return false;
    if (facts.statYards !== undefined && (facts.yards !== undefined || !integer(facts.statYards, -100, 100))) return false;
    if (facts.statTouchdown !== undefined) {
      const offense = play.possession === "jets" ? 0 : 1, defense = 1 - offense;
      if (facts.statTouchdown !== true || play.type === null || facts.touchdown !== undefined || facts.turnovers?.length ||
        (facts.kind !== undefined && facts.kind !== (play.type === "pass" ? "completion" : "rush")) || !play.before || !play.after ||
        play.after[offense] - play.before[offense] !== 6 || play.after[defense] !== play.before[defense]) return false;
    }
  }
  if (facts.timeouts !== undefined && (!score(facts.timeouts) || facts.timeouts.some((n) => n > 3))) return false;
  if (facts.kind !== undefined && !kinds.has(facts.kind)) return false;
  if (facts.turnovers !== undefined && (!Array.isArray(facts.turnovers) || !facts.turnovers.length ||
    facts.turnovers.some((value) => !["interception", "lostFumble", "downs"].includes(value)) ||
    new Set(facts.turnovers).size !== facts.turnovers.length ||
    (facts.turnovers.includes("downs") && facts.turnovers.length !== 1))) return false;
  if (booleanFacts.some((k) => facts[k] !== undefined && typeof facts[k] !== "boolean")) return false;
  if (playerFacts.some((k) => facts[k] !== undefined && (typeof facts[k] !== "string" || !facts[k].trim() || facts[k].length > 100))) return false;
  for (const [role, key] of [["rusher", "rusherId"], ["passer", "passerId"], ["target", "targetId"]] as const) {
    const id = facts[key];
    if (id === undefined) continue;
    const appropriate = role === "rusher" ? facts.kind === "rush" && play.type === "run" :
      ["completion", "incompletion", "interception"].includes(facts.kind ?? "") && play.type === "pass";
    if (!appropriate || !play.possession || !facts[role] || typeof id !== "string" || !/^00-\d{7}$/.test(id)) return false;
  }
  if (probabilities.some((k) => facts[k] !== undefined && (!Number.isFinite(facts[k]) || facts[k] < 0 || facts[k] > 1))) return false;
  if (facts.epa !== undefined && !Number.isFinite(facts.epa)) return false;
  if (facts.yards !== undefined && !integer(facts.yards, -100, 100)) return false;
  if ([facts.airYards, facts.afterCatch].some((n) => n !== undefined && !integer(n, -120, 120))) return false;
  if ((facts.completionProbability !== undefined || facts.airYards !== undefined) &&
    (!facts.target || !["completion", "incompletion", "interception"].includes(facts.kind ?? ""))) return false;
  if (facts.afterCatch !== undefined && (facts.kind !== "completion" || !facts.target)) return false;
  if (facts.simpleAdvance === true) {
    if ((facts.kind !== "rush" && facts.kind !== "completion") || play.possession === null ||
      play.down === null || play.distance === null || play.yardline === null || facts.yards === undefined) return false;
    const finish = play.yardline - facts.yards;
    if (finish < 0 || finish >= 100 || (finish === 0) !== (facts.touchdown === true)) return false;
  }
  return true;
}

function validPlay(play: Snap): boolean {
  return !!play && typeof play.key === "string" && /^[1-9]\d*$/.test(play.key) &&
    Number.isSafeInteger(Number(play.key)) && integer(play.quarter, 1) &&
    (play.clock === null || integer(play.clock, 0, 900)) &&
    (play.possession === null || play.possession === "jets" || play.possession === "opponent") &&
    (play.down === null || integer(play.down, 1, 4)) &&
    (play.distance === null || integer(play.distance, 0, 100)) &&
    (play.yardline === null || integer(play.yardline, 0, 100)) &&
    (play.before === null || score(play.before)) && (play.after === null || score(play.after)) &&
    (play.drive === null || integer(play.drive, 1)) &&
    (play.wp === null || Number.isFinite(play.wp) && play.wp >= 0 && play.wp <= 1) &&
    (play.delta === null || Number.isFinite(play.delta) && Math.abs(play.delta) <= 1) &&
    // The published pre, post and delta each round independently to .001.
    (play.postWp == null || validPostWp(play.postWp, play.wp, play.delta, 0.002)) &&
    (play.type === null || typeof play.type === "string" && !!play.type.trim()) &&
    typeof play.description === "string" && !!play.description.trim() && validFacts(play);
}

/** Games stay in source play order. IDs are identities, not order keys. */
export function validateSnapGames(games: SnapGame[], season: number): SnapGame[] {
  const ids = new Set<string>();
  for (const game of games) {
    if (!game || typeof game.id !== "string" || !game.id.startsWith(`${season}_`) ||
      !/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(game.id) || ids.has(game.id) ||
      game.source !== "nflverse" || !/^\d{4}-\d{2}-\d{2}$/.test(game.date) ||
      !/^[A-Z]{2,3}$/.test(game.opponent) || typeof game.home !== "boolean" || !score(game.final) ||
      !Array.isArray(game.plays) || !game.plays.length) throw new Error(`Invalid game in snap season ${season}`);
    ids.add(game.id);
    const keys = new Set<string>();
    for (const play of game.plays) {
      if (!validPlay(play) || keys.has(play.key)) throw new Error(`Invalid or repeated play in ${game.id}`);
      keys.add(play.key);
    }
  }
  return games;
}

/** Compressed season files contain complete games. */
export function parseSnapSeason(json: string, season: number): SnapGame[] {
  const file = JSON.parse(json) as { schemaVersion: number; season: number; games: SnapGame[] };
  if (file?.schemaVersion !== 1 || file.season !== season || !Array.isArray(file.games) || !file.games.length)
    throw new Error(`Invalid snap season ${season}`);
  return validateSnapGames(file.games, season);
}

/** Recheck compiled evidence against this request's published football edition, including historical fixtures. */
export function snapMatchesFixture(game: SnapGame, fixture: Game | undefined): boolean {
  return !!fixture && game.id === fixture.id && game.date === fixture.date && game.home === fixture.atHome &&
    game.opponent === fixture.opponent && game.final !== null &&
    game.final[0] === fixture.jetsScore && game.final[1] === fixture.oppScore;
}
