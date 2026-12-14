import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { env, json, safeEqual } from "../../lib/core.mts";

// Read-only click totals for the weekly report. GET /api/clicks?t=STATS_TOKEN&days=7
export default async (req: Request) => {
  const u = new URL(req.url);
  const token = env("STATS_TOKEN");
  if (!token || token.length < 24 || !safeEqual(u.searchParams.get("t") ?? u.searchParams.get("k") ?? "", token)) return json({ error: "Not allowed." }, 401);
  const days = Math.min(Math.max(parseInt(u.searchParams.get("days") ?? "7", 10) || 7, 1), 366);
  const since = new Date(Date.now() - (days - 1) * 864e5).toISOString().slice(0, 10);

  const byDay: Record<string, Record<string, number>> = {};
  const total: Record<string, number> = {};
  const allTime: Record<string, number> = {};
  let bots = 0;
  const { blobs } = await getStore("bio-clicks").list();
  for (const { key } of blobs) {
    const [day, src, kind] = key.split("/");
    if (kind !== "human") { if (day >= since) bots++; continue; }
    allTime[src] = (allTime[src] ?? 0) + 1;
    if (day < since) continue;
    total[src] = (total[src] ?? 0) + 1;
    (byDay[day] ??= {})[src] = (byDay[day][src] ?? 0) + 1;
  }
  // Growth: taster sign-ups, friend-link clicks and friend-price sales per day.
  const g = getStore({ name: "growth", consistency: "strong" });
  const perDay = async (prefix: string) => {
    const out: Record<string, number> = {}; let all = 0;
    for (const { key } of (await g.list({ prefix })).blobs) { const d = key.split("/")[1]; all++; if (d >= since) out[d] = (out[d] ?? 0) + 1; }
    return { byDay: out, allTime: all };
  };
  const [leads, refClicks, refSales] = await Promise.all([perDay("leadday/"), perDay("refclick/"), perDay("refsale/")]);
  // CV score page events: score[event][source] within the window.
  const score: Record<string, Record<string, number>> = {};
  for (const { key } of (await g.list({ prefix: "ev/" })).blobs) {
    const [, d, ev, s] = key.split("/");
    if (d < since) continue;
    (score[ev] ??= {})[s] = (score[ev][s] ?? 0) + 1;
  }
  return json({ since, days, total, byDay, botsIgnored: bots, allTime, leads, refClicks, refSales, score });
};

export const config: Config = { path: "/api/clicks", method: "GET" };
