# S1 Plus 开发手册（当前代码基线：v6.10.0 + 当前分支未发布同步重构与玻璃系统重构）

> 本文档基于当前 `S1Plus.js` 实现整理，用于指导后续开发、调试、测试与发布。

## 1. 项目形态与约束

- 架构：源码位于 `src/`（`src/shared/`、`src/main/`、`src/ui-lib/`），经 Rollup 非压缩扁平拼接生成根目录主脚本（`S1Plus.js`）+ 共享作用域 UI 库（`S1Plus-UI.lib.js`，作为 Greasy Fork Library）
- 构建：`npm run build`（`node scripts/build-src.mjs`）生成可读源码产物，`npm run watch` 支持本地开发保存即重建，`npm run build:check` 校验源码与产物逐字节同步；发布前由 `scripts/build-release-source.js` 单点翻转调试开关生成 `dist/S1Plus.release.js`（不做压缩/混淆）
- 运行环境：Tampermonkey / Violentmonkey ≥ 2.21（依赖 `@require` 共享词法作用域）
- 核心依赖：Greasemonkey API（`GM_*`）+ 浏览器 DOM API

注意：不要直接手改生成的 `S1Plus.js` / `S1Plus-UI.lib.js`，所有修改应在 `src/` 中完成并运行 `npm run build` 重新生成。

## 2. 本地开发（保存即生效）

### 2.1 浏览器前置设置（Chrome/Edge）

1. 打开 `chrome://extensions`
2. 进入 Tampermonkey 的“详情”
3. 开启“允许访问文件网址（Allow access to file URLs）”

### 2.2 推荐 Loader（本地文件热加载）

在仓库根目录运行下面的命令生成当前设备专用的 Loader：

```bash
node scripts/generate-local-loader.mjs
```

生成器会自动识别 macOS 或 Windows，并根据生成器所在仓库的位置计算 `S1Plus.js`、`S1Plus.css` 和 `S1Plus-static-data.json` 的 `file:` URL。生成的 `S1Plus-Local-Mac.user.js` 或 `S1Plus-Local-Windows.user.js` 已加入 `.gitignore`，不会把用户名和本机路径提交到公开仓库。

其他设备切换到 `main` 本地开发：

```bash
git fetch origin
git checkout main
git pull --ff-only origin main
npm install
node scripts/generate-local-loader.mjs
```

注意事项：

- 关闭线上正式脚本，避免双实例冲突
- 在 Chrome/Edge 的扩展详情中开启“允许访问文件网址（Allow access to file URLs）”
- 生成器会从主脚本同步 `@match`、`@grant`、`@connect` 和 `@run-at`，并固定映射两个本地 `@resource`
- 后续拉新代码通常只需 `git pull --ff-only origin main` 并刷新论坛页面
- 主脚本元数据或外部资源发生变化后，重新运行生成命令，并在脚本管理器中重新安装生成的 Loader

### 2.3 迁移回归校验（建议每次改设置迁移后执行）

```bash
node tests/settings-migration/test-settings-migration.js
node tests/test-settings-semantics-module.js
```

说明：

- 用例夹具：`tests/settings-migration/fixtures.json`
- 覆盖重点：旧版 `openInNewTab` 结构迁移、布尔归一化、自动补链旧键迁移、Token 到期字段归一化等

### 2.4 同步回归脚本（本轮多标签页重构）

当前仓库把同步专项测试脚本收敛在 `tests/`，常见入口包括：

- `test-foreground-remote-probe.js`
- `test-foreground-trigger-integration.js`
- `test-startup-sync-freshness.js`
- `test-visible-remote-polling.js`
- `test-post-sync-refresh-policy.js`
- `test-safe-sync-execution.js`
- `test-cleanup-provenance-guard.js`
- `test-background-open-passive-session.js`
- `test-background-sync-shared-debounce.js`
- `test-manual-sync-intent-priority.js`
- `test-title-sync-status.js`
- `test-remote-push-uncertain-write.js`
- `test-sync-system-facade.js`

建议在改动以下能力后优先回归对应脚本：

- 前台探测 / 可见页轮询
- 自动拉取后的刷新策略
  - `pulled / force_pulled`：列表页 / 普通页可按策略延迟整页刷新
  - `merged_read_progress`：只表示阅读进度自动合并，已导入本地后应走 `read_progress_merged_inline` 原地刷新阅读进度按钮，不应排队整页 reload
- 启动同步本地较新判断
  - `test-safe-sync-execution.js` 覆盖 `startup + read_progress_only_changed` 应进入 `merge_read_progress`，而核心数据本地较新仍应保持 `skipped_push_on_startup`
  - `test-background-sync-shared-debounce.js` 覆盖阅读进度 pending / shared debounce 清理与后续补同步
- cleanup provenance 与手动同步分支
- Gist PATCH 结果不确定、metadata-only 诊断日志、后台 shared retry
- 导航栏安全比较路径与设置页覆盖式操作
  - `test-sync-settings-ui.js` 覆盖导航栏两个方向都投递 `manual_sync`（不带 `manual_pull` / `manual_push`）、设置页覆盖式操作的危险文案、确认弹窗的“不比较、不合并”说明与“改用全局同步”出口
  - `test-departed-sync-lock-retention.js` 覆盖离场持有者的锁保留窗口压缩：模式锁与全局锁写入 `retainUntil`、锁证据与锁快照按压缩后的失效时间计算、窗口结束后立即失效、事务前临时锁不写入，以及只有真实 `pagehide` 才压缩
- 显式覆盖式请求（façade `manual_pull` / `manual_push`）的排队与确认路径
  - `test-manual-sync-intent-priority.js` 覆盖立即执行、活动锁下当前页面内存 pending、`Pending(push|pull)` 投影、边界后确认、当前页面内最新方向、取消、刷新/新上下文不恢复、不同页面互不继承、无 sessionStorage 依赖、确认期间执行竞争重新排队，以及 legacy GM manual-intent cleanup；真正的跨标签页执行互斥继续由 `test-safe-sync-execution.js` 覆盖
  - `test-safe-sync-execution.js` 继续覆盖 manual force handler 的统一执行锁互斥，保留其它执行者的手动、后台、启动、前台补同步与全局锁，并只接管当前标签页尚未执行的调度
  - 同脚本继续覆盖远端请求重试退避期间被手动覆盖取消后不会再发起下一次 HTTP 请求
- 设置迁移与同步设置 UI
- 标签页标题同步状态、Title Owner handoff、Running Phase / Live Runner 语义
  - 先跑 `node tests/test-title-sync-status.js`
  - 若触及 sync lock / background sync lock，再跑 `node tests/test-background-sync-shared-debounce.js` 和 `node tests/test-safe-sync-execution.js`

### 2.5 UI 样式静态校验

弹窗、浮层、滚动条、图片查看器等样式改动后，建议运行以下静态脚本：

```bash
node tests/test-popover-surface-css.js
node tests/test-glass-surface-readability-css.js
node tests/test-settings-tab-panel-css.js
node tests/test-category-c-and-image-viewer-glass-css.js
```

覆盖重点：

- 类型 B 浮层分层：用户标记编辑器 / 日期选择器 / 确认型浮层 / 普通短 tooltip / 文档型帮助浮层使用轻磨砂；纯操作入口菜单保持实底。
- 弹窗与浮层可读性：全屏蒙版只保留低强度 blur，确认类一级弹窗本体通过 `.s1p-first-level-glass--confirm` 使用独立、无边框且适配浅色/深色的 prompt 背景、阴影、滤镜与 overlay；设置/调试大面板通过 `.s1p-first-level-glass--settings` 间接使用 dialog glass 变量；设置内二级弹窗外壳统一使用 settings secondary glass，只有同步对比表格等内部信息块继续使用 dialog glass 变量。浅色、深色模式都要同步维护。
- 设置承载的二级弹窗：Token 有效期、阅读记录详情、设置内确认/输入弹窗、设置内手动同步选择等必须通过 `useSettingsSecondaryModal: true` 显式 opt-in 到完整的 settings secondary modal 语义，统一使用局部容器、设置面板内挂载点、二级玻璃材质和 layered modal 动画。外壳背景、边框、阴影、文字颜色和 backdrop filter 只能由局部容器的直接子级 `.s1p-settings-secondary-glass` 提供，组件专属类只负责尺寸、布局、滚动和内部内容样式。不要只选择玻璃类，也不要通过全局 `.s1p-modal` 查询推断上下文。
- 弹窗与浮层定位：所有贴近右侧边界的 tooltip / popover / inline menu 必须使用布局视口宽度（`document.documentElement.clientWidth`，当前封装为 `getS1pLayoutViewportWidth()`）做横向夹取，不要直接用 `window.innerWidth`。`window.innerWidth` 会包含垂直滚动条槽，tooltip 可能被放进滚动条槽内，hover 时触发 1px 水平滚动条。
- 自定义 UI 最外层容器不显示描边；输入框、按钮、分割线、表格和设置面板内部列表项仍可保留功能性边界。
- 设置面板滚动条复用脚本自定义样式，并在 S1 NUX 启用时跟随 `--prid` / `--pridb`，轨道保持透明。
- 图片查看器全屏蒙版保持无色 blur，图片舞台沿用浅色浅黄绿 / 深色深灰蓝主题底色并轻磨砂；上一张/下一张按钮的默认态阴影只通过 `--s1p-image-viewer-nav-btn-shadow` 调整，不要连带修改 hover、背景或 blur。

这些脚本只做源码级 CSS 断言，不能替代浏览器截图验收；涉及透明度、背景复杂度和 NUX 主题时仍需手动打开页面观察。

### 2.6 右下角统一调试面板

代码中保留了可复用的浮动调试面板框架，现整合为统一的 `#s1p-debug-unified-panel`，通过 tabs 组织三个子面板，默认不自动显示。

**入口方式**：两套构建都保留原来的「页脚悬停 5s 出现小圆点，再点击」入口；本地开发版还在版本号左侧额外提供不可见命中区（「调试面板」按钮不绘制描边和文字，仍响应点击与键盘聚焦），一次点击直接打开。发布源由 `scripts/build-release-source.js` 把 `S1P_DEBUG_ENTRY_QUICK_ACCESS` 翻成 `false`，生成可读的 `dist/S1Plus.release.js` 推到 `release` 分支，命中区和点击委托不会在发布版生效。「同步状态快照」区展开期间每 2s 自检一次，行内容变化时自动重绘（`DEBUG_DIAGNOSTICS_AUTO_REFRESH_MS`）；快照区默认折叠，折叠时自检停链，行内容不变不重绘，避免滚读时看到旧值或闪烁。

**面板结构**：

| Tab | 内容 | 说明 |
|-----|------|------|
| 日志与诊断 | 调试控制台 + 同步状态快照 | 顶部为默认折叠的“同步状态快照”，展示 `buildSyncDiagnosticsRows()` 的诊断行（最近动作/触发源/结果/阻断/哈希/探测等），带[刷新][复制快照][重置诊断]；下方为调试控制台：常驻关键结构化事件，面板打开时额外捕获 console；支持级别/模块/操作/关键词筛选、操作摘要、复制全部/复制日志/清空/展开、导出/合并和临时详细诊断；最多 1000 条及约 1 MiB，通过 sessionStorage 在同标签页刷新后恢复 |
| 指示器调试 | 同步指示器调试 | 手动切换指示器 phase、选择 source/operation、播放固定转场 Demo（含 pending push/pull → running、probe → pull）；只覆盖导航栏指示器预览，不改真实同步状态 |
| UI 组件 | 组件展示与弹窗预览 | 按类别展示按钮、开关、输入、列表、确认栏、tooltip 等组件；弹窗预览覆盖确认/输入/高级确认、版本欢迎、S1 NUX 推荐、手动同步选择、启动同步冲突、Token 过期提醒、Token 日期配置、阅读记录详情、图片查看器等场景 |

**实现要点**：

- tab bar 复用 `s1p-tabs` 样式（与设置面板 tab 统一），靠左对齐，带 slider 高亮动画
- 面板搜索框复用 `.s1p-input` 样式
- 日志与诊断 tab 的 toolbar 布局为 head-actions 在上行、filter-bar 在下行
- 同步状态快照默认折叠（`is-collapsed`），折叠时日志区与整合前基本一致；点标题展开后优先显示快照（日志区被压缩），展开时限高 `max(170px, 42%)` 且不收缩，诊断行在区块内滚动；最小面板高度（240px）下改由 pane 整体滚动，避免行区被压成 0 高；重置操作使用内联确认栏而非原生 `confirm()` 弹窗
- 复制入口保留三种粒度：“复制全部”= 同步快照 + 当前筛选日志，“复制快照”= 仅 `buildSyncDiagnosticsSummary()`，“复制日志”= 仅筛选日志；判断不了该复制哪个时默认用“复制全部”
- 统一面板外层复用 `.s1p-glass-panel`，与设置面板共享同一套外壳磨砂参数；不要在调试面板选择器里另写 `background` / `backdrop-filter`
- UI 组件 tab 的弹窗预览会在打开真实弹窗前挂载临时可读性测试背景，并清理旧的预览弹层、Token 配置弹窗、日期选择器和图片查看器状态；这只服务人工视觉回归，不应影响真实业务弹窗入口
- 指示器调试 tab 的主体内容使用单一无边框浅底 surface 承托文字和按钮，避免文字直接落在复杂磨砂背景上；不要给内部说明/状态块再叠独立边框卡片
- 调试面板内承载长列表的实底 surface 应由滚动视口自己负责圆角裁切（如日志区使用 `overflow: hidden auto` + 透明轨道滚动条），不要把圆角放到内部列表行上，否则滚动到中间会露出直角截面
- 深色模式下统一调试面板主容器阴影使用大半径低透明度的单层阴影，避免在深背景上形成可见分层断带
- 指示器调试面板仍可通过 `window.__s1pAutoSyncIndicatorDebug` API 控制：
  - `showPanel()` — 打开统一面板并切到指示器调试 tab
  - `hidePanel()` — 隐藏统一面板
  - `clear()` — 清除调试覆盖
  - `pushPendingToRunning()` / `pullPendingToRunning()` — 预览 pending 方向箭头接入 running 队列的转场
  - `probeToPull()` — 预览放大镜 probe 切换到拉取队列的转场

