import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

// One site-wide store for customer records. Keys:
//   lic/<sha256 of licence key>  -> customer record
//   chk/<checkout session id>    -> { licenceKey }  (claims the session so only one key is ever issued)
//   pi/<payment intent id>       -> { licHash }      (so refunds and disputes can find the licence)
//   evt/<webhook event id>       -> marker so each webhook is handled once
export const customers = () => getStore({ name: "kit-customers", consistency: "strong" });

export const env = (k: string, fallback = "") => Netlify.env.get(k) ?? fallback;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmac = (secret: string, msg: string) => createHmac("sha256", secret).update(msg).digest("hex");

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export const MAX_DEVICES = 3;

// HWK-XXXX-XXXX-XXXX-XXXX, no look-alike characters (0/O, 1/I).
export function newLicenceKey() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const group = () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("");
  return `HWK-${group()}-${group()}-${group()}-${group()}`;
}

export const normaliseKey = (k: string) => k.trim().toUpperCase().replace(/\s+/g, "");

export type CustomerRecord = {
  email: string;
  name: string;
  sessionId: string;
  paymentIntent?: string;
  amount?: number;
  currency?: string;
  consent?: string | null;
  createdAt: string;
  status: "active" | "revoked";
  revokedReason?: string;
  instances: string[];
  welcomeSent?: boolean;
  copies?: number[];
  copyCount?: number;
  refCode?: string;      // this buyer's friend code, e.g. FRIEND-7KQ2M
  referral?: string;     // promotion code id used on this order, if any
};

// Verifies Stripe's webhook signature (header "stripe-signature": t=...,v1=...).
export function verifyStripe(raw: string, header: string, secret: string, toleranceSec = 300) {
  const parts = Object.fromEntries(
    header.split(",").map((p) => p.split("=") as [string, string]).filter((p) => p.length === 2),
  );
  const t = Number(parts.t);
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = hmac(secret, `${t}.${raw}`);
  return sigs.some((s) => safeEqual(s, expected));
}

export async function stripeGet(path: string) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}` },
  });
  let body: any = null;
  try { body = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, status: res.status, body };
}

export async function stripePost(path: string, form: Record<string, string>, idempotencyKey?: string) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetch(`https://api.stripe.com/v1${path}`, { method: "POST", headers, body: new URLSearchParams(form) });
  let body: any = null;
  try { body = await res.json(); } catch { /* empty */ }
  return { ok: res.ok, status: res.status, body };
}

// We sell to UK buyers only (not VAT registered, so no overseas digital sales).
// A paid order with a non-UK billing address is refunded in full and gets no key.
export const SELL_COUNTRY = "GB";
export function buyerCountry(session: any): string {
  return String(session?.customer_details?.address?.country ?? "").toUpperCase();
}
export async function refundNonUk(session: any) {
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!pi) return false;
  const res = await stripePost("/refunds", { payment_intent: pi, reason: "requested_by_customer", "metadata[why]": "non-UK buyer" }, `nonuk-${session.id}`);
  return res.ok || res.body?.error?.code === "charge_already_refunded";
}

// Issues one licence per paid checkout session. Safe to call from the webhook
// and the welcome page at the same time: only the first caller creates the key.
// Returns { blocked: true } for a non-UK order (already refunded).
export async function issueLicence(session: any) {
  if (!session?.id || session.payment_status !== "paid") return null;
  if (buyerCountry(session) !== SELL_COUNTRY) {
    await refundNonUk(session);
    return { blocked: true as const };
  }
  const store = customers();
  const claim = await store.setJSON(`chk/${session.id}`, { licenceKey: newLicenceKey() }, { onlyIfNew: true });
  const { licenceKey } = (await store.get(`chk/${session.id}`, { type: "json" })) as { licenceKey: string };
  const licHash = sha256(licenceKey);
  if (claim.modified) {
    const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    const record: CustomerRecord = {
      email: session.customer_details?.email ?? session.customer_email ?? "",
      name: session.customer_details?.name ?? "",
      sessionId: session.id,
      paymentIntent,
      amount: session.amount_total,
      currency: session.currency,
      consent: session.consent?.terms_of_service ?? null,
      createdAt: new Date().toISOString(),
      status: "active",
      instances: [],
    };
    const discount = Number(session.total_details?.amount_discount ?? 0);
    const promo = session.discounts?.[0]?.promotion_code;
    if (discount > 0 && promo) record.referral = typeof promo === "string" ? promo : promo.id;
    await store.setJSON(`lic/${licHash}`, record);
    try {
      const g = await import("./growth.mts");
      await g.markLeadBought(record.email);
      if (record.referral) await g.growth().set(`refsale/${g.day()}/${session.id}`, record.referral);
    } catch (e) { console.error("growth hooks failed", e); }
    if (paymentIntent) await store.setJSON(`pi/${paymentIntent}`, { licHash });
  }
  const record = (await store.get(`lic/${licHash}`, { type: "json" })) as CustomerRecord | null;
  return { licenceKey, licHash, record, isNew: claim.modified };
}

export async function getRecord(licHash: string) {
  return (await customers().get(`lic/${licHash}`, { type: "json" })) as CustomerRecord | null;
}
export async function putRecord(licHash: string, rec: CustomerRecord) {
  await customers().setJSON(`lic/${licHash}`, rec);
}

// Hides a short buyer code in the instructions using zero-width characters,
// so a leaked copy can be traced to the licence it came from.
export function fingerprint(licHash: string) {
  const bits = parseInt(licHash.slice(0, 8), 16).toString(2).padStart(32, "0");
  return "⁠" + [...bits].map((b) => (b === "0" ? "​" : "‌")).join("") + "⁠";
}
