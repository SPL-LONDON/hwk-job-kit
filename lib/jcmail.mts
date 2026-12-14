// Emails for the hosted HWK Job Coach. Every email carries Chris's HWK signature (his rule: no exceptions).
import { env } from "./core.mts";
import { alertOnce, jc, today } from "./jc.mts";

export const SIG_HTML = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;border-collapse:collapse;background:#F5F3EE;font-family:Arial,Helvetica,sans-serif;margin-top:22px"><tr><td style="padding:18px 20px;border-left:4px solid #F2A541">
<div style="font:700 15px Arial,sans-serif;color:#0D1B2A">Chris Annan</div>
<div style="font:400 13px/20px Arial,sans-serif;color:#53677B">Founder, HWK AI Solutions</div>
<div style="font:700 13px/21px Arial,sans-serif;margin-top:4px"><a href="mailto:support@hwkholdings.com" style="color:#9F5B06;text-decoration:none">support@hwkholdings.com</a><span style="color:#9AA5AF;padding:0 8px">·</span><a href="https://hwkholdings.com/" style="color:#1B2B40;text-decoration:none">hwkholdings.com</a></div>
<div style="font:400 10.5px/16px Arial,sans-serif;color:#718096;margin-top:10px;border-top:1px solid #D6D7D3;padding-top:8px">HWK Holdings Ltd, registered in England and Wales, company no. 15492985<br>Registered office: 128 City Road, London, United Kingdom, EC1V 2NX</div>
</td></tr></table>`;
export const SIG_TEXT = `\n\nChris Annan\nFounder, HWK AI Solutions\nsupport@hwkholdings.com · hwkholdings.com\n\nHWK Holdings Ltd, registered in England and Wales, company no. 15492985\nRegistered office: 128 City Road, London, United Kingdom, EC1V 2NX`;

const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

// paras: plain text. "[button]Label|url" makes a button. "**x**" is bold.
export function layout(title: string, paras: string[], footNote?: string) {
  const p = (s: string) => {
    if (s.startsWith("[button]")) { const [l, u] = s.slice(8).split("|"); return `<p style="margin:20px 0"><a href="${u}" style="background:#3D6BFF;color:#fff;text-decoration:none;border-radius:24px;padding:12px 22px;font-weight:bold;display:inline-block">${esc(l)}</a></p>`; }
    if (s.startsWith("[buttons]")) { return `<p style="margin:20px 0">${s.slice(9).split("||").map((b) => { const [l, u] = b.split("|"); return `<a href="${u}" style="background:#3D6BFF;color:#fff;text-decoration:none;border-radius:24px;padding:12px 26px;font-weight:bold;display:inline-block;margin:0 10px 10px 0">${esc(l)}</a>`; }).join("")}</p>`; }
    return `<p style="margin:0 0 14px">${esc(s).replace(/\n/g, "<br>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>`;
  };
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#EDEAE2;font-family:Arial,Helvetica,sans-serif;color:#1B2033">
<div style="max-width:560px;margin:0 auto;padding:22px 14px">
<div style="background:#0B1120;border-radius:14px 14px 0 0;padding:20px 22px;color:#F4F6FB"><div style="font-size:12px;letter-spacing:2px;color:#9FB0E8">HWK JOB COACH</div><div style="font-size:21px;font-weight:bold;margin-top:6px">${esc(title)}</div></div>
<div style="background:#fff;border-radius:0 0 14px 14px;padding:22px;font-size:15px;line-height:1.6">${paras.map(p).join("")}
${footNote ? `<p style="font-size:12px;color:#5A6175;margin-top:18px">${footNote}</p>` : ""}${SIG_HTML}</div></div></body></html>`;
  const text = paras.map((s) => s.startsWith("[button]") ? s.slice(8).split("|").join(": ") : s.startsWith("[buttons]") ? s.slice(9).split("||").map((b) => b.split("|").join(": ")).join("\n") : s.replace(/\*\*/g, "")).join("\n\n")
    + (footNote ? `\n\n${footNote.replace(/<[^>]+>/g, "")}` : "") + SIG_TEXT;
  return { html, text };
}

// critical = sign-in links and purchase emails. They always go. Others wait when we near Resend's free daily limit.
export async function send(to: string, subject: string, body: { html: string; text: string }, opts: { critical?: boolean; unsub?: string } = {}) {
  const key = `mail/${today()}`;
  const n = Number((await jc().get(key)) ?? 0);
  if (!opts.critical && n >= 90) return { ok: false, deferred: true };
  const headers: Record<string, string> = {};
  if (opts.unsub) { headers["List-Unsubscribe"] = `<${opts.unsub}>`; headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"; }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env("FROM_EMAIL", "HWK Job Coach <kit@mail.hwkholdings.com>"), to: [to], reply_to: "support@hwkholdings.com", subject, html: body.html, text: body.text, headers }),
  });
  if (res.ok) {
    await jc().set(key, String(n + 1));
    if (n + 1 >= 80) await alertOnce(`mail80-${today()}`, `HWK Job Coach sent ${n + 1} emails today. Resend's free plan stops at 100 a day. Upgrading to Resend Pro ($20 a month) removes the limit.`);
  } else {
    console.error("resend failed", res.status);
    if (opts.critical) await alertOnce(`mailfail-${today()}`, `HWK Job Coach: an important email (sign-in or purchase) failed to send (Resend ${res.status}).`);
  }
  return { ok: res.ok };
}
