"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");

// Set isolated DB before requiring the module.
const TEST_DB = path.join(os.tmpdir(), `htmlforge-db-test-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.db`);
process.env.DB_PATH = TEST_DB;

const db = require("../src/db");

after(() => {
  for (const ext of ["", "-journal", "-wal", "-shm"]) {
    try { fs.rmSync(TEST_DB + ext, { force: true }); } catch (_) {}
  }
  try {
    const filesDir = path.join(path.dirname(TEST_DB), "files");
    fs.rmSync(filesDir, { recursive: true, force: true });
  } catch (_) {}
});

describe("users", () => {
  test("createUser inserts a row and returns id", () => {
    const u = db.createUser({
      email: "a@example.com",
      mobile: null,
      username: "alice",
      password_hash: "hash-a",
    });
    assert.ok(typeof u.id === "number" || typeof u.id === "bigint");
    assert.equal(u.email, "a@example.com");
    assert.equal(u.username, "alice");
  });

  test("findUserByIdentifier finds by email", () => {
    const row = db.findUserByIdentifier({ email: "a@example.com" });
    assert.ok(row);
    assert.equal(row.email, "a@example.com");
    assert.equal(row.password_hash, "hash-a");
  });

  test("findUserByIdentifier finds by mobile", () => {
    db.createUser({
      email: null,
      mobile: "+919876543210",
      username: "mobileguy",
      password_hash: "hash-m",
    });
    const row = db.findUserByIdentifier({ mobile: "+919876543210" });
    assert.ok(row);
    assert.equal(row.username, "mobileguy");
  });

  test("findUserByUsername finds the user", () => {
    const row = db.findUserByUsername("alice");
    assert.ok(row);
    assert.equal(row.email, "a@example.com");
  });

  test("findUserByUsername returns undefined for unknown", () => {
    assert.equal(db.findUserByUsername("nope_user"), undefined);
  });

  test("findUserByUsername with null/empty returns null (not a DB error)", () => {
    assert.equal(db.findUserByUsername(null), null);
    assert.equal(db.findUserByUsername(""), null);
  });

  test("duplicate email throws on insert", () => {
    assert.throws(
      () =>
        db.createUser({
          email: "a@example.com",
          mobile: null,
          username: "alice2",
          password_hash: "x",
        }),
      /UNIQUE/i
    );
  });

  test("duplicate username throws on insert", () => {
    assert.throws(
      () =>
        db.createUser({
          email: "b@example.com",
          mobile: null,
          username: "alice",
          password_hash: "x",
        }),
      /UNIQUE/i
    );
  });

  test("duplicate mobile throws on insert", () => {
    assert.throws(
      () =>
        db.createUser({
          email: null,
          mobile: "+919876543210",
          username: "another",
          password_hash: "x",
        }),
      /UNIQUE/i
    );
  });

  test("multiple users with null email are allowed (UNIQUE allows multiple NULLs in SQLite)", () => {
    db.createUser({ email: null, mobile: "+1" + "0".repeat(10), username: "nu1", password_hash: "x" });
    db.createUser({ email: null, mobile: "+1" + "1".repeat(10), username: "nu2", password_hash: "x" });
    // No throw.
  });
});

describe("sessions", () => {
  let userId;
  before(() => {
    const u = db.createUser({
      email: "sess@example.com",
      mobile: null,
      username: "sessuser",
      password_hash: "x",
    });
    userId = u.id;
  });

  test("createSession + findActiveSession round-trips", () => {
    const sid = "test-sid-" + crypto.randomBytes(8).toString("hex");
    const future = new Date(Date.now() + 60_000).toISOString().replace("T", " ").slice(0, 19);
    db.createSession({ id: sid, user_id: userId, expiresAt: future });

    const row = db.findActiveSession(sid);
    assert.ok(row);
    assert.equal(row.user_id, userId);
    assert.equal(row.username, "sessuser");
  });

  test("expired session is not returned", () => {
    const sid = "expired-sid-" + crypto.randomBytes(8).toString("hex");
    const past = "2000-01-01 00:00:00";
    db.createSession({ id: sid, user_id: userId, expiresAt: past });
    assert.equal(db.findActiveSession(sid), undefined);
  });

  test("deleteSession removes it", () => {
    const sid = "del-sid-" + crypto.randomBytes(8).toString("hex");
    const future = new Date(Date.now() + 60_000).toISOString().replace("T", " ").slice(0, 19);
    db.createSession({ id: sid, user_id: userId, expiresAt: future });
    assert.ok(db.findActiveSession(sid));
    db.deleteSession(sid);
    assert.equal(db.findActiveSession(sid), undefined);
  });

  test("unknown sid returns undefined (not an error)", () => {
    assert.equal(db.findActiveSession("does-not-exist"), undefined);
  });
});