**使用约束**：

- 调试面板只覆盖导航栏指示器的预览显示，不会改写真实同步状态
- 面板中“实际 phase/source/operation”和“实际显示”仍读取真实状态，可用于对照预览覆盖；“预览显示”展示经显示层解析后的 `phase / operation`，用于确认调试覆盖是否真的命中目标图标类型
- `running` 等状态的调试预览会跳过真实同步锁门控，仅用于人工观察 UI
- 统一面板的显示状态持久化到 `s1p_debug_console_visible`（GM 存储，跨标签一致）；尺寸持久化到 `s1p_debug_console_size`（GM 存储）
- 关键事件由 `s1pRecordDiagnosticEvent()` 常驻采集；console wrapper 仍只在面板开启时运行，隐藏时恢复原始 console。`s1pInitializeDiagnostics()` 在初始化入口绑定异常、pagehide 和 beforeunload 收尾，记录卸载前锁快照并与可选收集器避免重复记录同一异常
- 阅读进度分片写入统计：同步诊断面板输出「本页 N 次 / M 片（U/D≈x）｜全体 …」与累计值（`buildReadProgressWriteStatsRows()`）。本页窗口是惰性压实的决策依据（压实按标签页各自触发），全体窗口只用于确认其他标签页也在写；每个标签页把统计写进自己的 GM 键 `s1p_read_progress_write_stats:<ts>:<rand>`（只在隐藏/卸载时写一次，保留 7 天，跨页靠 `sessionStorage` 记住自己的键），面板读取时汇总全部标签页并标注「本页 N 次」；不参与业务判断。用途是判断惰性压实（热写层）是否值得：U/D 接近 1 说明每次更新都落在不同分片，压实要重写的分片数和更新数一样多，收益趋零。同一面板还输出「阅读进度观察器：累计挂载 N 个楼层 / 回调 M 次 / 累计解析失败 K 次」：这三个计数分别对应「没挂上」「挂上但回调没来」「回调来了但楼层解析失败」三种沉默失败，它们本身不产生任何日志。楼层号只从 `#postnum<pid>` 取，主楼文本是「楼主」时回退到 1 楼——不能回退到 `.pi em`，那里最先命中的是发帖时间。回归：`node tests/test-read-progress-write-stats.js`
- 日志持久化：`s1p_log_buffer` 含 schemaVersion/entries/loss/展开状态；300ms 固定批次写入，持续事件不会无限推迟落盘；同步兼容摘要另以 1s 批次刷新，`getSyncDiagnostics()` 合并内存中的待刷摘要。pagehide 刷新两者，失败仅增加诊断损失计数，不影响同步结果
- 日志收集器可在同页面会话内多次启停（通过 `startLogCollector` / `stopLogCollector`），每次启动捕获当前 console 引用，并在停止时只恢复 S1 Plus 自己安装的 wrapper，避免多轮 bind 嵌套或覆盖其他脚本后续安装的 console patch
- 这套面板框架应优先作为通用调试容器复用，而非为每个功能再单独写一套浮动面板
- 验证入口：`node tests/test-debug-merged-tab.js`（整合结构、折叠标记与复制入口，含空日志分支）、`node tests/test-debug-panel-collapse.js`（面板三态与 FAB）；CSS 断言不能替代浏览器截图验收，改动布局后需在实际论坛页面展开面板检查窄屏与深色模式

### 诊断事件与排查约定

- `s1pRecordDiagnosticEvent(event, options)` 是结构化入口，字段含 `module / operationId / parentOperationId / status / reason / message / details / context`。事件代码保持稳定，中文文案用于显示。存储的是脱敏快照，不保留业务对象或 DOM 引用；旧 console 入口继续兼容
- 操作 ID 含页面随机标识，避免不同标签页在同毫秒生成相同 ID。网络请求使用独立子操作 ID，关联当前页面活动事务；执行锁另有 `executionId`，便于将其他页面的观察与持有者日志合并。导出时间顺序不等于跨设备因果顺序
- 锁事件：`lock.acquisition_started / lock.acquired / lock.renewed / lock.renewal_failed / lock.released / lock.release_not_owned / lock.expired_cleanup / lock.release_failed / lock.acquisition_canceled / lock.acquisition_failed / lock.acquisition_cancellation_failed` 来自执行者；`lock.owner_observed / lock.renewal_observed / lock.removal_observed / lock.expired_observed` 来自观察者。记录移除不能单独证明正常完成，过期不能写成释放；若持有者清理时已确认 TTL 过期，记录 `lock.expired_cleanup`，若锁状态读取或删除失败，记录 `lock.release_failed`；旧锁缺少 acquiredAt/stage 时明确保留 unknown/null。操作摘要额外提供 `terminalEvent / terminalStatus / terminalReason / terminalAt / observedExpiryAt / terminalEvidence`，收尾异常使用 `sync.cleanup_failed`，并分别提供 `lockTerminal*`、`transactionTerminal*` 与 `cleanupTerminal*` 字段及最多 32 项 `terminalEvents` 链，避免后续 `sync.complete` 把锁释放失败、事务失败或收尾失败证据覆盖；明确区分持有者释放、临时获取取消、存储失败、无当前所有权清理、TTL 过期清理和观察到 TTL 过期，并列出 `evidenceSources / sharedReceiptCount`；没有终态证据时保留 `no_terminal_evidence`，不从缺失事件推断结果
- 续租每 30 秒输出一次摘要，携带 heldMs、stage、stageForMs、renewals；pagehide/beforeunload 对事务前边界的 `acquiring` 临时锁，或已验证但仍在 `transaction_start` 且 `transactionStarted !== true` 的锁记录取消并安全释放，已进入事务的执行锁先留下持有者离开回执，再由 `s1pRetainDepartedSyncLocksUntil()` 把 `retainUntil` 压缩到 `DEPARTED_SYNC_LOCK_RETAIN_TTL_MS`（45 秒，仅覆盖在途请求窗口），bfcache 恢复（`pagehide` 的 `persisted === true`）与 `beforeunload` 都不压缩；续租重写记录会清除该标记。有效性判断、锁快照、锁证据与等待方唤醒都按 `retainUntil` 与模式 TTL 的较小值计算。锁续租、锁释放调用、停止心跳、锁后清理、结果处理和手动边界收敛异常都进入结构化诊断，且不会覆盖已经产生的同步结果；释放调用抛出时标记 `lock_release_exception`，锁最终状态保留为未知。生命周期快照读取失败也单独记录，不能阻止栅栏生效。生命周期栅栏在 `pageshow`、确认取消卸载后的恢复任务或显式解绑前保持关闭，避免卸载微任务重新打开锁校验窗口。后台拒绝原因明确区分 `manual_priority_pending / active_execution_lock / active_execution_after_preempt_check / ownership_verification_failed / page_unloading / unknown_lock_mode`
- 同类等待在 30 秒窗口内合并，保留次数、首末时间、首末详情；持有者、原因、状态或页面上下文变化不得合并。普通控制台噪声先淘汰，随后淘汰非失败操作记录；最近最多 20 个失败操作（含父操作）的已有前文优先保留，但仍受总容量硬上限约束
- 详情限制：递归最多 7 层、每个对象最多 60 个字段、字符串最多 4096 字符、一次净化的字符串预算 16000 字符。超限标记 `[TRUNCATED]`；凭据、请求/响应正文、DOM 和 URL 查询参数等不进入导出。损失计数在 JSON 的 `coverage.loss` 中，sessionStorage 不可用也会明确标注
- “导出诊断”不受面板筛选影响，含当前标签页保留的刷新历史、环境、设置开关摘要、当前锁/执行/待处理状态、共享回执及全部保留事件；“复制”输出筛选后的记录。多份导出合并仅在本地执行，按上下文/行 ID/时间去重，最多 8 份且每份 4 MB
- 手动推送/拉取的 page-local intent 使用 TTL 感知的检查定时器（等待时至多间隔 5 秒），覆盖自然过期和丢失通知；每次重读有效锁，续租不能抢占。确认期间只保留 30 分钟过期检查；取消、unbind、pagehide 清理定时器，pageshow 恢复。不会恢复刷新前的手动意图
- 聚合高频流程应提供稳定 repeatKey；共享调度因锁占用重试时，repeatKey 按原因、锁身份和锁阶段聚合，并在最新记录中保留占锁 operation、执行 ID、取得时间、过期时间和剩余 TTL；逐楼解析和 mutation 投影等细节使用临时详细诊断，不通过修改用户设置启用。新增日志必须经过故障隔离，不能使业务成功变失败或阻止释放锁

验证入口：`node tests/test-manual-sync-intent-priority.js`、`node tests/test-structured-diagnostics.js`、`node tests/test-debug-log-collector.js`，并运行同步相关回归。人工检查面板筛选/展开/导出、375px 宽度、自然 TTL 到期自动确认及确认后执行；真实脚本管理器的跨页冻结/丢失通知仍需实际论坛环境验证。

## 3. 多机协作流程（Git）

### 3.1 首次在新设备

1. `git clone` 仓库
2. 按上节运行 `node scripts/generate-local-loader.mjs`
3. 安装生成的本地 Loader

### 3.2 日常

- 设备 A：`git add` -> `git commit` -> `git push`
- 设备 B：`git pull`
- 刷新论坛页面即生效（无需重装脚本）

## 4. 代码模块地图（按职责）

可在 `S1Plus.js` 搜索以下函数快速定位。

### 4.1 安全与基础工具

- `sanitizeHtmlFragment`：受控 HTML 白名单清洗
- `getSafeUrlAttributeValue`：URL 安全校验
- `isPrimaryUnmodifiedClick`：统一判定“普通左键点击”（排除 Ctrl/Cmd/Shift/Alt 与已拦截事件）
- `sanitizeRecordObject`：对象键净化（防原型链污染）
- `deterministicSort` / `sha256`：稳定序列化与哈希

### 4.2 数据层与缓存

- `getSettings` / `saveSettings`
- `getBlockedThreads` / `saveBlockedThreads`
- `getBlockedUsers` / `saveBlockedUsers`
- `getBlockedPosts` / `saveBlockedPosts`
- `getUserTags` / `saveUserTags`
- `getBookmarkedReplies` / `saveBookmarkedReplies`
- `getTitleFilterRules` / `saveTitleFilterRules`
- `getReadProgress` / `saveReadProgress`

### 4.3 同步引擎

- `exportLocalDataObject` / `importLocalData`
- `fetchRemoteData` / `pushRemoteData`
- `performAutoSync`（自动同步决策与执行）
- `handleManualSync`（手动同步流程）
- `handleForcePull` / `handleForcePush`（导航栏直接拉取 / 推送）
- `preemptActiveSyncForManualOverride`（兼容入口；仅接管当前标签页尚未执行的自动调度，不删除执行锁或持久 pending）
- `decideSyncActionByVersion`（基线 + 哈希 + 时间戳判定）

### 4.4 UI 主干

- `createManagementModal`（7 个 tab 设置面板）
- `initializeNavbar`（导航注入、同步按钮、状态指示）
- `createAdvancedConfirmationModal`（统一确认弹窗）

### 4.5 页面增强主入口

- `runS1PlusInitializer`：脚本实际入口（主脚本以 `@run-at document-idle` 执行，首帧已在脚本运行前画完），先运行首个 `document-start` 阶段，再等待 `document.body`。
- `S1P_INIT_PHASES` / `runInitializationPhase`：分阶段初始化框架，当前阶段为 `document-start`、`body-ready`、`forum-ready`、`services-ready`、`content-ready`、`deferred`。
- `main`：body ready 后的初始化总控，按阶段调度迁移、论坛 DOM 依赖任务、服务注册、内容扫描与延后同步。
- `applyChanges`：全量应用
- `MutationObserver` 增量分发：列表/帖子/引用/评分/提醒五路处理

实现约束（维护时请保持）：

- 主脚本在 `document-idle` 执行，首帧之后才运行；`document-start` 是首阶段的沿革命名，不要指望它抢在首帧前生效，也不要依赖完整论坛 DOM。
- 首帧前防闪已放弃（原因见 CHANGELOG 的 Firefox 实测数据）：完整样式表在首帧后注入，黄条 `#hiddenpoststip`、导航 `#nv > ul` 布局、列表隐藏项等静态规则可能晚约 100–200ms 落定；内容级屏蔽与导航栏改动本来就在首帧后执行。若将来要恢复首帧前防闪，需要单独评估产物方案，不要直接把 `@run-at` 改回 `document-start`。
- 依赖论坛结构或 NUX 标记的逻辑应放在 `forum-ready`，并通过框架的 `retryDelays` / `shouldRetry` 表达等待条件。
- 首次 DOM 扫描和 MutationObserver 挂载属于 `content-ready`；启动同步、推荐弹窗等非首屏任务属于 `deferred`。
- 后台任务如果会影响后续判断，应通过 `contextKey` 暴露 promise，例如 NUX 推荐会等待 `nuxDetectionPromise`，避免检测未结束时误判。

### 4.6 增强悬浮控件（Floating Controls）

