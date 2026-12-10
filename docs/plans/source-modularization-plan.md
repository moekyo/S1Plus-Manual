# S1 Plus 源码层模块化拆分与 Rollup 可读构建方案

- **日期**：2026-12-09
- **状态**：**Phase 1 + Phase 2 + Phase 3 + Phase 4 + Phase 5 已完成（`refactor/source-modularization` 分支）**
- **关联文档**：`docs/plans/performance-and-modularization-plan.md`、`docs/plans/p2-ui-lib-deps-inventory.md`
- **适用范围**：`src/`（新增源码目录）、`S1Plus.js`、`S1Plus-UI.lib.js`、`package.json`、`scripts/build-src.mjs`、`scripts/check-release-artifact.js`、`tests/`

---

## 1. 背景与目标

P2 拆出 `S1Plus-UI.lib.js` 后，Greasy Fork 的合规与体积红线已经解决（截至 2026-12-09 实测：`S1Plus.js` 49,231 行 / 1,681,390 字符，距 2,097,152 字符上限留出 415,762 字符余量；`S1Plus-UI.lib.js` 14,635 行 / 536,558 字符）。

但在**源码工程与可维护性**维度，当前仍是在直接编辑两份超大文件，内部依靠分段注释、人工纪律与静态文本绊线维护边界。

**本方案目标**（在不做浏览器扩展、不新增更多运行时 `@require` Library 的前提下）：
1. **开发态彻底模块化**：将主脚本与 UI Library 拆分为 `src/` 下的多文件 ES 模块，按领域职责清晰分层，通过 `import` / `export` 强制依赖边界。
2. **构建态 100% 保持 Greasy Fork 合规**：使用 Rollup（关闭 minify、扁平 scope hoisting）将 `src/` 拼接为可读非压缩源码，写回根目录 `S1Plus.js` 与 `S1Plus-UI.lib.js`。
3. **零破坏兼容既有测试与发布链路**：保留全量 69 个测试、23 处 `/*__S1P_TEST_HOOK_N__*/`、同步架构不变量门禁（INV-1..INV-5）、本地加载器（`S1Plus-Local-Mac.user.js`）与去压缩化发布脚本，全程渐进抽离、每步可回滚。

---

## 2. 技术选型与硬约束

### 2.1 为什么选用 Rollup
- **扁平输出接近手写源码**：Rollup 原生做 ES module scope hoisting，关闭 minify 后不会注入 `__webpack_require__` / `__esm` / `__commonJS` 等 bundler 运行时包装壳，最符合 Greasy Fork「non-minified form, with whitespace and variable names retained」的人工审核口径。
- **最小依赖**：`package.json` 仅引入 `rollup` 一个 `devDependency`，不引入重型构建框架。

### 2.2 必须满足的 5 条工程约束
1. **产物路径不变**：构建输出仍为根目录 `S1Plus.js` 和 `S1Plus-UI.lib.js`，并与 `src/` 同步提交（通过 `--check` 校验防止漂移），确保 Greasy Fork、GitHub Raw、本地加载器和现有 69 个测试无需大改即可继续充当回归门禁。
2. **双产物作用域契约不变**：
   - `S1Plus.js`：`format: "iife"` + `banner` 注入 `src/main/header.txt`，维持顶层 0 声明。
   - `S1Plus-UI.lib.js`：通过薄包装/后处理确保顶层严格 **1 个声明**（`function createS1pUiModule(deps) { ... }`），无 `@grant`/`@resource`/`@match`，直接通过 `scripts/check-release-artifact.js` 与 `scripts/check-top-level-scope.js`。
   - **双产物共享工具的刻意保留**：`escapeHTML`、`sanitizeRecordObject` 等基础函数在 `S1Plus.js`（来自 `src/shared/`）和 `S1Plus-UI.lib.js`（位于 `createS1pUiModule` 闭包内）各保留一份；由于两份脚本需独立加载且 UI 库受限于「顶层严格 1 个声明」，后续 Phase 5 不得尝试跨产物去重而破坏该硬约束。
3. **不破坏既有 CommonJS 测试环境**：`package.json` 显式声明 `"type": "commonjs"`，确保全部 69 个 CommonJS 测试行为不变（并消除 Node 24 向上目录探测 `package.json` 的问题）；构建脚本采用 `.mjs`。
4. **测试钩子完整保留**：构建脚本在写出产物后校验 23 处 `/*__S1P_TEST_HOOK_0__*/`–`/*__S1P_TEST_HOOK_22__*/` 注释均完好存在，防止 Rollup 优化误删或移动。
5. **不削弱任何同步架构不变量**：`syncBaselineBoundary`、`s1pSyncImportBoundary` 等隔离闭包形态在拆分后原样保留，`tests/check-sync-architectural-invariants.js` 的 INV-1..INV-5 必须原样通过。
   - **编号术语更正**：该检查器实际断言的是 INV-1、INV-3、INV-5 三条不变量族（运行输出为 `Static contract check passed (INV-1..INV-5)`）；文件头注释 `[ARCH-INV-6]` 不是第六条不变量，而是「本文件是唯一静态契约白名单」的元标记。早前文档写成的「INV-1..INV-6」会夸大实际覆盖范围，已统一改为 INV-1..INV-5。

