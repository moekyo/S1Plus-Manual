# S1 Plus 源码模块化重构（Phase 1–6.1）交接总结

- **日期**：2026-12-10
- **分支**：`refactor/source-modularization`
- **提交范围**：`bf9ea55`（拆分前基线）→ Phase 6.1 宽工厂瘦身提交
- **状态**：Phase 1–6.1 代码全部完成，全部门禁绿；**未合入 `main`、未发布、未做真机观察**
- **关联文档**：`docs/plans/source-modularization-plan.md`（实施方案与逐阶段数据）、`docs/plans/performance-and-modularization-plan.md` §2.5（观察期与合并门槛）

---

## 1. 一句话结论

`S1Plus.js` 与 `S1Plus-UI.lib.js` 的维护形态，从「两份超大单文件」变成「`src/` 多文件 ES 模块 + Rollup 无压缩可读构建」。产物仍是两份可直接供 Greasy Fork 审核的**非压缩源码**，运行时结构、依赖注入面、顶层作用域契约、23 处测试钩子、同步架构不变量全部保持；**逻辑零改写**（AST 层面可证明）。

---

## 2. 成果总表（实测）

### 2.1 源码瘦身

| 文件 | 拆分前 | 现在（Phase 6.1 后） | 变化 |
|---|---:|---:|---:|
| `S1Plus.js`（产物） | 1,681,390 字符 | **1,393,642 字符** | **-287,748 / -17.11%** |
| `S1Plus-UI.lib.js`（产物） | 536,558 字符 | **957,880 字符** | +421,322 / +78.52% |
| `src/main/index.js`（真源） | 49,148 行 | **29,104 行** | **-20,044 / -40.8%** |
| `src/ui-lib/index.js`（真源） | 14,625 行 | **1,168 行** | **-13,457 / -92.0%** |

> Phase 1–5 拆分使主产物因装配脚手架略涨至 1,754,273 字符；Phase 5.5–5.7 反向迁入 4 个模块、Phase 6.1 再做宽工厂瘦身（68 个仅库内使用的常量与图标直接内聚至库内），主产物总计回收 **360,631 字符**，且两份产物在 Phase 6.1 同步缩小，均位于 2 MiB 上限的 69% 与 48% 以内。

### 2.2 合规余量

| 文件 | 字符 | 字节 | 字符余量（占比） | 字节余量（占比） |
|---|---:|---:|---:|---:|
| `S1Plus.js` | 1,393,642 | 1,446,273 | **703,510（33.5%）** | **650,879（31.0% / 635.6 KiB）** |
| `S1Plus-UI.lib.js` | 957,880 | 989,597 | **1,139,272（54.3%）** | **1,107,555（52.8% / 1,081.6 KiB）** |

**体积红线**：每阶段结束必须记录 `S1Plus.js` 余量；**余量跌破 250,000 字符时，暂停「纯搬迁 + 宽工厂」策略**，转为直接 ES 导出或真正的结构减重（已写入 `source-modularization-plan.md` Phase 4 硬门禁）。

### 2.3 逐阶段数据

