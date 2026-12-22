import type { Game } from "./games";
import type { ResultGame } from "./current";
import { teamIdentity, teamName } from "./teams";

export const gameHref = (id: string) => `/games/${encodeURIComponent(id)}`;

type SearchableGame = ResultGame & { keyPlay?: Game["keyPlay"] };

function opponentSearchName(game: Pick<ResultGame, "opponentDisplay" | "season">): string {
  if (game.opponentDisplay === "WAS") {
    if (game.season < 2020) return "Washington Redskins";
    if (game.season < 2022) return "Washington Football Team";
    return "Washington Commanders";
  }
  return teamName(game.opponentDisplay);
}

const normalize = (value: string) => value.toLowerCase().replace(/[.'’]/g, "").replace(/[–—]/g, "-").replace(/[,!?;]+/g, " ");

export function gameSearchMatcher(query: string) {
  // With a nickname, LA is the city. A bare LA is the source code for the Rams.
  const words = normalize(query).replace(/\bla\s+(?=chargers\b|rams\b)/g, "los angeles ").trim().split(/\s+/).filter(Boolean);
  const terms = words.length > 1 ? words.filter((word) => word !== "vs" && word !== "versus") : words;
  // The Saints’ source code is also a word in play descriptions such as “no good”.
  const teamCodes = new Set(terms.filter((word) => (word !== "no" || terms.length === 1) && teamIdentity(word.toUpperCase())));

  return (game: SearchableGame, related = "") => {
    if (!terms.length) return true;
    const codes = ["NYJ", game.opponent, game.opponentDisplay].map((code) => code.toLowerCase());
    const searchable = normalize([
      game.id, game.date, game.season, game.keyPlay?.desc, game.jetsScore, game.oppScore, `${game.jetsScore}-${game.oppScore}`,
      teamName("NYJ"), game.atHome ? "vs" : "at", opponentSearchName(game), related,
    ].join(" "));
    return terms.every((term) => teamCodes.has(term) ? codes.includes(term) : searchable.includes(term));
  };
}
