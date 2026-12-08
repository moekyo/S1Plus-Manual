# S1 Plus 合规瘦身、性能优化与模块化演进方案

- **日期**：2026-12-08
- **状态**：已定调——**彻底合规路线（放弃 minify 发布，回到可读源码 ≤ 2,097,152 字符）**
- **适用范围**：`S1Plus.js`、`S1Plus-static-data.json`、`docs/adr/0002-release-artifact-minification.md`、`scripts/`、`tests/` 及后续 Greasy Fork Library
- **目标**：
  1. 消除 Greasy Fork 书面规则下的下架风险（彻底停止用 Terser minify 绕过体积限制，回到非压缩可读源码发布）；
  2. 通过拆出 `UI 创建` 为 Greasy Fork 官方 Library，一步把主脚本可读源码压回 **~164 万字符**（距离 2,097,152 字符上限留出 ~45 万字符安全余量）；
  3. 保持并固化运行时热点优化成果，以全量 64 个测试与架构不变量门禁保障重构零回归。

---

## 1. Greasy Fork 合规红线（权威口径）

直接对照 Greasy Fork 官方 `code-rules`、`external-scripts` 与 Rails 源码 `app/models/script_version.rb`：

1. **上限是字符数，不是字节数**
   - `MAX_CODE_LENGTH = 2.megabytes`（`validates :code, length: { maximum: 2_097_152 }`），Rails `length` 按**字符（code points）**计数。
   - **硬目标**：发布到 Greasy Fork 的每份脚本与 Library，其**未压缩可读源码**均须 `≤ 2,097,152` 字符。
2. **禁止 obfuscation 与 minification（仅外部 CDN 代码豁免 minify）**
   - 官方规则明文要求发布到 Greasy Fork 的脚本与 Library 必须保持 **non-minified form, with whitespace and variable names retained**，且 **Scripts may not be minified to fit under this limit**。
   - 现状（`terser --compress --format comments=false` 生成单行 `dist/S1Plus.user.js`）虽因 Greasy Fork `do_lenient_saving` 对已有脚本自动放行而未阻断保存，但明确违反书面规则，存在管理员人工审核下架风险。
   - **本次决策**：放弃 minify 发布路线，未来发布物恢复为可读源码，并同步修订 `docs/adr/0002-release-artifact-minification.md`。
3. **允许的外部引用机制**
   - `@resource`：允许加载非代码数据（CSS、JSON，如 `S1Plus.css`、`S1Plus-static-data.json`）；**严禁**配合 `eval` / `new Function` 动态执行外部 JS。
   - `@require`：允许引用 Greasy Fork 官方 Library（固定版本 URL：`https://update.greasyfork.org/scripts/<id>/<version>/<name>.js`），每份 Library 享有独立的 `2,097,152` 字符配额，且同样必须保持 **non-minified 可读源码**。

---

## 2. 现状实测与可审计基线（2026-12-08）

### 2.1 字符数与体积实测

| 对象 | 行数 | 字符数（Rails 口径） | 字节数 | 距 2,097,152 字符上限 |
| --- | --- | --- | --- | --- |
| `S1Plus.js`（可读源码） | 62,884 | **2,185,761** | 2,269,201 | **超出 88,609 字符（+4.2%）** |
| `dist/S1Plus.user.js`（历史压缩产物，将废弃） | 1（正文单行） | 1,458,077 | 1,505,254（≈1.44 MiB） | 余 639,075 字符（但不合规） |
| `S1Plus-static-data.json`（`@resource`） | — | — | 90,780 | 不计入主脚本配额 |
| `S1Plus.css`（`@resource`） | — | — | 236,061 | 不计入主脚本配额 |

### 2.2 已核实的大区块边界（源码级实测，非估算）

- **`// --- UI 创建 ---`（`S1Plus.js:L44621–L58827`，设置弹窗主体等）**：**14,207 行 / 543,721 字节**（约 51–53 万字符）。
- **`// --- 全局调试控制台 ---`（`S1Plus.js:L87–L1892`）**：**1,806 行 / 68,924 字节**。
- **UI Showcase 渲染器 + 预览背景（`S1Plus.js:L43260–L44400`）**：**1,141 行 / 41,490 字节**。
- **剩余可外置静态模板/分组配置（`S1Plus.js:L4132–L4520`）**：**16,226 字节**（图标与大部分模板已在 `S1Plus-static-data.json` 中，单靠继续外置数据**无法**填平 88,609 字符缺口）。
- **缩进与注释**：缩进约 406,749 字符、注释 935 行（45,140 字符 / 81,542 字节）——按合规原则**不通过删缩进或删注释换空间**。

