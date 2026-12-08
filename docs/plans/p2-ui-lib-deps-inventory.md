# P2 UI Library（`S1Plus-UI.lib.js`）依赖清单与收敛契约

- **生成方式**：由 `node scripts/scan-ui-lib-deps.js --write-doc --strict` 自动扫描 `S1Plus.js` 生成，可随时重跑校验（`--json` 顶层键为 `range / budget / counts / uiTestHooks / uiExports / mutableDeps / grouped / ungroupedDeps`，属内部诊断格式，无跨版本稳定性承诺）。
- **搬迁范围**：仅搬迁 `// --- UI 创建 ---` 至 `// --- [新增] 悬浮控件管理器 ---` 之前（`L44621–L58826`，共 **14,206 行**）。
- **明确排除**：**不搬迁 UI Showcase 渲染器与全局调试控制台**，避免将 12 个日志可变绑定（`logBuffer` 等）和测钩 `#9` 拖入跨文件边界。

---

## 1. 字符预算与合规核对（Rails 字符口径）

| 产物 | 字符数 | 字节数 | 距 2,097,152 字符上限余量 |
| --- | ---: | ---: | ---: |
| 当前 `S1Plus.js` | 2,185,761 | 2,269,201 | **超出 88,609 字符** |
| 拆出后主脚本 `S1Plus.js`（估算） | **1,662,440** | — | **余 434,712 字符（20.7%）** |
| 拆出后 `S1Plus-UI.lib.js`（裸代码） | **523,321** | 543,676 | **余 1,573,831 字符（75.0%）** |

---

## 2. 三件必须先就位的硬护栏（缺一不可动代码）

1. **测试 Harness 按 `@require` 顺序拼接求值**：改造 `tests/s1plus-test-helpers.js`，将 `S1Plus-UI.lib.js` 与 `S1Plus.js` 按 `@require` 顺序拼接为单个 `vm` 脚本执行（复现 Tampermonkey / Violentmonkey ≥ 2.21 共享顶层词法作用域语义），并在两份源码中正确展开内联测试钩子（本区块内含 **3** 处：`#10` @ L53375、`#11` @ L57241、`#12` @ L58532）。
2. **顶层声明零交集静态断言**：在 `scripts/check-release-artifact.js` 中静态解析主脚本与 Library 的顶层 `const`/`let`/`class`/`function` 声明名，断言交集为空（防止 Tampermonkey 共享作用域抛出 `SyntaxError` 导致整份脚本加载失败）。
3. **真机 Tampermonkey 冒烟脚本**：在真实 Tampermonkey 环境中加载主脚本 + `S1Plus-UI.lib.js`，断言工厂函数存在且设置弹窗、管理面板、同步设置与对话框均可正常打开。

---

## 3. 依赖面统计总览

- 块外顶层声明被 UI 块引用总计：**306** 个
  - `UPPER_SNAKE` 常量：**94** 个
  - 函数 / helper：**146** 个
  - 对象 / 值常量：**47** 个
  - 可变 `let` 绑定（必须经 getter/setter 访问器封装）：**19** 个
  - 未归类依赖：**0** 个
- UI 块需向主脚本暴露的出口（Exports）：**36** 个

## 4. 需特别封装的可变 `let` 绑定（共 19 个）

这些块外 `let` 绑定不能按值拷贝传入 `deps`，**统一采用显式 `getXxx / setXxx` 闭包访问器**挂在对应分组下（禁止混用 `deps.state.x` 风格），示例：

```js
deps.themeAndNux.getIsS1NuxEnabled(); // 读取 isS1NuxEnabled
deps.coreData.getDynamicallyHiddenThreads(); // 读取 dynamicallyHiddenThreads
deps.syncLocksAndScheduler.setSyncDirtyDuringSync(true); // 写入（仅对块内实际写入的绑定提供 setter）
```

