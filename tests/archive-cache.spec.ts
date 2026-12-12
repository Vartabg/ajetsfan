import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { season } from "../public/data/current.json";
import type { SnapGame } from "../src/lib/snap-types";

const game = "2022_02_NYJ_CLE";
const play = "/plays/" + game + "/4199";
const replay = "/replay/" + game;
const currentPack = "public/data/snaps/" + season + ".json.gz";
const current: SnapGame | undefined = existsSync(currentPack)
  ? JSON.parse(gunzipSync(readFileSync(currentPack)).toString()).games[0] : undefined;

test("bare prior-season readers reuse HTML without live subscriptions", async ({ request }) => {
  for (const path of [play, replay]) {
    const first = await request.get(path);
    expect(first.status()).toBe(200);
    const next = await request.get(path);
    expect(next.headers()["x-nextjs-cache"]).toBe("HIT");
    expect(await next.text()).toBe(await first.text());
    expect(await next.text()).not.toContain("data-football-refresh=");
  }
});

test("active editions and reader choices never share historical HTML", async ({ request }) => {
  const currentPages = current ? [`/plays/${current.id}/${current.plays[0].key}`, "/replay/" + current.id] : [];
  for (const path of [play + "?view=chalk", play + "?compare=1&margin=one", replay + "?play=4199&pace=all",
    replay + "?view=chalk", ...currentPages]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["cache-control"], path).toContain("no-store");
  }
  expect((await request.get(replay + "?play=4199&play=4224")).status()).toBe(404);
  expect((await request.get(`/replay/${season}_01_NYJ_TEN/recorded/local`)).status()).toBe(404);
  expect((await request.get(play + "/recorded/invalid")).status()).toBe(404);
});

test("quiet ticks still require cron authentication before checking editions", async ({ request }) => {
  for (const job of ["football", "analysis", "media"]) {
    const reply = await request.get("/api/cron/" + job);
    expect(reply.status()).toBe(401);
    expect(reply.headers()["cache-control"]).toBe("no-store");
  }
});

test("only the exact historical deck can receive immutable caching", async ({ request }) => {
  const frames = replay + "/frames";
  const original = await request.get(frames);
  const bytes = await original.body();
  expect(original.headers()["cache-control"]).toContain("max-age=300");
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const verified = await request.get(frames + "?v=" + digest);
  expect(verified.headers()["cache-control"]).toContain("immutable");
  expect((await verified.body()).equals(bytes)).toBe(true);
  for (const path of [frames + "?v=old", frames + "?v=" + digest + "&v=old",
    ...(current ? ["/replay/" + current.id + "/frames"] : []), "/replay/invalid/frames"]) {
    expect((await request.get(path)).headers()["cache-control"], path).toBe("no-store");
  }
});
