"use strict";

const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const DB_PATH = path.resolve(__dirname, "..", process.env.DB_PATH || "./data/htmlforge.db");
const FILES_DIR = path.resolve(path.dirname(DB_PATH), "files");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(FILES_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT UNIQUE,
    mobile        TEXT UNIQUE,
    username      TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_exp  ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS conversions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    format       TEXT NOT NULL CHECK (format IN ('jpg', 'mp4')),
    width        INTEGER,
    height       INTEGER,
    duration_sec REAL,
    fps          INTEGER,
    source       TEXT NOT NULL CHECK (source IN ('paste', 'upload')),
    file_name    TEXT NOT NULL,
    file_size    INTEGER NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_conv_user ON conversions(user_id, created_at DESC);
`);

// Migration: add `username` column to pre-existing users tables.
const userCols = db.prepare("PRAGMA table_info(users)").all();
if (!userCols.some((c) => c.name === "username")) {
  db.exec("ALTER TABLE users ADD COLUMN username TEXT");
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)");

const stmts = {
  insertUser: db.prepare(
    "INSERT INTO users (email, mobile, username, password_hash) VALUES (@email, @mobile, @username, @password_hash)"
  ),
  findByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
  findByMobile: db.prepare("SELECT * FROM users WHERE mobile = ?"),
  findByUsername: db.prepare("SELECT * FROM users WHERE username = ?"),
  findById: db.prepare("SELECT id, email, mobile, username, created_at FROM users WHERE id = ?"),
  insertSession: db.prepare(
    "INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)"
  ),
  findSession: db.prepare(
    `SELECT s.id, s.user_id, s.expires_at, u.email, u.mobile, u.username
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > datetime('now')`
  ),
  deleteSession: db.prepare("DELETE FROM sessions WHERE id = ?"),
  purgeExpired: db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')"),

  insertConv: db.prepare(
    `INSERT INTO conversions
       (user_id, format, width, height, duration_sec, fps, source, file_name, file_size)
     VALUES
       (@user_id, @format, @width, @height, @duration_sec, @fps, @source, @file_name, @file_size)`
  ),
  listConvByUser: db.prepare(
    `SELECT id, format, width, height, duration_sec AS durationSec, fps,
            source, file_name AS fileName, file_size AS fileSize, created_at AS createdAt
       FROM conversions
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT ?`
  ),
  getConvForUser: db.prepare(
    `SELECT id, user_id, format, width, height, duration_sec AS durationSec, fps,
            source, file_name AS fileName, file_size AS fileSize, created_at AS createdAt
       FROM conversions
      WHERE id = ? AND user_id = ?`
  ),
  deleteConv: db.prepare("DELETE FROM conversions WHERE id = ? AND user_id = ?"),
};

function createUser({ email, mobile, username, password_hash }) {
  const info = stmts.insertUser.run({
    email: email || null,
    mobile: mobile || null,
    username: username || null,
    password_hash,
  });
  return { id: info.lastInsertRowid, email, mobile, username };
}

function findUserByIdentifier({ email, mobile }) {
  if (email) return stmts.findByEmail.get(email);
  if (mobile) return stmts.findByMobile.get(mobile);
  return null;
}

function findUserByUsername(username) {
  return username ? stmts.findByUsername.get(username) : null;
}

function findUserById(id) {
  return stmts.findById.get(id);
}

function createSession({ id, user_id, expiresAt }) {
  stmts.insertSession.run(id, user_id, expiresAt);
}

function findActiveSession(id) {
  return stmts.findSession.get(id);
}

function deleteSession(id) {
  stmts.deleteSession.run(id);
}

function purgeExpiredSessions() {
  stmts.purgeExpired.run();
}

function userFilesDir(userId) {
  const dir = path.join(FILES_DIR, String(userId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function saveConversion({ user_id, format, width, height, durationSec, fps, source, buffer }) {
  const crypto = require("crypto");
  const ext = format === "mp4" ? "mp4" : "jpg";
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const dir = userFilesDir(user_id);
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, buffer);

  const info = stmts.insertConv.run({
    user_id,
    format,
    width: width || null,
    height: height || null,
    duration_sec: durationSec != null ? durationSec : null,
    fps: fps || null,
    source,
    file_name: fileName,
    file_size: buffer.length,
  });

  return {
    id: info.lastInsertRowid,
    format,
    width,
    height,
    durationSec: durationSec || null,
    fps: fps || null,
    source,
    fileName,
    fileSize: buffer.length,
    createdAt: new Date().toISOString().replace("T", " ").slice(0, 19),
  };
}

function listConversionsForUser(userId, limit = 50) {
  return stmts.listConvByUser.all(userId, limit);
}

function getConversionForUser(id, userId) {
  return stmts.getConvForUser.get(id, userId);
}

function deleteConversionForUser(id, userId) {
  const row = stmts.getConvForUser.get(id, userId);
  if (!row) return false;
  const filePath = path.join(FILES_DIR, String(userId), row.fileName);
  try {
    fs.rmSync(filePath, { force: true });
  } catch (_) {}
  stmts.deleteConv.run(id, userId);
  return true;
}

function conversionFilePath(userId, fileName) {
  return path.join(FILES_DIR, String(userId), fileName);
}

setInterval(purgeExpiredSessions, 60 * 60 * 1000).unref();

module.exports = {
  db,
  FILES_DIR,
  createUser,
  findUserByIdentifier,
  findUserByUsername,
  findUserById,
  createSession,
  findActiveSession,
  deleteSession,
  purgeExpiredSessions,
  saveConversion,
  listConversionsForUser,
  getConversionForUser,
  deleteConversionForUser,
  conversionFilePath,
};
