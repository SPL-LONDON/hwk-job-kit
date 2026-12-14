// HWK Job Coach, hosted tool (Dec 2026).
// Rules that must always hold:
//   - CV text and job text are processed in memory only. Never store them, never log them.
//   - We keep: email, credits / pass expiry, usage counts, consent, follow-up state, outcome answers.
//   - A site-wide daily AI spend cap pauses the tool and sends ONE Telegram alert.
import { randomBytes } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { env, hmac, safeEqual, sha256 } from "./core.mts";

export const jc = () => getStore({ name: "jc", consistency: "strong" });

// ---------- Settings ----------
export const MODEL_SCORE = "claude-haiku-5-5";
export const MODEL_TAILOR = "claude-sonnet-5-5";
// USD per million tokens (Claude price list, Dec 2026): input, output, cache write (5 min), cache read.
const PRICE: Record<string, [number, number, number, number]> = {
  [MODEL_SCORE]: [0.10, 0.50, 0.125, 0.01],
  [MODEL_TAILOR]: [2, 10, 2.5, 0.10],
};
const GBP_PER_USD = 0.76; // a little above the real rate (about 0.75), so we never under-count
export const DAILY_CAP_GBP = () => Number(env("JC_DAILY_CAP_GBP", "2"));
export const FREE_PER_DAY = 3;          // free scores per signed-in person per day
export const ANON_PER_DAY = 1;          // free scores before an email is needed
export const ANON_IP_PER_DAY = 1;       // per network: incognito or cleared cookies can't get another free score
export const PACK_CREDITS = 10;
export const CREDIT_DAYS = 365;
export const PASS_DAYS = 30, PASS_TOTAL = 45, PASS_PER_DAY = 5;
export const CV_WORDS = 1500, JOB_WORDS = 1200;
export const PRICE_PACK = "price_1UmQxGRDldAxo82C5CI7aJOR";
export const PRICE_PASS = "price_1UmQxHRDldAxo82CZmR6lJRB";
export const SITE = () => env("JC_SITE", "https://hwkholdings.com");

export const today = () => new Date().toISOString().slice(0, 10);
export const ehash = (email: string) => sha256(email.trim().toLowerCase());
const SECRET = () => env("KIT_SIGNING_SECRET");

// ---------- Users ----------
export type JcUser = {
  email: string;
  createdAt: string;
  consent: boolean;              // agreed to tips and offers
  credits: number;
  creditsExpire?: string;
  passUntil?: string;
  passStart?: string;
  passUsed: number;
  passDay?: { d: string; n: number };
  freeDay?: { d: string; n: number };
  firstUse?: string;             // first score or tailoring, starts the 2 and 4 week follow-ups
  sent?: { w2?: string; w4?: string };
  outcome?: { w2?: "yes" | "no"; w4?: "yes" | "no" };
  tester?: boolean;
  trialUsed?: string;            // date the free first tailored application was used
  totals?: { scores: number; tailors: number };
};

export async function getUser(eh: string) { return (await jc().get(`u/${eh}`, { type: "json" })) as JcUser | null; }
export async function putUser(eh: string, u: JcUser) { await jc().setJSON(`u/${eh}`, u); }
export async function ensureUser(email: string, consent = false) {
  const eh = ehash(email);
  const old = await getUser(eh);
  if (old) {
    if (consent && !old.consent) { old.consent = true; await putUser(eh, old); }
    return { eh, user: old };
  }
  const user: JcUser = { email: email.trim().toLowerCase(), createdAt: new Date().toISOString(), consent, credits: 0, passUsed: 0, totals: { scores: 0, tailors: 0 } };
  await putUser(eh, user);
  await count("signup");
  return { eh, user };
}

export function passActive(u: JcUser) { return !!u.passUntil && Date.parse(u.passUntil) > Date.now(); }
export function creditsLeft(u: JcUser) {
  if (!u.credits) return 0;
  if (u.creditsExpire && Date.parse(u.creditsExpire) < Date.now()) return 0;
  return u.credits;
}
export function freeLeft(u: JcUser | null) {
  if (!u) return 0;
  const used = u.freeDay?.d === today() ? u.freeDay.n : 0;
  return Math.max(0, FREE_PER_DAY - used);
}

