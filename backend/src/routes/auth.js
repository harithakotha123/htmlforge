"use strict";

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const express = require("express");

const {
  createUser,
  findUserByIdentifier,
  findUserByUsername,
  createSession,
  deleteSession,
} = require("../db");
const { validateRegister, validateLogin } = require("../validators");
const { SESSION_COOKIE } = require("../middleware/requireAuth");
const { rateLimit } = require("../middleware/rateLimit");

const router = express.Router();

// Per-IP login throttle: default 10 attempts / 5 min. Stops casual brute-forcing.
const loginThrottle = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_LOGIN_MAX) || 10,
  message: "Too many login attempts. Wait a bit before trying again.",
});
// Per-IP register throttle: default 5 / hour. Stops account spam.
const registerThrottle = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_REGISTER_MAX) || 5,
  message: "Too many sign-ups from this IP. Try again later.",
});

const SESSION_TTL_DAYS = Number(process.env.SESSION_TTL_DAYS) || 7;
const COOKIE_SECURE = String(process.env.COOKIE_SECURE).toLowerCase() === "true";
const BCRYPT_ROUNDS = 10;

function cookieOptions() {
  return {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: "lax",
    signed: true,
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: "/",
  };
}

function issueSession(res, userId) {
  const sid = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);
  createSession({ id: sid, user_id: userId, expiresAt });
  res.cookie(SESSION_COOKIE, sid, cookieOptions());
}

router.post("/register", registerThrottle, async (req, res) => {
  const v = validateRegister(req.body);
  if (!v.ok) return res.status(400).json({ error: v.error });

  if (findUserByUsername(v.username)) {
    return res.status(409).json({ error: "Username already taken" });
  }
  const existing = findUserByIdentifier(
    v.kind === "email" ? { email: v.identifier } : { mobile: v.identifier }
  );
  if (existing) {
    return res.status(409).json({
      error: v.kind === "email" ? "Email already registered" : "Mobile already registered",
    });
  }

  try {
    const password_hash = await bcrypt.hash(v.password, BCRYPT_ROUNDS);
    const user = createUser({
      email: v.kind === "email" ? v.identifier : null,
      mobile: v.kind === "mobile" ? v.identifier : null,
      username: v.username,
      password_hash,
    });
    issueSession(res, user.id);
    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        mobile: user.mobile,
        username: user.username,
      },
    });
  } catch (err) {
    console.error("[auth/register]", err);
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/login", loginThrottle, async (req, res) => {
  const v = validateLogin(req.body);
  if (!v.ok) return res.status(400).json({ error: v.error });

  try {
    const user = findUserByIdentifier(
      v.kind === "email" ? { email: v.identifier } : { mobile: v.identifier }
    );
    if (!user) return res.status(401).json({ error: "Invalid credentials" });

    const ok = await bcrypt.compare(v.password, user.password_hash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });

    issueSession(res, user.id);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        mobile: user.mobile,
        username: user.username,
      },
    });
  } catch (err) {
    console.error("[auth/login]", err);
    res.status(500).json({ error: "Login failed" });
  }
});

router.post("/logout", (req, res) => {
  if (req.session) deleteSession(req.session.sid);
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: 0 });
  res.json({ ok: true });
});

router.get("/me", (req, res) => {
  if (!req.user) return res.status(401).json({ error: "Not authenticated" });
  res.json({ user: req.user });
});

module.exports = router;
