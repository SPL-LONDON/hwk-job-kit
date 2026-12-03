import type { Config, Context } from "@netlify/functions";
import { env, fingerprint, getRecord, hmac, json, MAX_DEVICES, normaliseKey, putRecord, sha256 } from "../../lib/core.mts";
import { GUIDES, INSTRUCTIONS_BODY, KIT_VERSION } from "../../lib/content.mjs";

const FILES: Record<string, string> = { "cv-template": "CV-template.docx" };
const LINK_TTL_MS = 60 * 60 * 1000; // download links last an hour

// Checks a licence key and returns the buyer's personal kit.
export default async (req: Request, context: Context) => {
  let key = "", instanceId = "";
  try {
    const b = await req.json();
    key = normaliseKey(String(b.key ?? ""));
    instanceId = String(b.instance_id ?? "").trim().slice(0, 64);
  } catch { /* fall through */ }
  if (!/^HWK(-[A-Z0-9]{4}){4}$/.test(key)) return json({ error: "Enter the licence key from your email. It starts with HWK-." }, 400);

  const licHash = sha256(key);
  const rec = await getRecord(licHash);
  if (!rec) return json({ error: "We don't recognise that key. Check it against your email." }, 404);
  if (rec.status === "revoked") {
    return json({ error: "This licence key has been switched off. If you think that's a mistake, email support@hwkholdings.com." }, 403);
  }

  // Each key works on up to 3 browsers or devices.
  const known = instanceId && rec.instances.includes(instanceId);
  if (!known) {
    if (rec.instances.length >= MAX_DEVICES) {
      return json({ error: "This key is already in use on 3 devices. Email support@hwkholdings.com and we'll reset it for you." }, 403);
    }
    instanceId = crypto.randomUUID();
    await putRecord(licHash, { ...rec, instances: [...rec.instances, instanceId] });
  }

  const stamp = `HWK Job Coach v${KIT_VERSION}. Licensed to ${rec.email || "the buyer of this key"}. Please don't share it.`;
  const instructions = `${stamp}\n\n` + INSTRUCTIONS_BODY.replace(/\n/, `\n${fingerprint(licHash)}`);

  const secret = env("KIT_SIGNING_SECRET");
  const exp = Date.now() + LINK_TTL_MS;
  const downloads = Object.entries(FILES).map(([id, filename]) => ({
    id,
    filename,
    url: `api/file?f=${id}&e=${exp}&t=${hmac(secret, `${id}|${exp}`)}`,
  }));

  return json({
    instanceId,
    version: KIT_VERSION,
    email: rec.email,
    stamp,
    instructions,
    downloads,
    links: { trackerCopy: env("TRACKER_COPY_URL"), cvTemplateGoogleCopy: env("CV_TEMPLATE_GDOC_COPY_URL") },
    guides: GUIDES,
  });
};

export const config: Config = { path: "/api/unlock", method: "POST" };
