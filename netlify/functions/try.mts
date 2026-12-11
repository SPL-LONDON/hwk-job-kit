import type { Config } from "@netlify/functions";
import { growth, day, emailHash, getLead, putLead, sendMail, tasterEmail, unsubUrl, type Lead } from "../../lib/growth.mts";

// Free Quick Job Check sign-up. Called from hwkholdings.com/try (a page served from this site).
const ORIGINS = ["https://hwkholdings.com", "https://www.hwkholdings.com", "https://hwk-job-kit.netlify.app"];
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", Vary: "Origin" };
};
const reply = (req: Request, data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req) } });

export default async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  let b: any = {};
  try { b = await req.json(); } catch { /* fall through */ }
  if (b.website) return reply(req, { ok: true }); // honeypot: bots fill the hidden field
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return reply(req, { error: "Please enter a real email address." }, 400);
  const consent = b.consent === true;

  // Daily safety cap so the form can't be used to spam people.
  const today = day();
  const { blobs } = await growth().list({ prefix: `leadday/${today}/` });
  if (blobs.length >= 300) return reply(req, { error: "We're busy right now. Please try again tomorrow." }, 429);

  const h = emailHash(email);
  const old = await getLead(h);
  if (old && Date.now() - Date.parse(old.createdAt) < 864e5) return reply(req, { ok: true, again: true });
  const lead: Lead = old
    ? { ...old, consent: old.consent || consent, unsub: consent ? false : old.unsub }
    : { email, createdAt: new Date().toISOString(), consent, step: 0 };
  await putLead(h, lead);
  if (!old) await growth().set(`leadday/${today}/${h}`, "1");

  const m = tasterEmail(lead.consent && !lead.unsub ? unsubUrl(h) : undefined);
  const sent = await sendMail(email, m.subject, m.html, m.text, lead.consent ? unsubUrl(h) : undefined);
  if (!sent.ok) return reply(req, { error: "We couldn't send the email. Please check the address and try again." }, 502);
  return reply(req, { ok: true });
};

export const config: Config = { path: "/api/try", method: ["POST", "OPTIONS"] };
