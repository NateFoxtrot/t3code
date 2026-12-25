(function () {
  if (window.__T3NotifyLoaded) return;
  window.__T3NotifyLoaded = true;

  const HELPER = "http://127.0.0.1:8477";
  const POLL_MS = 4000;
  let open = false;
  let threads = [];
  let external = [];
  let services = { blitz: false, uss: false, notify: true };
  let activeQuickId = null;
  let activeFullId = null;
  let activeTtsId = null;
  let recog = null;
  let lastSeen = {};
  let unread = 0;

  try {
    lastSeen = JSON.parse(localStorage.getItem("t3notify_seen") || "{}");
  } catch (e) {
    lastSeen = {};
  }

  function saveSeen() {
    try {
      localStorage.setItem("t3notify_seen", JSON.stringify(lastSeen));
    } catch (e) {}
  }

  async function api(path, opts) {
    const res = await fetch(HELPER + path, opts);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  async function pauseMedia() {
    try {
      await api("/media/pause", { method: "POST", body: "{}" });
    } catch (e) {}
  }

  async function resumeMedia() {
    try {
      await api("/media/resume", { method: "POST", body: "{}" });
    } catch (e) {}
  }

  async function sendReply(threadId, text, mode) {
    const clean = (text || "").trim();
    if (!clean) return false;
    await api("/reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadId, text: clean, mode }),
    });
    toast("Reply sent (" + mode + ")");
    activeQuickId = null;
    activeFullId = null;
    activeTtsId = null;
    return true;
  }

  let recogStream = null;
  let recogChunks = [];
  let omniKey = "";

  async function getOmniKey() {
    if (omniKey) return omniKey;
    const res = await fetch(HELPER + "/key");
    if (!res.ok) throw new Error("Helper /key HTTP " + res.status);
    omniKey = (await res.text()).trim();
    return omniKey;
  }

  function stopRecog(shouldResume) {
    if (recog) {
      try {
        recog.onstop = null;
        if (recog.state !== "inactive") recog.stop();
      } catch (e) {}
      recog = null;
    }
    if (recogStream) {
      try {
        recogStream.getTracks().forEach((t) => t.stop());
      } catch (e) {}
      recogStream = null;
    }
    recogChunks = [];
    activeTtsId = null;
    if (shouldResume) resumeMedia();
    render();
  }

  async function startTtsReply(item) {
    if (activeTtsId === item.threadId && recog) {
      try {
        if (recog.state !== "inactive") recog.stop();
      } catch (e) {
        stopRecog(true);
      }
      return;
    }
    stopRecog(false);
    activeQuickId = null;
    activeFullId = null;
    activeTtsId = item.threadId;
    await pauseMedia();
    render();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recogStream = stream;
      recogChunks = [];
      const mr = new MediaRecorder(stream);
      recog = mr;
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recogChunks.push(ev.data);
      };
      mr.onstop = async () => {
        const blob = new Blob(recogChunks, { type: "audio/webm" });
        if (recogStream) {
          recogStream.getTracks().forEach((t) => t.stop());
          recogStream = null;
        }
        recog = null;
        recogChunks = [];
        try {
          toast("Transcribing via COMBO-STT-FREE...");
          const key = await getOmniKey();
          const fd = new FormData();
          fd.append("file", blob, "dictation.webm");
          fd.append("model", "COMBO-STT-FREE");
          const sttRes = await fetch("http://127.0.0.1:20128/v1/audio/transcriptions", {
            method: "POST",
            headers: { Authorization: "Bearer " + key },
            body: fd,
          });
          if (!sttRes.ok) {
            const errTxt = await sttRes.text();
            throw new Error("STT HTTP " + sttRes.status + ": " + errTxt.slice(0, 120));
          }
          const data = await sttRes.json();
          const txt = (data.text || "").trim();
          if (!txt) {
            toast("No speech detected");
          } else {
            await sendReply(item.threadId, txt, "tts");
            open = false;
          }
        } catch (e) {
          toast("STT failed: " + e.message);
        } finally {
          await resumeMedia();
          activeTtsId = null;
          render();
        }
      };
      mr.start();
      toast("Recording... media paused (click Stop & Send)");
    } catch (e) {
      toast("Mic error: " + e.message);
      await resumeMedia();
      activeTtsId = null;
      render();
    }
  }

  const style = document.createElement("style");
  style.textContent = `
    #t3n-root { position: fixed; right: 14px; bottom: 14px; z-index: 99999; font-family: system-ui, -apple-system, sans-serif; color: #e2e8f0; }
    #t3n-pill { display: flex; align-items: center; gap: 7px; background: #0f172a; border: 1px solid #334155; color: #f8fafc; padding: 6px 11px; border-radius: 999px; cursor: pointer; font-size: 12px; font-weight: 600; box-shadow: 0 8px 24px rgba(0,0,0,.45); }
    #t3n-pill:hover { border-color: #38bdf8; }
    .t3n-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .t3n-dot.on { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
    .t3n-dot.off { background: #ef4444; }
    #t3n-badge { background: #0284c7; color: #fff; font-size: 10px; padding: 1px 6px; border-radius: 999px; }
    #t3n-drawer { width: 390px; max-height: 70vh; overflow-y: auto; background: #0b1220; border: 1px solid #334155; border-radius: 12px; margin-bottom: 8px; box-shadow: 0 18px 40px rgba(0,0,0,.6); display: none; }
    #t3n-drawer.open { display: block; }
    #t3n-hdr { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid #1e293b; font-size: 12px; font-weight: 700; }
    .t3n-card { padding: 10px 12px; border-bottom: 1px solid #1e293b; }
    .t3n-meta { display: flex; justify-content: space-between; font-size: 11px; color: #94a3b8; margin-bottom: 3px; }
    .t3n-proj { color: #38bdf8; font-weight: 700; }
    .t3n-title { font-size: 12px; font-weight: 600; color: #f1f5f9; margin-bottom: 3px; }
    .t3n-snip { font-size: 11px; color: #cbd5e1; margin-bottom: 7px; line-height: 1.35; }
    .t3n-btns { display: flex; gap: 6px; flex-wrap: wrap; }
    .t3n-btn { border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 11px; font-weight: 600; padding: 4px 8px; border-radius: 6px; cursor: pointer; }
    .t3n-btn:hover { background: #334155; }
    .t3n-btn.quick { border-color: #0284c7; }
    .t3n-btn.full { border-color: #6366f1; }
    .t3n-btn.tts { border-color: #d97706; }
    .t3n-btn.tts.active { background: #dc2626; border-color: #ef4444; }
    .t3n-inline { display: flex; gap: 6px; margin-top: 7px; }
    .t3n-inline input { flex: 1; background: #0f172a; color: #f8fafc; border: 1px solid #38bdf8; border-radius: 6px; padding: 5px 8px; font-size: 11px; }
    .t3n-fullbox { margin-top: 7px; background: #0f172a; border: 1px solid #6366f1; border-radius: 8px; padding: 8px; }
    .t3n-fullbox textarea { width: 100%; min-height: 68px; box-sizing: border-box; background: #020617; color: #f8fafc; border: 1px solid #334155; border-radius: 6px; padding: 6px; font-size: 11px; resize: vertical; }
    #t3n-toast { position: fixed; right: 14px; bottom: 54px; z-index: 100000; background: #0f172a; border: 1px solid #38bdf8; color: #f8fafc; padding: 6px 10px; border-radius: 8px; font-size: 11px; display: none; }
  `;
  document.head.appendChild(style);

  const root = document.createElement("div");
  root.id = "t3n-root";
  const drawer = document.createElement("div");
  drawer.id = "t3n-drawer";
  const pill = document.createElement("button");
  pill.id = "t3n-pill";
  const toastEl = document.createElement("div");
  toastEl.id = "t3n-toast";
  root.appendChild(drawer);
  root.appendChild(pill);
  document.body.appendChild(root);
  document.body.appendChild(toastEl);

  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.style.display = "none";
    }, 2600);
  }

  pill.onclick = () => {
    open = !open;
    if (open) {
      for (const t of threads) lastSeen[t.threadId] = t.updatedAt;
      saveSeen();
      unread = 0;
    }
    render();
  };

  function el(tag, cls, txt) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function render() {
    drawer.className = open ? "open" : "";
    pill.innerHTML = "";
    pill.appendChild(el("span", "t3n-dot " + (services.blitz ? "on" : "off"))).title = "MSP Blitz backend";
    pill.appendChild(el("span", "t3n-dot " + (services.uss ? "on" : "off"))).title = "USS Suite backend";
    pill.appendChild(el("span", "", "Updates"));
    if (unread > 0) {
      const b = el("span", "", String(unread));
      b.id = "t3n-badge";
      pill.appendChild(b);
    }

    if (!open) return;
    drawer.innerHTML = "";
    const hdr = el("div");
    hdr.id = "t3n-hdr";
    hdr.appendChild(el("span", "", "Active Project Updates"));
    const closeBtn = el("button", "t3n-btn", "Close");
    closeBtn.onclick = () => {
      open = false;
      render();
    };
    hdr.appendChild(closeBtn);
    drawer.appendChild(hdr);

    const all = [...external, ...threads].slice(0, 15);
    if (!all.length) {
      const empty = el("div", "t3n-card", "No active thread updates yet.");
      drawer.appendChild(empty);
      return;
    }

    for (const item of all) {
      const card = el("div", "t3n-card");
      const meta = el("div", "t3n-meta");
      meta.appendChild(el("span", "t3n-proj", item.project || "Project"));
      const ts = item.updatedAt ? String(item.updatedAt).slice(11, 16) : "";
      meta.appendChild(el("span", "", (item.role ? item.role + " · " : "") + ts));
      card.appendChild(meta);
      card.appendChild(el("div", "t3n-title", item.title || "Untitled"));
      if (item.snippet) card.appendChild(el("div", "t3n-snip", item.snippet));

      const btns = el("div", "t3n-btns");
      const bQuick = el("button", "t3n-btn quick", "Quick Reply");
      bQuick.onclick = () => {
        activeFullId = null;
        activeQuickId = activeQuickId === item.threadId ? null : item.threadId;
        render();
      };
      const bFull = el("button", "t3n-btn full", "Full Reply");
      bFull.onclick = () => {
        activeQuickId = null;
        activeFullId = activeFullId === item.threadId ? null : item.threadId;
        render();
      };
      const bTts = el(
        "button",
        "t3n-btn tts" + (activeTtsId === item.threadId ? " active" : ""),
        activeTtsId === item.threadId ? "Stop TTS" : "TTS"
      );
      bTts.onclick = () => startTtsReply(item);
      btns.appendChild(bQuick);
      btns.appendChild(bFull);
      btns.appendChild(bTts);
      card.appendChild(btns);

      if (activeQuickId === item.threadId) {
        const box = el("div", "t3n-inline");
        const inp = document.createElement("input");
        inp.placeholder = "Quick reply (Enter to send)...";
        const send = el("button", "t3n-btn quick", "Send");
        const submit = async () => {
          try {
            if (await sendReply(item.threadId, inp.value, "quick")) render();
          } catch (e) {
            toast("Send failed: " + e.message);
          }
        };
        send.onclick = submit;
        inp.onkeydown = (ev) => {
          if (ev.key === "Enter") submit();
          if (ev.key === "Escape") {
            activeQuickId = null;
            render();
          }
        };
        box.appendChild(inp);
        box.appendChild(send);
        card.appendChild(box);
        setTimeout(() => inp.focus(), 10);
      }

      if (activeFullId === item.threadId) {
        const wrap = el("div", "t3n-fullbox");
        const ta = document.createElement("textarea");
        ta.placeholder = "Write full reply on this screen...";
        const act = el("div", "t3n-btns");
        act.style.marginTop = "6px";
        const send = el("button", "t3n-btn full", "Send Full Reply");
        send.onclick = async () => {
          try {
            if (await sendReply(item.threadId, ta.value, "full")) render();
          } catch (e) {
            toast("Send failed: " + e.message);
          }
        };
        const cancel = el("button", "t3n-btn", "Cancel");
        cancel.onclick = () => {
          activeFullId = null;
          render();
        };
        act.appendChild(send);
        act.appendChild(cancel);
        wrap.appendChild(ta);
        wrap.appendChild(act);
        card.appendChild(wrap);
        setTimeout(() => ta.focus(), 10);
      }

      drawer.appendChild(card);
    }
  }

  async function poll() {
    try {
      const [tData, sData] = await Promise.all([api("/threads"), api("/services/status")]);
      threads = tData.threads || [];
      services = sData || services;
      if (!open) {
        unread = threads.filter((t) => lastSeen[t.threadId] !== t.updatedAt).length;
      }
      render();
    } catch (e) {}
  }

  window.T3Notify = {
    push(item) {
      if (!item || !item.threadId) return;
      external = [item, ...external.filter((x) => x.threadId !== item.threadId)].slice(0, 10);
      unread += 1;
      render();
    },
    open() {
      open = true;
      unread = 0;
      render();
    },
    refresh: poll,
  };

  render();
  poll();
  setInterval(poll, POLL_MS);
})();
