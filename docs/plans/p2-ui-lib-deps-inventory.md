# P2 UI Library（`S1Plus-UI.lib.js`）依赖清单与收敛契约

- **生成方式**：由 `node scripts/scan-ui-lib-deps.js --write-doc` 自动扫描 `S1Plus.js` 生成，可随时重跑校验。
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

1. **测试 Harness 按 `@require` 顺序拼接求值**：改造 `tests/s1plus-test-helpers.js`，将 `S1Plus-UI.lib.js` 与 `S1Plus.js` 按 `@require` 顺序拼接为单个 `vm` 脚本执行（复现 Tampermonkey / Violentmonkey ≥ 2.21 共享顶层词法作用域语义），并在两份源码中正确展开内联测试钩子（本区块内含 **${counts.uiTestHooksCount}** 处：`#10` @ L53375、`#11` @ L57241、`#12` @ L58532）。
2. **顶层声明零交集静态断言**：在 `scripts/check-release-artifact.js` 中静态解析主脚本与 Library 的顶层 `const`/`let`/`class`/`function` 声明名，断言交集为空（防止 Tampermonkey 共享作用域抛出 `SyntaxError` 导致整份脚本加载失败）。
3. **真机 Tampermonkey 冒烟脚本**：在真实 Tampermonkey 环境中加载主脚本 + `S1Plus-UI.lib.js`，断言工厂函数存在且设置弹窗、管理面板、同步设置与对话框均可正常打开。

---

## 3. 依赖面统计总览

- 块外顶层声明被 UI 块引用总计：**306** 个
  - `UPPER_SNAKE` 常量：**94** 个
  - 函数 / helper：**146** 个
  - 对象 / 值常量：**47** 个
  - 可变 `let` 绑定（必须经 getter/setter 或状态容器封装）：**19** 个
  - 未归类依赖：**0** 个
- UI 块需向主脚本暴露的出口（Exports）：**36** 个

## 4. 需特别封装的可变 `let` 绑定（共 19 个）

这些块外 `let` 绑定不能按值拷贝传入 `deps`，必须通过所属 Facade 或显式 `get/set` 访问器暴露：

| 标识符 | 定义行 | 归属分组 |
| --- | ---: | --- |
| `defaultManualSyncIntentCoordinator` | L3700 | `syncSystem` |
| `dynamicallyHiddenThreads` | L6108 | `coreData` |
| `forceSyncInFlight` | L3665 | `syncSystem` |
| `isAutoSignInFlight` | L3725 | `runtimeAndMeta` |
| `isInitialSyncInProgress` | L3659 | `syncSystem` |
| `isS1NuxEnabled` | L4925 | `themeAndNux` |
| `manualSyncInFlightPromise` | L3664 | `syncSystem` |
| `manualSyncIntentBoundaryDeferred` | L3704 | `syncSystem` |
| `manualSyncIntentBoundaryHandler` | L3701 | `syncSystem` |
| `manualSyncPriorityGateEvaluator` | L3702 | `syncSystem` |
| `pendingReadProgressDataForRefresh` | L4741 | `coreData` |
| `readProgressListRefreshTimer` | L4740 | `runtimeAndMeta` |
| `readProgressSyncDebounceDueAt` | L17837 | `syncSystem` |
| `readProgressSyncDebounceReason` | L17838 | `syncSystem` |
| `s1pAutoSignRetryTimer` | L3726 | `runtimeAndMeta` |
| `s1pVerboseUntil` | L149 | `diagnostics` |
| `settingsModalCrossTabSyncController` | L37965 | `syncSystem` |
| `settingsModalEscKeydownHandler` | L3728 | `tooltipsAndModals` |
| `syncExecutionSettlementDepth` | L3703 | `syncSystem` |

## 5. UI Library 出口清单（Exports，共 36 个）

`createS1pUiModule(deps)` 需向主脚本返回以下被块外引用的标识符：

