"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const state = {
  view: "new",
  source: "paste",
  format: "jpg",
  lang: "html",
  code: { html: "", css: "", js: "" },
  historyFilter: "all",
  generating: false,
};

let currentAbort = null;
let elapsedTimer = null;
let elapsedStart = 0;
let waitMessageTimer = null;

// Reassuring status messages shown during a long-running generation. We pick
// the highest-indexed entry whose `at` we've passed and update the status
// line when it changes. Times are seconds since Generate was clicked.
const WAIT_MESSAGES = [
  { at: 0,   text: "Generating… free-tier renders can take a few minutes. Stop is available any time." },
  { at: 20,  text: "Still working — Render's free 0.1-CPU tier is slow but the render is in progress." },
  { at: 60,  text: "Past a minute — complex pages take longer. Hang tight, we're not stuck." },
  { at: 120, text: "Two minutes in — almost there for short clips." },
  { at: 180, text: "Three minutes — longer videos legitimately need this much time on free tier." },
  { at: 240, text: "Four minutes in — still rendering. Stop and try a shorter clip if you'd rather." },
  { at: 300, text: "Five minutes — long video, slow CPU. Almost there." },
];

const placeholders = {
  html: "<div class=ball></div>",
  css: ".ball{width:80px;height:80px;border-radius:50%;background:#6366f1;animation:m 3s linear forwards}\n@keyframes m{to{transform:translateX(400px)}}",
  js: "// optional",
};

// ─── Toast ──────────────────────────────────────────────────
let toastTimer;
function toast(msg, kind = "") {
  const el = $("#toast");
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => (el.hidden = true), 240);
  }, 2400);
}

// ─── Views & toggles ────────────────────────────────────────
function setView(view) {
  state.view = view;
  $$(".ptab").forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  $("#view-new").hidden = view !== "new";
  $("#view-history").hidden = view !== "history";
  if (view === "history") loadHistory();
}

function setSource(src) {
  state.source = src;
  $$('.seg[data-source]').forEach((b) => {
    const on = b.dataset.source === src;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", String(on));
  });
  $("#srcPaste").disabled = src !== "paste";
  $("#srcUpload").disabled = src !== "upload";
  // Any previously-shown summary is for the OTHER source now; hide it until
  // the user runs a new generation.
  hidePreview();
}

// Hide the last-generated summary card. It reappears the moment a new
// conversion completes (showSummary unhides it).
function hidePreview() {
  const card = $("#previewCard");
  if (card) card.hidden = true;
}

function setFormat(fmt) {
  state.format = fmt;
  document.body.classList.toggle("mode-mp4", fmt === "mp4");
  $$('.seg[data-format]').forEach((b) => {
    const on = b.dataset.format === fmt;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", String(on));
  });
}

// ─── Size presets (Reel/Square/Wide/Auto) ──────────────────
// Mirror the server's even-clamp by snapping to the nearest even px.
const SIZE_PRESETS = {
  auto:   { width: "", height: "" },
  reel:   { width: 540,  height: 960 },   // 9:16 (Reel / Short / TikTok)
  square: { width: 720,  height: 720 },   // 1:1
  wide:   { width: 960,  height: 540 },   // 16:9
};
function applyPreset(name) {
  const p = SIZE_PRESETS[name];
  if (!p) return;
  $("#width").value = p.width;
  $("#height").value = p.height;
  $$(".chip").forEach((c) => c.classList.toggle("active", c.dataset.preset === name));
}