// ---------- Signed tokens and cookies ----------
const b64 = (s: string) => Buffer.from(s).toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString();
export function sign(payload: object) { const body = b64(JSON.stringify(payload)); return `${body}.${hmac(SECRET(), body).slice(0, 43)}`; }
export function unsign<T = any>(token: string | null | undefined): T | null {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!safeEqual(sig, hmac(SECRET(), body).slice(0, 43))) return null;
  try { const p = JSON.parse(unb64(body)); if (p.x && Date.now() > p.x) return null; return p as T; } catch { return null; }
}
export function cookies(req: Request) {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") ?? "").split(";")) { const i = part.indexOf("="); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
export const sessionCookie = (eh: string) =>
  `jc_s=${sign({ eh, x: Date.now() + 30 * 864e5 })}; Path=/; Max-Age=${30 * 86400}; HttpOnly; Secure; SameSite=Lax`;
export const clearSession = "jc_s=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax";
export function sessionEh(req: Request): string | null { return unsign<{ eh: string }>(cookies(req).jc_s)?.eh ?? null; }
export function deviceId(req: Request) {
  const d = cookies(req).jc_d;
  return d && /^[a-f0-9]{24}$/.test(d) ? { id: d, set: null } : (() => { const id = randomBytes(12).toString("hex"); return { id, set: `jc_d=${id}; Path=/; Max-Age=${400 * 86400}; Secure; SameSite=Lax` }; })();
}
export function ipHash(req: Request) {
  const ip = req.headers.get("x-nf-client-connection-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0";
  return sha256(`${today()}|${ip}|${SECRET()}`).slice(0, 32); // changes daily, can't be turned back into an IP
}
// Same idea, but the code changes monthly. Used to allow one free tailored application per network per month.
export function ipHashMonth(req: Request) {
  const ip = req.headers.get("x-nf-client-connection-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0";
  return sha256(`${today().slice(0, 7)}|${ip}|${SECRET()}`).slice(0, 32);
}

// ---------- Daily counts for reports (numbers only, nothing personal) ----------
export async function count(name: string, by = 1) {
  const k = `cnt/${today()}/${name}`;
  try { await jc().set(k, String(Number((await jc().get(k)) ?? 0) + by)); } catch { /* never block */ }
}

// ---------- Free first tailored application ----------
// One per person: tracked by device cookie, signed-in account and (per day) network, with its own small daily budget
// so free use can never use up the whole site cap.
export const TRIAL_DAILY_GBP = () => Number(env("JC_TRIAL_DAILY_GBP", "0.8"));
export const TRIAL_ON = false; // free first tailored application: switched off by Chris, 14 Dec 2026
export async function trialAvailable(req: Request, user: JcUser | null) {
  if (!TRIAL_ON) return false;
  if (user?.trialUsed) return false;
  const d = cookies(req).jc_d;
  if (d && (await jc().get(`trial/d/${d}`))) return false;
  if (!user && !d) return false; // no device cookie yet: they need to run a free check first
  return true;
}
export async function trialAllowedNow(req: Request) {
  if (await jc().get(`trial/m/${ipHashMonth(req)}`)) return false;
  const s = Number((await jc().get(`trialspend/${today()}`)) ?? 0);
  return s < TRIAL_DAILY_GBP();
}
export async function markTrial(req: Request, eh: string | null, gbp: number) {
  const d = cookies(req).jc_d;
  if (d) await jc().set(`trial/d/${d}`, new Date().toISOString());
  await jc().set(`trial/m/${ipHashMonth(req)}`, "1");
  await count("free_tailor");
  const sk = `trialspend/${today()}`;
  await jc().set(sk, String(Number((await jc().get(sk)) ?? 0) + gbp));
  if (eh) { const u = await getUser(eh); if (u) { u.trialUsed = new Date().toISOString(); await putUser(eh, u); } }
}
export async function addTrialSpend(gbp: number) {
  const sk = `trialspend/${today()}`;
  await jc().set(sk, String(Number((await jc().get(sk)) ?? 0) + gbp));
}

// ---------- Spend cap ----------
type Spend = { gbp: number; scores: number; tailors: number; paused?: boolean };
export async function spendToday(): Promise<Spend> { return ((await jc().get(`spend/${today()}`, { type: "json" })) as Spend) ?? { gbp: 0, scores: 0, tailors: 0 }; }
export async function canSpend(estimateGbp: number) {
  const s = await spendToday();
  if (s.gbp + estimateGbp <= DAILY_CAP_GBP()) return true;
  await alertOnce(`cap-${today()}`, `HWK Job Coach paused: today's AI spend cap of £${DAILY_CAP_GBP().toFixed(2)} was reached (£${s.gbp.toFixed(2)} used, ${s.scores} scores, ${s.tailors} tailorings). It restarts at midnight UK time.`);
  return false;
}
export async function addSpend(gbp: number, kind: "score" | "tailor" | "part") {
  const key = `spend/${today()}`;
  const s = await spendToday();
  s.gbp = Math.round((s.gbp + gbp) * 100000) / 100000;
  if (kind === "score") s.scores++; if (kind === "tailor") s.tailors++;
  await jc().setJSON(key, s);
}

// ---------- Alerts (Telegram through the existing n8n alert webhook; only for breaks and caps) ----------
export async function alertOnce(id: string, text: string) {
  const { modified } = await jc().set(`alert/${id}`, new Date().toISOString(), { onlyIfNew: true });
  if (!modified) return;
  try {
    await fetch(env("JC_ALERT_URL", "https://sportpasslondon.app.n8n.cloud/webhook/jd-alert"), { method: "POST", headers: { "content-type": "application/json", "x-hwk-secret": env("JC_ALERT_SECRET") }, body: JSON.stringify({ text }) });
  } catch (e) { console.error("alert failed"); }
}

// ---------- Claude ----------
export class PausedError extends Error {}
export async function claude(opts: { model: string; system: string; blocks: any[]; tools: any[]; tool: string; maxTokens: number; timeoutMs?: number }) {
  const key = env("ANTHROPIC_API_KEY");
  if (!key) throw new Error("no api key");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: opts.model, max_tokens: opts.maxTokens, system: opts.system,
      tools: opts.tools,
      // Haiku can be forced to use the tool. Sonnet 5.5 refuses forced tool use, so it gets "auto" and a clear instruction.
      tool_choice: opts.model === MODEL_SCORE ? { type: "tool", name: opts.tool } : { type: "auto" },
      messages: [{ role: "user", content: opts.model === MODEL_SCORE ? opts.blocks : [...opts.blocks, { type: "text", text: `Answer only by calling the ${opts.tool} tool.` }] }],
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 50000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(data?.error?.message ?? res.status).slice(0, 200);
    if (res.status === 401 || res.status === 403) await alertOnce(`apikey-${today()}`, `HWK Job Coach: the Claude API key was refused (${res.status}). Check ANTHROPIC_API_KEY in Netlify.`);
    if (/credit|balance|spend|limit|billing|usage|quota|payment/i.test(msg) && res.status !== 429 && res.status !== 529)
      await alertOnce(`billing-${today()}`, `HWK Job Coach is DOWN: the Claude account refused a request, most likely out of credit or the $85 monthly limit was hit (${res.status}: ${msg}). Top up or raise the limit at platform.claude.com.`);
    // Any other repeated failure (outage, bad model name, etc.): one alert after 5 failures in a day.
    const fk = `fail/${today()}`; const fn = Number((await jc().get(fk)) ?? 0) + 1; await jc().set(fk, String(fn));
    if (fn >= 5) await alertOnce(`fail-${today()}`, `HWK Job Coach: ${fn} AI requests failed today. Latest: ${res.status} ${msg}`);
    throw new Error(`claude ${res.status}: ${msg}`);
  }
  const u = data.usage ?? {};
  const [pi, po, pw, pr] = PRICE[opts.model];
  const usd = ((u.input_tokens ?? 0) * pi + (u.output_tokens ?? 0) * po + (u.cache_creation_input_tokens ?? 0) * pw + (u.cache_read_input_tokens ?? 0) * pr) / 1e6;
  const out = (data.content ?? []).find((c: any) => c.type === "tool_use" && c.name === opts.tool)?.input;
  if (!out) throw new Error("no tool output");
  return { out, gbp: usd * GBP_PER_USD, truncated: data.stop_reason === "max_tokens" };
}

// ---------- Text helpers ----------
export function trimWords(s: string, n: number) {
  const w = String(s ?? "").replace(/\u0000/g, "").split(/\s+/).filter(Boolean);
  return { text: w.slice(0, n).join(" "), cut: w.length > n, words: Math.min(w.length, n) };
}
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", pound: "£", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', bull: "•", hellip: "..." };
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|section|ul|ol)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e.toLowerCase()] ?? m))
    .replace(/[ \t\f\v]+/g, " ").replace(/\n\s*\n\s*/g, "\n").trim();
}

