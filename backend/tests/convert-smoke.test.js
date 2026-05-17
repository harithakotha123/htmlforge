"use strict";

// End-to-end smoke test: one real JPG conversion through the full HTTP path
// (auth → /api/convert/jpg → file saved → history row created → file fetched).
// This launches a real Puppeteer Chromium and so is much slower than the
// other tests — give it a generous timeout.

const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");

const { startApp, stopApp } = require("./helpers/app");
const { createClient } = require("./helpers/client");

let env;
before(async () => { env = await startApp(); });
after(async () => { await stopApp(env); });

describe("convert smoke (real Puppeteer)", () => {
  test("register → convert JPG → fetch file (FF D8 magic bytes)", { timeout: 60_000 }, async () => {
    const c = createClient(env.url);
    const reg = await c.post("/api/auth/register", {
      json: { username: "smoker", identifier: "smoke@example.com", password: "secret12" },
    });
    assert.equal(reg.status, 201);

    const conv = await c.post("/api/convert/jpg", {
      json: {
        html: "<h1 style=\"color:tomato\">Smoke</h1>",
        css: "body{background:#000;font-family:sans-serif;padding:40px;margin:0}",
        js: "",
        width: 240,
        height: 136,
      },
    });
    assert.equal(conv.status, 201);
    assert.equal(conv.body.format, "jpg");
    assert.equal(conv.body.width, 240);
    assert.equal(conv.body.height, 136);
    assert.ok(conv.body.fileSize > 0);
    assert.match(conv.body.fileUrl, /^\/api\/history\/\d+\/file$/);

    const file = await c.get(conv.body.fileUrl, { raw: true });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "image/jpeg");
    const buf = Buffer.from(await file.arrayBuffer());
    assert.ok(buf.length > 0, "downloaded buffer must be non-empty");
    // JPEG SOI magic: 0xFF 0xD8
    assert.equal(buf[0], 0xff, `first byte should be 0xFF, got 0x${buf[0].toString(16)}`);
    assert.equal(buf[1], 0xd8, `second byte should be 0xD8, got 0x${buf[1].toString(16)}`);

    // History reflects the new row.
    const list = await c.get("/api/history");
    assert.equal(list.body.conversions.length, 1);
    assert.equal(list.body.conversions[0].id, conv.body.id);
  });
});