// ─── Editor (HTML / CSS / JS sub-tabs) ──────────────────────
function snapshotEditor() {
  state.code[state.lang] = $("#editor").value;
}
function setLang(l) {
  snapshotEditor();
  state.lang = l;
  $("#editor").value = state.code[l];
  $("#editor").placeholder = placeholders[l] || "";
  $("#editorHint").textContent = l;
  $$(".etab").forEach((b) => {
    const on = b.dataset.lang === l;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
}

// ─── Helpers ────────────────────────────────────────────────
function readNumOrNull(sel) {
  const raw = $(sel).value.trim();
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
function setStatus(msg, kind = "") {
  const el = $("#status");
  el.textContent = msg;
  el.className = `status ${kind}`;
}
function bytesToHuman(n) {
  if (!Number.isFinite(n)) return "—";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}
function fmtDate(s) {
  if (!s) return "";
  const d = new Date(s.replace(" ", "T") + "Z");
  if (isNaN(d)) return s;
  return d.toLocaleString();
}

// ─── Auto-detect ────────────────────────────────────────────
async function detectFromCode(silent = false) {
  if (state.source === "upload") {
    if (!silent) toast("Auto-detect only works with pasted code.", "");
    return;
  }
  snapshotEditor();
  if (!state.code.html.trim()) {
    if (!silent) toast("Add some HTML first.", "bad");
    return;
  }
  $("#detectBtn").disabled = true;
  try {
    const d = await window.HF.apiJson("/api/convert/analyze", {
      method: "POST",
      body: JSON.stringify(state.code),
    });
    $("#width").placeholder = `auto · ${d.width}`;
    $("#height").placeholder = `auto · ${d.height}`;
    $("#duration").placeholder = d.detectedAnimation
      ? `auto · ${d.durationSec}`
      : `auto · ${d.durationSec} (no anim)`;
    if (!silent) toast(`Detected ${d.width}×${d.height}${d.detectedAnimation ? `, ${d.durationSec}s` : ""}`, "good");
  } catch (err) {
    if (err.status === 401) return (window.location.href = "/login.html");
    if (!silent) toast(err.message || "Detection failed", "bad");
  } finally {
    $("#detectBtn").disabled = false;
  }
}

// ─── Generating-state lockdown ──────────────────────────────
function setGenerating(on) {
  state.generating = on;
  document.body.classList.toggle("is-generating", on);
  // Both buttons are always visible; their `disabled` state swaps.
  const go = $("#go");
  const stop = $("#stopBtn");
  go.disabled = on;
  go.setAttribute("aria-disabled", String(on));
  stop.disabled = !on;
  stop.setAttribute("aria-disabled", String(!on));
  if (on) {
    elapsedStart = Date.now();
    $("#elapsed").textContent = "0.0 s";
    elapsedTimer = setInterval(() => {
      const s = (Date.now() - elapsedStart) / 1000;
      $("#elapsed").textContent = `${s.toFixed(1)} s`;
    }, 100);
    startWaitMessages();
  } else {
    if (elapsedTimer) clearInterval(elapsedTimer);
    elapsedTimer = null;
    $("#elapsed").textContent = "";
    stopWaitMessages();
  }
}

function startWaitMessages() {
  // Show the first message immediately.
  let currentIdx = 0;
  setStatus(WAIT_MESSAGES[0].text, "busy");
  // Then check every 2 s; bump the message when we pass a threshold.
  waitMessageTimer = setInterval(() => {
    const elapsedSec = (Date.now() - elapsedStart) / 1000;
    let nextIdx = currentIdx;
    for (let k = WAIT_MESSAGES.length - 1; k >= 0; k--) {
      if (WAIT_MESSAGES[k].at <= elapsedSec) { nextIdx = k; break; }
    }
    if (nextIdx > currentIdx) {
      currentIdx = nextIdx;
      setStatus(WAIT_MESSAGES[currentIdx].text, "busy");
    }
  }, 2000);
}

function stopWaitMessages() {
  if (waitMessageTimer) clearInterval(waitMessageTimer);
  waitMessageTimer = null;
}

function stopGeneration() {
  if (currentAbort) {
    stopWaitMessages();           // stop the staged messages first
    setStatus("Stopping…", "busy");
    currentAbort.abort();
  }
}

// ─── Conversion ─────────────────────────────────────────────
async function doConvert() {
  if (state.generating) return;
  setStatus("");
  // Hide the previous result immediately. showSummary will unhide it once
  // the new generation finishes; on failure / cancel it stays hidden.
  hidePreview();
  snapshotEditor();
  if (state.source === "paste" && !state.code.html.trim()) {
    setStatus("Add some HTML in the editor first.", "bad");
    return;
  }
  if (state.source === "upload" && !$("#file").files[0]) {
    setStatus("Please choose an .html file first.", "bad");
    return;
  }

  currentAbort = new AbortController();
  setGenerating(true);  // also starts the staged wait messages

  try {
    const data = await postConversion(currentAbort.signal);
    showSummary(data);
    setStatus("Ready. Open the preview or download below.", "good");
    updateHistoryBadge(+1);
  } catch (err) {
    if (err.status === 401) {
      window.location.href = "/login.html";
      return;
    }
    if (err.name === "AbortError" || (err.message || "").toLowerCase().includes("abort")) {
      setStatus("Stopped.", "");
    } else {
      setStatus(err.message || "Conversion failed", "bad");
    }
  } finally {
    currentAbort = null;
    setGenerating(false);
  }
}

async function postConversion(signal) {
  const isMp4 = state.format === "mp4";
  if (state.source === "paste") {
    const body = { ...state.code };
    const w = readNumOrNull("#width");
    const h = readNumOrNull("#height");
    if (w != null) body.width = w;
    if (h != null) body.height = h;
    if (isMp4) {
      const d = readNumOrNull("#duration");
      if (d != null) body.durationSec = d;
      body.fps = readNumOrNull("#fps") ?? 30;
    }
    return window.HF.apiJson(isMp4 ? "/api/convert/mp4" : "/api/convert/jpg", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    });
  }
  const fd = new FormData();
  fd.append("file", $("#file").files[0]);
  const w = readNumOrNull("#width");
  const h = readNumOrNull("#height");
  if (w != null) fd.append("width", String(w));
  if (h != null) fd.append("height", String(h));
  if (isMp4) {
    const d = readNumOrNull("#duration");
    if (d != null) fd.append("durationSec", String(d));
    fd.append("fps", String(readNumOrNull("#fps") ?? 30));
  }
  return window.HF.apiJson(isMp4 ? "/api/convert/upload-mp4" : "/api/convert/upload-jpg", {
    method: "POST",
    body: fd,
    signal,
  });
}

function showSummary(c) {
  const card = $("#previewCard");
  const meta = $("#summaryMeta");
  meta.innerHTML = "";
  const items = [
    ["Format", c.format.toUpperCase()],
    ["Dimensions", `${c.width} × ${c.height} px`],
    c.format === "mp4" ? ["Duration", `${c.durationSec}s @ ${c.fps} fps`] : null,
    ["File size", bytesToHuman(c.fileSize)],
    ["Source", c.source === "upload" ? "Uploaded file" : "Pasted code"],
    ["Saved", fmtDate(c.createdAt)],
  ].filter(Boolean);
  for (const [k, v] of items) {
    const kv = document.createElement("div");
    kv.className = "kv";
    const ke = document.createElement("div"); ke.className = "k"; ke.textContent = k;
    const ve = document.createElement("div"); ve.className = "v"; ve.textContent = v;
    kv.append(ke, ve);
    meta.appendChild(kv);
  }
  // Link directly to the file (not /preview/:id). On mobile the OS opens
  // the MP4 in its native fullscreen player — no "screen inside a screen".
  // On desktop the browser shows the file alone in a new tab.
  $("#openPreview").href = c.fileUrl;
  $("#downloadBtn").href = c.downloadUrl;
  card.hidden = false;
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ─── History ────────────────────────────────────────────────
let historyCache = [];

async function loadHistory() {
  const grid = $("#historyGrid");
  const empty = $("#historyEmpty");
  grid.innerHTML = "<p class='muted'>Loading…</p>";
  empty.hidden = true;
  try {
    const { conversions } = await window.HF.apiJson("/api/history");
    historyCache = conversions;
    updateHistoryCounts();
    renderHistory(filteredHistory());
    setHistoryBadge(conversions.length);
  } catch (err) {
    if (err.status === 401) return (window.location.href = "/login.html");
    grid.innerHTML = `<p class='muted'>Couldn't load history: ${err.message}</p>`;
  }
}

function filteredHistory() {
  if (state.historyFilter === "all") return historyCache;
  return historyCache.filter((c) => c.format === state.historyFilter);
}

function updateHistoryCounts() {
  const all = historyCache.length;
  const jpg = historyCache.filter((c) => c.format === "jpg").length;
  const mp4 = historyCache.filter((c) => c.format === "mp4").length;
  const setCount = (k, v) => {
    const el = document.querySelector(`[data-count="${k}"]`);
    if (el) el.textContent = v;
  };
  setCount("all", all);
  setCount("jpg", jpg);
  setCount("mp4", mp4);
}

function setHistoryFilter(f) {
  state.historyFilter = f;
  $$('.seg[data-filter]').forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", String(on));
  });
  renderHistory(filteredHistory());
}

function renderHistory(items) {
  const grid = $("#historyGrid");
  const empty = $("#historyEmpty");
  grid.innerHTML = "";
  if (!items.length) { empty.hidden = false; return; }
  empty.hidden = true;
  for (const c of items) grid.appendChild(historyCard(c));
}

function historyCard(c) {
  const el = document.createElement("article");
  el.className = "history-card";

  const link = document.createElement("a");
  link.className = "h-thumb-link";
  // Link to the raw file so phones open the MP4 in their native fullscreen
  // player instead of the embedded preview page.
  link.href = c.fileUrl;
  link.target = "_blank";
  link.rel = "noopener";
  link.setAttribute("aria-label", `Open ${c.format.toUpperCase()} in new tab`);

  const thumb = document.createElement("div");
  thumb.className = "h-thumb";
  if (c.format === "mp4") {
    const v = document.createElement("video");
    v.src = c.fileUrl; v.muted = true; v.playsInline = true; v.preload = "metadata";
    thumb.appendChild(v);
  } else {
    const img = document.createElement("img");
    img.src = c.fileUrl; img.alt = ""; img.loading = "lazy";
    thumb.appendChild(img);
  }
  link.appendChild(thumb);

  const del = document.createElement("button");
  del.className = "h-delete";
  del.type = "button";
  del.title = "Delete";
  del.setAttribute("aria-label", "Delete this conversion");
  del.innerHTML = '<span class="ico ico-trash" aria-hidden="true"></span>';
  del.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    deleteConversion(c);
  });

  const meta = document.createElement("div");
  meta.className = "h-meta";
  const row = document.createElement("div");
  row.className = "h-row";
  const tag = document.createElement("span");
  tag.className = `h-tag fmt-${c.format}`;
  tag.textContent = c.format;
  const dim = document.createElement("span");
  dim.className = "h-dim";
  dim.textContent = c.format === "mp4"
    ? `${c.width}×${c.height} • ${c.durationSec}s`
    : `${c.width}×${c.height} • ${bytesToHuman(c.fileSize)}`;
  row.append(tag, dim);
  const date = document.createElement("div");
  date.className = "h-date";
  date.textContent = fmtDate(c.createdAt);
  meta.append(row, date);

  el.append(link, del, meta);
  return el;
}

