import type { Config, Context } from "@netlify/functions";
import { env, getRecord, json, newLicenceKey, normaliseKey, putRecord, safeEqual, sha256, type CustomerRecord } from "../../lib/core.mts";
import { sendWelcome } from "../../lib/email.mts";

// Support tools for King, used from /admin.html with the ADMIN_TOKEN.
// Actions: lookup, reset-devices, revoke, restore, resend-email.
export default async (req: Request, context: Context) => {
  let b: any = {};
  try { b = await req.json(); } catch { /* fall through */ }
  const token = env("ADMIN_TOKEN");
  if (!token || token.length < 24 || !safeEqual(String(b.token ?? ""), token)) return json({ error: "Not allowed." }, 401);

  // Free tester key: own key, 3-device limit, fingerprinted copy, can be switched off any time.
  if (b.action === "gift") {
    const email = String(b.email ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter the tester's email." }, 400);
    const newKey = newLicenceKey();
    const rec: CustomerRecord = {
      email, name: String(b.name ?? "").trim(), sessionId: `gift-${Date.now()}`, amount: 0, currency: "gbp",
      consent: "tester", createdAt: new Date().toISOString(), status: "active", instances: [],
    };
    await putRecord(sha256(newKey), rec);
    const sent = b.sendEmail ? await sendWelcome(email, rec.name, newKey) : { ok: false };
    return json({ ok: true, key: newKey, message: `Tester key: ${newKey}${sent.ok ? ` (emailed to ${email})` : ""}` });
  }

  const key = normaliseKey(String(b.key ?? ""));
  const licHash = sha256(key);
  const rec = await getRecord(licHash);
  if (!rec) return json({ error: "No licence with that key." }, 404);

  switch (b.action) {
    case "lookup":
      return json({ record: { ...rec, instances: rec.instances.length } });
    case "reset-devices":
      await putRecord(licHash, { ...rec, instances: [] });
      return json({ ok: true, message: "Devices reset. The buyer can open the kit on 3 new devices." });
    case "revoke":
      await putRecord(licHash, { ...rec, status: "revoked", revokedReason: String(b.reason ?? "revoked by admin") });
      return json({ ok: true, message: "Licence switched off." });
    case "restore":
      await putRecord(licHash, { ...rec, status: "active", revokedReason: undefined });
      return json({ ok: true, message: "Licence switched back on." });
    case "resend-email": {
      const sent = await sendWelcome(rec.email, rec.name, key);
      return json({ ok: sent.ok, message: sent.ok ? `Welcome email resent to ${rec.email}.` : "Email failed. Check the Resend key." });
    }
    default:
      return json({ error: "Unknown action." }, 400);
  }
};

export const config: Config = { path: "/api/admin", method: "POST" };
