#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const sourcePath = path.join(repoRoot, "S1Plus.js");
const docPath = path.join(repoRoot, "docs/plans/p2-ui-lib-deps-inventory.md");

const START_ANCHOR = "  // --- UI 创建 ---";
const END_ANCHOR = "  // --- [新增] 悬浮控件管理器 ---";
const GREASY_FORK_MAX_CHARS = 2 * 1024 * 1024; // 2,097,152 Rails characters

const countCodePoints = (value) => Array.from(value).length;

/**
 * Lightweight JS tokenizer that emits identifier tokens while accurately
 * skipping comments, strings, regex literals (best-effort), property accesses
 * (`.ident`), and object-literal property keys (`ident:`).
 * Template literal `${...}` expressions ARE scanned.
 */
function extractReferencedIdentifiers(code) {
  const refs = new Set();
  const len = code.length;
  let i = 0;
  let prevNonWsToken = "";
  const templateBraceStack = [];

  const isIdStart = (ch) =>
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch === "$";
  const isIdPart = (ch) =>
    isIdStart(ch) || (ch >= "0" && ch <= "9");

  const skipQuoted = (quote) => {
    i += 1;
    while (i < len) {
      const c = code[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === quote) {
        i += 1;
        break;
      }
      i += 1;
    }
  };

  const skipTemplateChunk = () => {
    while (i < len) {
      const c = code[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        i += 1;
        prevNonWsToken = "`";
        return;
      }
      if (c === "$" && code[i + 1] === "{") {
        i += 2;
        templateBraceStack.push(0);
        prevNonWsToken = "${";
        return;
      }
      i += 1;
    }
  };

  while (i < len) {
    const c = code[i];
    const next = code[i + 1];

    // Whitespace
    if (c === " " || c === "\t" || c === "\r" || c === "\n") {
      i += 1;
      continue;
    }

    // Single-line comment
    if (c === "/" && next === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i += 1;
      continue;
    }

    // Multi-line comment
    if (c === "/" && next === "*") {
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }

    // Strings
    if (c === '"' || c === "'") {
      skipQuoted(c);
      prevNonWsToken = "STR";
      continue;
    }

    // Template literal start
    if (c === "`") {
      i += 1;
      skipTemplateChunk();
      continue;
    }

    // Regex literal heuristic: `/` after operator / keyword / punctuation
    if (
      c === "/" &&
      prevNonWsToken !== "ID" &&
      prevNonWsToken !== "NUM" &&
      prevNonWsToken !== ")" &&
      prevNonWsToken !== "]" &&
      prevNonWsToken !== "}" &&
      prevNonWsToken !== "STR" &&
      prevNonWsToken !== "`"
    ) {
      i += 1;
      let inClass = false;
      while (i < len) {
        const rc = code[i];
        if (rc === "\\") {
          i += 2;
          continue;
        }
        if (rc === "[") {
          inClass = true;
        } else if (rc === "]") {
          inClass = false;
        } else if (rc === "/" && !inClass) {
          i += 1;
          while (i < len && isIdPart(code[i])) i += 1;
          break;
        } else if (rc === "\n") {
          break;
        }
        i += 1;
      }
      prevNonWsToken = "REGEX";
      continue;
    }

    // Template brace depth tracking
    if (templateBraceStack.length > 0) {
      if (c === "{") {
        templateBraceStack[templateBraceStack.length - 1] += 1;
        i += 1;
        prevNonWsToken = "{";
        continue;
      }
      if (c === "}") {
        const top = templateBraceStack[templateBraceStack.length - 1];
        if (top === 0) {
          templateBraceStack.pop();
          i += 1;
          skipTemplateChunk();
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] = top - 1;
        i += 1;
        prevNonWsToken = "}";
        continue;
      }
    }

    // Identifier
    if (isIdStart(c)) {
      const start = i;
      i += 1;
      while (i < len && isIdPart(code[i])) i += 1;
      const ident = code.slice(start, i);

      // Look ahead for `:` (object literal key) — skip only when preceded by `{`, `,`, or `;`
      let j = i;
      while (j < len && (code[j] === " " || code[j] === "\t")) j += 1;
      const isObjKey =
        code[j] === ":" &&
        code[j + 1] !== ":" &&
        (prevNonWsToken === "{" || prevNonWsToken === ",");

      if (prevNonWsToken !== "." && !isObjKey) {
        refs.add(ident);
      }
      prevNonWsToken = "ID";
      continue;
    }

    // Numbers
    if (c >= "0" && c <= "9") {
      while (i < len && (isIdPart(code[i]) || code[i] === ".")) i += 1;
      prevNonWsToken = "NUM";
      continue;
    }

    prevNonWsToken = c;
    i += 1;
  }

  return refs;
}