async function deleteConversion(c) {
  if (!confirm("Delete this conversion? This cannot be undone.")) return;
  try {
    await window.HF.apiJson(`/api/history/${c.id}`, { method: "DELETE" });
    historyCache = historyCache.filter((x) => x.id !== c.id);
    updateHistoryCounts();
    renderHistory(filteredHistory());
    setHistoryBadge(historyCache.length);
    toast("Deleted", "good");
  } catch (err) {
    toast(err.message || "Delete failed", "bad");
  }
}

function setHistoryBadge(n) {
  const b = $("#historyCount");
  if (n > 0) { b.textContent = String(n); b.hidden = false; }
  else { b.hidden = true; }
}
function updateHistoryBadge(delta) {
  const b = $("#historyCount");
  const cur = Number(b.textContent || 0) + delta;
  setHistoryBadge(cur);
}

// ─── Dropzone ───────────────────────────────────────────────
function wireDropzone() {
  const dz = $("#dropzone");
  const input = $("#file");
  ["dragenter", "dragover"].forEach((ev) =>
    dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("dragover"); })
  );
  ["dragleave", "drop"].forEach((ev) =>
    dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("dragover"); })
  );
  dz.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    const dt = new DataTransfer(); dt.items.add(f);
    input.files = dt.files;
    onFileChange();
  });
  input.addEventListener("change", onFileChange);
}
function onFileChange() {
  const f = $("#file").files[0];
  $("#dzFileName").textContent = f ? f.name : "Choose an .html file";
  // The user has picked a different file — the previous summary card is for
  // the old upload and is now stale. Hide it; a new one will appear after
  // Generate completes.
  hidePreview();
}