| 标识符 | 类型 | 当前定义行 |
| --- | --- | ---: |
| `getGlobalToastRoot` | `const_fn` | L44627 |
| `showMessage` | `const_fn` | L44708 |
| `createConfirmationModal` | `const_value` | L44801 |
| `getDefaultManualSyncIntentCoordinator` | `const_fn` | L46005 |
| `createInputModal` | `const_value` | L46031 |
| `POPUP_SCOPE_POST_TOOLBAR` | `const_upper` | L46305 |
| `removeProgressJumpButtons` | `const_fn` | L46586 |
| `removeBlockButtonsFromThreads` | `const_fn` | L46590 |
| `syncS1pRangeInputProgress` | `const_fn` | L46670 |
| `createDatePicker` | `const_fn` | L46701 |
| `openTokenExpiryConfigModal` | `const_fn` | L46935 |
| `createManagementModal` | `const_fn` | L47104 |
| `getCurrentThreadId` | `const_fn` | L53381 |
| `normalizeManualSyncPreferredDirection` | `const_fn` | L53400 |
| `handleManualSync` | `const_value` | L53416 |
| `createAdvancedConfirmationModal` | `const_value` | L54553 |
| `addBlockButtonsToThreadRows` | `const_fn` | L54719 |
| `addBlockButtonsToThreads` | `const_fn` | L54900 |
| `initializeTaggingPopover` | `const_fn` | L54910 |
| `initializeGenericDisplayPopover` | `const_fn` | L55165 |
| `isThreadListPage` | `const_fn` | L55720 |
| `scheduleProgressJumpButtonsRefresh` | `const_fn` | L55909 |
| `initializeReadProgressCrossTabRefresh` | `const_fn` | L55940 |
| `addProgressJumpButtons` | `const_fn` | L55953 |
| `addProgressJumpButtonsForRows` | `const_fn` | L55975 |
| `updateReadIndicatorUI` | `const_fn` | L55995 |
| `s1pReadingProgressSession` | `const_fn` | L56227 |
| `refreshAllAuthiActions` | `const_fn` | L57284 |
| `addActionsToSinglePost` | `const_fn` | L57598 |
| `addActionsToPostFooter` | `const_fn` | L57937 |
| `scheduleProfileHeaderBlockButtonRefresh` | `const_fn` | L57992 |
| `addBlockButtonToUserProfileHeader` | `const_fn` | L58002 |
| `handleNuxRecommendation` | `const_fn` | L58103 |
| `autoSign` | `function` | L58308 |
| `floatingControlsInteractionCleanupMap` | `const_obj` | L58536 |
| `createCustomFloatingControls` | `const_fn` | L58702 |

## 6. 收敛后的 `deps` 分组契约（共 10 组，≤ 12 组）

### `deps.settings` — settings（设置读写、语义与规范化）（55 项）

- **函数（20）**：`applyNuxSettingsScrollbarThemeFix`, `buildSettingsModalSearchHighlightRegex`, `buildSettingsSecondaryModalClassName`, `clearSettingsModalEscKeydownHandler`, `filterSettingsModalBlockedPostThreadGroups`, `filterSettingsModalBlockedUserIds`, `filterSettingsModalBookmarkItemsByKeywords`, `filterSettingsModalManualThreadIds`, `filterSettingsModalTagItems`, `getSettings`, `getSettingsForWrite`, `getSettingsModalSearchKeywords`, `hasSyncedSettingsChanged`, `highlightSettingsModalSearchMatches`, `isSettingsSecondaryGlassContext`, `normalizeBoundedIntegerValue`, `normalizeCustomNavLinks`, `normalizeS1pImageViewerDefaultZoomScalePercent`, `normalizeS1pImageViewerWheelMode`, `setNestedValue`
- **常量（29）**：`IMAGE_PREVIEW_DEFAULT_HEIGHT`, `IMAGE_PREVIEW_DEFAULT_WIDTH`, `IMAGE_PREVIEW_LIMIT_MAX`, `IMAGE_PREVIEW_LIMIT_MIN`, `LINK_OPEN_MODE_HELP_TOOLTIP_CONFIG`, `LINK_OPEN_MODE_HELP_TOOLTIP_TEXT`, `LINK_OPEN_MODE_TOOLTIP_TEMPLATE`, `LINK_OPEN_MODE_TOOLTIP_TEMPLATE_ID`, `NARROW_SCREEN_MAX_WIDTH_PX`, `OPEN_IN_NEW_TAB_CONTROL_CONFIGS`, `S1P_FIRST_LEVEL_GLASS_SETTINGS_PRESET_CLASS`, `S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_DEFAULT_PERCENT`, `S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MAX_PERCENT`, `S1P_IMAGE_VIEWER_DEFAULT_ZOOM_SCALE_MIN_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_MODE_SCROLL`, `S1P_IMAGE_VIEWER_WHEEL_MODE_ZOOM`, `S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_DEFAULT_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MAX_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_SCROLL_STEP_MIN_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_DEFAULT_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MAX_PERCENT`, `S1P_IMAGE_VIEWER_WHEEL_ZOOM_STEP_MIN_PERCENT`, `S1P_SETTINGS_SECONDARY_GLASS_CLASS`, `S1P_SETTINGS_SECONDARY_MODAL_DETACHED_CLASS`, `SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID`, `SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_CONFIG`, `SYNC_AUTO_CHECK_MODE_HELP_TOOLTIP_TEXT`, `SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE`, `SYNC_AUTO_CHECK_MODE_TOOLTIP_TEMPLATE_ID`
- **对象/值（6）**：`applySettingsRuntimeEffectsForPaths`, `collectChangedSettingPaths`, `defaultSettings`, `getS1pTokenExpiryDaysLeft`, `s1pSettingsSemantics`, `saveSettings`

