"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { spawn } = require("child_process");
const puppeteer = require("puppeteer");
const ffmpegPath = require("ffmpeg-static");

const DEFAULT_WIDTH = Number(process.env.HTMLFORGE_DEFAULT_WIDTH) || 1280;
const DEFAULT_HEIGHT = Number(process.env.HTMLFORGE_DEFAULT_HEIGHT) || 720;
const DEFAULT_FPS = Number(process.env.HTMLFORGE_DEFAULT_FPS) || 30;
// How long page.setContent is allowed to take. On slow CPUs (Render free's
// 0.1 CPU especially) a complex page can take >30s just to parse + lay out.
// Override via env if needed.
const NAV_TIMEOUT_MS = Number(process.env.PUPPETEER_NAV_TIMEOUT_MS) || 60_000;

async function launchBrowser() {
  return puppeteer.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--autoplay-policy=no-user-gesture-required",
      "--force-device-scale-factor=1",
    ],
  });
}

async function loadHtml(page, fullHtml, { width, height }) {
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.setContent(fullHtml, { waitUntil: "load", timeout: NAV_TIMEOUT_MS });
}

// Inspect the page to suggest sensible width/height/durationSec defaults.
// Loads the HTML in a generous viewport, measures body bounding rect, and
// scans CSS animation + transition timings. Returns clamped, even-snapped values.
async function analyzePage(fullHtml) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    await page.setContent(fullHtml, { waitUntil: "load", timeout: NAV_TIMEOUT_MS });

    const result = await page.evaluate(() => {
      const body = document.body;
      const html = document.documentElement;
      let w = 1280, h = 720;
      if (body) {
        const r = body.getBoundingClientRect();
        const bw = Math.max(Math.ceil(r.width), body.scrollWidth || 0);
        const bh = Math.max(Math.ceil(r.height), body.scrollHeight || 0);
        const sw = Math.max(html.scrollWidth || 0, bw);
        const sh = Math.max(html.scrollHeight || 0, bh);
        w = bw > 32 ? bw : sw;
        h = bh > 32 ? bh : sh;
      }

      let maxMs = 0;
      const all = document.querySelectorAll("*");
      for (const el of all) {
        const cs = getComputedStyle(el);
        const names = (cs.animationName || "").split(",").map((s) => s.trim());
        const durs = (cs.animationDuration || "").split(",").map((s) => parseFloat(s) || 0);
        const delays = (cs.animationDelay || "").split(",").map((s) => parseFloat(s) || 0);
        const iters = (cs.animationIterationCount || "").split(",").map((s) => s.trim());
        for (let i = 0; i < names.length; i++) {
          if (!names[i] || names[i] === "none") continue;
          const c = iters[i] === "infinite" ? 1 : parseFloat(iters[i]) || 1;
          const total = ((delays[i] || 0) + (durs[i] || 0) * c) * 1000;
          if (total > maxMs) maxMs = total;
        }
        const tDurs = (cs.transitionDuration || "").split(",").map((s) => parseFloat(s) || 0);
        const tDelays = (cs.transitionDelay || "").split(",").map((s) => parseFloat(s) || 0);
        for (let i = 0; i < tDurs.length; i++) {
          const total = ((tDelays[i] || 0) + (tDurs[i] || 0)) * 1000;
          if (total > maxMs) maxMs = total;
        }
      }
      if (typeof document.getAnimations === "function") {
        try {
          for (const a of document.getAnimations()) {
            const t = a.effect && a.effect.getTiming && a.effect.getTiming();
            if (!t) continue;
            const dur = t.duration === "auto" ? 0 : Number(t.duration) || 0;
            const delay = Number(t.delay) || 0;
            const iters = t.iterations === Infinity ? 1 : Number(t.iterations) || 1;
            const total = delay + dur * iters;
            if (total > maxMs) maxMs = total;
          }
        } catch (_) {}
      }

      return { width: w, height: h, animMs: maxMs };
    });

    let w = Math.max(64, Math.min(3840, Math.round(result.width || 1280)));
    let h = Math.max(64, Math.min(3840, Math.round(result.height || 720)));
    if (w % 2) w += 1;
    if (h % 2) h += 1;
    const durationSec =
      result.animMs > 0
        ? Math.max(1, Math.min(30, Math.ceil(result.animMs / 1000)))
        : 5;

    return { width: w, height: h, durationSec, detectedAnimation: result.animMs > 0 };
  } finally {
    await browser.close();
  }
}

