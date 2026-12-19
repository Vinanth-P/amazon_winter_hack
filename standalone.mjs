// Reuse the release bundles, including the exact fonts and the same engine.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync("dist/index.html", "utf8");
const [, entry] = html.match(/src="(\/assets\/[^"]+\.js)"/);
const [, sheet] = html.match(/href="(\/assets\/[^"]+\.css)"/);
const result = await build({
  entryPoints: ["dist" + entry],
  write: false,
  bundle: true,
  format: "iife",
  minify: true,
});
const css = readFileSync("dist" + sheet, "utf8").replace(
  /url\(["']?(\/assets\/[\w.-]+\.(woff2?))["']?\)/g,
  (_, url, type) =>
    "url(data:font/" +
    type +
    ";base64," +
    readFileSync("dist" + url).toString("base64") +
    ")",
);
if (css.includes("/assets/")) throw Error("A stylesheet dependency is missing");
const script = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
writeFileSync(
  "dist/practice.html",
  `<!doctype html>
<html lang="en" data-theme="day"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; img-src data:; font-src data:; object-src 'none'; base-uri 'none'">
<title>Blanket Run · Practice</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${readFileSync("logo.svg").toString("base64")}">
<style>${css}</style></head><body><div id="root"></div>
<script>${script}</script></body></html>`,
);
console.log("Standalone practice saved in dist/practice.html");