| Phase | 提交 | 内容 | 主产物字符 | 库产物字符 | `src/main/index.js` |
|---|---|---|---:|---:|---:|
| 基线 | `bf9ea55` | 拆分前 | 1,681,390 | 536,558 | — |
| 1 | `d063cdf` | Rollup 骨架 + 等价基线 | 1,681,388 | 536,558 | 49,148 |
| 2 | `a69f1f6`…`d8150f2` | shared / editor-paste / floating-controls / theme | 1,681,943 | 536,558 | 45,951 |
| — | `75c1418` `3be3ead` `2c3fa87` | 构建链路修复（见 §10） | 1,682,488 | 536,558 | 45,951 |
| 3 | `fddd62a`…`433dac3` + `2233bc6` | debug / navbar / image-viewer / page-effects / init | **1,720,833**（+38,345） | 536,558 | **35,597** |
| 4 | `08d66d6`…`b610ba7` + `38f200f` | core-data / sync（9 模块） | **1,753,547**（+32,714） | 536,558 | **29,423** |
| 5 | `656bea7`…`f020e10` + `a085034` | ui-lib 内部 8 模块 + 元数据修复 | 1,753,547 | **566,618** | 29,423 |
| 5.5 | `94317ca` | `editor-paste` + `navbar` 反向迁入 ui-lib + 库 AST 安全缩进 | **1,643,970**（-110,303） | **708,503** | **29,406** |
| 5.6 | `a6611bb` | `image-viewer` 及弹窗原语反向迁入 ui-lib | **1,504,340**（-139,630） | **852,000** | **29,349** |
| 5.7 | `66019e5` | `debug` 整块反向迁入 ui-lib（零拆分纯搬迁） | **1,402,335**（-102,005） | **958,693** | **29,345** |
| — | `b0f454f` | 修复 A3 空扫门禁并补齐反向注入契约文档 | 1,402,335 | 958,693 | 29,345 |
| 6.1 | `a881762` | 宽工厂瘦身：68 个仅 ui-lib 使用的常量与图标内聚进库 | **1,393,642**（-8,693） | **957,880**（-813） | **29,104** |

#### Phase 5.5–6.1 反向迁移与宽工厂瘦身说明
- **目标**：将稀缺的主产物额度挪向宽松的 `S1Plus-UI.lib.js`，并在 Phase 6.1 清除冗余的跨产物透传，主产物字节余量从 272.5 KiB 提升至 **635.6 KiB**。
- **导航栏反向回调契约（刻意分工 1）**：`lib/navbar` → `main.updateNavbarSyncButton` → `lib.requestNavbarLayoutReconcile` 存在一处调用期反向回调。`updateNavbarSyncButton` 强依赖留在主脚本的同步子系统 UI（`renderNavbarAutoSyncIndicator`、`renderNavbarPersistentSyncAlert`），因此刻意将「导航栏布局与溢出」放库、「导航栏同步按钮」留主脚本，并通过 `pageEffects.updateNavbarSyncButton` 注入（定义在 `createS1pUiModule` 调用前，无初始化期 TDZ）。后续若迁移同步按钮需先解耦同步状态指示器，切勿直接将两者同时搬迁导致隐式环。
- **Modal 类名与关闭按钮构造契约（刻意分工 2）**：`buildModalCloseButtonHtml`、`buildS1pFullscreenModalClassName`、`buildSettingsSecondaryModalClassName`、`buildS1pDialogContentClassName` 刻意留在主脚本，并通过 `tooltipsAndModals` 注入给库内 `settings-modal` / `dialogs` / `image-viewer` 使用。原因是三个类名构造函数依赖主脚本启动期插值 `s1p-base-css` 的类名常量且被主脚本 `core-data/reading-progress.js` 共用，而 `buildModalCloseButtonHtml` 依赖主脚本的 `setCustomTooltip` 与 `setSanitizedIconHtml`。后续若要消除这组反向注入，需先抽离共享 CSS 类名常量并连同 `reading-progress` 弹窗一起收敛。
- **跨产物与库内惰性包装通用规则**：主脚本中任何在 `createS1pUiModule(...)` 调用**之前**构造、又需要调用库导出符号的模块或对象（如 `dom-effects` 中的 `isPrimaryUnmodifiedClick`），以及库内先初始化模块回调后初始化模块（如 `settings-modal` 回调 `initializeNavbar`），一律使用 `(...args) => target(...args)` 惰性包装以规避初始化期 TDZ，不可擅自去掉。
- **库产物缩进修复**：`scripts/build-src.mjs` 的 `createUiLibScopeWrapPlugin` 现通过 `rollup/parseAst` 对提升到 `createS1pUiModule` 内的模块声明补齐 2 空格缩进并跳过所有 `TemplateElement` 区间，保证 AST 模板字面量变更严格为 0，同时消除了函数体内的零缩进代码行。
- **体积构成（避免误读成本）**：Phase 5.5 库产物 `566,618 → 708,503`（**+141,885 字符**）包含代码搬入 `+105,367` 与 AST 缩进 `+36,518`（纯格式）；主产物对应 `−110,303`。随后 Phase 5.6（`image-viewer`）、Phase 5.7（`debug`）与 Phase 6.1（宽工厂瘦身）持续回收主产物，主产物字符余量现已达 **33.5%**（703,510 字符 / 635.6 KiB）。
- **图片查看器与弹窗原语（Phase 5.6）**：`image-viewer` 内含的 8 个弹窗基础原语（`mountS1pModalSurface`、`closeS1pModalSurface`、`runS1pLayeredModalOpenSequence` 等）一并迁入库内首位置初始化，消除了原先从 main 传入 ui-lib 的 8 项依赖；`createDomEffectsModule` 对 `isPrimaryUnmodifiedClick` 采用延迟包装避免初始化期 TDZ。
- **调试与诊断模块（Phase 5.7）**：原 `createDebugModule` 本身就在 `createS1pUiModule` 紧前位置调用且期间无导出被同步执行，因此实现了**零拆分整块纯搬迁**至 `src/ui-lib/debug/index.js`，同时移除了原先由 main 传入 ui-lib 的 5 项诊断依赖，并显式注入 `isS1pStandaloneVerificationPage` 满足 Hook 0。
- **宽工厂瘦身（Phase 6.1，已完成）**：将经核验仅由 `ui-lib` 消费的 **68 个纯常量与 `SVG_ICON_*`**（36 项 `image-viewer`、12 项 `popovers`、8 项 `reading-progress`、7 项 `settings-modal`、1 项 `debug`、4 项库内多模块共用常量/图标）直接迁入库内与对应叶子模块，复用已注入的 `getS1pStaticIcon`。结果：`createS1pUiModule` 注入键 A1 从 **394 → 327（-67）**，`image-viewer` 依赖 **62 → 27**，`popovers` **25 → 14**，`reading-progress` **38 → 30**，`settings-modal` **171 → 165**，`debug` **67 → 66**；主产物再减 **8,693 字符 / 9,477 B**，库产物亦因消除双层透传同步缩小 **906 字符 / 144 B**。被测试引用的 5 项（`SVG_ICON_EYE`、`SVG_ICON_EYE_SLASH`、`SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_*`、`SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID`）与插值到 `S1P_BASE_CSS_TOKEN_VALUES` 的 6 项动画/弹窗常量、`S1P_UI_SHOWCASE_DATA`（包装 `S1P_STATIC_DATA`）刻意留在 `main`。