- `manageFloatingControls`：根据设置开关统一创建/销毁增强悬浮控件
- `createCustomFloatingControls`：构建手柄 + 动作面板 + 按钮（语义化 `a/button`）
- `bindFloatingControlsHoverInteraction`：控件交互状态机（悬停开合、固定展开、外部点击关闭）

实现约束（维护时请保持）：

- 使用单一开合状态源：仅通过 `s1p-floating-controls-open` class 控制显隐，避免 CSS `:hover` 与 JS 定时器竞态。
- 悬停判定基于“交互区域来源集合”（handle/panel），不要回退为依赖 wrapper 自身 hover。
- 关闭路径分为两类：延迟收起（hover 离开）与立即收起（取消固定/外部点击），两者清理逻辑需统一。

### 4.7 通用 Tooltip

- `setCustomTooltip`：注册普通 tooltip，并负责清理所有 tooltip 相关 dataset，避免节点复用时残留旧配置。
- `setTemplateTooltip`：注册模板型 tooltip，统一写入 `delay / maxWidth / templateId` 配置；不要在调用处手写零散 dataset 赋值。
- `initializeGenericDisplayPopover`：统一处理普通/溢出/文档型 tooltip 的渲染、定位、滚动/缩放重排与宽度缓存。

实现约束（维护时请保持）：

- 新增富文本 tooltip 时，优先在 `tooltipTemplateConfigs` 中登记行为配置，再通过 `setTemplateTooltip` 接入调用点。
- 若模板 tooltip 依赖测宽缓存，需保持 `resize` 时清空缓存并重测，避免旧视口宽度残留；宽度缓存 key 也应使用 `getS1pLayoutViewportWidth()`，不要直接读 `window.innerWidth`。
- Tooltip 的 `positionTooltipPopover()` 横向边界必须基于布局视口（`getS1pLayoutViewportWidth()` + `window.scrollX`）。不要用 `window.scrollX + window.innerWidth` 作为右边界，否则有垂直滚动条时，靠右 tooltip 会落入滚动条槽并临时撑出底部水平滚动条。
- 需要取消 tooltip 时，优先走 `clearCustomTooltip`，不要只删 `fullTag` 或 class。
- 手柄需同步 `aria-expanded`，动作型入口优先使用 `button`，仅导航型入口使用 `a`。

### 4.8 UI 表面样式约定

当前弹窗与浮层按“外层负责分层、内部负责功能边界”维护：

- 全屏蒙版只提供无色 blur：顶层 `.s1p-fullscreen-modal` 通过伪元素统一提供 `blur(var(--s1p-overlay-blur))`，不要恢复全局黑色遮罩变量。设置面板 `.s1p-modal` 自身必须保持 `backdrop-filter: none`，由 `.s1p-modal-content.s1p-glass-panel` 直接负责外壳磨砂；设置面板内的 `.s1p-token-config-modal` 是面板内部二级弹窗，挂载在 `.s1p-modal-content` 内，不要提升为全屏模板。
- Overlay blur 必须保持低强度（当前浅色 `0.8px`、深色 `0.9px`）；不要用全屏 blur 来制造层次，文字承载面应靠自身背景、阴影和轻量 filter 保证可读性。
- `.s1p-glass-panel` 是设置面板与调试面板共用的外壳玻璃效果。复用时给最外层可见容器加这个类，并通过 `--s1p-glass-panel-bg` / `--s1p-glass-panel-filter` 调整；不要再创建 `--s1p-settings-panel-bg`、`--s1p-debug-console-panel-bg` 这类局部副本。
- `.s1p-glass-panel` 的正确采样路径是“可见外壳直接过滤页面背景”。不要把它放进另一个带 `backdrop-filter` 的父级里，也不要同时给父级和子级都加 blur；浏览器会建立 backdrop root，子级可能只采样到父级处理后的结果，导致设置面板与调试面板视觉不一致。
- Shell glass 的 blur 强度应跟随 `--s1p-dialog-glass-filter`（当前 `blur(3px) saturate(1.02)`）。不要为了“看起来更糊”硬编码 `blur(12px)` 等强滤镜；高对比小字会扩散成色块，反而不像调试面板的自然磨砂。
- 一级窗口玻璃集中由 `.s1p-first-level-glass` 加上预设变体类接管：`.s1p-first-level-glass--confirm` 映射到独立的 `--s1p-first-level-glass-confirm-bg/filter/shadow` prompt 变量，用于通用确认/输入/高级确认弹窗，并由 `--s1p-first-level-glass-confirm-overlay` 提供对应蒙版；`.s1p-first-level-glass--settings` 映射到 dialog glass 变量（`--s1p-glass-panel-bg/filter`、`--s1p-dialog-glass-shadow`），用于设置面板。大型设置 shell 保留 `.s1p-modal-content`，通用一级和二级弹窗统一使用 `.s1p-dialog-content`；结构类只负责布局、尺寸、滚动、文本和动效，不拥有背景、阴影或 filter。
- `.s1p-dialog-content` 正文走 `--s1p-dialog-text` / `--s1p-dialog-muted-text` 保证深浅模式可读性，并通过 `compact` / `default` / `wide` / `expanded` 四个通用修饰类保持 400 / 480 / 550 / 580px 的既有尺寸。顶层弹窗受 viewport 限制，长内容只滚动 body 并保持 header/footer 可见；设置内二级弹窗受 Settings host 限制。`buildS1pDialogContentClassName()` 根据 surface context 给同一内容壳附加一级 confirm glass 或 settings secondary glass。Token、阅读记录等功能不得再创建专属外壳 content 类，业务类只用于内部表单、表格和操作区。
- Settings secondary modal 使用 `.s1p-settings-secondary-modal` 作为局部容器、`.s1p-modal-content` 作为设置宿主、直接子级 `.s1p-dialog-content.s1p-settings-secondary-glass` 作为统一外壳。通用 `createConfirmationModal` / `createInputModal` / `createAdvancedConfirmationModal` 必须通过 `useSettingsSecondaryModal: true` 显式启用完整语义；宿主不存在时退回正常一级弹窗。Portal 挂载的从属浮层只有经过锚点上下文判断才能显式复用该材质，当前仅 Token 日期选择器这样处理。
- 轻量浮层必须优先复用 `--s1p-floating-surface-bg`、`--s1p-floating-surface-filter` 和 `--s1p-floating-surface-shadow`；需要贴近 tooltip 的特殊工具条（如导航栏拉取/推送行内菜单）可在这套变量基础上拆出局部 surface 变量，但不要回退到旧的实底 popover。带备注确认菜单的外层只负责布局，玻璃材质放在子 surface 上，避免中间 gap 被父级 backdrop 连成整块。
- Dialog glass / floating surface / toast / floating-control 都必须通过对应 `--s1p-*-bg`、`--s1p-*-filter` 与 `--s1p-*-shadow` 变量调参；优先微调背景 alpha 保证可读性，保持轻量 filter，不要在组件规则里硬编码 `blur(6px)` / `blur(8px)` 这类强磨砂。一级确认弹窗本体必须通过 `.s1p-first-level-glass--confirm` 预设整体应用材质，不要在其规则内单独切换背景、阴影或滤镜中的某一项。
- Toast 是短时提示，默认复用 floating surface；成功/错误提示可以保留语义色背景，但仍应保持透明度与磨砂一致，不要退回不透明色块。
- 决策弹窗正文走 `--s1p-dialog-text`，说明文字走 `--s1p-dialog-muted-text`；同步选择、同步冲突、欢迎、Token、阅读记录详情、手动屏蔽等共享 `.s1p-dialog-content` 的弹窗都要继承这套深浅模式文本 token。
- 纯操作入口菜单不再默认保持实底；标签选项菜单复用 floating surface，导航栏拉取/推送行内菜单使用更轻的局部 surface。若新增操作入口菜单，先按可读性判断复用 floating surface 或拆局部变量，不要直接套旧 `--s1p-popover-solid-*`。
- 自定义 UI 最外层容器默认 `border: none`，依靠背景、阴影和 blur 分层；不要给外壳补 1px 线框来“找边界”。
- 输入框、按钮、状态 chip、分隔线、表格、设置面板内部列表项属于功能性边界，可按可读性保留边框。
- 图片查看器面板 `.s1p-image-viewer__panel` 只负责圆角裁切、阴影和动画，不铺背景、不做 `backdrop-filter`；工具栏和图片舞台分别用 `--s1p-image-viewer-toolbar-bg`、`--s1p-image-viewer-viewport-bg` 独立控制，避免父子透明背景叠加导致舞台调参互相牵连。图片舞台本体只铺稳定主题底色，`.s1p-image-viewer__viewport::before` 用 `--s1p-image-viewer-viewport-glass-bg` + `--s1p-image-viewer-viewport-glass-filter` 负责磨砂层；浅色和深色必须保持同一套“底色层 + 磨砂层”结构，避免只在某个主题下直接过滤原页面。图片查看器上一张/下一张按钮的默认态阴影使用 `--s1p-image-viewer-nav-btn-shadow`，只调默认阴影时不要改 hover shadow、背景或 blur。
- 设置面板 `.s1p-modal-body` 负责滚动视口、圆角裁切、滚动条样式和固定内容底色，使用 `--s1p-settings-body-surface-bg`（浅色约 `color-mix(... 94%, transparent)`，深色约 `color-mix(... 98%, transparent)`）；`.s1p-tab-panels` 保持透明且不再持有圆角背景，避免滚动中右侧 scrollbar gutter 露出直角。S1 NUX 下滚动条 thumb 通过 `applyNuxSettingsScrollbarThemeFix()` 跟随 NUX 主题色，track 保持透明。

### 4.9 主题判定（S1 NUX）

- 运行时只维护一份 canonical theme state，并投影为 `html.s1p-theme-light` / `html.s1p-theme-dark`；组件与 CSS 覆盖只能消费这个投影，不要各自读取系统主题。
- NUX 是否启用通过渲染后的 `NUXISENABLED` 标记重新读取，启用/停用两个方向都要收敛。
- `--darktheme`：只有 `1` 是权威深色。S1 NUX 2026.11 起内置主题（含深色）都输出 `0`，因此 `0` 不再代表权威浅色，而是继续看 palette 证据。
- palette 证据优先级：渲染后的 `--bg` / `--t`；缺失或不可解析时，退回实际生效的 `--s1p-bg` / `--s1p-t`（主题可覆盖 S1 Plus 根变量）。仍无法判定时按浅色（unknown）处理，不静默跟随系统主题。
- `prefers-color-scheme` 只作为 NUX 自身 auto-theme 的同步触发；普通运行时不开 system fallback。
- 回归：`node tests/test-nux-theme-authority.js` 覆盖 `--darktheme: 0` + 深色 palette、palette-only 深/浅、ambiguous 保守等用例。

## 5. 存储键说明（GM Key）

### 5.1 业务数据

- `s1p_settings`
- `s1p_blocked_threads`
- `s1p_blocked_users`
- `s1p_blocked_posts`
- `s1p_user_tags`
- `s1p_bookmarked_replies`
- `s1p_title_filter_rules`
- `s1p_read_progress`（逻辑键；实际落盘为 `s1p_read_progress#0..#31` 分片）

`s1p_read_progress` 是唯一随阅读历史线性增长的业务数据，因此按分片落盘：物理键 `s1p_read_progress#<0..31>`，分片号由 threadId 的 FNV-1a 哈希决定（跨版本稳定）；`read()` 合并全部分片，`write()` 只写内容发生变化的分片。旧的单键在首次读取时按记录时间戳迁移（同毫秒保留分片内容，避免旧标签页的旧值把进度回退一档），迁移后写入 `null`，不再回写。落盘前还会压缩 `provenance`：只保留最近 7 天（`READ_PROGRESS_PROVENANCE_RETENTION_MS`），更早的记录剥掉该字段；压缩只在写入路径做，归一化不动它，否则记录一过期就会触发滚动回写。分片键不挂 `GM_addValueChangeListener`：分片只是整表的一部分，按分片归一化会把半张表当成整表；跨标签刷新统一由 `s1p_core_data_refresh_signal` 触发整表重读。回归：`node tests/test-core-business-data-module.js`。

`s1p_settings` 继续由 `defaultSettings`、`buildNormalizedSettings()`、`getSettings()`、`getSettingsForWrite()` 与 `saveSettings()` 管理。重复的每项设置语义集中在冻结的 `s1pSettingsSemantics`：`resolveChangedPaths()` 投影 full/lightweight/passive、运行时 effect intent 与设置面板 tab，`projectSyncModal()` / `buildSyncSettingsPatch()` 负责同步表单映射，`normalizeImageSettings()` 由既有 normalization 层调用。私有 catalog 不对外暴露；定制化 tab 布局继续由设置面板实现，一级 feature-toggle 的 DOM effects 统一经 `s1pPageEnhancementProjection` 投影。新增设置必须同时补齐默认值、归一化与语义定义。

除 `s1p_settings` 外，上述七类业务数据统一由 `s1pCoreBusinessData` 的私有 kind catalog 管理。功能与同步调用方只使用逻辑 kind，通过 `read()`、`write()`、`projectForSync()`、`syncFromStorage()`、`bindCrossTab()` 访问（导入原语 `importFromSync()` 不在公开门面上：工厂在闭包内创建，原语一次性注入 `importLocalData`，新代码无法取得）；GM key、同步字段名、归一化、TTL cache、legacy key、跨标签 signal 与 refresh intent 不得在调用方重新维护。`s1p_title_keywords` 仅作为 catalog 内部的旧版标题规则身份存在，任意标题规则写入（包括 canonical no-op）都必须由模块内部清理它。

