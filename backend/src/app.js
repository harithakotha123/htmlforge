"use strict";

const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");

// Build and return a fully-wired Express app. Reads SESSION_SECRET from the
// environment so callers (server.js, tests) can override via process.env
// before requiring this module.
//
// IMPORTANT: All the route/db modules are required lazily inside this function
// so that tests can set DB_PATH (and any other env) before they boot. The
// require cache still ensures we only build the schema once per process.
function createApp() {
  const SESSION_SECRET = process.env.SESSION_SECRET || "dev-only-secret";
  const FRONTEND_DIR = path.resolve(__dirname, "..", "..", "frontend");

  const { attachUser, requireAuthHtml } = require("./middleware/requireAuth");
  const authRouter = require("./routes/auth");
  const convertRouter = require("./routes/convert");
  const historyRouter = require("./routes/history");
  const previewRouter = require("./routes/preview");

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "5mb" }));
  app.use(cookieParser(SESSION_SECRET));
  app.use(attachUser);

  app.get("/health", (_req, res) => res.json({ ok: true, name: "htmlforge" }));

  app.use("/api/auth", authRouter);
  app.use("/api/convert", convertRouter);
  app.use("/api/history", historyRouter);
  app.use("/preview", previewRouter);

  const PUBLIC_PAGES = new Set(["/login.html", "/register.html"]);

  app.get(["/", "/index.html"], requireAuthHtml, (_req, res) => {
    res.sendFile(path.join(FRONTEND_DIR, "index.html"));
  });

  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    if (PUBLIC_PAGES.has(req.path)) return next();
    if (req.path.startsWith("/css/") || req.path.startsWith("/js/")) return next();
    if (req.path.startsWith("/api/") || req.path === "/health") return next();
    if (!req.user && req.path.endsWith(".html")) return res.redirect("/login.html");
    next();
  });

  app.use(express.static(FRONTEND_DIR, { index: false }));

  app.use((err, _req, res, _next) => {
    if (err && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "file too large (max 10MB)" });
    }
    console.error("[server] unhandled:", err);
    res.status(500).json({ error: "internal error" });
  });

  return app;
}

module.exports = { createApp };