### 2.4 模块清单（32 个已抽离模块）

```
src/shared/            4  color / hash / sanitize / utils
src/main/             16  bootstrap-guard.txt 之外的全部
  core-data/           3  index / reading-progress / settings
  sync/                6  title-status / result-phase-policy / lifecycle-adapter
                          / dirty-scheduler / transport / system-facade
  init/ theme/                                           各 1
  page-effects/        4  scroll-guard / dom-effects / settings-semantics / projection
  floating-controls/                                     1
src/ui-lib/           12  settings-modal / dialogs / manual-sync / popovers
                          / reading-progress / post-actions / auto-sign / floating-controls
                          / navbar / editor-paste / image-viewer / debug
```

---

## 3. 保持不变的五条硬约束

1. **产物路径不变**：仍是仓库根目录 `S1Plus.js` 与 `S1Plus-UI.lib.js`，与 `src/` 同步提交，`build:check` 逐字节校验防漂移。
2. **顶层作用域契约不变**：主脚本 IIFE 内顶层 0 声明；UI 库顶层**严格 1 个声明** `function createS1pUiModule(deps)`。
3. **元数据块位置不变**：两个产物第 1 行必须是 `// ==UserScript==`，UI 库元数据不得含 `@grant`/`@resource`/`@match`。
4. **23 处测试钩子完好**：`build:check` 强制校验 `/*__S1P_TEST_HOOK_0__*/`–`__22__` 各出现且仅出现一次（13 在主产物、10 在库产物：`0, 2, 3, 9, 10, 12, 15, 16, 19, 21`）。
5. **同步架构不变量不变**：`syncBaselineBoundary`、`s1pSyncImportBoundary`、`bumpLocalContentGeneration`（精确 3 次）、`performAutoSync`、`setSyncBaselineState` 全部**刻意与 `src/main/index.js` 共址**，不搬进模块，以原样满足 INV-1..INV-5 的反绕过绊线。

