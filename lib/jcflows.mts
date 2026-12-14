// Account, purchase and follow-up helpers for the hosted Job Coach.
import { stripePost, buyerCountry, refundNonUk } from "./core.mts";
import {
  count, CREDIT_DAYS, PACK_CREDITS, PASS_DAYS, PRICE_PACK, PRICE_PASS, SITE, ensureUser, ehash, getUser, jc, putUser, sign, unsign,
} from "./jc.mts";
import { layout, send } from "./jcmail.mts";

export const TRUSTPILOT = "https://uk.trustpilot.com/evaluate/hwkholdings.com";

// ---------- Magic link sign-in ----------
export async function sendLoginLink(email: string, consent: boolean, next = "/jobs/") {
  const { eh } = await ensureUser(email, consent);
  const t = sign({ eh, k: "login", n: next.startsWith("/") ? next.slice(0, 200) : "/jobs/", x: Date.now() + 30 * 60e3 });
  const link = `${SITE()}/api/jc/verify?t=${encodeURIComponent(t)}`;
  return send(email, "Your HWK Job Coach sign-in link", layout("Your sign-in link", [
    "Tap the button to sign in to HWK Job Coach. The link works for 30 minutes.",
    `[button]Sign in|${link}`,
    "If you didn't ask for this, you can ignore this email.",
  ]), { critical: true });
}

// ---------- Purchases ----------
export async function createCheckout(eh: string, email: string, plan: "pack" | "pass") {
  const price = plan === "pass" ? PRICE_PASS : PRICE_PACK;
  const res = await stripePost("/checkout/sessions", {
    mode: "payment",
    "line_items[0][price]": price, "line_items[0][quantity]": "1",
    customer_email: email,
    "metadata[kind]": "jc", "metadata[plan]": plan, "metadata[eh]": eh,
    "payment_intent_data[metadata][kind]": "jc", "payment_intent_data[metadata][eh]": eh, "payment_intent_data[metadata][plan]": plan,
    billing_address_collection: "required",
    allow_promotion_codes: "true",
    "custom_text[submit][message]": "You get access straight away. If you haven't used any tailored applications, you can cancel within 14 days for a full refund. Using one ends your right to cancel this purchase.",
    success_url: `${SITE()}/jobs/?paid=1`,
    cancel_url: `${SITE()}/jobs/?cancelled=1`,
  });
  if (res.ok) await count("checkout_open");
  return res.ok ? (res.body.url as string) : null;
}

// Called from the Stripe webhook for jc purchases. Idempotent per session.
export async function applyPurchase(session: any) {
  const plan = session.metadata?.plan === "pass" ? "pass" : "pack";
  const email = String(session.customer_details?.email ?? session.customer_email ?? "").toLowerCase();
  if (!email) return;
  if (session.payment_status !== "paid") return;
  const { modified } = await jc().set(`sess/${session.id}`, "1", { onlyIfNew: true });
  if (!modified) return;
  if (buyerCountry(session) !== "GB") {
    await refundNonUk(session);
    await send(email, "Your HWK Job Coach payment was refunded", layout("Payment refunded", [
      "HWK Job Coach is only on sale to UK buyers at the moment, so we've refunded your payment in full.",
      "It should reach your account within 5 to 10 working days.",
    ]), { critical: true });
    return;
  }
  const eh = session.metadata?.eh || ehash(email);
  const { user } = await ensureUser(email);
  const now = Date.now();
  if (plan === "pass") {
    const base = user.passUntil && Date.parse(user.passUntil) > now ? Date.parse(user.passUntil) : now;
    user.passUntil = new Date(base + PASS_DAYS * 864e5).toISOString();
    user.passStart = new Date(now).toISOString();
    user.passUsed = 0;
  } else {
    user.credits = (user.credits ?? 0) + PACK_CREDITS;
    user.creditsExpire = new Date(now + CREDIT_DAYS * 864e5).toISOString();
  }
  await putUser(eh, user);
  await count(plan === "pass" ? "purchase_pass" : "purchase_pack");
  await count("revenue_pence", Number(session.amount_total) || (plan === "pass" ? 799 : 499));
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (pi) await jc().setJSON(`pi/${pi}`, { eh, plan });
  const link = `${SITE()}/api/jc/verify?t=${encodeURIComponent(sign({ eh, k: "login", n: "/jobs/", x: now + 7 * 864e5 }))}`;
  await send(email, plan === "pass" ? "Your 30-day Job Coach pass is ready" : "Your 10 tailored applications are ready", layout("Thanks, you're all set", [
    plan === "pass"
      ? `Your pass is live until **${new Date(user.passUntil!).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}**. That's up to 45 tailored applications, 5 a day.`
      : "You now have **10 tailored applications**. They last 12 months.",
    "Each one gives you a tailored CV (Word file), a cover letter, an email to the hiring manager and interview prep for that job.",
    `[button]Open Job Coach|${link}`,
    "Not happy? Email support@hwkholdings.com within 14 days and we'll refund you if you haven't used any of it.",
  ]), { critical: true });
}