/**
 * Collects top-level (2-space indented inside the outer IIFE) declarations.
 */
function collectIifeDeclarations(lines, startIdx, endIdx) {
  const decls = new Map();
  for (let idx = startIdx; idx < endIdx; idx += 1) {
    const line = lines[idx];
    // Match 2-space indented declarations inside the outer IIFE
    let m = line.match(/^  (const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(.*)$/);
    if (m) {
      const [, keyword, name, rhs] = m;
      let kind = "const_value";
      if (keyword === "let" || keyword === "var") {
        kind = "mutable_let";
      } else if (/^[A-Z0-9_]+$/.test(name)) {
        kind = "const_upper";
      } else if (
        /^(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/.test(rhs) ||
        /^(?:async\s+)?function\b/.test(rhs) ||
        /^\(\([^)]*\)\s*=>/.test(rhs)
      ) {
        kind = "const_fn";
      } else if (/^[\[{]|^new\s+|^Object\.freeze/.test(rhs)) {
        kind = "const_obj";
      }
      decls.set(name, { name, keyword, kind, line: idx + 1 });
      continue;
    }
    m = line.match(/^  (?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    if (m) {
      decls.set(m[1], { name: m[1], keyword: "function", kind: "function", line: idx + 1 });
      continue;
    }
    m = line.match(/^  class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
    if (m) {
      decls.set(m[1], { name: m[1], keyword: "class", kind: "class", line: idx + 1 });
    }
  }
  return decls;
}

/**
 * Deterministic classification of every external dependency into <= 12 domain groups.
 */
const DEP_GROUPS = [
  {
    id: "settings",
    title: "settings（设置读写、语义与规范化）",
    match: (name) =>
      /Settings|SETTINGS_|defaultSettings|setNestedValue|collectChangedSettingPaths|getS1pTokenExpiryDaysLeft|normalize.*Setting|normalizeImagePreview|normalizeS1pImageViewer|normalizeBoundedInteger|normalizeCustomNavLinks|OPEN_IN_NEW_TAB_|IMAGE_PREVIEW_|S1P_IMAGE_VIEWER_|LINK_OPEN_MODE_|SYNC_AUTO_CHECK_MODE_|NARROW_SCREEN_MAX_WIDTH_PX|S1P_SETTINGS_/.test(
        name
      ),
  },
  {
    id: "coreData",
    title: "coreData（核心业务数据 Facade、屏蔽/标签/收藏/标题规则/阅读进度）",
    match: (name) =>
      /^s1pCoreBusinessData$|Blocked|blockPost|blockThread|blockUser|UserBlock|UserTag|Bookmark|TitleFilter|TitleKeyword|ReadProgress|READ_PROGRESS_|READ_INDICATOR_|BOOKMARK_|dynamicallyHiddenThreads|getBlocked|saveBlocked|getUserTags|saveUserTags|getBookmarked|saveBookmarked|getTitleFilter|saveTitleFilter|getReadProgress|saveReadProgress|getReadProgressShardWriteStats|resetReadProgressShardWriteStats|filterBookmarked|normalizeReadProgress|normalizeNumericId|normalizeUsernameInput|resolveUidByUsername|extractUid|getCurrentThreadId|getCurrentLoggedInUid|isLocalDataEmpty|shouldAdvanceThreadProgress|consumeBackgroundOpenThreadHint|NATIVE_BLACKLIST_|isNativeBlacklistPage|ensureNativeBlacklistImportButton|importNativeBlacklist/.test(
        name
      ),
  },
  {
    id: "syncSystem",
    title: "syncSystem（同步门面、远端/LAN 传输、导入导出与手动同步）",
    match: (name) =>
      /^s1pSyncSystem$|Sync|SYNC_|Remote|REMOTE_|LanSync|LAN_SYNC|s1pLan|Gist|exportLocalData|importLocalData|LOCAL_IMPORT_ORIGIN_|handleForce|performManual|runManual|isManualSyncActionBusy|isInitialSyncInProgress|isBackgroundAutoSyncInProgress|hasPendingBackgroundSync|getPendingCleanupInfo|clearPendingCleanupInfo|getCleanupNoticeDescriptor|getPendingAutoSyncRequest|getLastLocal|getLocalSyncDeviceId|getLocalContentGeneration|buildRemoteSync|formatRemoteSync|testLanSync|pingLanSync|parseRemote|validateSync|applyAutoPullRefreshPolicy|createAutoPullRefreshMessages|clearForegroundFollowUpSoftBlock|gmRequestWithTimeout|syncExecutionSettlementDepth|AUTO_SYNC_|BACKGROUND_SYNC_|MANUAL_SYNC_|STARTUP_SYNC_|FOREGROUND_|GLOBAL_SYNC_LOCK|TITLE_SYNC_STATUS_|NAVBAR_SYNC_ALERT_|CLEANUP_PROVENANCE_|LOCAL_CONTENT_GENERATION|LAST_LOCAL_MODIFIED|LAST_SYNC_TIMESTAMP|PENDING_/.test(
        name
      ),
  },
  {
    id: "diagnostics",
    title: "diagnostics（日志采集、结构化诊断与导出合并）",
    match: (name) =>
      /^s1p(?:Record|New|Build|Merge|Download|Sanitize|Trim|Flush|Get|Log|Failed|Pending|Observed|Lock|Verbose|Diagnostic)|^DEBUG_|^LOG_|^S1P_LOG_|logBuffer|logFilters|logSearchKeyword|logDirty|logAutoScroll|logExpandAll|expandedLogEntryIds|logCollectorStarted|startLogCollector|stopLogCollector|getDebugConsoleState|setDebugConsoleState|isDebugConsolePersistentlyVisible|persistLogBuffer|restoreLogBufferFromSession|formatLogEntryForCopy|pushLog|scheduleLogRender|shortHashForLog|toggleDebugUnifiedPanel|VERSION_HOVER_REVEAL_MS/.test(
        name
      ),
  },
  {
    id: "themeAndNux",
    title: "themeAndNux（NUX 主题权威、深色对比度与样式状态）",
    match: (name) =>
      /Nux|NUX_|Theme|THEME_|isS1NuxEnabled|S1P_NUX_|S1P_THEME_|applyNux|reconcileS1pTheme|getCurrentS1pThemeState|isNuxDarkThemeActive|detectS1Nux/.test(
        name
      ),
  },
  {
    id: "tooltipsAndModals",
    title: "tooltipsAndModals（悬浮提示、玻璃层壳体与 Esc 焦点辅助）",
    match: (name) =>
      /Tooltip|TOOLTIP_|Modal|MODAL_|Dialog|DIALOG_|Glass|GLASS_|S1P_FULLSCREEN_|S1P_LAYERED_|S1P_FIRST_LEVEL_|blurFocusAfterEscClose|bindEscCloseForStyledModal|unbindEscCloseForStyledModal|clearSettingsModalEscKeydownHandler|clearReadingProgressModalEscHandler|settingsModalEscKeydownHandler|readingProgressModalEscHandler|DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS/.test(
        name
      ),
  },
  {
    id: "iconsAndTemplates",
    title: "iconsAndTemplates（静态图标、SVG 与 UI 模板资源）",
    match: (name) =>
      /^SVG_ICON_|^TOOLBAR_ICONS$|^S1P_STATIC_|^S1P_NAMED_STATIC_ICONS$|^S1P_UI_|^getS1pStaticIcon$|^getS1pUiTemplate$|^DEBUG_.*_ICON_SVG$/.test(
        name
      ),
  },
  {
    id: "domAndSanitize",
    title: "domAndSanitize（HTML/URL/记录清洗、转义与 DOM 辅助）",
    match: (name) =>
      /sanitize|Sanitize|escapeHTML|escapeAttr|SafeUrl|isObjectRecord|RecordKey|getPostTableById|getS1pLayoutViewport|deterministicSort|hasComparableValueChanged|deepCloneSyncValue|sha256|calculateDataHash|collectNodesByScope|getThreadRowsFromScope|isThreadListPage|isPrimaryUnmodifiedClick|highlightTextInNode|isS1pReducedMotionPreferred|normalizeScopeRoots/.test(
        name
      ),
  },
  {
    id: "pageEffects",
    title: "pageEffects（页面增强投影、导航栏、帖子/列表刷新效果）",
    match: (name) =>
      /s1pPageEnhancementProjection|applyChanges|initializeNavbar|requestNavbarLayoutReconcile|updateNavbarSyncButton|hideBlocked|showPost|showUserPosts|unblock|Unblock|renameAuthorLinks|applyImage|applyPlainTextUrlAutolinks|applyGlobalLinkBehavior|applyInterfaceCustomizations|applyUserThreadBlocklist|manageImageToggleAllButtons|refreshAllAuthiActions|refreshDocumentTitle|restoreManagedVisibilityAfterDataImport|addBlockButtons|removeBlockButtons|addProgressJumpButtons|removeProgressJumpButtons|updateReadIndicatorUI|s1pReadingProgressSession|autoSign|AUTO_LINKED_|PLAIN_URL_|S1P_NAV_|S1P_IMAGE_/.test(
        name
      ),
  },
  {
    id: "imageViewer",
    title: "imageViewer（图片查看器 Facade）",
    match: (name) => /^s1pImageViewer$|closeS1pImageViewer/.test(name),
  },
  {
    id: "runtimeAndMeta",
    title: "runtimeAndMeta（脚本元信息、测试模式与运行态标志）",
    match: (name) =>
      /^SCRIPT_VERSION$|^SCRIPT_RELEASE_DATE$|^IS_S1P_TEST_MODE$|^DEBUG_MODE$|^S1P_DEBUG_ENTRY_QUICK_ACCESS$|^SUPPORTS_CSS_HAS_SELECTOR$|^isAutoSignInFlight$|^s1pAutoSignRetryTimer$|^readProgressListRefreshTimer$|^pendingReadProgressDataForRefresh$/.test(
        name
      ),
  },
];

function classifyDep(name) {
  for (const group of DEP_GROUPS) {
    if (group.match(name)) {
      return group.id;
    }
  }
  return "ungrouped";
}

function scan() {
  const source = fs.readFileSync(sourcePath, "utf8");
  const lines = source.split("\n");

  const startIdx = lines.findIndex((line) => line === START_ANCHOR);
  const endIdx = lines.findIndex((line, idx) => idx > startIdx && line === END_ANCHOR);
  if (startIdx < 0 || endIdx < 0) {
    throw new Error(
      `Cannot locate UI block anchors: start=${startIdx + 1}, end=${endIdx + 1}`
    );
  }

  const uiCode = lines.slice(startIdx, endIdx).join("\n");
  const beforeCode = lines.slice(0, startIdx).join("\n");
  const afterCode = lines.slice(endIdx).join("\n");
  const outerCode = `${beforeCode}\n${afterCode}`;

  const totalChars = countCodePoints(source);
  const uiChars = countCodePoints(uiCode);
  const remainingMainChars = totalChars - uiChars;

  const outerDecls = new Map([
    ...collectIifeDeclarations(lines, 0, startIdx),
    ...collectIifeDeclarations(lines, endIdx, lines.length),
  ]);
  const uiDecls = collectIifeDeclarations(lines, startIdx, endIdx);

  const uiRefs = extractReferencedIdentifiers(uiCode);
  const outerRefs = extractReferencedIdentifiers(outerCode);

  // External dependencies: declared outside UI block, NOT re-declared at UI top-level, referenced inside UI block
  const externalDeps = [];
  for (const [name, info] of outerDecls.entries()) {
    if (uiDecls.has(name)) continue;
    if (uiRefs.has(name)) {
      externalDeps.push({
        ...info,
        group: classifyDep(name),
      });
    }
  }
  externalDeps.sort((a, b) => a.name.localeCompare(b.name));

  // Exports: declared at UI top-level and referenced outside UI block
  const uiExports = [];
  for (const [name, info] of uiDecls.entries()) {
    if (outerRefs.has(name)) {
      uiExports.push(info);
    }
  }
  uiExports.sort((a, b) => a.line - b.line);

  // Test hook markers inside UI block
  const uiTestHooks = [];
  for (let idx = startIdx; idx < endIdx; idx += 1) {
    const m = lines[idx].match(/\/\*__S1P_TEST_HOOK_(\d+)__\*\//);
    if (m) {
      uiTestHooks.push({ id: m[1], line: idx + 1 });
    }
  }

  // Group summary
  const grouped = new Map();
  for (const g of DEP_GROUPS) {
    grouped.set(g.id, { ...g, items: [] });
  }
  grouped.set("ungrouped", { id: "ungrouped", title: "未归类（需人工确认）", items: [] });
  for (const dep of externalDeps) {
    grouped.get(dep.group).items.push(dep);
  }

  const mutableDeps = externalDeps.filter((d) => d.kind === "mutable_let");
  const ungroupedDeps = grouped.get("ungrouped").items;

  return {
    range: { startLine: startIdx + 1, endLine: endIdx, lineCount: endIdx - startIdx },
    budget: {
      totalChars,
      totalBytes: Buffer.byteLength(source),
      uiChars,
      uiBytes: Buffer.byteLength(uiCode),
      remainingMainChars,
      remainingMainHeadroom: GREASY_FORK_MAX_CHARS - remainingMainChars,
      uiLibHeadroom: GREASY_FORK_MAX_CHARS - uiChars,
      maxChars: GREASY_FORK_MAX_CHARS,
    },
    counts: {
      outerDeclsTotal: outerDecls.size,
      uiDeclsTotal: uiDecls.size,
      externalDepsTotal: externalDeps.length,
      constUpperCount: externalDeps.filter((d) => d.kind === "const_upper").length,
      fnCount: externalDeps.filter((d) => d.kind === "const_fn" || d.kind === "function").length,
      objCount: externalDeps.filter((d) => d.kind === "const_obj" || d.kind === "const_value").length,
      mutableLetCount: mutableDeps.length,
      uiExportsTotal: uiExports.length,
      uiTestHooksCount: uiTestHooks.length,
      ungroupedCount: ungroupedDeps.length,
    },
    uiTestHooks,
    uiExports,
    mutableDeps,
    grouped: Array.from(grouped.values()).filter((g) => g.items.length > 0),
    ungroupedDeps,
  };
}

function renderMarkdown(result) {
  const { range, budget, counts, uiTestHooks, uiExports, mutableDeps, grouped } = result;
  const lines = [];
  lines.push("# P2 UI Library（`S1Plus-UI.lib.js`）依赖清单与收敛契约");
  lines.push("");
  lines.push("- **生成方式**：由 `node scripts/scan-ui-lib-deps.js --write-doc` 自动扫描 `S1Plus.js` 生成，可随时重跑校验。");
  lines.push(`- **搬迁范围**：仅搬迁 \`// --- UI 创建 ---\` 至 \`// --- [新增] 悬浮控件管理器 ---\` 之前（\`L${range.startLine}–L${range.endLine}\`，共 **${range.lineCount.toLocaleString()} 行**）。`);
  lines.push("- **明确排除**：**不搬迁 UI Showcase 渲染器与全局调试控制台**，避免将 12 个日志可变绑定（`logBuffer` 等）和测钩 `#9` 拖入跨文件边界。");
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("## 1. 字符预算与合规核对（Rails 字符口径）");
  lines.push("");
  lines.push("| 产物 | 字符数 | 字节数 | 距 2,097,152 字符上限余量 |");
  lines.push("| --- | ---: | ---: | ---: |");
  lines.push(`| 当前 \`S1Plus.js\` | ${budget.totalChars.toLocaleString()} | ${budget.totalBytes.toLocaleString()} | **超出 ${(budget.totalChars - budget.maxChars).toLocaleString()} 字符** |`);
  lines.push(`| 拆出后主脚本 \`S1Plus.js\`（估算） | **${budget.remainingMainChars.toLocaleString()}** | — | **余 ${budget.remainingMainHeadroom.toLocaleString()} 字符（${((budget.remainingMainHeadroom / budget.maxChars) * 100).toFixed(1)}%）** |`);
  lines.push(`| 拆出后 \`S1Plus-UI.lib.js\`（裸代码） | **${budget.uiChars.toLocaleString()}** | ${budget.uiBytes.toLocaleString()} | **余 ${budget.uiLibHeadroom.toLocaleString()} 字符（${((budget.uiLibHeadroom / budget.maxChars) * 100).toFixed(1)}%）** |`);
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("## 2. 三件必须先就位的硬护栏（缺一不可动代码）");
  lines.push("");
  lines.push("1. **测试 Harness 按 `@require` 顺序拼接求值**：改造 `tests/s1plus-test-helpers.js`，将 `S1Plus-UI.lib.js` 与 `S1Plus.js` 按 `@require` 顺序拼接为单个 `vm` 脚本执行（复现 Tampermonkey / Violentmonkey ≥ 2.21 共享顶层词法作用域语义），并在两份源码中正确展开内联测试钩子（本区块内含 **${counts.uiTestHooksCount}** 处：" + uiTestHooks.map((h) => `\`#${h.id}\` @ L${h.line}`).join("、") + "）。");
  lines.push("2. **顶层声明零交集静态断言**：在 `scripts/check-release-artifact.js` 中静态解析主脚本与 Library 的顶层 `const`/`let`/`class`/`function` 声明名，断言交集为空（防止 Tampermonkey 共享作用域抛出 `SyntaxError` 导致整份脚本加载失败）。");
  lines.push("3. **真机 Tampermonkey 冒烟脚本**：在真实 Tampermonkey 环境中加载主脚本 + `S1Plus-UI.lib.js`，断言工厂函数存在且设置弹窗、管理面板、同步设置与对话框均可正常打开。");
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("## 3. 依赖面统计总览");
  lines.push("");
  lines.push(`- 块外顶层声明被 UI 块引用总计：**${counts.externalDepsTotal}** 个`);
  lines.push(`  - \`UPPER_SNAKE\` 常量：**${counts.constUpperCount}** 个`);
  lines.push(`  - 函数 / helper：**${counts.fnCount}** 个`);
  lines.push(`  - 对象 / 值常量：**${counts.objCount}** 个`);
  lines.push(`  - 可变 \`let\` 绑定（必须经 getter/setter 或状态容器封装）：**${counts.mutableLetCount}** 个`);
  lines.push(`  - 未归类依赖：**${counts.ungroupedCount}** 个`);
  lines.push(`- UI 块需向主脚本暴露的出口（Exports）：**${counts.uiExportsTotal}** 个`);
  lines.push("");

  lines.push("## 4. 需特别封装的可变 `let` 绑定（共 " + mutableDeps.length + " 个）");
  lines.push("");
  lines.push("这些块外 `let` 绑定不能按值拷贝传入 `deps`，必须通过所属 Facade 或显式 `get/set` 访问器暴露：");
  lines.push("");
  lines.push("| 标识符 | 定义行 | 归属分组 |");
  lines.push("| --- | ---: | --- |");
  for (const dep of mutableDeps) {
    lines.push(`| \`${dep.name}\` | L${dep.line} | \`${dep.group}\` |`);
  }
  lines.push("");

  lines.push("## 5. UI Library 出口清单（Exports，共 " + uiExports.length + " 个）");
  lines.push("");
  lines.push("`createS1pUiModule(deps)` 需向主脚本返回以下被块外引用的标识符：");
  lines.push("");
  lines.push("| 标识符 | 类型 | 当前定义行 |");
  lines.push("| --- | --- | ---: |");
  for (const exp of uiExports) {
    lines.push(`| \`${exp.name}\` | \`${exp.kind}\` | L${exp.line} |`);
  }
  lines.push("");

  lines.push("## 6. 收敛后的 `deps` 分组契约（共 " + grouped.length + " 组，≤ 12 组）");
  lines.push("");
  for (const g of grouped) {
    lines.push(`### \`deps.${g.id}\` — ${g.title}（${g.items.length} 项）`);
    lines.push("");
    const byKind = {
      mutable_let: g.items.filter((x) => x.kind === "mutable_let"),
      fn: g.items.filter((x) => x.kind === "const_fn" || x.kind === "function"),
      upper: g.items.filter((x) => x.kind === "const_upper"),
      other: g.items.filter((x) => x.kind === "const_obj" || x.kind === "const_value" || x.kind === "class"),
    };
    if (byKind.mutable_let.length > 0) {
      lines.push(`- **可变绑定（需访问器，${byKind.mutable_let.length}）**：${byKind.mutable_let.map((x) => `\`${x.name}\``).join(", ")}`);
    }
    if (byKind.fn.length > 0) {
      lines.push(`- **函数（${byKind.fn.length}）**：${byKind.fn.map((x) => `\`${x.name}\``).join(", ")}`);
    }
    if (byKind.upper.length > 0) {
      lines.push(`- **常量（${byKind.upper.length}）**：${byKind.upper.map((x) => `\`${x.name}\``).join(", ")}`);
    }
    if (byKind.other.length > 0) {
      lines.push(`- **对象/值（${byKind.other.length}）**：${byKind.other.map((x) => `\`${x.name}\``).join(", ")}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function main() {
  const args = new Set(process.argv.slice(2));
  const result = scan();

  if (args.has("--write-doc")) {
    const md = renderMarkdown(result);
    fs.writeFileSync(docPath, md, "utf8");
    console.log(`[scan-ui-lib-deps] wrote ${path.relative(repoRoot, docPath)}`);
  }

  if (args.has("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `[scan-ui-lib-deps] UI block L${result.range.startLine}-L${result.range.endLine} (${result.range.lineCount} lines, ${result.budget.uiChars} chars)`
    );
    console.log(
      `[scan-ui-lib-deps] main after split: ${result.budget.remainingMainChars} chars (headroom ${result.budget.remainingMainHeadroom} chars)`
    );
    console.log(
      `[scan-ui-lib-deps] external deps: ${result.counts.externalDepsTotal} (upper=${result.counts.constUpperCount}, fn=${result.counts.fnCount}, obj=${result.counts.objCount}, mutable_let=${result.counts.mutableLetCount}, ungrouped=${result.counts.ungroupedCount})`
    );
    console.log(
      `[scan-ui-lib-deps] exports: ${result.counts.uiExportsTotal}, test hooks in block: ${result.uiTestHooks.map((h) => "#" + h.id).join(", ")}`
    );
    if (result.ungroupedDeps.length > 0) {
      console.log(
        `[scan-ui-lib-deps] ungrouped (${result.ungroupedDeps.length}): ${result.ungroupedDeps.map((d) => d.name).join(", ")}`
      );
    }
  }

  if (args.has("--strict") && result.ungroupedDeps.length > 0) {
    process.exitCode = 1;
  }
}

main();