同步投影传入 `source` 时也必须逐 kind 经过 `importValue()` 与归一化，避免旧版 `title_keywords` 等字段在导出、hash 或阅读进度 merge 路径中丢失。修复本地旧存储格式可以强制回写，但不能误记为 incoming payload 被转换；否则干净 pull 会错误推进本地修改时间。

### 5.2 同步与状态

- `s1p_last_modified`
- `s1p_last_sync_timestamp`
- `s1p_sync_baseline_state`
- `s1p_sync_diagnostics`
- `s1p_sync_lock_receipt:*`：每条脱敏回执使用独立不可变 GM key，避免跨标签页并发读改写覆盖；写入时清理至最多 256 条、7 天，读取时按事件/操作/执行 token/时间等身份去重并跳过损坏记录，导出统一读取。仅用于排查，不参与锁判断，不进入云端业务数据。`s1p_sync_lock_history` 保留旧记录读取及缺少 GM_listValues 时的 80 条兼容回退；导出 sharedReceiptStorage 明示机制。浏览器突然终止、存储失败及保留期外仍可能缺少证据；不存在回执不等于正常释放。跨标签页只能合并本页导出与共享收据，操作摘要会保留 `terminalEvidence` 证据等级，避免把观察页缺少持有者日志误判为已释放。
- `s1p_pending_auto_sync_request`
- `s1p_pending_foreground_remote_sync_request`（v2 signal/mirror；不作为 v3 权威状态）
- `s1p_pending_foreground_remote_sync_request:current`（兼容/诊断用的当前观测提示，不得屏蔽更高 registration clock 的 record）
- `s1p_pending_foreground_remote_sync_request:record:<requestId>`（v3 可变的单请求记录）
- `s1p_pending_foreground_remote_sync_request:terminal:<requestId>`（v3 取消/完成终态 fence，拒绝迟到写入）
- `s1p_auto_sync_indicator_state`
- `s1p_auto_sync_failure_count`
- `s1p_auto_sync_circuit_open_until`
- `s1p_auto_sync_conflict_pause`

旧版 `s1p_pending_manual_sync_intent` 及其 `:*` records 不再属于运行时状态；启动时只做 best-effort 清理，不会迁移或执行。

### 5.3 锁与跨标签

- `s1p_background_sync_lock`
- `s1p_manual_sync_lock`
- `s1p_startup_sync_lock`
- `s1p_foreground_followup_sync_lock`
- `s1p_sync_global_lock`
- `s1p_sync_conflict_modal_cooldown_lock`
- `s1p_settings_refresh_signal`
- `s1p_title_sync_status_tabs`（标题同步状态 aggregate presence 镜像）
- `s1p_title_sync_status_tab:<tabId>`（标题同步状态 per-tab presence）
- `s1p_title_sync_status_presence_signal`（标题 presence 变更通知）
- `s1p_title_sync_status_owner`（标题 Title Owner lease）
- `s1p_title_sync_status_signal`（localStorage fallback signal）

### 5.4 其他状态

- `s1p_last_daily_sync_date`
- `s1p_last_manual_sync_info`
- `s1p_pending_cleanup_info`
- `s1p_last_token_check_date`
- `s1p_blocked_posts_collapsed_threads`
- `signedDate_<uid>` / `signedAttemptDate_<uid>`（自动签到）
- `s1p_v<version>_welcomed`（版本欢迎弹窗）
- `s1p_debug_console_visible`（调试面板显示状态，GM 存储，跨标签一致）
- `s1p_debug_console_size`（调试面板尺寸，GM 存储）

### 5.5 sessionStorage 键

以下键使用 `sessionStorage`（同标签页刷新保留，关闭标签页销毁）：

- `s1p_log_buffer`（调试日志缓冲区 JSON，含 entries / nextId / expandedIds）
- `s1p_navbar_sync_alert_session_dismiss_key`（导航栏同步提醒会话级关闭标记）

## 6. 同步机制要点（开发必须了解）

### 6.1 同步对象结构

`exportLocalDataObject()` 产出结构（当前版本 `5.0`）：

- `version`
- `lastUpdated`
- `contentHash`
- `baseContentHash`（不含阅读进度）
- `data`（settings + 全量业务数据）

### 6.2 决策优先级

1. 优先 baseline/hash 判定
2. 必要时回退时间戳判定（带 12h 偏差保护）
3. 双端都变更 -> 冲突
4. 仅阅读进度分歧且基础数据一致 -> 自动合并
5. 启动同步遇到“云端等于基线、本地较新”时，先做本地变更分类；若 `baseContentHash` 证明除阅读进度外数据一致，则进入 `merge_read_progress` 并复用 `merged_read_progress` 自动合并回写，不再升级为 `skipped_push_on_startup`

补充：

- 启动期现在通过 startup orchestrator 决定执行路径：`fresh` 页面运行完整启动链路，`stale` 页面只顺延每日首次同步或直接跳过启动专属检查。
- 启动新鲜度不是单一硬编码超时：基础新鲜窗口为 `STARTUP_SYNC_BASE_FRESH_WINDOW_MS`（当前 4s）；若流程晚到但页面仍可见且自调度以来没有用户点击、滚轮、触摸或键盘操作，则可延长到 `STARTUP_SYNC_IDLE_FRESH_WINDOW_MS`（当前 15s）。这样首开慢加载仍能执行首次可见云端 probe，而已开始浏览的旧页面不会晚到触发自动拉取/刷新。
- `classifyLocalSyncDelta()` 只把 `baseContentHash` 一致视为严格的 `read_progress_only_changed`；pending request、shared debounce 和 dirty provenance 只进入诊断摘要，不得单独作为启动期自动推送依据。缺少可比 base hash 时应保持保守，避免旧数据或异常数据被误判为低风险阅读进度。
- 设置迁移归一化函数 `buildNormalizedSettings()` 现会返回 `migrationReasons`，用于定位本次迁移是由哪些旧字段/脏值触发。
- 同步检查模式已拆分为两个独立设置：`syncDailyFirstLoad` 仅控制“每日首次加载时同步”，`syncPerLoadCheckEnabled` 仅控制“每次页面加载时检查同步”；不要再依赖“关闭前者等于开启后者”的旧隐式语义。
- 当前触发源命名已显式收口为：
  - `daily_startup`
  - `per_load`
  - `page_load_visible`
  - `foreground_resume`
  - `visible_poll`
  - `background_push`
  - `manual_sync`

### 6.3 并发与保护

