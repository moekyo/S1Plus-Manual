#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const readArg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const inputPath = path.resolve(repoRoot, readArg("--input", "S1Plus.js"));
const outputPath = path.resolve(
  repoRoot,
  readArg("--output", "dist/S1Plus.user.js")
);
const terserVersion = readArg("--terser", "5.44.0");
const source = fs.readFileSync(inputPath, "utf8");
const headerMatch = source.match(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\r?\n/);
if (!headerMatch) {
  throw new Error(`Userscript metadata block not found in ${inputPath}`);
}
const header = headerMatch[0];
const body = source.slice(header.length);
// 本地开发版用一次点击的隐藏命中区；发布产物回落为原来的悬停 5 秒圆点入口。
// 用正则匹配声明，格式化（空格 / 换行）不影响翻转，但仍要求全文件恰好一处。
const DEBUG_ENTRY_FLAG_DEV_PATTERN =
  /const\s+S1P_DEBUG_ENTRY_QUICK_ACCESS\s*=\s*true\s*;/g;
const DEBUG_ENTRY_FLAG_RELEASE =
  "const S1P_DEBUG_ENTRY_QUICK_ACCESS = false;";
const debugEntryFlagCount = (body.match(DEBUG_ENTRY_FLAG_DEV_PATTERN) || [])
  .length;
if (debugEntryFlagCount !== 1) {
  throw new Error(
    `expected exactly one "const S1P_DEBUG_ENTRY_QUICK_ACCESS = true;" in ` +
      `${inputPath} (found ${debugEntryFlagCount}); the release build flips ` +
      "this flag to drop the quick debug entry"
  );
}
const releaseBody = body.replace(
  DEBUG_ENTRY_FLAG_DEV_PATTERN,
  DEBUG_ENTRY_FLAG_RELEASE
);
const result = spawnSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["--yes", `terser@${terserVersion}`, "--compress", "--format", "comments=false"],
  { input: releaseBody, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }
);
if (result.status !== 0) {
  process.stderr.write(result.stderr || "");
  throw new Error(`Terser failed with exit code ${result.status}`);
}
const minified = `${header}\n${result.stdout.trim()}\n`;
if (
  minified.includes("s1p-debug-footer-entry") ||
  minified.includes("data-s1p-debug-entry")
) {
  throw new Error(
    "release artifact still contains the quick debug entry; " +
      "terser should fold it away once S1P_DEBUG_ENTRY_QUICK_ACCESS is false"
  );
}
if (!minified.includes("s1p-debug-console-dot")) {
  throw new Error(
    "release artifact lost the hover debug entry (s1p-debug-console-dot); " +
      "the published build must keep the original hover + click entry"
  );
}
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, minified, "utf8");
const check = spawnSync(process.execPath, ["--check", outputPath], {
  encoding: "utf8",
});
if (check.status !== 0) {
  process.stderr.write(check.stderr || "");
  throw new Error("Minified artifact failed node --check");
}
const headerVersion = header.match(/^\/\/ @version\s+(.+)$/m)?.[1]?.trim();
if (!headerVersion) {
  throw new Error("Minified artifact header is missing @version");
}
console.log(
  `[release-artifact] ${path.relative(repoRoot, outputPath)}: ` +
  `${Buffer.byteLength(minified)} bytes (source ${Buffer.byteLength(source)}), ` +
  `@version ${headerVersion}`
);
