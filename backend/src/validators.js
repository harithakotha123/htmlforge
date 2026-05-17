"use strict";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_RE = /^\+?[0-9]{10,15}$/;
const USERNAME_RE = /^[a-z][a-z0-9._-]*$/;

function validateUsername(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return { ok: false, error: "Username is required" };
  if (s.length < 3) return { ok: false, error: "Username must be at least 3 characters" };
  if (s.length > 30) return { ok: false, error: "Username too long (max 30)" };
  if (!USERNAME_RE.test(s)) {
    return { ok: false, error: "Username must start with a letter and use only letters, digits, . _ -" };
  }
  return { ok: true, value: s };
}

function normalizeIdentifier(raw) {
  const s = String(raw || "").trim();
  if (!s) return { ok: false, error: "Email or mobile is required" };

  if (s.includes("@")) {
    const email = s.toLowerCase();
    if (!EMAIL_RE.test(email)) return { ok: false, error: "Invalid email address" };
    return { ok: true, kind: "email", value: email };
  }

  const mobile = s.replace(/[\s\-()]/g, "");
  if (!MOBILE_RE.test(mobile)) {
    return {
      ok: false,
      error: "Mobile must be 10–15 digits (optionally starting with +)",
    };
  }
  return { ok: true, kind: "mobile", value: mobile };
}

function validatePassword(raw) {
  const pw = String(raw || "");
  if (pw.length < 8) return { ok: false, error: "Password must be at least 8 characters" };
  if (pw.length > 128) return { ok: false, error: "Password too long (max 128)" };
  if (!/[A-Za-z]/.test(pw)) return { ok: false, error: "Password must include a letter" };
  if (!/[0-9]/.test(pw)) return { ok: false, error: "Password must include a digit" };
  return { ok: true, value: pw };
}

function validateRegister(body = {}) {
  const u = validateUsername(body.username);
  if (!u.ok) return u;
  const id = normalizeIdentifier(body.identifier);
  if (!id.ok) return id;
  const pw = validatePassword(body.password);
  if (!pw.ok) return pw;
  return { ok: true, kind: id.kind, username: u.value, identifier: id.value, password: pw.value };
}

function validateLogin(body = {}) {
  const id = normalizeIdentifier(body.identifier);
  if (!id.ok) return id;
  const pw = String(body.password || "");
  if (!pw) return { ok: false, error: "Password is required" };
  return { ok: true, kind: id.kind, identifier: id.value, password: pw };
}

module.exports = {
  EMAIL_RE,
  MOBILE_RE,
  USERNAME_RE,
  normalizeIdentifier,
  validatePassword,
  validateUsername,
  validateRegister,
  validateLogin,
};
