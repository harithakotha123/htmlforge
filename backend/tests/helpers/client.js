"use strict";

// Cookie-jar HTTP client built on top of Node's fetch. Each instance persists
// Set-Cookie values across requests so we can test the post-login flow.
function createClient(baseUrl) {
  const cookies = new Map(); // name → value (signed-cookie string, intact)

  function cookieHeader() {
    if (cookies.size === 0) return undefined;
    return Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  function absorbSetCookie(setCookieValue) {
    if (!setCookieValue) return;
    // Node's fetch may return Set-Cookie as a string OR as a getSetCookie() array.
    const list = Array.isArray(setCookieValue) ? setCookieValue : [setCookieValue];
    for (const raw of list) {
      const firstPair = raw.split(";")[0];
      const idx = firstPair.indexOf("=");
      if (idx < 0) continue;
      const name = firstPair.slice(0, idx).trim();
      const value = firstPair.slice(idx + 1).trim();
      if (value === "" || /Max-Age=0/i.test(raw) || /Expires=Thu, 01 Jan 1970/i.test(raw)) {
        cookies.delete(name);
      } else {
        cookies.set(name, value);
      }
    }
  }

  async function request(method, p, { json, form, headers, raw } = {}) {
    const url = baseUrl + p;
    const hdrs = { ...(headers || {}) };
    const ch = cookieHeader();
    if (ch) hdrs.cookie = ch;

    let body;
    if (json !== undefined) {
      body = JSON.stringify(json);
      hdrs["content-type"] = "application/json";
    } else if (form !== undefined) {
      body = form;
      // FormData / URLSearchParams sets its own header
    }

    const res = await fetch(url, { method, headers: hdrs, body, redirect: "manual" });
    // Collect Set-Cookie (Node fetch exposes getSetCookie on the headers).
    if (typeof res.headers.getSetCookie === "function") {
      absorbSetCookie(res.headers.getSetCookie());
    } else {
      absorbSetCookie(res.headers.get("set-cookie"));
    }

    if (raw) return res;

    const ct = res.headers.get("content-type") || "";
    let bodyParsed = null;
    if (ct.includes("application/json")) {
      try { bodyParsed = await res.json(); } catch (_) {}
    } else if (ct.startsWith("text/")) {
      bodyParsed = await res.text();
    } else {
      bodyParsed = Buffer.from(await res.arrayBuffer());
    }
    return { status: res.status, headers: res.headers, body: bodyParsed };
  }

  return {
    get: (p, opts) => request("GET", p, opts),
    post: (p, opts) => request("POST", p, opts),
    delete: (p, opts) => request("DELETE", p, opts),
    cookies: () => Object.fromEntries(cookies),
    clearCookies: () => cookies.clear(),
  };
}

module.exports = { createClient };