- 四类模式锁（手动/后台/启动/前台补同步）
- 全局锁防互撞
- 锁心跳续租，失锁即中止
- 四类模式锁共用同一份 mode profile、全局互斥和锁 implementation；后台、启动、前台补同步通过 `runRunningSync()` 统一执行“取得锁 → 启动心跳 → 运行完整事务 → 停止心跳并释放锁”的生命周期。模式锁的便捷 acquire/refresh/release/heartbeat 入口会沿用本页最近一次成功取得的 execution token，避免空 token 在锁轮换后误操作新任务。导航栏手动请求走 `handleManualSync()` 的安全比较流程，`preferredDirection` 只影响对比弹窗推荐顺序，不覆盖任何一端的数据；只有显式覆盖式请求（façade 的 `manual_pull` / `manual_push`，当前仅由设置页危险操作之外的旧入口和测试使用）才使用 `s1pCreateManualSyncIntentCoordinator()`：没有活动执行时直接调用既有 `handleForcePull()` / `handleForcePush()`；有效执行锁存在时，它在当前 coordinator 闭包内记住最新方向，只清理本页面尚未执行的自动调度，并显示 `Pending(push|pull)`。锁释放后进入 `awaiting_confirmation`，确认框不持有 execution lock，确认时再调用既有 manual force handler；意图队列只串行化短暂的准备与结算，网络 `executeDirection()` 在队列外运行，使后续方向可以在旧执行未结束时登记。确认执行前再次校验 request sequence、pending identity 与 lifecycle generation；若确认期间执行边界重新繁忙，则保留页面内存 pending 并回到等待状态。刷新、关闭或上下文销毁不会恢复这条 pending，不发生跨标签页继承；真正的 Pull/Push 仍由 tokenized mode/global execution lock 互斥。
- `runRunningSync()` 不接受独立 finalizer；`runTransaction` 只有在基线、远端 writer、已覆盖 pending/shared generation 等事务收尾全部完成后才可 resolve。导航栏/标题状态、刷新、提示、冲突弹窗和重试调度属于 Result Phase，必须等模式锁和全局锁释放后执行。
- `s1pSyncSystem` 是页面代码唯一的同步系统 façade。页面本地变更调用 `recordLocalMutation()`，生命周期场景调用 `handleLifecycle()`，手动/启动/前台/后台请求调用 `requestSync()`，Navbar 与 Title Owner 调用 `readState()`；初始化只调用一次 `initialize()`，由 façade 依次绑定 lifecycle support、恢复 Scheduler Owner 并恢复 Pending Dirty。任一恢复步骤失败时，façade 必须先 handoff Scheduler Owner、再 unbind lifecycle support，并允许下一次初始化重试。`dispose()` 只用于测试或未来 SPA remount 等显式 host teardown；普通 pagehide/beforeunload 由 `handleLifecycle()` 完成，页面上下文销毁时不额外调用 dispose。即使 unbind 抛错，dispose 也必须清除 façade 的 initialized 状态，使显式重建仍可重试。页面代码不得直接协调内部锁、timer、generation、owner lease、Result Phase Policy 或状态投影。
- `s1pReadingProgressSession` 是 Reading Progress Session 的唯一页面 interface。帖子页、设置和数据变更调用 `attach()` / `reset()` / `discard()`；同步诊断和本地变更路径只读取 `readState()` 或调用 `recordLocalMutation()`；生命周期 finalizer 委托 `handleLifecycle()`。observer、确认策略、timer、pending write 合并和会话诊断状态都留在 module 内部。测试必须经同一 interface 驱动帖子可见性、交互和生命周期输入，并断言最终 Read Progress，不再写 tracking state。
- `s1pPageEnhancementProjection.project(event)` 是四条重复论坛 DOM 编排路径的统一 interface：初始/full apply、MutationObserver batch、settings runtime/cross-tab change 和 Core Business Data cross-tab refresh 只提交 `full` / `mutation` / `settings` / `core-data` 语义事件；module 集中拥有这些路径的 feature 顺序、enable/disable、connected scope 校验以及 `fallback-scoped` / `fallback-full` 决策。调用者只保留 observer batching/finally、跨标签 transport/cache、settings modal render/animation 等事件源职责，不得在这四条路径中重建 effect switch。module 复用 `s1pSettingsSemantics` 和 Core Business Data refresh intents，并只通过 `s1pReadingProgressSession`、`s1pImageViewer` 等既有 seam 触发 feature 行为。数据导入、链接设置重置、清空数据等一次性 action-driven convergence 路径仍为当前非目标，保留其显式 refresh sequence。`node tests/test-page-enhancement-projection.js` 覆盖冻结单方法接口、四类事件、顺序和 scope fallback。
- `s1pSyncResultPhasePolicy.handle(result, context)` 是自动同步 Result Phase 的唯一决策 interface。后台、每日启动、每次加载和前台补同步在 Running Sync 释放模式锁与全局锁后，把结果交给该 module；module 集中决定刷新/静默、冲突暂停或清除、后台/前台重试和通知意图。调用者只保留确实不同的文案、弹窗和刷新 adapter，不再维护各自的 result status switch。各 intent 通过 best-effort 边界独立执行并记录 `intentErrors`；提示、刷新或冲突状态 adapter 失败时仍必须继续执行 retry intent。`retryIntent` 只表示策略决定，前台调用者必须读取 `retryResult.status`，且只有 `scheduled` / `already_scheduled` 才能保留已排队状态；后台 adapter 则显式返回 `scheduled` / `delegated` / `blocked`。adapter 抛错、返回空值或拒绝调度时必须清理旧 retry runtime。
- 停止心跳和锁后清理属于 best-effort cleanup：它们自身失败时必须记录警告，但不能阻断锁释放或吞掉已经产生的同步结果；锁获取抛出的异常和 lock-unavailable callback 失败仍向调用者传播，普通锁竞争则返回 skipped 结果。
- Pending Dirty、shared generation、Scheduler Owner/lease、due timer、covered cleanup 和 retry 策略统一由 `pendingDirtyScheduler` module 管理。module 通过 `createPendingDirtyScheduler()` 在构造时绑定 clock、tab、settings 和 timer adapter；调用者只表达 `queue()`、`recover()`、`recoverPending()`、`runDue()`、`flush()`、`complete()`、`handoff()`、`retry()` 或 `reset()` 等语义操作。`handoff()` 同时停止本页的 owner recovery watch；即使当前页不是 owner，也不能留下稍后自动接管的 recovery timer。owner 获取、续租、generation、timer 和 coverage helper 属于 implementation，不再暴露为测试 interface；`inspect()` 仅用于读取场景结果。
- `readSyncIndicatorStateProjection({ surface: "navbar" | "title" })` 是 Sync Indicator State 投影的唯一 interface。implementation 集中读取 Pending Dirty、fresh Sync Lock、Live Runner、Result Phase、conflict/circuit gate 和既有 TTL，并按 `running > pending > result/conflict > idle` 的事实顺序产出 surface 状态。Navbar 保留“外来后台锁不覆盖本地 pending”的反馈规则；Title surface 额外要求 Live Runner 并只保留本地 push 侧结果。Title Owner 收到投影后只负责 presence、owner lease、handoff 和 Live Runner tab 匹配，不再按 source/operation 二次解释 phase。
- `s1pSyncLifecycleAdapter` 是同步系统唯一的浏览器生命周期入口。`visibilitychange`、`pageshow`、`pagehide` 和 `beforeunload` 只绑定一次，再由 `handle()` 映射为 hidden、visible、pageshow、pagehide、beforeunload phase。每个 phase 都先运行 sync lifecycle checkpoint，使本地 finalizer（尤其是阅读进度）先落盘，再执行 Scheduler flush/recover/handoff；visible/pageshow 随后才重读前台存储快照、恢复 Pending Dirty、执行远端 freshness probe 和刷新可见页 polling。adapter 的 `bind()` / `unbind()` 必须成对管理四个 DOM listener、共享 GM listener lease、前台 activity hooks 和 polling timer；多个 adapter 复用一份 GM/activity listener，最后一个 lease 释放时才真正移除。pagehide/beforeunload 不接管 Running Sync；生命周期代次会阻止新锁获取和未验证锁获取继续进入事务，只取消 `acquiring` 临时锁，已进入事务的锁仍保留至收敛或 TTL。Running Sync 生命周期栅栏不会在卸载微任务中复位，只能由 pageshow、确认取消卸载的恢复 task 或显式解绑复位；卸载 handoff 使用 generation fence 阻止当前页被自己的 GM change callback 立即选回 owner；如果 `beforeunload` 被取消，只有仍存活、仍可见且没有更新生命周期 transition 的页面才会在下一轮 task 恢复 Scheduler Owner。
- `pendingDirtyScheduler.retry()` 先尝试 shared scheduler；只有共享状态连续写入后仍不能覆盖当前 dirty 时才选择本地 retry fallback。不能把写入竞争失败误报为 shared scheduled，否则本轮 dirty 可能没有任何实际 owner 或 timer。
- covered cleanup 删除 pending/shared 状态前必须复核 identity；删除后还要以 `s1p_last_modified` 为恢复事实。如果跨标签新 dirty 在 read-delete 窗口内被覆盖，module 必须重建 Pending Dirty 并只排一个短 follow-up。
- 自动同步熔断（连续失败 3 次暂停 10 分钟）
- 冲突暂停门控，防止冲突态继续自动推送
- 前台探测使用独立的 probe 锁、共享冷却（45s，跨标签）和本地冷却（12s，当前标签），避免多个标签页同时做 metadata-only probe
- 前台 follow-up 返回不可重试的 `blocked + soft`（例如 `local_changed_with_remote_timestamp_drift`）时，必须把 `requestId + remoteUpdatedAt + lastResult*` 写入 durable foreground intent，停止 600ms recovery/reprobe 循环并隐藏待处理指示器；只有新本地变更、更新的远端版本或明确手动同步才重新打开该 intent。`read_progress_pending_write`、同步防抖和初始化噪声仍按 retryable soft block 继续重试。对应的 `foreground_pending_attempt_started`、`foreground_pending_recovery_result`、`foreground_pending_recovery_suppressed`、`foreground_probe_soft_block_suppressed` 和 `foreground_pending_soft_block_cleared` 事件必须保留请求身份、阻断原因、动作、级别和时间，方便区分“正在重试”和“等待新事实”。前台 durable intent 使用 v3 `record:<requestId>`、`terminal:<requestId>` 和 Lamport-style registration clock；current marker 只作兼容/诊断提示，权威 getter 扫描所有 record 与 terminal fence，按不可变 registration clock、固定 registrationCreatedAt、确定性的 requestId tie-break 确定当前观测，因此旧 context 的迟到 marker 不能撤销新注册。旧版 v2 record 无 clock 时仍按 current marker 兼容读取，直到出现 v3 metadata；缺少 `GM_listValues` 时拒绝新的共享 v3 写入，不伪造 CAS。mutable record 按既有 bounded retention 清理但保护胜出的活动记录；terminal fence 使用 canonical compatibility mirror 加不可变 candidate records 合并，按 registration identity 优先、`completed > cancelled > 其它` 的固定 terminalKind 优先级和稳定字段 tie-break 选择，`terminalAt` 不作为胜负依据；压缩时只保留胜出终态的 evidence key 与 canonical mirror，迟到 attempt、结算、soft-block 清除和删除会被终态拒绝，不会复活取消/完成请求。该内部存储变化不修改远端 Gist 协议或业务数据 schema。
- 前台 v3 注册排序必须只使用注册时固定的 `registrationClock`、`registrationCreatedAt` 和确定性的 `requestId` tie-break；`lastSeenAt`、`lastAttemptAt`、`lastResultAt` 等可变活动时间不得重新排序请求。同一请求的 terminal fence 只用于在相同注册身份下压过 mutable record；terminal watermark 的保留与压缩也复用这套稳定 comparator，因此清理后仍由存活的更新终态拒绝迟到旧写入。结算结果必须先归类为当前、需重试、已取消或已被新请求取代；后两类只能记录 `foreground_result_phase_skipped`，不得进入 Result Phase、重排旧 retry/recovery 或改写新请求的指示器。Result Phase 开始前捕获不可变 retry owner token（requestId、remoteUpdatedAt、retry generation 和 timer identity），await 后只有仍由同一 token 持有的 retry 才能被清理；旧 callback 不能清除后来请求的 timer。
- 前台结算的 `retained` 不能单独视为仍有副作用权限：`newer_pending_foreground_remote_sync`、`concurrent_pending_foreground_remote_sync` 和 `concurrent_remote_probe_recovered` 与对应的 `ignored` 结果统一映射为 `superseded`；只有当前请求的 retryable/soft-block retained 仍进入当前请求的后续策略。绑定 `expectedPendingRequest` 的 retry 调度入口也会先复核当前权威 pending，失效请求不能替换或清除新请求的 timer。direct follow-up 在等待 Result Phase 前捕获 retry generation，await 后只清理仍属于该 continuation 的原 generation，或由本次 Result Phase adapter 明确登记的新 generation；不能读取变化后的任意 generation 并把它当成 R1 的所有权，也不能把 R1 的收尾当成 R2 的所有权。
- v3 mutable record、normalized pending、attempt/settlement 参数和 terminal fence 都携带首次注册得到的不可变 `registrationClock` 与 `registrationCreatedAt`；terminal writer 优先使用调用方捕获的身份，其次才使用同 requestId 的现存 record，不从 current marker 重建身份。v3 缺少 registrationClock 时拒绝写入 mutable/terminal 终态，并放弃该无法结算的意图——不能永久保留，否则每次回到前台都会重跑一轮完整同步并反复点亮导航栏待处理。把 legacy/v2 记录升为 v3 的同一次写入必须补上 registrationClock，否则该记录会当场变成这种不可结算形状；legacy/v2 无 clock 的记录仍按固定 `registrationCreatedAt + requestId` 兼容结算。current marker 只用于兼容提示和下一次 clock 分配的下界，不是 terminal 身份或权威选择来源。
- `pushRemoteData()` 在 PATCH 超时或网络错误这类“写入结果不确定”的失败后，必须完整读取一次云端同步文件；若云端 `contentHash` 已等于刚才的 payload，则本次推送视为成功并使用复查得到的 `updated_at` 更新后续基线，避免“实际已写入但误报失败”引发重复重试和假冲突。
- metadata-only 读取只用于判断 Gist `updated_at` / 文件存在性，不解析同步文件内容；诊断日志不得输出 `remoteEmpty`，否则会把“未读取内容”误写成“云端为空”。
- `clean-state fence` 只用于本地自动 push 去重：本地干净不能证明另一台设备没有更新 Gist，因此页面首次可见 / 回到前台 / 可见页轮询的 metadata-only probe 不得用它跳过远端 `updated_at` 检查。
- 前台 follow-up sync 的局部脏状态优先落为 soft block；只有真正的全局冲突或明确需要人工处理时才升级为 hard pause
- 前台 follow-up sync 使用独立的短租约模式锁（45s），不要复用 3 分钟启动锁；正常任务靠心跳续租，卡住或冻结的标签页不会长时间阻塞后台阅读进度推送。
- Running Sync 不可跨标签页即时接管。关闭运行中的标签页时，如果事务尚未 settle，不要在 `pagehide` / `beforeunload` 清理执行锁，也不要让其它标签页直接继承 `[同步中]`；必须等锁按 TTL 失效后，通过 pending dirty / shared scheduler / retry 机制恢复。锁归属仍处于 `acquiring`、事务尚未开始时，可以由生命周期栅栏安全取消并释放临时锁。事务已经 settle 时，Running Sync 必须在进入 Result Phase 前释放锁，避免页面在刷新或弹窗处理中关闭后留下无效执行锁。

#### 六阶段架构收口（2026-07）

[同步系统主计划](docs/plans/sync-system-master-plan.md) 的六个阶段已经完成实现、自动验证和独立审查。各阶段不是六套并行流程，而是从事务执行到页面入口逐层加深同一套同步系统：

| 阶段 | 深化模块 | 对外边界 | 必须保持的核心不变量 |
| --- | --- | --- | --- |
| Phase 1 | Running Sync | `runRunningSync()` | 模式锁、全局锁和心跳包住完整事务；Result Phase 只在锁释放后运行 |
| Phase 2 | Pending Dirty Scheduler | `queue / recover / recoverPending / runDue / flush / complete / handoff / retry / reset` | Pending Dirty、owner lease、generation、timer、coverage 与 retry 选择不泄漏给页面调用者 |
| Phase 3 | Sync Lifecycle Adapter | `bind / unbind / handle` | 每个 phase 先 finalize 本地变更，再做 Scheduler checkpoint，最后才执行前台恢复 |
| Phase 4 | Sync Indicator State Projection | `readSyncIndicatorStateProjection({ surface })` | Navbar 与 Title 共用同一事实优先级；Title 额外执行 Live Runner 与 push-only 资格门禁 |
| Phase 5 | Result Phase Policy | `s1pSyncResultPhasePolicy.handle(result, context)` | refresh、conflict pause、notification、retry 的策略集中，adapter 失败互相隔离且不阻断后续 intent |
| Phase 6 | Sync System Façade | `initialize / dispose / recordLocalMutation / handleLifecycle / requestSync / readState` | 页面只表达同步意图；初始化失败可完整回滚，显式 teardown 后可重新初始化 |

当前状态与验证边界：

- 实施进度：6/6；独立审查进度：6/6。
- `test-sync-system-facade.js` 覆盖初始化/释放、失败回滚、本地变更六条返回路径、九种同步意图映射与 production singleton 的 background/manual 请求。
- 生命周期、Scheduler、Running Sync、Result Phase、Navbar/Title、Page Enhancement Projection 与 startup/foreground 场景继续由对应专项脚本覆盖；当前测试目录中的 49 个 Node 执行脚本（含 settings migration）已通过。
- 本轮不修改远端同步协议或远端数据 schema，也不改变用户同步设置和各模式锁的自然 TTL；导航栏两个方向改走安全比较流程，覆盖式强制推送/拉取移到设置页并带明确确认，离场持有者的锁额外获得 45 秒的 `retainUntil` 上限（不改变模式 TTL 常量），协调器的 page-local manual intent 仍只保留当前页面上下文内的短生命周期内存状态。
- 尚未完成的验证只有 Phase 1 到 Phase 3 的真实多窗口手动点验；按主计划“跨阶段真实场景检查清单”执行，不应把自动测试通过误写成实机点验完成。

### 6.4 手动同步：导航栏安全比较与设置页覆盖

导航栏同步按钮的点击和悬停打开同一个“拉取 / 推送”菜单；两个方向都投递 `requestSync({ kind: "manual_sync", options: { preferredDirection } })`，走既有 `handleManualSync()` 的安全比较流程：读取远端、按 baseline/hash 决策，仅阅读进度分歧时自动合并回写，本地较新且远端未变时推送，远端变化时拉取，核心数据冲突进入对比选择弹窗。`preferredDirection` 只决定对比弹窗里按钮顺序与标题（`手动同步选择（推送优先 / 拉取优先）`）以及 trace detail，**不改变任何一侧的数据**；façade 只有在方向非空时才重建 runtime 对象，空方向必须保持传入对象引用不变。已有同步在跑时 `handleManualSync()` 保留自己的 in-flight 与锁互斥语义，直接提示“已跳过，请稍后再试”，不再登记页面内存 pending。

覆盖式强制推送 / 强制拉取只保留在设置页“设置同步 → 手动同步 → 覆盖式操作”里，并标注为危险操作：

- 确认弹窗必须写清“不比较、不合并”和会丢失的具体数据（云端独有的阅读进度 / 本地独有的阅读进度），且不可撤销。
- 确认弹窗必须提供“改用全局同步”出口，直接转入 `manual_sync` 安全流程。
- 确认后直接调用既有 `handleForcePush()` / `handleForcePull()`，不经过 pending intent 队列；因此这两个入口不再具备“等执行边界再确认”的排队行为，锁被占用时由 force handler 自己提示稍后重试。
- 手动同步区块的说明文案必须写明导航栏两个方向都会先比较、不会直接覆盖任何一端。

`s1pCreateManualSyncIntentCoordinator()` 与其 `manual_pull` / `manual_push` façade 入口保留为显式覆盖式请求的协调机制（当前 UI 不再调用，测试与后续入口仍可使用）：已有有效模式锁或全局锁时，请求只在当前页面的 coordinator 闭包内保留一个最新方向的 pending intent，导航栏显示对应的 `Pending(push|pull)`，并提示“当前同步完成后将再次确认”。pending payload 只包含版本、方向、创建时间和 `waiting_for_execution_boundary` / `awaiting_confirmation` phase；同一页面再次点击会覆盖方向，不同标签页各自拥有独立状态。刷新、关闭或上下文销毁不会恢复这条 pending；旧版 GM manual-intent mirror/records 只在启动时 best-effort 清理，不会迁移执行。

