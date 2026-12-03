import type { Config, Context } from "@netlify/functions";
import { env, getRecord, json, normaliseKey, putRecord, safeEqual, sha256 } from "../../lib/core.mts";
import { sendWelcome } from "../../lib/email.mts";

// Support tools for King, used from /admin.html with the ADMIN_TOKEN.
// Actions: lookup, reset-devices, revoke, restore, resend-email.
export default async (req: Request, context: Context) => {
  let b: any = {};
  try { b = await req.json(); } catch { /* fall through */ }
  const token = env("ADMIN_TOKEN");
  if (!token || token.length < 24 || !safeEqual(String(b.token ?? ""), token)) return json({ error: "Not allowed." }, 401);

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
