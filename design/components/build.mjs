import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(join(root, file), "utf8");

const tokens = read("tokens.css");
const pageCss = read("preview.css");
const pageJs = read("preview.js");
const template = read("_template.html");

const kitDir = join(root, "kit");
const files = Object.fromEntries(
  readdirSync(kitDir)
    .filter((name) => name.endsWith(".vue"))
    .sort()
    .map((name) => [name, readFileSync(join(kitDir, name), "utf8")])
);

const payload = JSON.stringify({ tokens, files })
  .replace(/</g, "\\u003c")
  .replace(/\u2028/g, "\\u2028")
  .replace(/\u2029/g, "\\u2029");

const html = template
  .replace("/*__TOKENS__*/", () => tokens)
  .replace("/*__PAGE_CSS__*/", () => pageCss)
  .replace("/*__SOURCES__*/", () => `window.__KIT_SOURCES__ = ${payload};`)
  .replace("/*__PAGE_JS__*/", () => pageJs);

writeFileSync(join(root, "index.html"), html);

const lines = Object.entries(files).reduce((total, [, code]) => total + code.split("\n").length, 0);
console.log(
  `index.html built · ${(Buffer.byteLength(html) / 1024).toFixed(1)} kB · ` +
    `${Object.keys(files).length} SFC · ${lines} source lines`
);
