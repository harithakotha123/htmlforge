"use strict";

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");

const { startApp, stopApp } = require("./helpers/app");
const { createClient } = require("./helpers/client");

let env;
let auth;
before(async () => {
  env = await startApp();
  auth = createClient(env.url);
  await auth.post("/api/auth/register", {
    json: { username: "convtester", identifier: "ct@example.com", password: "secret12" },
  });
});
after(async () => { await stopApp(env); });

describe("POST /api/convert/* — auth + validation (no Puppeteer launched)", () => {
  test("401 without auth on /jpg", async () => {
    const anon = createClient(env.url);
    const r = await anon.post("/api/convert/jpg", { json: { html: "<h1>x</h1>" } });
    assert.equal(r.status, 401);
  });

  test("401 without auth on /mp4", async () => {
    const anon = createClient(env.url);
    const r = await anon.post("/api/convert/mp4", { json: { html: "<h1>x</h1>" } });
    assert.equal(r.status, 401);
  });

  test("401 without auth on /analyze", async () => {
    const anon = createClient(env.url);
    const r = await anon.post("/api/convert/analyze", { json: { html: "<h1>x</h1>" } });
    assert.equal(r.status, 401);
  });

  test("401 without auth on /upload-jpg", async () => {
    const anon = createClient(env.url);
    const r = await anon.post("/api/convert/upload-jpg");
    assert.equal(r.status, 401);
  });

  test("400 when html is missing on /jpg", async () => {
    const r = await auth.post("/api/convert/jpg", { json: { html: "" } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /html is required/);
  });

  test("400 when html is whitespace-only on /mp4", async () => {
    const r = await auth.post("/api/convert/mp4", { json: { html: "   \n  " } });
    assert.equal(r.status, 400);
  });

  test("400 when no body at all on /analyze", async () => {
    const r = await auth.post("/api/convert/analyze");
    assert.equal(r.status, 400);
  });

  test("400 when file field missing on /upload-jpg", async () => {
    const fd = new FormData();
    fd.append("width", "640");
    const r = await auth.post("/api/convert/upload-jpg", { form: fd });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /file is required/);
  });

  test("413 when uploaded file exceeds 10 MB", async () => {
    const fd = new FormData();
    // Construct ~11 MB blob — should trip the multer limit before Puppeteer is ever touched.
    const big = new Blob([new Uint8Array(11 * 1024 * 1024)], { type: "text/html" });
    fd.append("file", big, "huge.html");
    const r = await auth.post("/api/convert/upload-mp4", { form: fd });
    assert.equal(r.status, 413);
  });
});

describe("Server-side dimension/duration clamping (input validation surface)", () => {
  // We can't trigger a real conversion without Puppeteer, but we can verify
  // that nonsense values produce a 400 only when html is also bad — and
  // that valid dim values are accepted (the response is 5xx because we
  // mock-DOMless the body, but the request shape passed validation).
  //
  // The contract: html is required first. So providing valid html with
  // out-of-range dims should NOT 400 (it would clamp + try to render).
  test("absurd width is silently clamped (no 400 from dim validation)", async () => {
    // We use an unreachable HTML to make the convert fail fast inside Puppeteer.
    // The point is: the BAD STATUS should not be 400 (validation).
    const r = await auth.post("/api/convert/jpg", {
      json: { html: "<h1>x</h1>", width: 99999, height: 99999 },
    });
    // It will be 201 (clamped + rendered) or 5xx (Puppeteer fails) — but not 400.
    assert.notEqual(r.status, 400);
  });
});
