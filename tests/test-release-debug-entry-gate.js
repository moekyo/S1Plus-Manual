#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const sourcePath = path.join(repoRoot, "S1Plus.js");
const uiLibPath = path.join(repoRoot, "S1Plus-UI.lib.js");
const cssPath = path.join(repoRoot, "S1Plus.css");
const artifactPath = path.join(repoRoot, "dist", "S1Plus.release.js");
const mainSource = fs.readFileSync(sourcePath, "utf8");
const uiLibSource = fs.existsSync(uiLibPath)
  ? fs.readFileSync(uiLibPath, "utf8")
  : "";
const source = uiLibSource ? `${mainSource}\n${uiLibSource}` : mainSource;
const css = fs.readFileSync(cssPath, "utf8");

// 调试面板入口分两套：本地开发版点版本号左侧的隐藏命中区（一次点击），
// 发布源由 scripts/build-release-source.js 把开关翻成 false，回落到
// 原来的「页脚悬停 5 秒出现小圆点，再点击」入口。
assert.equal(
  (source.match(/const\s+S1P_DEBUG_ENTRY_QUICK_ACCESS\s*=\s*true\s*;/g) || [])
    .length,
  1,
  "源码应保留唯一的 S1P_DEBUG_ENTRY_QUICK_ACCESS = true，供发布构建翻转"
);

const footerStart = source.indexOf(
  '<div class="s1p-modal-footer"><span class="s1p-modal-version">'
);
assert.ok(footerStart >= 0, "设置弹窗页脚应保留版本号容器");
const footerEnd = source.indexOf("</span></div>", footerStart);
assert.ok(footerEnd > footerStart, "设置弹窗页脚结构应完整");
const footerBlock = source.slice(footerStart, footerEnd);
assert.ok(
  footerBlock.includes("S1P_DEBUG_ENTRY_QUICK_ACCESS"),
  "隐藏命中区应由 S1P_DEBUG_ENTRY_QUICK_ACCESS 控制"
);
assert.ok(
  footerBlock.includes("s1p-debug-footer-entry"),
  "本地开发版应保留调试面板的隐藏命中区"
);

const behaviorStart = source.indexOf(
  'const versionFooter = modal.querySelector(".s1p-modal-footer");'
);
const behaviorEnd = source.indexOf(
  'remoteToggle.addEventListener("change"',
  behaviorStart
);
assert.ok(
  behaviorStart >= 0 && behaviorEnd > behaviorStart,
  "设置弹窗页脚入口逻辑应存在"
);
const behaviorBlock = source.slice(behaviorStart, behaviorEnd);
assert.ok(
  behaviorBlock.includes("S1P_DEBUG_ENTRY_QUICK_ACCESS"),
  "开发版命中区应由开关控制"
);
assert.match(
  behaviorBlock,
  /closest\("\[data-s1p-debug-entry='panel'\]"\)/,
  "开发版命中区应绑定点击委托"
);
assert.match(behaviorBlock, /mouseenter/, "发布版应保留悬停监听");
assert.match(behaviorBlock, /mouseleave/, "发布版应保留移出清理");
assert.match(
  behaviorBlock,
  /debugHoverDot && debugHoverDot\.isConnected/,
  "发布版应仅在圆点出现后可点击"
);
assert.match(
  source,
  /const VERSION_HOVER_REVEAL_MS = 5000;/,
  "悬停入口应保留 5 秒延迟"
);

assert.match(css, /\.s1p-debug-console-dot \{/, "样式表应保留悬停圆点样式");
assert.match(css, /\.s1p-modal-version \{/, "样式表应保留版本号容器样式");
assert.match(
  css,
  /html\.s1p-theme-dark \.s1p-debug-console-dot \{/,
  "深色主题应覆盖圆点颜色"
);

let artifactSummary = "release source not built (source invariants only)";
if (fs.existsSync(artifactPath)) {
  const releaseSource = fs.readFileSync(artifactPath, "utf8");
  assert.equal(
    /const\s+S1P_DEBUG_ENTRY_QUICK_ACCESS\s*=\s*true\s*;/.test(releaseSource),
    false,
    "发布源不应保留 S1P_DEBUG_ENTRY_QUICK_ACCESS = true"
  );
  assert.ok(
    /const\s+S1P_DEBUG_ENTRY_QUICK_ACCESS\s*=\s*false\s*;/.test(releaseSource),
    "发布源应将 S1P_DEBUG_ENTRY_QUICK_ACCESS 翻为 false"
  );
  const lines = releaseSource.split(/\r?\n/);
  assert.ok(
    lines.length >= 1000,
    `发布源应保持可读非压缩格式（行数 ${lines.length} < 1000）`
  );
  let maxLineLen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].length > maxLineLen) maxLineLen = lines[i].length;
  }
  assert.ok(
    maxLineLen <= 2000,
    `发布源最长行过长（${maxLineLen} > 2000），疑似被压缩`
  );
  assert.ok(
    (uiLibSource || releaseSource).includes("s1p-debug-console-dot"),
    "发布源或 UI 库应保留原来的悬停圆点入口"
  );
  artifactSummary = `release source ${Buffer.byteLength(releaseSource)} bytes (${lines.length} lines) clean`;
}

console.log(`[release-debug-entry] ${artifactSummary}.`);
