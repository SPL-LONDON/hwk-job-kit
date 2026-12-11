// Builds the job-seeker guides served at hwkholdings.com/guides/ (proxied from this site).
// Source: guides/*.md with a small header block:
//   ---
//   title: Page title (also the H1)
//   description: One line for search results, under 155 characters
//   date: 2026-12-11
//   ---
// Output: public/guides/<slug>/index.html, public/guides/index.html, public/guides/sitemap.xml
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { marked } from "marked";

const BASE = "https://hwkholdings.com/guides";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const css = `*{box-sizing:border-box}body{margin:0;background:#EDEAE2;font-family:Arial,Helvetica,sans-serif;color:#1B2033;line-height:1.7}
.wrap{max-width:720px;margin:0 auto;padding:28px 18px 60px}.top{font-size:13px;letter-spacing:2px;color:#5A6175}.top a{color:#5A6175;text-decoration:none}
h1{font-size:34px;line-height:1.2;margin:18px 0 8px}h2{font-size:22px;margin:30px 0 8px}h3{font-size:18px}.meta{color:#5A6175;font-size:14px}
article{background:#fff;border-radius:14px;padding:26px;margin-top:18px;font-size:17px}article img{max-width:100%}
blockquote{margin:16px 0;padding:12px 16px;background:#F5F2EA;border-radius:10px;border:0}pre{white-space:pre-wrap;background:#0B1120;color:#E6EAF5;border-radius:12px;padding:16px;font-size:14px}
table{border-collapse:collapse;width:100%;font-size:15px}td,th{border-bottom:1px solid #E6E2D8;padding:8px;text-align:left}
.cta{background:#0B1120;color:#F4F6FB;border-radius:14px;padding:22px;margin-top:22px}.cta a.b{display:inline-block;background:#3D6BFF;color:#fff;text-decoration:none;border-radius:24px;padding:11px 20px;font-weight:bold;margin:8px 8px 0 0}.cta a.l{color:#BFD0FF}
a{color:#2347C9}.list a{display:block;background:#fff;border-radius:12px;padding:16px 18px;margin:12px 0;text-decoration:none;color:#1B2033}.list span{display:block;color:#5A6175;font-size:15px}
.foot{font-size:13px;color:#5A6175;margin-top:26px}`;
const head = (title, desc, url) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | HWK Job Coach</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><style>${css}</style></head>`;
const cta = `<div class="cta"><b style="font-size:19px">Check any job against your CV in a minute</b><p style="margin:6px 0 0">The free Quick Job Check scores a job out of 10 and tells you whether to apply. It works in ChatGPT or Claude.</p>
<a class="b" href="https://hwkholdings.com/try">Get the free Quick Job Check</a><a class="l" href="https://hwkholdings.com/jobs/">Or see the full HWK Job Coach, £9.99</a></div>`;
const foot = `<p class="foot">HWK Job Coach is a product of HWK Holdings Ltd, registered in England and Wales, company number 15492985.</p>`;

const pages = [];
if (existsSync("guides")) for (const f of readdirSync("guides").filter((f) => f.endsWith(".md")).sort()) {
  const raw = readFileSync(`guides/${f}`, "utf8");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`guides/${f}: missing header block`);
  const meta = Object.fromEntries(m[1].split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
  for (const k of ["title", "description", "date"]) if (!meta[k]) throw new Error(`guides/${f}: missing ${k}`);
  const slug = f.replace(/\.md$/, "");
  const url = `${BASE}/${slug}/`;
  const nice = new Date(meta.date + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const ld = { "@context": "https://schema.org", "@type": "Article", headline: meta.title, description: meta.description, datePublished: meta.date, author: { "@type": "Organization", name: "HWK Job Coach" }, publisher: { "@type": "Organization", name: "HWK Holdings Ltd" }, mainEntityOfPage: url };
  const html = `${head(meta.title, meta.description, url)}<body><div class="wrap"><div class="top"><a href="${BASE}/">HWK JOB COACH · GUIDES</a></div>
<h1>${esc(meta.title)}</h1><div class="meta">${nice}</div><article>${marked.parse(m[2])}</article>${cta}${foot}</div>
<script type="application/ld+json">${JSON.stringify(ld)}</script></body></html>`;
  mkdirSync(`public/guides/${slug}`, { recursive: true });
  writeFileSync(`public/guides/${slug}/index.html`, html);
  pages.push({ slug, url, ...meta });
}
pages.sort((a, b) => b.date.localeCompare(a.date));
mkdirSync("public/guides", { recursive: true });
writeFileSync("public/guides/index.html", `${head("Job hunting guides", "Plain guides for UK job seekers: which jobs to apply for, CVs, cover letters and interviews.", `${BASE}/`)}<body><div class="wrap">
<div class="top"><a href="https://hwkholdings.com/jobs/">HWK JOB COACH</a></div><h1>Job hunting guides</h1><p class="meta">Plain, practical guides for UK job seekers.</p>
<div class="list">${pages.map((p) => `<a href="${p.url}"><b>${esc(p.title)}</b><span>${esc(p.description)}</span></a>`).join("")}</div>${cta}${foot}</div></body></html>`);
writeFileSync("public/guides/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>${BASE}/</loc></url>\n${pages.map((p) => `<url><loc>${p.url}</loc><lastmod>${p.date}</lastmod></url>`).join("\n")}\n<url><loc>https://hwkholdings.com/try</loc></url>\n</urlset>\n`);
console.log(`Guides built: ${pages.length}`);
