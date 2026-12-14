import { randomInt } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { env, hmac, sha256, stripePost } from "./core.mts";
import { SIG_HTML, SIG_TEXT } from "./jcmail.mts";

// Growth features added 11 Dec 2026: free taster email list, follow-up emails, referral codes.
// Store "growth" keys:
//   lead/<sha256 email>              -> Lead
//   leadday/<YYYY-MM-DD>/<hash>      -> marker, for counting sign-ups per day
//   refsale/<YYYY-MM-DD>/<session>   -> marker, a sale that used a friend code
//   refclick/<YYYY-MM-DD>/<uuid>     -> marker, a click on a friend link
export const growth = () => getStore({ name: "growth", consistency: "strong" });

export type Lead = {
  email: string;
  createdAt: string;
  consent: boolean;     // agreed to the follow-up emails
  step: number;         // follow-ups sent so far
  unsub?: boolean;
  boughtAt?: string;
};

export const day = (d = new Date()) => d.toISOString().slice(0, 10);
export const emailHash = (email: string) => sha256(email.trim().toLowerCase());
export const unsubToken = (hash: string) => hmac(env("KIT_SIGNING_SECRET"), `unsub|${hash}`).slice(0, 32);
export const unsubUrl = (hash: string) => `https://hwk-job-kit.netlify.app/api/unsub?l=${hash}&t=${unsubToken(hash)}`;

export const PAYMENT_LINK = "https://buy.stripe.com/4gM9AVgKMdZcbzvdr15sA00";
export const FRIEND_COUPON = "QconnReK"; // £5 off once, so a friend pays £4.99

export async function getLead(hash: string) {
  return (await growth().get(`lead/${hash}`, { type: "json" })) as Lead | null;
}
export async function putLead(hash: string, lead: Lead) {
  await growth().setJSON(`lead/${hash}`, lead);
}

// A buyer stops getting follow-ups.
export async function markLeadBought(email: string) {
  if (!email) return;
  const h = emailHash(email);
  const lead = await getLead(h);
  if (lead && !lead.boughtAt) await putLead(h, { ...lead, boughtAt: new Date().toISOString() });
}

// One personal friend code per buyer, e.g. FRIEND-7KQ2M. Returns null if Stripe refuses.
export async function createFriendCode(licHash: string): Promise<string | null> {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = "FRIEND-" + Array.from({ length: 5 }, () => abc[randomInt(abc.length)]).join("");
    const base = { code, max_redemptions: "25", "metadata[referrer]": licHash.slice(0, 16) };
    let res = await stripePost("/promotion_codes", { ...base, "promotion[type]": "coupon", "promotion[coupon]": FRIEND_COUPON });
    if (!res.ok && /promotion|coupon/i.test(String(res.body?.error?.param ?? res.body?.error?.message ?? ""))) {
      res = await stripePost("/promotion_codes", { ...base, coupon: FRIEND_COUPON }); // older API versions
    }
    if (res.ok) return code;
    if (res.body?.error?.code !== "resource_already_exists") { console.error("friend code failed", res.status, res.body?.error); return null; }
  }
  return null;
}

// ---------- Email sending (Resend) ----------
export async function sendMail(to: string, subject: string, html: string, text: string, unsub?: string) {
  const apiKey = env("RESEND_API_KEY");
  if (!apiKey || !to) return { ok: false, status: 0 };
  const headers: Record<string, string> = {};
  if (unsub) { headers["List-Unsubscribe"] = `<${unsub}>`; headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"; }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env("FROM_EMAIL", "HWK Job Coach <kit@mail.hwkholdings.com>"),
      to: [to], reply_to: env("SUPPORT_EMAIL", "support@hwkholdings.com"),
      subject, html, text, headers,
    }),
  });
  return { ok: res.ok, status: res.status };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const FOOT_TEXT = `HWK Job Coach is a product of HWK Holdings Ltd, registered in England and Wales, company number 15492985. 128 City Road, London, EC1V 2NX.`;

