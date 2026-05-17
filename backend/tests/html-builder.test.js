"use strict";

const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const { buildInlineHtml } = require("../src/htmlBuilder");

describe("buildInlineHtml — fragment wrapping", () => {
  test("wraps a bare fragment in a full document", () => {
    const out = buildInlineHtml({ html: "<h1>hi</h1>" });
    assert.match(out, /^<!doctype html>/i);
    assert.match(out, /<html lang="en">/);
    assert.match(out, /<body>[\s\S]*<h1>hi<\/h1>[\s\S]*<\/body>/);
  });

  test("injects reset CSS and viewport meta", () => {
    const out = buildInlineHtml({ html: "<h1>hi</h1>" });
    assert.match(out, /<meta charset="utf-8">/);
    assert.match(out, /<meta name="viewport"/);
    assert.match(out, /html,body\{margin:0;padding:0;}/);
  });

  test("inlines user CSS in <style> tag", () => {
    const out = buildInlineHtml({ html: "<h1>x</h1>", css: "h1 { color: red }" });
    assert.match(out, /<style>\s*h1 \{ color: red \}\s*<\/style>/);
  });

  test("inlines user JS in <script> tag before </body>", () => {
    const out = buildInlineHtml({ html: "<h1>x</h1>", js: "console.log(1)" });
    assert.match(out, /<script>\s*console\.log\(1\)\s*<\/script>/);
    // script must come BEFORE </body>
    const scriptIdx = out.indexOf("<script>");
    const bodyEndIdx = out.indexOf("</body>");
    assert.ok(scriptIdx > 0 && scriptIdx < bodyEndIdx);
  });

  test("empty css produces no empty <style>", () => {
    const out = buildInlineHtml({ html: "<h1>x</h1>", css: "" });
    assert.ok(!out.includes("<style>\n\n</style>"));
  });

  test("empty js produces no empty <script>", () => {
    const out = buildInlineHtml({ html: "<h1>x</h1>", js: "" });
    assert.ok(!out.includes("<script>\n\n</script>"));
  });
});

describe("buildInlineHtml — full document passthrough", () => {
  test("recognises <!doctype html> and injects style into <head>", () => {
    const input = '<!doctype html><html><head><title>T</title></head><body><p>x</p></body></html>';
    const out = buildInlineHtml({ html: input, css: "p { color: blue }" });
    assert.match(out, /<!doctype html>/);
    assert.match(out, /<style>\s*p \{ color: blue \}\s*<\/style>/);
    // style ends up before </head>
    const styleIdx = out.indexOf("<style>");
    const headEndIdx = out.indexOf("</head>");
    assert.ok(styleIdx > 0 && styleIdx < headEndIdx);
  });

  test("recognises <html>... without doctype", () => {
    const input = '<html><head></head><body><p>x</p></body></html>';
    const out = buildInlineHtml({ html: input, js: "var a=1;" });
    assert.match(out, /<script>\s*var a=1;\s*<\/script>/);
  });

  test("injects head section if missing", () => {
    const input = '<html><body><p>x</p></body></html>';
    const out = buildInlineHtml({ html: input, css: "p{}" });
    assert.match(out, /<head>[\s\S]*<style>/);
  });

  test("appends script when </body> is missing", () => {
    const input = '<html><body><p>x</p>';
    const out = buildInlineHtml({ html: input, js: "1+1" });
    assert.match(out, /<script>\s*1\+1\s*<\/script>/);
  });
});

describe("buildInlineHtml — security & escaping", () => {
  // The contract: nothing inside the *user JS* should be able to terminate the
  // surrounding <script> block. The rewriter is case-insensitive (replaces both
  // </script and </SCRIPT) and replaces with a lowercase \-escaped form.
  function extractScriptBody(out) {
    const m = out.match(/<script>\s*([\s\S]*?)\s*<\/script>/);
    return m ? m[1] : "";
  }

  test("escapes </script in user JS so it can't break out of inlined block", () => {
    const out = buildInlineHtml({
      html: "<h1>x</h1>",
      js: 'var s = "</script><img src=x onerror=alert(1)>";',
    });
    const body = extractScriptBody(out);
    // No </script of any case may appear inside the script body.
    assert.ok(!/<\/script/i.test(body), "user JS must not contain </script after escape");
    // The escape token <\/script must appear (this is what neutralises it).
    assert.match(body, /<\\\/script/i);
  });

  test("case-insensitive </SCRIPT also rewritten (any case is neutralised)", () => {
    const out = buildInlineHtml({
      html: "<h1>x</h1>",
      js: 'var s = "</SCRIPT>";',
    });
    const body = extractScriptBody(out);
    assert.ok(!/<\/script/i.test(body), "any case of </script must be neutralised");
  });

  test("doesn't rewrite </script in CSS (only the user JS path is escaped)", () => {
    const out = buildInlineHtml({
      html: "<h1>Hello</h1>",
      css: "/* </script> harmless in CSS */ h1 { color: red }",
    });
    // The </script literal in CSS is left alone (it's inside <style>, not <script>)
    assert.match(out, /<style>[\s\S]*<\/script>[\s\S]*<\/style>/);
  });
});

describe("buildInlineHtml — input shape", () => {
  test("works with all empty inputs", () => {
    const out = buildInlineHtml({});
    assert.match(out, /<!doctype html>/i);
    assert.match(out, /<body>[\s\S]*<\/body>/);
  });

  test("works with undefined keys", () => {
    const out = buildInlineHtml({ html: undefined, css: undefined, js: undefined });
    assert.match(out, /<!doctype html>/i);
  });

  test("trims whitespace before detecting doctype", () => {
    const input = "   \n  <!doctype html><html><body>x</body></html>";
    const out = buildInlineHtml({ html: input });
    // Should not double-wrap
    assert.equal((out.match(/<!doctype html>/gi) || []).length, 1);
  });
});
