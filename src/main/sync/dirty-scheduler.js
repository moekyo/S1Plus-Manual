export const createPendingDirtySchedulerModule = ({
  LAST_LOCAL_MODIFIED_KEY,
  SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID,
  cleanupBackgroundSchedulerAfterSuccess,
  clearBackgroundSyncDebounceState,
  flushSharedBackgroundSyncDebounceForHiddenPage,
  getBackgroundSyncDebounceRuntimeStateForTest,
  getBackgroundSyncDebounceState,
  getPendingAutoSyncRequest,
  getPendingAutoSyncSharedDebounceCoverage,
  getSettings,
  handleSharedBackgroundSyncDebounceDue,
  isBackgroundSyncDebounceRequestAllowed,
  markPendingAutoSyncRequest,
  normalizeBackgroundSyncDebounceSource,
  normalizeBackgroundSyncDebounceTimestamp,
  recoverSharedBackgroundSyncDebounceOwnerIfNeeded,
  releaseBackgroundSyncDebounceOwner,
  requestSharedBackgroundSyncDebounce,
}) => {
  const createPendingDirtyScheduler = (adapter = {}) => {
    if (typeof adapter.scheduleFallback !== "function") {
      throw new TypeError(
        "Pending Dirty Scheduler requires a scheduleFallback adapter."
      );
    }
    const readAdapterValue = (value, fallback) =>
      typeof value === "function" ? value() : value ?? fallback;
    const resolveContext = (overrides = {}) => ({
      now:
        Number(overrides.now) ||
        Number(readAdapterValue(adapter.clock, 0)) ||
        Date.now(),
      tabId:
        overrides.tabId ||
        readAdapterValue(adapter.tabId, SETTINGS_CROSS_TAB_SIGNAL_SOURCE_ID),
      settingsSnapshot:
        overrides.settingsSnapshot ||
        readAdapterValue(adapter.settings, null) ||
        getSettings(),
      scheduleTimer: overrides.scheduleTimer || adapter.scheduleTimer,
      scheduleRecoveryTimer:
        overrides.scheduleRecoveryTimer || adapter.scheduleRecoveryTimer,
      triggerRemoteSyncPush:
        overrides.triggerRemoteSyncPush || adapter.triggerRemoteSyncPush,
      scheduleFollowUp:
        overrides.scheduleFollowUp || adapter.scheduleFollowUp,
      scheduleFallback: adapter.scheduleFallback,
      triggerReason: overrides.triggerReason,
    });
    const queue = (dirty = {}, overrides = {}) => {
      const context = resolveContext(overrides);
      const readiness = isBackgroundSyncDebounceRequestAllowed(context);
      if (!readiness.allowed) {
        return requestSharedBackgroundSyncDebounce(dirty, context);
      }
      const source = normalizeBackgroundSyncDebounceSource(dirty.source);
      const lastModified =
        normalizeBackgroundSyncDebounceTimestamp(dirty.lastModified) ||
        GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0) ||
        context.now;
      const pending = markPendingAutoSyncRequest(source, lastModified, {
        now: context.now,
        threadId: dirty.threadId,
      });
      if (overrides.defer === true) {
        return {
          status: "retained",
          reason: "running_sync",
          pending,
        };
      }
      const result = requestSharedBackgroundSyncDebounce(
        { ...dirty, source, lastModified },
        context
      );
      return { ...result, pending };
    };
    return Object.freeze({
      queue,
      recover: (overrides = {}) => {
        const context = resolveContext(overrides);
        return recoverSharedBackgroundSyncDebounceOwnerIfNeeded(
          context.now,
          context
        );
      },
      recoverPending: (pending = getPendingAutoSyncRequest(), overrides = {}) => {
        const context = resolveContext(overrides);
        return getPendingAutoSyncSharedDebounceCoverage(
          pending,
          context.now,
          context
        );
      },
      runDue: (overrides = {}) => {
        const context = resolveContext(overrides);
        return handleSharedBackgroundSyncDebounceDue({
          ...context,
          expectedGeneration:
            getBackgroundSyncDebounceState()?.generation || 0,
        });
      },
      flush: (overrides = {}) =>
        flushSharedBackgroundSyncDebounceForHiddenPage(
          resolveContext(overrides)
        ),
      complete: (syncResult, schedulerContext = {}, overrides = {}) =>
        cleanupBackgroundSchedulerAfterSuccess(
          syncResult,
          schedulerContext,
          resolveContext(overrides)
        ),
      handoff: (overrides = {}) =>
        releaseBackgroundSyncDebounceOwner(resolveContext(overrides)),
      retry: (
        { delayMs = 0, reason = "background_retry" } = {},
        overrides = {}
      ) => {
        const context = resolveContext(overrides);
        const pending = getPendingAutoSyncRequest();
        const sharedResult = requestSharedBackgroundSyncDebounce(
          {
            source: pending?.source || "general",
            lastModified:
              pending?.maxLastModified ||
              pending?.lastModified ||
              GM_getValue(LAST_LOCAL_MODIFIED_KEY, 0) ||
              context.now,
            threadId: Array.isArray(pending?.threadIds)
              ? pending.threadIds[0] || ""
              : "",
          },
          {
            ...context,
            forceDelayMs: Math.max(0, Number(delayMs) || 0),
            forceReason: reason,
          }
        );
        if (sharedResult?.status === "scheduled") {
          return { ...sharedResult, strategy: "shared" };
        }
        if (
          sharedResult?.status === "skipped" &&
          (sharedResult.reason === "sync_not_ready" ||
            sharedResult.reason === "conflict_paused")
        ) {
          return { ...sharedResult, strategy: "blocked" };
        }
        context.scheduleFallback(Math.max(0, Number(delayMs) || 0), reason);
        return {
          status: "scheduled",
          reason,
          strategy: "local",
          sharedResult,
        };
      },
      reset: () => clearBackgroundSyncDebounceState(),
      inspect: () => ({
        state: getBackgroundSyncDebounceState(),
        pending: getPendingAutoSyncRequest(),
        runtime: getBackgroundSyncDebounceRuntimeStateForTest(),
      }),
    });
  };

  return { createPendingDirtyScheduler };
};