### 2.3 已落地的运行时热点优化与基准性质说明

已完成 10 项运行时热点优化（锚点 `elementsFromPoint` 动态网格探针 + best-effort 顶栏兜底、深色模式对比度 Read/Write 分相位 + `ctx` 缓存 + 零分配判定、SVG 清洗策略预编译与缓存、主题 `MutationObserver` 快速剪枝、autolink `TreeWalker` 根节点与子树剪枝、`renameAuthorLinks` 单次扫描、`hideBlockedUserQuotes` 无屏蔽快路径与空容器清理、`hideBlockedUserRatings` 行级 UID 缓存、`hasComparableValueChanged` 引用短路、`saveSyncDiagnostics` 移除双重序列化）。

**基准脚本定位说明**：
- 仓库已新增 `scripts/bench-hotspots.js`（`node scripts/bench-hotspots.js`），基于 Node + 手工 DOM stub，**不含真实浏览器布局引擎**。
- 因此，对 3 项 DOM 热点，它的定位是**调用次数与读写分相位的静态回归栅栏**（保证 `getPostAnchorScrollOffset` 仅触发 `2` 次 `getComputedStyle`、`applyNuxDarkTextContrastFix` 仅触发 `1` 次 `styleRecalcTriggers`、`sanitizeInlineActionLabelHtml` 命中缓存后 `0` 次 `<template>` 创建），而非真实浏览器毫秒级帧率证明。
- `hasComparableValueChanged` 为纯 JS 逻辑，脚本内已内置 `hasComparableValueChangedLegacy` 同机 A/B 对照组（1,000 条 × 500 次，同机实测稳定提速 **~2.5×–2.9×**，同引用场景 O(1) 短路）。

### 2.4 测试基建现状（影响拆库工作量的关键实测）
- 全量测试：**64 个测试文件**（63 个顶层 `tests/test-*.js` & `tests/check-*.js` + `tests/settings-migration/test-settings-migration.js`），当前全部通过。
- `tests/s1plus-test-hooks.js`：源码中共有 **23 处** `/*__S1P_TEST_HOOK_N__*/` 注入点，其中 **4 处**（`20`、`10`、`11`、`12`）位于 `L44500–L59000`。
- `tests/check-sync-architectural-invariants.js`：**直接 `fs.readFileSync` 读取 `S1Plus.js` 源码文本做静态断言**（第 21 行），拆库时必须同步改造为扫描全部源文件。

---

## 3. 重排后的分阶段执行路线

### P0（1–2 天）：校准红线、文档与回归栅栏（不拆代码）
**目标**：先把仓库的合规口径、测试断言和 ADR 对齐到 Greasy Fork 真实规则。

1. **同步修订所有受「停止 minify 发布」影响的文档与发布脚本清单**：
   - ADR 与文档：`docs/adr/0002-release-artifact-minification.md`（标注废弃/替代）、`docs/release-artifact-minification.md`、`docs/agents/repository-guide.md:204`（修正「2 MiB 仅约束产物不约束可读源码」的旧表述）、`.agents/skills/userscript-release/SKILL.md`。
   - 构建与发布链路：规划 `scripts/build-release-artifact.js`、`scripts/check-release-artifact.js`、`scripts/publish-release-min.sh`、`release-min` 分支去留，以及 Greasy Fork `sync_identifier` 切回可读源码入口。
2. **对齐尺寸测试口径**：
   - 更新 `tests/test-release-artifact-size.js`（移除 `readable source ... (not limited)` 旧表述并处理停用 `dist/` 产物后的断言，避免误报）：明确校验目标为**可读源码的 Rails 字符数**（`Array.from(code).length <= 2_097_152`）；P2 落地前先作为超额字符进度追踪，P2 落地后切换为硬断言。
   - 预留 `@require` 白名单机制（仅允许 `https://update.greasyfork.org/scripts/<id>/<version>/<name>.js` 固定版本链接）。
3. **补齐自动化次数栅栏**：在测试套件中为 `getComputedStyle` 调用次数上限和 `applyNuxDarkTextContrastFix` 读写分相位加上断言，防止后续改动退化。
4. **首屏轻量化收尾（仅限零时序风险项）**：
   - 第一批只延后 `start debug log collector` 与 `register auto-sync indicator debug api` 等纯调试/UI 项至 `requestIdleCallback`。
   - `initialize sync system` 及跨标签同步初始化牵动 `startup sync freshness` / foreground probe gate 时序，**不在 P0 改动**，待具备「idle 延后等价性」专项测试后再评估。

