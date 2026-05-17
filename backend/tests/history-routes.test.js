"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");

const { startApp, stopApp } = require("./helpers/app");
const { createClient } = require("./helpers/client");

let env;
let alice, bob;
before(async () => {
  env = await startApp();
  // Seed two users via the public register endpoint.
  alice = createClient(env.url);
  await alice.post("/api/auth/register", {
    json: { username: "alice", identifier: "alice@example.com", password: "secret12" },
  });
  bob = createClient(env.url);
  await bob.post("/api/auth/register", {
    json: { username: "bob", identifier: "bob@example.com", password: "secret12" },
  });

  // Seed conversions directly via the db helper so tests don't require Puppeteer.
  const db = require("../src/db");
  const aId = db.findUserByUsername("alice").id;
  const bId = db.findUserByUsername("bob").id;
  db.saveConversion({ user_id: aId, format: "jpg", width: 240, height: 136, durationSec: null, fps: null, source: "paste", buffer: Buffer.from("ALICE-JPG") });
  db.saveConversion({ user_id: aId, format: "mp4", width: 320, height: 180, durationSec: 2, fps: 24, source: "paste", buffer: Buffer.from("ALICE-MP4") });
  db.saveConversion({ user_id: bId, format: "jpg", width: 100, height: 100, durationSec: null, fps: null, source: "upload", buffer: Buffer.from("BOB-JPG") });
});
after(async () => { await stopApp(env); });

describe("GET /api/history (auth required, user-scoped)", () => {
  test("401 without auth", async () => {
    const anon = createClient(env.url);
    const r = await anon.get("/api/history");
    assert.equal(r.status, 401);
  });

  test("alice sees only alice's rows (2 of them)", async () => {
    const r = await alice.get("/api/history");
    assert.equal(r.status, 200);
    assert.equal(r.body.conversions.length, 2);
  });

  test("bob sees only bob's rows (1)", async () => {
    const r = await bob.get("/api/history");
    assert.equal(r.status, 200);
    assert.equal(r.body.conversions.length, 1);
    assert.equal(r.body.conversions[0].format, "jpg");
  });

  test("each row includes fileUrl, downloadUrl, previewUrl", async () => {
    const r = await alice.get("/api/history");
    for (const c of r.body.conversions) {
      assert.match(c.fileUrl, /^\/api\/history\/\d+\/file$/);
      assert.match(c.downloadUrl, /\?download=1$/);
      assert.match(c.previewUrl, /^\/preview\/\d+$/);
    }
  });

  test("history is newest-first", async () => {
    const r = await alice.get("/api/history");
    // The MP4 was inserted second → it should be first.
    assert.equal(r.body.conversions[0].format, "mp4");
    assert.equal(r.body.conversions[1].format, "jpg");
  });
});

describe("GET /api/history/:id/file", () => {
  test("401 without auth", async () => {
    const anon = createClient(env.url);
    const r = await anon.get("/api/history/1/file");
    assert.equal(r.status, 401);
  });

  test("alice can fetch her own file inline (default)", async () => {
    const list = await alice.get("/api/history");
    const id = list.body.conversions[0].id;
    const r = await alice.get(`/api/history/${id}/file`, { raw: true });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /image\/jpeg|video\/mp4/);
    assert.match(r.headers.get("content-disposition"), /^inline; filename=/);
  });

  test("?download=1 switches to attachment", async () => {
    const list = await alice.get("/api/history");
    const id = list.body.conversions[0].id;
    const r = await alice.get(`/api/history/${id}/file?download=1`, { raw: true });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition"), /^attachment; filename=/);
  });

  test("bob cannot fetch alice's file (cross-user → 404)", async () => {
    const list = await alice.get("/api/history");
    const aliceId = list.body.conversions[0].id;
    const r = await bob.get(`/api/history/${aliceId}/file`);
    assert.equal(r.status, 404);
  });

  test("400 on malformed id", async () => {
    const r = await alice.get("/api/history/abc/file");
    assert.equal(r.status, 400);
  });

  test("404 on unknown id", async () => {
    const r = await alice.get("/api/history/99999999/file");
    assert.equal(r.status, 404);
  });
});

describe("DELETE /api/history/:id", () => {
  test("401 without auth", async () => {
    const anon = createClient(env.url);
    const r = await anon.delete("/api/history/1");
    assert.equal(r.status, 401);
  });

  test("404 when deleting a row that belongs to another user", async () => {
    const list = await alice.get("/api/history");
    const aliceId = list.body.conversions[0].id;
    const r = await bob.delete(`/api/history/${aliceId}`);
    assert.equal(r.status, 404);

    // Confirm it's still there for alice
    const stillThere = await alice.get(`/api/history/${aliceId}/file`);
    assert.equal(stillThere.status, 200);
  });

  test("204 when deleting an owned row + 404 afterwards", async () => {
    // Use bob's only row so we can verify the count cleanly.
    const list = await bob.get("/api/history");
    const id = list.body.conversions[0].id;
    const r = await bob.delete(`/api/history/${id}`);
    assert.equal(r.status, 204);

    const after = await bob.get(`/api/history/${id}/file`);
    assert.equal(after.status, 404);

    const listAfter = await bob.get("/api/history");
    assert.equal(listAfter.body.conversions.length, 0);
  });

  test("404 on already-deleted id (idempotent error)", async () => {
    const r = await bob.delete("/api/history/999999");
    assert.equal(r.status, 404);
  });
});

describe("GET /preview/:id", () => {
  test("302 to /login.html when unauthenticated", async () => {
    const anon = createClient(env.url);
    const r = await anon.get("/preview/1", { raw: true });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/login.html");
  });

  test("200 HTML for owned id, includes download link", async () => {
    const list = await alice.get("/api/history");
    const id = list.body.conversions[0].id;
    const r = await alice.get(`/preview/${id}`, { raw: true });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /html/);
    const html = await r.text();
    assert.match(html, new RegExp(`/api/history/${id}/file`));
    assert.match(html, /\?download=1/);
  });

  test("404 for cross-user preview", async () => {
    const list = await alice.get("/api/history");
    const aliceId = list.body.conversions[0].id;
    const r = await bob.get(`/preview/${aliceId}`);
    assert.equal(r.status, 404);
  });

  test("400 for non-numeric preview id", async () => {
    const r = await alice.get("/preview/abc");
    assert.equal(r.status, 400);
  });
});
