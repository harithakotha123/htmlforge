"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const V = require("../src/validators");

describe("validateUsername", () => {
  test("rejects empty / whitespace", () => {
    assert.equal(V.validateUsername("").ok, false);
    assert.equal(V.validateUsername("   ").ok, false);
    assert.equal(V.validateUsername(null).ok, false);
    assert.equal(V.validateUsername(undefined).ok, false);
  });

  test("rejects too short (< 3)", () => {
    const r = V.validateUsername("ab");
    assert.equal(r.ok, false);
    assert.match(r.error, /at least 3/);
  });

  test("rejects too long (> 30)", () => {
    const r = V.validateUsername("a".repeat(31));
    assert.equal(r.ok, false);
    assert.match(r.error, /too long/);
  });

  test("rejects username starting with a digit", () => {
    assert.equal(V.validateUsername("1abc").ok, false);
  });

  test("rejects username starting with punctuation", () => {
    assert.equal(V.validateUsername("_abc").ok, false);
    assert.equal(V.validateUsername(".abc").ok, false);
    assert.equal(V.validateUsername("-abc").ok, false);
  });

  test("rejects illegal characters", () => {
    assert.equal(V.validateUsername("ab cd").ok, false);
    assert.equal(V.validateUsername("ab/cd").ok, false);
    assert.equal(V.validateUsername("ab@cd").ok, false);
    assert.equal(V.validateUsername("ab!cd").ok, false);
  });

  test("rejects unicode (ASCII-only by design)", () => {
    assert.equal(V.validateUsername("héllo").ok, false);
    assert.equal(V.validateUsername("用户名a").ok, false);
  });

  test("accepts simple lowercase", () => {
    const r = V.validateUsername("alice");
    assert.equal(r.ok, true);
    assert.equal(r.value, "alice");
  });

  test("lowercases input", () => {
    const r = V.validateUsername("ALICE");
    assert.equal(r.ok, true);
    assert.equal(r.value, "alice");
  });

  test("trims input", () => {
    const r = V.validateUsername("  bob  ");
    assert.equal(r.ok, true);
    assert.equal(r.value, "bob");
  });

  test("accepts letters + digits + . _ -", () => {
    for (const u of ["a1b2c3", "hari.kotha", "alice_42", "bob-the-builder", "x.y_z-9"]) {
      const r = V.validateUsername(u);
      assert.equal(r.ok, true, `expected '${u}' to be valid; got ${r.error}`);
    }
  });

  test("accepts boundary lengths (3 and 30)", () => {
    assert.equal(V.validateUsername("abc").ok, true);
    assert.equal(V.validateUsername("a" + "1".repeat(29)).ok, true);
  });
});

describe("normalizeIdentifier", () => {
  test("rejects empty", () => {
    assert.equal(V.normalizeIdentifier("").ok, false);
    assert.equal(V.normalizeIdentifier(null).ok, false);
  });

  test("detects email via @", () => {
    const r = V.normalizeIdentifier("user@example.com");
    assert.equal(r.ok, true);
    assert.equal(r.kind, "email");
    assert.equal(r.value, "user@example.com");
  });

  test("lowercases email", () => {
    const r = V.normalizeIdentifier("User@Example.COM");
    assert.equal(r.ok, true);
    assert.equal(r.value, "user@example.com");
  });

  test("rejects email without TLD", () => {
    assert.equal(V.normalizeIdentifier("user@localhost").ok, false);
    assert.equal(V.normalizeIdentifier("a@b").ok, false);
  });

  test("rejects email with whitespace", () => {
    assert.equal(V.normalizeIdentifier("user @example.com").ok, false);
    assert.equal(V.normalizeIdentifier("user@ example.com").ok, false);
  });

  test("detects mobile when no @", () => {
    const r = V.normalizeIdentifier("9876543210");
    assert.equal(r.ok, true);
    assert.equal(r.kind, "mobile");
    assert.equal(r.value, "9876543210");
  });

  test("accepts mobile with leading +", () => {
    const r = V.normalizeIdentifier("+919876543210");
    assert.equal(r.ok, true);
    assert.equal(r.value, "+919876543210");
  });

  test("strips spaces / dashes / parens from mobile", () => {
    const r = V.normalizeIdentifier(" +91 (987) 654-3210 ");
    assert.equal(r.ok, true);
    assert.equal(r.value, "+919876543210");
  });

  test("rejects mobile that's too short or too long", () => {
    assert.equal(V.normalizeIdentifier("123456789").ok, false);    // 9 digits
    assert.equal(V.normalizeIdentifier("1".repeat(16)).ok, false); // 16 digits
  });

  test("rejects mobile with letters", () => {
    assert.equal(V.normalizeIdentifier("98765abc10").ok, false);
  });
});

describe("validatePassword", () => {
  test("rejects too short", () => {
    assert.equal(V.validatePassword("a1bcdef").ok, false); // 7 chars
  });

  test("rejects too long (> 128)", () => {
    assert.equal(V.validatePassword("a1" + "x".repeat(127)).ok, false);
  });

  test("rejects letters only", () => {
    const r = V.validatePassword("abcdefgh");
    assert.equal(r.ok, false);
    assert.match(r.error, /digit/);
  });

  test("rejects digits only", () => {
    const r = V.validatePassword("12345678");
    assert.equal(r.ok, false);
    assert.match(r.error, /letter/);
  });

  test("accepts letter + digit at min length", () => {
    assert.equal(V.validatePassword("abcdefg1").ok, true);
    assert.equal(V.validatePassword("a1234567").ok, true);
  });

  test("accepts unicode and symbols", () => {
    assert.equal(V.validatePassword("héllo123").ok, true);
    assert.equal(V.validatePassword("p@ss w0rd").ok, true);
  });
});

describe("validateRegister composite", () => {
  test("all valid", () => {
    const r = V.validateRegister({
      username: "alice",
      identifier: "alice@example.com",
      password: "secret12",
    });
    assert.equal(r.ok, true);
    assert.equal(r.username, "alice");
    assert.equal(r.kind, "email");
    assert.equal(r.identifier, "alice@example.com");
  });

  test("username failure short-circuits before identifier check", () => {
    const r = V.validateRegister({
      username: "ab",
      identifier: "not-an-email",  // would also fail
      password: "secret12",
    });
    assert.equal(r.ok, false);
    assert.match(r.error, /Username/);
  });

  test("invalid identifier with valid username + password", () => {
    const r = V.validateRegister({
      username: "alice",
      identifier: "bad",
      password: "secret12",
    });
    assert.equal(r.ok, false);
  });

  test("missing password", () => {
    const r = V.validateRegister({
      username: "alice",
      identifier: "alice@example.com",
      password: "",
    });
    assert.equal(r.ok, false);
    assert.match(r.error, /Password/);
  });
});

describe("validateLogin composite", () => {
  test("rejects missing password", () => {
    const r = V.validateLogin({ identifier: "alice@example.com", password: "" });
    assert.equal(r.ok, false);
    assert.match(r.error, /Password/);
  });

  test("accepts email + any non-empty password (length check is not for login)", () => {
    const r = V.validateLogin({ identifier: "alice@example.com", password: "x" });
    assert.equal(r.ok, true);
    assert.equal(r.kind, "email");
  });

  test("rejects missing identifier", () => {
    const r = V.validateLogin({ identifier: "", password: "secret12" });
    assert.equal(r.ok, false);
  });
});