---

## 4. 门禁清单

| 命令 | 覆盖 | 失败含义 |
|---|---|---|
| `npm run build` | 由 `src/` 生成两份产物 | 构建链路/插件回归 |
| `npm run build:check` | `src/` 与产物**逐字节**一致 + 23 钩子 + 体积上限 + 首行元数据块 | 改了 `src/` 忘重建，或产物被手改 |
| `node scripts/check-top-level-scope.js` | 主脚本 + 库的顶层声明无交集、库仅 1 声明 | 跨产物重复声明，破坏共享词法作用域契约 |
| `node scripts/check-module-boundaries.js` | **32 个模块**的自由标识符 ⊆ 本地声明 ∪ import ∪ 164 项全局白名单 | 出现隐式跨模块引用（Rollup scope hoisting 会静默放行） |
| `node scripts/check-release-artifact.js` | 完整发布门禁（元数据块、`@version` 一致、`<LIB_ID>`、禁 minify 特征、体积、顶层声明） | 当前**按设计**停在 `<LIB_ID>` 占位符 |
| `node scripts/check-release-artifact.js --check-libs-only` | 跳过 `<LIB_ID>` 与主脚本发布约束，只查库契约与语法 | 库结构被破坏 |
| `node tests/test-ui-lib-contract.js` | A1（327 项）/ A2（95）/ A3（16，含非空断言）/ A4（3332）/ B1（19） | 库对外接口契约漂移 |
| `node tests/test-src-artifact-sync.js` | build:check + 边界门禁 + **5 点版本锁** + 首行元数据块 + 主题图标接线 | `src/` 与产物漂移、版本不一致、元数据块位置错、`SVG_ICON_DELETE_HOVER` 接线被删 |
| `node tests/check-sync-architectural-invariants.js` | INV-1..INV-5 静态契约 | 同步架构不变量被绕过 |
| `node scripts/verify-pure-move.js <base> --strict --max-delta N` | 两份产物去缩进/去 import 后的**行多重集**差异 | 搬迁提交里夹带了逻辑改写 |
| `node scripts/bench-hotspots.js` | 热点性能基准 | 性能护栏回退 |
| 全量测试 | **70 / 70** | 任一回归 |

### 为什么「全量测试绿」不等于「可发布」

`<LIB_ID>` 占位符让完整 `check-release-artifact.js` 按设计 exit 1，所以发布约束**不在** 70 个测试的覆盖内。`test-src-artifact-sync.js` 的 1b/1c 断言是刻意补的桥：它把边界门禁与元数据块位置拉进了测试链路。Phase 5 的第一个版本正是因为只跑了 `--check-libs-only`，让 UI 库元数据块跑进函数体而未被发现（见 §10）。

---

## 5. 已验证项（附证据）

