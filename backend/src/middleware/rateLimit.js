"use strict";

// Tiny in-memory rate limiter (no deps). Sliding-window: each request records
// its timestamp under a key (default = client IP); requests beyond `max` per
// `windowMs` get 429.
//
// Intentionally simple — fine for single-instance deploys. If we ever go
// multi-instance, swap in @upstash/ratelimit or express-rate-limit + redis.
function rateLimit({
  windowMs,
  max,
  key = (req) => req.ip || "unknown",
  message = "Too many requests, please try again later.",
} = {}) {
  if (!windowMs || !max) throw new Error("rateLimit needs windowMs + max");
  const hits = new Map(); // key → number[] (timestamps ms)
  const sweep = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, arr] of hits) {
      const fresh = arr.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(k);
      else hits.set(k, fresh);
    }
  }, Math.max(windowMs, 30_000));
  sweep.unref();

  return function rateLimitMiddleware(req, res, next) {
    const k = key(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const arr = (hits.get(k) || []).filter((t) => t > cutoff);
    if (arr.length >= max) {
      const retryMs = arr[0] + windowMs - now;
      res.setHeader("Retry-After", Math.ceil(retryMs / 1000));
      return res.status(429).json({ error: message });
    }
    arr.push(now);
    hits.set(k, arr);
    next();
  };
}

module.exports = { rateLimit };
