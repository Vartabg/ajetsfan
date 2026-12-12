import type { NextConfig } from "next";
import path from "node:path";
import { season } from "./public/data/current.json";
import { buildSecurityHeaders } from "./src/lib/security-headers.mjs";
// Editorial and roster images retain their fixed publisher paths. Media pictures use the local,
// versioned catalog route, so a feed can add any number of exact recorded pictures.
const publisherPatterns = [
  { protocol: "https" as const, hostname: "i.ytimg.com", port: "", pathname: "/vi/**", search: "" },
  { protocol: "https" as const, hostname: "static.clubs.nfl.com", port: "", pathname: "/image/upload/*/jets/**", search: "" },
  { protocol: "https" as const, hostname: "static.clubs.nfl.com", port: "", pathname: "/image/private/t_editorial_landscape_12_desktop_3x/f_auto/jets/zlqrkeixkuukaccd4ctj.jpg", search: "" },
  { protocol: "https" as const, hostname: "static.www.nfl.com", port: "", pathname: "/image/upload/**", search: "" },
  { protocol: "https" as const, hostname: "static.www.nfl.com", port: "", pathname: "/image/private/**", search: "" },
  { protocol: "https" as const, hostname: "a.espncdn.com", port: "", pathname: "/i/headshots/nfl/players/**", search: "" },
];

// Only bare historical records have one answer per path. Filters, clocks and
// provider IDs stay on the regular query-aware readers.
const edition = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || "local";
const past = Array.from({ length: season - 1999 }, (_, index) => 1999 + index).join("|");
const game = `:game((?:${past})_[0-9]{2}_(?:NYJ_[A-Z]{2,3}|[A-Z]{2,3}_NYJ))`;
const missing = (...keys: string[]) => keys.map(key => ({ type: "query" as const, key }));

const nextConfig: NextConfig = {
  env: { ARCHIVE_EDITION: edition, ARCHIVE_SEASON: String(season) },
  poweredByHeader: false,
  async headers() {
    return buildSecurityHeaders({
      isProduction: process.env.NODE_ENV === "production",
      isVercel: Boolean(process.env.VERCEL),
    });
  },
  // The public snapshot URL must use the same runtime edition as pages and health.
  rewrites: () => ({ beforeFiles: [
    { source: `/plays/${game}/:play([1-9][0-9]{0,8})`,
      missing: missing("view", "compare", "window", "margin", "possession", "down", "distance", "outcome", "p", "quarter", "time"),
      destination: `/plays/:game/:play/recorded/${edition}` },
    { source: `/replay/${game}`, missing: missing("play", "pace", "view"),
      destination: `/replay/:game/recorded/${edition}` },
    { source: "/data/media.json", destination: "/api/media" },
    ...["current", "coverage", "live", "games", "analytics", "season-rankings", "nextgen-stats", "league-history"].map((dataset) => ({ source: `/data/${dataset}.json`, destination: `/api/football/${dataset}` })),
    { source: "/data/curves/:id.json", destination: "/api/football/curve/:id" },
    { source: "/data/drives/:season.json", destination: "/api/football/drives/:season" },
  ] }),
  // The home directory is itself a git repo with a stray package-lock.json.
  // Pin the root so Turbopack does not walk up into it.
  turbopack: { root: path.resolve(".") },
  // The native extractor runs only in the analysis timer, never in score or page handlers.
  serverExternalPackages: ["@duckdb/node-api", "@duckdb/node-bindings"],
  outputFileTracingIncludes: {
    "/*": ["./public/data/*.json", "./public/data/drives/*.json"],
    // Player pages read every season's player file (readdir), which tracing cannot follow on its own.
    "/players/*": ["./public/data/players/*.json"],
    // Match the directory itself. The two Film Room stories also contain a /replay segment.
    "/replay!(/**)": ["./public/data/snaps/*.json.gz"],
    "/replay/\\[game\\]{,/frames,/read,/recorded/*}": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
    "/team/stats": ["./public/data/snaps/*.json.gz"],
    "/replay/studies/\\[study\\]": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
    "/replay/studies/fourth-down": ["./public/data/snaps/*.json.gz"],
    "/replay/studies/defense": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
    "/replay/studies/player": ["./public/data/snaps/*.json.gz", "./public/data/players/*.json"],
    "/film-room/replay/davis-cleveland": ["./public/data/snaps/2022.json.gz", "./public/data/participation/2022.json.gz"],
    "/plays": ["./public/data/snaps/*.json.gz"],
    "/plays/*": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
    "/games/*": ["./public/data/snaps/*.json.gz"],
    "/find": ["./public/data/snaps/*.json.gz"],
    "/stories": ["./public/data/snaps/*.json.gz"],
    "/api/cron/analysis": ["./node_modules/@duckdb/node-bindings-linux-x64/**/*", "./public/data/curves/*.json"],
  },
  // The generic football snapshot fallback also traces subdirectories. Only routes
  // that actually open a snap season need the compressed play-by-play archive.
  outputFileTracingExcludes: {
    "/{api,discover,game-day,history,how-made,legends,media,morgue,players,puzzle,seasons}{,/**}": ["./public/data/snaps/*.json.gz"],
    "/film-room": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
    "/film-room/replay/wilson-cleveland": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
    "/film-room/replay/davis-cleveland": ["./public/data/{snaps,participation}/{19*,20[013-9]*,202[013-9]}.json.gz", "./public/data/players/*.json"],
    "/replay/studies/defense": ["./public/data/players/*.json"],
    "/team": ["./public/data/snaps/*.json.gz"],
    "/team/!(stats){,/**}": ["./public/data/snaps/*.json.gz"],
    "/{api,discover,find,game-day,games,history,how-made,legends,media,morgue,players,puzzle,seasons,stories,team}{,/**}": ["./public/data/participation/*.json.gz"],
    "/{replay,plays}{,/page}": ["./public/data/participation/*.json.gz"],
    "/replay/studies/{fourth-down,player}{,/**}": ["./public/data/participation/*.json.gz"],
    "/**/opengraph-image": ["./public/data/snaps/*.json.gz", "./public/data/participation/*.json.gz"],
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      ...publisherPatterns,
    ],
    maximumRedirects: 0,
  },
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
