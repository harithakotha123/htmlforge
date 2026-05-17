"use strict";

function escapeForScript(js) {
  return String(js || "").replace(/<\/script/gi, "<\\/script");
}

function buildInlineHtml({ html = "", css = "", js = "" }) {
  const trimmed = String(html || "").trim();
  const isFullDoc = /<html[\s>]/i.test(trimmed) || /^<!doctype/i.test(trimmed);

  const styleTag = css ? `<style>\n${css}\n</style>` : "";
  const scriptTag = js ? `<script>\n${escapeForScript(js)}\n</script>` : "";

  if (isFullDoc) {
    let out = trimmed;
    if (styleTag) {
      out = /<\/head>/i.test(out)
        ? out.replace(/<\/head>/i, `${styleTag}\n</head>`)
        : out.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${styleTag}</head>`);
    }
    if (scriptTag) {
      out = /<\/body>/i.test(out)
        ? out.replace(/<\/body>/i, `${scriptTag}\n</body>`)
        : out + scriptTag;
    }
    return out;
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>HTMLForge render</title>
<style>html,body{margin:0;padding:0;}</style>
${styleTag}
</head>
<body>
${trimmed}
${scriptTag}
</body>
</html>`;
}

module.exports = { buildInlineHtml };
