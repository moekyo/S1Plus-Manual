#!/usr/bin/env node
"use strict";

/**
 * Verifies that the readable main script (S1Plus.js / --source) and UI Library
 * (S1Plus-UI.lib.js) are safe to publish to Greasy Fork:
 * - both files have valid ==UserScript== headers and matching X.Y.Z @version
 * - S1Plus.js @require pins the exact same version on Greasy Fork with a numeric script ID
 * - Greasy Fork payload ceiling (both characters and UTF-8 bytes <= 2,097,152) on each file
 * - no sourceMappingURL / sourceURL / inline Base64 regressions on either file
 * - S1Plus-UI.lib.js has no @grant / @resource / @match and strictly 1 top-level declaration
 * - `node --check` and zero top-level declaration intersection pass
 */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const {
  checkLibsAndMainScope,
  extractTopLevelDeclarations,
} = require("./check-top-level-scope");

const repoRoot = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const readArg = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const readMultiArg = (name) => {
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === name && args[i + 1]) {
      values.push(args[i + 1]);
      i += 1;
    }
  }
  return values;
};

const sourcePath = path.resolve(repoRoot, readArg("--source", "S1Plus.js"));
const libArgs = readMultiArg("--lib");
const checkLibsOnly = args.includes("--check-libs-only");
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_CHARACTERS = 2 * 1024 * 1024;

const fail = (message) => {
  console.error(`[check-release-artifact] FAIL: ${message}`);
  process.exit(1);
};

const readUserscriptHeader = (file, source) => {
  const match = source.match(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\r?\n/);
  if (!match) {
    fail(`userscript metadata block not found: ${path.relative(repoRoot, file)}`);
  }
  return match[0];
};

// Enforce src/ <-> generated root artifact byte-for-byte sync when checking default artifacts.
const isCheckingDefaultArtifacts =
  sourcePath === path.resolve(repoRoot, "S1Plus.js") && libArgs.length === 0;
if (isCheckingDefaultArtifacts) {
  const buildCheck = spawnSync(
    process.execPath,
    ["scripts/build-src.mjs", "--check"],
    { cwd: repoRoot, encoding: "utf8" }
  );
  if (buildCheck.status !== 0) {
    process.stderr.write(buildCheck.stderr || buildCheck.stdout || "");
    fail("src/ and generated root artifacts are out of sync (scripts/build-src.mjs --check failed)");
  }
  const boundaryCheck = spawnSync(
    process.execPath,
    ["scripts/check-module-boundaries.js"],
    { cwd: repoRoot, encoding: "utf8" }
  );
  if (boundaryCheck.status !== 0) {
    process.stderr.write(boundaryCheck.stderr || boundaryCheck.stdout || "");
    fail("extracted modules have undeclared free identifiers (scripts/check-module-boundaries.js failed)");
  }

  // 模块可变绑定必须走访问器：解构为 const 后再赋值会在真机抛
  // `TypeError: Assignment to constant variable`（Phase 4.4 曾真实发生）。
  const mutabilityCheck = spawnSync(
    process.execPath,
    ["scripts/check-module-mutability.js"],
    { cwd: repoRoot, encoding: "utf8" }
  );
  if (mutabilityCheck.status !== 0) {
    process.stderr.write(mutabilityCheck.stderr || mutabilityCheck.stdout || "");
    fail("module-bound const bindings are mutated (scripts/check-module-mutability.js failed)");
  }
}

try {
  const scopeResult = checkLibsAndMainScope({
    sourcePath,
    libPaths: libArgs,
    runSyntax: true,
    rootDir: repoRoot,
  });
  if (checkLibsOnly) {
    const mainSyntax = spawnSync(
      process.execPath,
      ["--check", path.relative(repoRoot, sourcePath)],
      { cwd: repoRoot, encoding: "utf8" }
    );
    if (mainSyntax.status !== 0) {
      process.stderr.write(mainSyntax.stderr || "");
      fail(`${path.relative(repoRoot, sourcePath)} failed node --check`);
    }
    console.log(
      `[check-release-artifact] OK (libs-only): ` +
        `${path.relative(repoRoot, sourcePath)} (${scopeResult.mainCharacters} chars) + ` +
        `${scopeResult.effectiveLibPaths.length} lib(s), 0 top-level declaration collisions`
    );
    process.exit(0);
  }
} catch (err) {
  fail(err.message);
}

const checkFileSafety = (label, filePath, code) => {
  const bytes = Buffer.byteLength(code);
  const characters = Array.from(code).length;
  if (bytes > MAX_BYTES) {
    fail(`${label} is ${bytes} bytes > ${MAX_BYTES} byte ceiling`);
  }
  if (characters > MAX_CHARACTERS) {
    fail(`${label} is ${characters} characters > ${MAX_CHARACTERS} Greasy Fork ceiling`);
  }
  if (/sourceMappingURL|sourceURL/.test(code)) {
    fail(`${label} contains a sourceMappingURL/sourceURL reference`);
  }
  if (/base64/i.test(code)) {
    fail(`${label} contains inline Base64 content`);
  }
  const syntaxCheck = spawnSync(
    process.execPath,
    ["--check", path.relative(repoRoot, filePath)],
    { cwd: repoRoot, encoding: "utf8" }
  );
  if (syntaxCheck.status !== 0) {
    process.stderr.write(syntaxCheck.stderr || "");
    fail(`${label} failed node --check`);
  }
  return { bytes, characters };
};