// ─── Auth bar ───────────────────────────────────────────────
async function loadMe() {
  try {
    const d = await window.HF.apiJson("/api/auth/me");
    const u = d.user;
    const display = u.username || u.email || u.mobile || `user #${u.id}`;
    $("#who").textContent = display.startsWith("@") || u.username == null
      ? display
      : `@${display}`;
  } catch (err) {
    if (err.status === 401) window.location.href = "/login.html";
  }
}
async function logout() {
  try { await window.HF.apiJson("/api/auth/logout", { method: "POST" }); } catch (_) {}
  // Land on the public marketing page after sign-out (not the login form).
  window.location.href = "/";
}

// ─── Wire everything ────────────────────────────────────────
function wire() {
  $$(".ptab").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $$('.seg[data-source]').forEach((b) => b.addEventListener("click", () => setSource(b.dataset.source)));
  $$('.seg[data-format]').forEach((b) => b.addEventListener("click", () => setFormat(b.dataset.format)));
  $$('.etab[data-lang]').forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
  $$('.seg[data-filter]').forEach((b) => b.addEventListener("click", () => setHistoryFilter(b.dataset.filter)));
  $$('.chip[data-preset]').forEach((b) => b.addEventListener("click", () => applyPreset(b.dataset.preset)));

  $("#go").addEventListener("click", doConvert);
  $("#stopBtn").addEventListener("click", stopGeneration);
  $("#detectBtn").addEventListener("click", () => detectFromCode(false));
  $("#logout").addEventListener("click", logout);
  $("#refreshHistory").addEventListener("click", loadHistory);

  // Keep state in sync while user types
  $("#editor").addEventListener("input", () => { state.code[state.lang] = $("#editor").value; });

  wireDropzone();
  setSource("paste");
  setFormat("jpg");
  setLang("html");
  setView("new");
  loadMe();
  window.HF.apiJson("/api/history").then(({ conversions }) => {
    historyCache = conversions;
    setHistoryBadge(conversions.length);
    updateHistoryCounts();
  }).catch(() => {});
}

document.addEventListener("DOMContentLoaded", wire);
