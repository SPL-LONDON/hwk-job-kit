// Builds /jobs/privacy, /jobs/terms and /jobs/refunds from legal/*.md
import { marked } from "marked";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const pages = { privacy: "Privacy policy", terms: "Terms", refunds: "Refund policy" };
for (const [slug, title] of Object.entries(pages)) {
  const html = marked.parse(readFileSync(`legal/${slug}.md`, "utf8"));
  mkdirSync(`public/jobs/${slug}`, { recursive: true });
  writeFileSync(`public/jobs/${slug}/index.html`, `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | HWK Job Coach</title><link rel="canonical" href="https://hwkholdings.com/jobs/${slug}/"><link rel="icon" href="/jobs/icon.png"><link rel="stylesheet" href="/jobs/jobs.css">
<style>.legal table{border-collapse:collapse;width:100%;font-size:14px;background:#fff}.legal td,.legal th{border:1px solid #E6E2D8;padding:8px;text-align:left;vertical-align:top}.legal th{background:#F5F2EA}.legal{background:#fff;border-radius:16px;padding:22px;margin:16px 0}.legal h1{margin-top:0}</style></head>
<body><header class="bar"><a class="brand" href="/jobs/"><img src="/jobs/icon.png" alt="" width="26" height="26"> HWK Job Coach</a></header>
<main><article class="legal">${html}</article></main>
<footer><p><a href="/jobs/">Job Coach</a> · <a href="/jobs/privacy/">Privacy</a> · <a href="/jobs/terms/">Terms</a> · <a href="/jobs/refunds/">Refunds</a></p><p>HWK Holdings Ltd, registered in England and Wales, company no. 15492985. 128 City Road, London, EC1V 2NX. ICO registration ZC320914.</p></footer></body></html>`);
}
console.log("legal pages built");