---

### P1（2–3 天，可选前置清理）：低成本外置剩余纯数据
**目标**：做 Greasy Fork 官方明确推荐的纯数据外置，为后续拆库扫清杂项（**不指望靠本阶段单独达标**）。

1. 将 `S1Plus.js:L4132–L4520` 剩余的 `LINK_OPEN_MODE_TOOLTIP_TEMPLATE`、`SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE`、`AUTO_SYNC_INDICATOR_DEBUG_PANEL_GROUPS`（合计 ~16 KB）迁入 `S1Plus-static-data.json`（`@resource`）。
2. **明确排除 UI Showcase 与调试控制台**：`UI Showcase`（`L43260–L44400`）与全局调试控制台留在主脚本，**不随 P2 一起搬迁**，避免把 12 个日志可变绑定与测试钩子 `#9` 拖入跨文件边界。
3. **不删缩进、不删注释、不做代码压缩**。

---

### P2（核心主线，预估 3–4 周，本估时按依赖收敛路径计）：仅拆出 `UI 创建`（`L44621–L58826`）为 Greasy Fork 官方 Library
**目标**：**一步解决 88,609 字符超限问题并彻底停用 minify 发布**。需诚实预期：本阶段的首要收益是**合规字符数达标**，而非自动获得架构完全解耦。

#### 2.1 拆分方案（按可读字符数核算）

| 产物 | 形态 | 可读字符数（实测） | 距 2,097,152 上限余量 | 职责范围 |
| --- | --- | --- | --- | --- |
| **主脚本 `S1Plus.js`** | 非压缩可读源码 | **1,676,612 字符**（实测） | **420,540 字符（20.1%）** | 浏览核心、5 大 Facade、核心业务数据、同步引擎、导航栏、阅读进度、屏蔽过滤、NUX 深色、UI Showcase 与调试控制台 |
| **Library：`S1Plus-UI.lib.js`** | Greasy Fork Library（非压缩可读源码，无 `@grant`/`@resource`） | **536,292 字符**（实测，含工厂包装） | **1,560,860 字符（74.4%）** | 仅 `// --- UI 创建 ---`（`L44621–L58826`，14,206 行，仅含 `#10`、`#12`（`#11` 保留在主脚本）） |

- **拆库字符净增说明**：主脚本与 Library 合计 2,212,904 字符，较拆库前单文件（2,185,761 字符）净增 27,143 字符，为依赖名在装配对象与解构头部各列一次及访问器包装的固定成本。
- **资源与权限归属固化**：`S1Plus-UI.lib.js` **不声明 `@resource`、不声明 `@grant`、不重复注入 CSS**；`S1Plus-static-data.json` 与 `S1Plus.css` 仍只由主脚本持有并经 `deps` 传入，避免重复拉取 90 KB 静态数据及样式注入顺序耦合。

#### 2.2 P2 前置必做子任务：依赖面收敛（缺此步不开始搬文件）
通过可重跑扫描器 `node scripts/scan-ui-lib-deps.js --strict` 实测，`UI 创建`（`L44621–L58826`）引用了块外 **308** 个标识符（含 19 个可变 `let` 绑定），并需向主脚本回传 **37** 个出口。完整清单见 `docs/plans/p2-ui-lib-deps-inventory.md`。
- **前置动作（3–5 天）**：按清单中的 **12 个命名分组对象**（`imageViewer`、`settings`、`coreData`、`syncLocksAndScheduler`、`syncIndicatorAndManual`、`syncTransport`、`themeAndNux`、`tooltipsAndModals`、`iconsAndTemplates`、`domAndSanitize`、`pageEffects`、`runtimeAndDiagnostics`）完成依赖面收敛与显式 `getXxx / setXxx` 访问器封装，过审后再搬迁文件。

#### 2.3 作用域假设、管理器兼容边界与防冲突硬护栏
- **禁止**使用 `globalThis.__S1P_MODULES__` 注册表，避免向论坛页面上下文暴露注入面或破坏 `Core Business Data Interface` 封闭作用域不变量。
- **共享沙箱作用域边界**：`S1Plus-UI.lib.js` 仅在顶层声明单个工厂函数（如 `const createS1pUiModule = (deps) => Object.freeze({ ... })`），利用 **Tampermonkey 与 Violentmonkey ≥ 2.21** 中 `@require` 与主脚本共享同一隔离词法作用域的特性完成装配。
  - **兼容声明**：Greasemonkey 4.x 中 `@require` 在独立 IIFE 求值，无法直接读取库顶层 `const`，方案明确**仅正式支持 Tampermonkey 与 Violentmonkey ≥ 2.21**（不在库中为 GM4 退回 `globalThis` 暴露面）。
