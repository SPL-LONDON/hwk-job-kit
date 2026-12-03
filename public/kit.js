(function () {
  var KEY = "hwkKitKey", INST = "hwkKitInstance";
  var store = {
    get: function (k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  var $ = function (id) { return document.getElementById(id); };
  var instructionsText = "";

  function show(kit) {
    $("locked").classList.add("hidden");
    $("kit").classList.remove("hidden");
    instructionsText = kit.instructions;
    $("instructions").textContent = kit.instructions;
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

  $("copyBtn").addEventListener("click", function () {
    var done = function () { $("copied").textContent = "Copied. Now paste it into your Project's instructions."; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(instructionsText).then(done, function () { $("instructions").parentNode.open = true; });
    } else { $("instructions").parentNode.open = true; }
  });

  $("signOut").addEventListener("click", function () { store.del(KEY); location.reload(); });

  window.hwkUnlock = unlock;
  var saved = store.get(KEY);
  if (saved && !window.HWK_WELCOME) unlock(saved, true);
})();
