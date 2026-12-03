import type { Config, Context } from "@netlify/functions";
import { issueLicence, json, putRecord, stripeGet } from "../../lib/core.mts";
import { sendWelcomeOnce } from "../../lib/email.mts";

// The welcome page sends the checkout session id Stripe put in the success URL.
// We return the licence key so the buyer gets straight into their kit,
// even if Stripe's webhook hasn't arrived yet.
export default async (req: Request, context: Context) => {
  let sessionId = "";
  try { sessionId = String((await req.json()).session_id ?? ""); } catch { /* fall through */ }
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return json({ error: "Missing or invalid order reference." }, 400);

  const res = await stripeGet(`/checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (!res.ok) return json({ error: "We couldn't find that order. Check your email for your licence key." }, 404);
  if (res.body?.payment_status !== "paid") return json({ error: "Your payment is still processing. Try again in a minute." }, 409);

  const issued = await issueLicence(res.body);
  if (!issued) return json({ error: "Your licence key is on its way by email." }, 404);
  if ("blocked" in issued) return json({ error: "Sorry, the kit is only sold to UK buyers right now. We've refunded you in full. It can take 5 to 10 days to show on your statement.", final: true }, 403);
  await sendWelcomeOnce(issued);
  return json({ licenceKey: issued.licenceKey });
};

export const config: Config = { path: "/api/checkout", method: "POST" };