- **顶层重名 = SyntaxError 护栏（Tampermonkey 特有硬约束）**：
  - 共享顶层词法作用域意味着主脚本与 Library 的顶层 `const`/`let`/`class`/`function` 只要出现**任意一个同名标识符**，真机加载时即直接抛出 `SyntaxError` 导致整份脚本失效。
  - **必加护栏 1**：`scripts/check-release-artifact.js` 增加静态校验，解析并断言主脚本与 Library 的顶层声明集合**零交集**。
  - **必加护栏 2**：改造 `tests/s1plus-test-helpers.js`，按 `@require` 顺序将 `S1Plus-UI.lib.js` + `S1Plus.js` **拼接为单个 vm 脚本**求值，让顶层重名冲突在 CI 即刻暴露；同时在两份源码中正确展开 23 处 `__S1P_TEST_HOOK_*`（含迁入 UI 库的 4 处：`20`、`10`、`11`、`12`）。
  - **必加护栏 3（真机冒烟）**：搬迁完成后在真实 Tampermonkey 环境中加载主脚本 + Library，验证 `typeof createS1pUiModule === "function"` 且设置弹窗/同步诊断/UI Showcase 均可正常打开（Node vm 无法替代真机沙箱验证）。

#### 2.4 其余工程成本与发版变更
1. **`tests/check-sync-architectural-invariants.js` 改造**：当前第 21 行直接 `fs.readFileSync("S1Plus.js")`，拆库时须改为扫描主脚本 + Library 全部源码文件。
2. **发版与 Greasy Fork 同步链路**：为 `S1Plus-UI.lib.js` 在 Greasy Fork 建立独立 Library 条目与同步 webhook；停用 `scripts/build-release-artifact.js` 的 Terser minify 与 `release-min` 发布；修改 Library 时严格遵循「先发 Library → 更新主脚本 `@require` 固定版本号 → 再发主脚本」的强序发版流程。
3. **首屏加载 Trade-off（诚实告知）**：`@require` 是同步阻塞加载，拆出 1 个 Library 会使首次安装或 Library 升级时多 1 次对 `update.greasyfork.org` 的跨域拉取（之后由脚本管理器本地缓存）；需在 `README.md` 与发版说明中透明记录。

---

### P3（长期可选，先做原型再决策）：MV3 浏览器扩展评估
**目标**：仅在明确有独立扩展分发需求时推进，不作为当前性能优化的预设前提。

- **进入 P3 前必须先完成两项可行性验证（Spike）**：
  1. **同步 GM 存储语义原型**：`S1Plus.js` 有 90 处同步 `GM_getValue`、79 处 `GM_setValue`、12 处 `GM_addValueChangeListener`，而 MV3 `chrome.storage.local` 为异步 API。需先验证「启动前全量预载内存镜像 + 写穿 + 跨标签变更监听」在多标签读写并发下能否完全保持同步读写语义，**不低估其复杂度**。
  2. **权限与构建策略**：评估 `@connect *`（Gist + 用户自建 LAN Hub）在 MV3 下采用 `optional_host_permissions` 的交互成本，以及 MV3 `content_scripts` 打包/动态 `import()` 引入第二套构建的维护代价。
- **不预设未实测的性能倍数**：扩展版性能收益须在原型阶段用真实 Chrome Performance trace 实测得出，不提前写死倍数预期。

---

## 4. 防回归工程护栏

1. **全量 64 测试门禁**：每个阶段改动合入前，必须全量跑通全部 64 个 Node 测试（含 `check-sync-architectural-invariants.js` 与 `test-safe-sync-execution.js`）。
2. **字符上限硬断言**：P2 完成后，`tests/test-release-artifact-size.js` 直接校验可读源码 `S1Plus.js` 与 `S1Plus-UI.lib.js` 各自 `Array.from(code).length <= 2_097_152`，且禁止 minify。
3. **热点次数回归栅栏**：保留 `scripts/bench-hotspots.js` 并在单元测试中锁定关键调用次数上限，避免全页 `body *` 扫描或深色模式读写抖动回退。
4. **独立原子 Commit**：将本轮已完成的运行时热点优化、测试补充与计划文档按主题拆分为独立 commit，便于审查与 `git bisect`。