async function renderJpg(fullHtml, opts = {}) {
  const width = Number(opts.width) || DEFAULT_WIDTH;
  const height = Number(opts.height) || DEFAULT_HEIGHT;
  const quality = Math.max(1, Math.min(100, Number(opts.quality) || 90));
  const ctx = opts.abortCtx || {};

  const browser = await launchBrowser();
  ctx.abort = () => killBrowser(browser);
  try {
    if (ctx.aborted) throw abortErr();
    const page = await browser.newPage();
    await loadHtml(page, fullHtml, { width, height });
    if (ctx.aborted) throw abortErr();
    return await page.screenshot({
      type: "jpeg",
      quality,
      fullPage: Boolean(opts.fullPage),
      omitBackground: false,
    });
  } finally {
    ctx.abort = null;
    await closeBrowser(browser);
  }
}

function abortErr() {
  const e = new Error("aborted");
  e.aborted = true;
  return e;
}

// Graceful close: wait up to 2 s for Chrome to exit, then SIGKILL the process
// tree. Without this, on Windows aborted renders can leave zombie chrome.exe
// processes that pin RAM and block subsequent launches.
async function closeBrowser(browser) {
  if (!browser) return;
  try {
    const closing = browser.close();
    await Promise.race([
      closing,
      new Promise((r) => setTimeout(r, 2000)),
    ]);
  } catch (_) {}
  killBrowser(browser);
}

function killBrowser(browser) {
  if (!browser) return;
  try {
    const proc = typeof browser.process === "function" ? browser.process() : null;
    if (proc && !proc.killed) {
      proc.kill("SIGKILL");
    }
  } catch (_) {}
}

