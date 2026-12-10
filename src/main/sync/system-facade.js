export const createSyncSystemFacadeModule = ({
  AUTO_SYNC_INDICATOR_OPERATION_PULL,
  AUTO_SYNC_INDICATOR_OPERATION_PUSH,
  AUTO_SYNC_INDICATOR_OPERATION_SYNC,
  AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP,
  AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD,
  STARTUP_AUTO_SYNC_COOLDOWN_MS,
  STARTUP_AUTO_SYNC_LAST_TS_KEY,
  STARTUP_SYNC_DEFER_DELAY_MS,
  SYNC_TRIGGER_SOURCE_DAILY_STARTUP,
  checkRemoteFreshnessOnForeground,
  checkTokenExpiry,
  clearDeferredStartupSyncRequest,
  createAdvancedConfirmationModal,
  emitSyncCompletionLog,
  getAutoPullRefreshMessagesForSource,
  getCurrentDailySyncDateKey,
  getDefaultManualSyncIntentCoordinator,
  getDeferredStartupSyncRequest,
  getSameDeviceRefreshMessageOptions,
  getSettings,
  getStartupSyncOrchestratorDecision,
  getSyncRuntimeContextInfo,
  handleForcePull,
  handleForcePush,
  handleInitialForegroundRemoteFreshnessCheck,
  handleManualSync,
  handleNuxRecommendation,
  hasScheduledAutoPullReload,
  markDeferredStartupSyncRequest,
  normalizeManualSyncPreferredDirection,
  normalizeSyncTriggerSource,
  pendingDirtyScheduler,
  readSyncIndicatorStateProjection,
  recordSyncTraceEvent,
  recoverPendingAutoSyncIfNeeded,
  runStartupModeAutoSyncCheckWithIndicator,
  s1pLanStartWaitLoop,
  s1pLanStopWaitLoop,
  s1pRecordLocalMutation,
  s1pSyncLifecycleAdapter,
  s1pSyncResultPhasePolicy,
  setAutoSyncIndicatorPendingState,
  shouldShowConflictModal,
  showMessage,
  triggerRemoteSyncPush,
}) => {
  const notifyAutoSyncConflictPausedIfNeeded = async () => {
    if (!(await shouldShowConflictModal("auto_conflict_paused"))) {
      return;
    }
    showMessage(
      "自动同步因上次冲突仍处于暂停状态，请先在导航栏发起全局手动同步。",
      false
    );
  };

  const handlePerLoadSyncCheck = async (overrides = {}) => {
    const settings = overrides.settings || getSettings();
    if (
      !settings.syncPerLoadCheckEnabled ||
      !settings.syncRemoteEnabled ||
      !settings.syncRemoteGistId ||
      !settings.syncRemotePat
    ) {
      recordSyncTraceEvent("per_load_sync_skipped", {
        scope: "per_load_sync",
        status: "skipped",
        message: "每次页面加载同步检查未启用或配置不完整",
        details: {
          syncPerLoadCheckEnabled: settings.syncPerLoadCheckEnabled === true,
          syncRemoteEnabled: settings.syncRemoteEnabled === true,
        },
      });
      return false;
    }

    const lastStartupAutoSyncAt =
      Number(GM_getValue(STARTUP_AUTO_SYNC_LAST_TS_KEY, 0)) || 0;
    if (
      Date.now() - lastStartupAutoSyncAt <
      STARTUP_AUTO_SYNC_COOLDOWN_MS
    ) {
      emitSyncCompletionLog({
        scope: "per_load_sync",
        scopeLabel: "每次加载同步检查",
        outcome: "skipped",
        result: {
          status: "skipped",
          reason: "startup_auto_sync_cooldown",
        },
        details: {
          lastStartupAutoSyncAt,
          cooldownMs: STARTUP_AUTO_SYNC_COOLDOWN_MS,
        },
      });
      return false;
    }

    const result = await (
      overrides.runStartupModeAutoSyncCheckWithIndicator ||
      runStartupModeAutoSyncCheckWithIndicator
    )({
      source: AUTO_SYNC_INDICATOR_SOURCE_PER_LOAD,
      onIndicatorStart: () => {
        console.log("S1 Plus: 正在执行每次页面加载同步检查...");
      },
      startupOptions: {
        onLockUnavailable: () => {
          console.log(
            "S1 Plus: 检测到其他同步任务正在执行，本次常规启动同步检查已跳过。"
          );
        },
        completionPolicy: {
          refreshStartupAutoSyncCooldown: true,
        },
      },
    });

    const resultPhasePolicy =
      overrides.syncResultPhasePolicy || s1pSyncResultPhasePolicy;
    const outcome = await resultPhasePolicy.handle(result, {
      source: "per_load",
      refreshOptions: {
        reason: "per_load_auto_pull",
        messages: getAutoPullRefreshMessagesForSource(
          "generic",
          result?.action,
          getSameDeviceRefreshMessageOptions(result)
        ),
      },
    });
    return hasScheduledAutoPullReload(outcome.refreshPlan);
  };

  const s1pNotifyDailyStartupSyncResultPhase = async (
    intent,
    result,
    runtime = {}
  ) => {
    const showMessageFn = runtime.showMessage || showMessage;
    const shouldShowConflictModalFn =
      runtime.shouldShowConflictModal || shouldShowConflictModal;
    const createAdvancedConfirmationModalFn =
      runtime.createAdvancedConfirmationModal || createAdvancedConfirmationModal;
    const handleManualSyncFn = runtime.handleManualSync || handleManualSync;
    const notifyAutoSyncConflictPausedIfNeededFn =
      runtime.notifyAutoSyncConflictPausedIfNeeded ||
      notifyAutoSyncConflictPausedIfNeeded;
    if (
      intent.kind === "startup_local_changed_during_sync" ||
      intent.kind === "startup_local_newer"
    ) {
      const skippedByLocalChangeDuringSync =
        intent.kind === "startup_local_changed_during_sync";
      const conflictModalType = skippedByLocalChangeDuringSync
        ? "local_changed_during_sync"
        : "startup_local_newer";
      if (!(await shouldShowConflictModalFn(conflictModalType))) {
        showMessageFn(
          skippedByLocalChangeDuringSync
            ? "检测到您在自动同步期间有本地操作，已暂停自动拉取以保护更改。请稍后在导航栏发起全局手动同步。"
            : "检测到本地数据较新，已进入提示冷却。请稍后在导航栏发起全局手动同步。",
          false
        );
        return "cooldown_notified";
      }
      createAdvancedConfirmationModalFn(
        "检测到本地有未同步的更改",
        skippedByLocalChangeDuringSync
          ? "<p>S1 Plus 检测到您在自动同步过程中进行了本地操作。为避免云端拉取覆盖您的新更改，本轮自动拉取已暂停。</p><p>如果继续，将发起一次全局手动同步来决定整套数据的去向，而不是只处理当前帖子。</p>"
          : "<p>S1 Plus 在启动时发现，您的本地数据比云端备份要新。这可能意味着您在其他设备的工作未推送，或有离线修改未同步。</p><p>为防止数据丢失，自动同步已暂停。接下来如继续，将进入一次全局手动同步判断。</p>",
        [
          {
            text: "稍后处理",
            className: "s1p-cancel",
            action: () => {
              showMessageFn("同步已暂停，您可稍后从导航栏发起全局手动同步。", null);
            },
          },
          {
            text: "发起全局同步",
            className: "s1p-confirm",
            action: () => {
              handleManualSyncFn(true);
            },
          },
        ],
        { allowBodyHtml: true }
      );
      return "popup_shown";
    }

    switch (intent.kind) {
      case "success_current":
        showMessageFn("每日首次同步完成，数据已是最新。", true);
        return "notified";
      case "failure":
        showMessageFn(`每日首次同步失败: ${result.error}`, false);
        return "notified";
      case "conflict":
      case "conflict_local_changed_during_sync":
        if (!(await shouldShowConflictModalFn("startup_conflict"))) {
          showMessageFn(
            "再次检测到启动同步冲突，已进入提示冷却。请稍后发起全局手动同步。",
            false
          );
          return "cooldown_notified";
        }
        createAdvancedConfirmationModalFn(
          "检测到同步冲突",
          "<p>S1 Plus 在自动同步时发现，本地数据和云端备份可能都已更改。</p><p>为防止数据丢失，自动同步已暂停。接下来如继续，将发起一次全局手动同步来决定保留哪一侧。</p>",
          [
            {
              text: "稍后处理",
              className: "s1p-cancel",
              action: () => {
                showMessageFn("同步已暂停，您可以稍后在导航栏发起全局手动同步。", null);
              },
            },
            {
              text: "发起全局同步",
              className: "s1p-confirm",
              action: () => {
                handleManualSyncFn(true);
              },
            },
          ],
          { allowBodyHtml: true }
        );
        return "popup_shown";
      case "circuit_open":
        showMessageFn(
          `自动同步因连续失败已暂停，预计恢复时间：${new Date(
              result.until
            ).toLocaleTimeString("zh-CN", { hour12: false })}。`,
          false
        );
        return "notified";
      case "conflict_paused":
        await notifyAutoSyncConflictPausedIfNeededFn();
        return "notified";
      case "lock_lost":
        showMessageFn("启动同步因锁失效已中止，本次将跳过。", false);
        return "notified";
      default:
        return null;
    }
  };

  const handleStartupSync = async (overrides = {}) => {
    const settings = overrides.settings || getSettings();
    if (!settings.syncRemoteEnabled || !settings.syncDailyFirstLoad) {
      clearDeferredStartupSyncRequest();
      recordSyncTraceEvent("daily_startup_sync_skipped", {
        scope: "startup_auto_sync",
        status: "skipped",
        message: "每日首次同步未启用或远程同步未启用",
        details: {
          syncRemoteEnabled: settings.syncRemoteEnabled === true,
          syncDailyFirstLoad: settings.syncDailyFirstLoad === true,
        },
      });
      return false;
    }

    const today = getCurrentDailySyncDateKey();
    const lastSyncDate = GM_getValue("s1p_last_daily_sync_date", null);
    const deferredStartupSync = getDeferredStartupSyncRequest(today);
    const shouldResumeDeferredStartupSync = Boolean(deferredStartupSync);

    if (today === lastSyncDate && !shouldResumeDeferredStartupSync) {
      emitSyncCompletionLog({
        scope: "startup_auto_sync",
        scopeLabel: "每日首次同步",
        outcome: "skipped",
        result: {
          status: "skipped",
          reason: "daily_sync_already_completed",
        },
        details: { today, lastSyncDate },
      });
      return false;
    }

    if (shouldResumeDeferredStartupSync) {
      console.log(
        "S1 Plus: 检测到已顺延的每日首次同步，正在当前新页面补执行..."
      );
    }

    const result = await (
      overrides.runStartupModeAutoSyncCheckWithIndicator ||
      runStartupModeAutoSyncCheckWithIndicator
    )({
      source: AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP,
      onIndicatorStart: () => {
        console.log("S1 Plus: 正在执行每日首次加载同步...");
      },
      startupOptions: {
        onLockUnavailable: () => {
          console.log(
            "S1 Plus: 检测到其他同步任务正在执行，本次启动同步已跳过。"
          );
        },
        beforePerform: () => {
          const currentDateAfterLock = GM_getValue(
            "s1p_last_daily_sync_date",
            null
          );
          if (currentDateAfterLock === today) {
            console.log("S1 Plus: 在锁定期间检测到同步已完成，已取消重复操作。");
            return {
              skip: true,
              result: { status: "skipped", reason: "daily_sync_already_completed" },
            };
          }
          return null;
        },
        onAfterRelease: () => {
          console.log("S1 Plus: 同步锁已释放。");
        },
        completionPolicy: {
          dailyDate: today,
          shouldResumeDeferredStartupSync,
          refreshStartupAutoSyncCooldown: true,
        },
      },
    });
    const resultPhasePolicy =
      overrides.syncResultPhasePolicy || s1pSyncResultPhasePolicy;
    const outcome = await resultPhasePolicy.handle(result, {
      source: "daily_startup",
      refreshOptions: {
        reason:
          result?.action === "force_pulled"
            ? "daily_startup_force_pull"
            : result?.action === "merged_read_progress"
              ? "daily_startup_merged_read_progress"
              : "daily_startup_pull",
        messages: getAutoPullRefreshMessagesForSource(
          "daily",
          result?.action,
          getSameDeviceRefreshMessageOptions(result)
        ),
      },
      notify: s1pNotifyDailyStartupSyncResultPhase,
    });
    if (outcome.notificationResult === "popup_shown") {
      return "popup_shown";
    }
    return hasScheduledAutoPullReload(outcome.refreshPlan);
  };

  /*__S1P_TEST_HOOK_13__*/

  const runStartupSyncFlowDeferred = ({
    welcomePopupWasShown = false,
    shouldTryNuxRecommendation = false,
    waitForNuxDetection = null,
    overrides = {},
  } = {}) => {
    const handleStartupSyncFn =
      overrides.handleStartupSync ||
      ((options = {}) =>
        s1pSyncSystem.requestSync({ kind: "daily_startup", options }));
    const handlePerLoadSyncCheckFn =
      overrides.handlePerLoadSyncCheck ||
      ((options = {}) =>
        s1pSyncSystem.requestSync({ kind: "per_load", options }));
    const handleInitialForegroundRemoteFreshnessCheckFn =
      overrides.handleInitialForegroundRemoteFreshnessCheck ||
      ((options = {}) =>
        s1pSyncSystem.requestSync({ kind: "initial_foreground", options }));
    const checkTokenExpiryFn = overrides.checkTokenExpiry || checkTokenExpiry;
    const handleNuxRecommendationFn =
      overrides.handleNuxRecommendation || handleNuxRecommendation;
    const getStartupSyncOrchestratorDecisionFn =
      overrides.getStartupSyncOrchestratorDecision ||
      getStartupSyncOrchestratorDecision;
    const scheduleTimeoutFn =
      overrides.scheduleTimeout ||
      ((callback, delayMs) => window.setTimeout(callback, delayMs));
    const scheduledAt = Date.now();
    const runStartupOrchestratorFlow = async ({
      skipDailyStartupSync = false,
      suppressStartupOnlyChecks = false,
    } = {}) => {
      try {
        const startupSyncResult = skipDailyStartupSync
          ? false
          : await handleStartupSyncFn();
        if (startupSyncResult === true) {
          return;
        }

        if (!suppressStartupOnlyChecks) {
          const isReloadingAfterPerLoadSync =
            await handlePerLoadSyncCheckFn();
          if (isReloadingAfterPerLoadSync) {
            return;
          }

          const isReloadingAfterInitialForegroundProbe =
            await handleInitialForegroundRemoteFreshnessCheckFn();
          if (isReloadingAfterInitialForegroundProbe) {
            return;
          }
        } else {
          console.log(
            "S1 Plus: 启动流程已过新鲜窗口，已跳过每次加载同步检查与首次可见前台探测。"
          );
        }

        let tokenPopupWasShown = false;
        // 保持原有顺序：同步流程结束后再做 Token 过期提醒，避免弹窗互相覆盖。
        if (!welcomePopupWasShown && startupSyncResult !== "popup_shown") {
          tokenPopupWasShown = checkTokenExpiryFn() === true;
        }

        if (
          shouldTryNuxRecommendation &&
          !welcomePopupWasShown &&
          startupSyncResult !== "popup_shown" &&
          !tokenPopupWasShown
        ) {
          if (waitForNuxDetection && typeof waitForNuxDetection.then === "function") {
            await waitForNuxDetection;
          }
          handleNuxRecommendationFn();
        }
      } catch (error) {
        console.error("S1 Plus: 延迟执行启动同步流程失败:", error);
      }
    };
    const runStartupOrchestratorDecision = (decision) => {
      const freshnessState =
        decision && typeof decision === "object" ? decision.freshnessState || {} : {};
      const elapsedMs = Number(freshnessState.elapsedMs) || 0;
      recordSyncTraceEvent("startup_orchestrator_decision", {
        scope: "startup_orchestrator",
        status: "running",
        message: "启动同步编排器完成决策",
        details: {
          action: decision?.action || "",
          elapsedMs,
          today: freshnessState.today || "",
          lastSyncDate: freshnessState.lastSyncDate || "",
          hasDeferredStartupSync: freshnessState.hasDeferredStartupSync === true,
          freshnessWindowMs: freshnessState.freshnessWindowMs || 0,
          hasUserInteractionBeforeStartupDecision:
            freshnessState.hasUserInteractionBeforeStartupDecision === true,
          visibilityState: freshnessState.visibilityState || "",
        },
      });

      switch (decision?.action) {
        case "run_fresh_startup_flow":
          return runStartupOrchestratorFlow();
        case "resume_deferred_daily_startup":
          {
            const deferredRequest = freshnessState.deferredStartupSyncRequest;
            const scheduledBy =
              normalizeSyncTriggerSource(deferredRequest?.scheduledBy) ||
              SYNC_TRIGGER_SOURCE_DAILY_STARTUP;
            console.log(
              `S1 Plus: 启动同步流程触发过晚（${elapsedMs}ms），当前页面将优先补执行已顺延的每日首次同步（scheduledBy: ${scheduledBy}）。`
            );
          }
          return runStartupOrchestratorFlow({
            suppressStartupOnlyChecks: true,
          });
        case "defer_daily_startup":
          markDeferredStartupSyncRequest(
            "startup_flow_delayed",
            freshnessState.today,
            SYNC_TRIGGER_SOURCE_DAILY_STARTUP
          );
          setAutoSyncIndicatorPendingState(
            AUTO_SYNC_INDICATOR_SOURCE_DAILY_STARTUP,
            "daily_startup_deferred",
            {
              operation: AUTO_SYNC_INDICATOR_OPERATION_SYNC,
            }
          );
          console.log(
            `S1 Plus: 启动同步流程触发过晚（${elapsedMs}ms），每日首次同步已顺延到下一个新页面执行。`
          );
          return runStartupOrchestratorFlow({
            skipDailyStartupSync: true,
            suppressStartupOnlyChecks: true,
          });
        case "skip_stale_startup_only_checks":
        default:
          console.log(
            `S1 Plus: 启动同步流程触发过晚（${elapsedMs}ms），已跳过本页启动期专属同步检查。`
          );
          return runStartupOrchestratorFlow({
            skipDailyStartupSync: true,
            suppressStartupOnlyChecks: true,
          });
      }
    };
    const runFlowIfFresh = () => {
      const startupOrchestratorDecision =
        getStartupSyncOrchestratorDecisionFn(scheduledAt);
      return runStartupOrchestratorDecision(startupOrchestratorDecision);
    };

    scheduleTimeoutFn(runFlowIfFresh, STARTUP_SYNC_DEFER_DELAY_MS);
  };

  const s1pCreateSyncSystemFacade = (adapters = {}) => {
    const lifecycleAdapter =
      adapters.lifecycleAdapter || s1pSyncLifecycleAdapter;
    const scheduler = adapters.pendingDirtyScheduler || pendingDirtyScheduler;
    const recoverPending =
      adapters.recoverPendingAutoSyncIfNeeded || recoverPendingAutoSyncIfNeeded;
    const recordLocalMutation =
      adapters.recordLocalMutation || s1pRecordLocalMutation;
    const requestBackgroundPush =
      adapters.requestBackgroundPush || triggerRemoteSyncPush;
    const requestForegroundProbe =
      adapters.requestForegroundProbe || checkRemoteFreshnessOnForeground;
    const requestDailyStartup =
      adapters.requestDailyStartup || handleStartupSync;
    const requestPerLoad = adapters.requestPerLoad || handlePerLoadSyncCheck;
    const requestInitialForeground =
      adapters.requestInitialForeground ||
      handleInitialForegroundRemoteFreshnessCheck;
    const requestManualSync = adapters.requestManualSync || handleManualSync;
    const hasCustomManualDirectionExecutor =
      typeof adapters.requestManualPull === "function" ||
      typeof adapters.requestManualPush === "function";
    const manualIntentCoordinator =
      adapters.manualIntentCoordinator ||
      (!hasCustomManualDirectionExecutor
        ? getDefaultManualSyncIntentCoordinator()
        : null);
    const requestManualPull =
      adapters.requestManualPull ||
      (manualIntentCoordinator
        ? (options = {}) =>
            manualIntentCoordinator.request(
              AUTO_SYNC_INDICATOR_OPERATION_PULL,
              options
            )
        : handleForcePull);
    const requestManualPush =
      adapters.requestManualPush ||
      (manualIntentCoordinator
        ? (options = {}) =>
            manualIntentCoordinator.request(
              AUTO_SYNC_INDICATOR_OPERATION_PUSH,
              options
            )
        : handleForcePush);
    const requestStartupFlow =
      adapters.requestStartupFlow || runStartupSyncFlowDeferred;
    const readProjection =
      adapters.readProjection || readSyncIndicatorStateProjection;
    let initialized = false;

    const rollbackInitialization = () => {
      try {
        scheduler.handoff();
      } catch (rollbackError) {
        console.error(
          "S1 Plus: 同步系统初始化回滚时释放后台调度 owner 失败:",
          rollbackError
        );
      }
      try {
        manualIntentCoordinator?.unbind?.();
      } catch (rollbackError) {
        console.error(
          "S1 Plus: 同步系统初始化回滚时解绑手动同步意图支持失败:",
          rollbackError
        );
      }
      try {
        lifecycleAdapter.unbind();
      } catch (rollbackError) {
        console.error(
          "S1 Plus: 同步系统初始化回滚时解绑生命周期支持失败:",
          rollbackError
        );
      }
    };

    const initialize = () => {
      if (initialized) {
        return { status: "skipped", reason: "already_initialized" };
      }
      const lifecycle = lifecycleAdapter.bind();
      try {
        const manualIntent = manualIntentCoordinator?.bind?.() || null;
        const runtimeContext = getSyncRuntimeContextInfo();
        recordSyncTraceEvent("sync_runtime_context_started", {
          scope: "sync_runtime",
          status: "running",
          message: "同步运行上下文已启动",
          details: {
            path: runtimeContext.path,
            visibilityState: runtimeContext.visibilityState,
            frame: runtimeContext.frame,
            navigationType: runtimeContext.navigationType,
          },
        });
        const schedulerRecovery = scheduler.recover();
        const pendingRecovery = recoverPending();
        let lanWaitLoop = null;
        try {
          lanWaitLoop = s1pLanStartWaitLoop();
        } catch (lanError) {
          console.warn(
            "S1 Plus (LAN Sync): 事件循环启动失败，已保持 Gist 同步路径。",
            lanError
          );
        }
        initialized = true;
        return {
          status: "initialized",
          lifecycle,
          manualIntent,
          schedulerRecovery,
          pendingRecovery,
          lanWaitLoop,
        };
      } catch (error) {
        rollbackInitialization();
        throw error;
      }
    };

    const dispose = () => {
      s1pLanStopWaitLoop();
      if (!initialized) {
        manualIntentCoordinator?.unbind?.();
        return { status: "skipped", reason: "already_disposed" };
      }
      let lifecycle;
      let manualIntent;
      try {
        manualIntent = manualIntentCoordinator?.unbind?.() || null;
        lifecycle = lifecycleAdapter.unbind();
      } finally {
        initialized = false;
      }
      return { status: "disposed", lifecycle, manualIntent };
    };

    const requestSync = ({ kind = "", reason = "", options = {} } = {}) => {
      switch (String(kind || "")) {
        case "background_push":
          return requestBackgroundPush(reason || "local_change");
        case "foreground_probe":
          return requestForegroundProbe(reason || "foreground_resume", options);
        case "daily_startup":
          return requestDailyStartup(options);
        case "per_load":
          return requestPerLoad(options);
        case "initial_foreground":
          return requestInitialForeground(options);
        case "manual_sync": {
          const preferredDirection = normalizeManualSyncPreferredDirection(
            options.preferredDirection
          );
          return requestManualSync(
            options.suppressInitialMessage === true,
            options.isInitialSetup === true,
            preferredDirection
              ? {
                  ...(options.runtime && typeof options.runtime === "object"
                    ? options.runtime
                    : {}),
                  preferredDirection,
                }
              : options.runtime || {}
          );
        }
        case "manual_pull":
          return requestManualPull(options);
        case "manual_push":
          return requestManualPush(options);
        case "startup_flow":
          return requestStartupFlow(options);
        default:
          return {
            status: "skipped",
            reason: "unsupported_sync_intent",
            kind: String(kind || ""),
          };
      }
    };

    return Object.freeze({
      initialize,
      dispose,
      recordLocalMutation,
      handleLifecycle: (eventName, event = null, options = {}) =>
        lifecycleAdapter.handle(eventName, event, options),
      requestSync,
      readState: (options = {}) => readProjection(options),
    });
  };

  const s1pSyncSystem = s1pCreateSyncSystemFacade();

  /*__S1P_TEST_HOOK_14__*/

  return { s1pSyncSystem };
};
