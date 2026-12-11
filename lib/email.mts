import { env } from "./core.mts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export async function sendWelcome(to: string, name: string, licenceKey: string, refCode?: string) {
  const apiKey = env("RESEND_API_KEY");
  if (!apiKey || !to) return { ok: false, reason: "missing key or recipient" };
  const kitUrl = env("KIT_URL", "https://hwkholdings.com/jobs/kit/");
  const support = env("SUPPORT_EMAIL", "support@hwkholdings.com");
  const first = (name || "").split(" ")[0];
  const hello = first ? `Hi ${esc(first)},` : "Hi,";

  const html = `<!DOCTYPE html><html><body style="margin:0;background:#EDEAE2;font-family:Arial,Helvetica,sans-serif;color:#1B2033">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="background:#0B1120;border-radius:14px 14px 0 0;padding:24px;color:#F4F6FB">
<div style="font-size:12px;letter-spacing:2px;color:#9FB0E8">HWK JOB COACH</div>
<div style="font-size:24px;font-weight:bold;margin-top:8px">Your kit is ready.</div></div>
<div style="background:#fff;border-radius:0 0 14px 14px;padding:24px;font-size:15px;line-height:1.6">
<p>${hello}</p>
<p>Thanks for buying HWK Job Coach. Here's everything you need.</p>
<p style="margin:20px 0"><a href="${kitUrl}" style="background:#3D6BFF;color:#fff;text-decoration:none;border-radius:24px;padding:12px 22px;font-weight:bold">Open your kit</a></p>
<p><b>Your licence key</b><br><span style="font-family:monospace;font-size:16px;background:#F5F2EA;padding:6px 10px;border-radius:6px;display:inline-block;margin-top:4px">${esc(licenceKey)}</span></p>
<p>Keep this email. You'll need the key to open your kit on a new device. It works on up to 3 devices, and it's for you only.</p>
<p><b>Getting started takes about 10 minutes:</b><br>
1. Open your kit and copy your Job Coach instructions.<br>
2. Paste them into a new Claude or ChatGPT Project, and upload your CV and the CV template.<br>
3. Say "hi".</p>
${refCode ? `<p style="background:#F5F2EA;border-radius:10px;padding:14px 16px"><b>Know someone who's job hunting?</b><br>Send them your link and they get the kit for £4.99 instead of £9.99:<br><a href="https://hwkholdings.com/r/${refCode}" style="color:#2347C9;font-weight:bold">hwkholdings.com/r/${refCode}</a></p>` : ""}
<p style="font-size:13px;color:#5A6175;border-top:1px solid #E6E2D8;padding-top:14px;margin-top:20px">
At checkout you asked for immediate access to your kit and confirmed you understood that your 14-day right to cancel ends once access starts. Your rights if anything is faulty are in our <a href="https://hwkholdings.com/jobs/refunds" style="color:#2347C9">refund policy</a>.<br><br>
Questions? Reply to this email or write to ${esc(support)}.<br>
HWK Job Coach is a product of HWK Holdings Ltd, registered in England and Wales, company number 15492985. 128 City Road, London, EC1V 2NX.</p>
</div></div></body></html>`;

  const text = `${hello.replace(/&amp;/g, "&")}

Thanks for buying HWK Job Coach.

Open your kit: ${kitUrl}
Your licence key: ${licenceKey}

Keep this email. The key works on up to 3 devices, and it's for you only.
${refCode ? `\nKnow someone who's job hunting? Your link gets them the kit for £4.99 instead of £9.99: https://hwkholdings.com/r/${refCode}\n` : ""}
At checkout you asked for immediate access to your kit and confirmed you understood that your 14-day right to cancel ends once access starts. Refund policy: https://hwkholdings.com/jobs/refunds

Questions? ${support}
HWK Holdings Ltd, company number 15492985, 128 City Road, London, EC1V 2NX.`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env("FROM_EMAIL", "HWK Job Coach <kit@mail.hwkholdings.com>"),
      to: [to],
      reply_to: support,
      subject: "Your HWK Job Coach kit and licence key",
      html,
      text,
    }),
  });
  return { ok: res.ok, status: res.status };
}

// Sends the welcome email once per order, even if the webhook and the welcome page race.
import { customers, putRecord, type CustomerRecord } from "./core.mts";
export async function sendWelcomeOnce(issued: { licenceKey: string; licHash: string; record: CustomerRecord | null }) {
  const rec = issued.record;
  if (!rec || rec.welcomeSent) return;
  const store = customers();
  const { modified } = await store.setJSON(`mail/${rec.sessionId}`, { at: new Date().toISOString() }, { onlyIfNew: true });
  if (!modified) return;
  let refCode = rec.refCode;
  if (!refCode) {
    try { const g = await import("./growth.mts"); refCode = (await g.createFriendCode(issued.licHash)) ?? undefined; } catch (e) { console.error("friend code", e); }
  }
  const sent = await sendWelcome(rec.email, rec.name, issued.licenceKey, refCode);
  if (sent.ok) await putRecord(issued.licHash, { ...rec, welcomeSent: true, refCode });
  else { console.error("welcome email failed", sent); await store.delete(`mail/${rec.sessionId}`); }
}
