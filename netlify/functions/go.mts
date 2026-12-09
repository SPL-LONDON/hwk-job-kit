import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

// Tracked bio links for the UK Jobs Desk pages. Each click is stored as one tiny blob
// (date, platform, whether it looked like a link-preview bot). No IP, no cookies, nothing personal.
// Then the visitor goes straight on to the jobs page, tagged with the platform.
const SOURCES: Record<string, string> = {
  tiktok: "tiktok", tt: "tiktok",
  instagram: "instagram", ig: "instagram",
  youtube: "youtube", yt: "youtube",
  facebook: "facebook", fb: "facebook",
  reddit: "reddit",
};
const DEST = "https://hwkholdings.com/jobs/";
const BOT = /bot|crawl|spider|preview|facebookexternalhit|bytespider|headless|curl|wget|python|slurp|embed/i;

export default async (req: Request, context: Context) => {
  const raw = String(context.params?.src ?? "").toLowerCase();
  const src = SOURCES[raw] ?? "other";
  const ua = req.headers.get("user-agent") ?? "";
  const isBot = !ua || BOT.test(ua);
  const day = new Date().toISOString().slice(0, 10);
  try {
    await getStore("bio-clicks").set(`${day}/${src}/${isBot ? "bot" : "human"}/${crypto.randomUUID()}`, "1");
  } catch { /* never block the visitor */ }
  const to = `${DEST}?utm_source=${src}&utm_medium=social&utm_campaign=ukjobsdesk`;
  return new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store" } });
};

export const config: Config = { path: "/go/:src", method: "GET" };
