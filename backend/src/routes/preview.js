"use strict";

const express = require("express");
const { requireAuthHtml } = require("../middleware/requireAuth");
const { getConversionForUser } = require("../db");

const router = express.Router();

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function bytesToHuman(n) {
  if (!Number.isFinite(n)) return "—";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

router.get("/:id", requireAuthHtml, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).send("invalid id");
  }
  const row = getConversionForUser(id, req.user.id);
  if (!row) return res.status(404).send("not found");

  const fileUrl = `/api/history/${row.id}/file`;
  const downloadUrl = `/api/history/${row.id}/file?download=1`;
  const isMp4 = row.format === "mp4";
  const meta = [
    row.format.toUpperCase(),
    `${row.width}×${row.height}`,
    isMp4 ? `${row.durationSec}s @ ${row.fps} fps` : null,
    bytesToHuman(row.fileSize),
    row.source === "upload" ? "from file" : "from pasted code",
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join("  •  ");

  const mediaTag = isMp4
    ? `<video src="${fileUrl}" controls autoplay loop playsinline></video>`
    : `<img src="${fileUrl}" alt="Preview" />`;

  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Preview · HTMLForge #${row.id}</title>
<link rel="stylesheet" href="/css/styles.css">
</head>
<body class="preview-page">
  <header class="preview-bar">
    <a class="back" href="/" title="Back to HTMLForge">
      <span class="logo">
        <svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id="hfg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="#6366f1"/>
              <stop offset="0.55" stop-color="#818cf8"/>
              <stop offset="1" stop-color="#a78bfa"/>
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="32" height="32" rx="9" fill="url(#hfg)"/>
          <path d="M12 10 L22 16 L12 22 Z" fill="#ffffff"/>
          <circle cx="24.5" cy="7.5" r="1.6" fill="#ffffff" fill-opacity="0.95"/>
          <circle cx="7.5" cy="24.5" r="1.1" fill="#ffffff" fill-opacity="0.7"/>
        </svg>
      </span>
      <span class="back-text">HTMLForge</span>
    </a>
    <div class="preview-meta">${meta}</div>
    <a class="primary" href="${downloadUrl}" download>
      <span class="ico ico-download" aria-hidden="true"></span> Download
    </a>
  </header>
  <main class="preview-stage-full">
    ${mediaTag}
  </main>
</body>
</html>`);
});

module.exports = router;
