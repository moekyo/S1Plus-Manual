#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");

// 1. Verify src/ <-> root generated artifacts (S1Plus.js, S1Plus-UI.lib.js) are byte-for-byte in sync
//    and all 25 test hooks are intact.
const buildCheck = spawnSync(
  process.execPath,
  ["scripts/build-src.mjs", "--check"],
  { cwd: repoRoot, encoding: "utf8" }
);
assert.equal(
  buildCheck.status,
  0,
  `scripts/build-src.mjs --check failed:\n${buildCheck.stderr || buildCheck.stdout}`
);

// 1b. Verify all extracted modules under src/shared/, src/main/, and src/ui-lib/ declare or import every non-global identifier.
const boundaryCheck = spawnSync(
  process.execPath,
  ["scripts/check-module-boundaries.js"],
  { cwd: repoRoot, encoding: "utf8" }
);
assert.equal(
  boundaryCheck.status,
  0,
  `scripts/check-module-boundaries.js failed:\n${boundaryCheck.stderr || boundaryCheck.stdout}`
);

// 1b-2. 模块可变绑定必须走访问器：入口不得把模块出口解构为 const 后再赋值
//       （否则真机点开设置页会抛 TypeError: Assignment to constant variable）。
const mutabilityCheck = spawnSync(
  process.execPath,
  ["scripts/check-module-mutability.js"],
  { cwd: repoRoot, encoding: "utf8" }
);
assert.equal(
  mutabilityCheck.status,
  0,
  `scripts/check-module-mutability.js failed:\n${mutabilityCheck.stderr || mutabilityCheck.stdout}`
);

// 1c. Verify both generated artifacts start with // ==UserScript== metadata block on line 1,
//     and S1Plus-UI.lib.js metadata contains no forbidden @grant/@resource/@match directives.
const metadataBlockRe = /^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\r?\n/;
for (const artifactFile of ["S1Plus.js", "S1Plus-UI.lib.js"]) {
  const content = fs.readFileSync(path.join(repoRoot, artifactFile), "utf8");
  const match = content.match(metadataBlockRe);
  assert.ok(match, `${artifactFile} 元数据块必须位于文件首行`);
  if (artifactFile === "S1Plus-UI.lib.js") {
    assert.doesNotMatch(
      match[0],
      /^\/\/ @(?:grant|resource|match)\b/m,
      "S1Plus-UI.lib.js 元数据块禁止包含 @grant/@resource/@match"
    );
  }
}

// 2. Verify 4-way version lock across source-of-truth files:
//    src/main/header.txt (@version + @require), src/ui-lib/header.txt (@version),
//    src/main/index.js (SCRIPT_VERSION), and package.json (version).
const mainHeader = fs.readFileSync(path.join(repoRoot, "src/main/header.txt"), "utf8");
const uiLibHeader = fs.readFileSync(path.join(repoRoot, "src/ui-lib/header.txt"), "utf8");
const mainEntry = fs.readFileSync(path.join(repoRoot, "src/main/index.js"), "utf8");
const pkgJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));

const mainHeaderVersion = mainHeader.match(/^\/\/ @version\s+(\S+)/m)?.[1];
const uiLibHeaderVersion = uiLibHeader.match(/^\/\/ @version\s+(\S+)/m)?.[1];
const requireMatch = mainHeader.match(/^\/\/ @require\s+https:\/\/update\.greasyfork\.org\/scripts\/\d+\/(\d+(?:\.\d+)*)\/((?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})+\.js)\s*$/m);
const requireVersion = requireMatch?.[1];
const requireFile = requireMatch?.[2]
  ? decodeURIComponent(requireMatch[2])
  : undefined;
const scriptVersion = mainEntry.match(/const SCRIPT_VERSION = "([^"]+)";/)?.[1];
const scriptReleaseDate = mainEntry.match(/const SCRIPT_RELEASE_DATE = "([^"]+)";/)?.[1];

assert.ok(mainHeaderVersion, "src/main/header.txt missing @version");
assert.equal(uiLibHeaderVersion, mainHeaderVersion, "src/ui-lib/header.txt @version must match src/main/header.txt");
assert.ok(requireVersion, "src/main/header.txt @require must pin a Greasy Fork version segment");
if (/^\d+\.\d+\.\d+$/.test(requireVersion)) {
  assert.equal(requireVersion, mainHeaderVersion, "src/main/header.txt @require semver must match @version");
}
assert.ok(
  requireFile === "S1Plus-UI.lib.js" || requireFile === "S1Plus UI Library.js",
  "src/main/header.txt @require must target the S1Plus UI Library"
);
assert.equal(scriptVersion, mainHeaderVersion, "src/main/index.js SCRIPT_VERSION must match @version");
assert.match(scriptReleaseDate || "", /^\d{4}-\d{2}-\d{2}$/, "src/main/index.js SCRIPT_RELEASE_DATE must be YYYY-MM-DD");
assert.equal(pkgJson.version, mainHeaderVersion, "package.json version must match @version");

// 3. Verify theme delete-hover icon asset wiring is never silently dropped (MAJOR 2 guardrail).
assert.match(
  mainEntry,
  /configureThemeAssets\(\{\s*deleteHoverIcon:\s*SVG_ICON_DELETE_HOVER\s*\}\);/,
  "src/main/index.js must wire SVG_ICON_DELETE_HOVER into configureThemeAssets()"
);

console.log(
  `[test-src-artifact-sync] OK: src/ <-> root artifacts synced, 5-point version=${mainHeaderVersion} aligned, theme asset wiring intact`
);
