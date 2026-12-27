#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const read = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), "utf8");
const staticData = JSON.parse(read("S1Plus-static-data.json"));
const syncTemplate = staticData.templates?.syncSettings || "";
const syncPreviewHtml = staticData.uiShowcase?.syncPreviewHtml || "";

assert.ok(syncTemplate, "静态数据缺少 syncSettings 模板。");

// PAT placeholder 必须是明确的无凭据提示，不能是真实 GitHub Token 形态。
const patPlaceholderMatch = syncTemplate.match(
  /id="s1p-remote-pat-input"[^>]*placeholder="([^"]*)"/
);
assert.ok(patPlaceholderMatch, "同步设置模板缺少 PAT 输入框。");
assert.equal(
  patPlaceholderMatch[1],
  "输入 GitHub Token",
  "PAT 输入框 placeholder 必须是安全提示文本。"
);
assert.doesNotMatch(
  patPlaceholderMatch[1],
  /^ghp_[A-Za-z0-9]{36}$/,
  "PAT 输入框 placeholder 不能包含真实 GitHub Token 形态的字符串。"
);

// 设置同步模板与调试面板预览文案必须和运行时保持一致。
[
  "远程同步（通过 GitHub Gist）",
  "所有 S1 Plus 配置",
  "活跃期约每 4 分钟、空闲期约每 12 分钟轻量探测一次云端",
  "GitHub Personal Access Token（PAT）",
  "Hub 令牌（HUB_TOKEN）",
  "且不可撤销。操作前请务必通过“导出数据”备份。",
  "镜像由 NAS 定时执行，配置保存在 Hub。Gist 凭证只存在于 NAS 的 .env 中。",
].forEach((copy) => {
  assert.ok(
    syncTemplate.includes(copy),
    `设置同步模板缺少更新后的文案：${copy}`
  );
});
[
  "远程同步 (通过GitHub Gist)",
  "所有S1 Plus配置",
  "活跃期约 4 分钟",
  "无法撤销",
  "GitHub Personal Access Token (PAT)",
  "Hub 令牌 (HUB_TOKEN)",
].forEach((copy) => {
  assert.ok(
    !syncTemplate.includes(copy),
    `设置同步模板仍包含旧文案：${copy}`
  );
});
assert.match(
  syncPreviewHtml,
  /这台电脑上次手动操作：2026\/5\/22 21:30:12 已<strong>推送<\/strong>数据/,
  "UI showcase 的手动同步预览仍使用旧文案。"
);
assert.ok(
  syncPreviewHtml.includes("（较新）") &&
    syncPreviewHtml.includes("（内容更新）"),
  "UI showcase 的同步预览仍使用半角括号徽章。"
);
assert.ok(
  !syncPreviewHtml.includes("(较新)") &&
    !syncPreviewHtml.includes("(内容更新)"),
  "UI showcase 的同步预览仍包含旧半角括号徽章。"
);
const showcaseSectionsHtml = Object.values(staticData.uiShowcase?.sections || {}).join("\n");
assert.doesNotMatch(
  showcaseSectionsHtml,
  /[\u4e00-\u9fff]\(|\)[\u4e00-\u9fff]/,
  "UI showcase 区块文案仍包含中文相邻的半角括号。"
);

// UI 文案标点与术语统一：关键源文件中不能再出现旧的半角写法或重复错字。
const settingsModalSource = read("src/ui-lib/settings-modal/index.js");
const manualSyncSource = read("src/ui-lib/manual-sync/index.js");
const mainSource = read("src/main/index.js");
const systemFacadeSource = read("src/main/sync/system-facade.js");
const transportSource = read("src/main/sync/transport.js");
const debugSource = read("src/ui-lib/debug/index.js");
const postActionsSource = read("src/ui-lib/post-actions/index.js");
const serverSource = read("lan-sync-hub/server.js");

