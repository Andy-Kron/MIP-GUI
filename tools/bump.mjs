#!/usr/bin/env node
/**
 * bump.mjs — raise the UI version and write it into every ?v= of the HTML pages.
 *
 *   npm run bump                    5.03.01 -> 5.03.02
 *   npm run bump -- --set 5.04.01   new firmware version
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = path.join(root, "js/mip.version.js");
const source = fs.readFileSync(file, "utf8");
const current = source.match(/MIP_VERSION = "(\d+\.\d{2}\.\d{2,})"/)?.[1];
if (!current) throw new Error("no MIP_VERSION in js/mip.version.js");

const at = process.argv.indexOf("--set");
let next = process.argv[at + 1];
if (at < 0) {
  const [major, minor, build] = current.split(".");
  next = `${major}.${minor}.${String(+build + 1).padStart(2, "0")}`;
}
if (!/^\d+\.\d{2}\.\d{2,}$/.test(next ?? "")) throw new Error("version must look like 5.03.01");

fs.writeFileSync(file, source.replace(`"${current}"`, `"${next}"`));
for (const page of fs.readdirSync(root).filter((f) => f.endsWith(".html"))) {
  const p = path.join(root, page);
  const html = fs.readFileSync(p, "utf8");
  const out = html.replace(/\?v=[\d.]+/g, `?v=${next}`);
  if (out !== html) fs.writeFileSync(p, out);
}
console.log(`${current} -> ${next}`);