### `deps.coreData` — coreData（核心业务数据 Facade、屏蔽/标签/收藏/标题规则/阅读进度）（58 项）

- **可变绑定（需访问器，2）**：`dynamicallyHiddenThreads`, `pendingReadProgressDataForRefresh`
- **函数（38）**：`blockPost`, `blockThread`, `blockUser`, `buildBookmarkContentPreview`, `deleteThreadReadProgress`, `extractUidFromProfileHref`, `extractUidFromSpaceUrl`, `getBlockedPosts`, `getBlockedThreads`, `getBlockedUsers`, `getBookmarkedReplies`, `getReadProgress`, `getTitleFilterRules`, `getUserTags`, `hideBlockedPosts`, `hideBlockedThreads`, `hideBlockedUserNotifications`, `hideBlockedUserQuotes`, `hideBlockedUserRatings`, `hideBlockedUsersPosts`, `hideThreadsByTitleKeyword`, `isLocalDataEmpty`, `normalizeNumericId`, `normalizeReadProgressSaveReason`, `normalizeUsernameInput`, `recordReadProgressDebugEvent`, `resolveBookmarkContentFields`, `resolveUidByUsername`, `saveBlockedThreads`, `saveBlockedUsers`, `saveBookmarkedReplies`, `saveReadProgress`, `saveTitleFilterRules`, `saveUserTags`, `unblockPost`, `unblockThread`, `unblockThreadsByUser`, `unblockUser`
- **常量（11）**：`BOOKMARK_PANEL_PREVIEW_MAX_LENGTH`, `NATIVE_BLACKLIST_VIEW_URL`, `READ_INDICATOR_CONTENT_GAP_PX`, `READ_INDICATOR_RIGHT_SAFE_GAP_PX`, `READ_PROGRESS_CONFIRM_VISIBLE_MS`, `READ_PROGRESS_DELETE_REVEAL_DELAY_MS`, `READ_PROGRESS_INTERACTION_CONFIRM_KEYS`, `READ_PROGRESS_LIST_REFRESH_DEBOUNCE_MS`, `READ_PROGRESS_PARSE_DEBUG`, `READ_PROGRESS_PERSIST_DEBOUNCE_LAN_MS`, `READ_PROGRESS_PERSIST_DEBOUNCE_MS`
- **对象/值（7）**：`buildMergedReadProgressPayload`, `buildReadProgressProvenance`, `buildUserBlockConfirmText`, `consumeBackgroundOpenThreadHint`, `s1pReadProgressObserverStats`, `shouldAdvanceThreadProgress`, `showUserBlockResultMessage`

### `deps.syncSystem` — syncSystem（同步门面、远端/LAN 传输、导入导出与手动同步）（114 项）

