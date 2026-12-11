import type { Config } from "@netlify/functions";
import { safeEqual } from "../../lib/core.mts";
import { getLead, putLead, unsubToken } from "../../lib/growth.mts";

// One-click unsubscribe from the Quick Job Check follow-up emails.
const page = (msg: string) => new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>HWK Job Coach</title><body style="font-family:Arial,sans-serif;background:#EDEAE2;color:#1B2033;padding:40px 20px"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:14px;padding:28px"><p style="font-size:12px;letter-spacing:2px;color:#5A6175">HWK JOB COACH</p><p style="font-size:18px">${msg}</p></div></body>`, { headers: { "content-type": "text/html; charset=utf-8" } });

export default async (req: Request) => {
  const u = new URL(req.url);
  const h = u.searchParams.get("l") ?? "", t = u.searchParams.get("t") ?? "";
  if (!/^[a-f0-9]{64}$/.test(h) || !safeEqual(t, unsubToken(h))) return page("That link doesn't look right. Email support@hwkholdings.com and we'll take you off the list.");
  const lead = await getLead(h);
  if (lead) await putLead(h, { ...lead, unsub: true });
  return page("You're unsubscribed. You won't get any more emails about the Quick Job Check.");
};

export const config: Config = { path: "/api/unsub", method: ["GET", "POST"] };
