"use strict";

const express = require("express");
const multer = require("multer");

const { buildInlineHtml } = require("../htmlBuilder");
const { renderJpg, renderMp4, analyzePage } = require("../converter");
const { requireAuthJson } = require("../middleware/requireAuth");
const { rateLimit } = require("../middleware/rateLimit");
const { Semaphore, semaphoreMiddleware } = require("../middleware/semaphore");
const { saveConversion } = require("../db");

const router = express.Router();

// Per-IP convert throttle: default 30 / min. Friendly limit; legit users won't hit it.
const convertThrottle = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_CONVERT_MAX) || 30,
  message: "Too many conversion requests, please slow down.",
});
// Concurrency cap for the actual render path: at most N Chromium instances
// running at once. The default suits a 2 vCPU / 1 GB box; bump on bigger hosts.
const RENDER_CONCURRENCY = Math.max(1, Number(process.env.RENDER_CONCURRENCY) || 2);
const renderSem = new Semaphore(RENDER_CONCURRENCY);
const renderGate = semaphoreMiddleware(renderSem);

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

function clampDuration(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(60, Math.round(n)));
}
function clampDim(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  let v = Math.max(64, Math.min(3840, Math.round(n)));
  if (v % 2) v += 1;
  return v;
}
function clampFps(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 30;
  return Math.max(10, Math.min(60, Math.round(n)));
}

function conversionDto(row) {
  return {
    id: row.id,
    format: row.format,
    width: row.width,
    height: row.height,
    durationSec: row.durationSec,
    fps: row.fps,
    source: row.source,
    fileSize: row.fileSize,
    createdAt: row.createdAt,
    fileUrl: `/api/history/${row.id}/file`,
    downloadUrl: `/api/history/${row.id}/file?download=1`,
    previewUrl: `/preview/${row.id}`,
  };
}

// Resolve final dimensions + duration. If user passed values, use them.
// Otherwise inspect the page and use the detected values.
async function resolveSize(fullHtml, body, { needDuration }) {
  let width = clampDim(body.width);
  let height = clampDim(body.height);
  let durationSec = needDuration ? clampDuration(body.durationSec) : null;
  let detected = null;

  const needAnalyze =
    width == null ||
    height == null ||
    (needDuration && durationSec == null);

  if (needAnalyze) {
    detected = await analyzePage(fullHtml);
    if (width == null) width = detected.width;
    if (height == null) height = detected.height;
    if (needDuration && durationSec == null) durationSec = detected.durationSec;
  }

  return { width, height, durationSec, detected };
}

// Per-request cancellation context. The renderer assigns ctx.abort to a
// teardown function as soon as it has a browser/ffmpeg handle. When the
// client disconnects before the response is sent, res.on('close') fires
// with res.writableEnded === false; that's our cue to kill Chromium/ffmpeg.
//
// Note: we deliberately don't listen on req.on('close'), because that fires
// as soon as the request body finishes streaming in (immediately after
// express.json consumes it), which would treat every request as cancelled.
function makeAbortCtx(req, res) {
  const ctx = { aborted: false, abort: null };
  res.on("close", () => {
    if (res.writableEnded) return; // normal completion
    ctx.aborted = true;
    if (typeof ctx.abort === "function") {
      try { ctx.abort(); } catch (_) {}
    }
  });
  return ctx;
}
function isAbort(err, ctx) {
  return Boolean((err && err.aborted) || (ctx && ctx.aborted));
}

// Map Puppeteer's TimeoutError into a clear user-facing message instead of
// the raw "Navigation timeout of 30000 ms exceeded" string.
function friendlyErrorMessage(err) {
  if (!err) return "render failed";
  const msg = err.message || String(err);
  if (/Navigation timeout/i.test(msg) || /TimeoutError/i.test(err.name || "")) {
    return "The page took too long to render. Try smaller dimensions or simpler HTML.";
  }
  if (/Protocol error.*Target closed/i.test(msg)) {
    return "The browser closed unexpectedly. Please try again.";
  }
  return msg;
}

router.use(requireAuthJson);
router.use(convertThrottle);

// Returns suggested dimensions + duration for the given HTML/CSS/JS.
router.post("/analyze", renderGate, async (req, res) => {
  try {
    const { html = "", css = "", js = "" } = req.body || {};
    if (!html.trim()) return res.status(400).json({ error: "html is required" });
    const result = await analyzePage(buildInlineHtml({ html, css, js }));
    res.json(result);
  } catch (err) {
    console.error("[analyze]", err);
    res.status(500).json({ error: err.message || "analyze failed" });
  }
});

