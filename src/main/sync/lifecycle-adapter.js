export const createSyncLifecycleAdapterModule = ({
  clearSharedBackgroundSyncDebounceHiddenFlushTimer,
  getPendingDirtyScheduler,
  handlePendingAutoSyncRecoveryPageShow,
  handlePendingAutoSyncRecoveryVisibilityChange,
  normalizeSyncLifecyclePhase,
  recordSyncTraceEvent,
  runSyncLifecycleCheckpoint,
  s1pBindSharedBackgroundSyncDebounceStateChangeHook,
  s1pInitializePendingAutoSyncRecoverySupport,
  s1pSetSyncPageLifecycleUnloading,
  setSharedBackgroundSyncDebouncePageUnloading,
  stopVisibleRemoteFreshnessPolling,
  syncVisibleRemoteFreshnessPollingForCurrentState,
}) => {
  const s1pCreateSyncLifecycleAdapter = (adapter = {}) => {
    const windowTarget = adapter.windowTarget || window;
    const documentTarget = adapter.documentTarget || document;
    const getVisibilityState =
      adapter.getVisibilityState || (() => document.visibilityState);
    const setSchedulerPageUnloading =
      adapter.setSchedulerPageUnloading ||
      ((value) => {
        setSharedBackgroundSyncDebouncePageUnloading(value === true);
      });
    const setSyncPageLifecycleUnloading =
      adapter.setSyncPageLifecycleUnloading || s1pSetSyncPageLifecycleUnloading;
    const clearHiddenFlush =
      adapter.clearHiddenFlush || clearSharedBackgroundSyncDebounceHiddenFlushTimer;
    const runCheckpoint =
      adapter.runCheckpoint || runSyncLifecycleCheckpoint;
    const handleVisibilityRecovery =
      adapter.handleVisibilityRecovery ||
      handlePendingAutoSyncRecoveryVisibilityChange;
    const handlePageShowRecovery =
      adapter.handlePageShowRecovery || handlePendingAutoSyncRecoveryPageShow;
    const syncVisiblePolling =
      adapter.syncVisiblePolling ||
      syncVisibleRemoteFreshnessPollingForCurrentState;
    const stopVisiblePolling =
      adapter.stopVisiblePolling || stopVisibleRemoteFreshnessPolling;
    const scheduleMicrotask =
      adapter.scheduleMicrotask ||
      ((callback) => {
        if (typeof queueMicrotask === "function") {
          queueMicrotask(callback);
          return;
        }
        Promise.resolve().then(callback);
      });
    const schedulePostUnloadRecovery =
      adapter.schedulePostUnloadRecovery ||
      ((callback) => setTimeout(callback, 0));
    const recoverAfterCanceledUnload =
      adapter.recoverAfterCanceledUnload ||
      (() => getPendingDirtyScheduler().recover());
    const bindSharedStateChange =
      adapter.bindSharedStateChange ||
      s1pBindSharedBackgroundSyncDebounceStateChangeHook;
    const initializeForegroundSupport =
      adapter.initializeForegroundSupport ||
      s1pInitializePendingAutoSyncRecoverySupport;
    let bound = false;
    let lifecycleTransitionGeneration = 0;
    let sharedStateChangeDisposer = null;
    let foregroundSupportDisposer = null;
    const getDisposer = (result) =>
      typeof result === "function"
        ? result
        : typeof result?.dispose === "function"
          ? result.dispose
          : null;
    const removeLifecycleEventListeners = () => {
      windowTarget.removeEventListener("pagehide", handlePageHide);
      windowTarget.removeEventListener("beforeunload", handleBeforeUnload);
      windowTarget.removeEventListener("pageshow", handlePageShow);
      documentTarget.removeEventListener(
        "visibilitychange",
        handleVisibilityChange
      );
    };
    const disposeBoundSupport = () => {
      if (sharedStateChangeDisposer) {
        sharedStateChangeDisposer();
        sharedStateChangeDisposer = null;
      }
      if (foregroundSupportDisposer) {
        foregroundSupportDisposer();
        foregroundSupportDisposer = null;
      }
    };
    const handle = (eventName = "", event = null, overrides = {}) => {
      const transitionGeneration = ++lifecycleTransitionGeneration;
      const normalizedEventName = String(eventName || "").trim();
      const phase =
        normalizedEventName === "visibilitychange"
          ? getVisibilityState() === "visible"
            ? "visible"
            : "hidden"
          : normalizeSyncLifecyclePhase(normalizedEventName);
      if (!phase) {
        return Promise.resolve({
          status: "skipped",
          reason: "unsupported_lifecycle_event",
          phase: "",
          foregroundResult: null,
        });
      }
      const reason =
        normalizedEventName === "visibilitychange"
          ? phase === "visible"
            ? "visibility_visible"
            : "visibility_hidden"
          : phase;
      recordSyncTraceEvent("sync_lifecycle_enter", {
        scope: "sync_lifecycle_checkpoint",
        status: "running",
        message: "同步生命周期事件进入处理",
        details: {
          event: normalizedEventName,
          phase,
          visibilityState: getVisibilityState(),
          eventPersisted: event?.persisted === true,
          transitionGeneration,
        },
      });
      if (phase === "visible" || phase === "pageshow") {
        setSyncPageLifecycleUnloading(false, reason);
        setSchedulerPageUnloading(false);
        clearHiddenFlush();
      } else if (phase === "pagehide" || phase === "beforeunload") {
        setSyncPageLifecycleUnloading(true, reason);
        setSchedulerPageUnloading(true);
      }
      const checkpointResult = runCheckpoint(reason, {
        ...overrides,
        phase,
        event,
      });
      const baseResult = {
        status: "completed",
        reason,
        phase,
        checkpointResult,
        foregroundResult: null,
      };
      if (phase === "hidden") {
        stopVisiblePolling();
        return Promise.resolve(baseResult);
      }
      if (phase === "visible") {
        const foregroundResultPromise = Promise.resolve(
          handleVisibilityRecovery(overrides)
        );
        syncVisiblePolling({ resetActivity: true });
        return foregroundResultPromise.then((foregroundResult) => ({
          ...baseResult,
          foregroundResult,
        }));
      }
      if (phase === "pageshow") {
        const foregroundResultPromise = Promise.resolve(
          handlePageShowRecovery(event, overrides)
        );
        syncVisiblePolling({
          resetActivity: Boolean(event && event.persisted),
        });
        return foregroundResultPromise.then((foregroundResult) => ({
          ...baseResult,
          foregroundResult,
        }));
      }
      scheduleMicrotask(() => {
        if (transitionGeneration !== lifecycleTransitionGeneration) {
          return;
        }
        // Scheduler recovery may be safe in the next microtask, but the sync
        // lifecycle fence must stay closed until pageshow or a proven canceled
        // unload. Otherwise the 50ms ownership-verification window can reopen
        // while the page is already leaving.
        setSchedulerPageUnloading(false);
      });
      if (phase === "beforeunload") {
        schedulePostUnloadRecovery(() => {
          if (
            transitionGeneration !== lifecycleTransitionGeneration ||
            getVisibilityState() !== "visible"
          ) {
            return;
          }
          setSyncPageLifecycleUnloading(false, "unload_canceled_recovery");
          const recoveryResult = recoverAfterCanceledUnload();
          recordSyncTraceEvent("sync_lifecycle_canceled_unload_recovery", {
            scope: "sync_lifecycle_checkpoint",
            status: recoveryResult?.status || "completed",
            message: "页面取消卸载后已恢复共享后台调度",
            details: {
              reason: recoveryResult?.reason || "",
            },
          });
        });
      }
      return Promise.resolve(baseResult);
    };
    const handlePageHide = (event) => {
      void handle("pagehide", event);
    };
    const handleBeforeUnload = (event) => {
      void handle("beforeunload", event);
    };
    const handlePageShow = (event) => {
      void handle("pageshow", event);
    };
    const handleVisibilityChange = (event) => {
      void handle("visibilitychange", event);
    };
    return Object.freeze({
      handle,
      bind: () => {
        if (bound) {
          return { status: "skipped", reason: "already_bound" };
        }
        try {
          foregroundSupportDisposer = getDisposer(
            initializeForegroundSupport()
          );
          sharedStateChangeDisposer = getDisposer(bindSharedStateChange());
          windowTarget.addEventListener("pagehide", handlePageHide);
          windowTarget.addEventListener("beforeunload", handleBeforeUnload);
          windowTarget.addEventListener("pageshow", handlePageShow);
          documentTarget.addEventListener(
            "visibilitychange",
            handleVisibilityChange
          );
          bound = true;
          return { status: "bound" };
        } catch (error) {
          removeLifecycleEventListeners();
          disposeBoundSupport();
          throw error;
        }
      },
      unbind: () => {
        if (!bound) {
          return { status: "skipped", reason: "already_unbound" };
        }
        lifecycleTransitionGeneration += 1;
        setSyncPageLifecycleUnloading(false, "lifecycle_unbind", {
          forceGeneration: true,
        });
        setSchedulerPageUnloading(false);
        clearHiddenFlush();
        removeLifecycleEventListeners();
        disposeBoundSupport();
        bound = false;
        return { status: "unbound" };
      },
    });
  };

  return { s1pCreateSyncLifecycleAdapter };
};
