#!/usr/bin/env node
/**
 * make-deploy.mjs — build the deploy package from the allowlist (tools/deploy-manifest.txt).
 *
 *   npm run deploy:pack            build CSS, check, copy the allowed files to dist/ (cleaned first)
 *   npm run deploy:pack -- --check check only (no build, no copy), e.g. before a commit
 *
 * Why: the web root must hold the browser-facing files only. Mirroring the repo root would publish .git,
 * node_modules, docs, tools and the internal notes. Only git-tracked files that the manifest lists are
 * packed (plus the gitignored css/axing.min.css build output). The check fails when something the app loads
 * is not listed, a listed file is missing/untracked, or one file is referenced with different ?v= versions.
 * Local only — nothing is uploaded.
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");
const BUILD_OUTPUT = "css/axing.min.css";   // gitignored, built by `npm run build`
const errors = [], warnings = [];

// --- build output (not in --check: fresh CSS is only needed for the copy) ---------------------------
if (!checkOnly) {
  execSync("npm run build", { cwd: root, stdio: "inherit" });
}

// --- allowlist ∩ git-tracked files (+ the build output) ----------------------------------------------
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const trackedSet = new Set(tracked);
const patterns = fs.readFileSync(path.join(root, "tools/deploy-manifest.txt"), "utf8")
  .split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith("#"));
const selected = new Set();
for (const pat of patterns) {
  let matches = [];
  if (pat.includes("*")) {
    const m = pat.match(/^([^*]+)\/\*(\.[A-Za-z0-9]+)$/);
    if (!m) { errors.push(`unsupported pattern "${pat}" (use dir/*.ext)`); continue; }
    const [, dir, ext] = m;
    matches = tracked.filter(f => path.posix.dirname(f) === dir && f.endsWith(ext));
    if (!matches.length) errors.push(`pattern "${pat}" matches no tracked file`);
  } else if (trackedSet.has(pat) || (pat === BUILD_OUTPUT && fs.existsSync(path.join(root, pat)))) {
    matches = [pat];
  } else {
    errors.push(fs.existsSync(path.join(root, pat)) ? `"${pat}" exists but is not tracked by git` : `"${pat}" not found`);
  }
  matches.forEach(f => selected.add(f));
}

// --- references: everything the app loads must be listed ---------------------------------------------
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const need = (file, from) => {
  const f = path.posix.normalize(file);
  if (!selected.has(f)) errors.push(`${from} references "${f}", which is not in the deploy manifest`);
};
const localRef = u => u && !/^(https?:|mailto:|data:|#|\/\/|javascript:)/.test(u);

// HTML pages: src / href (data-i18n-href etc. are dictionary keys, excluded by the lookbehind)
const pages = [...selected].filter(f => f.endsWith(".html"));
const versions = new Map();   // asset path -> Set of ?v= values across pages
for (const page of pages) {
  for (const m of read(page).matchAll(/(?<![-\w])(?:src|href)="([^"]+)"/g)) {
    if (!localRef(m[1])) continue;
    const [u, q] = m[1].split("?");
    const clean = u.split("#")[0];
    if (!clean) continue;
    need(clean, page);
    const v = q?.match(/v=([\w.]+)/)?.[1];
    if (v) { const k = path.posix.normalize(clean); (versions.get(k) ?? versions.set(k, new Set()).get(k)).add(v); }
  }
}
for (const [f, vs] of versions) if (vs.size > 1) errors.push(`"${f}" is loaded with different ?v= values: ${[...vs].join(", ")}`);

// JS: runtime fetches / XHR and asset paths written into markup
for (const f of selected) {
  if (!f.startsWith("js/") || !f.endsWith(".js") || f.endsWith(".min.js")) continue;
  const src = read(f);
  for (const m of src.matchAll(/\bfetch\(\s*"([^"?]+)"/g)) if (localRef(m[1])) need(m[1], f);
  for (const m of src.matchAll(/"((?:logos|css|fonts|lang|satdb)\/[^"?#]+\.[a-z0-9]+)"/g)) need(m[1], f);
}
// CSS: relative url() targets (fonts), data URIs excluded
for (const f of selected) {
  if (!f.startsWith("css/") || !f.endsWith(".css")) continue;
  for (const m of read(f).matchAll(/url\(\s*["']?([^)"']+)/g))
    if (localRef(m[1]) && !m[1].startsWith("%23")) need(path.posix.join(path.posix.dirname(f), m[1].split(/[?#]/)[0]), f);
}
// manifest icons
for (const ic of JSON.parse(read("manifest.webmanifest")).icons ?? []) need(ic.src.replace(/^\.?\//, ""), "manifest.webmanifest");

// --- hygiene ------------------------------------------------------------------------------------------
for (const f of selected) {
  if (f.split("/").some(s => s.startsWith("."))) errors.push(`"${f}" is a dotfile — never deploy`);
  if (/\.(md|mjs|map|env|pem|key|sh|bak)$/i.test(f) || /(^|\/)package(-lock)?\.json$/.test(f)) errors.push(`"${f}" must not ship`);
}

// --- result ---------------------------------------------------------------------------------------------
const files = [...selected].sort();
const size = files.reduce((a, f) => a + fs.statSync(path.join(root, f)).size, 0);
if (errors.length) {
  console.error("deploy check failed:\n" + errors.map(e => "  ✗ " + e).join("\n"));
  process.exit(1);
}
warnings.forEach(w => console.warn("  ! " + w));
if (checkOnly) { console.log(`deploy check ok — ${files.length} files, ${(size / 1024).toFixed(0)} KB`); process.exit(0); }

const dist = path.join(root, "dist");
fs.rmSync(dist, { recursive: true, force: true });
for (const f of files) {
  fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
  fs.copyFileSync(path.join(root, f), path.join(dist, f));
}
console.log(`dist/ built — ${files.length} files, ${(size / 1024).toFixed(0)} KB`);