| 结论 | 证据 |
|---|---|
| **模板字面值零变化** | `rollup/parseAst` 全量比对 `bf9ea55 → HEAD`：主产物 `TemplateElement` **1,296 / 1,296，multiset delta = 0**；库产物 `38f200f → HEAD` **706 / 706，delta = 0** |
| **Phase 4 逻辑零漂移** | 逐步 `verify-pure-move`：`-0/+26`、`-4/+198`、`-1/+239`、`-5/+122`；全阶段 `-10/+585`，其中 493 行是解构/返回表裸标识符，10 条 removable 全是 Rollup 重排的调用点 |
| **Phase 5 逻辑零漂移** | 库产物 `-0 / +1,021`：952 行裸标识符 + 69 行军工厂/装配行，**零行删除** |
| **不变量真的没被搬走** | `syncBaselineBoundary` main=2/全产物=2；`s1pSyncImportBoundary` 3/3；`bumpLocalContentGeneration` 3/3；`performAutoSync` 6/6；`setSyncBaselineState` 3/3。`tests/check-sync-architectural-invariants.js` 在 Phase 4–5 **未被任何提交修改** |
| **模块边界在起作用** | 红测：向 `src/main/navbar/index.js` 注入 `s1pBootstrapStartedAtMs` → `check-module-boundaries` exit 1；新建 `src/main/zz-probe/index.js` 含未声明标识符 → 自动发现并拦截 |
| **体积/同步门禁真拦** | 红测：污染 `src/shared/utils.js` → `build:check` exit 1，`check-release-artifact` 报 `out of sync`；改 `package.json` 版本 → 报 `version mismatch` |
| **元数据块门禁真拦** | 红测：删掉 `src/ui-lib/header.txt` 的 `// ==/UserScript==` → 构建抛 `must start with // ==UserScript== metadata block on line 1` |
| **测试断言零削弱** | 4 处升级为 `extractFunctionBlock` 的测试断言数不变或仅合并（`65→64` 为两条守卫合并为一条等价 `assert.ok`），全部有块存在性守卫 |
| **块提取精确** | `extractFunctionBlock` 已改为 `rollup/parseAst` 节点区间；与 AST 逐字符一致（`updateNavbarSyncButton` 3,009 / `checkTokenExpiry` 2,974 / `createTitleSyncStatusModule` 53,297），并已修复 `/}/`、`/{/` 类正则盲区 |
| **全量门禁** | `build:check` 23/23 钩子、边界 32 模块 0 违规、顶层 0 冲突、UI 库契约 A1–A4/B1、INV-1..INV-5、**70/70** 测试全绿 |

---

## 6. 未验证项（合并/发布前必须补齐）

| # | 项 | 为什么还没验 | 怎么验 |
|---|---|---|---|
| 1 | **真机观察期**（性能与稳定性） | 拆分后未在真实论坛跑过任何时长 | 按 `performance-and-modularization-plan.md` §2.5 观察期执行，重点看控制台 `S1 Plus: 初始化失败 (phase): …`（deps 缺项的唯一真机症状） |
| 2 | **设置弹窗逐页签** | 需真实 DOM 与真实数据 | 通用/屏蔽/标签/书签/进度/同步/外观/关于，逐页签开一遍；同步页签的 token 过期日期选择器可开可回填 |
| 3 | **浮层与瞬态 UI** | 同上 | 通用提示浮层、标签浮层、toast、楼层按钮、阅读进度跳转、浮动控件 |
| 4 | **WAF 验证页行为** | 能否在发帖页稳定触发验证不可控 | 验证页 `s1p-` 节点必须为 0 且滑块可通过；**发帖页触发验证时 S1Plus 必须仍在运行**（这条从未覆盖）。另：CDN 限流 403 页（`Denied by http_ratelimit`）现已由守卫跳过，真机尚未复验 |
| 5 | **`@require` 真实链路** | `<LIB_ID>` 仍是占位符 | 建 Greasy Fork Library 拿数字 ID 后回填，确认 `@require` 能真拉到库 |
| 6 | **Greasy Fork 审核** | 未发布 | 拿到 `<LIB_ID>` 后按 `userscript-release` skill 走一遍 |
| 7 | **首屏性能基线（Phase 4/5 之后）** | Phase 3 之后未再取 `bootstrap_ready` | 从调试面板导出诊断，对比 `scriptStartMs` / `moduleLoadMs` / `tmInjectDelayMs` 是否仍在 Phase 2 的量级 |
| 8 | **多标签同步回归** | 有 70 个测试覆盖，但未在拆分后专门做多标签真机验证 | 开 2–3 个标签，验证锁/心跳/共享调度/跨标签信号 |

---

## 7. 现在就可以试用（不需要合并到 main）

**结论：可以。** 三条事实支撑：