| 标识符 | 定义行 | 归属分组 |
| --- | ---: | --- |
| `defaultManualSyncIntentCoordinator` | L3700 | `syncIndicatorAndManual` |
| `dynamicallyHiddenThreads` | L6108 | `coreData` |
| `forceSyncInFlight` | L3665 | `syncTransport` |
| `isAutoSignInFlight` | L3725 | `runtimeAndDiagnostics` |
| `isInitialSyncInProgress` | L3659 | `syncLocksAndScheduler` |
| `isS1NuxEnabled` | L4925 | `themeAndNux` |
| `manualSyncInFlightPromise` | L3664 | `syncTransport` |
| `manualSyncIntentBoundaryDeferred` | L3704 | `syncTransport` |
| `manualSyncIntentBoundaryHandler` | L3701 | `syncTransport` |
| `manualSyncPriorityGateEvaluator` | L3702 | `syncTransport` |
| `pendingReadProgressDataForRefresh` | L4741 | `coreData` |
| `readProgressListRefreshTimer` | L4740 | `runtimeAndDiagnostics` |
| `readProgressSyncDebounceDueAt` | L17837 | `syncLocksAndScheduler` |
| `readProgressSyncDebounceReason` | L17838 | `syncLocksAndScheduler` |
| `s1pAutoSignRetryTimer` | L3726 | `runtimeAndDiagnostics` |
| `s1pVerboseUntil` | L149 | `runtimeAndDiagnostics` |
| `settingsModalCrossTabSyncController` | L37965 | `syncTransport` |
| `settingsModalEscKeydownHandler` | L3728 | `tooltipsAndModals` |
| `syncExecutionSettlementDepth` | L3703 | `syncLocksAndScheduler` |

## 5. UI Library 出口清单（Exports，共 36 个，按块外引用次数降序）

`createS1pUiModule(deps)` 需向主脚本返回以下被块外引用的标识符（高频跨界热路径应优先纳入真机冒烟）：

| 标识符 | 块外引用次数 | 类型 | 当前定义行 |
| --- | ---: | --- | ---: |
| `showMessage` | 65 | `const_fn` | L44708 |
| `getCurrentThreadId` | 24 | `const_fn` | L53381 |
| `createAdvancedConfirmationModal` | 20 | `const_value` | L54553 |
| `s1pReadingProgressSession` | 13 | `const_fn` | L56227 |
| `handleManualSync` | 3 | `const_value` | L53416 |
| `scheduleProgressJumpButtonsRefresh` | 3 | `const_fn` | L55909 |
| `updateReadIndicatorUI` | 3 | `const_fn` | L55995 |
| `createConfirmationModal` | 2 | `const_value` | L44801 |
| `createInputModal` | 2 | `const_value` | L46031 |
| `syncS1pRangeInputProgress` | 2 | `const_fn` | L46670 |
| `createDatePicker` | 2 | `const_fn` | L46701 |
| `openTokenExpiryConfigModal` | 2 | `const_fn` | L46935 |
| `createManagementModal` | 2 | `const_fn` | L47104 |
| `getGlobalToastRoot` | 1 | `const_fn` | L44627 |
| `getDefaultManualSyncIntentCoordinator` | 1 | `const_fn` | L46005 |
| `POPUP_SCOPE_POST_TOOLBAR` | 1 | `const_upper` | L46305 |
| `removeProgressJumpButtons` | 1 | `const_fn` | L46586 |
| `removeBlockButtonsFromThreads` | 1 | `const_fn` | L46590 |
| `normalizeManualSyncPreferredDirection` | 1 | `const_fn` | L53400 |
| `addBlockButtonsToThreadRows` | 1 | `const_fn` | L54719 |
| `addBlockButtonsToThreads` | 1 | `const_fn` | L54900 |
| `initializeTaggingPopover` | 1 | `const_fn` | L54910 |
| `initializeGenericDisplayPopover` | 1 | `const_fn` | L55165 |
| `isThreadListPage` | 1 | `const_fn` | L55720 |
| `initializeReadProgressCrossTabRefresh` | 1 | `const_fn` | L55940 |
| `addProgressJumpButtons` | 1 | `const_fn` | L55953 |
| `addProgressJumpButtonsForRows` | 1 | `const_fn` | L55975 |
| `refreshAllAuthiActions` | 1 | `const_fn` | L57284 |
| `addActionsToSinglePost` | 1 | `const_fn` | L57598 |
| `addActionsToPostFooter` | 1 | `const_fn` | L57937 |
| `scheduleProfileHeaderBlockButtonRefresh` | 1 | `const_fn` | L57992 |
| `addBlockButtonToUserProfileHeader` | 1 | `const_fn` | L58002 |
| `handleNuxRecommendation` | 1 | `const_fn` | L58103 |
| `autoSign` | 1 | `function` | L58308 |
| `floatingControlsInteractionCleanupMap` | 1 | `const_obj` | L58536 |
| `createCustomFloatingControls` | 1 | `const_fn` | L58702 |

