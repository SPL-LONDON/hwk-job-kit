import type { Config } from "@netlify/functions";
import { sha256 } from "../../lib/core.mts";
import {
  CV_WORDS, JOB_WORDS, MODEL_TAILOR, PASS_PER_DAY, PASS_TOTAL, addSpend, canSpend, claude, creditsLeft, getUser, passActive,
  putUser, readJson, reply, sessionEh, count, sign, today, trimWords, unsign, type JcUser, trialAvailable, trialAllowedNow, markTrial, addTrialSpend, cookies,
} from "../../lib/jc.mts";
import { CV_TOOL, PACK_TOOL, TAILOR_SYSTEM, TASK_CV, TASK_PACK, docsBlock } from "../../lib/jcprompts.mts";

// Paid tailoring, in two calls so each stays well inside the time limit:
//   part "cv"   uses one credit (or one pass use) and returns the tailored CV plus a 30-minute ticket
//   part "pack" uses the ticket (no extra credit) and returns the cover letter, email and interview prep
// The CV and advert are sent by the browser each time and never stored.
type Ticket = { eh: string; h: string; x: number; trial?: boolean };

function charge(u: JcUser): "pass" | "credit" | null {
  const d = today();
  if (passActive(u) && u.passUsed < PASS_TOTAL && (u.passDay?.d !== d || u.passDay.n < PASS_PER_DAY)) {
    u.passUsed++; u.passDay = { d, n: (u.passDay?.d === d ? u.passDay.n : 0) + 1 }; return "pass";
  }
  if (creditsLeft(u) > 0) { u.credits--; return "credit"; }
  return null;
}
function refund(u: JcUser, how: "pass" | "credit") {
  if (how === "pass") { u.passUsed = Math.max(0, u.passUsed - 1); if (u.passDay) u.passDay.n = Math.max(0, u.passDay.n - 1); }
  else u.credits++;
}

export default async (req: Request) => {
  const eh = sessionEh(req);
  // Who is this? A signed-in account, or (for the free first one only) this device.
  const dev = cookies(req).jc_d;
  const who = eh ?? (dev ? `dev:${dev}` : null);
  if (!who) return reply({ needLogin: true, error: "Run a free check first." }, 401);
  let b: any;
  try { b = await readJson(req, 300_000); } catch { return reply({ error: "That was too much text." }, 413); }
  const cv = trimWords(b.cv, CV_WORDS), job = trimWords(b.job, JOB_WORDS);
  if (cv.words < 120 || job.words < 40) return reply({ error: "We need your CV and the job advert again. Please score the job first." }, 400);
  const h = sha256(`${cv.text}\n${job.text}`).slice(0, 32);
  const hint = Array.isArray(b.keySkills) ? `\nThe advert's key requirements, from the score: ${b.keySkills.slice(0, 10).map((s: any) => String(s).slice(0, 80)).join("; ")}` : "";

  if (b.part === "pack") {
    const t = unsign<Ticket>(b.ticket);
    if (!t || t.eh !== who || t.h !== h) return reply({ error: "That tailoring session has expired. Start the tailoring again (it won't use another credit within 30 minutes of the first)." }, 403);
    if (!(await canSpend(0.04))) return reply({ paused: true, error: "Job Coach has paused for today. Your CV is ready; the rest will work tomorrow." }, 503);
    try {
      const r = await claude({ model: MODEL_TAILOR, system: TAILOR_SYSTEM, tools: [CV_TOOL, PACK_TOOL], tool: "application_pack", maxTokens: 2800, blocks: [docsBlock(cv.text, job.text), { type: "text", text: TASK_PACK + hint }] });
      await addSpend(r.gbp, "part");
      if (t.trial) await addTrialSpend(r.gbp);
      return reply({ pack: r.out });
    } catch (e: any) {
      console.error("pack failed", String(e?.message ?? e).slice(0, 120));
      return reply({ error: "That didn't work this time. Tap try again. It won't use another credit." }, 502);
    }
  }

  // part "cv": reuse a recent ticket for the same CV and job (no second charge), otherwise charge one use.
  const old = unsign<Ticket>(b.ticket);
  const reuse = !!old && old.eh === who && old.h === h;
  const user = eh ? await getUser(eh) : null;
  if (eh && !user) return reply({ needLogin: true, error: "Please sign in again." }, 401);
  let how: "pass" | "credit" | "trial" | null = reuse && old?.trial ? "trial" : null;
  if (!reuse) {
    how = user ? charge(user) : null;
    if (!how) {
      if (await trialAvailable(req, user)) {
        if (!(await trialAllowedNow(req))) return reply({ needCredits: true, error: "The free tailored application has already been used on this connection. You can buy a pack below." }, 402);
        how = "trial";
      } else return reply({ needCredits: true, error: eh ? "You've no tailored applications left." : "You've used your free tailored application." }, 402);
    }
  }
  if (!(await canSpend(0.04))) { if (user && (how === "pass" || how === "credit") && !reuse) refund(user, how); return reply({ paused: true, error: "Job Coach is very busy today and has paused. It'll be back tomorrow morning. Nothing was used." }, 503); }
  if (user && (how === "pass" || how === "credit") && !reuse) await putUser(eh!, user);
  try {
    const r = await claude({ model: MODEL_TAILOR, system: TAILOR_SYSTEM, tools: [CV_TOOL, PACK_TOOL], tool: "tailored_cv", maxTokens: 2600, blocks: [docsBlock(cv.text, job.text), { type: "text", text: TASK_CV + hint }] });
    await addSpend(r.gbp, reuse ? "part" : "tailor");
    if (how === "trial") { if (reuse) await addTrialSpend(r.gbp); else await markTrial(req, eh, r.gbp); }
    if (!reuse && eh) {
      const u2 = (await getUser(eh))!;
      u2.firstUse ??= new Date().toISOString();
      u2.totals = { scores: u2.totals?.scores ?? 0, tailors: (u2.totals?.tailors ?? 0) + 1 };
      if (how !== "trial") await count("paid_tailor");
      await putUser(eh, u2);
    }
    const ticket = reuse ? b.ticket : sign({ eh: who, h, x: Date.now() + 30 * 60e3, trial: how === "trial" });
    return reply({ cv: r.out, ticket, used: how ?? "none" });
  } catch (e: any) {
    console.error("cv failed", String(e?.message ?? e).slice(0, 120));
    if (eh && (how === "pass" || how === "credit") && !reuse) { const u3 = (await getUser(eh))!; refund(u3, how); await putUser(eh, u3); }
    return reply({ error: "Tailoring didn't work this time. Nothing was used. Please try again." }, 502);
  }
};

export const config: Config = { path: "/api/jc/tailor", method: "POST" };
