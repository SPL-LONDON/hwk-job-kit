import type { Config, Context } from "@netlify/functions";
import { PAYMENT_LINK, day, growth } from "../../lib/growth.mts";

// A buyer's share link: hwkholdings.com/r/FRIEND-XXXXX -> checkout with the friend price (£4.99) applied.
export default async (req: Request, context: Context) => {
  const code = String(context.params?.code ?? "").toUpperCase();
  if (!/^FRIEND-[A-Z0-9]{5}$/.test(code)) return Response.redirect("https://hwkholdings.com/jobs/", 302);
  try { await growth().set(`refclick/${day()}/${crypto.randomUUID()}`, code); } catch { /* never block */ }
  return new Response(null, { status: 302, headers: { Location: `${PAYMENT_LINK}?prefilled_promo_code=${code}`, "Cache-Control": "no-store" } });
};

export const config: Config = { path: "/r/:code", method: "GET" };