router.post("/jpg", renderGate, async (req, res) => {
  const ctx = makeAbortCtx(req, res);
  try {
    const { html = "", css = "", js = "", fullPage } = req.body || {};
    if (!html.trim()) return res.status(400).json({ error: "html is required" });
    const fullHtml = buildInlineHtml({ html, css, js });

    const { width, height } = await resolveSize(fullHtml, req.body, { needDuration: false });
    const buf = await renderJpg(fullHtml, { width, height, fullPage: !!fullPage, abortCtx: ctx });
    if (ctx.aborted) return;

    const row = saveConversion({
      user_id: req.user.id,
      format: "jpg",
      width,
      height,
      durationSec: null,
      fps: null,
      source: "paste",
      buffer: buf,
    });
    res.status(201).json(conversionDto(row));
  } catch (err) {
    if (isAbort(err, ctx)) return;
    console.error("[convert/jpg]", err);
    if (!res.writableEnded) res.status(500).json({ error: friendlyErrorMessage(err) });
  }
});

router.post("/mp4", renderGate, async (req, res) => {
  const ctx = makeAbortCtx(req, res);
  try {
    const { html = "", css = "", js = "", fps } = req.body || {};
    if (!html.trim()) return res.status(400).json({ error: "html is required" });
    const fullHtml = buildInlineHtml({ html, css, js });

    const { width, height, durationSec } = await resolveSize(fullHtml, req.body, { needDuration: true });
    const f = clampFps(fps);
    const buf = await renderMp4(fullHtml, { durationSec, width, height, fps: f, abortCtx: ctx });
    if (ctx.aborted) return;

    const row = saveConversion({
      user_id: req.user.id,
      format: "mp4",
      width,
      height,
      durationSec,
      fps: f,
      source: "paste",
      buffer: buf,
    });
    res.status(201).json(conversionDto(row));
  } catch (err) {
    if (isAbort(err, ctx)) return;
    console.error("[convert/mp4]", err);
    if (!res.writableEnded) res.status(500).json({ error: friendlyErrorMessage(err) });
  }
});

router.post("/upload-jpg", renderGate, upload.single("file"), async (req, res) => {
  const ctx = makeAbortCtx(req, res);
  try {
    if (!req.file) return res.status(400).json({ error: "file is required" });
    const fullHtml = req.file.buffer.toString("utf8");
    const { width, height } = await resolveSize(fullHtml, req.body, { needDuration: false });
    const buf = await renderJpg(fullHtml, {
      width,
      height,
      fullPage: req.body.fullPage === "true",
      abortCtx: ctx,
    });
    if (ctx.aborted) return;
    const row = saveConversion({
      user_id: req.user.id,
      format: "jpg",
      width,
      height,
      durationSec: null,
      fps: null,
      source: "upload",
      buffer: buf,
    });
    res.status(201).json(conversionDto(row));
  } catch (err) {
    if (isAbort(err, ctx)) return;
    console.error("[convert/upload-jpg]", err);
    if (!res.writableEnded) res.status(500).json({ error: friendlyErrorMessage(err) });
  }
});

router.post("/upload-mp4", renderGate, upload.single("file"), async (req, res) => {
  const ctx = makeAbortCtx(req, res);
  try {
    if (!req.file) return res.status(400).json({ error: "file is required" });
    const fullHtml = req.file.buffer.toString("utf8");
    const { width, height, durationSec } = await resolveSize(fullHtml, req.body, { needDuration: true });
    const f = clampFps(req.body.fps);
    const buf = await renderMp4(fullHtml, { durationSec, width, height, fps: f, abortCtx: ctx });
    if (ctx.aborted) return;
    const row = saveConversion({
      user_id: req.user.id,
      format: "mp4",
      width,
      height,
      durationSec,
      fps: f,
      source: "upload",
      buffer: buf,
    });
    res.status(201).json(conversionDto(row));
  } catch (err) {
    if (isAbort(err, ctx)) return;
    console.error("[convert/upload-mp4]", err);
    if (!res.writableEnded) res.status(500).json({ error: friendlyErrorMessage(err) });
  }
});

module.exports = router;
