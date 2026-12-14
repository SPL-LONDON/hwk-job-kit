import type { Config, Context } from "@netlify/functions";
import { env, safeEqual } from "../../lib/core.mts";
import {
  PASS_DAYS, PASS_PER_DAY, PASS_TOTAL, clearSession, creditsLeft, ensureUser, ehash, freeLeft, getUser, ipHash, jc, passActive,
  putUser, readJson, reply, sessionCookie, sessionEh, spendToday, today, unsign, validEmail, trialAvailable,
} from "../../lib/jc.mts";
import { createCheckout, recordOutcome, sendLoginLink } from "../../lib/jcflows.mts";
import { layout, send } from "../../lib/jcmail.mts";

const page = (title: string, msg: string, status = 200) => new Response(
  `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{margin:0;font-family:Inter,Arial,sans-serif;background:#0B1120;color:#F4F6FB;display:grid;place-items:center;min-height:100vh;padding:20px}main{max-width:440px;text-align:center}a{display:inline-block;margin-top:18px;background:#3D6BFF;color:#fff;padding:12px 22px;border-radius:24px;text-decoration:none;font-weight:700}</style></head>
<body><main><h1>${title}</h1><p>${msg}</p><a href="/jobs/">Back to Job Coach</a></main></body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

async function throttle(key: string, max: number) {
  const k = `thr/${today()}/${key}`;
  const n = Number((await jc().get(k)) ?? 0);
  if (n >= max) return false;
  await jc().set(k, String(n + 1));
  return true;
}

export default async (req: Request, ctx: Context) => {
  const url = new URL(req.url);
  const what = url.pathname.replace(/^\/api\/jc\//, "");

  // ----- GET routes -----
  if (req.method === "GET") {
    if (what === "verify") {
      const t = unsign<{ eh: string; k: string; n?: string }>(url.searchParams.get("t"));
      if (!t || t.k !== "login") return page("That link has expired", "Sign-in links work for 30 minutes. Ask for a new one on the Job Coach page.", 400);
      const u = await getUser(t.eh);
      if (!u) return page("Something went wrong", "We couldn't find your account. Please ask for a new link.", 400);
      return new Response(null, { status: 302, headers: { location: `${t.n ?? "/jobs/"}${(t.n ?? "").includes("?") ? "&" : "?"}signedin=1`, "set-cookie": sessionCookie(t.eh), "cache-control": "no-store" } });
    }
    if (what === "me") {
      const eh = sessionEh(req);
      const u = eh ? await getUser(eh) : null;
      const s = await spendToday();
      const paused = s.gbp >= Number(env("JC_DAILY_CAP_GBP", "2"));
      if (!u) return reply({ signedIn: false, paused, trial: await trialAvailable(req, null) });
      const d = today();
      return reply({
        signedIn: true, paused, email: u.email,
        freeLeft: freeLeft(u), credits: creditsLeft(u), creditsExpire: u.creditsExpire ?? null,
        pass: passActive(u) ? { until: u.passUntil, left: Math.max(0, PASS_TOTAL - u.passUsed), todayLeft: Math.max(0, PASS_PER_DAY - (u.passDay?.d === d ? u.passDay.n : 0)) } : null,
        consent: u.consent, trial: await trialAvailable(req, u),
      });
    }
    if (what === "outcome") {
      const t = await recordOutcome(url.searchParams.get("t") ?? "");
      if (!t) return page("That link has expired", "Thanks anyway. If you'd like to tell us how it went, email support@hwkholdings.com.", 400);
      return t.a === "yes"
        ? page("Brilliant, well done!", "Thanks for letting us know. Good luck with the interview.")
        : page("Thanks for telling us", "Keep going. Scoring each job before you apply helps you spend your time on the ones that fit.");
    }
    if (what === "ipcheck") {
      if (!safeEqual(url.searchParams.get("k") ?? "", env("STATS_TOKEN"))) return reply({ error: "no" }, 403);
      const mask = (v: string | null) => v ? v.split(",").map((x) => x.trim().replace(/\.\d+$/, ".x").replace(/:[0-9a-f]+$/i, ":x")).join(", ") : null;
      const h: Record<string, string | null> = {};
      for (const k of ["x-nf-client-connection-ip", "x-forwarded-for", "x-real-ip", "client-ip", "x-nf-request-id", "x-forwarded-host", "host"]) h[k] = k.includes("ip") || k.includes("for") ? mask(req.headers.get(k)) : req.headers.get(k);
      return reply({ headers: h, ctxIp: mask((ctx as any).ip ?? null) });
    }
    if (what === "health") {
      // Tiny live check that the API key works. ?k=STATS_TOKEN
      if (!safeEqual(url.searchParams.get("k") ?? "", env("STATS_TOKEN"))) return reply({ error: "no" }, 403);
      if (url.searchParams.get("read")) return reply((await jc().get("health/last", { type: "json" })) ?? {});
      const { claude, MODEL_SCORE, MODEL_TAILOR } = await import("../../lib/jc.mts");
      const tool = { name: "ok", description: "Say ok", input_schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } };
      const out: any = {};
      for (const m of url.searchParams.get("full") ? [] : [MODEL_SCORE, MODEL_TAILOR]) {
        try { const r = await claude({ model: m, system: "Reply with the tool.", blocks: [{ type: "text", text: "ok?" }], tools: [tool], tool: "ok", maxTokens: 20 }); out[m] = { ok: true, gbp: r.gbp }; }
        catch (e: any) { out[m] = { ok: false, error: String(e?.message ?? e).slice(0, 200) }; }
      }
      const full = url.searchParams.get("full");
      if (full) {
        const job0 = (async () => {
        const P = await import("../../lib/jcprompts.mts");
        const cv = "Sam Taylor, Leeds, sam@example.com. Profile: customer service advisor, 3 years. Experience: Customer Service Advisor, Brightline Energy, 2022 to present. Handled 60 calls a day, billing queries, complaints, logged cases in Salesforce, trained 4 new starters. Retail Assistant, Boots, 2019 to 2022, tills, stock, customer queries. Education: BTEC Business, Leeds College. ".repeat(3);
        const job = "Customer Service Advisor, Acme Energy, Leeds, £24,500. You will answer customer calls and emails about bills, payments and meter readings, resolve complaints, use our CRM, hit quality targets and support colleagues. You need contact centre experience, good IT skills, and a calm manner. Nice to have: energy sector experience, Salesforce.";
        const t0 = Date.now();
        if (url.searchParams.get("full") === "cv") try { const r = await claude({ model: MODEL_TAILOR, system: P.TAILOR_SYSTEM, tools: [P.CV_TOOL, P.PACK_TOOL], tool: "tailored_cv", maxTokens: 2600, blocks: [P.docsBlock(cv, job), { type: "text", text: P.TASK_CV }] }); out.cv = { ok: true, ms: Date.now() - t0, gbp: r.gbp, headline: r.out.headline, truncated: r.truncated }; }
        catch (e: any) { out.cv = { ok: false, ms: Date.now() - t0, error: String(e?.message ?? e).slice(0, 300) }; }
        const t1 = Date.now();
        if (url.searchParams.get("full") === "pack") try { const r = await claude({ model: MODEL_TAILOR, system: P.TAILOR_SYSTEM, tools: [P.CV_TOOL, P.PACK_TOOL], tool: "application_pack", maxTokens: 2800, blocks: [P.docsBlock(cv, job), { type: "text", text: P.TASK_PACK }] }); out.pack = { ok: true, ms: Date.now() - t1, gbp: r.gbp, questions: r.out.interview?.length, truncated: r.truncated }; }
        catch (e: any) { out.pack = { ok: false, ms: Date.now() - t1, error: String(e?.message ?? e).slice(0, 300) }; }
        await jc().setJSON("health/last", { at: new Date().toISOString(), full, ...out });
        })();
        ctx.waitUntil(job0);
        return reply({ started: true });
      }
      return reply(out);
    }
    if (what === "stats") {
      if (!safeEqual(url.searchParams.get("t") ?? url.searchParams.get("k") ?? "", env("STATS_TOKEN"))) return reply({ error: "no" }, 403);
      const days = Math.min(30, Number(url.searchParams.get("days") ?? 7));
      const out: any = { spend: {}, outcomes: {}, mail: {} };
      for (let i = 0; i < days; i++) {
        const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
        const s = await jc().get(`spend/${d}`, { type: "json" }); if (s) out.spend[d] = s;
        const m = await jc().get(`mail/${d}`); if (m) out.mail[d] = Number(m);
      }
      for (const w of ["w2", "w4"]) out.outcomes[w] = (await jc().get(`outcomes/${w}`, { type: "json" })) ?? { yes: 0, no: 0 };
      const { blobs } = await jc().list({ prefix: "u/" });
      out.users = blobs.length;
      out.testers = Number((await jc().get("tester/count")) ?? 0);
      out.waitlist = (await jc().list({ prefix: "wait/" })).blobs.length;
      return reply(out);
    }
    return reply({ error: "not found" }, 404);
  }

  // ----- POST routes -----
  let b: any;
  try { b = await readJson(req, 20_000); } catch { return reply({ error: "Bad request" }, 400); }
  if (b.website) return reply({ ok: true }); // honeypot
  const ip = ipHash(req);

  if (what === "logout") return reply({ ok: true }, 200, [clearSession]);

  if (what === "login") {
    const email = String(b.email ?? "").trim().toLowerCase();
    if (!validEmail(email)) return reply({ error: "Please check your email address." }, 400);
    if (!(await throttle(`login-ip-${ip}`, 10)) || !(await throttle(`login-e-${ehash(email)}`, 4))) return reply({ error: "Too many sign-in emails today. Check your inbox (and spam) for the last one." }, 429);
    const r = await sendLoginLink(email, !!b.consent, typeof b.next === "string" ? b.next : "/jobs/");
    return r.ok ? reply({ ok: true }) : reply({ error: "We couldn't send the email. Please try again in a minute." }, 502);
  }

  if (what === "result-email") {
    // Email the score and gaps. We send what's on screen; we keep only the email (and consent, if ticked).
    const email = String(b.email ?? "").trim().toLowerCase();
    if (!validEmail(email)) return reply({ error: "Please check your email address." }, 400);
    if (!(await throttle(`res-ip-${ip}`, 6))) return reply({ error: "That's enough emails for today." }, 429);
    const r = b.result ?? {};
    const clean = (s: any, n = 160) => String(s ?? "").replace(/[<>]/g, "").slice(0, n);
    const score = Math.max(0, Math.min(10, Number(r.score) || 0));
    const { eh } = await ensureUser(email, !!b.consent);
    const link = `${new URL(req.url).origin}/api/jc/verify?t=${encodeURIComponent((await import("../../lib/jc.mts")).sign({ eh, k: "login", n: "/jobs/", x: Date.now() + 7 * 864e5 }))}`;
    const paras = [
      `**${clean(r.job_title, 90)}**${r.company ? ` at ${clean(r.company, 60)}` : ""}`,
      `Your score: **${score}/10**. ${clean(r.summary, 200)}`,
      ...(Array.isArray(r.meets) && r.meets.length ? ["**What you already have**\n" + r.meets.slice(0, 4).map((m: any) => `✓ ${clean(m.item, 90)}`).join("\n")] : []),
      ...(Array.isArray(r.gaps) && r.gaps.length ? ["**Gaps to cover**\n" + r.gaps.slice(0, 3).map((g: any) => `• ${clean(g.item, 90)}: ${clean(g.tip, 200)}`).join("\n")] : []),
      "This link signs you in so you get 2 more free scores today.",
      `[button]Score another job|${link}`,
    ];
    if (b.jobUrl && /^https?:\/\//.test(b.jobUrl)) paras.splice(1, 0, `The advert: ${clean(b.jobUrl, 300)}`);
    const sent = await send(email, `Your job match: ${score}/10`, layout("Your job match", paras));
    if (sent.ok) {
      const u = await getUser(eh);
      if (u && !u.firstUse) { u.firstUse = new Date().toISOString(); await putUser(eh, u); }
    }
    return sent.ok ? reply({ ok: true }) : reply({ error: "We couldn't send it. Please try again later." }, 502);
  }

  if (what === "checkout") {
    const eh = sessionEh(req);
    const plan = b.plan === "pass" ? "pass" : "pack";
    let email = "";
    if (eh) email = (await getUser(eh))?.email ?? "";
    if (!email) {
      email = String(b.email ?? "").trim().toLowerCase();
      if (!validEmail(email)) return reply({ needEmail: true, error: "Add your email so we know where to send your applications." }, 400);
    }
    if (!(await throttle(`co-ip-${ip}`, 20))) return reply({ error: "Too many tries today." }, 429);
    const { eh: ueh } = await ensureUser(email, !!b.consent);
    const u = await createCheckout(ueh, email, plan);
    return u ? reply({ url: u }) : reply({ error: "Payments aren't working right now. Please try again shortly." }, 502);
  }

  if (what === "redeem") {
    const eh = sessionEh(req);
    if (!eh) return reply({ needLogin: true, error: "Sign in first, then add your code." }, 401);
    const code = String(b.code ?? "").trim().toUpperCase();
    const want = env("JC_TESTER_CODE").toUpperCase();
    if (!want || !safeEqual(code, want) || Date.now() > Date.parse(env("JC_TESTER_UNTIL", "2027-01-01T00:00:00Z"))) {
      await throttle(`bad-${ip}`, 999);
      return reply({ error: "That code isn't valid." }, 400);
    }
    const u = await getUser(eh);
    if (!u) return reply({ needLogin: true, error: "Please sign in again." }, 401);
    if (u.tester) return reply({ ok: true, already: true });
    const n = Number((await jc().get("tester/count")) ?? 0);
    if (n >= Number(env("JC_TESTER_MAX", "30"))) return reply({ error: "All founding tester places have gone. Thank you for your interest." }, 410);
    await jc().set("tester/count", String(n + 1));
    u.tester = true;
    u.passUntil = new Date(Date.now() + PASS_DAYS * 864e5).toISOString();
    u.passStart = new Date().toISOString(); u.passUsed = 0;
    await putUser(eh, u);
    await send(u.email, "You're a founding tester", layout("Welcome, founding tester", [
      "You've got full access to HWK Job Coach for 30 days: tailored CVs, cover letters, hiring manager emails and interview prep.",
      "In return, we'd love your honest feedback. Just reply to this email any time with what worked, what didn't and whether you got interviews.",
      "There's no need to leave a review. If you do want to later, that's up to you.",
    ]), { critical: true });
    return reply({ ok: true });
  }

  if (what === "waitlist") {
    const email = String(b.email ?? "").trim().toLowerCase();
    if (!validEmail(email)) return reply({ error: "Please check your email address." }, 400);
    if (!(await throttle(`wl-ip-${ip}`, 10))) return reply({ error: "Too many tries today." }, 429);
    await jc().setJSON(`wait/${ehash(email)}`, { email, at: new Date().toISOString(), list: String(b.list ?? "weekly").slice(0, 20) });
    return reply({ ok: true });
  }

  if (what === "consent") {
    const eh = sessionEh(req);
    if (!eh) return reply({ needLogin: true }, 401);
    const u = await getUser(eh); if (!u) return reply({ needLogin: true }, 401);
    u.consent = !!b.consent; await putUser(eh, u);
    return reply({ ok: true });
  }

  if (what === "delete") {
    // Delete my account: removes the email and everything tied to it.
    const eh = sessionEh(req);
    if (!eh) return reply({ needLogin: true }, 401);
    await jc().delete(`u/${eh}`);
    await jc().delete(`wait/${eh}`);
    return reply({ ok: true }, 200, [clearSession]);
  }

  return reply({ error: "not found" }, 404);
};

export const config: Config = {
  path: ["/api/jc/ipcheck", "/api/jc/health", "/api/jc/verify", "/api/jc/me", "/api/jc/outcome", "/api/jc/stats", "/api/jc/logout", "/api/jc/login", "/api/jc/result-email", "/api/jc/checkout", "/api/jc/redeem", "/api/jc/waitlist", "/api/jc/consent", "/api/jc/delete"],
};
