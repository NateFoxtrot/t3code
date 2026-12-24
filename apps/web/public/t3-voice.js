/* T3 Voice v15 — Gemini TTS (cloud + Live) + local VelvetVoice/Audio8 (On-Demand on Apply) + Voice Sample + valid WAV STT + close fix + origin-locked helper + a11y + fail-closed gate + focus/mic fixes + hardening (in-flight cancel, mic cleanup, focus-safe Escape, truthful apply, key purge, clipboard fallback, request abort, focused auto-TTS, insert fallthrough, media error reset) */
(function () {
  if (window.__T3_VOICE__) return;
  window.__T3_VOICE__ = true;
  var HELPER = "http://127.0.0.1:8477";
  var omniKey = "";
  var DEFAULTS = {
    endpoint: "http://127.0.0.1:20128",
    provider: "gemini-tts",
    model: "gemini-3.1-flash-tts-preview",
    voice: "Kore",
    sttModel: "COMBO-STT-FREE",
  };
  var FALLBACK_PROVIDERS = [
    {
      id: "gemini-tts",
      label: "Gemini TTS (ADC)",
      models: ["gemini-4-live", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"],
      voices: ["Kore","Zephyr","Puck","Charon","Fenrir","Leda","Orus","Aoede","Callirrhoe","Autonoe","Enceladus","Iapetus","Umbriel","Algieba","Despina","Erinome","Algenib","Rasalgethi","Laomedeia","Achernar","Alnilam","Schedar","Gacrux","Pulcherrima","Achird","Zubenelgenubi","Vindemiatrix","Sadachbia","Sadaltager","Sulafat"],
    },
    {
      id: "velvet",
      label: "Local VelvetVoice (On-Demand VRAM)",
      models: ["VelvetVoice-small"],
      voices: ["alba","anna","azelma","bill_boerst","caro_davy","charles","cosette","daan","eponine","estelle","eve","fantine","george","giovanni","jane","javert","jean","juergen","lola","marius","mary","michael","paul","peter_yearsley","rafael","stuart_bell","vera"],
      local: true,
      name: "Local VelvetVoice",
      port: 9461,
    },
    {
      id: "audio8",
      label: "Local Audio8 (On-Demand VRAM)",
      models: ["Audio8-TTS-Realistic-Air"],
      voices: ["Samantha_HER_bright"],
      local: true,
      name: "Local Audio8",
      port: 9460,
    },
  ];
  var NOTES = { velvet: "(preset voices · loads on Apply)", audio8: "(Ops Board saved voices · loads on Apply)" };

  function cfg() { try { return JSON.parse(localStorage.getItem("t3voice") || "{}"); } catch (e) { return {}; } }
  function setCfg(c) { localStorage.setItem("t3voice", JSON.stringify(c)); }
  function val(k, d) {
    var c = cfg();
    var v = c[k];
    if (v !== undefined && v !== null && v !== "") return v;
    return d !== undefined ? d : DEFAULTS[k];
  }
  function getProviders() {
    var p = cfg().providers;
    return (Array.isArray(p) && p.length) ? p : FALLBACK_PROVIDERS;
  }
  function providerInfo(pid) {
    var ps = getProviders();
    for (var i = 0; i < ps.length; i++) if (ps[i].id === pid) return ps[i];
    return ps[0];
  }
  function localUp(pid) { return (cfg().running || {})[pid] === true; }

  function tone(f0, f1, dur) {
    try {
      var ac = new (window.AudioContext || window.webkitAudioContext)();
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(f0, ac.currentTime);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, ac.currentTime + dur);
      g.gain.setValueAtTime(0.18, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + dur);
      setTimeout(function () { try { ac.close(); } catch (e) {} }, (dur + 0.1) * 1000);
    } catch (e) {}
  }

  async function autoprovision() {
    var c = cfg();
    try {
      if (c && typeof c === "object" && "key" in c) { delete c.key; setCfg(c); }
      var r = await fetch(HELPER + "/config");
      if (!r.ok) return c;
      var d = await r.json();
      if (d.endpoint) c.endpoint = d.endpoint;
      if (d.key) omniKey = d.key;
      if (Array.isArray(d.providers) && d.providers.length) c.providers = d.providers;
      if (Array.isArray(d.sttModels) && d.sttModels.length) c.sttModels = d.sttModels;
      c.running = d.running || {};
      if (!c.v10) {
        c.provider = d.provider || DEFAULTS.provider;
        c.model = d.model || DEFAULTS.model;
        c.voice = d.voice || DEFAULTS.voice;
        c.sttModel = d.sttModel || DEFAULTS.sttModel;
        c.v10 = 1;
      }
      setCfg(c);
    } catch (e) {}
    return cfg();
  }

  var audioEl = null, audioUrl = "", speakSeq = 0, speakCtl = null;
  function stopAudio() {
    speakSeq++;
    if (speakCtl) speakCtl.abort();
    if (audioEl) { audioEl.pause(); URL.revokeObjectURL(audioUrl); audioEl = null; audioUrl = ""; }
    document.querySelectorAll(".t3v-speak.playing").forEach(function (b) { if (b.title === "Dictate") return; b.classList.remove("playing"); b.textContent = "🔊"; });
  }

  async function speak(text, btn, override) {
    if (btn && btn.classList.contains("playing")) { stopAudio(); return; }
    stopAudio();
    speakCtl = new AbortController();
    var seq = speakSeq;
    if (btn) { btn.textContent = "…"; btn.t3vSeq = seq; }
    try {
      var prov = (override && override.provider) || val("provider", DEFAULTS.provider);
      var mod = (override && override.model) || val("model", DEFAULTS.model);
      var vox = (override && override.voice) || val("voice", DEFAULTS.voice);
      var res = await fetch(HELPER + "/v1/audio/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: prov, model: mod, voice: vox, input: text }),
        signal: speakCtl.signal,
      });
      var body = await res.blob();
      if (seq !== speakSeq) { if (btn && btn.t3vSeq === seq) btn.textContent = "🔊"; if (override && override.onError) override.onError("Sample cancelled"); return false; }
      if (!res.ok) {
        var errBody = await body.text();
        var msg = "TTS HTTP " + res.status;
        try { var ej = JSON.parse(errBody); if (ej.error) msg = ej.error; } catch (e) {}
        throw new Error(msg);
      }
      audioUrl = URL.createObjectURL(body);
      audioEl = new Audio(audioUrl);
      audioEl.onended = function () { if (audioEl === this) stopAudio(); else URL.revokeObjectURL(this.src); };
      audioEl.onerror = audioEl.onended;
      await audioEl.play();
      if (btn) { btn.classList.add("playing"); btn.textContent = "⏸"; }
      return true;
    } catch (e) {
      if (seq !== speakSeq) { if (btn && btn.t3vSeq === seq) btn.textContent = "🔊"; if (override && override.onError) override.onError("Sample cancelled"); return false; }
      if (audioEl) stopAudio();
      if (override && override.onError) override.onError(e.message);
      else alert("T3 Voice TTS failed: " + e.message);
      if (btn) btn.textContent = "🔊";
      return false;
    }
  }

  function stripMd(s) {
    return s.replace(/```[\s\S]*?```/g, " code block omitted. ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[#*_`>|]/g, "").replace(/\n{2,}/g, ". ").trim();
  }

  var rec = null, chunks = [], micBusy = false;
  async function toggleMic(btn, target) {
    if (rec) { if (rec.state !== "inactive") rec.stop(); return; }
    if (micBusy) return;
    micBusy = true;
    var stream = null;
    try {
      if (target) target.focus();
      stopAudio();
      fetch(HELPER + "/gate", { method: "POST", body: '{"locked":true}', keepalive: true }).catch(function () {});
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = []; rec = new MediaRecorder(stream); btn.classList.add("playing"); btn.textContent = "⏸"; tone(880, 0, 0.09);
      rec.ondataavailable = function (e) { chunks.push(e.data); };
      rec.onstop = async function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        fetch(HELPER + "/gate", { method: "POST", body: '{"locked":false}', keepalive: true }).catch(function () {});
        tone(520, 180, 0.22);
        btn.classList.remove("playing"); btn.textContent = "🎤";
        var blob = new Blob(chunks, { type: "audio/webm" }); rec = null;
        try {
          var ab = await blob.arrayBuffer();
          var actx = new (window.AudioContext || window.webkitAudioContext)();
          var dec = await actx.decodeAudioData(ab);
          var sr = dec.sampleRate, pad = Math.floor(sr * 0.75), len = pad + dec.length;
          var off = new OfflineAudioContext(1, len, sr);
          var buf = off.createBuffer(1, len, sr), ch = buf.getChannelData(0);
          ch.fill(0);
          for (var i = 0; i < Math.min(dec.length, 1e7); i++) { var sm = 0; for (var c = 0; c < dec.numberOfChannels; c++) sm += dec.getChannelData(c)[i]; ch[pad + i] = sm / dec.numberOfChannels; }
          var pcm = new DataView(new ArrayBuffer(len * 2));
          for (var i = 0; i < len; i++) { var v = Math.max(-1, Math.min(1, ch[i])); pcm.setInt16(i * 2, v < 0 ? v * 32768 : v * 32767, true); }
          var wav = new Uint8Array(44 + len * 2), hd = new DataView(wav.buffer);
          var ws = function (o, s) { for (var i = 0; i < s.length; i++) hd.setUint8(o + i, s.charCodeAt(i)); };
          ws(0, "RIFF"); hd.setUint32(4, 36 + len * 2, true); ws(8, "WAVE");
          ws(12, "fmt "); hd.setUint32(16, 16, true); hd.setUint16(20, 1, true); hd.setUint16(22, 1, true);
          hd.setUint32(24, sr, true); hd.setUint32(28, sr * 2, true); hd.setUint16(32, 2, true); hd.setUint16(34, 16, true);
          ws(36, "data"); hd.setUint32(40, len * 2, true);
          wav.set(new Uint8Array(pcm.buffer), 44);
          blob = new Blob([wav], { type: "audio/wav" });
          try { actx.close(); } catch (e) {}
        } catch (e) {}
        var fd = new FormData();
        fd.append("file", blob, blob.type === "audio/wav" ? "dictation.wav" : "dictation.webm");
        fd.append("model", val("sttModel", DEFAULTS.sttModel));
        try {
          if (!omniKey) await autoprovision();
          var sttRes = await fetch(val("endpoint", DEFAULTS.endpoint) + "/v1/audio/transcriptions", { method: "POST", headers: { "Authorization": "Bearer " + omniKey }, body: fd });
          if (!sttRes.ok) {
            var errTxt = await sttRes.text();
            throw new Error("STT HTTP " + sttRes.status + ": " + errTxt.slice(0, 140));
          }
          var j = await sttRes.json();
          var text = (j.text || "").trim();
          if (!text) return;
          var ae = document.activeElement, own = ae && ae.classList && ae.classList.contains("t3v-speak"), ins = false;
          if (target && target.isConnected && (ae === target || own || ae === document.body)) { target.focus(); ins = document.execCommand("insertText", false, text); }
          if (!ins) {
            try {
              await navigator.clipboard.writeText(text);
              btn.textContent = "📋"; setTimeout(function () { if (!rec) btn.textContent = "🎤"; }, 4000);
            } catch (e2) { alert("T3 Voice dictation (copy manually):\n\n" + text); }
          }
        } catch (e) { alert("T3 Voice STT failed: " + e.message); }
      };
      rec.start();
    } catch (e) { alert("Mic error: " + e.message); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); btn.classList.remove("playing"); btn.textContent = "🎤"; fetch(HELPER + "/gate", { method: "POST", body: '{"locked":false}', keepalive: true }).catch(function () {}); rec = null; }
    micBusy = false;
  }

  function mkBtn(title) {
    var b = document.createElement("button");
    b.className = "t3v-speak"; b.title = title;
    b.style.cssText = "border:0;background:transparent;cursor:pointer;font-size:14px;opacity:.6;padding:2px 4px;";
    b.onmouseenter = function () { b.style.opacity = "1"; };
    b.onmouseleave = function () { b.style.opacity = ".6"; };
    return b;
  }

  var pop = null, loading = false;
  function closePopover(toGear) { if (pop) { pop.remove(); pop = null; document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", esc, true); if (toGear) { var g = document.getElementById("t3v-gear"); if (g) g.focus(); } } }
  function outside(e) { if (pop && !pop.contains(e.target) && !(e.target.closest && e.target.closest("#t3v-gear"))) closePopover(); }
  function esc(e) { if (e.key === "Escape") { var a = document.activeElement; closePopover(!a || a === document.body || pop.contains(a)); } }
  function shut() { closePopover(true); }
  function fillSelect(sel, vals, cur, labels) {
    sel.textContent = "";
    vals.forEach(function (v, i) {
      var o = document.createElement("option");
      o.value = v; o.textContent = labels ? labels[i] : v;
      if (v === cur) o.selected = true;
      sel.appendChild(o);
    });
  }
  var HEAD =
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">' +
    '<b style="font-size:13px">T3 Voice (TTS / STT)</b>' +
    '<button data-close aria-label="Close settings" style="border:0;background:transparent;color:#94a3b8;font-size:15px;cursor:pointer">✕</button></div>';

  async function settingsPopover() {
    if (pop) { if (!loading) closePopover(); return; }
    loading = true;
    pop = document.createElement("div");
    pop.id = "t3v-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", "T3 Voice settings");
    pop.style.cssText = "position:fixed;z-index:99999;bottom:64px;right:16px;width:360px;background:#141820;color:#e5e7eb;border:1px solid #334155;border-radius:12px;padding:14px;font:12px system-ui;box-shadow:0 12px 32px rgba(0,0,0,.6);max-height:82vh;overflow:auto";
    pop.innerHTML = HEAD + '<div style="color:#94a3b8">Loading…</div>';
    document.body.appendChild(pop);
    pop.querySelector("[data-close]").onclick = shut;
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("keydown", esc, true);
    var el = pop;
    await autoprovision();
    loading = false;
    if (pop !== el) return;
    var c = cfg();
    var providers = getProviders();
    var curProv = val("provider", DEFAULTS.provider);
    var curStt = val("sttModel", DEFAULTS.sttModel);
    var sttModels = c.sttModels || ["COMBO-STT-FREE"];

    pop.innerHTML = HEAD +
      '<div style="margin:6px 0"><div style="font-size:11px;color:#94a3b8;margin-bottom:2px">TTS Provider</div>' +
      '<select data-k="provider" style="width:100%;background:#0b0f17;color:#f8fafc;border:1px solid #334155;border-radius:6px;padding:6px"></select></div>' +
      '<div style="margin:6px 0"><div style="font-size:11px;color:#94a3b8;margin-bottom:2px">TTS Model</div>' +
      '<select data-k="model" style="width:100%;background:#0b0f17;color:#f8fafc;border:1px solid #334155;border-radius:6px;padding:6px"></select></div>' +
      '<div style="margin:6px 0"><div style="font-size:11px;color:#94a3b8;margin-bottom:2px">TTS Voice <span data-vnote style="opacity:.7"></span></div>' +
      '<div style="display:flex;gap:6px"><select data-k="voice" style="flex:1;background:#0b0f17;color:#f8fafc;border:1px solid #334155;border-radius:6px;padding:6px"></select>' +
      '<button data-sample style="background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:6px;padding:0 10px;cursor:pointer;white-space:nowrap">🔊 Voice Sample</button></div></div>' +
      '<div style="margin:8px 0"><div style="font-size:11px;color:#94a3b8;margin-bottom:2px">STT Model (OmniRoute)</div>' +
      '<select data-k="sttModel" style="width:100%;background:#0b0f17;color:#f8fafc;border:1px solid #334155;border-radius:6px;padding:6px"></select></div>' +
      '<div data-status style="min-height:16px;font-size:11px;color:#94a3b8;margin:6px 0"></div>' +
      '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">' +
      '<button data-apply style="background:#2563eb;border:0;color:#fff;padding:6px 14px;border-radius:6px;font-weight:600;cursor:pointer">Apply</button></div>';

    var selProv = pop.querySelector('[data-k="provider"]');
    var selModel = pop.querySelector('[data-k="model"]');
    var selVoice = pop.querySelector('[data-k="voice"]');
    var selStt = pop.querySelector('[data-k="sttModel"]');
    var vNote = pop.querySelector("[data-vnote]");
    var statusEl = pop.querySelector("[data-status]");
    var sampleBtn = pop.querySelector("[data-sample]");
    var applyBtn = pop.querySelector("[data-apply]");

    function populateForProvider(pid, keepSelected) {
      var info = providerInfo(pid);
      var curM = keepSelected ? val("model", info.models[0]) : info.models[0];
      if (info.models.indexOf(curM) === -1) curM = info.models[0];
      fillSelect(selModel, info.models, curM);
      var curV = keepSelected ? val("voice", info.voices[0]) : info.voices[0];
      if (info.voices.indexOf(curV) === -1) curV = info.voices[0];
      fillSelect(selVoice, info.voices, curV);
      vNote.textContent = NOTES[pid] || "(Gemini ADC voices)";
      if (info.local && !localUp(pid)) {
        statusEl.style.color = "#fbbf24";
        statusEl.textContent = info.name + " is stopped — click Apply to launch headless.";
      } else {
        statusEl.style.color = "#94a3b8";
        statusEl.textContent = info.local ? info.name + " active on :" + info.port : "Gemini TTS ready via ADC (0 VRAM)";
      }
    }

    fillSelect(selProv, providers.map(function (p) { return p.id; }), curProv, providers.map(function (p) { return p.label; }));
    fillSelect(selStt, sttModels, curStt);
    populateForProvider(curProv, true);
    var ae = document.activeElement; if (!ae || ae === document.body || ae.id === "t3v-gear" || pop.contains(ae)) selProv.focus();
    selProv.onchange = function () { populateForProvider(selProv.value, false); };

    sampleBtn.onclick = async function () {
      var pid = selProv.value, mod = selModel.value, vox = selVoice.value;
      if (providerInfo(pid).local && !localUp(pid)) {
        statusEl.style.color = "#fbbf24";
        statusEl.textContent = "Click Apply first to start " + providerInfo(pid).name + " in VRAM.";
        return;
      }
      sampleBtn.disabled = true;
      sampleBtn.textContent = "…";
      statusEl.style.color = "#38bdf8";
      statusEl.textContent = "Synthesizing sample (" + vox + ")…";
      var ok = await speak("Hello, this is a voice sample using " + vox.replace(/_/g, " ") + ".", null, {
        provider: pid,
        model: mod,
        voice: vox,
        onError: function (msg) {
          statusEl.style.color = "#f87171";
          statusEl.textContent = msg;
        },
      });
      sampleBtn.disabled = false;
      sampleBtn.textContent = "🔊 Voice Sample";
      if (ok) {
        statusEl.style.color = "#4ade80";
        statusEl.textContent = "Playing sample (" + vox + ")";
      }
    };

    applyBtn.onclick = async function () {
      var pid = selProv.value, mod = selModel.value, vox = selVoice.value, stt = selStt.value;
      applyBtn.disabled = true;
      applyBtn.textContent = "Applying…";
      statusEl.style.color = "#38bdf8";
      statusEl.textContent = providerInfo(pid).local ? "Launching " + providerInfo(pid).name + " headless…" : "Applying Gemini TTS…";
      try {
        var r = await fetch(HELPER + "/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider: pid, model: mod, voice: vox, sttModel: stt }),
        });
        var d = await r.json();
        if (d.running) { var rc = cfg(); rc.running = d.running; setCfg(rc); }
        if (!r.ok || !d.ok) throw new Error(d.error || "Apply failed");
        var nc = cfg();
        nc.provider = pid; nc.model = mod; nc.voice = vox; nc.sttModel = stt;
        nc.running = d.running || {};
        nc.v10 = 1;
        setCfg(nc);
        statusEl.style.color = "#4ade80";
        statusEl.textContent = d.message || "Applied ✓";
      } catch (e) {
        statusEl.style.color = "#f87171";
        statusEl.textContent = "Apply failed: " + e.message;
      }
      applyBtn.disabled = false;
      applyBtn.textContent = "Apply";
    };

    pop.querySelector("[data-close]").onclick = shut;
  }

  function addButtons() {
    document.querySelectorAll('[data-message-role="assistant"]').forEach(function (row) {
      if (row.querySelector(".t3v-wrap")) return;
      var wrap = document.createElement("div");
      wrap.className = "t3v-wrap";
      wrap.style.cssText = "display:flex;gap:2px;align-items:center;margin:2px 0;";
      var sb = mkBtn("Read aloud"); sb.textContent = "🔊";
      sb.onclick = function () {
        var txt = row.getAttribute("data-t3v-text");
        if (!txt) { txt = stripMd(row.innerText || ""); row.setAttribute("data-t3v-text", txt); }
        speak(txt, sb);
      };
      var mb = mkBtn("Dictate"); mb.textContent = "🎤";
      mb.onclick = function () { toggleMic(mb, document.querySelector("[contenteditable=true]")); };
      wrap.appendChild(sb); wrap.appendChild(mb);
      row.insertBefore(wrap, row.firstChild);
    });
  }

  function addDock() {
    if (document.getElementById("t3v-dock")) return;
    var dock = document.createElement("div");
    dock.id = "t3v-dock";
    dock.style.cssText = "position:fixed;bottom:12px;right:12px;z-index:99998;display:flex;gap:6px";
    var mic = mkBtn("Dictate"); mic.textContent = "🎤";
    mic.onclick = function () { toggleMic(mic, document.querySelector("[contenteditable=true]")); };
    var gear = mkBtn("T3 Voice settings"); gear.textContent = "⚙"; gear.id = "t3v-gear";
    gear.onclick = function () { settingsPopover(); };
    var auto = mkBtn("Auto TTS (speaks new replies)");
    var setAutoVisual = function () { auto.textContent = val("autoTTS", false) ? "\uD83D\uDDE3\u2713" : "\uD83D\uDDE3"; auto.style.opacity = val("autoTTS", false) ? "1" : ".6"; };
    auto.onclick = function () { var nc = cfg(); nc.autoTTS = !nc.autoTTS; setCfg(nc); if (!nc.autoTTS) stopAudio(); setAutoVisual(); };
    setAutoVisual();
    dock.appendChild(mic); dock.appendChild(auto); dock.appendChild(gear);
    document.body.appendChild(dock);
  }

  function cacheTexts() {
    document.querySelectorAll('[data-message-role="assistant"]').forEach(function (row) {
      if (!row.getAttribute("data-t3v-text")) row.setAttribute("data-t3v-text", stripMd(row.innerText || ""));
    });
  }

  var autoTimer = null, autoRow = null;
  function considerAutoSpeak() {
    if (!val("autoTTS", false) || document.hidden || !document.hasFocus()) return;
    var rows = document.querySelectorAll('[data-message-role="assistant"]');
    var last = rows[rows.length - 1];
    if (!last || last.hasAttribute("data-t3v-autodone")) { if (autoTimer) clearTimeout(autoTimer); return; }
    autoRow = last;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      if (!autoRow || autoRow.hasAttribute("data-t3v-autodone") || !autoRow.isConnected || !val("autoTTS", false) || document.hidden || !document.hasFocus()) return;
      autoRow.setAttribute("data-t3v-autodone", "1");
      var t = autoRow.getAttribute("data-t3v-text") || stripMd(autoRow.innerText || "");
      if (t) speak(t, null);
    }, 1500);
  }
  ["focus", "visibilitychange"].forEach(function (ev) { window.addEventListener(ev, considerAutoSpeak); });

  var mo = new MutationObserver(function () { addButtons(); cacheTexts(); addDock(); considerAutoSpeak(); });
  function start() {
    autoprovision().then(function () { addButtons(); cacheTexts(); addDock(); });
    document.querySelectorAll('[data-message-role="assistant"]').forEach(function (r) { r.setAttribute("data-t3v-autodone", "1"); });
    mo.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
