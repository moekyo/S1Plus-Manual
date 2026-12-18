#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const { createHarness, staticDataSource } = require("./s1plus-test-helpers");

const repoRoot = path.resolve(__dirname, "..");
const sourcePath = path.join(repoRoot, "S1Plus.js");
const uiLibPath = path.join(repoRoot, "S1Plus-UI.lib.js");
const cssPath = path.join(repoRoot, "S1Plus.css");
const staticDataPath = path.join(repoRoot, "S1Plus-static-data.json");
const source = fs.readFileSync(sourcePath, "utf8");
const uiLibSource = fs.readFileSync(uiLibPath, "utf8");
const css = fs.readFileSync(cssPath, "utf8");
const staticData = JSON.parse(fs.readFileSync(staticDataPath, "utf8"));
const countCodePoints = (value) => Array.from(value).length;

// Greasy Fork 对每份独立发布/托管文件各自的字符数上限为 2,097,152（2 MiB 字符口径）。
// 主脚本与 UI Library 均以可读源码直接托管，禁止压缩（minify）。
const MAX_CHARACTERS = 2_097_152;
const MAX_LINE_LENGTH = 2000;
const MIN_LINE_COUNT = 1000;
const assertNonMinifiedAndBounded = (label, code) => {
  const chars = countCodePoints(code);
  assert.ok(
    chars <= MAX_CHARACTERS,
    `${label} 超过 Greasy Fork 字符上限：${chars} > ${MAX_CHARACTERS}`
  );
  assert.equal(
    (code.match(/sourceMappingURL|sourceURL/g) || []).length,
    0,
    `${label} 不得包含 sourceMappingURL 或 sourceURL`
  );
  const lines = code.split(/\r?\n/);
  assert.ok(
    lines.length >= MIN_LINE_COUNT,
    `${label} 行数过少（${lines.length} < ${MIN_LINE_COUNT}），疑似被压缩`
  );
  let maxLineLen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].length > maxLineLen) {
      maxLineLen = lines[i].length;
    }
  }
  assert.ok(
    maxLineLen <= MAX_LINE_LENGTH,
    `${label} 最长行过长（${maxLineLen} > ${MAX_LINE_LENGTH}），疑似包含压缩代码`
  );
  return { chars, headroom: MAX_CHARACTERS - chars, lines: lines.length, maxLineLen };
};

const mainStats = assertNonMinifiedAndBounded("S1Plus.js", source);
const uiLibStats = assertNonMinifiedAndBounded("S1Plus-UI.lib.js", uiLibSource);

assert.match(
  source,
  /@resource\s+s1p-base-css\s+https:\/\/raw\.githubusercontent\.com\/moekyo\/S1Plus-Manual\/3e06c092eadc10976995b5db6da2ed813147f1d6\/S1Plus\.css/
);
assert.match(
  source,
  /@resource\s+s1p-static-data\s+https:\/\/raw\.githubusercontent\.com\/moekyo\/S1Plus-Manual\/a9365b2665d0487ac55a796ad70de5c8783f9051\/S1Plus-static-data\.json/
);
assert.match(source, /@grant\s+GM_getResourceText/);

// @require 白名单：仅允许 Greasy Fork 固定数字版本号的 Library URL（禁止 latest / 浮动版本）
const requireMatches = [...source.matchAll(/^\/\/ @require\s+(\S+)\s*$/gm)];
assert.ok(requireMatches.length >= 1, "S1Plus.js 应通过 @require 引入 UI Library");
// 日常门禁允许 <LIB_ID> 占位符（Library 条目尚未创建时），发布门禁
// scripts/check-release-artifact.js 会硬拦截占位符；不要在此处改成硬失败。
const GREASY_FORK_PINNED_REQUIRE_RE =
  /^https:\/\/update\.greasyfork\.org\/scripts\/(?:\d+|<LIB_ID>)\/\d+(?:\.\d+)*\/(?:[A-Za-z0-9._-]|%[0-9A-Fa-f]{2})+\.js$/;
for (const match of requireMatches) {
  const url = match[1];
  assert.match(
    url,
    GREASY_FORK_PINNED_REQUIRE_RE,
    `@require 必须指向固定数字版本的 Greasy Fork Library URL：${url}`
  );
}
if (requireMatches.some((match) => match[1].includes("<LIB_ID>"))) {
  console.warn(
    "[release-artifact-size] WARN: @require 仍是 <LIB_ID> 占位符，发布前必须替换为 Greasy Fork Library 数字 ID"
  );
}
assert.equal((source.match(/base64/gi) || []).length, 0);
assert.equal((source.match(/@font-face/gi) || []).length, 0);
assert.ok(Array.isArray(staticData.uiShowcase.categories));
assert.ok(Object.keys(staticData.uiShowcase.sections).length >= 17);
assert.equal((staticDataSource.match(/<script|javascript:/gi) || []).length, 0);
assert.ok(css.includes("__S1P_NARROW_SCREEN_MAX_WIDTH_PX__"));
assert.ok(css.includes("__S1P_SVG_ICON_ARROW_MASK__"));
assert.equal((css.match(/<script|javascript:/gi) || []).length, 0);

const addedStyles = [];
createHarness({
  resourceTexts: { "s1p-base-css": css },
  addedStyles,
});

assert.equal(addedStyles.length, 1, "应注入一份主 CSS 资源。");
const injectedCss = addedStyles[0];
assert.ok(injectedCss.includes("@media (max-width: 909px)"));
assert.ok(injectedCss.includes("animation: s1p-auto-sync-indicator-enter 320ms"));
assert.ok(injectedCss.includes("animation: s1p-auto-sync-indicator-exit 260ms"));
assert.ok(injectedCss.includes("__S1P_") === false);

console.log(
  `[release-artifact-size] S1Plus.js: ${mainStats.chars} chars (headroom ${mainStats.headroom}); ` +
    `S1Plus-UI.lib.js: ${uiLibStats.chars} chars (headroom ${uiLibStats.headroom}); ` +
    `CSS resource ${Buffer.byteLength(css)} bytes / ${countCodePoints(css)} chars; limit ${MAX_CHARACTERS}.`
);
