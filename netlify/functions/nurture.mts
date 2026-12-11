import type { Config } from "@netlify/functions";
import { FOLLOW_UPS, getLead, growth, putLead, render, sendMail, unsubUrl } from "../../lib/growth.mts";

// Daily: sends the Quick Job Check follow-up emails that are due. Only to people who ticked
// the box, who haven't unsubscribed and haven't bought. At most one email per person per day.
export default async () => {
  const { blobs } = await growth().list({ prefix: "lead/" });
  let sent = 0, failed = 0;
  for (const { key } of blobs) {
    const h = key.slice(5);
    const lead = await getLead(h);
    if (!lead) continue;
    // Keep sign-ups for 12 months at most (privacy policy).
    if (Date.now() - Date.parse(lead.createdAt) > 365 * 864e5) { await growth().delete(key); continue; }
    if (!lead.consent || lead.unsub || lead.boughtAt || lead.step >= FOLLOW_UPS.length) continue;
    const next = FOLLOW_UPS[lead.step];
    const ageDays = (Date.now() - Date.parse(lead.createdAt)) / 864e5;
    if (ageDays < next.day - 0.25) continue;
    const u = unsubUrl(h);
    const m = render(next.title, next.paras, u);
    const r = await sendMail(lead.email, next.subject, m.html, m.text, u);
    if (r.ok) { await putLead(h, { ...lead, step: lead.step + 1 }); sent++; } else failed++;
  }
  console.log(`nurture: ${sent} sent, ${failed} failed, ${blobs.length} leads`);
};

export const config: Config = { schedule: "0 9 * * *" };