- **可变绑定（需访问器，11）**：`defaultManualSyncIntentCoordinator`, `forceSyncInFlight`, `isInitialSyncInProgress`, `manualSyncInFlightPromise`, `manualSyncIntentBoundaryDeferred`, `manualSyncIntentBoundaryHandler`, `manualSyncPriorityGateEvaluator`, `readProgressSyncDebounceDueAt`, `readProgressSyncDebounceReason`, `settingsModalCrossTabSyncController`, `syncExecutionSettlementDepth`
- **函数（51）**：`acquireManualSyncLock`, `applyAutoPullRefreshPolicy`, `clearAutoSyncConflictPause`, `clearAutoSyncRuntimeQueue`, `clearForegroundFollowUpSoftBlock`, `clearLocalAutoSyncSchedulingForManualOverride`, `clearPendingAutoSyncRequest`, `clearPendingCleanupInfo`, `clearRemoteProbeState`, `exportLocalData`, `fetchRemoteData`, `getActiveAutoSyncConflictPause`, `getAutoSyncIndicatorOperationFromSyncAction`, `getCleanupSyncMessageBundle`, `getLocalContentGeneration`, `getLocalSyncDeviceId`, `getPendingCleanupInfo`, `getPendingForegroundRemoteSyncRequest`, `getSyncBaselineState`, `getSyncDiagnostics`, `gmRequestWithTimeout`, `handleForcePull`, `handleForcePush`, `importLocalData`, `isLanSyncTransportActive`, `isManualSyncActionBusy`, `mergeSyncDiagnosticsContext`, `migrateAndValidateRemoteData`, `normalizeManualSyncIntent`, `normalizeS1pSyncTokenExpiryDate`, `normalizeSyncDiagnosticText`, `pushRemoteData`, `recordSyncAttempt`, `recordSyncConflict`, `recordSyncFailure`, `recordSyncSuccess`, `recordSyncTraceEvent`, `recoverPendingAutoSyncIfNeeded`, `refreshAutoSyncIndicatorAfterManualLockRelease`, `releaseManualSyncLock`, `resetAutoSyncFailureState`, `s1pFetchGistMirrorStatus`, `s1pLanStartWaitLoop`, `s1pLanStopWaitLoop`, `s1pRunGistMirrorOnHub`, `s1pSaveGistMirrorConfig`, `saveSyncDiagnostics`, `setAutoSyncIndicatorResolvedPhase`, `startManualSyncLockHeartbeat`, `stopManualSyncLockHeartbeat`, `updateLastSyncTimeDisplay`
- **常量（28）**：`AUTO_SYNC_INDICATOR_OPERATION_PULL`, `AUTO_SYNC_INDICATOR_OPERATION_PUSH`, `AUTO_SYNC_INDICATOR_PHASE_CONFLICT`, `AUTO_SYNC_INDICATOR_PHASE_FAILURE`, `AUTO_SYNC_INDICATOR_PHASE_IDLE`, `AUTO_SYNC_INDICATOR_PHASE_SUCCESS`, `AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC`, `BACKGROUND_SYNC_LOCK_KEY`, `FOREGROUND_FOLLOWUP_SYNC_LOCK_KEY`, `GLOBAL_SYNC_LOCK_KEY`, `LOCAL_IMPORT_ORIGIN_USER_JSON`, `MANUAL_SYNC_INTENT_PHASE_AWAITING_CONFIRMATION`, `MANUAL_SYNC_INTENT_PHASE_QUEUED`, `MANUAL_SYNC_INTENT_STALE_MS`, `MANUAL_SYNC_LOCK_KEY`, `REMOTE_SYNC_AUTH_REJECTED_CODE`, `REMOTE_SYNC_REQUEST_TIMEOUT_MS`, `REMOTE_VERSION_CONFLICT_CODE`, `STARTUP_SYNC_LOCK_KEY`, `SYNC_BASELINE_STATE_KEY`, `SYNC_LOCK_LOST_CODE`, `SYNC_LOCK_MODE_MANUAL`, `SYNC_PREEMPT_SCOPE_ALL`, `SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY`, `SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD`, `SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE`, `SYNC_RUNTIME_SESSION_ID`, `SYNC_TRIGGER_SOURCE_MANUAL_SYNC`
- **对象/值（24）**：`applyRemoteSnapshotToLocal`, `assertSyncLockOwned`, `buildImportedSyncBaselineState`, `buildSyncBaselineStateForDataPair`, `buildSyncNoticeHtml`, `commitSyncedBaseline`, `createAutoPullRefreshMessages`, `decideSyncActionByVersion`, `emitSyncCompletionLog`, `evaluateCleanupSyncShortcut`, `exportLocalDataObject`, `getActiveSyncLockSnapshot`, `getCleanupNoticeDescriptor`, `getManualSyncRootCauseDescriptor`, `hasAnyActiveSyncLock`, `isSyncLockOwned`, `recordSuccessfulRemoteWriteIfNeeded`, `refreshAutoSyncIndicatorRuntimeDisplay`, `registerSyncLifecycleLocalMutationFinalizer`, `s1pObserveSyncLocks`, `s1pReadSyncLockEvidence`, `s1pSyncSystem`, `setAutoSyncIndicatorPendingState`, `settlePendingForegroundRemoteSyncRequestIfCovered`

### `deps.diagnostics` — diagnostics（日志采集、结构化诊断与导出合并）（6 项）

- **可变绑定（需访问器，1）**：`s1pVerboseUntil`
- **函数（4）**：`s1pNewDiagnosticOperation`, `s1pRecordDiagnosticEvent`, `shortHashForLog`, `toggleDebugUnifiedPanel`
- **常量（1）**：`VERSION_HOVER_REVEAL_MS`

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

### `deps.runtimeAndMeta` — runtimeAndMeta（脚本元信息、测试模式与运行态标志）（6 项）

- **可变绑定（需访问器，3）**：`isAutoSignInFlight`, `readProgressListRefreshTimer`, `s1pAutoSignRetryTimer`
- **常量（3）**：`S1P_DEBUG_ENTRY_QUICK_ACCESS`, `SCRIPT_RELEASE_DATE`, `SCRIPT_VERSION`