1. 分支 HEAD 的仓库根目录已经是**构建好的产物**（`S1Plus.js` + `S1Plus-UI.lib.js`），不是半成品。
2. 本地 loader `S1Plus-Local-Mac.user.js`（已 gitignore）用**两条 `file://` `@require`** 直接读磁盘，绕开 `<LIB_ID>` 占位符。
3. `origin/main`（`1fff356`，0 条 `@require`）保持可安装，试用出问题可随时切回。

### 试用步骤

```bash
git switch refactor/source-modularization
npm install                  # node_modules 已 gitignore；报「缺少 rollup」就跑这条
npm run build:check          # 确认产物与 src/ 一致
```

> `rollup` 是唯一 devDependency。`build-src.mjs` 与 `check-module-boundaries.js` 在缺依赖时会直接提示
> 「请运行 `npm install`」，而不是抛 ESM 堆栈。

然后在 Tampermonkey 里：

1. 确认 Tampermonkey 已开启「允许访问文件 URL」（Chrome 扩展详情页）。
2. 把 `S1Plus-Local-Mac.user.js` 的 `@version` 递增（如 `99.9.11` → `99.9.12`）并保存，强制 TM 重读磁盘文件。
3. 硬刷新论坛页面（Cmd+Shift+R）。

### 四个必须知道的坑

### 真机已发现并修复的问题（试用反馈）

| 症状 | 根因 | 提交 |
|---|---|---|
| 连续硬刷新后论坛返回 `403 / Denied by http_ratelimit` | 阿里云 WAF 的 IP 限流，与脚本逻辑无关；但原守卫只认滑块验证页，脚本会在该页继续初始化（含 auto-sign 的论坛请求），可能延长封禁 | 已修：守卫增加限流/封禁页识别（仅在 `!hasForumShell` 前提下匹配正文标记或 403 标题），并补 4 条 `test-waf-challenge-skip.js` 用例 |
| 点「设置」后 DevTools 停在 `setSettingsModalCrossTabSyncController` | `settingsModalCrossTabSyncController` 在 `src/main/core-data/settings.js` 是模块内 `let`，但模块把它**当值**返回；入口解构成 `const`，setter 赋值 → `TypeError: Assignment to constant variable`。Phase 4.4 引入，静态文本绊线与 70 个测试都看不见 | 已修：模块改为导出 `get`/`set` 访问器；新增 `scripts/check-module-mutability.js` 并接入 `test-src-artifact-sync.js` 与 `check-release-artifact.js` |

> **教训**：模块出口凡是内部可变的 `let`，一律 `getX()` / `setX(v)`，**永远不要直接返回值**。
> 这类错误只在真机点开那条路径时抛，必须在静态门禁里拦。

| 坑 | 说明 |
|---|---|
| **不要直接安装分支的 `S1Plus.js`** | 它的 `@require` 还是 `<LIB_ID>` 占位符，TM 会去拉一个不存在的 URL。必须走 loader。 |
| **改了 `src/` 必须重建** | `npm run build`（或 `npm run watch`）。产物不变 loader 读到的就是旧代码。 |
| **loader 指向固定绝对路径** | 切换到别的分支会改变它读到的文件内容。切回 `main` 时 loader 仍会加载 `S1Plus-UI.lib.js`，但那份 `S1Plus.js`（`origin/main`）不引用它，多定义一个顶层函数、无害。 |
| **本地 `main` 不是发布态** | 本地 `main` 已被推到 `bf9ea55`（比 `origin/main` 领先 20 个提交，且带 `<LIB_ID>` 占位符），**不可安装、不可推送**。发布态只有 `origin/main`。 |

---

## 8. 合并与发布前置

### 合并到 `main` 的前置

1. §6 第 1–4、8 项真机观察通过。
2. `origin/main` 与本地 `main` 的关系厘清（**先不要推本地 `main`**）。
3. `docs/plans/performance-and-modularization-plan.md` §2.5 的 5 条门槛全绿（其中第 5 条 `<LIB_ID>` 属于发布而非合并前置，需明确取舍）。

### 发布前置（6 步）