## 6. 收敛后的 `deps` 分组契约（共 12 组，≤ 12 组）

### `deps.imageViewer` — imageViewer（图片查看器 Facade 与图片预览限制常量/规范化）（17 项）

- **函数（2）**：`normalizeS1pImageViewerDefaultZoomScalePercent`, `normalizeS1pImageViewerWheelMode`
- **常量（15）**：`IMAGE_PREVIEW_DEFAULT_HEIGHT`, `IMAGE_PREVIEW_DEFAULT_WIDTH`, `IMAGE_PREVIEW_LIMIT_MAX`, `IMAGE_PREVIEW_LIMIT_MIN`, `S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT`, `S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT`, `S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL`, `S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM`, `S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT`

### `deps.settings` — settings（设置读写、语义与规范化）（38 项）

- **函数（18）**：`applyNuxSettingsScrollbarThemeFix`, `buildSettingsModalSearchHighlightRegex`, `buildSettingsSecondaryModalClassName`, `clearSettingsModalEscKeydownHandler`, `filterSettingsModalBlockedPostThreadGroups`, `filterSettingsModalBlockedUserIds`, `filterSettingsModalBookmarkItemsByKeywords`, `filterSettingsModalManualThreadIds`, `filterSettingsModalTagItems`, `getSettings`, `getSettingsForWrite`, `getSettingsModalSearchKeywords`, `hasSyncedSettingsChanged`, `highlightSettingsModalSearchMatches`, `isSettingsSecondaryGlassContext`, `normalizeBoundedIntegerValue`, `normalizeCustomNavLinks`, `setNestedValue`
- **常量（14）**：`LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG`, `LINK_OPEN_MODE_HELP_TOOLTIP_TEXT`, `LINK_OPEN_MODE_TOOLTIP_TEMPLATE`, `LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID`, `NARROW_SCREEN_MAX_WIDTH_PX`, `OPEN_IN_NEW_TAB_CONTROL_CONFIGS`, `S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS`, `S1P_SETTINGS_SECONDARY_GLASS_CLASS`, `S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS`, `SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID`, `SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG`, `SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT`, `SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE`, `SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID`
- **对象/值（6）**：`applySettingsRuntimeEffectsForPaths`, `collectChangedSettingPaths`, `defaultSettings`, `getS1pTokenExpiryDaysLeft`, `s1pSettingsSemantics`, `saveSettings`

### `deps.coreData` — coreData（核心业务数据 Facade、屏蔽/标签/收藏/标题规则/阅读进度）（58 项）

