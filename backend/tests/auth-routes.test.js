"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");

const { startApp, stopApp } = require("./helpers/app");
const { createClient } = require("./helpers/client");

let env;
before(async () => { env = await startApp(); });
after(async () => { await stopApp(env); });

function newClient() { return createClient(env.url); }

const VALID = {
  username: "alice",
  identifier: "alice@example.com",
  password: "secret12",
};

describe("POST /api/auth/register — validation", () => {
  test("400 when username missing", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { identifier: "x@y.com", password: "abcdef12" },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /Username/);
  });

  test("400 when username is too short", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "ab", identifier: "x@y.com", password: "abcdef12" },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /3 characters/);
  });

  test("400 when username starts with a digit", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "1abc", identifier: "x@y.com", password: "abcdef12" },
    });
    assert.equal(r.status, 400);
  });

  test("400 when identifier missing", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "okuser", password: "abcdef12" },
    });
    assert.equal(r.status, 400);
  });

  test("400 when email is malformed", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "okuser", identifier: "not-an-email", password: "abcdef12" },
    });
    assert.equal(r.status, 400);
  });

  test("400 when password is too short", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "okuser", identifier: "ok@example.com", password: "short1" },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /8 characters/);
  });

  test("400 when password has no digit", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "okuser", identifier: "ok2@example.com", password: "alphabetic" },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /digit/);
  });
});

describe("POST /api/auth/register — happy path & duplicates", () => {
  test("201 with email + sets signed cookie", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", { json: VALID });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.username, "alice");
    assert.equal(r.body.user.email, "alice@example.com");
    assert.equal(r.body.user.mobile, null);
    assert.ok(c.cookies()["hf_sid"], "session cookie should be set");
  });

  test("201 with mobile (no email)", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "mobileuser", identifier: "+919876543210", password: "secret12" },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.email, null);
    assert.equal(r.body.user.mobile, "+919876543210");
  });

  test("409 on duplicate username (case-sensitive after lowercase normalisation)", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "Alice", identifier: "diff@example.com", password: "secret12" },
    });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Username already taken/);
  });

  test("409 on duplicate email", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "alice2", identifier: "alice@example.com", password: "secret12" },
    });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Email already registered/);
  });

  test("409 on duplicate mobile", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/register", {
      json: { username: "mobileuser2", identifier: "+919876543210", password: "secret12" },
    });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Mobile already registered/);
  });
});

describe("POST /api/auth/login", () => {
  test("200 with correct credentials, sets cookie", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/login", {
      json: { identifier: "alice@example.com", password: "secret12" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.username, "alice");
    assert.ok(c.cookies()["hf_sid"]);
  });

  test("401 with wrong password (same message as 'no such user' — no enumeration)", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/login", {
      json: { identifier: "alice@example.com", password: "wrongpassword1" },
    });
    assert.equal(r.status, 401);
    assert.match(r.body.error, /Invalid credentials/);
  });

  test("401 with unknown identifier (same message as wrong password)", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/login", {
      json: { identifier: "ghost@example.com", password: "anything12" },
    });
    assert.equal(r.status, 401);
    assert.match(r.body.error, /Invalid credentials/);
  });

  test("login by mobile works too", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/login", {
      json: { identifier: "+919876543210", password: "secret12" },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.mobile, "+919876543210");
  });

  test("400 on missing password", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/login", {
      json: { identifier: "alice@example.com", password: "" },
    });
    assert.equal(r.status, 400);
  });
});

describe("GET /api/auth/me", () => {
  test("401 without cookie", async () => {
    const c = newClient();
    const r = await c.get("/api/auth/me");
    assert.equal(r.status, 401);
  });

  test("200 with valid cookie, includes username", async () => {
    const c = newClient();
    await c.post("/api/auth/login", { json: { identifier: "alice@example.com", password: "secret12" } });
    const r = await c.get("/api/auth/me");
    assert.equal(r.status, 200);
    assert.equal(r.body.user.username, "alice");
  });

  test("401 with a tampered cookie", async () => {
    const c = newClient();
    await c.post("/api/auth/login", { json: { identifier: "alice@example.com", password: "secret12" } });
    // Forge a clearly bad cookie via a fresh client
    const bad = newClient();
    const r = await bad.get("/api/auth/me", {
      headers: { cookie: "hf_sid=s%3Atotally.not.a.real.signed.cookie" },
    });
    assert.equal(r.status, 401);
  });
});

describe("POST /api/auth/logout", () => {
  test("200 + clears cookie + /me is 401 afterwards", async () => {
    const c = newClient();
    await c.post("/api/auth/login", { json: { identifier: "alice@example.com", password: "secret12" } });

    const r = await c.post("/api/auth/logout");
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.ok(!c.cookies()["hf_sid"], "cookie should be cleared");

    const me = await c.get("/api/auth/me");
    assert.equal(me.status, 401);
  });

  test("200 even without a session (idempotent)", async () => {
    const c = newClient();
    const r = await c.post("/api/auth/logout");
    assert.equal(r.status, 200);
  });
});

describe("Sign-out then sign back in (different user)", () => {
  test("a new user can register and sign in without leaking the previous session", async () => {
    const c = newClient();
    // start as alice
    await c.post("/api/auth/login", { json: { identifier: "alice@example.com", password: "secret12" } });
    let me = await c.get("/api/auth/me");
    assert.equal(me.body.user.username, "alice");

    // sign out
    await c.post("/api/auth/logout");

    // register a totally different user on the SAME client
    const r = await c.post("/api/auth/register", {
      json: { username: "charlie", identifier: "charlie@example.com", password: "secret12" },
    });
    assert.equal(r.status, 201);

    me = await c.get("/api/auth/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.user.username, "charlie");
  });
});