锁释放后，当前页面才把 intent 推进为 `awaiting_confirmation` 并显示自定义确认框；确认框不取得 execution lock，也不会自动执行，标题与正文必须写明这次会整体覆盖哪一端、不比较不合并、数据会丢失，并在提供 `requestGlobalManualSync` adapter 时插入“改用全局同步”按钮（先取消 pending，再转入 `manual_sync`）。用户确认后调用原有 force handler，handler 自己重新取得 tokenized manual execution authority；如果确认期间执行边界重新繁忙，则关闭确认框、保留页面内存 pending 并回到 `waiting_for_execution_boundary`，等下一次现有的 sync settlement、生命周期或锁变化检查。用户取消只删除当前页面的内存 pending，不删除 Pending Dirty、foreground intent、调度状态或其它锁。每次 request 在入口分配 page-local request sequence，所有 await 后的回退、pending 写入、清理和 modal callback 都必须持有该 sequence；确认任务在真正调用 executor 前还要重新校验 lifecycle、确认身份、pending 身份和最新 sequence。确认后的网络执行不占住意图队列，旧结果只在仍持有该 sequence 与 lifecycle 权限时结算。显式 `unbind` / `dispose` 另增 coordinator lifecycle generation，使旧 continuation、reconcile finally、唤醒 timer 和确认 callback 永久失效，即使随后重新 bind 也不能恢复权限。confirmation epoch 仍只负责 modal 替换；不存在跨上下文 confirmation owner、generation、journal 或 Web Locks decision authority。`pagehide` / `beforeunload` 只关闭当前确认框并保持现有页面恢复契约，不做 durable transfer 或跨页面恢复。

等待期间的锁失效时间由 `retainUntil` 与模式 TTL 的较小值决定：页面真正离开（`pagehide` 且 `persisted !== true`）时，`s1pRetainDepartedSyncLocksUntil()` 把本页持有的、已进入事务的执行锁与全局锁写入 `retainUntil = now + DEPARTED_SYNC_LOCK_RETAIN_TTL_MS`（45 秒），只覆盖在途请求可能落地的窗口。所有有效性判断（`isModeSyncLockValid` / `isGlobalSyncLockValid`）、锁快照（`getActiveSyncLockSnapshot`）、锁证据（`s1pReadSyncLockEvidence`）和等待方唤醒定时器都必须尊重这个上限；`refreshModeSyncLock()` 续租会重写记录从而清除该标记，因此 bfcache 恢复的页面不会被误判过期。事务尚未开始的临时锁仍走取消路径（`s1pCancelPendingSyncLockAcquisitions`），不写入 `retainUntil`。对应验证入口：`node tests/test-departed-sync-lock-retention.js`。

`preemptActiveSyncForManualOverride()` 保留旧名称作为兼容入口，其职责边界是：

- 递增远端请求取消代次，使尚未发出的旧 retry 在下一次请求前失效；已发出的请求不强制 abort，必须由原执行者完成结果确认和锁内收尾。
- 清理当前标签页的后台 retry timer、阅读进度 debounce、hidden flush、自动拉取 reload timer 与 foreground soft block，并 handoff 当前标签页拥有的 Scheduler Owner。
- 不删除 Pending Dirty、shared debounce、前台 durable intent、冲突暂停、任何模式锁或全局锁，也不停止其它执行者的心跳或伪造其运行态结束。
- 刷新导航栏同步指示器和常驻提示，使 UI 从共享事实重新投影。

前台远端变化仍使用自己的 durable intent generation：每次观测都生成新的 `requestId`，即使 `remoteUpdatedAt` 相同也不能复用旧代次；retry 必须绑定其创建时的 `requestId + remoteUpdatedAt`，代次消失或变化后不得进入门禁或网络请求。这里的 generation 不属于导航栏 manual pending intent。手动拉取或普通手动同步成功后，只有其开始时捕获的 exact generation 仍是当前请求，且已经落盘的 baseline 覆盖该 generation，才可结算 foreground pending。监听器只把旧主 key 当作 v2 signal；权威读取扫描 v3 record/terminal 集合并依据 registration clock 选择，current marker 不能覆盖较新的独立注册，terminal fence 也使取消/完成后的迟到写入失效。Result Phase 在 await 前捕获 retry owner token（请求身份、retry generation 和 timer identity），await 后只可用同一 token 清理 retry；新的请求或同 requestId 的新 retry generation 都会使旧 token 失效。显式 teardown 必须同时取消 recovery 与 retry timer。

不要把这条手动请求路径复用到 `pagehide` / `beforeunload` 或跨标签自动接管。自动恢复仍然保持上一节的保守策略：等待锁按 TTL 失效，再通过 pending dirty / shared scheduler / durable foreground intent 从新快照重跑。

### 6.5 跨页面补偿

- `s1p_pending_auto_sync_request` 用于跨页面补发
- `pageshow`（含 bfcache）/`visibilitychange` 自动恢复补同步
- “每次页面加载时检查同步”会复用启动同步锁链路，避免多标签页同时发起远端检查。
- 前台 probe 命中远端变化但 follow-up sync 因锁占用等原因未能执行时，会登记补偿重试而不是直接丢弃本轮自动拉取机会。
- 后台失败重试优先交给 shared scheduler；一旦 shared owner 已登记 retry，本标签页当前 drain loop 必须清掉本地 pending，不得继续下一轮即时同步。只有 shared scheduler 不可用时，才回退到 per-tab retry timer。
- shared background scheduler 的 owner 标签页被隐藏或冻结时，不能只依赖 owner 页的 `setTimeout` 到期。生命周期事件必须先进入 `s1pSyncLifecycleAdapter`：先通过 checkpoint finalize 本地变更（尤其是阅读进度），再重新读取 pending/shared scheduler 状态，然后隐藏页要么强制补发 pending 推送，要么释放 owner 让其他页面接管。阅读进度不再额外绑定 visibility/pagehide/beforeunload 进行第二次 flush。storage 变更导致隐藏页成为/接管 owner 时仍要触发补发；可见的非 owner 页必须在看到有效 owner lease 时设置短期恢复观察，到 lease 过期仍未续租就接管 owner 并重新排 shared timer；若原 `dueAt` 已过期，应立即进入后台推送。关闭/卸载页只做本地 finalize + owner handoff，不假设网络写入能完成，实际补发仍由 pending request、owner lease 和其他 S1 Plus 页面恢复兜底。
- pending auto-sync request 即使已被 shared debounce 完整覆盖，也仍要通过 `pendingDirtyScheduler.recoverPending()` 确保可见非 owner 页设置 owner lease recovery watcher；“covered”只阻止重复 per-tab 推送，不代表可以放弃接管隐藏/冻结 owner。
- 自动拉取后需要刷新列表页 / 普通页时，默认延迟 `AUTO_PULL_RELOAD_DELAY_MS`（当前 3.2s）再刷新；刷新提示的 toast 会覆盖完整等待窗口，避免用户还没看清提示就被页面刷新打断。
- `merged_read_progress` 是例外：它只代表阅读进度分歧已安全自动合并，合并 payload 已通过 `importLocalData()` 导入本地。列表页应只调用阅读进度按钮原地刷新策略 `read_progress_merged_inline`，同会话/同设备场景也要保留这次 inline refresh，但保持静默。
- 非后台模式（例如每日首次启动同步）完成 `merged_read_progress` 后，也要清理已覆盖的 pending request / shared debounce，避免启动期自动合并成功后又被旧的阅读进度调度重复触发。
- 后台打开帖子页会写入短寿命 opener hint；线程页会据此把会话标记为 `passiveBackgroundOpened`，降低后台开帖造成的假阅读进度。

### 6.6 统一自动同步指示器流转 (Auto Sync Indicator)

指示器现在用于反馈“自动同步体系”的摘要状态，而不再只是后台自动同步子模块的状态灯。

#### 简易流转全览
最常见的本地变更路径如下：
> `Idle` ➞ *(本地更改)* ➞ `Pending(push)` ➞ *(防抖结束)* ➞ `Running(push)` ➞ *(网络返回)* ➞ `Success / Failure / Conflict` ➞ *(TTL 结束)* ➞ `Idle`

前台云端检查路径是两段式：
> `Idle` ➞ `Running(probe)` ➞ *(metadata unchanged)* ➞ `Idle`
> `Idle` ➞ `Running(probe)` ➞ *(metadata changed)* ➞ `Pending(probe)` 或 `Running(sync/pull)` ➞ `Success / Failure / Conflict / Idle`

#### 本地内容代数 (dirty generation)

调度层判断“本地是否有内容待同步”只有一个权威：**本地内容代数是否等于基线代数**。

- `s1p_local_content_generation` 是单调递增整数；唯一递增点是 `invalidateLocalDataHashCache()`，
  而它又是 `commitWrite`（业务数据写入）、`saveSettings`（设置写入）、`importLocalData`（导入）
  的共同检查点——因此“写入即推进代数”由结构保证，不依赖调用方记得打点。
- 基线（`s1p_sync_baseline_state.localContentGeneration`）记录“已同步内容所在的代数”；
  缺失（旧版基线）用 `null` 表示；**代数域是 [1, ∞)，0 不是合法代数而是“缺失”哨兵**。
- 判定出口 `isLocalContentDirtySinceBaseline()`：`当前代数 === 基线代数` 即干净；
  基线或代数缺失时**保守判脏**。O(1)，实测约 0.002ms（业务指纹约 160ms/3000 条）。
- 消费方：清洁门禁 `shouldSkipAutoSyncDueToCleanState`、待同步回收
  `recoverPendingBackgroundAutoSyncIfNeeded`。两者**不得**再用
  “本地改动时间 vs 上次同步时间”这类两次独立时间比较。
- 这是**保守过近似**：写后又改回原值会多跑一次同步（随后算出 `no_change` 并 rebase）。
  false-dirty 只是浪费一次同步，false-clean 会真的丢推送，所以方向必须偏保守。
- **覆盖代数必须在读取快照之前、同一 tick 内抓取**：`exportLocalDataObject` 克隆内容后
  还有 `await`（哈希计算），等它返回再抓会让“覆盖代数”比被推送的内容更新，
  导出期间的写入就会被误记为已覆盖。自动/手动路径都在调用导出之前抓取。
- **导入类动作不绑定导出代数**：`pulled` / `force_pulled` / `merged_read_progress`
  等动作的基线描述导入后的内容，必须用写入时刻的代数；否则每次成功拉取后都会立刻判脏
  （多跑一次同步）。清单见 `SYNC_IMPORT_BASED_ACTIONS`。
- **生产基线写入只有一个入口** `commitSyncedBaseline({syncBaseline, coveredContentGeneration, reason})`：
  覆盖代数必填，缺省/非法/小于 1 直接抛错。基线写入原语被封装在独立闭包
  `syncBaselineBoundary` 内：它不是模块级标识符，**闭包外引用会直接 ReferenceError**，
  因此别名/间接调用在语法上不可能（这是物理隔离，不是文本约定）。
  测试模式通过 `setSyncBaselineStateForTest` 暴露内部原语。旧基线（无代数）读取时按“缺失”处理。
- **导入原语不在公开门面上，且不可再取**：`s1pCreateCoreBusinessData()` 在隔离闭包内
  创建，门面剥离 `importFromSync` 后冻结；原语通过一次性 `takeImportPayload()` 注入
  `importLocalData`，取用后置空——初始化完成后模块作用域内没有任何路径能再取得它。
- **代数递增是单调且有回读校验的**：`max(已读+1, now)` 让跨毫秒并发不会算出同值，
  写入后回读，被覆盖则继续递增。**注意**：同一毫秒内两个标签页仍可能算出相同的值，
  回读无法区分——这是 GM 缺少原子 CAS 的固有残余，见 `PENDING_INVARIANTS`。
- **导入必须声明来源**：`importFromSync` / `importLocalData` 都要求显式 `origin`
  （`validated_remote_snapshot` / `merged_payload` / `user_json_import`），
  缺省或未知一律抛错。注意：`origin` 目前是**声明式**的（用于显式化意图与拦截缺省），
  不是能力凭证；真正的远端数据校验边界仍是 `applyRemoteSnapshotToLocal` 的 brand 检查。
- **基线绑定被同步内容的代数**：`asSuccessResult` 在写基线前先确定
  `effectiveCoveredContentGeneration`（读取内容快照时抓取），再经
  `commitSyncedBaseline()` 写入。若基线取“写基线那一刻”的代数，同步期间的写入
  会被误记为已覆盖，形成 false-clean。该路径由 `tests/test-sync-baseline-provenance.js`
  真实驱动 `performAutoSync`（PATCH 期间写入）来验证。
- 合并式拉取写入基线后必须调用一次 `bumpLocalContentGeneration()`：
  此时“本地(合并结果) ≠ 基线(云端内容)”是事实，否则收敛推送会被门禁判成干净。
- 旧基线分两种：
  - 只有哈希（更旧）：调度层直接判脏，迁移窗口内不会 false-clean。
  - 有业务指纹但缺代数（中间版本）：调度层回落到**指纹权威**，避免“显示判干净、
    调度保守判脏”的不一致（否则每次触发都会多跑一次同步）。
- **覆盖清理也按代数**：待同步请求登记时记录 `dirtyGeneration`，共享调度登记时记录
  `contentGeneration`；同步完成后的清理用“登记代数 <= 本次覆盖代数”判断是否真正被覆盖，
  时间戳只用于旧记录迁移且一律保守（无法证明被覆盖就保留）。
- **显示层内容判定是三值**：`resolveContentDirtyForDisplay()` 依次尝试
  指纹 → 内容代数 → 显式 `content_truth_unavailable`。只有第三态（内容事实不可得，
  例如来自旧版本的基线）才允许使用“已登记同步事件”的存活兜底；兜底自带新鲜度，
  过期的旧记录不会长期显示待推送。