---

## 3. 目标目录结构（基于实测代码边界）

```text
src/
├── shared/                     # 纯工具与常量（无 DOM/GM 副作用）
│   ├── hash.js                 # sha256 / deterministicSort
│   ├── sanitize.js             # escapeHTML / URL 白名单 / HTML 策略清洗
│   ├── color.js                # RGBA 解析 / 相对亮度 / 对比度计算
│   └── utils.js                # normalizeNumericId / record 清洗等
├── main/                       # 编译为 S1Plus.js（当前 49,231 行）
│   ├── header.txt              # ==UserScript== 元数据头
│   ├── index.js                # 入口：bootstrap 埋点 + WAF 守卫 + 装配 + runS1PlusInitializer
│   ├── static-resources.js     # S1P_STATIC_DATA / S1P_BASE_CSS 加载
│   ├── debug/                  # L138–1942 + L44019：日志收集器、结构化诊断、调试面板
│   ├── navbar/                 # 导航栏定制、响应式溢出测量与投影
│   ├── theme/                  # L4975–6200：S1 NUX 检测、主题同步、深色对比度修复
│   ├── core-data/              # L21420–25000：CoreBusinessData、SyncImportBoundary、阅读进度分片
│   ├── sync/                   # 锁与心跳、生命周期围栏、基线与派生需求、传输层、同步引擎与 Facade
│   ├── image-viewer/           # L28509–34473：图片查看器、缩放/切换/下载
│   ├── page-effects/           # L37099–44018：设置语义、页面增强投影、屏蔽/引用/评分/补链/新标签
│   ├── floating-controls/      # L45083–46344：悬浮控件管理器
│   ├── editor-paste/           # L46345–48228：弹窗/高级编辑器贴图、Loading、快捷键、附件回收
│   └── init/                   # L48229–49231：初始化阶段框架、deferToIdle、main()
└── ui-lib/                     # 编译为 S1Plus-UI.lib.js（当前 14,635 行）
    ├── header.txt              # Library ==UserScript== 头（无 @grant/@resource/@match）
    ├── index.js                # createS1pUiModule(deps) 装配与 37 项出口
    ├── settings-modal/         # 按页签拆：general / block / tags / bookmarks / progress / sync / appearance / about
    ├── popovers/               # 通用提示浮层、标签浮层、日期选择器
    ├── post-actions/           # 楼层操作栏与作者栏伸缩器
    └── dialogs/                # 确认框、同步对比弹窗、导入导出弹窗
```

---

## 4. 分阶段实施路线

采用 **Strangler Fig（渐进抽离）** 策略，严禁一次性大爆炸重写；每抽完一个模块即运行全量 69 测试并做独立原子提交。

### Phase 0（前置边界）
- 完成当前 `refactor/compliant-ui-lib` 的真机观察期并合入 `main`（或另开独立开发分支），避免 P2 观察期问题与源码拆库互相干扰。

### Phase 1（0.5–1 天）：建立 Rollup 骨架与等价基线
- 新增 `package.json`（`"type": "commonjs"`，仅 `rollup`）和 `scripts/build-src.mjs`（支持默认构建、`--watch` 监听模式、`--check` 一致性校验）。
- 将现有 `S1Plus.js` 与 `S1Plus-UI.lib.js` 原样迁入 `src/main/index.js`（头抽到 `src/main/header.txt`）与 `src/ui-lib/index.js`（头抽到 `src/ui-lib/header.txt`）。
- **验收标准**：
  - `npm run build` 成功产出根目录 `S1Plus.js` 与 `S1Plus-UI.lib.js`；
  - 23 处 `/*__S1P_TEST_HOOK_N__*/` 校验全通过；
  - 全量 **69 / 69** 测试、`scripts/check-top-level-scope.js`、`scripts/bench-hotspots.js` 全部通过；
  - 字符数与拆前基线基本持平（波动 `< 1%`）。