- **可变绑定（需访问器，2）**：`dynamicallyHiddenThreads`, `pendingReadProgressDataForRefresh`
- **函数（38）**：`blockPost`, `blockThread`, `blockUser`, `buildBookmarkContentPreview`, `deleteThreadReadProgress`, `extractUidFromProfileHref`, `extractUidFromSpaceUrl`, `getBlockedPosts`, `getBlockedThreads`, `getBlockedUsers`, `getBookmarkedReplies`, `getReadProgress`, `getTitleFilterRules`, `getUserTags`, `hideBlockedPosts`, `hideBlockedThreads`, `hideBlockedUserNotifications`, `hideBlockedUserQuotes`, `hideBlockedUserRatings`, `hideBlockedUsersPosts`, `hideThreadsByTitleKeyword`, `isLocalDataEmpty`, `normalizeNumericId`, `normalizeReadProgressSaveReason`, `normalizeUsernameInput`, `recordReadProgressDebugEvent`, `resolveBookmarkContentFields`, `resolveUidByUsername`, `saveBlockedThreads`, `saveBlockedUsers`, `saveBookmarkedReplies`, `saveReadProgress`, `saveTitleFilterRules`, `saveUserTags`, `unblockPost`, `unblockThread`, `unblockThreadsByUser`, `unblockUser`
- **常量（11）**：`BOOKMARK_PANEL_PREVIEW_MAX_LENGTH`, `NATIVE_BLACKLIST_VIEW_URL`, `READ_INDICATOR_CONTENT_GAP_PX`, `READ_INDICATOR_RIGHT_SAFE_GAP_PX`, `READ_PROGRESS_CONFIRM_VISIBLE_MS`, `READ_PROGRESS_DELETE_REVEAL_DELAY_MS`, `READ_PROGRESS_INTERACTION_CONFIRM_KEYS`, `READ_PROGRESS_LIST_REFRESH_DEBOUNCE_MS`, `READ_PROGRESS_PARSE_DEBUG`, `READ_PROGRESS_PERSIST_DEBOUNCE_LAN_MS`, `READ_PROGRESS_PERSIST_DEBOUNCE_MS`
- **对象/值（7）**：`buildMergedReadProgressPayload`, `buildReadProgressProvenance`, `buildUserBlockConfirmText`, `consumeBackgroundOpenThreadHint`, `s1pReadProgressObserverStats`, `shouldAdvanceThreadProgress`, `showUserBlockResultMessage`

### `deps.syncLocksAndScheduler` — syncLocksAndScheduler（同步锁、防抖调度、清理与运行态门禁）（34 项）

- **可变绑定（需访问器，4）**：`isInitialSyncInProgress`, `readProgressSyncDebounceDueAt`, `readProgressSyncDebounceReason`, `syncExecutionSettlementDepth`
- **函数（15）**：`acquireManualSyncLock`, `clearAutoSyncConflictPause`, `clearForegroundFollowUpSoftBlock`, `clearPendingAutoSyncRequest`, `clearPendingCleanupInfo`, `getActiveAutoSyncConflictPause`, `getLocalContentGeneration`, `getPendingCleanupInfo`, `getPendingForegroundRemoteSyncRequest`, `isManualSyncActionBusy`, `recoverPendingAutoSyncIfNeeded`, `refreshAutoSyncIndicatorAfterManualLockRelease`, `releaseManualSyncLock`, `startManualSyncLockHeartbeat`, `stopManualSyncLockHeartbeat`
- **常量（7）**：`BACKGROUND_SYNC_LOCK_KEY`, `FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY`, `GLOBAL_SYNC_LOCK_KEY`, `MANUAL_SYNC_LOCK_KEY`, `STARTUP_SYNC_LOCK_KEY`, `SYNC_LOCK_LOST_CODE`, `SYNC_LOCK_MODE_MANUAL`
- **对象/值（8）**：`assertSyncLockOwned`, `getActiveSyncLockSnapshot`, `getCleanupNoticeDescriptor`, `hasAnyActiveSyncLock`, `isSyncLockOwned`, `s1pObserveSyncLocks`, `s1pReadSyncLockEvidence`, `settlePendingForegroundRemoteSyncRequestIfCovered`

### `deps.syncIndicatorAndManual` — syncIndicatorAndManual（同步指示器、标题状态、手动/强制同步与导入导出）（25 项）

