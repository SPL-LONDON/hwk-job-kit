import type { Config, Context } from "@netlify/functions";
import { day, growth } from "../../lib/growth.mts";

// A buyer's share link: hwkholdings.com/r/FRIEND-XXXXX -> checkout with the friend price (£4.99) applied.
export default async (req: Request, context: Context) => {
  const code = String(context.params?.code ?? "").toUpperCase();
  if (!/^FRIEND-[A-Z0-9]{5}$/.test(code)) return Response.redirect("https://hwkholdings.com/jobs/", 302);
  try { await growth().set(`refclick/${day()}/${crypto.randomUUID()}`, code); } catch { /* never block */ }
  // The £9.99 kit is retired: friend links now go to the free job check.
  return new Response(null, { status: 302, headers: { Location: "https://hwkholdings.com/jobs/?utm_source=friend", "Cache-Control": "no-store" } });
};

export const config: Config = { path: "/r/:code", method: "GET" };
