(function () {
  var KEY = "hwkKitKey", INST = "hwkKitInstance";
  var store = {
    get: function (k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  var $ = function (id) { return document.getElementById(id); };

  function show(kit) {
    $("locked").classList.add("hidden");
    $("kit").classList.remove("hidden");
    $("stampLine").textContent = kit.email ? "Licensed to " + kit.email + ". This kit is for you only." : "This kit is for you only.";
    $("ver").textContent = kit.version;

    var dl = $("downloads"); dl.innerHTML = "";
    kit.downloads.forEach(function (d) {
      var a = document.createElement("a");
      a.className = "btn"; a.href = d.url; a.textContent = "Download " + d.filename;
      dl.appendChild(a);
    });
    if (kit.links.cvTemplateGoogleCopy) $("gdocLink").href = kit.links.cvTemplateGoogleCopy; else $("gdocLink").parentNode.classList.add("hidden");
    if (kit.links.trackerCopy) $("trackerLink").href = kit.links.trackerCopy;

    var g = $("guides"); g.innerHTML = "";
    kit.guides.forEach(function (guide) {
      var d = document.createElement("details");
      var s = document.createElement("summary"); s.textContent = guide.title;
      var body = document.createElement("div"); body.className = "guide"; body.innerHTML = guide.html;
      d.appendChild(s); d.appendChild(body); g.appendChild(d);
    });
  }

  function unlock(key, quiet) {
    var btn = $("unlockBtn"); btn.disabled = true; $("err").textContent = "";
    return fetch("api/unlock", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: key, instance_id: store.get(INST) }),
    }).then(function (r) { return r.json().then(function (b) { return { ok: r.ok, b: b }; }); })
      .then(function (res) {
        btn.disabled = false;
        if (!res.ok) {
          if (!quiet) $("err").textContent = res.b.error || "Something went wrong. Try again.";
          if (res.b.error && /switched off|recognise/.test(res.b.error)) { store.del(KEY); store.del(INST); }
          return false;
        }
        store.set(KEY, key); store.set(INST, res.b.instanceId);
        show(res.b);
        return true;
      })
      .catch(function () { btn.disabled = false; if (!quiet) $("err").textContent = "We couldn't reach the server. Check your connection and try again."; return false; });
  }

  $("unlockForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var k = $("key").value.trim();
    if (!k) { $("err").textContent = "Paste your licence key first."; return; }
    unlock(k, false);
  });
  $("key").addEventListener("input", function () { $("err").textContent = ""; });

  function copyText(text) {
    // Hidden textarea fallback for browsers without the clipboard API. It's removed straight away.
    var ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }

  function fetchCopy() {
    return fetch("api/unlock", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: store.get(KEY), instance_id: store.get(INST), want: "instructions" }),
    }).then(function (r) { return r.json().then(function (b) {
      if (!r.ok) throw new Error(b.error || "Something went wrong. Try again.");
      return b.instructions;
    }); });
  }

  $("copyBtn").addEventListener("click", function () {
    var btn = $("copyBtn"), msg = $("copied");
    var ok = function () { btn.disabled = false; msg.textContent = "Copied. Now paste it into your Project's instructions."; };
    var bad = function (e) { btn.disabled = false; msg.textContent = (e && e.message) || "Copying didn't work. Click the button again."; };
    btn.disabled = true; msg.textContent = "Getting your copy...";
    var textP = fetchCopy();
    // Start the clipboard write inside the click itself, so the browser keeps permission
    // while the text arrives from the server. Works in Chrome, Edge and Safari.
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      var item = new ClipboardItem({ "text/plain": textP.then(function (t) { return new Blob([t], { type: "text/plain" }); }) });
      navigator.clipboard.write([item]).then(ok, function () {
        textP.then(function (t) { if (copyText(t)) ok(); else bad(new Error("Click the button once more to copy.")); }, bad);
      });
    } else {
      textP.then(function (t) {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { copyText(t) ? ok() : bad(); });
        else copyText(t) ? ok() : bad();
      }, bad);
    }
  });

  document.querySelectorAll(".chap").forEach(function (b) {
    b.addEventListener("click", function () {
      var v = $(b.getAttribute("data-v") || "tutClaude"); if (!v) return;
      v.currentTime = parseFloat(b.getAttribute("data-t")) || 0; v.play();
    });
  });

  $("signOut").addEventListener("click", function () { store.del(KEY); location.reload(); });
  $("notYou").addEventListener("click", function (e) { e.preventDefault(); store.del(KEY); location.reload(); });

  window.hwkUnlock = unlock;
  var saved = store.get(KEY);
  if (saved && !window.HWK_WELCOME) unlock(saved, true);
})();