- **可变绑定（需访问器，1）**：`defaultManualSyncIntentCoordinator`
- **函数（8）**：`applyAutoPullRefreshPolicy`, `exportLocalData`, `getAutoSyncIndicatorOperationFromSyncAction`, `handleForcePull`, `handleForcePush`, `importLocalData`, `normalizeManualSyncIntent`, `setAutoSyncIndicatorResolvedPhase`
- **常量（11）**：`AUTO_SYNC_INDICATOR_OPERATION_PULL`, `AUTO_SYNC_INDICATOR_OPERATION_PUSH`, `AUTO_SYNC_INDICATOR_PHASE_CONFLICT`, `AUTO_SYNC_INDICATOR_PHASE_FAILURE`, `AUTO_SYNC_INDICATOR_PHASE_IDLE`, `AUTO_SYNC_INDICATOR_PHASE_SUCCESS`, `AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC`, `LOCAL_IMPORT_ORIGIN_USER_JSON`, `MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION`, `MANUAL_SYNC_INTENT_PHASE_QUEUED`, `MANUAL_SYNC_INTENT_STALE_MS`
- **对象/值（5）**：`createAutoPullRefreshMessages`, `exportLocalDataObject`, `getManualSyncRootCauseDescriptor`, `refreshAutoSyncIndicatorRuntimeDisplay`, `setAutoSyncIndicatorPendingState`

### `deps.syncTransport` — syncTransport（同步门面、Gist/LAN 传输、基线与远端探测）（55 项）

- **可变绑定（需访问器，6）**：`forceSyncInFlight`, `manualSyncInFlightPromise`, `manualSyncIntentBoundaryDeferred`, `manualSyncIntentBoundaryHandler`, `manualSyncPriorityGateEvaluator`, `settingsModalCrossTabSyncController`
- **函数（28）**：`clearAutoSyncRuntimeQueue`, `clearLocalAutoSyncSchedulingForManualOverride`, `clearRemoteProbeState`, `fetchRemoteData`, `getCleanupSyncMessageBundle`, `getLocalSyncDeviceId`, `getSyncBaselineState`, `getSyncDiagnostics`, `gmRequestWithTimeout`, `isLanSyncTransportActive`, `mergeSyncDiagnosticsContext`, `migrateAndValidateRemoteData`, `normalizeS1pSyncTokenExpiryDate`, `normalizeSyncDiagnosticText`, `pushRemoteData`, `recordSyncAttempt`, `recordSyncConflict`, `recordSyncFailure`, `recordSyncSuccess`, `recordSyncTraceEvent`, `resetAutoSyncFailureState`, `s1pFetchGistMirrorStatus`, `s1pLanStartWaitLoop`, `s1pLanStopWaitLoop`, `s1pRunGistMirrorOnHub`, `s1pSaveGistMirrorConfig`, `saveSyncDiagnostics`, `updateLastSyncTimeDisplay`
- **常量（10）**：`REMOTE_SYNC_AUTH_REJECTED_CODE`, `REMOTE_SYNC_REQUEST_TIMEOUT_MS`, `REMOTE_VERSION_CONFLICT_CODE`, `SYNC_BASELINE_STATE_KEY`, `SYNC_PREEMPT_SCOPE_ALL`, `SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY`, `SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD`, `SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE`, `SYNC_RUNTIME_SESSION_ID`, `SYNC_TRIGGER_SOURCE_MANUAL_SYNC`
- **对象/值（11）**：`applyRemoteSnapshotToLocal`, `buildImportedSyncBaselineState`, `buildSyncBaselineStateForDataPair`, `buildSyncNoticeHtml`, `commitSyncedBaseline`, `decideSyncActionByVersion`, `emitSyncCompletionLog`, `evaluateCleanupSyncShortcut`, `recordSuccessfulRemoteWriteIfNeeded`, `registerSyncLifecycleLocalMutationFinalizer`, `s1pSyncSystem`

### `deps.themeAndNux` — themeAndNux（NUX 主题权威、深色对比度与样式状态）（4 项）

- **可变绑定（需访问器，1）**：`isS1NuxEnabled`
- **函数（3）**：`applyNuxSegmentedContrastFix`, `applyNuxTransitionIsolationFix`, `applyNuxVineTabToneFix`

### `deps.tooltipsAndModals` — tooltipsAndModals（悬浮提示、玻璃层壳体与 Esc 焦点辅助）（29 项）

