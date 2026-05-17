"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");

const { requireAuthJson } = require("../middleware/requireAuth");
const {
  listConversionsForUser,
  getConversionForUser,
  deleteConversionForUser,
  conversionFilePath,
} = require("../db");

const router = express.Router();

router.use(requireAuthJson);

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

router.get("/", (req, res) => {
  const rows = listConversionsForUser(req.user.id, 100);
  res.json({ conversions: rows.map(conversionDto) });
});

router.get("/:id/file", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "invalid id" });
  }
  const row = getConversionForUser(id, req.user.id);
  if (!row) return res.status(404).json({ error: "not found" });

  const filePath = conversionFilePath(req.user.id, row.fileName);
  if (!fs.existsSync(filePath)) return res.status(410).json({ error: "file removed" });

  const mime = row.format === "mp4" ? "video/mp4" : "image/jpeg";
  const downloadName = `htmlforge-${row.createdAt.replace(/[: ]/g, "-")}.${row.format}`;
  const disposition = req.query.download === "1" ? "attachment" : "inline";

  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Disposition", `${disposition}; filename="${downloadName}"`);
  res.setHeader("Cache-Control", "private, max-age=300");
  res.sendFile(filePath);
});

router.delete("/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "invalid id" });
  }
  const ok = deleteConversionForUser(id, req.user.id);
  if (!ok) return res.status(404).json({ error: "not found" });
  res.status(204).end();
});

module.exports = router;
