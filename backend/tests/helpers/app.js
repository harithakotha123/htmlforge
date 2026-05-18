"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");

// Spin up the Express app on a random port with an isolated SQLite file.
// Call this at most ONCE per test file (the db module is cached per process).
//
// Usage:
//   const { startApp, stopApp } = require("./helpers/app");
//   let env;
//   before(async () => { env = await startApp(); });
//   after(async () => { await stopApp(env); });
//   // env.url, env.fetch, ...
function startApp() {
  // Random temp DB path, set BEFORE the db module is required for the first time.
  const dbPath = path.join(
    os.tmpdir(),
    `htmlforge-test-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.db`
  );
  process.env.DB_PATH = dbPath;
  process.env.SESSION_SECRET = "test-secret-" + crypto.randomBytes(8).toString("hex");
  process.env.COOKIE_SECURE = "false";
  process.env.SESSION_TTL_DAYS = "7";
  // Effectively disable rate limits for tests — we exceed them by design.
  process.env.RATE_LIMIT_LOGIN_MAX = "10000";
  process.env.RATE_LIMIT_REGISTER_MAX = "10000";
  process.env.RATE_LIMIT_CONVERT_MAX = "10000";

  const { createApp } = require("../../src/app");
  const app = createApp();

  return new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const url = `http://127.0.0.1:${addr.port}`;
      resolve({ app, server, url, dbPath });
    });
    server.on("error", reject);
  });
}

function stopApp(env) {
  if (!env) return Promise.resolve();
  return new Promise((resolve) => {
    env.server.close(() => {
      // Delete the temp DB and any sidecar WAL files.
      for (const ext of ["", "-journal", "-wal", "-shm"]) {
        try { fs.rmSync(env.dbPath + ext, { force: true }); } catch (_) {}
      }
      // Also nuke the files/ dir that saveConversion creates next to the DB.
      try {
        const filesDir = path.join(path.dirname(env.dbPath), "files");
        fs.rmSync(filesDir, { recursive: true, force: true });
      } catch (_) {}
      resolve();
    });
  });
}

module.exports = { startApp, stopApp };