// Full refund or dispute: take back what's left.
export async function revokePurchase(pi: string) {
  const rec = (await jc().get(`pi/${pi}`, { type: "json" })) as { eh: string; plan: string } | null;
  if (!rec) return false;
  await count("refund");
  const u = await getUser(rec.eh);
  if (!u) return true;
  if (rec.plan === "pass") { u.passUntil = new Date().toISOString(); }
  else u.credits = Math.max(0, (u.credits ?? 0) - PACK_CREDITS);
  await putUser(rec.eh, u);
  return true;
}

// ---------- Outcome follow-ups (2 and 4 weeks after first use) ----------
export const outcomeLink = (eh: string, w: "w2" | "w4", a: "yes" | "no") =>
  `${SITE()}/api/jc/outcome?t=${encodeURIComponent(sign({ eh, w, a, x: Date.now() + 120 * 864e5 }))}`;

export async function sendFollowUp(eh: string, w: "w2" | "w4") {
  const u = await getUser(eh);
  if (!u) return false;
  const paras = [
    w === "w2" ? "It's been two weeks since you first used HWK Job Coach." : "It's been a month since you first used HWK Job Coach.",
    "**Have you had an interview since then?** One tap tells us. We use the totals to see if Job Coach really helps.",
    `[buttons]Yes|${outcomeLink(eh, w, "yes")}||Not yet|${outcomeLink(eh, w, "no")}`,
  ];
  if (w === "w2") paras.push(`We'd also value an honest review, good or bad, on Trustpilot. It takes a minute.\n${TRUSTPILOT}`);
  paras.push("Good luck with the search.");
  const r = await send(u.email, w === "w2" ? "Quick one: any interviews yet?" : "One month on: how's the job search?", layout(w === "w2" ? "Any interviews yet?" : "How's it going?", paras));
  if (r.ok) { u.sent = { ...(u.sent ?? {}), [w]: new Date().toISOString() }; await putUser(eh, u); }
  return r.ok;
}

export async function recordOutcome(token: string) {
  const t = unsign<{ eh: string; w: "w2" | "w4"; a: "yes" | "no" }>(token);
  if (!t) return null;
  const u = await getUser(t.eh);
  if (!u) return null;
  if (u.outcome?.[t.w] === t.a) return t;
  const prev = u.outcome?.[t.w];
  u.outcome = { ...(u.outcome ?? {}), [t.w]: t.a };
  await putUser(t.eh, u);
  const key = `outcomes/${t.w}`;
  const c = ((await jc().get(key, { type: "json" })) as Record<string, number>) ?? { yes: 0, no: 0 };
  if (prev) c[prev] = Math.max(0, (c[prev] ?? 0) - 1);
  c[t.a] = (c[t.a] ?? 0) + 1;
  await jc().setJSON(key, c);
  return t;
}
