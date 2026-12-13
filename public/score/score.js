// HWK free CV score. Everything runs in the visitor's browser: the CV is never uploaded.
// Score out of 100 = 5 areas x 20. Fixed checks only, no AI.
(function () {
  "use strict";
  const KIT = "https://hwk-job-kit.netlify.app";
  const $ = (id) => document.getElementById(id);
  const src = (new URLSearchParams(location.search).get("utm_source") || "direct").replace(/[^a-z0-9_-]/gi, "").slice(0, 20);
  const ping = (e) => { try { new Image().src = `${KIT}/api/ev?e=${e}&src=${src}&r=${Math.random().toString(36).slice(2)}`; } catch (_) {} };

  // ---------- Reading the file ----------
  async function readPdf(buf) {
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = "/score/pdf.worker.min.js";
    const doc = await lib.getDocument({ data: buf }).promise;
    const lines = [], flags = { pages: doc.numPages, columns: false, images: 0, tables: 0, textboxes: 0, headerOnlyContact: false, kind: "pdf" };
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const rows = new Map();
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = Math.round(it.transform[5] / 3) * 3, x = it.transform[4];
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push({ x, s: it.str });
      }
      const ys = [...rows.keys()].sort((a, b) => b - a);
      let left = 0, right = 0;
      for (const y of ys) {
        const parts = rows.get(y).sort((a, b) => a.x - b.x);
        // A big gap on one row usually means two columns side by side.
        let seg = [parts[0]];
        for (let i = 1; i < parts.length; i++) {
          const prev = parts[i - 1];
          if (parts[i].x - prev.x > vp.width * 0.33 && seg.length) { lines.push(seg.map((q) => q.s).join(" ")); seg = []; right++; }
          seg.push(parts[i]);
        }
        lines.push(seg.map((q) => q.s).join(" "));
        if (parts[0].x < vp.width * 0.25) left++;
      }
      if (right >= 6 && left >= 6) flags.columns = true;
      try {
        const ops = await page.getOperatorList();
        const O = lib.OPS;
        flags.images += ops.fnArray.filter((f) => f === O.paintImageXObject || f === O.paintInlineImageXObject || f === O.paintJpegXObject).length;
      } catch (_) {}
    }
    return { lines, bullets: new Set(), flags };
  }

  async function readDocx(buf) {
    const zip = await window.JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml").async("string");
    const d = new DOMParser().parseFromString(xml, "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const lines = [], bullets = new Set();
    const flags = {
      kind: "docx", pages: 0,
      tables: d.getElementsByTagNameNS(W, "tbl").length,
      textboxes: d.getElementsByTagNameNS(W, "txbxContent").length,
      images: d.getElementsByTagNameNS(W, "drawing").length + d.getElementsByTagNameNS(W, "pict").length,
      columns: [...d.getElementsByTagNameNS(W, "cols")].some((c) => +(c.getAttributeNS(W, "num") || c.getAttribute("w:num") || 1) > 1),
      headerOnlyContact: false,
    };
    for (const p of d.getElementsByTagNameNS(W, "p")) {
      let t = "";
      for (const n of p.getElementsByTagNameNS(W, "*")) {
        if (n.localName === "t") t += n.textContent;
        else if (n.localName === "tab") t += " ";
        else if (n.localName === "br") t += "\n";
      }
      for (const part of t.split("\n")) {
        const s = part.trim();
        if (!s) continue;
        const ps = p.getElementsByTagNameNS(W, "pStyle")[0];
        const styleName = ps ? (ps.getAttributeNS(W, "val") || ps.getAttribute("w:val") || "") : "";
        if (p.getElementsByTagNameNS(W, "numPr").length || /list|bullet/i.test(styleName)) bullets.add(lines.length);
        lines.push(s);
      }
    }
    // Contact details only in the page header are often missed by application software.
    let headerText = "";
    for (const name of Object.keys(zip.files)) if (/^word\/header\d*\.xml$/.test(name)) headerText += (await zip.file(name).async("string")).replace(/<[^>]+>/g, " ");
    const body = lines.join("\n");
    if (EMAIL.test(headerText) && !EMAIL.test(body)) flags.headerOnlyContact = true;
    return { lines, bullets, flags };
  }

  function readText(text) {
    return { lines: text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean), bullets: new Set(), flags: { kind: "text", pages: 0, tables: 0, textboxes: 0, images: 0, columns: false, headerOnlyContact: false } };
  }

  // ---------- Checks ----------
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const PHONE = /(\+44\s?\(?0?\)?\s?|\b0)(7\d{3}|[1-3]\d{2,4})[\s-]?\d{3}[\s-]?\d{3,4}\b/;
  const POSTCODE = /\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/i;
  const TOWNS = /\b(London|Manchester|Birmingham|Leeds|Liverpool|Bristol|Sheffield|Glasgow|Edinburgh|Cardiff|Belfast|Newcastle|Nottingham|Leicester|Coventry|Bradford|Southampton|Portsmouth|Brighton|Plymouth|Reading|Oxford|Cambridge|Milton Keynes|Luton|Croydon|Derby|Stoke|Wolverhampton|Swansea|Aberdeen|Dundee|York|Hull|Norwich|Exeter|Bath|Ipswich|Peterborough|Preston|Bolton|Sunderland|Middlesbrough|Swindon|Watford|Slough|Northampton|Blackpool|Bournemouth|Poole|Chelmsford|Colchester|Gloucester|Cheltenham|Worcester|Lincoln|Kent|Essex|Surrey|Hertfordshire|Yorkshire|Lancashire|Devon|Cornwall|Hampshire|Sussex|Berkshire|Wales|Scotland)\b/i;
  const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december";
  const DATE_TOKEN = new RegExp(`\\b(?:(${MONTHS})\\.?\\s+|(\\d{1,2})\\/)?((?:19|20)\\d{2})\\b`, "gi");
  const RANGE = new RegExp(`((?:(?:${MONTHS})\\.?\\s+|\\d{1,2}\\/)?(?:19|20)\\d{2})\\s*(?:-|–|—|to|until)\\s*((?:(?:${MONTHS})\\.?\\s+|\\d{1,2}\\/)?(?:19|20)\\d{2}|present|current|now|date)`, "i");
  const HEAD = {
    profile: /^(personal |professional |career )?(profile|summary|statement|about me|objective)\b|^profile summary/i,
    experience: /\b(experience|employment|work history|career history|employment history)\b/i,
    education: /\b(education|qualifications|training)\b/i,
    skills: /\b(skills|competencies|expertise|strengths)\b/i,
  };
  const BULLET = /^[•▪●◦‣∙·■□➢➤►✓✔\-*–—>\uF0B7\uF0A7\uF076\uF0D8\uF0FC\u2043]\s*/;
  const VERBS = "achieved|advised|analysed|arranged|assisted|automated|boosted|built|cared|coached|completed|coordinated|created|cut|delivered|designed|developed|drove|ensured|established|exceeded|grew|guided|handled|helped|identified|implemented|improved|increased|introduced|launched|led|maintained|managed|mentored|monitored|negotiated|organised|oversaw|planned|prepared|presented|processed|produced|raised|reduced|resolved|restored|reviewed|ran|saved|scheduled|secured|served|set up|simplified|sold|solved|streamlined|supervised|supported|taught|trained|transformed|won|wrote";
  const VERB_START = new RegExp(`^(${VERBS})\\b`, "i");
  const RESULT = /\b(increas|reduc|cut|grew|grow|sav|improv|won|achiev|exceed|boost|raised|doubled|halved|record)\w*/i;
  const CLICHES = ["hard-working", "hard working", "hardworking", "team player", "passionate", "go-getter", "detail-oriented", "detail oriented", "self-motivated", "self motivated", "excellent communication skills", "results-driven", "results driven", "think outside the box", "dynamic", "proactive", "works well under pressure", "highly motivated", "enthusiastic"];
  const US = [["organize", "organise"], ["organization", "organisation"], ["color", "colour"], ["behavior", "behaviour"], ["analyze", "analyse"], ["center", "centre"], ["favor", "favour"], ["prioritize", "prioritise"], ["optimize", "optimise"], ["resume", "CV"]];

  function score(doc) {
    const { lines, flags } = doc;
    const text = lines.join("\n");
    const words = text.split(/\s+/).filter((w) => /[a-z]/i.test(w));
    const wc = words.length;
    const top = lines.slice(0, 10).join(" ");
    const areas = [
      { key: "read", name: "Easy to read by software", got: 0, checks: [] },
      { key: "struct", name: "Structure and length", got: 0, checks: [] },
      { key: "contact", name: "Contact details and dates", got: 0, checks: [] },
      { key: "impact", name: "Impact", got: 0, checks: [] },
      { key: "writing", name: "Writing", got: 0, checks: [] },
    ];
    const A = Object.fromEntries(areas.map((a) => [a.key, a]));
    const add = (a, ok, pts, label, fix, partial) => {
      const got = ok ? pts : (partial || 0);
      A[a].got += got;
      A[a].checks.push({ ok: got >= pts, label, lost: pts - got, fix });
    };

    // 1. Readability
    if (wc < 150) {
      A.read.checks.push({ ok: false, label: `We could only read ${wc} words`, lost: 20, fix: "We could hardly read any text. If your CV is a scan or a picture, save it again as a Word file, or export a PDF from Word or Google Docs, then try again." });
      return finish(areas, wc, true);
    }
    add("read", true, 6, `Text reads cleanly (${wc} words)`);
    add("read", !flags.tables, 4, "No tables", "Move your content out of tables. Application software can read tables in the wrong order or skip them. Use plain lines and bullet points.");
    add("read", !flags.textboxes && !flags.columns, 4, "One column, no text boxes", "Use a single column and no text boxes. Side columns and boxes often get read out of order, so your skills can end up mixed into your job titles.");
    add("read", flags.images === 0, 3, "No photo, icons or graphics", "Take out the photo, icons and skill bars. UK employers don't expect a photo, and software can't read graphics.");
    add("read", !flags.headerOnlyContact, 3, "Contact details in the main page", "Your email is only in the page header. Put your contact details in the main body at the top, where every system will read them.");

    // 2. Structure and length
    const heads = { profile: false, experience: false, education: false, skills: false };
    for (const l of lines) if (l.length <= 40) for (const k in HEAD) if (HEAD[k].test(l)) heads[k] = true;
    add("struct", heads.profile, 4, "Profile or summary section", "Add a short profile at the top: two or three lines on who you are, the job you want and your strongest proof.");
    add("struct", heads.experience, 4, "Experience section", "Add a clear \"Experience\" heading, so software and people can find your work history.");
    add("struct", heads.education, 4, "Education section", "Add an \"Education\" heading, even if it's one line.");
    add("struct", heads.skills, 4, "Skills section", "Add a \"Skills\" section with the skills and tools jobs ask for, in their words where true.");
    const lenOk = wc >= 350 && wc <= 900 && (!flags.pages || flags.pages <= 2);
    const lenNear = (wc >= 250 && wc <= 1100) && (!flags.pages || flags.pages <= 3);
    add("struct", lenOk, 4, `Length: ${wc} words${flags.pages ? `, ${flags.pages} page${flags.pages > 1 ? "s" : ""}` : ""}`,
      wc > 900 || flags.pages > 2 ? "Cut your CV to two pages. Keep detail for your last 10 years and shorten older jobs to one line each." : "Your CV is short. Add bullet points with what you did and achieved in each recent job.", lenNear ? 2 : 0);

    // 3. Contact details and dates
    add("contact", EMAIL.test(text), 4, "Email address", "Add your email address at the top.");
    add("contact", PHONE.test(text), 4, "Phone number", "Add a phone number at the top. Recruiters often call first.");
    add("contact", POSTCODE.test(top) || TOWNS.test(top), 2, "Town or area", "Add your town or area next to your contact details, so employers know you're local.");
    add("contact", /linkedin\.com\/in\//i.test(text), 2, "LinkedIn profile", "Add your LinkedIn address (if your profile is up to date).");
    const ranges = [];
    for (const l of lines) { const m = l.match(RANGE); if (m) ranges.push(m); }
    add("contact", ranges.length >= 2, 3, `Dates for each job (${ranges.length} found)`, "Put start and end dates next to every job, for example \"March 2022 to May 2024\".", ranges.length === 1 ? 1 : 0);
    if (ranges.length >= 2) {
      const style = (s) => (new RegExp(MONTHS, "i").test(s) ? "month" : /\//.test(s) ? "num" : "year");
      const st = ranges.map((m) => style(m[1]));
      const months = st.filter((x) => x === "month").length, years = st.filter((x) => x === "year").length, nums = st.filter((x) => x === "num").length;
      const consistent = new Set(st).size === 1 || (months >= 2 && years <= 1 && nums === 0) || (nums >= 2 && years <= 1 && months === 0);
      add("contact", consistent, 2, "Dates written the same way", "Write all your dates the same way, for example \"Mar 2022 to May 2024\" every time.");
      const startYear = (m) => +(m[1].match(/(19|20)\d{2}/) || [0])[0];
      const ys = ranges.map(startYear);
      const desc = ys.every((y, i) => i === 0 || y <= ys[i - 1] + 0);
      add("contact", desc, 3, "Newest job first", "List your jobs newest first. That's what UK employers expect to see.");
    } else {
      add("contact", false, 2, "Dates written the same way", "Write all your dates the same way, for example \"Mar 2022 to May 2024\" every time.");
      add("contact", false, 3, "Newest job first", "List your jobs newest first, each with dates.");
    }

    // 4. Impact
    let bl = lines.filter((l, i) => BULLET.test(l) || doc.bullets.has(i)).map((l) => l.replace(BULLET, ""));
    if (bl.length < 3) {
      // No bullet marks found (some PDFs drop them): use the sentence lines inside the experience section.
      let inExp = false; const guess = [];
      for (const l of lines) {
        if (l.length <= 40 && HEAD.experience.test(l)) { inExp = true; continue; }
        if (l.length <= 40 && (HEAD.education.test(l) || HEAD.skills.test(l))) inExp = false;
        if (inExp && !RANGE.test(l) && l.length >= 25 && l.length <= 260) guess.push(l);
      }
      if (guess.length > bl.length) bl = guess;
    }
    const B = bl.length;
    add("impact", B >= 8, 4, `Bullet points (${B})`, "Use bullet points for what you did in each job, three to five per recent role.", B >= 4 ? 2 : 0);
    const withNum = bl.filter((b) => /\d|£|%/.test(b)).length;
    const r = B ? withNum / B : 0;
    add("impact", r >= 0.4, 8, `Numbers in your bullets (${withNum} of ${B})`, "Add numbers to at least a third of your bullet points: how many customers, how much money, how often, how big the team was.", r >= 0.25 ? 6 : r >= 0.1 ? 3 : 0);
    const vr = B ? bl.filter((b) => VERB_START.test(b)).length / B : 0;
    add("impact", vr >= 0.5, 5, "Bullets start with an action word", "Start each bullet with what you did: \"Managed\", \"Trained\", \"Cut\", \"Sold\". Avoid \"Responsible for\".", vr >= 0.3 ? 3 : 1);
    const res = bl.filter((b) => RESULT.test(b)).length;
    add("impact", res >= 2, 3, "Shows results, not only duties", "Add a few results: what got better because of you, for example \"Cut complaint response time from 3 days to 1\".", res === 1 ? 1 : 0);

    // 5. Writing
    let w = 20; const lower = text.toLowerCase();
    const found = CLICHES.filter((c) => lower.includes(c));
    const cl = Math.min(6, found.length * 2); w -= cl;
    A.writing.checks.push({ ok: !cl, label: found.length ? `Overused phrases: ${found.slice(0, 3).join(", ")}` : "No overused phrases", lost: cl, fix: `Swap phrases like "${found[0]}" for proof. Instead of saying it, show it with an example or a number.` });
    const fp = bl.filter((b) => /^(i|my)\b/i.test(b)).length;
    const fpl = fp > 2 ? 3 : 0; w -= fpl;
    A.writing.checks.push({ ok: !fpl, label: "Bullets don't start with \"I\"", lost: fpl, fix: "Drop \"I\" and \"my\" from the start of your bullet points. \"Trained 3 new starters\" reads faster than \"I trained 3 new starters\"." });
    const longB = bl.filter((b) => b.split(/\s+/).length > 30).length;
    const lbl = longB >= 2 ? 4 : longB === 1 ? 2 : 0; w -= lbl;
    A.writing.checks.push({ ok: !lbl, label: "Bullets are short", lost: lbl, fix: "Keep each bullet point to one or two lines. Split long ones into two." });
    const resp = (lower.match(/responsible for/g) || []).length;
    const rl = resp >= 3 ? 3 : resp ? 1 : 0; w -= rl;
    A.writing.checks.push({ ok: !rl, label: "Few \"Responsible for\" lines", lost: rl, fix: "Replace \"Responsible for\" with what you actually did and what changed." });
    const us = US.filter(([u]) => new RegExp(`\\b${u}\\w*`, "i").test(text));
    const ul = Math.min(4, us.length); w -= ul;
    A.writing.checks.push({ ok: !ul, label: "UK spelling", lost: ul, fix: `Use UK spelling for UK jobs: ${us.slice(0, 3).map(([u, k]) => `"${k}" not "${u}"`).join(", ")}.` });
    A.writing.got = Math.max(0, w);
    return finish(areas, wc, false);
  }

  function finish(areas, wc, unreadable) {
    for (const a of areas) a.got = Math.max(0, Math.min(20, Math.round(a.got)));
    const total = areas.reduce((t, a) => t + a.got, 0);
    const fixes = areas.flatMap((a) => a.checks.filter((c) => !c.ok && c.fix && c.lost > 0).map((c) => ({ ...c, area: a.name })))
      .sort((x, y) => y.lost - x.lost).slice(0, 3);
    return { total, areas, fixes, wc, unreadable };
  }

  // ---------- UI ----------
  const band = (s) => s >= 85 ? ["Excellent", "#1F7A4D"] : s >= 70 ? ["Strong", "#2E7D32"] : s >= 50 ? ["Getting there", "#B26A00"] : ["Needs work", "#B42318"];
  let last = null;

  async function run(getDoc) {
    $("err").textContent = ""; $("go").disabled = true; $("go").textContent = "Scoring…";
    try {
      const doc = await getDoc();
      last = score(doc);
      show(last);
      ping("run");
    } catch (e) {
      console.error(e);
      $("err").textContent = e && e.message === "old doc"
        ? "Old .doc files can't be read here. Open it in Word and save it as .docx, or paste the text instead."
        : "We couldn't read that file. Try a Word (.docx) or PDF file, or paste the text instead.";
    } finally { $("go").disabled = false; $("go").textContent = "Score my CV"; }
  }

  function show(r) {
    const [label, colour] = band(r.total);
    $("result").hidden = false;
    $("num").textContent = r.total;
    $("band").textContent = label; $("band").style.color = colour;
    const ring = $("ring"); const C = 2 * Math.PI * 52;
    ring.style.strokeDasharray = `${C}`; ring.style.strokeDashoffset = `${C * (1 - r.total / 100)}`; ring.style.stroke = colour;
    $("bars").innerHTML = r.areas.map((a) => `<div class="bar"><div class="bl"><span>${a.name}</span><b>${a.got}/20</b></div><div class="bt"><i style="width:${a.got * 5}%"></i></div></div>`).join("");
    $("fixes").innerHTML = r.fixes.length
      ? r.fixes.map((f, i) => `<li><b>${i + 1}. ${esc(f.label)}</b> <span class="pts">up to +${f.lost}</span><br>${esc(f.fix)}</li>`).join("")
      : `<li>No big fixes. Your CV is in good shape. Now make sure it matches each job you apply for.</li>`;
    $("detail").innerHTML = r.areas.map((a) => `<h4>${a.name} <span>${a.got}/20</span></h4><ul>${a.checks.map((c) => `<li class="${c.ok ? "ok" : "no"}">${c.ok ? "✓" : "✗"} ${esc(c.label)}</li>`).join("")}</ul>`).join("");
    drawCard(r);
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function drawCard(r) {
    const c = $("card"), x = c.getContext("2d"), W = 1080, H = 1080;
    c.width = W; c.height = H;
    const [label, colour] = band(r.total);
    x.fillStyle = "#0B1120"; x.fillRect(0, 0, W, H);
    x.fillStyle = "#FFD23F"; x.fillRect(0, 0, W, 14);
    x.fillStyle = "#9FB0E8"; x.font = "bold 34px Arial"; x.fillText("MY CV SCORE", 80, 120);
    x.fillStyle = "#FFFFFF"; x.font = "bold 260px Arial"; x.fillText(String(r.total), 70, 380);
    const tw = x.measureText(String(r.total)).width;
    x.font = "bold 70px Arial"; x.fillStyle = "#6E7BA8"; x.fillText("/100", 90 + tw, 380);
    x.fillStyle = colour === "#B42318" ? "#FF8A80" : colour === "#B26A00" ? "#FFC266" : "#7EE2A8"; x.font = "bold 56px Arial"; x.fillText(label, 80, 470);
    r.areas.forEach((a, i) => {
      const y = 560 + i * 82;
      x.fillStyle = "#C9D2EE"; x.font = "30px Arial"; x.fillText(a.name, 80, y);
      x.fillStyle = "#FFFFFF"; x.font = "bold 30px Arial"; x.textAlign = "right"; x.fillText(`${a.got}/20`, W - 80, y); x.textAlign = "left";
      x.fillStyle = "#1E2A47"; x.fillRect(80, y + 16, W - 160, 18);
      x.fillStyle = "#3D6BFF"; x.fillRect(80, y + 16, (W - 160) * a.got / 20, 18);
    });
    x.fillStyle = "#FFFFFF"; x.font = "bold 40px Arial"; x.fillText("What's yours? hwkholdings.com/score", 80, 1010);
  }

  async function shareCard() {
    if (!last) return;
    ping("share");
    const url = `https://hwkholdings.com/score?s=${last.total}`;
    const text = `My CV scored ${last.total}/100. What's yours?`;
    const blob = await new Promise((res) => $("card").toBlob(res, "image/png"));
    const file = new File([blob], "my-cv-score.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: `${text} ${url}` }); return; } catch (_) { /* cancelled */ }
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "my-cv-score.png"; a.click();
    try { await navigator.clipboard.writeText(`${text} ${url}`); $("shareMsg").textContent = "Image saved. The link is copied too, ready to paste."; } catch (_) { $("shareMsg").textContent = "Image saved."; }
  }

  function loadScript(u) { return new Promise((res, rej) => { const s = document.createElement("script"); s.src = u; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }

  async function fromFile(f) {
    const buf = await f.arrayBuffer();
    const name = f.name.toLowerCase();
    if (name.endsWith(".pdf")) { if (!window.pdfjsLib) await loadScript("/score/pdf.min.js"); return readPdf(buf); }
    if (name.endsWith(".docx")) { if (!window.JSZip) await loadScript("/score/jszip.min.js"); return readDocx(buf); }
    if (name.endsWith(".txt")) return readText(new TextDecoder().decode(buf));
    if (name.endsWith(".doc")) throw new Error("old doc");
    throw new Error("type");
  }

  function init() {
    const s = +new URLSearchParams(location.search).get("s");
    if (s > 0 && s <= 100) { $("friend").hidden = false; $("friend").textContent = `Someone scored ${s}/100 on their CV. What's yours?`; }
    let file = null;
    $("file").addEventListener("change", (e) => { file = e.target.files[0] || null; $("fname").textContent = file ? file.name : "No file chosen"; $("err").textContent = ""; });
    const dz = $("drop");
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("on"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("on"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("on"); file = e.dataTransfer.files[0] || null; $("fname").textContent = file ? file.name : "No file chosen"; });
    $("go").addEventListener("click", () => {
      const pasted = $("paste").value.trim();
      if (!file && pasted.length < 200) { $("err").textContent = "Choose your CV file, or paste your CV text (at least a few lines)."; return; }
      run(() => file ? fromFile(file) : Promise.resolve(readText(pasted)));
    });
    $("paste").addEventListener("input", () => { $("err").textContent = ""; });
    $("share").addEventListener("click", shareCard);
    $("again").addEventListener("click", () => { file = null; $("file").value = ""; $("fname").textContent = "No file chosen"; $("paste").value = ""; $("result").hidden = true; window.scrollTo({ top: 0, behavior: "smooth" }); });
    document.querySelectorAll("[data-ping]").forEach((a) => a.addEventListener("click", () => ping(a.dataset.ping)));
    $("qf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("qemail").value.trim(), er = $("qerr");
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) { er.textContent = "Please enter a real email address."; return; }
      er.textContent = ""; $("qgo").disabled = true; $("qgo").textContent = "Sending…";
      try {
        const r = await fetch(`${KIT}/api/try`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, consent: $("qconsent").checked, website: $("qhp").value }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) throw new Error(d.error || "Something went wrong. Please try again.");
        ping("taster"); $("qf").hidden = true; $("qok").hidden = false;
      } catch (x) { er.textContent = x.message; $("qgo").disabled = false; $("qgo").textContent = "Email me the Quick Job Check"; }
    });
    $("qemail").addEventListener("input", () => { $("qerr").textContent = ""; });
    ping("view");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.__hwkScore = { score, readText }; // used by our own tests
})();
