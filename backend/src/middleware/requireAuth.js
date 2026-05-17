"use strict";

const { findActiveSession } = require("../db");

const SESSION_COOKIE = "hf_sid";

function readSession(req) {
  const sid = req.signedCookies && req.signedCookies[SESSION_COOKIE];
  if (!sid) return null;
  const row = findActiveSession(sid);
  if (!row) return null;
  return {
    sid,
    user: {
      id: row.user_id,
      email: row.email,
      mobile: row.mobile,
      username: row.username,
    },
  };
}

function attachUser(req, _res, next) {
  const s = readSession(req);
  req.session = s;
  req.user = s ? s.user : null;
  next();
}

function requireAuthJson(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Not authenticated" });
  next();
}

function requireAuthHtml(req, res, next) {
  if (!req.user) return res.redirect("/login.html");
  next();
}

module.exports = {
  SESSION_COOKIE,
  attachUser,
  requireAuthJson,
  requireAuthHtml,
};