const source = fs.readFileSync(sourcePath, "utf8");
const sourceHeader = readUserscriptHeader(sourcePath, source);
const sourceVersion = sourceHeader.match(/^\/\/ @version\s+(.+)$/m)?.[1]?.trim();
if (!sourceVersion) {
  fail("missing @version in main script metadata");
}
if (!/^\d+\.\d+\.\d+$/.test(sourceVersion)) {
  fail(`main script @version is not X.Y.Z: ${sourceVersion}`);
}
const mainStats = checkFileSafety(path.relative(repoRoot, sourcePath), sourcePath, source);

const uiLibPath = path.resolve(repoRoot, libArgs[0] || "S1Plus-UI.lib.js");
if (!fs.existsSync(uiLibPath)) {
  fail(`library file not found: ${path.relative(repoRoot, uiLibPath)}`);
}
const uiLibSource = fs.readFileSync(uiLibPath, "utf8");
const uiLibHeader = readUserscriptHeader(uiLibPath, uiLibSource);
if (/^\/\/ @(?:grant|resource|match)\b/m.test(uiLibHeader)) {
  fail("S1Plus-UI.lib.js metadata must not contain @grant, @resource, or @match");
}
const libVersion = uiLibHeader.match(/^\/\/ @version\s+(.+)$/m)?.[1]?.trim();
if (!libVersion) {
  fail("missing @version in S1Plus-UI.lib.js metadata");
}
if (libVersion !== sourceVersion) {
  fail(`@version mismatch: main ${sourceVersion}, S1Plus-UI.lib.js ${libVersion}`);
}
const pkgJsonPath = path.join(repoRoot, "package.json");
if (fs.existsSync(pkgJsonPath)) {
  const pkgVersion = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")).version;
  if (pkgVersion !== sourceVersion) {
    fail(`version mismatch: main @version ${sourceVersion}, package.json ${pkgVersion}`);
  }
}
const uiLibDecls = extractTopLevelDeclarations(uiLibSource);
if (uiLibDecls.length !== 1) {
  fail(
    `S1Plus-UI.lib.js must have strictly 1 top-level declaration, found ${uiLibDecls.length}: ` +
      uiLibDecls.map((d) => d.name).join(", ")
  );
}
const libStats = checkFileSafety(path.relative(repoRoot, uiLibPath), uiLibPath, uiLibSource);

const requireUrls = [
  ...sourceHeader.matchAll(/^\/\/ @require\s+(\S+)\s*$/gm),
].map((match) => match[1]);
if (requireUrls.length === 0) {
  fail("main script metadata must include @require for S1Plus-UI.lib.js");
}
const GREASY_FORK_PINNED_LIB_RE =
  /^https:\/\/update\.greasyfork\.org\/scripts\/(\d+)\/(\d+(?:\.\d+)*)\/((?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})+\.js)$/;
let matchedUiLibRequire = false;
for (const url of requireUrls) {
  if (url.includes("<LIB_ID>")) {
    fail("@require still contains placeholder <LIB_ID>; replace with numeric Greasy Fork script ID before releasing");
  }
  const m = url.match(GREASY_FORK_PINNED_LIB_RE);
  if (!m) {
    fail(`@require URL is not an allowed pinned Greasy Fork library URL: ${url}`);
  }
  const reqVersion = m[2];
  if (/^\d+\.\d+\.\d+$/.test(reqVersion) && reqVersion !== sourceVersion) {
    fail(`@require version mismatch: main ${sourceVersion}, @require ${reqVersion} (${url})`);
  }
  let reqName = "";
  try {
    reqName = decodeURIComponent(m[3]);
  } catch (error) {
    fail(`@require URL contains invalid percent-encoding: ${url}`);
  }
  if (reqName === "S1Plus-UI.lib.js" || reqName === "S1Plus UI Library.js") {
    matchedUiLibRequire = true;
  }
}
if (!matchedUiLibRequire) {
  fail("missing @require entry for S1Plus-UI.lib.js");
}

const resourcePins = [
  ...sourceHeader.matchAll(/^\/\/ @resource\s+s1p-[^\s]+\s+(\S+)$/gm),
].map((match) => match[1]);
if (resourcePins.length !== 2) {
  fail(`expected 2 @resource pins in main header, found ${resourcePins.length}`);
}
resourcePins.forEach((url) => {
  if (!/^https:\/\/raw\.githubusercontent\.com\/moekyo\/S1Plus-Manual\/[0-9a-f]{40}\//.test(url)) {
    fail(`@resource pin is not an immutable 40-char commit URL: ${url}`);
  }
});

console.log(
  `[check-release-artifact] OK @version ${sourceVersion}: ` +
    `${path.relative(repoRoot, sourcePath)} ${mainStats.characters} chars (${mainStats.bytes} bytes); ` +
    `${path.relative(repoRoot, uiLibPath)} ${libStats.characters} chars (${libStats.bytes} bytes); ` +
    `${resourcePins.length} @resource pins + ${requireUrls.length} @require pin verifiable`
);