### Phase 2（1–2 天）：抽离低耦合叶子模块（✅ 已完成）
- 实际拆离：`src/shared/`（4 模块）→ `src/main/editor-paste/`（1,894 行）→ `src/main/floating-controls/`（36 行；悬浮控件主体 UI 已在 P2 迁入 `S1Plus-UI.lib.js`，主脚本仅剩 `manageFloatingControls` 调度入口）→ `src/main/theme/`（1,122 行）。
- **实测结果**：`src/main/index.js` 从 49,148 行降至 45,952 行（净减 3,196 行，整文件相对拆前 49,231 行净减 3,279 行），全量测试（70/70，含新增 `test-src-artifact-sync.js`）与 `scripts/verify-pure-move.js` 纯搬迁校验通过。

### Phase 3（2–3 天）：抽离中大型业务子系统（✅ 已完成）
- 实际拆离：`src/main/debug/index.js`（2,477 行）→ `src/main/navbar/index.js`（1,392 行）→ `src/main/image-viewer/index.js`（3,795 行）→ `src/main/page-effects/{scroll-guard,dom-effects,settings-semantics,projection}.js`（4 文件，共 2,262 行）→ `src/main/init/index.js`（1,059 行）。
- **实测结果**：
  - `src/main/index.js` 从 45,952 行降至 35,595 行（Phase 3 净减 10,357 行，累计相对拆前 49,231 行净减 13,636 行）；
  - 产物字符增长：`S1Plus.js` 在 Phase 3 从 1,682,488 字符（`2c3fa87`）增至 **1,720,733 字符 / 1,784,294 字节**（**+38,245 字符 / +2.27%**，**+596 行**，主要为工厂壳、返回对象、解构与 getter 桥接），距 `2,097,152` 上限余量由 414,664 字符（19.8%）收窄至 **376,419 字符（17.9%）**；`S1Plus-UI.lib.js` 仍与拆前逐字节一致；
  - 校验全绿：AST `TemplateElement` 1,296/1,296 零差异；新增 `scripts/check-module-boundaries.js`（纳入 `check-release-artifact.js` 与 `test-src-artifact-sync.js`），15 个已抽离模块 0 个未声明自由标识符；70/70 全量测试与 `scripts/bench-hotspots.js` 全绿。
- **原则**：纯搬迁与显式依赖导入，不在搬迁提交中夹带业务逻辑改写（同步将 3 处依赖相邻函数名作切片终点的静态正则测试升级为词法安全的 `extractFunctionBlock`，零断言削弱）。

### Phase 4（3–4 天）：抽离核心数据与同步引擎（高不变量区）（✅ 已完成）
- 实际拆离（4 个原子提交，共 9 个新模块 + `deepCloneSyncValue` 迁入 `src/shared/utils.js`）：
  - **4.1** `src/main/core-data/index.js`（1,342 行：直接 ES 导出 `CoreBusinessData` 比较/分片/适配器 + 10 依赖窄工厂 `createCoreBusinessDataFactory`）；
  - **4.2** `src/main/sync/result-phase-policy.js`（147 行）、`src/main/sync/lifecycle-adapter.js`（262 行）、`src/main/sync/dirty-scheduler.js`（168 行）、`src/main/sync/title-status.js`（1,468 行，含 Hook 8）；
  - **4.3** `src/main/sync/transport.js`（1,059 行，LAN + GitHub/Gist 纯传输层，0 外部 `let`）、`src/main/sync/system-facade.js`（713 行，含 Hook 13/14，0 外部 `let`）、`src/main/core-data/reading-progress.js`（341 行）；
  - **4.4** `src/main/core-data/settings.js`（1,281 行，含 Hook 5/6/7，0 外部 `let`）。
- **不变量刻意保留边界**：`syncBaselineBoundary`、`s1pSyncImportBoundary`、`bumpLocalContentGeneration` 与 `performAutoSync` 保留在 `src/main/index.js` 内共址，既原样满足 INV-1..INV-5（含 `bumpLocalContentGeneration` 精确出现 3 次、`setSyncBaselineState` 闭包隔离等反绕过绊线），又避免了 150+ 依赖宽工厂壳带来的 25k+ 字符膨胀。
- **实测结果**：
  - `src/main/index.js` 从 35,595 行降至 **29,423 行**（Phase 4 净减 **6,172 行**，累计相对拆前 49,230 行净减 **19,807 行 / -40.2%**）；
  - 产物字符增长：`S1Plus.js` 在 Phase 4 从 **1,720,833 字符（`2233bc6`）** 增至 **1,753,547 字符 / 1,817,108 字节**（Phase 4 增 **+32,714 字符 / +1.90%**），距 `2,097,152` 上限余量 **343,605 字符（16.4%）**，稳居 250,000 红线之上；`S1Plus-UI.lib.js` 仍与拆前逐字节一致；
  - 校验全绿：`scripts/check-module-boundaries.js` **24 个已抽离模块 0 违规**、`tests/check-sync-architectural-invariants.js` INV-1..INV-5 全通过、AST `TemplateElement` **1,296 / 1,296 零差异**、`scripts/bench-hotspots.js`（speedup ~2.7–2.8× / styleRecalcTriggers 1 / templateCreations 0）、**70 / 70** 全量测试通过（同步将 `test-title-sync-status.js` 升级为 `extractFunctionBlock`、`test-settings-tab-panel-css.js` 两处阅读记录弹窗断言改为缩进无关正则，零断言削弱）。