describe("conversions", () => {
  let userA, userB;
  before(() => {
    userA = db.createUser({ email: "a-conv@example.com", mobile: null, username: "convA", password_hash: "x" }).id;
    userB = db.createUser({ email: "b-conv@example.com", mobile: null, username: "convB", password_hash: "x" }).id;
  });

  test("saveConversion writes a file + row + returns DTO", () => {
    const buf = Buffer.from("FAKEJPEGDATA");
    const r = db.saveConversion({
      user_id: userA,
      format: "jpg",
      width: 240,
      height: 136,
      durationSec: null,
      fps: null,
      source: "paste",
      buffer: buf,
    });
    assert.ok(r.id);
    assert.equal(r.format, "jpg");
    assert.equal(r.fileSize, buf.length);
    assert.ok(r.fileName.endsWith(".jpg"));

    const fp = db.conversionFilePath(userA, r.fileName);
    assert.ok(fs.existsSync(fp));
    assert.equal(fs.readFileSync(fp).toString(), "FAKEJPEGDATA");
  });

  test("listConversionsForUser returns newest first, scoped to user", () => {
    db.saveConversion({ user_id: userA, format: "mp4", width: 640, height: 360, durationSec: 3, fps: 30, source: "paste", buffer: Buffer.from("mp4-a-2") });
    db.saveConversion({ user_id: userB, format: "jpg", width: 800, height: 600, durationSec: null, fps: null, source: "upload", buffer: Buffer.from("jpg-b-1") });

    const aRows = db.listConversionsForUser(userA);
    const bRows = db.listConversionsForUser(userB);
    assert.ok(aRows.length >= 2);
    assert.ok(bRows.length === 1);
    for (const r of aRows) assert.notEqual(r.user_id, userB);
    // newest first
    assert.equal(aRows[0].format, "mp4");
  });

  test("getConversionForUser respects ownership (cross-user returns undefined)", () => {
    const aRows = db.listConversionsForUser(userA);
    const someAId = aRows[0].id;

    const owned = db.getConversionForUser(someAId, userA);
    assert.ok(owned);

    const stolen = db.getConversionForUser(someAId, userB);
    assert.equal(stolen, undefined, "user B must not see user A's row");
  });

  test("deleteConversionForUser removes row + file when owned", () => {
    const r = db.saveConversion({
      user_id: userA, format: "jpg", width: 100, height: 100,
      durationSec: null, fps: null, source: "paste",
      buffer: Buffer.from("delme"),
    });
    const fp = db.conversionFilePath(userA, r.fileName);
    assert.ok(fs.existsSync(fp));

    const ok = db.deleteConversionForUser(r.id, userA);
    assert.equal(ok, true);
    assert.equal(fs.existsSync(fp), false);
    assert.equal(db.getConversionForUser(r.id, userA), undefined);
  });

  test("deleteConversionForUser refuses cross-user delete", () => {
    const r = db.saveConversion({
      user_id: userA, format: "jpg", width: 100, height: 100,
      durationSec: null, fps: null, source: "paste",
      buffer: Buffer.from("ours"),
    });
    const ok = db.deleteConversionForUser(r.id, userB);
    assert.equal(ok, false, "userB should NOT be able to delete userA's row");
    assert.ok(db.getConversionForUser(r.id, userA), "row still exists for owner");
  });

  test("deleteConversionForUser on unknown id returns false (idempotent)", () => {
    assert.equal(db.deleteConversionForUser(99999999, userA), false);
  });

  test("conversion CHECK constraint rejects invalid format", () => {
    assert.throws(() =>
      db.saveConversion({
        user_id: userA, format: "gif", width: 100, height: 100,
        durationSec: null, fps: null, source: "paste",
        buffer: Buffer.from("x"),
      })
    );
  });

  test("conversion CHECK constraint rejects invalid source", () => {
    assert.throws(() =>
      db.saveConversion({
        user_id: userA, format: "jpg", width: 100, height: 100,
        durationSec: null, fps: null, source: "scraped",
        buffer: Buffer.from("x"),
      })
    );
  });
});
