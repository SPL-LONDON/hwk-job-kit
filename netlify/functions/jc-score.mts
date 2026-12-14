import type { Config } from "@netlify/functions";
import {
  ANON_IP_PER_DAY, ANON_PER_DAY, CV_WORDS, JOB_WORDS, MODEL_SCORE, PausedError, addSpend, canSpend, claude, deviceId,
  fetchJob, freeLeft, getUser, ipHash, count, jc, putUser, readJson, reply, sessionEh, today, trimWords,
} from "../../lib/jc.mts";
import { SCORE_SYSTEM, SCORE_TOOL } from "../../lib/jcprompts.mts";

// Free score: CV + job advert in, score out of 10 with matches and gaps out. Nothing about the CV is stored or logged.
export default async (req: Request) => {
  const dev = deviceId(req);
  let b: any;
  try { b = await readJson(req, 300_000); } catch { return reply({ error: "That was too much text. Try a shorter CV or advert." }, 413, [dev.set]); }
  if (b.website) return reply({ error: "Something went wrong. Please try again." }, 400, [dev.set]);

  const cv = trimWords(b.cv, CV_WORDS);
  if (cv.words < 120) return reply({ error: "We couldn't read enough of your CV. Try a Word or PDF file, or paste the text." }, 400, [dev.set]);
  let jobText = String(b.job ?? "");
  if (jobText.split(/\s+/).filter(Boolean).length < 40 && b.jobUrl) {
    const f = await fetchJob(String(b.jobUrl));
    if (!f.ok) return reply({ needPaste: true, error: `${f.reason} Open the advert, copy all the text and paste it in the box instead.` }, 422, [dev.set]);
    jobText = f.text;
  }
  const job = trimWords(jobText, JOB_WORDS);
  if (job.words < 40) return reply({ needPaste: true, error: "Paste the job advert text, or a link to it." }, 400, [dev.set]);

  // Limits: signed in = 3 a day. Not signed in = 1 a day per device and 3 per network, then we ask for an email.
  const eh = sessionEh(req);
  const user = eh ? await getUser(eh) : null;
  const d = today();
  const devKey = `anon/${d}/d/${dev.id}`, ipKey = `anon/${d}/i/${ipHash(req)}`;
  if (user) {
    if (freeLeft(user) <= 0) return reply({ limit: true, error: "You've used today's 3 free scores. They reset at midnight." }, 429, [dev.set]);
  } else {
    const [dn, inn] = await Promise.all([jc().get(devKey), jc().get(ipKey)]);
    if (Number(dn ?? 0) >= ANON_PER_DAY || Number(inn ?? 0) >= ANON_IP_PER_DAY) return reply({ needEmail: true, error: "Add your email to get 2 more free scores today." }, 401, [dev.set]);
  }

  if (!(await canSpend(0.003))) return reply({ paused: true, error: "Job Coach is very busy today and has paused. It'll be back tomorrow morning." }, 503, [dev.set]);

  let r;
  try {
    r = await claude({
      model: MODEL_SCORE, system: SCORE_SYSTEM, tools: [SCORE_TOOL], tool: "score_report", maxTokens: 1200, timeoutMs: 40000,
      blocks: [{ type: "text", text: `<cv>\n${cv.text}\n</cv>\n\n<job_advert>\n${job.text}\n</job_advert>\n\nScore this CV against this job with the score_report tool.` }],
    });
  } catch (e: any) {
    console.error("score failed", String(e?.message ?? e).slice(0, 120));
    return reply({ error: "Scoring didn't work this time. Please try again in a minute." }, 502, [dev.set]);
  }
  await addSpend(r.gbp, "score");
  await count(user ? "free_score_signed_in" : "free_score_anon");

  if (user && eh) {
    user.freeDay = { d, n: (user.freeDay?.d === d ? user.freeDay.n : 0) + 1 };
    user.firstUse ??= new Date().toISOString();
    user.totals = { scores: (user.totals?.scores ?? 0) + 1, tailors: user.totals?.tailors ?? 0 };
    await putUser(eh, user);
  } else {
    const [dn, inn] = await Promise.all([jc().get(devKey), jc().get(ipKey)]);
    await Promise.all([jc().set(devKey, String(Number(dn ?? 0) + 1)), jc().set(ipKey, String(Number(inn ?? 0) + 1))]);
  }
  return reply({ result: r.out, jobText: job.text, cut: { cv: cv.cut, job: job.cut }, freeLeft: user ? freeLeft(user) : 0, signedIn: !!user }, 200, [dev.set]);
};

export const config: Config = { path: "/api/jc/score", method: "POST" };
