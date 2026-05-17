"use strict";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_RE = /^\+?[0-9]{10,15}$/;

function classifyIdentifier(raw) {
  const s = String(raw || "").trim();
  if (!s) return { ok: false, error: "Enter email or mobile" };
  if (s.includes("@")) {
    if (!EMAIL_RE.test(s.toLowerCase())) return { ok: false, error: "Invalid email" };
    return { ok: true, kind: "email", value: s.toLowerCase() };
  }
  const mobile = s.replace(/[\s\-()]/g, "");
  if (!MOBILE_RE.test(mobile)) return { ok: false, error: "Mobile must be 10–15 digits (optionally +)" };
  return { ok: true, kind: "mobile", value: mobile };
}

function checkPassword(pw) {
  pw = String(pw || "");
  if (pw.length < 8) return { ok: false, error: "At least 8 characters" };
  if (pw.length > 128) return { ok: false, error: "Too long (max 128)" };
  if (!/[A-Za-z]/.test(pw)) return { ok: false, error: "Must include a letter" };
  if (!/[0-9]/.test(pw)) return { ok: false, error: "Must include a digit" };
  return { ok: true };
}

function checkUsername(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return { ok: false, error: "Username is required" };
  if (s.length < 3) return { ok: false, error: "At least 3 characters" };
  if (s.length > 30) return { ok: false, error: "Too long (max 30)" };
  if (!/^[a-z][a-z0-9._-]*$/.test(s)) {
    return { ok: false, error: "Start with a letter; only letters, digits, . _ -" };
  }
  return { ok: true, value: s };
}

window.HFValid = { classifyIdentifier, checkPassword, checkUsername };