这些约束由 `tests/check-sync-architectural-invariants.js` 的 INV-1 静态检查锁定
（含“禁止回到时间戳权威”的反向断言），并由 `tests/test-sync-scheduling-authority.js` 覆盖。

#### 双通道方向槽位 (directional)

同步是**双通道**的：一次拉取成功不代表本地没有待推送，反之亦然。投影结果除兼容用的单值 `displayPhase` 外，必须同时携带 `directional: { pull, push }` 两个冻结槽位：

- `pull` / `push` 各自有 `active`、`state`（idle/pending/running/success/failure/conflict）、`source`、`reason`、`operation`、`sources`、`since`；
- 结果槽位来自**已结算的方向**（`lastResolvedOperation`），而不是展示优先级，因此“拉取成功 + 推送待办”可以同时成立；
- 单值 `displayPhase` 只是兼容视图，不允许成为唯一信息源；
- 消费方：导航栏 tooltip/标题在拉取已结算且推送仍活跃时合并表达两者（例如“云端更新已拉取；阅读进度待推送”）；导航栏暴露 `data-sync-pull` / `data-sync-push`；诊断快照新增“同步方向: 拉取=… | 推送=…”一行。

这些约束由 `tests/check-sync-architectural-invariants.js` 的 INV-2 静态检查
（含“必须被消费者读取”的断言）与 `tests/test-auto-sync-indicator-linkage.js`
的双向槽位用例共同覆盖。**静态检查是绊线而非语义证明**：它能拦住结构消失/文本改动，
拦不住 `if (false)` 短路或别名绕过；无法被文本契约覆盖的残余风险记录在该文件的
`PENDING_INVARIANTS` 中。

#### 投影状态解析顺序
`readSyncIndicatorStateProjection({ surface })` 会把持久化状态、运行时锁、pending 队列和视觉会话合成为指定 surface 的最终状态。Navbar 与 Title 共用以下优先级 implementation；`navbar` 保留外来后台锁与本地 pending 的反馈差异，`title` 额外应用 Live Runner 与 push-only 结果资格。

1. **真实运行态优先**
   - 慢速前台 metadata probe 达到可见阈值后显示 `Running(probe)`。
   - 真实同步锁仍有效时显示 `Running`，方向来自当前锁或已明确的 `operation`。
   - 前台 follow-up safe sync promise 未完成时显示 `Running(sync)`，直到真正决策出 `push` / `pull`。
   - 持久化 `running` 状态未达到 `AUTO_SYNC_INDICATOR_RUNNING_MIN_VISIBLE_MS`（当前 650ms）或写入仍在进行时，会继续显示 running，避免刚开始就硬切走。
2. **可见 pending**
   - 后台 shared debounce、后台 retry、pending auto-sync request 显示为 `Pending(push)`，并按来源归纳为“阅读进度 / 清理结果 / 本地变更待推送”。
   - 前台 metadata-only probe 或跨上下文通知发现云端 `updated_at` 变新、但完整同步尚未完成裁决时，显示中性的 `Pending(sync)`；若已进入明确的 changed/equal probe retry reason，则解析为 `Pending(probe)`，文案为“云端有变化，等待本地状态稳定后复查”。这表示可能有云端更新待处理，必须保留，但视觉上不提前表达为拉取。
   - 前台 follow-up 已确认需要拉取但暂时重试时，显示 `Pending(pull)`，优先级高于本地 push pending，避免远端更新被本地队列盖住。
   - 前台 follow-up 如果已经记录不可重试的 `blocked + soft`，会保持 durable pending 作为事实记录但停止自动恢复，并回到 `Idle`；日志保留请求 ID、远端版本、阻断原因与最近尝试时间，等本地变更或新远端版本到来后再清除/重建。
   - 云端 `updated_at` 与本地已同步版本相同的 `remote_probe_equal_ambiguous:*` 只安排内部二次校验，不再单独点亮导航栏 pending；只有刚刚同标签页完成自动推送且仍在视觉归并窗口内时，才合并显示为 `Pending(probe)` 收尾态“推送完成，正在确认云端状态”。
3. **结果态 TTL**
   - 网络合并完成后，调用 `finishAutoSyncIndicatorCycle(token, phase)` 或 `setAutoSyncIndicatorResolvedPhase(phase)` 写入 `Success / Failure / Conflict`。
   - `Success` 显示打勾；`Failure / Conflict` 显示减号。
   - `hash_equal` / `no_change` 这类等值二次校验结果直接回到 `Idle`，不显示成功勾，也不会写入标题栏的 `[同步成功]` 提示。
   - 导航栏 TTL：Success 2.4s / Failure 9s / Conflict 12s。标题同步状态有独立的分钟级 TTL，不要混用。
4. **视觉会话层**
   - `applyAutoSyncIndicatorDisplaySession()` 负责把内部步骤合成用户语义：本地 push session、远端 pull session、cloud probe session、manual session、blocked session。
   - 刚完成的自动推送会记录 `lastAutoSyncIndicatorDisplaySession`（30s 归并窗口、900ms 最短收尾、5s 最长收尾）。如果随后出现等值二次校验，会被合并成 push settling，并用放大镜显示云端确认态，而不是显示内部 verification pending 或继续沿用待推送箭头。
   - 如果 settling 期间又出现新的本地 dirty / shared debounce，立即续到 `Pending(push)`，文案按本地来源重新计算。
   - 过期的 push session 不再影响后续前台 probe；等值二次校验静默执行，导航栏保持 `Idle`。

实现注意：

- 快速完成的 metadata-only probe 不应点亮 indicator；慢 probe 只显示放大镜，不提前表达为拉取。
- `remote_probe_equal_ambiguous:*` 只是“版本时间相同后的保守二次确认”，不是远端更新命中；除刚完成本标签页自动推送后的 push settling 收尾外，导航栏和标题状态都应静默，不要显示为 pending、拉取或成功。push settling 收尾若显示在导航栏，也必须是放大镜确认态，不是待推送箭头。
- Navbar 与 Title Owner 必须通过 `s1pSyncSystem.readState({ surface })` 读取状态；façade 内部再委托 Sync Indicator State Projection，不得由页面调用者拼接 Pending Dirty、Sync Lock、Result Phase 或 TTL。`readSyncIndicatorStateProjection()` 与 `projectSyncIndicatorState()` 都是内部 implementation，不作为页面调用者或生产 singleton test hook。
- 自动同步结果调用者必须通过 `s1pSyncResultPhasePolicy.handle()` 消费 Result Phase，不得各自重新判断 success / failure / conflict / skipped。`s1pCreateSyncResultPhasePolicy()` 只用于构造生产 module 和注入边界 adapter 的场景测试；刷新文案、冲突弹窗内容与实际 timer/reload 仍由各来源 adapter 负责。
- 系统级测试优先通过 `s1pSyncSystem` 验证本地变化、生命周期、同步 intent 和状态读取；不要重新暴露生产 `pendingDirtyScheduler`、`s1pSyncLifecycleAdapter`、`readSyncIndicatorStateProjection()` 或 foreground/startup consumer singleton 作为全局 test hook。内部 module constructor 的专用场景测试可以保留。
- `surface: "title"` 必须静默纯 `cloud_probe_session` 的 `Running(probe)` 和明确的远端拉取状态；metadata-only probe 仅用于检查云端版本，不应让后台标签标题显示 `[同步中.]`，云端拉取也不应占用标题提示。
- Title 投影不得仅凭 `displaySource: background_push` 推断为本地推送。若原始 `operation` 是 `pull` / `probe`，或原始 source 与 display source 不一致导致显示态被默认成 background push，投影必须静默；这个保护只属于 `title` surface，不改变 Navbar 投影或实际同步状态。
- Title `Running Phase` 必须绑定 Live Runner：`surface: "title"` 下，只有当前标签页仍持有有效 background sync lock / global background lock 时，投影才保留 running 并写出 `displayLiveRunnerOwnerId`。其它标签页即使看到新鲜锁，也必须回到 idle，避免 ghost running。
- 标题 Title Owner 选择在 `Running Phase` 下必须优先 Live Runner：presence 记录里的 `syncOwnerId` 用于匹配 `displayLiveRunnerOwnerId`。普通“最近活动 tab”规则只适用于 Result Phase。
- Result Phase（success / failure / conflict）可以跨标签页 handoff：旧 Title Owner 关闭、presence 失效或 owner lease 失效时，剩余后台 S1 标签页可以显式刷新/取得 Title Owner lease 并继续显示结果 TTL。这个 handoff 不得用于 Running Phase。
- stale running 不得回退旧结果：如果最新 Sync Indicator State 是 running，但标题层无法验证 Live Runner，且 `lastResolvedTimestamp < state.timestamp`，标题保持 idle，等待 resolved-state writer（如 `finishAutoSyncIndicatorCycle()` / `setAutoSyncIndicatorResolvedPhase()`）写入新的 Result Phase。
- 前台 retry pending 的运行时 `source` 必须从 `remote_probe_*:<triggerSource>` 原因中还原，不能统一写成 `foreground_resume`；否则 `displayOperation` 会被来源不一致保护丢弃，退回中性默认态并丢失 probe 语义。
- 前台 retry pending 的 `foreground_probe_verification_retry` / `foreground_probe_changed_retry` 必须解析成 `operation: probe` 的显示态；它们分别代表云端确认或等待复查，不应该复用中性三点，也不应该回退成 push/pull 箭头。
- 只有真正进入 follow-up safe sync、后台自动同步、手动同步锁，或达到可见阈值的 probe，才切换到 `running`。
- 当前实现已经为不同来源保留 `source` 字段，后续扩展时优先沿用现有来源枚举，而不是新增自由文本。
- 推送/拉取方向图标的 `Pending` 与 `Running` 共用同一组三箭头 SVG：`Pending` 仅显示前两枚箭头并整体 `scale(1.25)`，两枚箭头直接对齐 `Running` 队列接手相位；`Running` 启动三箭头队列并整体 `scale(1.18)`。`pending -> running` 过渡只做缩放和第三枚接入，不要让已有箭头先向同步方向的反方向拉开。方向图标本体不要用半透明弱化，颜色需与 `#s1p-nav-sync-btn` 的 `var(--s1p-t)` 保持一致。调试面板的固定转场必须覆盖 push / pull 两个 pending 方向。
- 常规远端拉取链路是 `Probe(放大镜)` → `Running(pull)`；`Pending(pull)` 只用于已确认云端有变化、但本地状态或锁暂时挡住 follow-up 拉取的等待态。`Probe` 切到推送/拉取 running 时使用专门的无旋转、无横向位移转场，不复用默认 enter/probe-exit 的摇摆动画。
- `setSanitizedIconHtml()` 的 SVG 白名单允许 `path.class`，因为 push/pull 队列动画依赖 `.s1p-sync-flow-arrow`；新增图标 class 时仍需走白名单，不要绕过 sanitizer。

```mermaid
%%{init: {
  "theme": "base",
  "themeVariables": {
    "primaryColor": "#f8fbff",
    "primaryTextColor": "#1f2a44",
    "primaryBorderColor": "#9db4d6",
    "lineColor": "#5f7da8",
    "actorBkg": "#eef4ff",
    "actorBorder": "#8ea9cf",
    "actorTextColor": "#1f2a44",
    "noteBkgColor": "#f6f9ff",
    "noteBorderColor": "#b6c7e3",
    "noteTextColor": "#2d4265"
  },
  "sequence": {
    "diagramMarginX": 24,
    "actorMargin": 36,
    "messageMargin": 16
  }
}}%%
sequenceDiagram
    autonumber
    participant U as 用户操作
    participant I as 导航栏指示器
    participant D as 防抖队列
    participant S as 同步引擎
    participant G as GitHub Gist API

    Note over I: Idle（单点）
    U->>D: 本地数据变更
    D->>I: Pending（三箭头结构的前两枚，对齐 Running 队列相位）
    D->>S: 防抖结束，提交同步任务
    S->>I: Running（箭头队列流动）
    S->>G: 拉取/合并/按需推送

    opt 前台 metadata probe
        S->>I: 160ms 后显示放大镜
        I->>I: 已显示则至少保留 560ms
        S->>I: 版本时间相同的内部复查默认静默
        opt 刚完成同标签页自动推送
            S->>I: 合并为 push settling（推送完成，确认云端状态）
        end
    end

    alt 同步成功
        G-->>S: 200 OK
        S->>I: Success（打勾）
    else 二次确认无变化
        G-->>S: hash_equal / no_change
        S->>I: Idle（不显示成功）
    else 请求失败
        G-->>S: 4xx/5xx 或超时
        S->>I: Failure（减号）
    else 检测到冲突
        G-->>S: 需人工决策
        S->>I: Conflict（减号）
    end

    Note over I: 导航栏 TTL 冷却（Success 2.4s / Failure 9s / Conflict 12s）
    opt 冷却期出现新变更
        U->>D: 触发新变更
        D->>I: 立即切回 Pending
    end

    I->>I: TTL 到期 + visibility/focus 重绘
    Note over I: 回到 Idle
```

## 7. 改动约定（避免回归）

### 7.1 设置写入

- 读：`getSettings()`
- 写：`getSettingsForWrite()` + `saveSettings()`
- 不要直接改缓存对象引用

### 7.2 核心数据写入

- 必须通过 `save*` 系列函数
- 让时间戳、缓存、同步触发逻辑统一走标准路径

### 7.3 DOM 安全

- 用户数据默认走 `textContent`
- 需要 HTML 时必须走 `sanitizeHtmlFragment`
- 链接写入前走 `getSafeUrlAttributeValue`

