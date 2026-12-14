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
  // Hosted Job Coach daily counts (numbers only). jobCoach.byDay[day][name] and jobCoach.total[name].
  // Names: free_checks, signups, free_tailors, paid_tailors, checkout_opens, purchases_pack, purchases_pass, revenue_gbp, refunds, waitlist, ai_spend_gbp
  const jcs = getStore({ name: "jc", consistency: "strong" });
  const MAP: Record<string, string> = { signup: "signups", free_tailor: "free_tailors", paid_tailor: "paid_tailors", checkout_open: "checkout_opens", purchase_pack: "purchases_pack", purchase_pass: "purchases_pass", refund: "refunds", waitlist: "waitlist" };
  const jcDay: Record<string, Record<string, number>> = {};
  const jcTotal: Record<string, number> = {};
  const add = (d: string, k: string, v: number) => { (jcDay[d] ??= {})[k] = Math.round(((jcDay[d][k] ?? 0) + v) * 100) / 100; jcTotal[k] = Math.round(((jcTotal[k] ?? 0) + v) * 100) / 100; };
  for (const { key } of (await jcs.list({ prefix: "cnt/" })).blobs) {
    const [, d, name] = key.split("/");
    if (d < since) continue;
    const v = Number(await jcs.get(key)) || 0;
    if (name.startsWith("free_score")) add(d, "free_checks", v);
    else if (name === "revenue_pence") add(d, "revenue_gbp", v / 100);
    else if (MAP[name]) add(d, MAP[name], v);
  }
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    const sp: any = await jcs.get(`spend/${d}`, { type: "json" });
    if (sp?.gbp) add(d, "ai_spend_gbp", sp.gbp);
  }
  const jobCoach = { byDay: jcDay, total: jcTotal, note: "Counts start 14 Dec 2026. Free checks and sign-ups are counted by the Job Coach site itself." };
  return json({ since, days, total, byDay, botsIgnored: bots, allTime, leads, refClicks, refSales, score, jobCoach });
};

export const config: Config = { path: "/api/clicks", method: "GET" };
