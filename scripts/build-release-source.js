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
  readArg("--output", "dist/S1Plus.release.js")
);
const source = fs.readFileSync(inputPath, "utf8");
const headerMatch = source.match(
  /^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\r?\n/
);
if (!headerMatch) {
  throw new Error(`Userscript metadata block not found in ${inputPath}`);
}
const header = headerMatch[0];
const body = source.slice(header.length);

// 本地开发版用一次点击的隐藏命中区；发布源做单点字符串替换翻成 false，
// 保持 100% 可读源码直发 Greasy Fork，回落到原来的悬停 5 秒圆点入口。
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
      "this flag to false"
  );
}

const releaseSource =
  header + body.replace(DEBUG_ENTRY_FLAG_DEV_PATTERN, DEBUG_ENTRY_FLAG_RELEASE);

if (/const\s+S1P_DEBUG_ENTRY_QUICK_ACCESS\s*=\s*true\s*;/.test(releaseSource)) {
  throw new Error("release source still has S1P_DEBUG_ENTRY_QUICK_ACCESS = true");
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, releaseSource, "utf8");

const check = spawnSync(process.execPath, ["--check", outputPath], {
  encoding: "utf8",
});
if (check.status !== 0) {
  process.stderr.write(check.stderr || "");
  throw new Error("Release source failed node --check");
}

const headerVersion = header.match(/^\/\/ @version\s+(.+)$/m)?.[1]?.trim();
if (!headerVersion) {
  throw new Error("Release source header is missing @version");
}

console.log(
  `[release-source] ${path.relative(repoRoot, outputPath)}: ` +
    `${Array.from(releaseSource).length} chars / ${Buffer.byteLength(releaseSource)} bytes, ` +
    `@version ${headerVersion}`
);
