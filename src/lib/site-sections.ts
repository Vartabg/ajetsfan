/** Pages rebuilt as focus views; they carry their own navigation instead of the site header and footer. */
export const FOCUS_ROUTES = ["/", "/game-day", "/team", "/team/roster", "/team/stats", "/team/news", "/legends", "/film-room", "/media", "/seasons", "/find", "/stories", "/history", "/history/trades", "/history/quarterbacks", "/puzzle", "/how-made"];
/** Every published destination shares the focus frame, including its detail pages. */
export const isFocusRoute = (pathname: string) => FOCUS_ROUTES.includes(pathname) || pathname === "/stories/monday-night-miracle" || /^\/seasons\/\d{4}(?:\/guide)?$/.test(pathname) || pathname.startsWith("/replay/") || pathname.startsWith("/games/") || pathname.startsWith("/players/") || pathname.startsWith("/legends/");

/** The one place to look up, rank or replay a game. The directory lists it first, as a button. */
export const FINDER = { href: "/find", label: "Find a game" };

/** Every destination the home page offers, in the order a visitor scans them. */
export const SECTIONS = [
  { href: "/game-day", label: "Game Day", note: "Schedule, standings and the matchup" },
  { href: "/team", label: "Team", note: "Roster, player stats and news" },
  { href: "/media", label: "Media", note: "Video, posts, articles and audio" },
  { href: "/seasons", label: "Seasons", note: "Every season’s results" },
  { href: "/legends", label: "Legends", note: "Ring of Honor, Hall of Famers and their stories" },
  { href: "/film-room", label: "Film Room", note: "Big plays, drawn out" },
  { href: "/puzzle", label: "Daily puzzle", note: "Which Jets game is it?" },
  { href: "/history", label: "History", note: "Classics, rivalries and wild finishes" },
  { href: "/history/trades", label: "Trade ledger", note: "Every pick, followed" },
  { href: "/history/quarterbacks", label: "Quarterbacks", note: "Every Jets starter since 1999" },
  { href: "/how-made", label: "How it’s made", note: "Sources and methods" },
];