// Frame-by-frame deterministic MP4 capture.
//
// The page's clock is virtualised — Date.now, performance.now, and
// requestAnimationFrame are all driven by our frame loop. CSS animations are
// seeked via animation-play-state:paused + negative animation-delay. Each
// frame is screenshotted as JPEG and piped into ffmpeg for H.264 encoding.
async function renderMp4(fullHtml, opts = {}) {
  let width = Number(opts.width) || DEFAULT_WIDTH;
  let height = Number(opts.height) || DEFAULT_HEIGHT;
  if (width % 2) width += 1;
  if (height % 2) height += 1;
  const fps = Math.max(1, Math.min(60, Number(opts.fps) || DEFAULT_FPS));
  const durationSec = Math.max(1, Math.min(60, Number(opts.durationSec) || 5));
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const ctx = opts.abortCtx || {};

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "htmlforge-"));
  const outFile = path.join(tmpDir, `${crypto.randomUUID()}.mp4`);
  const framePattern = path.join(tmpDir, "frame_%06d.jpg");

  // Live state for abort hook
  let ffmpeg = null;
  const browser = await launchBrowser();
  ctx.abort = () => {
    if (ffmpeg) {
      try { ffmpeg.kill("SIGKILL"); } catch (_) {}
    }
    killBrowser(browser);
  };
  try {
    if (ctx.aborted) throw abortErr();
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });

    // Virtualise time BEFORE any user script runs.
    await page.evaluateOnNewDocument(() => {
      const __hf = { nowMs: 0, rafQueue: [], rafId: 0, timers: [] };
      window.__hf = __hf;

      const origDateNow = Date.now;
      Date.now = () => Math.floor(__hf.nowMs);
      const origPerfNow = performance.now.bind(performance);
      performance.now = () => __hf.nowMs;

      window.requestAnimationFrame = (cb) => {
        const id = ++__hf.rafId;
        __hf.rafQueue.push({ id, cb });
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        __hf.rafQueue = __hf.rafQueue.filter((r) => r.id !== id);
      };

      window.__hfTick = (newMs) => {
        __hf.nowMs = newMs;
        const queue = __hf.rafQueue;
        __hf.rafQueue = [];
        for (const { cb } of queue) {
          try {
            cb(newMs);
          } catch (_) {}
        }
      };

      // Expose originals in case any frame needs them.
      window.__hfOrig = { Date_now: origDateNow, performance_now: origPerfNow };
    });

    await page.setContent(fullHtml, { waitUntil: "load", timeout: NAV_TIMEOUT_MS });

    // Pause CSS animations globally; we seek per-frame via animation-delay.
    await page.addStyleTag({
      content:
        "*, *::before, *::after { animation-play-state: paused !important; }",
    });

    // Give layout/fonts one settle tick.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame ? r() : r()));

    for (let frame = 0; frame < totalFrames; frame++) {
      if (ctx.aborted) throw abortErr();
      const tSec = frame / fps;
      const tMs = tSec * 1000;

      await page.evaluate(
        (tMsArg, tSecArg) => {
          if (typeof window.__hfTick === "function") window.__hfTick(tMsArg);

          // CSS animations: seek with negative animation-delay.
          document.querySelectorAll("*").forEach((el) => {
            const cs = window.getComputedStyle(el);
            if (cs.animationName && cs.animationName !== "none") {
              el.style.animationDelay = `-${tSecArg}s`;
            }
          });

          // Web Animations API.
          if (typeof document.getAnimations === "function") {
            document.getAnimations().forEach((a) => {
              try {
                a.currentTime = tMsArg;
                a.pause();
              } catch (_) {}
            });
          }

          // SVG SMIL timelines.
          document.querySelectorAll("svg").forEach((svg) => {
            if (typeof svg.setCurrentTime === "function") {
              try {
                svg.setCurrentTime(tSecArg);
              } catch (_) {}
            }
          });
        },
        tMs,
        tSec
      );

      // Quality 80 is half the bytes of 92 with no visible difference once
      // the frames go through libx264 — faster disk write + ffmpeg decode.
      // Viewport already matches W×H so `clip` is redundant; skipping it
      // saves a per-frame CDP roundtrip.
      await page.screenshot({
        type: "jpeg",
        quality: 80,
        omitBackground: false,
        path: path.join(tmpDir, `frame_${String(frame).padStart(6, "0")}.jpg`),
      });
    }

    if (ctx.aborted) throw abortErr();
    // Close the browser BEFORE invoking ffmpeg so Chromium isn't holding
    // memory while the encode runs.
    await closeBrowser(browser);

    if (ctx.aborted) throw abortErr();
    await runFfmpeg(framePattern, fps, outFile, ctx, (proc) => { ffmpeg = proc; });
    if (ctx.aborted) throw abortErr();

    return fs.readFileSync(outFile);
  } finally {
    ctx.abort = null;
    await closeBrowser(browser);
    if (ffmpeg) {
      try { if (!ffmpeg.killed) ffmpeg.kill("SIGKILL"); } catch (_) {}
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

// Encode a sequence of frame_NNNNNN.jpg files into an MP4 at the requested fps.
function runFfmpeg(framePattern, fps, outFile, ctx, setProc) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpegPath,
      [
        "-y",
        "-framerate", String(fps),
        "-i", framePattern,
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "18",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        outFile,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    setProc(proc);
    let errBuf = "";
    proc.stderr.on("data", (d) => {
      errBuf += d.toString();
      if (errBuf.length > 4096) errBuf = errBuf.slice(-4096);
    });
    proc.on("error", (e) => {
      if (ctx.aborted) return resolve();
      reject(e);
    });
    proc.on("close", (code) => {
      if (ctx.aborted) return resolve();
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg exited with ${code}: ${errBuf.slice(-600)}`));
    });
  });
}

module.exports = {
  renderJpg,
  renderMp4,
  analyzePage,
  DEFAULT_WIDTH,
  DEFAULT_HEIGHT,
  DEFAULT_FPS,
};