### Phase 5（2–3 天）：拆分 `src/ui-lib/` 内部（✅ 已完成）
- 实际拆离（4 个原子提交，共 8 个模块 + `scripts/build-src.mjs` 新增纯字符串拼接 `createUiLibScopeWrapPlugin()` 确保顶层严格 1 个声明）：
  - **5.1** `src/ui-lib/auto-sign/index.js`（452 行，含 Hook 12）、`src/ui-lib/floating-controls/index.js`（304 行），并将 `scripts/check-module-boundaries.js` 扩展覆盖 `src/ui-lib/**/*.js`；
  - **5.2** `src/ui-lib/popovers/index.js`（827 行）、`src/ui-lib/reading-progress/index.js`（1,593 行）、`src/ui-lib/post-actions/index.js`（900 行）；
  - **5.3** `src/ui-lib/dialogs/index.js`（2,569 行）、`src/ui-lib/manual-sync/index.js`（1,793 行，含 Hook 10）；
  - **5.4** `src/ui-lib/settings-modal/index.js`（6,298 行）。
- **实测结果**：
  - `src/ui-lib/index.js` 从 14,626 行降至 **927 行**（净减 **13,699 行 / -93.7%**），收口为纯 12 组解构 + 8 模块装配入口；
  - 产物字符变化：`S1Plus-UI.lib.js` 为 **566,618 字符 / 587,071 字节**（较拆前 536,558 字符增 **+30,060 字符 / +5.60%**，距 `2,097,152` 上限余量 **1,530,534 字符 / 73.0%**）；`S1Plus.js` 维持 **1,753,547 字符 / 1,817,108 字节**（余量 **343,605 字符 / 16.4%**）；
  - 校验全绿：`tests/test-ui-lib-contract.js`（A1–A4 / B1 全通过，对外严格 1 个顶层声明）、`scripts/check-module-boundaries.js`（**32 个已抽离模块 0 违规**）、`scripts/check-top-level-scope.js`、`scripts/check-release-artifact.js --check-libs-only`（完整发布门禁 `scripts/check-release-artifact.js` 已通过 `S1Plus-UI.lib.js` 首行元数据块与体积校验，仅在 `<LIB_ID>` 占位符处按设计停驻，拿到真实 `<LIB_ID>` 后可全量通过）、`tests/test-src-artifact-sync.js`（新增双产物首行 `==UserScript==` 元数据块与 UI 库 `@grant/@resource/@match` 禁令断言）、`tests/check-sync-architectural-invariants.js`（INV-1..INV-5）、AST `TemplateElement` 双产物零差异（`S1Plus.js` 1,296/1,296、`S1Plus-UI.lib.js` 706/706）、`scripts/bench-hotspots.js`（speedup ~2.7–2.8× / styleRecalcTriggers 1 / templateCreations 0）、**70 / 70** 全量测试通过。

### Phase 6（长期渐进，可选）：测试方式演进
- 后续新增或改造模块时，优先直接 `import` `src/` 下的模块编写纯单元测试，不再往 `tests/s1plus-test-hooks.js` 新增字符串注入钩子。
- 既有 69 个测试继续运行在拼接后的 `S1Plus.js` + `S1Plus-UI.lib.js` 上，作为最终发布产物的端到端回归护栏。

---

## 5. 主要风险与防呆护栏

| 风险 | 影响 | 应对措施 |
| --- | --- | --- |
| **Rollup 标识符冲突重命名**（自动生成 `foo$1`） | 触发依赖源码标识符名的静态正则测试失败 | 每抽一个模块立刻跑全量 69 测试；跨模块避免同名顶层变量，必要时在源码侧显式命名 |
| **修改 `src/` 后忘记重新 build** | `src/` 与根目录 `S1Plus.js`/`S1Plus-UI.lib.js` 漂移 | `scripts/build-src.mjs --check` 内存构建并逐字节比对磁盘产物，纳入 `check-release-artifact.js` 门禁 |
| **开发流多一步构建** | 本地油猴调试体验下降 | 提供 `npm run watch` 增量重建，配合 `S1Plus-Local-Mac.user.js` 保持保存即生效 |
| **产物引入 Greasy Fork 禁用特征** | 触发合规风险或审核拒审 | `scripts/check-release-artifact.js` 强制校验字符上限（`≤ 2,097,152`）、禁 minify、禁 `sourceMappingURL`/Base64、`node --check` 与顶层声明 |
