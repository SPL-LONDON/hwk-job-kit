import type { Config, Context } from "@netlify/functions";
import { readFile } from "node:fs/promises";
import { env, hmac, safeEqual } from "../../lib/core.mts";

const FILES: Record<string, { name: string; type: string }> = {
  "cv-template": {
    name: "CV-template.docx",
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
};

// Serves kit files only through short-lived links made by /api/unlock.
export default async (req: Request, context: Context) => {
  const u = new URL(req.url);
  const id = u.searchParams.get("f") ?? "";
  const exp = Number(u.searchParams.get("e") ?? 0);
  const token = u.searchParams.get("t") ?? "";
  const file = FILES[id];
  const secret = env("KIT_SIGNING_SECRET");
  if (!file || !secret || !exp || exp < Date.now() || !safeEqual(hmac(secret, `${id}|${exp}`), token)) {
    return new Response("This download link has expired. Go back to your kit page and try again.", { status: 403 });
  }
  const data = await readFile(new URL(`../../kit-files/${file.name}`, import.meta.url)).catch(() =>
    readFile(`${process.cwd()}/kit-files/${file.name}`),
  );
  return new Response(data, {
    headers: {
      "content-type": file.type,
      "content-disposition": `attachment; filename="${file.name}"`,
      "cache-control": "private, no-store",
    },
  });
};

export const config: Config = { path: "/api/file", method: "GET" };