// Wraps paragraphs (plain text, blank-line separated) into the kit's email design.
export function render(title: string, paras: string[], unsub?: string, pre?: string) {
  const p = (s: string) => {
    if (s.startsWith("```")) return `<pre style="white-space:pre-wrap;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;background:#F5F2EA;border:1px solid #E6E2D8;border-radius:8px;padding:14px">${esc(s.replace(/^```\n?|```$/g, ""))}</pre>`;
    if (s.startsWith("[button]")) { const [label, url] = s.slice(8).split("|"); return `<p style="margin:22px 0"><a href="${url}" style="background:#3D6BFF;color:#fff;text-decoration:none;border-radius:24px;padding:12px 22px;font-weight:bold">${esc(label)}</a></p>`; }
    return `<p>${esc(s).replace(/\n/g, "<br>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")}</p>`;
  };
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#EDEAE2;font-family:Arial,Helvetica,sans-serif;color:#1B2033">
${pre ? `<div style="display:none;max-height:0;overflow:hidden">${esc(pre)}</div>` : ""}
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="background:#0B1120;border-radius:14px 14px 0 0;padding:24px;color:#F4F6FB">
<div style="font-size:12px;letter-spacing:2px;color:#9FB0E8">HWK JOB COACH</div>
<div style="font-size:22px;font-weight:bold;margin-top:8px">${esc(title)}</div></div>
<div style="background:#fff;border-radius:0 0 14px 14px;padding:24px;font-size:15px;line-height:1.6">
${paras.map(p).join("\n")}
<p style="font-size:12px;color:#5A6175;border-top:1px solid #E6E2D8;padding-top:14px;margin-top:20px">
${unsub ? `You're getting this because you asked for the free Quick Job Check. <a href="${unsub}" style="color:#2347C9">Unsubscribe</a> any time.<br><br>` : ""}</p>${SIG_HTML}
</div></div></body></html>`;
  const text = paras.map((s) => s.startsWith("[button]") ? s.slice(8).split("|").join(": ") : s.replace(/^```\n?|```$/g, "").replace(/\*\*/g, "")).join("\n\n")
    + `\n\n${unsub ? `Unsubscribe: ${unsub}` : ""}${SIG_TEXT}`;
  return { html, text };
}

// ---------- The free taster ----------
export const QUICK_CHECK_PROMPT = `QUICK JOB CHECK (free, from HWK Job Coach)

You are my quick job checker. I'm a UK job seeker. I will paste my CV, then a job advert.
1. Find the advert's 10 most important skills, duties, tools and qualifications. Count how many are clearly on my CV.
2. Score my fit out of 10. Must-haves count most, then nice-to-haves, then seniority, then pay and location.
3. Reply in this layout and nothing else:
[Job title], [company]
[🟢 8 to 10 APPLY, 🟠 6 to 7 WORTH A LOOK or 🔴 0 to 5 SKIP] [score]/10
✓ up to 3 things I clearly meet
✗ up to 2 gaps
Key skills on your CV: [x] of 10
Next step: [one line]
Use only what is on my CV. Never invent experience. Plain UK English.
Finish with: "Want a tailored CV, cover letter and interview prep for this job? That's the full HWK Job Coach: hwkholdings.com/jobs"`;

export function tasterEmail(unsub?: string) {
  return {
    subject: "Your free Quick Job Check",
    ...render("Your free Quick Job Check", [
      "Here's your Quick Job Check. It scores any job against your CV in about a minute, so you know whether it's worth your evening.",
      "**How to use it**\n1. Open ChatGPT or Claude. The free plan is fine.\n2. Copy everything in the box below and paste it into a new chat.\n3. Paste your CV, then paste a job advert. Messy copied text is fine.",
      "```" + QUICK_CHECK_PROMPT + "```",
      "Tip: check five jobs, then put your effort into the two with the best scores.",
      "Want the full version? HWK Job Coach writes the tailored CV as a Word file, the cover letter, an email to the hiring manager and your interview prep, all from the same job. £9.99, paid once.",
      "[button]See HWK Job Coach|https://hwkholdings.com/jobs/",
    ], unsub, "Paste it into ChatGPT or Claude, then paste your CV and a job."),
  };
}

// Follow-ups, only with consent. Day = days after sign-up.
export const FOLLOW_UPS: { day: number; subject: string; title: string; paras: string[] }[] = [
  {
    day: 2, subject: "How to read your job score", title: "How to read your job score",
    paras: [
      "Quick one on the score from your Quick Job Check.",
      "🟢 **8 to 10:** apply this week. You meet most of what they asked for.\n🟠 **6 to 7:** worth a look, but check the pay, hours and travel first.\n🔴 **5 or less:** let it go. Your time is better spent on a job you can win.",
      "Sending a few well matched applications is a better use of your evenings than sending lots of weak ones.",
      "If you haven't tried it yet, the prompt is in my first email. Search your inbox for \"Quick Job Check\".",
    ],
  },
  {
    day: 4, subject: "Use their words, not yours", title: "Use their words, not yours",
    paras: [
      "Your Quick Job Check counts how many of the advert's 10 key skills are clearly on your CV. Here's why that number matters.",
      "Hiring software and busy recruiters both scan your CV for the words in the advert. If the advert says \"stakeholder management\" and your CV says \"working with partners\", you can be missed even though you have the skill.",
      "So when you have the skill, use their wording. Only where it's true, never to cover a gap.",
      "HWK Job Coach does this for you when it writes your tailored CV, and shows your key skills score before and after.",
      "[button]See how it works|https://hwkholdings.com/jobs/",
    ],
  },
  {
    day: 7, subject: "Everything the full Job Coach does", title: "What the full Job Coach does",
    paras: [
      "The Quick Job Check tells you whether to apply. The full HWK Job Coach then helps you apply well, for each job you pick:",
      "✓ A tailored CV as a Word file, in your own CV's design\n✓ A short cover letter\n✓ An email to the hiring manager, and how to find them\n✓ Interview prep: the questions you're likely to get and how to answer from your CV\n✓ A full overview of each job, with gaps and red flags",
      "It works in your own ChatGPT or Claude, so your CV stays in your account. It's £9.99, paid once, with free updates for 12 months. Sales are open to UK buyers.",
      "[button]Get HWK Job Coach for £9.99|https://hwkholdings.com/jobs/",
    ],
  },
  {
    day: 10, subject: "Last email from me", title: "Last one from me",
    paras: [
      "This is my last email about the Job Coach, so I'll keep it short.",
      "Keep using your Quick Job Check. It's yours to keep, and it works on any job you find.",
      "If you want help with the CV, cover letter and interview prep for the jobs that score well, HWK Job Coach is here: £9.99, paid once.",
      "[button]See HWK Job Coach|https://hwkholdings.com/jobs/",
      "Good luck with the search.",
    ],
  },
];