- **可变绑定（需访问器，1）**：`settingsModalEscKeydownHandler`
- **函数（9）**：`buildFirstLevelGlassClassName`, `buildModalCloseButtonHtml`, `buildS1pFullscreenModalClassName`, `buildS1pModalSurfaceClassName`, `createReadingProgressDetailModal`, `createS1pModalBackdropClickGuard`, `sanitizeAdvancedModalHtml`, `setCustomTooltip`, `unbindEscCloseForStyledModal`
- **常量（11）**：`DEFAULT_TOOLBAR_TOOLTIP_DELAY_MS`, `GENERIC_TOOLTIP_ANCHOR_HEALTHCHECK_MS`, `GENERIC_TOOLTIP_GAP_PX`, `GENERIC_TOOLTIP_KIND_COMPACT`, `GENERIC_TOOLTIP_KIND_DOC`, `GENERIC_TOOLTIP_KIND_OVERFLOW`, `GENERIC_TOOLTIP_POSITION_SIDE`, `GENERIC_TOOLTIP_TARGET_SELECTOR`, `GENERIC_TOOLTIP_TEMPLATE_WIDTH_CACHE_LIMIT`, `GENERIC_TOOLTIP_VIEWPORT_PADDING_PX`, `S1P_DIALOG_CONTENT_CLASS`
- **对象/值（8）**：`bindEscCloseForStyledModal`, `buildS1pDialogContentClassName`, `closeS1pLayeredModalWithSequence`, `closeS1pModalSurface`, `mountS1pModalSurface`, `resolveS1pModalSurfaceContext`, `runS1pLayeredModalOpenSequence`, `setTemplateTooltip`

### `deps.iconsAndTemplates` — iconsAndTemplates（静态图标、SVG 与 UI 模板资源）（12 项）

- **函数（1）**：`getS1pUiTemplate`
- **常量（11）**：`S1P_STATIC_ICONS`, `SVG_ICON_CHECK`, `SVG_ICON_EXTERNAL_LINK`, `SVG_ICON_EYE`, `SVG_ICON_EYE_SLASH`, `SVG_ICON_GRID`, `SVG_ICON_HELP_CIRCLE`, `SVG_ICON_KEBAB`, `SVG_ICON_SEARCH`, `SVG_ICON_X_CIRCLE`, `TOOLBAR_ICONS`

### `deps.domAndSanitize` — domAndSanitize（HTML/URL/记录清洗、转义与 DOM 辅助）（14 项）

- **函数（14）**：`collectNodesByScope`, `escapeAttr`, `escapeHTML`, `getPostTableById`, `getS1pLayoutViewportHeight`, `getS1pLayoutViewportWidth`, `hasComparableValueChanged`, `highlightTextInNode`, `isObjectRecord`, `isS1pReducedMotionPreferred`, `normalizeScopeRoots`, `sanitizeRecordObject`, `sanitizeSubtitleHtml`, `setSanitizedIconHtml`

### `deps.pageEffects` — pageEffects（页面增强投影、导航栏、帖子/列表刷新效果）（8 项）

- **函数（6）**：`applyGlobalLinkBehavior`, `applyImageSizeLimits`, `applyInterfaceCustomizations`, `applyUserThreadBlocklist`, `initializeNavbar`, `refreshDocumentTitle`
- **对象/值（2）**：`restoreManagedVisibilityAfterDataImport`, `s1pPageEnhancementProjection`

### `deps.runtimeAndDiagnostics` — runtimeAndDiagnostics（脚本元信息、运行态标志与日志/诊断面板入口）（12 项）

- **可变绑定（需访问器，4）**：`isAutoSignInFlight`, `readProgressListRefreshTimer`, `s1pAutoSignRetryTimer`, `s1pVerboseUntil`
- **函数（4）**：`s1pNewDiagnosticOperation`, `s1pRecordDiagnosticEvent`, `shortHashForLog`, `toggleDebugUnifiedPanel`
- **常量（4）**：`S1P_DEBUG_ENTRY_QUICK_ACCESS`, `SCRIPT_RELEASE_DATE`, `SCRIPT_VERSION`, `VERSION_HOVER_REVEAL_MS`