1. Greasy Fork 建 Library 条目，拿数字 ID，回填 `src/main/header.txt` 的 `@require`。
2. 版本三方 bump 到目标版本：`src/main/header.txt`（`@version` + `@require` 版本段）、`src/ui-lib/header.txt`、`src/main/index.js`（`SCRIPT_VERSION` / `SCRIPT_RELEASE_DATE`）、`package.json`。
3. `npm run build && npm run build:check && node tests/test-src-artifact-sync.js`。
4. `node scripts/check-release-artifact.js` 必须 exit 0。
5. `node scripts/build-release-source.js` + `node scripts/check-release-artifact.js --source dist/S1Plus.release.js`，再 `scripts/publish-release-source.sh --version <ver>` 推 `release` 分支触发热更新。
6. GF 的 `sync_identifier` 指向 `https://raw.githubusercontent.com/moekyo/S1Plus-Manual/release/S1Plus.js`。

---

## 9. 已知取舍与残余风险

### 取舍 1：工厂 + 依赖注入，代价是产物变大

跨文件**不能**共享 `let`（两个物理文件的词法作用域是隔离的；单文件内拆模块虽经 Rollup 拍平，但依赖注入让边界可校验）。因此 19 个可变绑定必须走 `getX()`/`setX(v)`，每个模块出口走 `return { … }` + 入口解构。

- 收益：边界显式、可被 `check-module-boundaries.js` 静态校验、`let` 可变性不漏。
- 代价：Phase 1–5 拆分为主产物带来约 +72k 字符脚手架，Phase 5.5–6.1 反向迁移与宽工厂瘦身后主产物相对拆分前净减 **287,748 字符（-17.1%）**。
- 停止条件：余量 <250,000 字符时改用直接 ES 导出。当前主产物字符余量 **703,510**（字节余量 **650,879 / 635.6 KiB**），空间十分充裕。

### 取舍 2：不变量锚点留在入口，不搬

`syncBaselineBoundary` 等 5 个锚点刻意与 `src/main/index.js` 共址。若把它们搬进 `src/main/sync/`，INV-1..INV-5 的反绕过绊线（如「`bumpLocalContentGeneration` 精确出现 3 次」）会与「150+ 依赖宽工厂」冲突，且会带来 25k+ 字符膨胀。

**代价**：同步核心仍有一块逻辑留在入口文件，`src/main/index.js` 不是纯粹的「装配入口」。

### 残余风险 1：`createUiLibScopeWrapPlugin` 是产物字符串手术

`scripts/build-src.mjs` 里这个插件靠字符串切割把 Rollup 提升的模块声明搬进 `createS1pUiModule`，并保住首行元数据块。已加三重防护：

- `fnAnchor` 找不到直接抛错；
- `validateOutputCode` 无条件要求两个产物首行是元数据块；
- `tests/test-src-artifact-sync.js` 1c 断言进入 70/70。

风险等级：低。但若将来改 `src/ui-lib/index.js` 的入口 JSDoc 标题（`/**\n * S1 Plus UI Library`），`headerDocAnchor` 会失配——此时 `splitIdx` 退回 `fnIdx`，`bannerBlock` 仍能被正确剥离，实测该退化路径行为正确。

### 残余风险 2：模块边界靠静态扫描，不靠语言机制

单文件内的「模块边界」是由 `check-module-boundaries.js` **约定**维持的，不是 JS 引擎强制的（Rollup 把所有模块拍平进一个作用域）。任何绕过该脚本的路径（例如临时改脚本、或在 `src/main/index.js` 里直接引用模块内部命名）都不会被运行时报错捕获。

**对策**：新增模块后必须跑该脚本；`src/main/index.js` 本身不参与扫描（它是入口，天然可引用一切）。

---

## 10. 三个「构建链路」修复（复盘，避免重犯）