### 7.4 监听器与弹窗生命周期

- 复用 `rebindTabClickHandler`，避免重复绑定
- 行内菜单/弹窗关闭时调用对应 `destroy`/`dismiss`

## 8. 测试清单（手工）

### 8.1 页面覆盖

- 帖子列表页
- 帖子详情页
- 个人空间/资料页
- 提醒/评分/引用场景

### 8.2 功能覆盖

- 帖子/用户/楼层屏蔽全链路
- 用户标记增删改 + 导入导出
- 收藏展开/搜索/取消收藏
- 阅读进度记录、跳转、清理（自动/手动）
- 图片查看器（缩放、拖拽、长按、切图、关闭恢复焦点）
- 图片查看器外部调用只通过冻结的 `s1pImageViewer` 接口：`readState()` 返回 `open` / `closing` / `closed` 投影，设置变化调用 `refreshDefaultTransform()`，设置 shell 关闭调用 `closeImmediately()`；不得读取或修改内部 lifecycle flags
- 弹窗/浮层表面：设置面板、确认框、Token 配置、日期选择器、用户标记编辑器、帖子/楼层/用户屏蔽即时确认、标签菜单、文档型帮助浮层、普通短 tooltip、Toast、右侧浮动控制
- 浅色 / 深色 / S1 NUX 三套主题下的设置面板滚动条、图片查看器和浮层可读性
- 纯文本链接自动转换与新标签行为
- 自动签到（正常/失败退避）

### 8.3 同步覆盖

- 远程空仓初始化
- 本地较新 / 云端较新 / 冲突三种分支
- 启动同步遇到仅阅读进度本地较新时应自动合并，不弹全局未同步更改；设置、屏蔽、收藏等核心数据本地较新时仍应暂停等待手动同步
- 冲突后手动解决
- 自动合并阅读进度
- 弱网重试、锁竞争、跨标签并发
- 同步诊断显示与复制
- `node tests/test-core-business-data-module.js` 覆盖七类业务数据、legacy 迁移、同步投影、存储修复与跨标签 adapter seam
- `node tests/test-image-viewer-interface.js` 覆盖图片查看器状态投影与语义动作，不依赖内部可变状态

## 9. 发布清单

1. 在源码处同步更新版本号：`src/main/header.txt`（`@version` 与 `@require` 固定版本段）、`src/ui-lib/header.txt`（`@version`）、`src/main/index.js`（`SCRIPT_VERSION` 与 `SCRIPT_RELEASE_DATE`）以及 `package.json`（`version`）
2. 更新欢迎弹窗文案 `showFirstTimeWelcomeIfNeeded`（`src/main/index.js`）并运行 `npm run build && npm run build:check` 重新生成 `S1Plus.js` 与 `S1Plus-UI.lib.js`
3. 更新 `CHANGELOG.md`
4. 运行全量测试与发布校验（`node scripts/build-release-source.js && node scripts/check-release-artifact.js`）
5. 更新 `README.md` 与本开发文档（若行为变更）
6. 推送 `library-release` 分支自动发布 `S1Plus-UI.lib.js` 到 Greasy Fork Library（`scripts/publish-release-lib.sh --version X.Y.Z` 会自动等待新版本、把返回的固定版本 URL 写回 `src/main/header.txt` 并重建），再通过 `scripts/publish-release-source.sh --version X.Y.Z` 推送 `release` 分支发布主脚本

## 10. 常见坑位

- Stage1st 页面结构变动会导致选择器失效
- 锁与同步流程是高敏区，改动前后要重点测并发与冲突
- 设置跨标签刷新要验证“打开中的设置面板”是否正确收敛
- 阅读进度导入/切换开关时，注意观察器是否正确重建/释放
- 阅读进度候选保存链路为“可见最大楼层 → 最近一次可见楼层 → 主楼兜底（1 楼）”，调整逻辑时必须保持该优先级
- 楼层解析不能只依赖纯数字文案；需要兼容“楼主”等文本场景并验证仅主楼帖子

## 11. 设置面板动画机制（整合调试报告）

本节整合了原 `设置面板动画调试报告.md`，并按当前 `v6.10.0 + 当前分支未发布改动` 的代码口径更新。

### 11.1 动画通道总览

| 场景 | 关键实现 | 默认时长 | 是否动画 |
|---|---|---|---|
| Tab 内容切换（内容本体） | `.s1p-tab-content` 使用 `display: none/block` | N/A | ❌ |
| Tab 切换高度过渡 | `tab click` 中对 `.s1p-modal > .s1p-modal-content > .s1p-modal-body` 做 JS 高度过渡（持续像素锁 + 自动对齐） | `0.35s` | ✅ |
| Tab 滑块 | `.s1p-tab-slider` 的 `width/transform` 过渡（JS 驱动） | `0.35s`（`reduced-motion` 下 `0s`） | ✅ |
| 通用折叠区 | `.s1p-collapsible-content` `grid-template-rows: 0fr ↔ 1fr` + `padding-top` | `0.4s` | ✅ |
| 已屏蔽楼层分组 | `.s1p-thread-posts.s1p-collapsible-content` 同样走 `grid-template-rows` | `0.4s` | ✅ |
| 功能总开关展开 | `modal change` 事件中对 `.s1p-modal-body` 做 JS 高度过渡（FLIP 变体） | `0.35s` | ✅ |
| 功能内容区本体 | `.s1p-feature-content` 明确 `transition: none`（调试保留） | 禁用 | ⚠️（依赖父容器高度动画） |
| 帖内引用/提醒折叠 | `.s1p-quote-wrapper` / `.s1p-notification-wrapper` `max-height` 过渡 | `0.35s` | ✅ |

### 11.2 关键实现说明

1. Tab 的“内容区”不做过渡动画  
当前是 `display` 切换，浏览器无法对 `display` 过渡。

2. 总开关展开/收起与 Tab 切换共用同一套高度动画  
代码路径通过 `animateSettingsModalBodyHeight(...)` 统一触发（`change` 与 `tab click`）：

```javascript
animateSettingsModalBodyHeight(modalBody, () => {
  contentWrapper.classList.toggle("expanded", isChecked);
});
```

3. 高度动画采用“持续像素锁 + 自动对齐”  
动画收尾不立即切回 `height:auto`，以避免尾段抖动；当激活 tab 内容真实变化时，由 `ResizeObserver` 触发一次补偿对齐动画。为避免切换 tab 时“初始回调”引发二次弹动，会忽略首轮/次轮观察回调。

4. `.s1p-feature-content` 自身动画目前被禁用  
这是当前代码中的显式状态（`transition: none`），用于避免与父容器高度动画叠加导致节奏混乱。

5. Tab 切换复用同一套父容器高度过渡
Tab 内容本体仍为 `display` 切换；视觉过渡来自 `.s1p-modal-body` 的高度动画，能根据不同 tab 内容高度平滑收敛。

6. 设置面板的 tabs、滚动视口与内容底色分层
设置面板 tab bar 是 `.s1p-modal-content.s1p-glass-panel` 的直接子元素，留在外层磨砂玻璃层；`.s1p-modal-body` 负责滚动视口、圆角裁切、滚动条样式、高度动画和固定内容底色，透明度通过 `--s1p-settings-body-surface-bg` 控制（浅色约 `color-mix(... 94%, transparent)`，深色约 `color-mix(... 98%, transparent)`）；`.s1p-tab-panels` 保持透明且不承担圆角背景。不要把 tabs 放回 `.s1p-modal-body`；也不要把内容底色放回 `.s1p-tab-panels`，否则滚动期间 scrollbar gutter 容易露出直角；列表行仍不应各自承担外层圆角。

7. 滚动条与圆角裁切
设置面板滚动视口使用 `overflow: hidden auto`、透明滚动条轨道与内缩圆角滑块，避免滚动条沟槽破坏实底圆角。`scrollbar-gutter` 只使用 `stable`，不要恢复成 `stable both-edges`，否则左右两侧会出现直角沟槽。

### 11.3 与 S1 NUX 的动画冲突

`S1 NUX.css` 中存在全局规则：

- 文件：`S1 NUX.css`
- 关键选择器：`*:not(.v-binder-follower-content), *::before, *::after`
- 关键属性：`transition-duration: .15s`，且包含 `height/max-height/transform/padding/margin` 等

这会改写 S1 Plus 动画元素的计算样式，导致你看到的时长被统一压到 `0.15s`。

### 11.4 调试建议

1. 先临时禁用 S1 NUX，再调 S1 Plus 动画参数。  
2. 在 DevTools 看 `Computed` 的 `transition`，确认生效来源。  
3. 必要时提高 S1 Plus 规则优先级（更具体选择器或 `!important`）。  
4. 若要恢复 `.s1p-feature-content` 自身动画，要同时回归测试：
- 总开关展开/收起是否出现双重动画
- 面板高度是否抖动
- 窄屏（`max-width: 909px`）下是否出现布局跳变

### 11.5 近期重构与问题对照（2026-03）

| 问题 | 现象 | 最终方案 | 关键点 |
|---|---|---|---|
| P1：高度锁死 | 动画后若内容再变化，面板高度可能不跟随 | 保持“持续像素锁”，并在激活 tab 内容变化时由 `ResizeObserver` 触发补偿动画 | 不在收尾立刻 `height:auto`；采用 `scheduleModalBodyHeightReconcile` |
| P2：样式作用域过宽 | 通用 `.s1p-modal-body` 过渡可能影响其他弹窗 | 将高度过渡样式收敛到 `.s1p-modal > .s1p-modal-content > .s1p-modal-body` | 避免 token 配置等弹窗被误影响 |
| P3：缺少 reduced-motion 兜底 | 减少动态效果偏好下仍有动画 | CSS + JS 双层接入 `prefers-reduced-motion` | tab 滑块与高度过渡都可降到无动画 |
| P4：节奏不统一 | tab 滑块与高度过渡时长不一致，观感不同步 | 将 tab 滑块统一为 `0.35s`（与高度动画对齐） | `reduced-motion` 下滑块时长为 `0s` |
| 回归：尾段“弹一下” | 切 tab 后偶发额外一次补动画 | 仅观察 active tab + 切换时忽略首轮/次轮观察回调 | `updateObservedModalBodyTabContent` + `modalBodyObserverIgnoreCallbacks` |
| 兼容性：滚动条宽度跳变 | 不支持 `scrollbar-gutter` 的浏览器可能抖动 | 加 `@supports not (scrollbar-gutter: stable)` 兜底 | 降级为 `overflow-y: scroll` 固定滚动条占位 |
| P2 补强：重列表渲染压力 | 大数据下切 tab / 搜索输入时卡顿 | 对重列表引入分页 + 懒刷新策略 | 已覆盖：用户标记、屏蔽用户、手动屏蔽帖子、已屏蔽楼层分组、回复收藏 |
| P2 补强：收藏搜索中文输入 | 搜索框输入中文被中断 | 在收藏搜索输入上接入 `compositionstart/compositionend`，组合输入阶段跳过重渲染 | 同时保留防抖，组合结束后再统一刷新 |
| 代码简化：清理死代码 | 设置面板事件链路里保留了历史 helper | 移除不再被调用的 `renderEmptyState` / `removeListItem` | 仅做结构清理，不改变现有交互与动画行为 |

> 维护约定：设置面板高度动画如需再调整，优先修改 `animateSettingsModalBodyHeight`、`scheduleModalBodyHeightReconcile`、`updateObservedModalBodyTabContent` 三处，避免在点击/变更事件中散落重复逻辑。

补充约定（收藏搜索链路）：优先复用 `clearSettingsModalBookmarkSearchTimer`、`getSettingsModalBookmarkSearchKeywords`、`filterSettingsModalBookmarkItemsByKeywords`，避免在 `renderBookmarksTab` 内重复拼接同类逻辑。

### 11.6 长期结构化重构方案（提案）

> 状态：未实施（架构提案）。目标是在保持当前交互体验的前提下，进一步降低高度测量误差与回归风险。

#### S1 主方案

结构重构：Tab 全挂载 + 容器 `grid/stack` 切换。  
不再依赖 `display: none/block` 作为主切换手段，改为统一内容容器结构，让高度来自同一布局流。  
优点：从根上减少测量误差。  
代价：改动面最大，回归成本最高。

#### 配套问题与对策（围绕 S1）

| 编号 | 问题 | 对策 |
|---|---|---|
| P2 | 性能坑 | 只保活 `active + 邻近预热 tab`，其余采用 `content-visibility: hidden` 或懒渲染；重列表优先虚拟化或分页；高度动画收敛到单帧 reconcile。 |
| P3 | 可访问性坑 | 非激活面板加 `inert` + `aria-hidden="true"`；激活面板移除 `inert` 并做焦点回位；Tab 组件对齐 WAI-ARIA（`role="tablist/tab/tabpanel"`、`aria-selected`、`aria-controls`）。 |
| P4 | 事件与状态坑 | 采用“单次绑定 + 事件委托”，避免切 tab 重复绑定；渲染函数保持幂等；脏状态统一归档到状态层，不与 DOM 生命周期耦合。 |
| P5 | 高度兜底坑 | 主策略为结构化布局减少测量；兜底仅对 active panel 使用 `ResizeObserver` reconcile；异步批量更新合并到一次 `requestAnimationFrame`。 |
| P6 | 主题冲突坑（NUX） | 动画样式挂在更高特异性容器（如 `.s1p-modal > .s1p-modal-content`）；仅对高度过渡等核心属性按需 `!important`；检测 NUX 时启用隔离类覆盖其全局 `transition-duration`。 |

> 说明：该提案不是“6 个并列方案”，而是 “1 个主方案（S1）+ 5 个配套问题与对策（P2~P6）”。