// Fetch a job advert link. Many sites block robots; then we ask the person to paste the text.
export async function fetchJob(raw: string): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { ok: false, reason: "That doesn't look like a link." }; }
  if (!/^https?:$/.test(u.protocol)) return { ok: false, reason: "Only web links work." };
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^(\d+\.){3}\d+$/.test(h) || h.includes(":")) return { ok: false, reason: "That link can't be opened." };
  try {
    const res = await fetch(u.toString(), {
      redirect: "follow", signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; HWKJobCoach/1.0; +https://hwkholdings.com/jobs)", accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok) return { ok: false, reason: "That site didn't let us in." };
    const html = (await res.text()).slice(0, 1_500_000);
    // Many job sites include the advert as structured data (schema.org JobPosting). Use it when present.
    for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const items = [JSON.parse(m[1])].flat().flatMap((x: any) => x?.["@graph"] ?? [x]);
        const jp = items.find((x: any) => String(x?.["@type"]).includes("JobPosting"));
        if (jp) {
          const parts = [
            jp.title && `Job title: ${jp.title}`,
            jp.hiringOrganization?.name && `Company: ${jp.hiringOrganization.name}`,
            jp.jobLocation && `Location: ${[jp.jobLocation].flat().map((l: any) => l?.address?.addressLocality ?? "").filter(Boolean).join(", ")}`,
            jp.baseSalary && `Pay: ${JSON.stringify(jp.baseSalary.value ?? jp.baseSalary).slice(0, 200)}`,
            jp.employmentType && `Type: ${[jp.employmentType].flat().join(", ")}`,
            htmlToText(String(jp.description ?? "")),
          ].filter(Boolean);
          const text = parts.join("\n");
          if (text.split(/\s+/).length > 60) return { ok: true, text };
        }
      } catch { /* ignore broken JSON-LD */ }
    }
    const main = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html;
    const text = htmlToText(main);
    if (text.split(/\s+/).length < 80) return { ok: false, reason: "We couldn't read the advert on that page." };
    return { ok: true, text };
  } catch {
    return { ok: false, reason: "That site took too long or blocked us." };
  }
}

// ---------- Small response helpers ----------
export function reply(data: unknown, status = 200, setCookies: (string | null)[] = []) {
  const h = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const c of setCookies) if (c) h.append("set-cookie", c);
  return new Response(JSON.stringify(data), { status, headers: h });
}
export async function readJson(req: Request, maxBytes = 200_000): Promise<any> {
  const t = await req.text();
  if (t.length > maxBytes) throw new Error("too big");
  return JSON.parse(t || "{}");
}
export const validEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e) && e.length <= 200;
