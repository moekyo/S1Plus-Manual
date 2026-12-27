export const createUiManualSyncModule = ({
  AUTO_SYNC_INDICATOR_OPERATION_PULL,
  AUTO_SYNC_INDICATOR_OPERATION_PUSH,
  AUTO_SYNC_INDICATOR_PHASE_CONFLICT,
  AUTO_SYNC_INDICATOR_PHASE_FAILURE,
  AUTO_SYNC_INDICATOR_PHASE_SUCCESS,
  AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
  IS_S1P_TEST_MODE,
  REMOTE_VERSION_CONFLICT_CODE,
  SVG_ICON_KEBAB,
  SYNC_LOCK_LOST_CODE,
  SYNC_LOCK_MODE_MANUAL,
  SYNC_PREEMPT_SCOPE_ALL,
  SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY,
  SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
  SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
  SYNC_RUNTIME_SESSION_ID,
  SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
  TOOLBAR_ICONS,
  acquireManualSyncLock,
  applyAutoPullRefreshPolicy,
  applyRemoteSnapshotToLocal,
  assertSyncLockOwned,
  blockThread,
  blockUser,
  buildConfirmationMarkup,
  buildImportedSyncBaselineState,
  buildMergedReadProgressPayload,
  buildS1pDialogContentClassName,
  buildS1pModalSurfaceClassName,
  buildSyncBaselineStateForDataPair,
  buildSyncNoticeHtml,
  clearAutoSyncConflictPause,
  clearAutoSyncRuntimeQueue,
  clearForegroundFollowUpSoftBlock,
  clearLocalAutoSyncSchedulingForManualOverride,
  clearPendingAutoSyncRequest,
  clearPendingCleanupInfo,
  closeS1pModalSurface,
  commitSyncedBaseline,
  createAutoPullRefreshMessages,
  createS1pModalBackdropClickGuard,
  decideSyncActionByVersion,
  dismissExistingConfirmModal,
  emitSyncCompletionLog,
  evaluateCleanupSyncShortcut,
  exportLocalDataObject,
  extractUidFromProfileHref,
  fetchRemoteData,
  getActiveAutoSyncConflictPause,
  getAutoSyncIndicatorOperationFromSyncAction,
  getBlockedUsers,
  getCleanupNoticeDescriptor,
  getCleanupSyncMessageBundle,
  getForceSyncInFlight,
  getIsInitialSyncInProgress,
  getLocalContentGeneration,
  getLocalSyncDeviceId,
  getManualSyncInFlightPromise,
  getManualSyncRootCauseDescriptor,
  getPendingCleanupInfo,
  getPendingForegroundRemoteSyncRequest,
  getS1pLayoutViewportWidth,
  getSettings,
  getSyncBaselineState,
  getSyncDiagnostics,
  isLocalDataEmpty,
  isSyncLockOwned,
  mergeSyncDiagnosticsContext,
  migrateAndValidateRemoteData,
  mountS1pModalSurface,
  normalizeNumericId,
  pushRemoteData,
  recordSuccessfulRemoteWriteIfNeeded,
  recordSyncAttempt,
  recordSyncConflict,
  recordSyncFailure,
  recordSyncSuccess,
  recordSyncTraceEvent,
  refreshAutoSyncIndicatorAfterManualLockRelease,
  releaseManualSyncLock,
  resetAutoSyncFailureState,
  resolveS1pModalSurfaceContext,
  sanitizeAdvancedModalHtml,
  saveSyncDiagnostics,
  setAutoSyncIndicatorResolvedPhase,
  setCustomTooltip,
  setManualSyncInFlightPromise,
  setSanitizedIconHtml,
  settlePendingForegroundRemoteSyncRequestIfCovered,
  shortHashForLog,
  showMessage,
  startManualSyncLockHeartbeat,
  stopManualSyncLockHeartbeat,
  updateLastSyncTimeDisplay,
}) => {
  /**
   * [MODIFIED V4] 创建手动同步时的对比详情HTML (增加阅读进度智能更新提示)
   * @param {object} localDataObj - 本地数据对象
   * @param {object} remoteDataObj - 远程数据对象
   * @param {boolean} isConflict - 是否为冲突状态
   * @param {object|null} pendingCleanupInfo - cleanup provenance 信息
   * @returns {string} - 用于弹窗的HTML字符串
   */
  const createSyncComparisonHtml = (
    localDataObj,
    remoteDataObj,
    isConflict,
    pendingCleanupInfo = null,
    syncDecision = null,
    displayContext = {}
  ) => {
    const lastSyncInfo = GM_getValue("s1p_last_manual_sync_info", null);
    let lastActionHtml = "";
    if (lastSyncInfo && lastSyncInfo.timestamp && lastSyncInfo.action) {
      const actionText = lastSyncInfo.action === "push" ? "推送" : "拉取";
      const formattedTime = new Date(lastSyncInfo.timestamp).toLocaleString(
        "zh-CN",
        { hour12: false }
      );
      lastActionHtml = `<div class="s1p-sync-last-action">这台电脑上次手动操作：${formattedTime} 已<strong>${actionText}</strong>数据</div>`;
    }

    const conflictPauseState =
      displayContext && typeof displayContext === "object"
        ? displayContext.conflictPauseState || null
        : null;
    const currentThreadId =
      displayContext && typeof displayContext === "object"
        ? displayContext.currentThreadId || ""
        : "";
    const rootCauseNoticeHtml = buildSyncNoticeHtml(
      getManualSyncRootCauseDescriptor({
        syncDecision,
        conflictPauseState,
      })
    );
    const cleanupNoticeHtml = buildSyncNoticeHtml(
      getCleanupNoticeDescriptor(pendingCleanupInfo, {
        currentThreadId,
      })
    );

    const localNewer =
      syncDecision && typeof syncDecision === "object"
        ? syncDecision.localNewer === true
        : false;
    let title = "";
    if (isConflict) {
      title = `<h2 class="s1p-sync-conflict-title">检测到同步冲突！</h2><p>无法安全自动判定新旧，请仔细选择要保留的版本。</p>`;
    } else if (localNewer) {
      title = `<h2>本地数据较新</h2><p>建议选择“推送”以更新云端备份。</p>`;
    } else {
      title = `<h2>云端备份较新</h2><p>建议选择“拉取”以更新本地数据。</p>`;
    }

    const formatTime = (ts) =>
      new Date(ts || 0).toLocaleString("zh-CN", { hour12: false });
    const localTime = formatTime(localDataObj.lastUpdated);
    const remoteTime = formatTime(remoteDataObj.lastUpdated);
    const newerBadge = '<span class="s1p-newer-badge">（较新）</span>';

    const categories = [
      { label: "屏蔽用户", key: "users" },
      { label: "屏蔽帖子", key: "threads" },
      { label: "用户标记", key: "user_tags" },
      { label: "回复收藏", key: "bookmarked_replies" },
      { label: "标题规则", key: "title_filter_rules" },
      { label: "阅读进度", key: "read_progress" },
    ];

    const sortAndStringify = (obj) => {
      // 一个简化的确定性序列化，用于对比
      if (!obj || typeof obj !== "object") return JSON.stringify(obj);
      return JSON.stringify(
        Object.keys(obj)
          .sort()
          .reduce((result, key) => {
            result[key] = obj[key];
            return result;
          }, Object.create(null))
      );
    };

    const tableRows = categories
      .map((cat) => {
        const localData = localDataObj.data[cat.key] || {};
        const remoteData = remoteDataObj.data[cat.key] || {};
        const localCount = Object.keys(localData).length;
        const remoteCount = Object.keys(remoteData).length;

        let localBadge = "";
        let remoteBadge = "";

        // [核心升级] 仅对“阅读进度”进行智能更新检查
        if (
          cat.key === "read_progress" &&
          localCount === remoteCount &&
          localCount > 0
        ) {
          const localContentStr = sortAndStringify(localData);
          const remoteContentStr = sortAndStringify(remoteData);

          if (localContentStr !== remoteContentStr) {
            // 内容不一致，根据整体时间戳判断哪边是更新的
            const updateBadge =
              '<span class="s1p-progress-update-badge">（内容更新）</span>';
            if (localNewer) {
              localBadge = updateBadge;
            } else {
              remoteBadge = updateBadge;
            }
          }
        }

        return `
            <div class="s1p-sync-comparison-row">
                <div class="s1p-sync-comparison-label">${cat.label}</div>
                <div class="s1p-sync-comparison-value">${localCount} ${localBadge}</div>
                <div class="s1p-sync-comparison-value">${remoteCount} ${remoteBadge}</div>
            </div>
        `;
      })
      .join("");

    return `
        ${title}
        ${rootCauseNoticeHtml}
        ${cleanupNoticeHtml}
        ${lastActionHtml}
        <div class="s1p-sync-comparison-table">
            <div class="s1p-sync-comparison-row s1p-sync-comparison-header">
                <div>数据项</div>
                <div>本地数量</div>
                <div>云端数量</div>
            </div>
            ${tableRows}
            <div class="s1p-sync-comparison-row">
                <div class="s1p-sync-comparison-label">最后更新</div>
                <div class="s1p-sync-comparison-value">${localTime} ${localNewer && !isConflict ? newerBadge : ""
      }</div>
                <div class="s1p-sync-comparison-value">${remoteTime} ${!localNewer && !isConflict ? newerBadge : ""
      }</div>
            </div>
        </div>
    `;
  };

  /*__S1P_TEST_HOOK_10__*/

  /**
   * [NEW] 获取当前页面的帖子ID
   * @returns {string|null} 帖子ID或null
   */
  const getCurrentThreadId = () => {
    const threadIdMatch = window.location.href.match(/thread-(\d+)-/);
    if (threadIdMatch && threadIdMatch[1]) {
      return threadIdMatch[1];
    }
    const params = new URLSearchParams(window.location.search);
    const tid = params.get("tid") || params.get("ptid");
    if (tid) {
      return tid;
    }
    const tidInput = document.querySelector('input[name="tid"]#tid');
    if (tidInput && tidInput.value) {
      return tidInput.value;
    }
    return null;
  };

  // 导航栏的“拉取 / 推送”只是安全比较流程的方向偏好：方向只决定对比弹窗里
  // 先推荐哪一侧，不会让任何一侧被静默覆盖。
  const normalizeManualSyncPreferredDirection = (value) => {
    const normalized = String(value || "").trim();
    return normalized === AUTO_SYNC_INDICATOR_OPERATION_PUSH ||
      normalized === AUTO_SYNC_INDICATOR_OPERATION_PULL
      ? normalized
      : "";
  };

  // [ARCH-INV-1] 手动同步同样存在“导出快照 → 网络推送（数秒）→ 写基线”的窗口，
  // 期间的内容写入不得被基线误记为已覆盖。导出快照时抓取代数，写基线时绑定。
  let manualCoveredContentGeneration = 0;
  const captureManualCoveredContentGeneration = () => {
    manualCoveredContentGeneration = getLocalContentGeneration();
    return manualCoveredContentGeneration;
  };

  const handleManualSync = async (
    suppressInitialMessage = false,
    isInitialSetup = false,
    options = {}
  ) => {
    const MANUAL_SYNC_LOCK_BUSY_MESSAGE =
      "当前有其他同步任务正在执行，本次手动同步已跳过，请稍后再试。";
    const MANUAL_SYNC_LOCK_LOST_MESSAGE =
      "手动同步锁已失效，本次任务已中止，请重新发起同步。";
    // 首次设置后的首次同步检查走当前实际传输（LAN 开启时走 LAN，立即灌入 Hub）；
    // 用户主动点“手动同步”仍走 Gist，作为备份。
    const manualSyncTransport = isInitialSetup ? "" : "gist";
    const useSettingsSecondaryModal =
      options?.useSettingsSecondaryModal === true;
    const withManualSyncModalOptions = (modalOptions = {}) => ({
      ...(modalOptions || {}),
      ...(useSettingsSecondaryModal ? { useSettingsSecondaryModal: true } : {}),
    });

    if (getManualSyncInFlightPromise()) {
      if (!suppressInitialMessage) {
        showMessage("手动同步正在进行，请稍候...", null);
      }
      emitSyncCompletionLog({
        scope: "manual_sync",
        scopeLabel: "手动同步",
        outcome: "skipped",
        result: { status: "skipped", reason: "manual_sync_busy" },
      });
      return getManualSyncInFlightPromise();
    }
    if (getForceSyncInFlight()) {
      if (!suppressInitialMessage) {
        showMessage("手动同步正在进行，请稍候...", null);
      }
      emitSyncCompletionLog({
        scope: "manual_sync",
        scopeLabel: "手动同步",
        outcome: "skipped",
        result: { status: "skipped", reason: "force_sync_busy" },
      });
      return false;
    }

    if (
      !(await acquireManualSyncLock({
        preemptActiveSync: isInitialSetup,
        preemptScope: isInitialSetup
          ? SYNC_PREEMPT_SCOPE_AUTOMATIC_ONLY
          : SYNC_PREEMPT_SCOPE_ALL,
        operation: "initial_setup_manual_sync",
      }))
    ) {
      showMessage(MANUAL_SYNC_LOCK_BUSY_MESSAGE, false);
      emitSyncCompletionLog({
        scope: "manual_sync",
        scopeLabel: "手动同步",
        outcome: "skipped",
        result: { status: "skipped", reason: "manual_sync_busy" },
      });
      return false;
    }
    const pendingForegroundRemoteSyncAtStart =
      getPendingForegroundRemoteSyncRequest();
    clearLocalAutoSyncSchedulingForManualOverride();
    startManualSyncLockHeartbeat();
    let manualSyncLockHeldByThisRun = true;
    recordSyncTraceEvent("manual_sync_lock_acquired", {
      scope: "manual_sync",
      status: "running",
      message: "手动同步已取得同步锁",
      details: { isInitialSetup },
    });

    const assertManualSyncLockOwned = (stage) => {
      assertSyncLockOwned(SYNC_LOCK_MODE_MANUAL, `manual_sync:${stage}`);
    };
    const runWithManualSyncLockGuard = async (stage, callback) => {
      assertManualSyncLockOwned(`${stage}:before`);
      const result = await callback();
      assertManualSyncLockOwned(`${stage}:after`);
      return result;
    };
    const releaseManualSyncLockForDecision = () => {
      if (!manualSyncLockHeldByThisRun) {
        return;
      }
      stopManualSyncLockHeartbeat();
      releaseManualSyncLock();
      manualSyncLockHeldByThisRun = false;
      recordSyncTraceEvent("manual_sync_lock_released_for_choice", {
        scope: "manual_sync",
        status: "waiting",
        message: "手动同步进入用户选择阶段，已临时释放同步锁",
      });
    };
    const ensureManualSyncLockForDecisionAction = async (stage) => {
      if (manualSyncLockHeldByThisRun && isSyncLockOwned(SYNC_LOCK_MODE_MANUAL)) {
        return true;
      }
      if (manualSyncLockHeldByThisRun) {
        stopManualSyncLockHeartbeat();
        releaseManualSyncLock();
        manualSyncLockHeldByThisRun = false;
      }
      if (!(await acquireManualSyncLock())) {
        showMessage(MANUAL_SYNC_LOCK_BUSY_MESSAGE, false);
        return false;
      }
      startManualSyncLockHeartbeat();
      manualSyncLockHeldByThisRun = true;
      assertManualSyncLockOwned(`${stage}:lock_ready`);
      return true;
    };

    const currentManualSyncPromise = new Promise((resolve) => {
      let manualCompletionLogged = false;
      let manualCompletionResult = null;
      const setManualCompletionResult = (result) => {
        if (result && typeof result === "object" && !Array.isArray(result)) {
          manualCompletionResult = result;
        }
        return manualCompletionResult;
      };
      const getManualCompletionResultForValue = (value) => {
        if (manualCompletionResult) {
          return manualCompletionResult;
        }
        if (value === true) {
          return { status: "success", action: "manual_sync" };
        }
        if (value === false) {
          return { status: "failure", reason: "manual_sync_failed" };
        }
        return { status: "skipped", reason: "manual_sync_cancelled" };
      };
      const resolveManualSync = (value, result = null) => {
        if (result) {
          setManualCompletionResult(result);
        }
        if (!manualCompletionLogged) {
          manualCompletionLogged = true;
          emitSyncCompletionLog({
            scope: "manual_sync",
            scopeLabel: "手动同步",
            outcome: getManualCompletionResultForValue(value).status,
            result: getManualCompletionResultForValue(value),
          });
        }
        resolve(value);
      };
      (async () => {
        const settings = getSettings();
        if (
          !settings.syncRemoteEnabled ||
          !settings.syncRemoteGistId ||
          !settings.syncRemotePat
        ) {
          showMessage("远程同步未启用或配置不完整。", false);
          return resolveManualSync(false, {
            status: "skipped",
            reason: "sync_not_ready",
          });
        }

        let remoteMetaUpdatedAt;
        recordSyncAttempt("manual", "manual_sync");
        recordSyncTraceEvent("manual_sync_start", {
          scope: "manual_sync",
          status: "running",
          message: isInitialSetup ? "初始化手动同步开始" : "手动同步开始",
          details: {
            isInitialSetup,
            suppressInitialMessage,
            triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
          },
        });
        const buildManualSyncDiagnosticsContext = (overrides = {}) => ({
          triggerSource: SYNC_TRIGGER_SOURCE_MANUAL_SYNC,
          localSyncDeviceId: getLocalSyncDeviceId(settings),
          ...overrides,
        });
        // 含导入的动作：拉取/初始恢复/合并回写。它们先推送合并结果、再把同一份
        // 内容导入本地，因此基线必须使用“导入后的代数”。
        const isManualPullOnlyAction = (action = "") =>
          action === "manual_pull" ||
          action === "initial_pull_recover" ||
          action === "smart_merge_pull";

        const noteManualSuccess = (
          action,
          syncBaseline = null,
          diagnosticContext = {}
        ) => {
          setManualCompletionResult({
            status: "success",
            action,
            remoteUpdatedAt: syncBaseline?.remoteUpdatedAt || null,
          });
          clearPendingAutoSyncRequest();
          clearAutoSyncRuntimeQueue();
          clearAutoSyncConflictPause();
          let foregroundPendingSettlement = {
            status: "skipped",
            reason: "missing_sync_baseline",
          };
          if (syncBaseline) {
            // 推送类动作绑定导出时代数；拉取类使用导入后的代数。两者都必须显式提供。
            const manualBaselineGenerationRaw =
              syncBaseline?.localContentGeneration;
            const manualBaselineGeneration = isManualPullOnlyAction(action)
              ? manualBaselineGenerationRaw !== null &&
                manualBaselineGenerationRaw !== undefined &&
                Number.isFinite(Number(manualBaselineGenerationRaw))
                ? Number(manualBaselineGenerationRaw)
                : getLocalContentGeneration()
              : manualCoveredContentGeneration;
            commitSyncedBaseline({
              syncBaseline,
              coveredContentGeneration: manualBaselineGeneration,
              reason: action,
            });
            manualCoveredContentGeneration = 0;
            foregroundPendingSettlement =
              settlePendingForegroundRemoteSyncRequestIfCovered(
                pendingForegroundRemoteSyncAtStart,
                "manual_sync_success"
              );
          }
          // 手动同步成功后，立即覆盖后台指示器的旧失败/冲突态，避免残留样式持续到 TTL 结束。
          setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_SUCCESS, {
            source: AUTO_SYNC_INDICATOR_SOURCE_MANUAL_SYNC,
            reason: action,
            operation: getAutoSyncIndicatorOperationFromSyncAction(action),
          });
          recordSuccessfulRemoteWriteIfNeeded({
            action,
            remoteUpdatedAt: syncBaseline?.remoteUpdatedAt || null,
            contentHash: syncBaseline?.contentHash || "",
            threadId:
              normalizeNumericId(diagnosticContext.threadId) ||
              getCurrentThreadId() ||
              "",
            syncMode: "manual",
            deviceId: getLocalSyncDeviceId(settings),
            sessionId: SYNC_RUNTIME_SESSION_ID,
          });
          resetAutoSyncFailureState();
          recordSyncSuccess(
            action,
            "manual",
            buildManualSyncDiagnosticsContext(diagnosticContext)
          );
          recordSyncTraceEvent("manual_sync_action_success", {
            scope: "manual_sync",
            status: "success",
            message: "手动同步动作成功",
            details: {
              action,
              remoteUpdatedAt: syncBaseline?.remoteUpdatedAt || "",
              contentHash: shortHashForLog(syncBaseline?.contentHash),
              foregroundPendingSettlement:
                foregroundPendingSettlement.status || "",
            },
          });
          updateLastSyncTimeDisplay();
        };
        const noteManualFailure = (message, diagnosticContext = {}) => {
          setManualCompletionResult({
            status: "failure",
            error: message || "未知错误",
          });
          setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_FAILURE);
          recordSyncFailure(
            message,
            "manual",
            buildManualSyncDiagnosticsContext(diagnosticContext)
          );
          recordSyncTraceEvent("manual_sync_action_failure", {
            scope: "manual_sync",
            status: "failure",
            message: "手动同步动作失败",
            details: { error: message || "未知错误" },
            level: "error",
          });
          updateLastSyncTimeDisplay();
        };
        const noteManualConflict = (reason, diagnosticContext = {}) => {
          setManualCompletionResult({
            status: "conflict",
            reason: reason || "manual_conflict",
          });
          clearPendingAutoSyncRequest();
          clearForegroundFollowUpSoftBlock();
          setAutoSyncIndicatorResolvedPhase(AUTO_SYNC_INDICATOR_PHASE_CONFLICT);
          recordSyncConflict(
            reason,
            "manual",
            buildManualSyncDiagnosticsContext(diagnosticContext)
          );
          recordSyncTraceEvent("manual_sync_action_conflict", {
            scope: "manual_sync",
            status: "conflict",
            message: "手动同步动作检测到冲突",
            details: { reason: reason || "manual_conflict" },
            level: "warn",
          });
          updateLastSyncTimeDisplay();
        };
        const tryReacquireDecisionLock = async (stage) => {
          if (await ensureManualSyncLockForDecisionAction(stage)) {
            recordSyncTraceEvent("manual_sync_lock_reacquired", {
              scope: "manual_sync",
              status: "running",
              message: "手动同步选择动作已重新取得锁",
              details: { stage },
            });
            return true;
          }
          resolveManualSync(false, {
            status: "skipped",
            reason: "manual_sync_busy",
            stage,
          });
          return false;
        };
        const resolveWithLockLostNotice = (stage = "") => {
          showMessage(MANUAL_SYNC_LOCK_LOST_MESSAGE, false);
          resolveManualSync(false, {
            status: "skipped",
            reason: "lock_lost",
            stage,
          });
        };
        const handleManualLockLostError = (error) => {
          if (error?.code !== SYNC_LOCK_LOST_CODE) {
            return false;
          }
          resolveWithLockLostNotice(error?.syncLockStage || "unknown");
          return true;
        };
        const fetchLatestValidatedRemoteForDecision = async (
          stageSuffix,
          emptyDataErrorMessage
        ) => {
          const { data: latestRawRemoteData, meta: latestMeta } =
            await runWithManualSyncLockGuard(
              `fetch_remote_data_${stageSuffix}`,
              () => fetchRemoteData({ transport: manualSyncTransport })
            );
          if (Object.keys(latestRawRemoteData).length === 0) {
            throw new Error(emptyDataErrorMessage);
          }
          const latestRemoteDataObject = await runWithManualSyncLockGuard(
            `validate_remote_data_${stageSuffix}`,
            () => migrateAndValidateRemoteData(latestRawRemoteData)
          );
          return {
            remoteDataObject: latestRemoteDataObject,
            remoteUpdatedAt:
              typeof latestMeta?.updatedAt === "string"
                ? latestMeta.updatedAt
                : null,
          };
        };

        if (!suppressInitialMessage) {
          showMessage("正在检查云端数据...", null);
        }

        try {
          const { data: rawRemoteData, meta } = await runWithManualSyncLockGuard(
            "fetch_remote_data",
            () => fetchRemoteData({ transport: manualSyncTransport })
          );
          remoteMetaUpdatedAt =
            typeof meta?.updatedAt === "string" ? meta.updatedAt : undefined;

          const remoteExists = Object.keys(rawRemoteData).length > 0;
          recordSyncTraceEvent("manual_sync_remote_loaded", {
            scope: "manual_sync",
            status: "running",
            message: "手动同步已读取云端数据",
            details: {
              remoteExists,
              remoteUpdatedAt: remoteMetaUpdatedAt || "",
              isInitialSetup,
            },
          });

          // [优化] 如果是首次设置且本地为空环境，且云端有数据，则直接引导拉取
          if (isInitialSetup && isLocalDataEmpty() && remoteExists) {
            await runWithManualSyncLockGuard(
              "validate_remote_data_for_initial_pull",
              () => migrateAndValidateRemoteData(rawRemoteData)
            );
            const pullAction = {
              text: "立即从云端恢复数据",
              className: "s1p-confirm",
              action: async () => {
                if (!(await tryReacquireDecisionLock("initial_pull_recover"))) {
                  return;
                }
                try {
                  const {
                    remoteDataObject: latestRemoteDataObj,
                    remoteUpdatedAt: latestRemoteUpdatedAt,
                  } = await fetchLatestValidatedRemoteForDecision(
                    "initial_pull_confirm",
                    "云端没有数据，无法恢复。"
                  );

                  const result = applyRemoteSnapshotToLocal({
                    remoteDataObject: latestRemoteDataObj,
                    origin: SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
                  });
                  if (result.success) {
                    const syncBaseline = await buildImportedSyncBaselineState({
                      remoteDataObject: latestRemoteDataObj,
                      remoteUpdatedAt: latestRemoteUpdatedAt,
                    });
                    GM_setValue("s1p_last_sync_timestamp", Date.now());
                    noteManualSuccess(
                      "initial_pull_recover",
                      syncBaseline,
                      {
                        remoteWriter: latestRemoteDataObj.lastWriter || null,
                      }
                    );
                    showMessage("恢复成功！页面即将刷新。", true);
                    setTimeout(() => {
                      location.reload();
                    }, 1200);
                    resolveManualSync(true);
                  } else {
                    noteManualFailure(result.message);
                    showMessage(`恢复失败：${String(result.message || "未知错误").replace(/^导入失败[:：]\s*/, "")}`, false);
                    resolveManualSync(false);
                  }
                } catch (error) {
                  if (handleManualLockLostError(error)) {
                    return;
                  }
                  noteManualFailure(error?.message || "恢复失败");
                  showMessage(`恢复失败：${error?.message || "未知错误"}`, false);
                  resolveManualSync(false);
                }
              },
            };
            const cancelAction = {
              text: "暂不恢复",
              className: "s1p-cancel",
              action: () => {
                showMessage("已跳过数据恢复。", null);
                resolveManualSync(null);
              },
            };
            releaseManualSyncLockForDecision();
            recordSyncTraceEvent("manual_sync_waiting_user_choice", {
              scope: "manual_sync",
              status: "waiting",
              message: "初始化同步等待用户确认是否从云端恢复",
              details: { choice: "initial_pull_recover" },
            });
            createAdvancedConfirmationModal(
              "初始化 S1 Plus 同步",
              "检测到这台电脑尚无本地数据，但云端已有备份，是否立即从云端恢复您的配置？",
              [pullAction, cancelAction],
              withManualSyncModalOptions({
                modalClassName: "s1p-sync-modal",
                contentSize: "expanded",
                onDismiss: () => {
                  resolveManualSync(null);
                },
              })
            );
            return;
          }

          if (!remoteExists) {
            const pushAction = {
              text: "推送本地数据到云端",
              className: "s1p-confirm",
              action: async () => {
                if (!(await tryReacquireDecisionLock("initial_push_seed"))) {
                  return;
                }
                showMessage("正在向云端推送数据...", null);
                try {
                  captureManualCoveredContentGeneration();
                  const localData = await runWithManualSyncLockGuard(
                    "export_local_data_initial_push",
                    () => exportLocalDataObject()
                  );
                  const pushResult = await runWithManualSyncLockGuard(
                    "push_initial_local_data",
                    () =>
                      pushRemoteData(localData, {
                        expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                        transport: manualSyncTransport,
                        writerContext: {
                          action: "initial_push_seed",
                          syncMode: "manual",
                          threadId: getCurrentThreadId() || "",
                        },
                        settingsSnapshot: settings,
                      })
                  );
                  GM_setValue("s1p_last_sync_timestamp", Date.now());
                  GM_setValue("s1p_last_manual_sync_info", {
                    action: "push",
                    timestamp: Date.now(),
                  });
                  noteManualSuccess("initial_push_seed", buildSyncBaselineStateForDataPair({
                    localDataObject: localData,
                    remoteUpdatedAt: pushResult?.updatedAt || null,
                  }), {
                    remoteWriter: pushResult?.writerMetadata || null,
                  });
                  showMessage("推送成功！已初始化云端备份。", true);
                  resolveManualSync(true);
                } catch (e) {
                  if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                    noteManualConflict("remote_changed_before_initial_push");
                    showMessage(
                      "推送失败：云端数据已变化，请重新发起全局手动同步。",
                      false
                    );
                    resolveManualSync(false);
                    return;
                  }
                  noteManualFailure(e.message);
                  showMessage(`推送失败：${e.message}`, false);
                  resolveManualSync(false);
                }
              },
            };
            const cancelAction = {
              text: "取消",
              className: "s1p-cancel",
              action: () => {
                showMessage("操作已取消。", null);
                resolveManualSync(null);
              },
            };
            releaseManualSyncLockForDecision();
            recordSyncTraceEvent("manual_sync_waiting_user_choice", {
              scope: "manual_sync",
              status: "waiting",
              message: "初始化同步等待用户确认是否推送本地数据",
              details: { choice: "initial_push_seed" },
            });
            createAdvancedConfirmationModal(
              "初始化云端同步",
              "<p>检测到云端备份为空，是否将当前本地数据作为初始版本推送到云端？</p>",
              [pushAction, cancelAction],
              withManualSyncModalOptions({
                modalClassName: "s1p-sync-modal",
                contentSize: "expanded",
                allowBodyHtml: true,
                onDismiss: () => {
                  resolveManualSync(null);
                },
              })
            );
            return;
          }

          const remote = await runWithManualSyncLockGuard(
            "validate_remote_data",
            () => migrateAndValidateRemoteData(rawRemoteData)
          );
          captureManualCoveredContentGeneration();
          const localDataObject = await runWithManualSyncLockGuard(
            "export_local_data",
            () => exportLocalDataObject()
          );
          const versionDecision = decideSyncActionByVersion({
            localDataObject,
            remoteDataObject: remote,
            remoteUpdatedAt: remoteMetaUpdatedAt,
          });
          const currentThreadId = getCurrentThreadId();
          const pendingCleanupInfo = getPendingCleanupInfo();
          const decisionDiagnostics = {
            localHash: shortHashForLog(localDataObject.contentHash),
            remoteHash: shortHashForLog(remote.contentHash),
            baselineHash: shortHashForLog(getSyncBaselineState()?.contentHash),
            cleanupInfo: pendingCleanupInfo,
            threadId: currentThreadId || "",
            remoteWriter: remote.lastWriter || null,
          };
          recordSyncTraceEvent("manual_sync_decision", {
            scope: "manual_sync",
            status: "running",
            message: "手动同步决策完成",
            details: {
              action: versionDecision.action || "",
              reason: versionDecision.reason || "",
              localNewer: versionDecision.localNewer === true,
              remoteUpdatedAt: remoteMetaUpdatedAt || "",
              ...decisionDiagnostics,
            },
          });

          if (versionDecision.action === "no_change") {
            clearPendingCleanupInfo();
            showMessage("数据已是最新，无需同步。", true);
            GM_setValue("s1p_last_sync_timestamp", Date.now());
            noteManualSuccess(
              "no_change",
              buildSyncBaselineStateForDataPair({
                localDataObject,
                remoteDataObject: remote,
                remoteUpdatedAt: remoteMetaUpdatedAt || null,
              }),
              decisionDiagnostics
            );
            return resolveManualSync(true);
          }

          const localNewer = versionDecision.localNewer === true;
          const activeConflictPause = getActiveAutoSyncConflictPause();
          const cleanupShortcutDecision = await evaluateCleanupSyncShortcut({
            pendingCleanupInfo,
            localDataObject,
            remoteDataObject: remote,
            versionDecision,
            currentThreadId,
            activeConflictPause,
          });

          if (pendingCleanupInfo && !cleanupShortcutDecision.allowed) {
            console.log("S1 Plus (Sync): cleanup shortcut guard blocked.", {
              reason: cleanupShortcutDecision.reason,
              source: pendingCleanupInfo.source,
              currentThreadId: currentThreadId || "",
              deletedCount: pendingCleanupInfo.deletedCount,
            });
            saveSyncDiagnostics(
              mergeSyncDiagnosticsContext(getSyncDiagnostics(), {
                ...buildManualSyncDiagnosticsContext(decisionDiagnostics),
                syncResultKind: "blocked",
                syncResultCode: "cleanup_shortcut_rejected",
                syncBlockKind: "cleanup_guard",
                syncBlockReason: cleanupShortcutDecision.reason,
              })
            );
          }

          if (cleanupShortcutDecision.allowed) {
            const cleanupMessages = getCleanupSyncMessageBundle(
              cleanupShortcutDecision.cleanupInfo
            );
            console.log(
              "S1 Plus (Sync): cleanup provenance guard passed, executing cleanup shortcut push.",
              {
                source: cleanupShortcutDecision.cleanupInfo?.source || "",
                currentThreadId: currentThreadId || "",
                deletedCount: cleanupShortcutDecision.cleanupInfo?.deletedCount || 0,
              }
            );
            showMessage(cleanupMessages.syncingMessage, null);
            try {
              const pushResult = await runWithManualSyncLockGuard(
                "push_cleanup_auto_sync",
                () =>
                  pushRemoteData(localDataObject, {
                    expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                    transport: manualSyncTransport,
                    writerContext: {
                      action: "cleanup_shortcut_push",
                      syncMode: "manual",
                      threadId: getCurrentThreadId() || "",
                    },
                    settingsSnapshot: settings,
                  })
              );
              clearPendingCleanupInfo();
              GM_setValue("s1p_last_sync_timestamp", Date.now());
              GM_setValue("s1p_last_manual_sync_info", {
                action: "push",
                timestamp: Date.now(),
              });
              noteManualSuccess(
                "cleanup_shortcut_push",
                buildSyncBaselineStateForDataPair({
                  localDataObject,
                  remoteUpdatedAt: pushResult?.updatedAt || null,
                }),
                {
                  ...decisionDiagnostics,
                  remoteWriter: pushResult?.writerMetadata || null,
                }
              );
              showMessage(cleanupMessages.successMessage, true);
              return resolveManualSync(true);
            } catch (e) {
              if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                noteManualConflict(
                  "remote_changed_before_cleanup_push",
                  decisionDiagnostics
                );
                showMessage(
                  "自动推送失败：云端数据已变化，请重新发起全局手动同步。",
                  false
                );
                return resolveManualSync(false);
              }
              noteManualFailure(e.message, decisionDiagnostics);
              showMessage(`自动推送失败：${e.message}`, false);
              return resolveManualSync(false);
            }
          }

          // 当在帖子内且只有当前帖子的阅读进度变化时，自动处理。
          if (
            currentThreadId &&
            !getIsInitialSyncInProgress() &&
            (versionDecision.action === "push" || versionDecision.action === "pull") &&
            localDataObject.baseContentHash === remote.baseContentHash
          ) {
            if (localNewer) {
              showMessage(
                "阅读进度已更新，正在自动推送到云端...",
                null
              );
              try {
                const pushResult = await runWithManualSyncLockGuard(
                  "push_smart_progress",
                  () =>
                    pushRemoteData(localDataObject, {
                      expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                      transport: manualSyncTransport,
                      writerContext: {
                        action: "smart_progress_push",
                        syncMode: "manual",
                        threadId: getCurrentThreadId() || "",
                      },
                      settingsSnapshot: settings,
                    })
                );
                GM_setValue("s1p_last_sync_timestamp", Date.now());
                noteManualSuccess(
                  "smart_progress_push",
                  buildSyncBaselineStateForDataPair({
                    localDataObject,
                    remoteUpdatedAt: pushResult?.updatedAt || null,
                }),
                  {
                    ...decisionDiagnostics,
                    remoteWriter: pushResult?.writerMetadata || null,
                  }
                );
                showMessage("已将本地最新进度推送到云端。", true);
                return resolveManualSync(true);
              } catch (e) {
                if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                  noteManualConflict(
                    "remote_changed_before_smart_push",
                    decisionDiagnostics
                  );
                  showMessage(
                    "自动推送失败：云端数据已变化，请重新发起全局手动同步。",
                    false
                  );
                  return resolveManualSync(false);
                }
                noteManualFailure(e.message, decisionDiagnostics);
                showMessage(`自动推送失败：${e.message}`, false);
                return resolveManualSync(false);
              }
            } else {
              showMessage("正在合并云端数据与当前阅读进度...", null);
              const { payload: mergedPayload, contentHash: mergedContentHash } =
                await runWithManualSyncLockGuard(
                  "build_smart_merge_pull_payload",
                  () => buildMergedReadProgressPayload(localDataObject, remote)
                );
              const pushResult = await runWithManualSyncLockGuard(
                "push_smart_merge_pull_payload",
                () =>
                  pushRemoteData(mergedPayload, {
                    expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                    transport: manualSyncTransport,
                    writerContext: {
                      action: "smart_merge_pull",
                      syncMode: "manual",
                      threadId: getCurrentThreadId() || "",
                    },
                    settingsSnapshot: settings,
                  })
              );
              assertManualSyncLockOwned("smart_merge_pull_import");
              applyRemoteSnapshotToLocal({
                origin: SYNC_REMOTE_APPLY_ORIGIN_MERGED_PAYLOAD,
                mergedPayload,
              });
              GM_setValue("s1p_last_sync_timestamp", Date.now());
              noteManualSuccess(
                "smart_merge_pull",
                buildSyncBaselineStateForDataPair({
                  localDataObject: mergedPayload,
                  remoteUpdatedAt: pushResult?.updatedAt || null,
                }),
                {
                  ...decisionDiagnostics,
                  remoteWriter: pushResult?.writerMetadata || null,
                }
              );
              applyAutoPullRefreshPolicy({
                action: "merged_read_progress",
                reason: "manual_smart_merge_pull",
                messages: createAutoPullRefreshMessages(
                  "已保留并合并最新阅读进度。正在刷新页面...",
                  "已保留并合并最新阅读进度。"
                ),
              });
              return resolveManualSync(true);
            }
          }
          // --- 阅读进度自动处理结束 ---

          // 如果以上自动处理未通过，则进入手动选择流程
          const isConflict = versionDecision.action === "conflict";
          if (isConflict) {
            noteManualConflict(
              versionDecision.reason || "manual_decision_required",
              decisionDiagnostics
            );
          }
          const bodyHtml = createSyncComparisonHtml(
            localDataObject,
            remote,
            isConflict,
            pendingCleanupInfo,
            versionDecision,
            {
              currentThreadId,
              conflictPauseState: activeConflictPause,
            }
          );
          const pullAction = {
            text: "从云端拉取",
            className: "s1p-confirm",
            action: async () => {
              if (!(await tryReacquireDecisionLock("manual_pull_choice"))) {
                return;
              }
              try {
                const {
                  remoteDataObject: latestRemote,
                  remoteUpdatedAt: latestRemoteUpdatedAt,
                } = await fetchLatestValidatedRemoteForDecision(
                  "manual_pull_confirm",
                  "云端没有数据，无法拉取。"
                );
                const result = applyRemoteSnapshotToLocal({
                  remoteDataObject: latestRemote,
                  origin: SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
                });
                if (result.success) {
                  const syncBaseline = await buildImportedSyncBaselineState({
                    remoteDataObject: latestRemote,
                    remoteUpdatedAt: latestRemoteUpdatedAt,
                  });
                  clearPendingCleanupInfo();
                  GM_setValue("s1p_last_sync_timestamp", Date.now());
                  GM_setValue("s1p_last_manual_sync_info", {
                    action: "pull",
                    timestamp: Date.now(),
                  });
                  noteManualSuccess(
                    "manual_pull",
                    syncBaseline,
                    {
                      ...decisionDiagnostics,
                      remoteHash: shortHashForLog(latestRemote.contentHash),
                      remoteWriter: latestRemote.lastWriter || null,
                    }
                  );
                  showMessage(`拉取成功！页面即将刷新。`, true);
                  setTimeout(() => {
                    location.reload();
                  }, 1200);
                  resolveManualSync(true);
                } else {
                  noteManualFailure(result.message, decisionDiagnostics);
                  showMessage(result.message || "导入失败", false);
                  resolveManualSync(false);
                }
              } catch (error) {
                if (handleManualLockLostError(error)) {
                  return;
                }
                noteManualFailure(
                  error?.message || "导入失败",
                  decisionDiagnostics
                );
                showMessage(`导入失败：${error?.message || "未知错误"}`, false);
                resolveManualSync(false);
              }
            },
          };
          const pushAction = {
            text: "向云端推送",
            className: "s1p-confirm",
            action: async () => {
              if (!(await tryReacquireDecisionLock("manual_push_choice"))) {
                return;
              }
              try {
                const pushResult = await runWithManualSyncLockGuard(
                  "push_manual_choice",
                  () =>
                    pushRemoteData(localDataObject, {
                      expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                      transport: manualSyncTransport,
                      writerContext: {
                        action: "manual_push",
                        syncMode: "manual",
                        threadId: getCurrentThreadId() || "",
                      },
                      settingsSnapshot: settings,
                    })
                );
                clearPendingCleanupInfo();
                GM_setValue("s1p_last_sync_timestamp", Date.now());
                GM_setValue("s1p_last_manual_sync_info", {
                  action: "push",
                  timestamp: Date.now(),
                });
                noteManualSuccess(
                  "manual_push",
                  buildSyncBaselineStateForDataPair({
                    localDataObject,
                    remoteUpdatedAt: pushResult?.updatedAt || null,
                }),
                  {
                    ...decisionDiagnostics,
                    remoteWriter: pushResult?.writerMetadata || null,
                  }
                );
                showMessage("推送成功！已更新云端备份。", true);
                resolveManualSync(true);
              } catch (e) {
                if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                  noteManualConflict(
                    "remote_changed_before_manual_push",
                    decisionDiagnostics
                  );
                  showMessage(
                    "推送失败：云端数据已变化，请重新发起全局手动同步。",
                    false
                  );
                  resolveManualSync(false);
                  return;
                }
                noteManualFailure(e.message, decisionDiagnostics);
                showMessage(`推送失败：${e.message}`, false);
                resolveManualSync(false);
              }
            },
          };
          const cancelAction = {
            text: "取消",
            className: "s1p-cancel",
            action: () => {
              showMessage("操作已取消。", null);
              resolveManualSync(null);
            },
          };
          releaseManualSyncLockForDecision();
          const preferredDirection = normalizeManualSyncPreferredDirection(
            options?.preferredDirection
          );
          recordSyncTraceEvent("manual_sync_waiting_user_choice", {
            scope: "manual_sync",
            status: "waiting",
            message: "手动同步等待用户选择拉取、推送或取消",
            details: {
              action: versionDecision.action || "",
              reason: versionDecision.reason || "",
              isConflict,
              preferredDirection,
            },
          });
          createAdvancedConfirmationModal(
            preferredDirection === AUTO_SYNC_INDICATOR_OPERATION_PUSH
              ? "手动同步选择（推送优先）"
              : preferredDirection === AUTO_SYNC_INDICATOR_OPERATION_PULL
                ? "手动同步选择（拉取优先）"
                : "手动同步选择",
            bodyHtml,
            preferredDirection === AUTO_SYNC_INDICATOR_OPERATION_PUSH
              ? [pushAction, pullAction, cancelAction]
              : [pullAction, pushAction, cancelAction],
            withManualSyncModalOptions({
              modalClassName: "s1p-sync-modal",
              contentSize: "expanded",
              allowBodyHtml: true,
              onDismiss: () => {
                resolveManualSync(null);
              },
            })
          );
        } catch (error) {
          if (handleManualLockLostError(error)) {
            return;
          }
          const corruptionErrorMessage = "云端备份已损坏";
          if (error?.message.includes(corruptionErrorMessage)) {
            const forcePushAction = {
              text: "强制推送，覆盖云端",
              className: "s1p-confirm",
              action: async () => {
                if (
                  !(await tryReacquireDecisionLock("manual_force_push_repair"))
                ) {
                  return;
                }
                try {
                  captureManualCoveredContentGeneration();
                  const localDataObjectForPush = await runWithManualSyncLockGuard(
                    "export_local_data_force_repair",
                    () => exportLocalDataObject()
                  );
                  const pushResult = await runWithManualSyncLockGuard(
                    "push_force_repair",
                    () =>
                      pushRemoteData(localDataObjectForPush, {
                        expectedRemoteUpdatedAt: remoteMetaUpdatedAt,
                        transport: manualSyncTransport,
                        writerContext: {
                          action: "manual_force_push_repair",
                          syncMode: "manual",
                          threadId: getCurrentThreadId() || "",
                        },
                        settingsSnapshot: settings,
                      })
                  );
                  GM_setValue("s1p_last_sync_timestamp", Date.now());
                  GM_setValue("s1p_last_manual_sync_info", {
                    action: "push",
                    timestamp: Date.now(),
                  });
                  noteManualSuccess("manual_force_push_repair", buildSyncBaselineStateForDataPair({
                    localDataObject: localDataObjectForPush,
                    remoteUpdatedAt: pushResult?.updatedAt || null,
                  }), {
                    remoteWriter: pushResult?.writerMetadata || null,
                  });
                  showMessage("推送成功！已使用本地数据修复云端备份。", true);
                  resolveManualSync(true);
                } catch (e) {
                  if (e?.code === REMOTE_VERSION_CONFLICT_CODE) {
                    noteManualConflict("remote_changed_before_repair_push");
                    showMessage(
                      "强制推送失败：云端数据已变化，请重新发起全局手动同步。",
                      false
                    );
                    resolveManualSync(false);
                    return;
                  }
                  noteManualFailure(e.message);
                  showMessage(`强制推送失败：${e.message}`, false);
                  resolveManualSync(false);
                }
              },
            };
            const cancelAction = {
              text: "暂不处理",
              className: "s1p-cancel",
              action: () => {
                showMessage("操作已取消。云端备份仍处于损坏状态。", null);
                resolveManualSync(null);
              },
            };
            releaseManualSyncLockForDecision();
            recordSyncTraceEvent("manual_sync_waiting_user_choice", {
              scope: "manual_sync",
              status: "waiting",
              message: "云端备份损坏，等待用户确认是否强制修复",
              details: { choice: "manual_force_push_repair" },
            });
            createAdvancedConfirmationModal(
              "检测到云端备份损坏",
              `<p class="s1p-sync-danger-text">云端备份文件校验失败，为保护数据已暂停同步。</p><p>是否用当前健康的本地数据强制覆盖云端损坏的备份？</p>`,
              [forcePushAction, cancelAction],
              withManualSyncModalOptions({
                modalClassName: "s1p-sync-modal",
                contentSize: "expanded",
                allowBodyHtml: true,
                onDismiss: () => {
                  resolveManualSync(null);
                },
              })
            );
          } else {
            noteManualFailure(error.message);
            showMessage(`操作失败：${error.message}`, false);
            resolveManualSync(false);
          }
        }
      })().catch((error) => {
        if (error?.code === SYNC_LOCK_LOST_CODE) {
          console.warn("S1 Plus: 手动同步因锁失效被中止。", {
            mode: error?.syncLockMode || SYNC_LOCK_MODE_MANUAL,
            stage: error?.syncLockStage || "unknown",
          });
          showMessage(MANUAL_SYNC_LOCK_LOST_MESSAGE, false);
          resolveManualSync(false);
          return;
        }
        const fallbackMessage = error?.message || "未知错误";
        console.error("S1 Plus: 手动同步发生未捕获异常:", error);
        recordSyncFailure(fallbackMessage, "manual");
        updateLastSyncTimeDisplay();
        showMessage(`操作失败：${fallbackMessage}`, false);
        resolveManualSync(false);
      });
    });

    setManualSyncInFlightPromise(currentManualSyncPromise);
    return currentManualSyncPromise.finally(() => {
      stopManualSyncLockHeartbeat();
      releaseManualSyncLock();
      refreshAutoSyncIndicatorAfterManualLockRelease();
      recordSyncTraceEvent("manual_sync_lock_released", {
        scope: "manual_sync",
        status: "released",
        message: "手动同步已释放同步锁并刷新指示器",
      });
      manualSyncLockHeldByThisRun = false;
      setManualSyncInFlightPromise(null);
    });
  };

  const createAdvancedConfirmationModal = (
    title,
    bodyHtml,
    buttons,
    options = {}
  ) => {
    const {
      modalClassName,
      allowTitleHtml = false,
      allowBodyHtml = false,
      onDismiss = null,
      useSettingsSecondaryModal = false,
      contentSize = "default",
    } = options;
    const renderedTitle = allowTitleHtml
      ? sanitizeAdvancedModalHtml(title)
      : String(title ?? "");
    const renderedBody = allowBodyHtml
      ? sanitizeAdvancedModalHtml(bodyHtml)
      : String(bodyHtml ?? "");

    // [修改] 新弹窗创建前优雅关闭旧弹窗，避免覆盖导致的流程悬挂。
    dismissExistingConfirmModal({ reason: "replaced", immediate: true });
    const surfaceContext = resolveS1pModalSurfaceContext(
      useSettingsSecondaryModal
    );
    const modal = document.createElement("div");
    modal.className = buildS1pModalSurfaceClassName(
      surfaceContext,
      "s1p-confirm-modal"
    );

    // [新增] 如果传入了自定义类名，则添加到 modal 元素上
    if (modalClassName) {
      modal.classList.add(modalClassName);
    }

    const content = document.createElement("div");
    content.className = buildS1pDialogContentClassName(
      surfaceContext,
      contentSize
    );

    const body = document.createElement("div");
    body.className = "s1p-confirm-body";

    const titleEl = document.createElement("div");
    titleEl.className = "s1p-confirm-title";
    if (allowTitleHtml) {
      titleEl.innerHTML = renderedTitle;
    } else {
      titleEl.textContent = renderedTitle;
    }

    const subtitleEl = document.createElement("div");
    subtitleEl.className = "s1p-confirm-subtitle";
    if (allowBodyHtml) {
      subtitleEl.innerHTML = renderedBody;
    } else {
      subtitleEl.textContent = renderedBody;
    }

    body.appendChild(titleEl);
    body.appendChild(subtitleEl);

    const footer = document.createElement("div");
    footer.className = "s1p-confirm-footer s1p-centered";

    const buttonEls = [];
    buttons.forEach((btn) => {
      const buttonEl = document.createElement("button");
      buttonEl.className = "s1p-confirm-btn";
      if (btn.className) {
        buttonEl.classList.add(
          ...String(btn.className)
            .split(/\s+/)
            .filter(Boolean)
        );
      }
      buttonEl.textContent = String(btn.text || "");
      footer.appendChild(buttonEl);
      buttonEls.push(buttonEl);
    });

    content.appendChild(body);
    content.appendChild(footer);
    modal.appendChild(content);

    let settled = false;
    let closing = false;
    let modalActionPending = false;
    const settleDismiss = (reason = "dismissed") => {
      if (settled) {
        return;
      }
      settled = true;
      if (typeof onDismiss === "function") {
        try {
          onDismiss(reason);
        } catch (error) {
          console.error("S1 Plus: 弹窗 onDismiss 执行失败。", error);
        }
      }
    };

    const closeModal = ({
      reason = "dismissed",
      invokeDismiss = true,
      immediate = false,
    } = {}) => {
      if (closing) {
        return;
      }
      if (invokeDismiss) {
        settleDismiss(reason);
      }
      closing = true;
      closeS1pModalSurface(modal, {
        content,
        surfaceContext,
        immediate,
        contentAnimationMs: 250,
      });
    };

    modal.s1p_api = {
      dismiss: ({ reason = "dismissed", immediate = false } = {}) =>
        closeModal({ reason, immediate, invokeDismiss: true }),
    };

    const shouldCloseOnBackdropClick = createS1pModalBackdropClickGuard(modal);
    modal.addEventListener("click", (e) => {
      if (shouldCloseOnBackdropClick(e)) {
        const cancelButton = modal.querySelector(".s1p-confirm-btn.s1p-cancel");
        if (cancelButton) {
          cancelButton.click();
        } else {
          closeModal({ reason: "overlay_click" });
        }
      }
    });

    buttons.forEach((btn, index) => {
      const buttonEl = buttonEls[index];
      if (!buttonEl) return;
      const isCancelButton = /\bs1p-cancel\b/.test(
        String(btn.className || "")
      );
      buttonEl.addEventListener("click", async () => {
        if (modalActionPending && !isCancelButton) {
          return;
        }
        if (!btn.awaitAction) {
          settled = true;
          try {
            if (btn.action) {
              btn.action();
            }
          } catch (error) {
            console.error("S1 Plus: 弹窗按钮 action 执行失败。", error);
          } finally {
            closeModal({ invokeDismiss: false });
          }
          return;
        }
        modalActionPending = true;
        buttonEls.forEach((el, index) => {
          const targetBtn = buttons[index];
          const isCancel = /\bs1p-cancel\b/.test(
            String(targetBtn?.className || "")
          );
          if (el && !isCancel) {
            el.disabled = true;
          }
        });
        let shouldClose = true;
        try {
          if (btn.action) {
            const result = btn.action();
            if (result && typeof result.then === "function") {
              shouldClose = (await result) !== false;
            } else if (result === false) {
              shouldClose = false;
            }
          }
        } catch (error) {
          console.error("S1 Plus: 弹窗按钮 action 执行失败。", error);
        } finally {
          modalActionPending = false;
          buttonEls.forEach((el) => {
            if (el) el.disabled = false;
          });
        }
        if (shouldClose) {
          settled = true;
          closeModal({ invokeDismiss: false });
        }
      });
    });

    mountS1pModalSurface(modal, {
      content,
      surfaceContext,
      contentAnimationMs: 250,
    });
    return modal;
  };

  const addBlockButtonsToThreadRows = (rows = []) => {
    const THREAD_BLOCK_AUTHOR_TOOLTIP_TEXT = {
      disabled: "开启后，确认时会同时屏蔽发帖人",
      enabled: "已启用：确认时会同时屏蔽发帖人",
    };
    const setThreadBlockAuthorButtonSelectedState = (button, isSelected) => {
      button.classList.toggle("s1p-selected", isSelected);
      button.setAttribute("aria-pressed", isSelected ? "true" : "false");
      button.dataset.fullTag = isSelected
        ? THREAD_BLOCK_AUTHOR_TOOLTIP_TEXT.enabled
        : THREAD_BLOCK_AUTHOR_TOOLTIP_TEXT.disabled;
    };
    const createThreadBlockAuthorButton = () => {
      const button = document.createElement("button");
      button.type = "button";
      button.className =
        "s1p-confirm-action-btn s1p-thread-block-author-btn s1p-has-tooltip";
      setThreadBlockAuthorButtonSelectedState(button, false);
      setSanitizedIconHtml(button, TOOLBAR_ICONS.blockUser);
      return button;
    };
    const blockThreadAuthor = async (authorId, authorName) => {
      const currentSettings = getSettings();
      if (currentSettings.enableUserBlocking !== true) {
        showMessage("帖子已屏蔽。自动拉黑未执行：请先开启“用户屏蔽功能”。", false);
        return;
      }
      if (!authorId || !authorName) {
        showMessage("帖子已屏蔽。自动拉黑未执行：未能识别发帖人。", false);
        return;
      }

      const blockedUsers = getBlockedUsers();
      if (blockedUsers[authorId]) {
        return;
      }

      const nativeSyncSucceeded = await blockUser(authorId, authorName);
      const latestSettings = getSettings();
      if (nativeSyncSucceeded) {
        const message = latestSettings.syncWithNativeBlacklist
          ? `已屏蔽帖子并拉黑作者 ${authorName}（已同步至论坛黑名单）。`
          : `已屏蔽帖子并拉黑作者 ${authorName}。`;
        showMessage(message, true);
        return;
      }
      showMessage(
        `已屏蔽帖子并拉黑作者 ${authorName}，但同步论坛黑名单失败。`,
        false
      );
    };

    if (!Array.isArray(rows) || rows.length === 0) return;

    // 核心修复：注入一个空的表头单元格，以匹配内容行的列数。
    // S1Plus 原脚本会给每个内容行动态添加一个“操作列”单元格，但没有给表头行添加，导致列数不匹配。
    // 此代码通过给表头也添加一个对应的占位单元格，使得结构恢复一致，从而让浏览器能够正确对齐所有列。
    const headerTr = document.querySelector("#threadlisttableid .th tr");
    if (headerTr && !headerTr.querySelector(".s1p-header-placeholder")) {
      const placeholderCell = document.createElement("td");
      placeholderCell.className = "s1p-header-placeholder";
      headerTr.appendChild(placeholderCell);
    }

    rows.forEach((row) => {
      if (!(row instanceof Element) || !row.isConnected) return;

      const tr = row.querySelector("tr");
      if (
        !tr ||
        row.querySelector(".s1p-options-cell") ||
        tr.classList.contains("ts") ||
        tr.classList.contains("th")
      )
        return;

      const titleElement = row.querySelector("th a.s.xst");
      if (!titleElement) return;

      const threadId = row.id.replace(/^(normalthread_|stickthread_)/, "");
      const threadTitle = titleElement.textContent.trim();
      const authorLink = row.querySelector('td.by cite a[href*="space-uid-"]');
      const authorId = authorLink
        ? extractUidFromProfileHref(authorLink.href)
        : "";
      const authorName = authorLink ? authorLink.textContent.trim() : "";

      const optionsCell = document.createElement("td");
      optionsCell.className = "s1p-options-cell";

      const optionsBtn = document.createElement("div");
      optionsBtn.className = "s1p-options-btn";
      setCustomTooltip(optionsBtn, "屏蔽此贴");
      setSanitizedIconHtml(
        optionsBtn,
        SVG_ICON_KEBAB
      );

      const optionsMenu = document.createElement("div");
      optionsMenu.className = "s1p-options-menu s1p-confirm-wrapper";

      const content = buildConfirmationMarkup("屏蔽该帖子吗？");
      const confirmBar = content.querySelector(".s1p-confirm-bar");
      const confirmSeparator = content.querySelector(".s1p-confirm-separator");
      const blockAuthorBtn = createThreadBlockAuthorButton();
      if (confirmBar && confirmSeparator) {
        confirmBar.insertBefore(blockAuthorBtn, confirmSeparator);
      }
      optionsMenu.appendChild(content);

      const cancelBtn = optionsMenu.querySelector(".s1p-cancel");
      const confirmBtn = optionsMenu.querySelector(".s1p-confirm");
      blockAuthorBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const nextSelected = !blockAuthorBtn.classList.contains("s1p-selected");
        setThreadBlockAuthorButtonSelectedState(blockAuthorBtn, nextSelected);
      });

      cancelBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        const parentCell = e.currentTarget.closest(".s1p-options-cell");
        if (parentCell) {
          optionsMenu.style.visibility = "hidden";
          optionsMenu.style.opacity = "0";
          parentCell.style.pointerEvents = "none";
          setTimeout(() => {
            optionsMenu.style.removeProperty("visibility");
            optionsMenu.style.removeProperty("opacity");
            parentCell.style.removeProperty("pointer-events");
          }, 200);
        }
      });

      confirmBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        blockThread(threadId, threadTitle);

        const shouldBlockAuthor = blockAuthorBtn.classList.contains("s1p-selected");
        if (!shouldBlockAuthor) {
          return;
        }
        await blockThreadAuthor(authorId, authorName);
      });

      const updateOptionsMenuDirection = () => {
        // 根据当前可视空间动态决定左右方向，避免窄屏时菜单超出视口
        const rect = optionsCell.getBoundingClientRect();
        const menuWidth = optionsMenu.offsetWidth || 120;
        const viewportPadding = 8;
        const spaceOnLeft = rect.left;
        const spaceOnRight = getS1pLayoutViewportWidth() - rect.right;
        const shouldOpenRight =
          spaceOnLeft < menuWidth + viewportPadding && spaceOnRight > spaceOnLeft;

        optionsCell.classList.toggle("s1p-open-right", shouldOpenRight);
      };

      optionsBtn.addEventListener("mouseenter", updateOptionsMenuDirection);
      optionsMenu.addEventListener("mouseenter", updateOptionsMenuDirection);
      optionsCell.addEventListener("mouseleave", () =>
        optionsCell.classList.remove("s1p-open-right")
      );
      updateOptionsMenuDirection();

      optionsCell.appendChild(optionsBtn);
      optionsCell.appendChild(optionsMenu);
      tr.appendChild(optionsCell);

      const separatorRow = document.querySelector("#separatorline > tr.ts");
      if (separatorRow && separatorRow.childElementCount < 6) {
        const emptyTd = document.createElement("td");
        emptyTd.className = "s1p-separator-placeholder";
        separatorRow.appendChild(emptyTd);
      }
    });
  };

  const addBlockButtonsToThreads = () => {
    addBlockButtonsToThreadRows(
      Array.from(
        document.querySelectorAll(
          'tbody[id^="normalthread_"], tbody[id^="stickthread_"]'
        )
      )
    );
  };

  return {
    getCurrentThreadId,
    normalizeManualSyncPreferredDirection,
    handleManualSync,
    createAdvancedConfirmationModal,
    addBlockButtonsToThreadRows,
    addBlockButtonsToThreads,
  };
};
