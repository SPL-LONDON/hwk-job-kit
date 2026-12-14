import type { Config } from "@netlify/functions";
import { day, growth } from "../../lib/growth.mts";

// Anonymous counters for the free CV score page: view, run, share, taster, kit. No personal data.
const EVENTS = new Set(["view", "run", "share", "taster", "kit", "jc_view", "jc_score", "jc_email", "jc_tailor", "jc_checkout_pack", "jc_checkout_pass"]);
const GIF = Uint8Array.from(atob("R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="), (c) => c.charCodeAt(0));

export default async (req: Request) => {
  const u = new URL(req.url);
  const e = u.searchParams.get("e") ?? "";
  const src = (u.searchParams.get("src") ?? "direct").replace(/[^a-z0-9_-]/gi, "").slice(0, 20) || "direct";
  const ua = req.headers.get("user-agent") ?? "";
  if (EVENTS.has(e) && !/bot|crawl|spider|preview|headless/i.test(ua)) {
    try { await growth().set(`ev/${day()}/${e}/${src}/${crypto.randomUUID()}`, "1"); } catch { /* never block */ }
  }
  return new Response(GIF, { headers: { "content-type": "image/gif", "cache-control": "no-store", "access-control-allow-origin": "*" } });
};

export const config: Config = { path: "/api/ev", method: "GET" };
