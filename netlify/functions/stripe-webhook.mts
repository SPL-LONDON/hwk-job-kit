import type { Config, Context } from "@netlify/functions";
import { customers, env, getRecord, issueLicence, json, putRecord, verifyStripe } from "../../lib/core.mts";
import { sendWelcomeOnce } from "../../lib/email.mts";
import { applyPurchase, revokePurchase } from "../../lib/jcflows.mts";

// Stripe calls this after a purchase, refund or dispute.
export default async (req: Request, context: Context) => {
  const raw = await req.text();
  const secret = env("STRIPE_WEBHOOK_SECRET");
  if (!secret || !verifyStripe(raw, req.headers.get("stripe-signature") ?? "", secret)) {
    return json({ error: "invalid signature" }, 400);
  }
  let event: any;
  try { event = JSON.parse(raw); } catch { return json({ error: "bad json" }, 400); }

  const store = customers();
  if (event.id) {
    const { modified } = await store.setJSON(`evt/${event.id}`, { type: event.type, at: new Date().toISOString() }, { onlyIfNew: true });
    if (!modified) return json({ ok: true, duplicate: true });
  }
  const obj = event.data?.object ?? {};

  if ((event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") && obj.metadata?.kind === "jc") {
    await applyPurchase(obj); return json({ ok: true, jc: true });
  }
  if ((event.type === "charge.refunded" && obj.refunded === true) || event.type === "charge.dispute.created") {
    const jpi = typeof obj.payment_intent === "string" ? obj.payment_intent : obj.payment_intent?.id;
    if (jpi && await revokePurchase(jpi)) return json({ ok: true, jc: "revoked" });
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const issued = await issueLicence(obj);
    if (issued && !("blocked" in issued)) await sendWelcomeOnce(issued);
    return json({ ok: true });
  }

  // Full refund or a dispute switches the licence off.
  const fullRefund = event.type === "charge.refunded" && obj.refunded === true;
  if (fullRefund || event.type === "charge.dispute.created") {
    const pi = typeof obj.payment_intent === "string" ? obj.payment_intent : obj.payment_intent?.id;
    const link = pi ? ((await store.get(`pi/${pi}`, { type: "json" })) as { licHash: string } | null) : null;
    const rec = link ? await getRecord(link.licHash) : null;
    if (link && rec) await putRecord(link.licHash, { ...rec, status: "revoked", revokedReason: event.type });
    else console.error(`${event.type}: no licence found for payment`, pi);
    return json({ ok: true });
  }

  return json({ ok: true, ignored: event.type });
};

export const config: Config = { path: "/api/stripe-webhook", method: "POST" };
