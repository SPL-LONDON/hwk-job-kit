// HWK Job Coach page. The CV is read in this browser, sent once to be scored or tailored, and never stored by us.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const KIT = "https://hwk-job-kit.netlify.app";
  const src = (new URLSearchParams(location.search).get("utm_source") || "direct").replace(/[^a-z0-9_-]/gi, "").slice(0, 20);
  const ping = (e) => { try { new Image().src = `${KIT}/api/ev?e=${e}&src=${src}&r=${Math.random().toString(36).slice(2)}`; } catch (_) {} };
  const show = (id, on = true) => { $(id).hidden = !on; };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const marks = (s) => esc(s).replace(/\[(ADD|add)?:?\s*([^\]]+)\]/g, "<mark>[$1$2]</mark>").replace(/<mark>\[(ADD|add)/g, "<mark>[$1: ");
  const okEmail = (e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e);

  let me = { signedIn: false };
  let cvText = "", cvName = "";
  let last = null; // { result, cv, job, jobUrl }
  let ticket = null, tailoredCv = null;

  async function api(path, body) {
    const r = await fetch(`/api/jc/${path}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, d };
  }

  // ---------- Reading the CV (same readers as the free CV score page) ----------
  function loadScript(u) { return new Promise((res, rej) => { const s = document.createElement("script"); s.src = u; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  async function readPdf(buf) {
    if (!window.pdfjsLib) await loadScript("/jobs/lib/pdf.min.js");
    const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = "/jobs/lib/pdf.worker.min.js";
    const doc = await lib.getDocument({ data: buf }).promise;
    const out = [];
    for (let p = 1; p <= Math.min(doc.numPages, 5); p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      const rows = new Map();
      for (const it of tc.items) { if (!it.str?.trim()) continue; const y = Math.round(it.transform[5] / 3) * 3; if (!rows.has(y)) rows.set(y, []); rows.get(y).push({ x: it.transform[4], s: it.str }); }
      for (const y of [...rows.keys()].sort((a, b) => b - a)) out.push(rows.get(y).sort((a, b) => a.x - b.x).map((q) => q.s).join(" "));
    }
    return out.join("\n");
  }
  async function readDocx(buf) {
    if (!window.JSZip) await loadScript("/jobs/lib/jszip.min.js");
    const zip = await window.JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml").async("string");
    const d = new DOMParser().parseFromString(xml, "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const lines = [];
    for (const p of d.getElementsByTagNameNS(W, "p")) {
      let t = "";
      for (const n of p.getElementsByTagNameNS(W, "*")) { if (n.localName === "t") t += n.textContent; else if (n.localName === "tab") t += " "; else if (n.localName === "br") t += "\n"; }
      const bullet = p.getElementsByTagNameNS(W, "numPr").length ? "• " : "";
      for (const part of t.split("\n")) if (part.trim()) lines.push(bullet + part.trim());
    }
    let header = "";
    for (const name of Object.keys(zip.files)) if (/^word\/header\d*\.xml$/.test(name)) header += (await zip.file(name).async("string")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    return (header.trim() ? header.trim() + "\n" : "") + lines.join("\n");
  }
  async function readFile(f) {
    const n = f.name.toLowerCase(), buf = await f.arrayBuffer();
    if (n.endsWith(".pdf")) return readPdf(buf);
    if (n.endsWith(".docx")) return readDocx(buf);
    if (n.endsWith(".txt")) return new TextDecoder().decode(buf);
    if (n.endsWith(".doc")) throw new Error("That's an old Word file. Open it in Word and save it as .docx, or paste the text instead.");
    throw new Error("Please choose a Word (.docx) or PDF file.");
  }
  async function takeFile(f) {
    $("err").textContent = "";
    if (!f) return;
    $("fname").textContent = "Reading " + f.name + "…";
    try {
      const t = await readFile(f);
      if (t.split(/\s+/).filter(Boolean).length < 120) throw new Error("We couldn't read much text from that file. It may be a scanned image. Try a Word file or paste the text.");
      cvText = t; cvName = f.name;
      try { sessionStorage.setItem("jc_cv", t); sessionStorage.setItem("jc_cvn", f.name); } catch (_) {}
      $("fname").textContent = "✓ " + f.name; $("drop").classList.add("done");
    } catch (e) { cvText = ""; $("fname").textContent = "No file chosen"; $("drop").classList.remove("done"); $("err").textContent = e.message || "We couldn't read that file."; }
  }

  // ---------- Account bar ----------
  async function refreshMe() {
    const r = await api("me");
    me = r.d || { signedIn: false };
    show("paused", !!me.paused);
    const a = $("acct");
    if (me.signedIn) {
      const bits = [`${me.freeLeft} free score${me.freeLeft === 1 ? "" : "s"} left today`];
      if (me.pass) bits.push(`pass: ${me.pass.left} left`);
      else if (me.credits) bits.push(`${me.credits} tailored left`);
      a.innerHTML = `${esc(me.email)}<br><span class="small">${bits.join(" · ")}</span>`;
      show("soLink"); show("delLink");
    } else {
      a.innerHTML = `<a href="#signin" id="signinLink">Sign in</a>`;
      $("signinLink").addEventListener("click", (e) => { e.preventDefault(); show("signin"); $("signin").scrollIntoView({ behavior: "smooth" }); });
      show("soLink", false); show("delLink", false);
    }
    offerState();
  }
  function paidLeft() { return me.signedIn && ((me.pass && me.pass.left > 0 && me.pass.todayLeft > 0) || me.credits > 0); }
  function canTailor() { return paidLeft() || !!me.trial; }
  function offerState() {
    const can = canTailor();
    show("haveCredits", can); show("buyBox", !can);
    $("tailorGo").textContent = paidLeft() ? "Tailor my application" : "Tailor my application, free";
    if (can) $("creditsNote").textContent = paidLeft() ? (me.pass ? `Uses 1 of your pass (${me.pass.left} left, ${me.pass.todayLeft} today).` : `Uses 1 of your ${me.credits} tailored applications.`) : "Your first tailored application is on us. No sign-up needed.";
    show("buyNow", !paidLeft());
    show("bnEmail", !me.signedIn); show("bnConsentL", !me.signedIn);
    if (me.signedIn && me.pass && me.pass.todayLeft === 0) $("creditsNote").textContent = "You've used today's 5 pass applications. More tomorrow.";
    show("buyEmail", !me.signedIn); show("buyConsentL", !me.signedIn);
  }

  // ---------- Scoring ----------
  const msgs = ["Reading the advert and your CV…", "Finding the job's main requirements…", "Checking your CV against each one…", "Nearly there…"];
  async function score() {
    $("err").textContent = "";
    const pasted = $("cvPaste").value.trim();
    if (!cvText && pasted.split(/\s+/).length >= 120) cvText = pasted;
    if (!cvText) { $("err").textContent = "Add your CV first: choose the file, or paste the text."; return; }
    const jobUrl = $("jobUrl").value.trim(), job = $("jobPaste").value.trim();
    if (!jobUrl && job.split(/\s+/).length < 40) { $("err").textContent = "Paste the job advert link, or the advert text."; return; }
    $("go").disabled = true; show("loading"); show("result", false); show("needEmail", false);
    let i = 0; $("loadMsg").textContent = msgs[0];
    const t = setInterval(() => { i = Math.min(i + 1, msgs.length - 1); $("loadMsg").textContent = msgs[i]; }, 5000);
    try {
      const r = await api("score", { cv: cvText, job, jobUrl, website: $("hp").value });
      if (r.d.needEmail) { show("needEmail"); $("needEmail").scrollIntoView({ behavior: "smooth" }); return; }
      if (r.d.needPaste) { $("jobPasteBox").open = true; $("err").textContent = r.d.error; $("jobPaste").focus(); return; }
      if (r.d.paused) { show("paused"); $("err").textContent = r.d.error; return; }
      if (!r.ok) { $("err").textContent = r.d.error || "Something went wrong. Please try again."; return; }
      last = { result: r.d.result, cv: cvText, job: r.d.jobText || job, jobUrl };
      ticket = null; tailoredCv = null;
      render(r.d);
      ping("jc_score");
      refreshMe();
    } catch (_) { $("err").textContent = "We couldn't reach Job Coach. Check your connection and try again."; }
    finally { clearInterval(t); show("loading", false); $("go").disabled = false; }
  }

  function render(d) {
    const r = d.result, s = Math.max(0, Math.min(10, r.score | 0));
    const band = s >= 8 ? "g" : s >= 6 ? "o" : "r";
    $("scoreBox").className = "scoreBox " + band; $("scoreN").textContent = s;
    $("verdict").textContent = band === "g" ? "Strong match. Worth applying." : band === "o" ? "Partial match. Worth a look." : "Weak match. Probably skip.";
    $("jobline").textContent = [r.job_title, r.company, r.location, r.pay].filter(Boolean).join(" · ");
    $("summary").textContent = r.summary || "";
    const cut = [];
    if (d.cut?.cv) cut.push("your CV was long, so we read the first 1,500 words");
    if (d.cut?.job) cut.push("the advert was long, so we read the first 1,200 words");
    $("cutNote").textContent = cut.length ? "Note: " + cut.join(" and ") + "." : ""; show("cutNote", cut.length > 0);
    const flags = (r.red_flags || []).filter(Boolean);
    $("flags").innerHTML = flags.length ? "<b>⚠ Watch out:</b> " + flags.map(esc).join(". ") : ""; show("flags", flags.length > 0);
    $("checks").innerHTML = (r.key_skills || []).map((k) => `<li class="${k.status === "have" ? "have" : "missing"}">${esc(k.skill)}</li>`).join("");
    $("meets").innerHTML = (r.meets || []).map((m) => `<li><b>${esc(m.item)}</b><br>${esc(m.evidence)}</li>`).join("") || "<li>Nothing clear yet.</li>";
    $("gaps").innerHTML = (r.gaps || []).map((g) => `<li><b>${esc(g.item)}</b><br>${esc(g.tip)}</li>`).join("") || "<li>No big gaps.</li>";
    $("leftNote").textContent = d.signedIn ? `${d.freeLeft} free score${d.freeLeft === 1 ? "" : "s"} left today.` : "Add your email below for 2 more free scores today.";
    $("offerTitle").textContent = band === "r" ? "Still want to go for it? Get an application that makes the most of what you have." : "Want an application that fits this job?";
    show("emailRes", true); show("erOk", false); $("erForm").hidden = false;
    show("tailored", false);
    show("result"); offerState();
    $("result").scrollIntoView({ behavior: "smooth" });
  }

  // ---------- Tailoring ----------
  function keySkills() { return (last?.result?.key_skills || []).map((k) => k.skill); }
  // The advert text comes back with the score (even when the person gave a link), so it's sent again here. We never store it.
  const jobForTailor = () => last.job || "";
  async function tailor() {
    if (!last) return;
    show("tailored"); show("tLoading"); show("cvCard", false); show("packCard", false); show("packErr", false);
    $("tMsg").textContent = "Writing your tailored CV… about 30 seconds.";
    $("tailorGo").disabled = true;
    $("tailored").scrollIntoView({ behavior: "smooth" });
    try {
      const r = await api("tailor", { part: "cv", cv: last.cv, job: jobForTailor(), jobUrl: last.jobUrl, keySkills: keySkills(), ticket });
      if (!r.ok) {
        show("tLoading", false);
        if (r.d.needLogin) { show("tailored", false); show("signin"); $("signin").scrollIntoView({ behavior: "smooth" }); return; }
        if (r.d.needCredits) { show("tailored", false); me.credits = 0; me.pass = null; me.trial = false; offerState(); $("buyErr").textContent = r.d.error || ""; $("offer").scrollIntoView({ behavior: "smooth" }); return; }
        show("packErr"); $("packErrMsg").textContent = r.d.error || "That didn't work. Please try again."; $("packRetry").onclick = tailor; return;
      }
      ticket = r.d.ticket; tailoredCv = r.d.cv;
      showCv(r.d.cv); ping("jc_tailor"); refreshMe();
      await pack();
    } catch (_) {
      show("tLoading", false); show("packErr"); $("packErrMsg").textContent = "We lost the connection. Tap try again. It won't use another credit."; $("packRetry").onclick = tailor;
    } finally { $("tailorGo").disabled = false; }
  }
  async function pack() {
    show("tLoading"); show("packErr", false);
    $("tMsg").textContent = "Writing your cover letter, hiring manager email and interview prep… about 30 seconds.";
    try {
      const r = await api("tailor", { part: "pack", cv: last.cv, job: jobForTailor(), jobUrl: last.jobUrl, keySkills: keySkills(), ticket });
      show("tLoading", false);
      if (!r.ok) { show("packErr"); $("packErrMsg").textContent = r.d.error || "That didn't work. Tap try again. It won't use another credit."; $("packRetry").onclick = pack; return; }
      showPack(r.d.pack);
    } catch (_) { show("tLoading", false); show("packErr"); $("packErrMsg").textContent = "We lost the connection. Tap try again. It won't use another credit."; $("packRetry").onclick = pack; }
  }
  function showCv(cv) {
    $("cvAfter").textContent = cv.key_skills_after != null ? `This CV now clearly shows ${cv.key_skills_after} of the advert's 10 main requirements.` : "";
    $("cvChanges").innerHTML = (cv.changes || []).map((c) => `<li>${esc(c)}</li>`).join("");
    $("cvPrev").innerHTML = `<div class="nm">${esc(cv.name)}</div><div class="ct small">${esc(cv.contact_line)}</div><div class="hl">${marks(cv.headline)}</div>
      <h4>Profile</h4><p>${marks(cv.profile)}</p>
      ${cv.key_results?.length ? `<h4>Key results</h4><ul>${cv.key_results.map((k) => `<li>${marks(k)}</li>`).join("")}</ul>` : ""}
      <h4>Experience</h4>${(cv.experience || []).map((e) => `<div class="role"><span>${esc(e.title)}, ${esc(e.employer)}</span><span class="small">${esc(e.dates)}</span></div><ul>${(e.bullets || []).map((b) => `<li>${marks(b)}</li>`).join("")}</ul>`).join("")}
      ${cv.skills?.length ? `<h4>Skills</h4><p>${cv.skills.map(esc).join(" · ")}</p>` : ""}
      ${cv.education?.length ? `<h4>Education</h4>${cv.education.map((x) => `<p>${esc(x)}</p>`).join("")}` : ""}`;
    show("cvCard");
  }
  function showPack(p) {
    $("cover").innerHTML = marks(p.cover_letter);
    $("hmWho").innerHTML = `<b>Who to contact:</b> ${esc(p.hiring_manager?.who)}`;
    $("hmFind").textContent = p.hiring_manager?.find_tip || "";
    $("hmEmail").innerHTML = `<b>Subject:</b> ${esc(p.hiring_manager?.subject)}\n\n${marks(p.hiring_manager?.email)}`;
    $("interview").innerHTML = (p.interview || []).map((q, i) => `<div class="iq"><b>${i + 1}. ${esc(q.question)}</b><div class="why">Why they ask: ${esc(q.why)}</div><div>${marks(q.answer)}</div></div>`).join("");
    $("askQs").innerHTML = (p.questions_to_ask || []).map((q) => `<li>${esc(q)}</li>`).join("");
    show("packCard");
  }
  async function downloadCv() {
    if (!tailoredCv) return;
    if (!window.JSZip) await loadScript("/jobs/lib/jszip.min.js");
    const blob = await window.__hwkDocx.build(tailoredCv);
    const name = `${(tailoredCv.name || "CV").replace(/[^a-z0-9 ]/gi, "").trim().replace(/\s+/g, "-")}-CV-${(last?.result?.job_title || "job").replace(/[^a-z0-9 ]/gi, "").trim().replace(/\s+/g, "-").slice(0, 40)}.docx`;
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  // ---------- Buying ----------
  async function buy(plan, emailId = "buyEmail", consentId = "buyConsent", errId = "buyErr") {
    $(errId).textContent = "";
    const body = { plan, consent: $(consentId).checked };
    if (!me.signedIn) {
      const e = $(emailId).value.trim();
      if (!okEmail(e)) { show(emailId); $(emailId).focus(); $(errId).textContent = "Add your email first so we know where to send your applications."; return; }
      body.email = e;
    }
    document.querySelectorAll(".plan").forEach((b) => b.disabled = true);
    try { sessionStorage.setItem("jc_last", JSON.stringify({ result: last?.result, job: last?.job, jobUrl: last?.jobUrl })); } catch (_) {}
    const r = await api("checkout", body);
    if (r.d.url) { ping("jc_checkout_" + plan); location.href = r.d.url; return; }
    $(errId).textContent = r.d.error || "Payments aren't working right now. Please try again shortly.";
    document.querySelectorAll(".plan").forEach((b) => b.disabled = false);
  }

  // ---------- Small forms ----------
  function wireEmailForm(form, input, consent, btn, errEl, okEl, path, extra) {
    $(form).addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $(input).value.trim();
      if (!okEmail(email)) { $(errEl).textContent = "Please check your email address."; return; }
      $(errEl).textContent = ""; $(btn).disabled = true;
      const r = await api(path, Object.assign({ email, consent: consent ? $(consent).checked : false, next: "/jobs/" }, extra ? extra() : {}));
      $(btn).disabled = false;
      if (r.ok) { $(form).hidden = true; show(okEl); } else $(errEl).textContent = r.d.error || "Something went wrong. Please try again.";
    });
  }

  // Tester links: hwkholdings.com/jobs/?code=XXXX. Kept on this device until it's used.
  async function handleCode() {
    let code = null;
    try { const q = new URLSearchParams(location.search).get("code"); if (q) { localStorage.setItem("jc_code", q.trim()); history.replaceState(null, "", location.pathname); } code = localStorage.getItem("jc_code"); } catch (_) {}
    if (!code) return;
    const b = $("codeBanner");
    if (!me.signedIn) {
      b.innerHTML = "🎁 <b>You've got free access to HWK Job Coach.</b> Add your email below and tap the link we send you. Your access switches on as soon as you're signed in.";
      show("codeBanner"); b.after($("signin")); show("signin"); $("siErr").textContent = "";
      return;
    }
    const r = await api("redeem", { code });
    try { localStorage.removeItem("jc_code"); } catch (_) {}
    b.innerHTML = r.ok ? "✓ <b>Your free access is on:</b> 30 days of tailored applications. Add your CV and a job to start." : esc(r.d.error || "That code didn't work.");
    show("codeBanner");
    if (r.ok) refreshMe();
  }

  function restore() {
    try {
      const t = sessionStorage.getItem("jc_cv");
      if (t) { cvText = t; cvName = sessionStorage.getItem("jc_cvn") || "your CV"; $("fname").textContent = "✓ " + cvName + " (from earlier)"; $("drop").classList.add("done"); }
      const q = new URLSearchParams(location.search);
      if (q.get("paid") || q.get("signedin")) {
        const l = JSON.parse(sessionStorage.getItem("jc_last") || "null");
        if (l?.result && cvText) { last = { result: l.result, cv: cvText, job: l.job || "", jobUrl: l.jobUrl || "" }; $("jobPaste").value = l.job || ""; $("jobUrl").value = l.jobUrl || ""; render({ result: l.result, signedIn: true, freeLeft: "" }); }
        history.replaceState(null, "", location.pathname);
      }
      if (q.get("paid")) { const b = document.createElement("p"); b.className = "note"; b.textContent = "✓ Payment received. Check your email to confirm, then tap Tailor my application."; $("tool").before(b); }
    } catch (_) {}
  }

  function init() {
    $("file").addEventListener("change", (e) => takeFile(e.target.files[0]));
    const dz = $("drop");
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("on"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("on"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("on"); takeFile(e.dataTransfer.files[0]); });
    $("cvPaste").addEventListener("input", () => { const t = $("cvPaste").value.trim(); if (t.split(/\s+/).length >= 120) { cvText = t; try { sessionStorage.setItem("jc_cv", t); sessionStorage.setItem("jc_cvn", "pasted CV"); } catch (_) {} } });
    $("go").addEventListener("click", score);
    $("again").addEventListener("click", () => { $("jobUrl").value = ""; $("jobPaste").value = ""; show("result", false); $("tool").scrollIntoView({ behavior: "smooth" }); $("jobUrl").focus(); });
    document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
      document.querySelectorAll(".pane").forEach((p) => { p.hidden = p.id !== t.dataset.tab; });
    }));
    $("tailorGo").addEventListener("click", tailor);
    $("dlCv").addEventListener("click", downloadCv);
    document.querySelectorAll(".plan").forEach((b) => b.addEventListener("click", () => buy(b.dataset.plan, b.dataset.email, b.dataset.consent, b.dataset.err)));
    document.querySelectorAll(".copy").forEach((b) => b.addEventListener("click", () => { navigator.clipboard?.writeText($(b.dataset.copy).innerText); b.textContent = "Copied"; setTimeout(() => b.textContent = "Copy", 1500); }));
    $("codeLink").addEventListener("click", (e) => { e.preventDefault(); if (!me.signedIn) { show("signin"); $("signin").scrollIntoView({ behavior: "smooth" }); $("siErr").textContent = "Sign in first, then add your code."; return; } $("codeForm").hidden = false; $("code").focus(); });
    $("codeForm").addEventListener("submit", async (e) => {
      e.preventDefault(); $("codeErr").textContent = "";
      const r = await api("redeem", { code: $("code").value });
      if (r.ok) { $("codeForm").hidden = true; await refreshMe(); $("creditsNote").textContent = "✓ Founding tester access is on. Thank you!"; }
      else $("codeErr").textContent = r.d.error || "That code didn't work.";
    });
    wireEmailForm("neForm", "neEmail", "neConsent", "neGo", "neErr", "neOk", "login");
    wireEmailForm("siForm", "siEmail", "siConsent", "siGo", "siErr", "siOk", "login");
    wireEmailForm("wlForm", "wlEmail", null, "wlForm", "wlErr", "wlOk", "waitlist", () => ({ list: "weekly" }));
    $("erForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("erEmail").value.trim();
      if (!okEmail(email)) { $("erErr").textContent = "Please check your email address."; return; }
      $("erGo").disabled = true; $("erErr").textContent = "";
      const r = await api("result-email", { email, consent: $("erConsent").checked, result: last?.result, jobUrl: last?.jobUrl });
      $("erGo").disabled = false;
      if (r.ok) { $("erForm").hidden = true; show("erOk"); ping("jc_email"); } else $("erErr").textContent = r.d.error || "We couldn't send it.";
    });
    $("soLink").addEventListener("click", async (e) => { e.preventDefault(); await api("logout", {}); location.reload(); });
    $("delLink").addEventListener("click", async (e) => {
      e.preventDefault();
      if (!confirm("Delete your account? This removes your email and any unused credits. It can't be undone.")) return;
      await api("delete", {}); location.reload();
    });
    restore();
    refreshMe().then(handleCode);
    ping("jc_view");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
