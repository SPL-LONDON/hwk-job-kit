import type { Config } from "@netlify/functions";
import { jc } from "../../lib/jc.mts";
import { sendFollowUp } from "../../lib/jcflows.mts";

// Daily: 2-week and 4-week "did you get an interview?" emails, and deletes accounts idle for 12 months.
export default async () => {
  const now = Date.now();
  let sent = 0;
  const { blobs } = await jc().list({ prefix: "u/" });
  for (const { key } of blobs) {
    if (sent >= 60) break; // stays inside Resend's free daily allowance; the rest go tomorrow
    const u: any = await jc().get(key, { type: "json" });
    if (!u) continue;
    const eh = key.slice(2);
    const last = Math.max(Date.parse(u.createdAt ?? 0) || 0, Date.parse(u.passUntil ?? 0) || 0, Date.parse(u.creditsExpire ?? 0) || 0, Date.parse(u.firstUse ?? 0) || 0);
    if (now - last > 365 * 864e5 && !(u.credits > 0)) { await jc().delete(key); continue; }
    if (!u.firstUse) continue;
    const age = (now - Date.parse(u.firstUse)) / 864e5;
    if (age >= 14 && age < 40 && !u.sent?.w2) { if (await sendFollowUp(eh, "w2")) sent++; }
    else if (age >= 28 && age < 60 && !u.sent?.w4 && u.sent?.w2) { if (await sendFollowUp(eh, "w4")) sent++; }
  }
  console.log(`followups sent ${sent}`);
};

export const config: Config = { schedule: "17 10 * * *" };