assert.doesNotMatch(settingsModalSource, /论坛美化美化/);
assert.doesNotMatch(settingsModalSource, /链接打开方式（新标签页）/);
assert.doesNotMatch(
  settingsModalSource,
  /规则内容: |链接名称: |帖子标题: |楼层信息: |导入失败: |版本: |\(剩余 |\(因屏蔽用户|\(较新\)|\(内容更新\)/
);
[
  "标记于：",
  "收藏于：",
  "屏蔽时间：",
  "作者：",
  "匹配规则：",
  "规则内容：",
  "链接名称：",
  "帖子标题：",
  "楼层信息：",
  "导入失败：",
  "版本：${SCRIPT_VERSION}（${SCRIPT_RELEASE_DATE}）",
  "（剩余 ${daysLeft} 天）",
  "（因屏蔽用户",
  "个${hasSearchQuery ? \"匹配\" : \"\"}楼层）",
].forEach((label) => {
  assert.ok(
    settingsModalSource.includes(label),
    `设置面板缺少统一后的文案：${label}`
  );
});

assert.match(
  manualSyncSource,
  /这台电脑上次手动操作：\$\{formattedTime\} 已<strong>\$\{actionText\}<\/strong>数据/,
  "手动同步上次操作提示未使用新语序。"
);
assert.ok(
  manualSyncSource.includes("（较新）") &&
    manualSyncSource.includes("（内容更新）"),
  "手动同步徽章应使用全角括号。"
);
assert.doesNotMatch(manualSyncSource, /\(较新\)|\(内容更新\)/);
assert.doesNotMatch(manualSyncSource, /自动推送失败: /);
assert.match(manualSyncSource, /自动推送失败：/);
assert.doesNotMatch(
  manualSyncSource,
  /showMessage\(`导入失败[:：]\s*\$\{result\.message\}`/,
  "导入失败提示不应再次包装已带前缀的 result.message。"
);
assert.ok(
  manualSyncSource.includes('showMessage(result.message || "导入失败", false);'),
  "导入失败提示应直接展示 result.message 或回退文案。"
);
assert.ok(
  manualSyncSource.includes(
    'showMessage(`恢复失败：${String(result.message || "未知错误").replace(/^导入失败[:：]\\s*/, "")}`, false);'
  ),
  "恢复失败提示应剥离内层导入失败前缀。"
);

assert.doesNotMatch(
  mainSource,
  /上次成功同步于: |后台同步失败: |推送失败: |拉取失败: |导入失败: |版本: |\(将同步至论坛黑名单\)|（阶段: /
);
assert.ok(mainSource.includes("上次成功同步于："));
assert.ok(mainSource.includes("版本：${SCRIPT_VERSION}（${SCRIPT_RELEASE_DATE}）"));
assert.ok(mainSource.includes("（将同步至论坛黑名单）"));
assert.ok(mainSource.includes("任务已中止（阶段：${stage}）"));
assert.ok(systemFacadeSource.includes("每日首次同步失败："));
assert.ok(transportSource.includes("LAN Hub 健康检查失败（状态码："));
assert.doesNotMatch(transportSource, /状态码: /);
assert.ok(debugSource.includes("输入值："));
assert.ok(debugSource.includes("can lose concurrent writes"));
assert.ok(debugSource.includes("Wall clock order."));
assert.ok(debugSource.includes("Missing receipts do not prove release."));
assert.doesNotMatch(debugSource, /输入值: |may lose concurrent writes|absence is not proof of release/);
assert.ok(postActionsSource.includes("添加备注（可选）"));
assert.doesNotMatch(postActionsSource, /添加备注 \(可选\)/);
assert.ok(postActionsSource.includes("无法获取帖子 ID，收藏失败。"));
assert.doesNotMatch(postActionsSource, /帖子ID/);
assert.ok(mainSource.includes("重复 UID"));
assert.doesNotMatch(mainSource, /重复UID/);
assert.ok(serverSource.includes("S1 Plus 设置 → 设置同步 → 手动同步"));
assert.doesNotMatch(serverSource, /设置 → 同步 → 手动同步/);

// 文档入口与规范语气。
const readme = read("README.md");
assert.ok(
  readme.includes(
    "通用设置 / 帖子屏蔽 / 用户屏蔽 / 用户标记 / 回复收藏 / 导航栏定制 / 设置同步"
  )
);
assert.ok(
  readme.includes("S1 Plus 设置 → 设置同步 → 局域网同步（LAN Hub）")
);
assert.ok(
  read("LAN-SYNC-GUIDE.md").includes(
    "S1 Plus 设置 → 设置同步 → 局域网同步（LAN Hub）"
  )
);
assert.ok(
  read("DEVELOPMENT.md").includes("设置同步 → 手动同步 → 覆盖式操作")
);
const integrationDoc = read("lan-sync-hub/INTEGRATION.md");
assert.ok(integrationDoc.includes("S1 Plus 设置 → 设置同步"));
assert.doesNotMatch(integrationDoc, /设置 → 同步|设置页「同步」tab/);
const repositoryGuide = read("docs/agents/repository-guide.md");
assert.ok(repositoryGuide.includes("S1 Plus 设置 → 设置同步 → 手动同步 → 覆盖式操作"));
assert.ok(repositoryGuide.includes("is allowed to reuse the material only through"));
assert.ok(repositoryGuide.includes("is allowed to clear only that exact token"));
const contextDoc = read("CONTEXT.md");
assert.ok(contextDoc.includes("only the Live Runner is allowed to show a running title prefix."));
assert.ok(contextDoc.includes("only the current tab as **Live Runner** is allowed to do that."));
const changelog = read("CHANGELOG.md");
const unreleasedStart = changelog.indexOf("## [Unreleased]");
const afterUnreleased = changelog.indexOf("\n## ", unreleasedStart + 1);
const unreleasedSection = changelog.slice(
  unreleasedStart,
  afterUnreleased === -1 ? changelog.length : afterUnreleased
);
const firstVersionStart = changelog.search(/^## \[v/m);
assert.ok(firstVersionStart !== -1, "CHANGELOG 缺少版本记录。");
const afterFirstVersion = changelog.indexOf("\n## ", firstVersionStart + 1);
const latestVersionSection = changelog.slice(
  firstVersionStart,
  afterFirstVersion === -1 ? changelog.length : afterFirstVersion
);
const hasReleaseEntries = (section) =>
  section.includes("移除设置模板中的疑似 Token 占位符") &&
  section.includes("界面文案与排版统一");
assert.ok(
  hasReleaseEntries(unreleasedSection) || hasReleaseEntries(latestVersionSection),
  "本次发布条目应位于 Unreleased 或最新版本区段。"
);

// 排版属性回归护栏：只匹配单个规则体，避免跨越 `}` 误命中后续规则。
const cssSource = read("S1Plus.css");
const getRuleBodies = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = [...cssSource.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  assert.ok(matches.length, `缺少 CSS 规则：${selector}`);
  return matches.map((match) => match[1]);
};
const modalTitleBody = getRuleBodies(".s1p-modal-title").join("\n");
assert.match(modalTitleBody, /letter-spacing:\s*0;/);
assert.match(modalTitleBody, /line-height:\s*1\.3;/);
assert.match(modalTitleBody, /text-wrap:\s*balance;/);
const confirmTitleBody = getRuleBodies(".s1p-confirm-body .s1p-confirm-title").join("\n");
assert.match(confirmTitleBody, /line-height:\s*1\.3;/);
assert.match(confirmTitleBody, /text-wrap:\s*balance;/);
const groupTitleBody = getRuleBodies(".s1p-settings-group-title").join("\n");
assert.match(groupTitleBody, /line-height:\s*1\.35;/);
[
  ".s1p-list-summary",
  ".s1p-list-pagination-info",
  ".s1p-sync-last-action",
  ".s1p-sync-comparison-value",
].forEach((selector) => {
  const bodies = getRuleBodies(selector);
  assert.ok(
    bodies.some((body) => /font-variant-numeric:\s*tabular-nums;/.test(body)),
    `${selector} 应使用 tabular-nums 稳定数字列宽。`
  );
});

console.log("[copy-typography-polish] Copy normalization and typography guards verified.");