| 提交 | 问题 | 教训 |
|---|---|---|
| `75c1418` | 发布 skill / 文档仍教人直改生成物；`build:check` 未进门禁；版本号三处无一致性校验 | **生成物必须只经 `src/` 修改**，且要在 skill 与 AGENTS.md 里写死 |
| `3be3ead` | 用行正则给产物补缩进，静默篡改模板字符串内容（`/^const /` 匹配到字符串里的行首） | **回写产物的格式化一律走 Rollup 原生 AST 选项**，禁止行级正则；同时把 AST 等价性做成可复现的验证手段 |
| `a085034` | Phase 5 的 scope-wrap 插件把 userscript 元数据块搬进了函数体；只跑 `--check-libs-only` 没发现 | **「测试全绿」≠「可发布」**：跳过占位符的模式会同时跳过发布约束，必须补一条能进入全量测试的元数据断言 |

---

## 11. 提交清单（24）

```
d063cdf  chore(build): establish Rollup readable bundling skeleton (Phase 1)
a69f1f6  refactor(shared): extract pure hash, sanitize, color, and utils modules (Phase 2.1)
36f344c  refactor(editor-paste): extract clipboard image paste and attach recycle module (Phase 2.2)
8310ed1  refactor(floating-controls): extract floating controls manager module (Phase 2.3)
d8150f2  refactor(theme): extract S1 NUX theme sync and contrast fix module (Phase 2.4)
75c1418  fix(build): align release/agent docs, enforce build:check + version lock, normalize IIFE indent
3be3ead  fix(build): replace regex indent plugin with native Rollup AST indent and harden verifiers
2c3fa87  style(src): restore continuation indent for multi-line template expressions
fddd62a  refactor(debug): extract diagnostics collector and unified debug panel (Phase 3.1)
278617e  refactor(navbar): extract navbar customization and layout projection module (Phase 3.2)
1b6701f  refactor(image-viewer): extract image viewer module (Phase 3.3)
d5c016d  refactor(page-effects): extract scroll-guard, dom-effects, settings-semantics, projection (Phase 3.4)
433dac3  refactor(init): extract initialization phase framework and entrypoint (Phase 3.5)
2233bc6  fix(modularization): enforce module boundary gate and record Phase 3 artifact budget
08d66d6  refactor(core-data): extract CoreBusinessData engine and shared deepCloneSyncValue (Phase 4.1)
c4ecd59  refactor(sync): extract title-status, result-phase-policy, lifecycle-adapter, dirty-scheduler (Phase 4.2)
02cb8c4  refactor(sync): extract transport, system-facade, and reading-progress modules (Phase 4.3)
b610ba7  refactor(core-data): extract settings schema, normalization, and cross-tab cache sync (Phase 4.4)
38f200f  test(helpers): locate blocks by AST node range; fix INV and Phase 4 doc numbers
656bea7  refactor(ui-lib): add ui-lib scope wrapper and extract auto-sign & floating-controls (Phase 5.1)
f530bd5  refactor(ui-lib): extract popovers, reading-progress, and post-actions modules (Phase 5.2)
c2b3284  refactor(ui-lib): extract dialogs and manual-sync modules (Phase 5.3)
f020e10  refactor(ui-lib): extract settings-modal module and complete Phase 5 (Phase 5.4)
a085034  fix(build): keep ui-lib userscript metadata block at line 1 and guard in tests
94317ca  refactor(ui-lib): migrate editor-paste and navbar from main to reclaim bundle budget (Phase 5.5)
a6611bb  refactor(ui-lib): migrate image-viewer and modal surface primitives to ui-lib (Phase 5.6)
66019e5  refactor(ui-lib): migrate debug module intact to ui-lib and update handoff doc (Phase 5.7)
```

---

## 12. 常用命令速查

```bash
# 构建与一致性
npm run build
npm run build:check
npm run watch

# 门禁
node scripts/check-top-level-scope.js
node scripts/check-module-boundaries.js
node scripts/check-release-artifact.js --check-libs-only
node tests/test-ui-lib-contract.js
node tests/test-src-artifact-sync.js
node tests/check-sync-architectural-invariants.js

# 搬迁自证（每步抽离后）
node scripts/verify-pure-move.js <抽离前commit> --strict --max-delta <预期>

# 性能基准
node scripts/bench-hotspots.js

# 全量测试
for f in tests/test-*.js tests/check-*.js tests/settings-migration/test-*.js; do node "$f" || echo "FAIL $f"; done
```
